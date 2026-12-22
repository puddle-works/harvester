/**
 * Tests for finding, copying and scoring a checkout, against real throwaway
 * Git checkouts and a stand-in for swamp.
 *
 * Run with: make test
 */
import {
  assert,
  assertEquals,
  assertRejects,
  assertStringIncludes,
  assertThrows,
} from "jsr:@std/assert@1";
import {
  childEnv,
  copyCheckout,
  Deadline,
  finish,
  type Finished,
  folderName,
  localScore,
  OutOfTime,
  readInfo,
  repositoryKey,
  type RunQuality,
} from "./score_source.ts";

const REPO = "https://github.com/acme/tool";
const RESULT = JSON.stringify({
  maxEarnablePoints: 1,
  factors: [{
    id: "description",
    earnedPoints: 1,
    maxPoints: 1,
    status: "earned",
  }],
});
const printed = (stdout: string, change: Partial<Finished> = {}): Finished => ({
  success: true,
  timedOut: false,
  stdout,
  stderr: "",
  ...change,
});
const scored: RunQuality = () => Promise.resolve(printed(RESULT));

async function git(dir: string, ...args: string[]): Promise<string> {
  const out = await new Deno.Command("git", {
    args: ["-C", dir, ...args],
    clearEnv: true,
    env: {
      PATH: Deno.env.get("PATH") ?? "",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
      GIT_OPTIONAL_LOCKS: "0",
    },
  }).output();
  assert(out.success, new TextDecoder().decode(out.stderr));
  return new TextDecoder().decode(out.stdout);
}

/** A folder of checkouts holding `tool`, removed afterwards. */
async function withCheckout(
  body: (root: string, dir: string) => Promise<void>,
  origin = "git@github.com:Acme/tool.git",
) {
  const root = await Deno.realPath(await Deno.makeTempDir());
  const dir = `${root}/tool`;
  try {
    await Deno.mkdir(`${dir}/sub`, { recursive: true });
    await git(dir, "init", "-q");
    await git(dir, "remote", "add", "origin", origin);
    await Deno.writeTextFile(
      `${dir}/manifest.yaml`,
      `manifestVersion: 1\nname: "@acme/tool"\nversion: '1.2.3' # now\n`,
    );
    await Deno.writeTextFile(`${dir}/.gitignore`, "ignored.txt\n.swamp/\n");
    await Deno.writeTextFile(`${dir}/sub/code.ts`, "committed");
    await Deno.writeTextFile(`${dir}/gone.ts`, "gone");
    await git(dir, "add", "-A");
    await git(
      dir,
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@example.com",
      "commit",
      "-qm",
      "x",
    );
    await body(root, dir);
  } finally {
    await Deno.remove(root, { recursive: true });
  }
}

/** Every file under `dir` with its text, .git included. */
async function snapshot(dir: string, at = ""): Promise<string[]> {
  const out: string[] = [];
  for await (const entry of Deno.readDir(`${dir}/${at}`)) {
    const path = `${at}${entry.name}`;
    if (entry.isDirectory) out.push(...await snapshot(dir, `${path}/`));
    else if (entry.isSymlink) {
      out.push(`${path} -> ${await Deno.readLink(`${dir}/${path}`)}`);
    } else {out.push(
        `${path}: ${
          btoa(String.fromCharCode(...await Deno.readFile(`${dir}/${path}`)))
        }`,
      );}
  }
  return out.sort();
}

const exists = (path: string) => Deno.lstat(path).then(() => true, () => false);
const run = (root: string, quality: RunQuality = scored, ms = 20_000) =>
  localScore("@acme/tool", REPO, root, new Deadline(ms), quality);

