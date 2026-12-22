/**
 * Where a score review reads its facts: the registry through the swamp CLI,
 * and `swamp extension quality` on a temporary copy of the local checkout. It
 * writes nothing in the checkout, and it answers within one time limit.
 *
 * @module
 */
import { type LocalRead, parseQuality } from "./score.ts";
import { clean } from "./supply.ts";

/** One time limit, shared by every step of a review. */
export class Deadline {
  readonly #at: number;
  /** Starts now and ends in `ms` milliseconds. */
  constructor(ms: number) {
    this.#at = performance.now() + ms;
  }
  /** Milliseconds left, never below 0. */
  left(): number {
    return Math.max(0, this.#at - performance.now());
  }
  /** The same limit, `ms` milliseconds sooner. */
  sooner(ms: number): Deadline {
    return new Deadline(this.left() - ms);
  }
}

/** Thrown when the time limit is reached. */
export class OutOfTime extends Error {}

/** What a finished or stopped program printed. */
export interface Finished {
  success: boolean;
  timedOut: boolean;
  stdout: string;
  stderr: string;
}

/** How long to wait for output still in the pipe after a program ends. */
const DRAIN_MS = 500;

function collect(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  const done = (async () => {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      chunks.push(value);
    }
  })().catch(() => {});
  return {
    done,
    stop: () => reader.cancel().catch(() => {}),
    text: async () => await new Blob(chunks as BlobPart[]).text(),
  };
}

/**
 * Wait for a program with both outputs piped, until the deadline. At the
 * deadline it is killed. Something it started may outlive it and hold its
 * pipes open, so neither case waits for the pipes to close.
 */
export async function finish(
  child: Deno.ChildProcess,
  deadline: Deadline,
): Promise<Finished> {
  const out = collect(child.stdout);
  const err = collect(child.stderr);
  const timers: ReturnType<typeof setTimeout>[] = [];
  const after = (ms: number) =>
    new Promise<null>((resolve) => {
      timers.push(setTimeout(() => resolve(null), ms));
    });
  try {
    const status = await Promise.race([child.status, after(deadline.left())]);
    if (status === null) {
      try {
        child.kill("SIGKILL");
      } catch {
        // It ended just now.
      }
      await child.status;
    } else {
      await Promise.race([
        Promise.all([out.done, err.done]),
        after(Math.min(DRAIN_MS, deadline.left())),
      ]);
    }
    return {
      success: status?.success ?? false,
      timedOut: status === null,
      stdout: await out.text(),
      stderr: await err.text(),
    };
  } finally {
    timers.forEach(clearTimeout);
    await Promise.all([out.stop(), err.stop()]);
  }
}

/** Where swamp looks for a repository's parts; not where it keeps its login. */
const REPO_SETTINGS =
  /^SWAMP_(?:REPO|BEHAVIORS|MODELS|EXTENSIONS|EXTENSION_REVIEW|WORKFLOWS|VAULTS|DATASTORES|REPORTS|GRANTS|WEBHOOKS|WEBHOOK_ROUTES)_DIR$/;

/**
 * The caller's environment without the settings that would point swamp or git
 * at other files than the ones given to them.
 */
export function childEnv(
  env: Record<string, string>,
): Record<string, string> {
  return {
    ...Object.fromEntries(
      Object.entries(env).filter(([name]) =>
        !REPO_SETTINGS.test(name) && !name.startsWith("GIT_")
      ),
    ),
    // Never take a lock in the checkout, not even to refresh the index.
    GIT_OPTIONAL_LOCKS: "0",
  };
}

const swamp = (args: string[], deadline: Deadline, cwd?: string) =>
  finish(
    new Deno.Command("swamp", {
      args,
      ...(cwd && { cwd }),
      clearEnv: true,
      env: childEnv(Deno.env.toObject()),
      stdin: "null",
      stdout: "piped",
      stderr: "piped",
    }).spawn(),
    deadline,
  );

async function git(
  dir: string,
  args: string[],
  deadline: Deadline,
): Promise<string | null> {
  const ran = await finish(
    new Deno.Command("git", {
      // A file-system monitor is a program the checkout's settings can name.
      args: ["-c", "core.fsmonitor=false", "-C", dir, ...args],
      clearEnv: true,
      env: childEnv(Deno.env.toObject()),
      stdin: "null",
      stdout: "piped",
      stderr: "piped",
    }).spawn(),
    deadline,
  );
  if (ran.timedOut) throw new OutOfTime();
  return ran.success ? ran.stdout : null;
}

/** swamp prints its errors as `{"error": …}` on stderr with --json. */
function swampError(stderr: string): string {
  try {
    const { error } = JSON.parse(stderr);
    if (typeof error === "string") return clean(error);
  } catch {
    // Not JSON: use the text as it is.
  }
  return clean(stderr);
}