Deno.test("the checkout is the same after a run, and the copy holds its uncommitted state", async () => {
  await withCheckout(async (root, dir) => {
    await Deno.writeTextFile(`${dir}/sub/code.ts`, "not committed");
    await Deno.writeTextFile(`${dir}/new file.ts`, "untracked");
    await Deno.writeTextFile(`${dir}/staged.ts`, "staged");
    await git(dir, "add", "staged.ts");
    await Deno.writeTextFile(`${dir}/ignored.txt`, "secret");
    await Deno.remove(`${dir}/gone.ts`);
    await Deno.writeTextFile(`${root}/outside.txt`, "outside");
    await Deno.symlink("sub/code.ts", `${dir}/inside`);
    await Deno.symlink("../outside.txt", `${dir}/out`);
    await Deno.symlink(`${dir}/sub/code.ts`, `${dir}/absolute`);
    await Deno.symlink("../sub", `${dir}/sub/loop`);
    // Another checkout inside this one is not its source.
    await Deno.mkdir(`${dir}/nested`);
    await git(`${dir}/nested`, "init", "-q");
    const before = await snapshot(dir);
    const status = await git(dir, "status", "--porcelain");
    assertStringIncludes(status, "sub/code.ts");

    let copy = "";
    const got = await run(root, async (at) => {
      copy = at;
      assertEquals(
        await Deno.readTextFile(`${at}/sub/code.ts`),
        "not committed",
      );
      assertEquals(await Deno.readTextFile(`${at}/new file.ts`), "untracked");
      assertEquals(await Deno.readTextFile(`${at}/staged.ts`), "staged");
      for (
        const left of [
          "ignored.txt",
          "gone.ts",
          "out",
          "absolute",
          ".git",
          "nested",
        ]
      ) {
        assert(!await exists(`${at}/${left}`), `${left} was copied`);
      }
      // What quality might do: write its folder, change files, follow links.
      await Deno.mkdir(`${at}/.swamp`);
      await Deno.writeTextFile(`${at}/.swamp/cache`, "x");
      await Deno.writeTextFile(`${at}/manifest.yaml`, "changed");
      await Deno.writeTextFile(`${at}/inside`, "through the link");
      await Deno.writeTextFile(
        `${at}/sub/loop/code.ts`,
        "through the folder link",
      );
      return printed(RESULT);
    });
    assertEquals(got.kind, "read");
    assertEquals(got.kind === "read" && got.version, "1.2.3");
    assertEquals(await snapshot(dir), before);
    assertEquals(await git(dir, "status", "--porcelain"), status);
    assertEquals(await Deno.readTextFile(`${root}/outside.txt`), "outside");
    assert(copy && !await exists(copy), "the copy is still there");
  });
});

Deno.test("files behind a folder that a link has replaced are not copied", async () => {
  await withCheckout(async (root, dir) => {
    await Deno.mkdir(`${dir}/a/b`, { recursive: true });
    await Deno.writeTextFile(`${dir}/a/b/deep.ts`, "deep");
    await git(dir, "add", "-A");
    // sub leads out of the checkout, a to another folder in it.
    await Deno.mkdir(`${root}/elsewhere/b`, { recursive: true });
    await Deno.writeTextFile(`${root}/elsewhere/code.ts`, "outside");
    await Deno.remove(`${dir}/sub`, { recursive: true });
    await Deno.symlink("../elsewhere", `${dir}/sub`);
    await Deno.rename(`${dir}/a`, `${dir}/moved`);
    await Deno.symlink("moved", `${dir}/a`);
    const got = await run(root, async (at) => {
      assert(!await exists(`${at}/sub`), "sub was copied");
      assertEquals(await Deno.readTextFile(`${at}/moved/b/deep.ts`), "deep");
      assertEquals(await Deno.readLink(`${at}/a`), "moved");
      return printed(RESULT);
    });
    assertEquals(got.kind, "read", JSON.stringify(got));
  });
});

Deno.test("a folder that git spells two ways is still copied", async () => {
  await withCheckout(async (root, dir) => {
    // Git on a disk that ignores case lists both; elsewhere, Docs is just gone.
    await git(dir, "config", "core.ignorecase", "false");
    await Deno.mkdir(`${dir}/Docs`);
    await Deno.writeTextFile(`${dir}/Docs/a.md`, "a");
    await Deno.symlink("a.md", `${dir}/Docs/link`);
    // A read-only copy can't be written a second time.
    await Deno.writeTextFile(`${dir}/Docs/fixed.md`, "f");
    await Deno.chmod(`${dir}/Docs/fixed.md`, 0o444);
    await git(dir, "add", "-A");
    await Deno.rename(`${dir}/Docs`, `${dir}/docs`);
    await Deno.writeTextFile(`${dir}/docs/b.md`, "b");
    const got = await run(root, async (at) => {
      const copied = (await Array.fromAsync(Deno.readDir(at)))
        .find((e) => e.name.toLowerCase() === "docs")?.name;
      assertEquals(await Deno.readTextFile(`${at}/${copied}/link`), "a");
      assertEquals(await Deno.readTextFile(`${at}/${copied}/b.md`), "b");
      assertEquals(await Deno.readTextFile(`${at}/${copied}/fixed.md`), "f");
      return printed(RESULT);
    });
    assertEquals(got.kind, "read", JSON.stringify(got));
  });
});

Deno.test("copying stops while there is time left to remove the copy", async () => {
  await withCheckout(async (root, dir) => {
    const to = `${root}/copy`;
    await Deno.mkdir(to);
    // Plenty of time until the first file is there, then a sliver, never none.
    class Sliver extends Deadline {
      override left(): number {
        return [...Deno.readDirSync(to)].length > 0 ? 0.001 : 20_000;
      }
    }
    await assertRejects(
      () => copyCheckout(dir, to, new Sliver(20_000)),
      OutOfTime,
    );
    assertEquals([...Deno.readDirSync(to)].length, 1);
  });
});

Deno.test("quality leaves the time it takes to remove the copy", async () => {
  await withCheckout(async (root, dir) => {
    for (let i = 0; i < 1_500; i++) {
      await Deno.writeTextFile(`${dir}/sub/${i}.txt`, "x");
    }
    const deadline = new Deadline(20_000);
    let spare = 0;
    await localScore("@acme/tool", REPO, root, deadline, (_, left) => {
      spare = deadline.left() - left.left();
      return Promise.resolve(printed(RESULT));
    });
    assert(spare > 20, `only ${spare} ms spare`);
  });
});

Deno.test("the copy is removed when scoring fails, and the reason names the checkout", async () => {
  await withCheckout(async (root, dir) => {
    let copy = "";
    const real = async (at: string) => (copy = at, await Deno.realPath(at));
    const crash = await run(root, async (at) => {
      throw new Error(`broke in ${await real(at)}/x`);
    });
    assertEquals(crash.kind === "failed" && crash.reason, `broke in ${dir}/x`);
    assert(!await exists(copy));
    const refused = await run(root, async (at) =>
      printed("", {
        success: false,
        stderr: JSON.stringify({ error: `Not a repo: ${await real(at)}` }),
      }));
    assertEquals(
      refused.kind === "failed" && refused.reason,
      `Not a repo: ${dir}`,
    );
    assert(!await exists(copy));
  });
});

Deno.test("a score printed with exit 1 is still read", async () => {
  await withCheckout(async (root) => {
    const got = await run(root, () =>
      Promise.resolve(
        printed(RESULT, { success: false, stderr: '{"error":"would block"}' }),
      ));
    assertEquals(got.kind, "read");
  });
});

Deno.test("without a checkout of that extension, it says where it looked and why not", async () => {
  await withCheckout(async (root, dir) => {
    const never: RunQuality = () => {
      throw new Error("must not run");
    };
    const reason = async (extension: string, repo: string | null) => {
      const got = await localScore(
        extension,
        repo,
        root,
        new Deadline(20_000),
        never,
      );
      assertEquals(got.kind, "missing");
      return got.kind === "missing" ? got.reason : "";
    };
    assertEquals(
      await reason("@acme/tool", "https://github.com/acme/none"),
      `looked in ${root}/none, which doesn't exist.`,
    );
    assertEquals(
      await reason("@acme/tool", "https://github.com/other/tool"),
      `looked in ${dir}, whose origin isn't https://github.com/other/tool.`,
    );
    assertEquals(
      await reason("@acme/other", REPO),
      `looked in ${dir}, whose manifest.yaml is for @acme/tool.`,
    );
    for (const bad of [null, "https://github.com/acme/..", "nonsense"]) {
      assertStringIncludes(await reason("@acme/tool", bad), root);
    }
    // A plain folder inside another checkout is not a checkout.
    await Deno.mkdir(`${root}/plain`);
    await git(root, "init", "-q");
    assertEquals(
      await reason("@acme/tool", "https://github.com/acme/plain"),
      `looked in ${root}/plain, which isn't a Git checkout.`,
    );
    await Deno.remove(`${dir}/manifest.yaml`);
    assertEquals(
      await reason("@acme/tool", REPO),
      `looked in ${dir}, which has no manifest.yaml.`,
    );
  });
});

Deno.test("the home folder is shown as ~, in the setting and in every answer", async () => {
  await withCheckout(async (root, dir) => {
    const home = Deno.env.get("HOME");
    Deno.env.set("HOME", root);
    try {
      const got = await run(
        "~",
        () =>
          Promise.resolve(
            printed(RESULT.replace('"description"', `"${dir}/a"`)),
          ),
      );
      assertEquals(got.kind === "read" && got.where, "~/tool");
      assert(!JSON.stringify(got).includes(root), JSON.stringify(got));
      const none = await localScore(
        "@acme/tool",
        "https://github.com/a/b",
        "~/",
        new Deadline(9_000),
      );
      assertEquals(
        none.kind === "missing" && none.reason,
        "looked in ~/b, which doesn't exist.",
      );
    } finally {
      if (home === undefined) Deno.env.delete("HOME");
      else Deno.env.set("HOME", home);
    }
  });
});