/** Read `swamp extension info`; null when the registry has no such extension. */
export function readInfo(ran: Finished): Record<string, unknown> | null {
  if (ran.timedOut) throw new Error("The registry did not answer in time.");
  if (ran.success) return JSON.parse(ran.stdout);
  const error = swampError(ran.stderr);
  if (/ not found in the registry\b/.test(error)) return null;
  throw new Error(`The registry could not be read: ${error}`);
}

/**
 * `host/owner/name` for a repository URL, https or ssh, in lower case, so two
 * spellings of one repository compare equal. Null when it isn't one.
 */
export function repositoryKey(url: string): string | null {
  const match = /^(?:https?:\/\/|ssh:\/\/)(?:[^@/]*@)?([^/:]+)(?::\d+)?\/(.+)$/
    .exec(url.trim()) ?? /^(?:[^@/]+@)?([^/:]+):(?!\/)(.+)$/.exec(url.trim());
  if (!match) return null;
  const host = match[1].toLowerCase();
  let path = match[2].replace(/[?#].*$/, "").split("/").filter(Boolean);
  // A link to a folder in the repository still names the repository.
  if (host === "github.com") path = path.slice(0, 2);
  if (path.length < 2) return null;
  return [host, ...path].join("/").replace(/\.git$/i, "").toLowerCase();
}

/** The folder a clone of `url` gets, or null when it isn't a plain name. */
export function folderName(url: string): string | null {
  const key = repositoryKey(url);
  if (!key) return null;
  const name = url.trim().replace(/[?#].*$/, "").split(/[/:]/).filter(Boolean)
    .find((part) =>
      part.replace(/\.git$/i, "").toLowerCase() === key.split("/").at(-1)
    )?.replace(/\.git$/i, "");
  return name && /^[\w.-]+$/.test(name) && !/^\.+$/.test(name) ? name : null;
}

/** A top-level `key: value` of manifest.yaml, without its quotes. */
function manifestValue(manifest: string, key: string): string | null {
  const match = new RegExp(
    `^${key}:[ \\t]*(?:"([^"\\n]*)"|'([^'\\n]*)'|([^\\s#]+))`,
    "m",
  ).exec(manifest);
  return match ? match[1] ?? match[2] ?? match[3] : null;
}

const exists = (path: string) =>
  Deno.lstat(path).then(() => true, (error) => {
    if (error instanceof Deno.errors.NotFound) return false;
    throw error;
  });

/** Whether a link at `path` stays inside the folder `path` is relative to. */
function staysInside(path: string, target: string): boolean {
  if (target.startsWith("/")) return false;
  const at = path.split("/").slice(0, -1);
  for (const part of target.split("/")) {
    if (part === "..") {
      if (at.pop() === undefined) return false;
    } else if (part && part !== ".") at.push(part);
  }
  return true;
}

/**
 * Copy the checkout's files as they are on disk, uncommitted ones included and
 * ignored ones left out. A link that leads out of the checkout is left out
 * too, so nothing in the copy can lead back to it. Stops while there is still
 * as much time left to remove the copy as making it took.
 */
export async function copyCheckout(
  from: string,
  to: string,
  deadline: Deadline,
) {
  const listed = await git(
    from,
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    deadline,
  );
  if (listed === null) throw new Error("git could not list its files.");
  const started = performance.now();
  const made = new Set<string>([""]);
  const behindLink = new Set<string>();
  /** Make the folders above a path; false when one of them is now a link. */
  const makeFolder = async (folder: string): Promise<boolean> => {
    if (made.has(folder)) return true;
    if (behindLink.has(folder)) return false;
    const above = folder.split("/").slice(0, -1).join("/");
    if (
      !await makeFolder(above) ||
      (await Deno.lstat(`${from}/${folder}`)).isSymlink
    ) {
      behindLink.add(folder);
      return false;
    }
    // Already there when git spells one folder two ways, such as Docs and docs.
    await Deno.mkdir(`${to}/${folder}`, { recursive: true });
    made.add(folder);
    return true;
  };
  for (const path of new Set(listed.split("\0").filter(Boolean))) {
    if (deadline.left() <= performance.now() - started) throw new OutOfTime();
    let info: Deno.FileInfo;
    try {
      info = await Deno.lstat(`${from}/${path}`);
    } catch (error) {
      // Deleted, but not yet committed as deleted.
      if (
        error instanceof Deno.errors.NotFound ||
        error instanceof Deno.errors.NotADirectory
      ) continue;
      throw error;
    }
    // A submodule or another checkout is a directory here.
    if (!info.isFile && !info.isSymlink) continue;
    // git still lists the files of a folder that a link has replaced.
    if (!await makeFolder(path.split("/").slice(0, -1).join("/"))) continue;
    // Copied already, when git listed it under both spellings of its folder.
    if (await exists(`${to}/${path}`)) continue;
    if (info.isFile) await Deno.copyFile(`${from}/${path}`, `${to}/${path}`);
    else {
      const target = await Deno.readLink(`${from}/${path}`);
      if (staysInside(path, target)) {
        await Deno.symlink(target, `${to}/${path}`);
      }
    }
  }
}

/** Runs quality in a copy. Tests pass a stand-in. */
export type RunQuality = (
  copy: string,
  deadline: Deadline,
) => Promise<Finished>;

const swampQuality: RunQuality = (copy, deadline) =>
  swamp(
    ["extension", "quality", "manifest.yaml", "--repo-dir", copy, "--json"],
    deadline,
    copy,
  );

const NOT_FINISHED = "it did not finish in time. Run the review again.";

/**
 * Find the checkout of `extension` under `root`, copy it, and score the copy.
 * Every way this can fall short is an answer, not an error: the registry's
 * score still stands.
 */
export async function localScore(
  extension: string,
  repository: string | null,
  root: string,
  deadline: Deadline,
  quality: RunQuality = swampQuality,
): Promise<LocalRead> {
  const home = Deno.env.get("HOME") ?? "";
  const base = (/^~(?=\/|$)/.test(root) ? root.replace("~", home) : root)
    .replace(/\/+$/, "");
  /** A path as it is shown: the home folder is private. */
  const tilde = (s: string) => home ? s.replaceAll(home, "~") : s;
  if (!repository) {
    return {
      kind: "missing",
      reason:
        `the registry names no repository, so there is no folder to look for in ${
          tilde(base)
        }.`,
    };
  }
  const folder = folderName(repository);
  if (!folder) {
    return {
      kind: "missing",
      reason: `${
        clean(repository, 200)
      } doesn't name a repository, so there is no folder to look for in ${
        tilde(base)
      }.`,
    };
  }
  const dir = `${base}/${folder}`;
  const where = tilde(dir);
  const missing = (reason: string): LocalRead => ({
    kind: "missing",
    reason: `looked in ${where}, ${reason}`,
  });
  let copy: string | null = null;
  const hide = (s: string) => tilde(copy ? s.replaceAll(copy, where) : s);
  try {
    let real: string;
    try {
      real = await Deno.realPath(dir);
    } catch {
      return missing("which doesn't exist.");
    }
    const top = await git(real, ["rev-parse", "--show-toplevel"], deadline);
    if (top?.replace(/\n$/, "") !== real) {
      return missing("which isn't a Git checkout.");
    }
    const origin = await git(real, ["remote", "get-url", "origin"], deadline);
    if (
      !origin || repositoryKey(origin) !== repositoryKey(repository)
    ) {
      return missing(
        `whose origin isn't ${clean(repository, 200)}.`,
      );
    }
    let manifest: string;
    try {
      manifest = await Deno.readTextFile(`${real}/manifest.yaml`);
    } catch {
      return missing("which has no manifest.yaml.");
    }
    const name = manifestValue(manifest, "name");
    if (name?.toLowerCase() !== extension.toLowerCase()) {
      return missing(
        `whose manifest.yaml is for ${clean(name ?? "no extension", 120)}.`,
      );
    }
    // Its real path, so every program names it the same way.
    copy = await Deno.realPath(
      await Deno.makeTempDir({ prefix: "harvester-score-" }),
    );
    const started = performance.now();
    await copyCheckout(real, copy, deadline);
    // Removing the copy takes no longer than making it did.
    const ran = await quality(
      copy,
      deadline.sooner(performance.now() - started),
    );
    if (ran.timedOut) return { kind: "failed", where, reason: NOT_FINISHED };
    const result = parseQuality(hide(ran.stdout));
    if (!result) {
      return {
        kind: "failed",
        where,
        reason: hide(swampError(ran.stderr)) || "swamp gave no score.",
      };
    }
    return {
      kind: "read",
      where,
      version: manifestValue(manifest, "version"),
      quality: result,
    };
  } catch (error) {
    if (error instanceof OutOfTime) {
      return { kind: "failed", where, reason: NOT_FINISHED };
    }
    const reason = error instanceof Error ? error.message : String(error);
    return { kind: "failed", where, reason: clean(hide(reason)) };
  } finally {
    // Something still writing in the copy must not cost the answer.
    if (copy) await Deno.remove(copy, { recursive: true }).catch(() => {});
  }
}

/** How reviewScore reads its facts. Tests pass a stub. */
export interface ScoreSource {
  /** The registry entry; null when the registry has no such extension. */
  info(
    extension: string,
    deadline: Deadline,
  ): Promise<Record<string, unknown> | null>;
  /** The checkout's score, or why there is none. */
  local(
    extension: string,
    repository: string | null,
    root: string,
    deadline: Deadline,
  ): Promise<LocalRead>;
}

/** The real registry and the real checkout. */
export const swampScore: ScoreSource = {
  info: async (extension, deadline) =>
    readInfo(
      await swamp(["extension", "info", extension, "--json"], deadline),
    ),
  local: (extension, repository, root, deadline) =>
    localScore(extension, repository, root, deadline),
};