const sh = (script: string) =>
  new Deno.Command("sh", {
    args: ["-c", script],
    stdin: "null",
    stdout: "piped",
    stderr: "piped",
  }).spawn();

Deno.test("a quality run that never ends is stopped at the deadline, and the copy goes", async () => {
  await withCheckout(async (root) => {
    let copy = "";
    const started = performance.now();
    // The registry's share of the time is already gone when this starts.
    const deadline = new Deadline(1_500);
    await new Promise((resolve) => setTimeout(resolve, 500));
    // sleep is sh's own child: killing sh leaves it holding the output.
    const got = await localScore(
      "@acme/tool",
      REPO,
      root,
      deadline,
      (at, left) => {
        copy = at;
        return finish(sh("sleep 6; echo late"), left);
      },
    );
    const took = performance.now() - started;
    assert(took < 3_000, `took ${took} ms`);
    assertEquals(
      got.kind === "failed" && got.reason,
      "it did not finish in time. Run the review again.",
    );
    assert(copy && !await exists(copy));
  });
});

Deno.test("output is read whole, and a child left holding it doesn't delay the answer", async () => {
  const started = performance.now();
  const held = await finish(sh("sleep 6 & echo done"), new Deadline(5_000));
  assertEquals([held.success, held.timedOut, held.stdout], [
    true,
    false,
    "done\n",
  ]);
  assert(performance.now() - started < 3_000);
  const long = await finish(
    sh(
      "i=0; while [ $i -lt 20000 ]; do echo 0123456789; i=$((i+1)); done; echo e >&2; exit 3",
    ),
    new Deadline(20_000),
  );
  assertEquals([long.success, long.stdout.length, long.stderr], [
    false,
    220_000,
    "e\n",
  ]);
});

Deno.test("no time left before the copy is an answer too", async () => {
  await withCheckout(async (root) => {
    const got = await run(root, scored, 0);
    assertEquals(got.kind, "failed");
  });
});

Deno.test("only a missing extension is an answer; any other registry failure is an error", () => {
  const failed = (error: string) =>
    printed("", { success: false, stderr: JSON.stringify({ error }) });
  assertEquals(readInfo(printed('{"name":"@acme/tool"}')), {
    name: "@acme/tool",
  });
  assertEquals(
    readInfo(failed("Extension @acme/none not found in the registry.")),
    null,
  );
  assertThrows(() => readInfo(failed("Not signed in")), Error, "Not signed in");
  assertThrows(
    () => readInfo(printed("", { success: false, timedOut: true })),
    Error,
    "did not answer in time",
  );
});

Deno.test("programs don't inherit settings that point at other files, and keep the login's", () => {
  assertEquals(
    childEnv({
      PATH: "/bin",
      HOME: "/h",
      SWAMP_CONFIG_DIR: "/c",
      SWAMP_API_KEY: "k",
      SWAMP_REPO_DIR: "/r",
      SWAMP_EXTENSIONS_DIR: "/e",
      SWAMP_MODELS_DIR: "/m",
      SWAMP_BEHAVIORS_DIR: "/b",
      GIT_DIR: "/g",
      GIT_INDEX_FILE: "/i",
    }),
    {
      PATH: "/bin",
      HOME: "/h",
      SWAMP_CONFIG_DIR: "/c",
      SWAMP_API_KEY: "k",
      GIT_OPTIONAL_LOCKS: "0",
    },
  );
});

Deno.test("one repository's spellings compare equal, and name one folder", () => {
  for (
    const url of [
      "https://github.com/Acme/Tool",
      "https://github.com/acme/tool.git",
      "https://user@github.com/acme/tool/",
      "git@github.com:acme/tool.git",
      "ssh://git@github.com:22/acme/tool.git",
      "https://github.com/acme/tool/tree/main/packages/x",
    ]
  ) assertEquals(repositoryKey(url), "github.com/acme/tool", url);
  assertEquals(folderName("https://github.com/acme/My-Tool.git"), "My-Tool");
  assertEquals(folderName("https://github.com/acme/tool/tree/main/x"), "tool");
  assertEquals(folderName("https://gitlab.com/a/b/c"), "c");
  assertEquals(folderName("https://github.com/tool/tool"), "tool");
  for (
    const bad of [
      "",
      "tool",
      "https://github.com/acme",
      "https://github.com/a/..",
      "https://github.com/a/b c",
    ]
  ) {
    assertEquals(folderName(bad), null, bad);
  }
});
