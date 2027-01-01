/**
 * @puddleworks/harvester — reconciles what people and agents need with what
 * already exists, and moves swamp extensions through the stages of Matthew
 * Skelton's harvesting diagram (Team Topologies, Conflux 2024).
 *
 * `need`, `importCapture` and `importDredge` record needs; `discover` and
 * `offer` fill a catalogue of capabilities; `reconcile` matches the two
 * without a model and recommends reuse, compose, adapt, build or defer, with
 * the evidence (see `_lib/demand_model.ts` and ADR 0012). It drafts Capture
 * work requests and logs none.
 *
 * It records and reports; a person decides. It never deprecates, transfers or
 * contacts anyone. `track` takes any extension the registry has, in any
 * collective, and names the team that built it and the team adopting it; it
 * only reads the registry. Only the username (or a collective token's
 * collective) and `collectives` are read from the account, to scope the
 * report's inventory and `assessSupply`.
 *
 * `assessSupply` also reads review files from public GitHub over HTTPS, or
 * from an Amp-hosted repository with a shallow git clone. It drafts GitHub
 * issues and opens none: it never runs `gh`.
 *
 * `checkCapture` asks a Capture behavior in the same repository whether a
 * call's need is already requested. It can report matches without adding a
 * requester, or add the call's platform to a close match. It never logs a new
 * request.
 *
 * `reviewScore` puts one extension's registry score beside a local
 * `swamp extension quality` run and says what would earn each missing point.
 * It scores a temporary copy of the checkout, so the checkout never changes,
 * and it touches no stage or evidence.
 *
 * Output: a `candidates` resource holding every tracked extension, the weekly
 * `report` as a markdown file and as an HTML page, and the latest supply-side
 * assessment as the `supply` resource and the `supplyReport` markdown file, and
 * the latest score review as the `score` resource.
 *
 * @module
 */
import { z } from "npm:zod@4";
import {
  addReading,
  advance,
  agree,
  type Agreement,
  answerCall,
  type Candidate,
  type CapabilityCall,
  type CaptureCheck,
  type CaptureMatch,
  captureRef,
  closeCall,
  collectiveOf,
  decide,
  judgeMatches,
  keptRequest,
  newCandidate,
  noConsents,
  openCall,
  type Outcome,
  parseInfo,
  parseWhoami,
  type Party,
  readToday,
  record,
  type RegistryFacts,
  type Stage,
} from "./_lib/harvest.ts";
import {
  ampRepository,
  assess,
  type Assessment,
  githubRepository,
  parseReviewFiles,
  parseSupply,
  renderSupply,
  type Review,
  type ReviewFile,
} from "./_lib/supply.ts";
import {
  notInRegistry,
  parseRegistryScore,
  reviewScore,
} from "./_lib/score.ts";
import { Deadline, type ScoreSource, swampScore } from "./_lib/score_source.ts";
import {
  captureList,
  type CaptureListPort,
  criteriaArg,
  type DemandCtx,
  demandFiles,
  demandResources,
  type DiscoveryPort,
  loadLedger,
  NeedStatusSchema,
  Now,
  OPEN_REQUEST,
  saveLedger,
  swampDiscovery,
} from "./_lib/demand_model.ts";
import {
  addNeed,
  type CapabilityKind,
  markRemoved,
  needsCheck,
  observe,
  observeLocal,
  queryOf,
  type Reading,
  reconcile,
  resolveNeed,
  type SupplyEvent,
  verifyCapability,
} from "./_lib/reconcile.ts";
import { renderDemand } from "./_lib/demand_report.ts";
import { parseCaptureList, parseDredge } from "./_lib/demand_sources.ts";
import {
  type CollectiveInventory,
  renderReport,
  renderReportHtml,
} from "./_lib/report.ts";

/** The model's one setting, used by reviewScore alone. */
export const GlobalArgsSchema = z.object({
  checkoutsDir: z.string().regex(
    /^(?:~|\/|~\/.*|\/.*)$/,
    "checkoutsDir must be a full path, or start with ~/",
  ).default("~/dev").describe(
    "The folder that holds your source checkouts, each named after its repository. reviewScore looks here for the extension's source.",
  ),
});

/** The most reviewScore takes. puddlerouter gives a whole answer 15 seconds. */
const SCORE_TIMEOUT_MS = 8_000;

const StageSchema = z.number().int().min(0).max(6);
const OutcomeSchema = z.enum([
  "active",
  "deferred",
  "declined",
  "adopted",
  "retired",
]);
const AgreementSchema = z.enum(["collaboration", "adoption"]);
const PartySchema = z.enum(["platform", "source"]);
const ConsentSchema = z.object({ by: z.string(), at: z.string() }).nullable()
  .default(null);
// Records written before each party agreed separately have no consents.
const HandshakeSchema = z.object({
  platform: ConsentSchema,
  source: ConsentSchema,
}).default(() => ({ platform: null, source: null }));

const CandidateSchema = z.object({
  extension: z.string(),
  // Records made before teams were named have none.
  sourceTeam: z.string().nullable().default(null),
  adoptingTeam: z.string().nullable().default(null),
  stage: StageSchema,
  cycle: z.number().int(),
  // Old labels and free-text decisions cannot establish mutual agreement.
  outcome: OutcomeSchema.default("active"),
  decisions: z.array(z.object({
    outcome: OutcomeSchema,
    note: z.string(),
    at: z.string(),
  })).default([]),
  trackedAt: z.string(),
  stageEnteredAt: z.string(),
  steward: z.string().nullable(),
  platform: z.string().nullable().default(null),
  requestRef: z.string().nullable(),
  callId: z.string().nullable().default(null),
  discoveryNotes: z.string().nullable().default(null),
  flowEvidence: z.string().nullable().default(null),
  valueStatement: z.string().nullable(),
  showcases: z.array(z.object({ where: z.string(), at: z.string() })),
  interest: z.string().nullable().default(null),
  negotiationNotes: z.string().nullable(),
  // Records from before inspections were required have none.
  inspection: z.object({
    notes: z.string(),
    at: z.string(),
    seen: z.array(z.enum(["licence", "repository", "score"])),
  }).nullable().default(null),
  collaborationAgreement: z.string().nullable().default(null),
  collaborationNotes: z.string().nullable().default(null),
  adoptionAgreement: z.string().nullable().default(null),
  consents: z.object({
    collaboration: HandshakeSchema,
    adoption: HandshakeSchema,
  }).default(noConsents),
  offeringRef: z.string().nullable().default(null),
  reuseNotes: z.string().nullable().default(null),
  decision: z.string().nullable(),
  credit: z.string().nullable(),
  baselinePulls: z.number().nullable(),
  readings: z.array(
    z.object({ at: z.string(), pullCount: z.number(), stage: StageSchema }),
  ),
  history: z.array(
    z.object({
      from: StageSchema,
      to: StageSchema,
      at: z.string(),
      note: z.string(),
    }),
  ),
  facts: z.object({
    latestVersion: z.string().nullable(),
    labels: z.array(z.string()),
    license: z.string().nullable(),
    repositoryVerified: z.boolean(),
    scorePercentage: z.number().nullable(),
    pullCount: z.number(),
  }).nullable(),
});

const CallSchema = z.object({
  id: z.string(),
  need: z.string(),
  platform: z.string(),
  openedAt: z.string(),
  closedAt: z.string().nullable(),
  closeNote: z.string().nullable(),
  // Calls posted before follows existed follow from nothing.
  follows: z.string().nullable().default(null),
  // Calls checked against Capture before checkCapture existed have none.
  capture: z.object({
    checkedAt: z.string(),
    outcome: z.enum(["added", "possible", "none", "failed", "settled"]),
    request: z.object({
      id: z.string(),
      number: z.number().int().nullable(),
      title: z.string(),
      status: z.string(),
      score: z.number(),
      askedBy: z.number().int(),
    }).nullable(),
    error: z.string().nullable(),
    // Checks recorded before settleCapture existed carry no note.
    note: z.string().nullable().default(null),
  }).nullable().default(null),
});

/** What is stored: every tracked extension by name, and the open calls. */
export const CandidatesSchema = z.object({
  candidates: z.record(z.string(), CandidateSchema),
  // Older stored versions have no calls.
  calls: z.record(z.string(), CallSchema).default({}),
});

/** How the model reads the registry. Tests pass a stub. */
export interface RegistryPort {
  whoami(): Promise<{ username: string; collectives: string[] }>;
  info(extension: string): Promise<RegistryFacts>;
  list(collective: string): Promise<string[]>;
}

/** The longest a registry read through the swamp CLI may take. */
const REGISTRY_TIMEOUT_MS = 30_000;

async function swampJson(args: string[]): Promise<Record<string, unknown>> {
  const out = await new Deno.Command("swamp", {
    args: [...args, "--json"],
    stdin: "null",
    stdout: "piped",
    stderr: "piped",
    signal: AbortSignal.timeout(REGISTRY_TIMEOUT_MS),
  }).output();
  if (!out.success) {
    throw new Error(
      `swamp ${args.join(" ")} failed: ${new TextDecoder().decode(out.stderr)}`,
    );
  }
  return JSON.parse(new TextDecoder().decode(out.stdout));
}

/**
 * How checkCapture asks Capture, through its find_similar and add_requester
 * methods. Tests pass a stub.
 */
export interface CapturePort {
  similar(text: string, sourceRef: string): Promise<CaptureMatch[]>;
  addRequester(
    id: string,
    requester: { name: string; sourceRef: string; note: string },
  ): Promise<void>;
}

const CAPTURE_TIMEOUT_MS = 30_000;
/**
 * How many matches checkCapture asks find_similar for: Capture's most. A
 * list this long may have cut off the request a call belongs to.
 */
export const SIMILAR_MAX = 20;
/** A behavior name or email; anything else never becomes an argument. */
const BEHAVIOR_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;

const SimilarSchema = z.object({
  format: z.literal("puddleworks.dev/capture-similar/v1"),
  matches: z.array(z.object({
    id: z.string(),
    number: z.number().int().nullable(),
    title: z.string(),
    status: z.string(),
    score: z.number(),
    askedBy: z.number().int(),
  })),
});

/** Why a call added to a request Capture no longer lists keeps its record. */
const NOT_LISTED_ADDED =
  "Capture no longer lists this request, perhaps closed as a duplicate; the call stays with it.";
/** Why a failed add to a request Capture no longer lists isn't tried again. */
const NOT_LISTED_FAILED =
  "Capture no longer lists this request, so adding to it isn't tried again; a person decides where the call belongs.";

/** Runs swamp with `args` in `cwd`. Tests pass a fake to check the argv. */
export type SwampExec = (
  args: string[],
  cwd?: string,
) => Promise<{ success: boolean; stdout: Uint8Array; stderr: Uint8Array }>;

const swampExec: SwampExec = (args, cwd) =>
  new Deno.Command("swamp", {
    args,
    ...(cwd && { cwd }),
    stdin: "null",
    stdout: "piped",
    stderr: "piped",
    signal: AbortSignal.timeout(CAPTURE_TIMEOUT_MS),
  }).output();

/**
 * Capture's behavior named `behavior`, run as its own swamp run with inputs
 * as JSON, never through a shell. `as` is who acts in Capture; blank uses
 * Capture's defaultAs.
 */
export function swampCapture(
  behavior: string,
  as: string,
  { cwd, exec = swampExec }: { cwd?: string; exec?: SwampExec } = {},
): CapturePort {
  if (!BEHAVIOR_NAME.test(behavior)) {
    throw new Error(`'${behavior}' is not a behavior name.`);
  }
  const run = async (method: string, input: Record<string, unknown>) => {
    const out = await exec([
      "behavior",
      "run",
      behavior,
      method,
      "--input",
      JSON.stringify(as ? { ...input, as } : input),
      "--literal-inputs",
      "--json",
    ], cwd);
    const dec = new TextDecoder();
    if (!out.success) {
      throw new Error(
        `Capture's ${method} failed: ${dec.decode(out.stderr).slice(0, 500)}`,
      );
    }
    return JSON.parse(dec.decode(out.stdout)) as { dataArtifacts?: unknown };
  };
  return {
    similar: async (text, sourceRef) => {
      const out = await run("find_similar", {
        text,
        sourceRef,
        max: SIMILAR_MAX,
      });
      const artifact = Array.isArray(out.dataArtifacts)
        ? out.dataArtifacts.find((a) => a?.name === "similar-latest")
        : undefined;
      return SimilarSchema.parse(artifact?.attributes).matches;
    },
    addRequester: async (id, requester) => {
      await run("add_requester", { id, ...requester });
    },
  };
}

/** The real registry, read through the swamp CLI. */
export const swampRegistry: RegistryPort = {
  whoami: async () => parseWhoami(await swampJson(["auth", "whoami"])),
  info: async (extension) =>
    parseInfo(await swampJson(["extension", "info", extension])),
  list: async (collective) => {
    // The name becomes a subprocess argument; refuse anything but a slug.
    if (!/^[a-z0-9][a-z0-9_-]*$/i.test(collective)) {
      throw new Error(`'${collective}' is not a collective name.`);
    }
    const names = new Set<string>();
    const schema = z.object({
      extensions: z.array(z.object({ name: z.string() })),
      meta: z.object({ total: z.number().int().nonnegative() }),
    });
    for (let page = 1;; page++) {
      const result = schema.parse(
        await swampJson([
          "extension",
          "search",
          "--collective",
          collective,
          "--per-page",
          "100",
          "--page",
          String(page),
        ]),
      );
      const before = names.size;
      for (const extension of result.extensions) names.add(extension.name);
      if (names.size >= result.meta.total) return [...names];
      if (names.size === before) {
        throw new Error("Incomplete collective listing");
      }
    }
  },
};

/** Where the supply-side assessment reads its facts. Tests pass a stub. */
export interface SupplySource {
  /** The raw `swamp extension info --json` output. */
  info(extension: string): Promise<Record<string, unknown>>;
  /**
   * The repository's review files as text; null when they cannot be read.
   * Throws when the read failed for a reason that says nothing about the
   * repository, such as a rate limit, an outage or a timeout.
   */
  reviews(repository: string): Promise<ReviewFile[] | null>;
}

/** Longest a single network read may take. */
const FETCH_TIMEOUT_MS = 15_000;
/** Longest a git command may take. */
const GIT_TIMEOUT_MS = 60_000;
/** Largest review file read; larger ones are reported as not valid rubrics. */
const MAX_REVIEW_BYTES = 1_000_000;
/** Most review files read from one repository. */
const MAX_REVIEW_FILES = 20;

/** A status that says nothing about the repository itself. */
const transient = (status: number) =>
  status === 403 || status === 429 || status >= 500;

/** Read a body as text, or null if it is larger than the cap. */
async function cappedText(response: Response): Promise<string | null> {
  const length = Number(response.headers.get("content-length") ?? 0);
  if (length > MAX_REVIEW_BYTES) {
    await response.body?.cancel();
    return null;
  }
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_REVIEW_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return new TextDecoder().decode(all);
}

const RAW_HOST = "https://raw.githubusercontent.com/";

/**
 * Review files from a public GitHub repository, without credentials. Null
 * when the repository can't be read publicly; throws on a rate limit, an
 * outage or a timeout. Files are fetched only from raw.githubusercontent.com.
 */
export async function githubReviews(
  owner: string,
  repo: string,
  get: typeof fetch = fetch,
): Promise<ReviewFile[] | null> {
  const read = async (url: string, init: RequestInit = {}) => {
    const response = await get(url, {
      ...init,
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (transient(response.status)) {
      await response.body?.cancel();
      throw new Error(`GitHub refused the read (${response.status})`);
    }
    return response;
  };
  const api = `https://api.github.com/repos/${owner}/${repo}`;
  const listing = await read(`${api}/contents/swamp-extension-review`, {
    headers: { accept: "application/vnd.github+json" },
  });
  if (listing.status === 404) {
    await listing.body?.cancel();
    // A missing folder and a private repository look the same here.
    const exists = await read(api);
    await exists.body?.cancel();
    return exists.ok ? [] : null;
  }
  if (!listing.ok) {
    await listing.body?.cancel();
    return null;
  }
  const parsed = z.array(
    z.object({ name: z.string(), download_url: z.string().nullable() }),
  ).safeParse(await listing.json());
  // swamp-extension-review is a file, not a folder: not a valid rubric.
  if (!parsed.success) return [{ name: "swamp-extension-review", text: null }];
  const out: ReviewFile[] = [];
  for (const entry of parsed.data.slice(0, MAX_REVIEW_FILES)) {
    if (!entry.name.endsWith(".json") || !entry.download_url) continue;
    if (!entry.download_url.startsWith(RAW_HOST)) {
      // Never fetched from anywhere else.
      out.push({ name: entry.name, text: null });
      continue;
    }
    const file = await read(entry.download_url);
    if (!file.ok) {
      await file.body?.cancel();
      out.push({ name: entry.name, text: null });
      continue;
    }
    out.push({ name: entry.name, text: await cappedText(file) });
  }
  return out;
}

/**
 * Review files from an Amp-hosted repository: a shallow, blobless clone
 * without a checkout, with the runner's own git credentials, into a temporary
 * directory that is removed afterwards. Only the review files' blobs are
 * fetched. Null when the clone fails; throws when git times out.
 */
async function ampReviews(url: string): Promise<ReviewFile[] | null> {
  const dir = await Deno.makeTempDir({ prefix: "harvester-review-" });
  const git = async (args: string[]) => {
    const signal = AbortSignal.timeout(GIT_TIMEOUT_MS);
    const result = await new Deno.Command("git", {
      args,
      stdin: "null",
      stdout: "piped",
      // Piped stderr would be held open by git-remote-http after git is
      // killed, so .output() would outlive the timeout.
      stderr: "null",
      signal,
      env: {
        // Never wait for a password prompt.
        GIT_TERMINAL_PROMPT: "0",
        // Give up on a transfer slower than 1 kB/s for 30 s.
        GIT_HTTP_LOW_SPEED_LIMIT: "1000",
        GIT_HTTP_LOW_SPEED_TIME: "30",
      },
    }).output();
    if (signal.aborted) throw new Error(`git ${args[0]} timed out`);
    return result;
  };
  try {
    const clone = await git([
      "clone",
      "--quiet",
      "--depth",
      "1",
      "--filter=blob:none",
      "--no-checkout",
      "--",
      url,
      dir,
    ]);
    if (!clone.success) return null;
    // Blob entries only, with their sizes: a folder or link named *.json is
    // not a rubric, and an oversized blob is never read.
    const listed = await git([
      "-C",
      dir,
      "ls-tree",
      "-z",
      "--long",
      "HEAD",
      "swamp-extension-review/",
    ]);
    if (!listed.success) return null;
    const out: ReviewFile[] = [];
    // -z: paths are not quoted, so unusual names are read as they are.
    const lines = new TextDecoder().decode(listed.stdout).split("\0")
      .filter((line) => line.endsWith(".json")).slice(0, MAX_REVIEW_FILES);
    for (const line of lines) {
      const match = /^(\d+) (\w+) ([0-9a-f]+) +(-|\d+)\t(.+)$/s.exec(line);
      if (!match) continue;
      const [, mode, type, sha, size, path] = match;
      const name = path.slice(path.lastIndexOf("/") + 1);
      if (
        type !== "blob" || mode === "120000" || Number(size) > MAX_REVIEW_BYTES
      ) {
        out.push({ name, text: null });
        continue;
      }
      const file = await git(["-C", dir, "cat-file", "blob", sha]);
      out.push({
        name,
        text: file.success ? new TextDecoder().decode(file.stdout) : null,
      });
    }
    return out;
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

/** The registry through the swamp CLI; review files from GitHub or Amp. */
export const swampSupply: SupplySource = {
  info: (extension) => swampJson(["extension", "info", extension]),
  reviews: (repository) => {
    const amp = ampRepository(repository);
    if (amp) return ampReviews(amp);
    const github = githubRepository(repository);
    // Other hosts are never tried; the assessment says so.
    if (!github) return Promise.resolve(null);
    return githubReviews(github.owner, github.repo);
  },
};

interface Ctx {
  /** The behavior's settings. */
  globalArgs?: { checkoutsDir?: string };
  /** The swamp repository the method runs in. */
  repoDir?: string;
  readResource?: (name: string) => Promise<Record<string, unknown> | null>;
  writeResource: (
    spec: string,
    name: string,
    data: Record<string, unknown>,
  ) => Promise<unknown>;
  createFileWriter: (
    spec: string,
    name: string,
  ) => { writeText: (text: string) => Promise<unknown> };
  logger: {
    info: (msg: string, props: Record<string, unknown>) => void;
    warn: (msg: string, props: Record<string, unknown>) => void;
  };
}

type Store = Record<string, Candidate>;
type State = { candidates: Store; calls: Record<string, CapabilityCall> };

async function load(context: Ctx): Promise<State> {
  const stored = await context.readResource?.("candidates");
  return CandidatesSchema.parse(stored ?? { candidates: {} }) as State;
}

async function save(context: Ctx, state: State) {
  const handle = await context.writeResource("candidates", "candidates", {
    candidates: state.candidates,
    calls: state.calls,
  });
  return { dataHandles: [handle] };
}

function tracked(store: Store, extension: string): Candidate {
  // Own keys only: "constructor" or "toString" would match any object.
  const c = Object.hasOwn(store, extension) ? store[extension] : undefined;
  if (!c) throw new Error(`${extension} is not tracked. Run 'track' first.`);
  return c;
}

const Registry = z.any().optional().describe("Test hook: a registry stub.");
const Supply = z.any().optional().describe("Test hook: a supply source stub.");

const BarrierSchema = z.object({ key: z.string(), text: z.string() });
const SupplySchema = z.object({
  takenAt: z.string(),
  collectives: z.array(z.string()),
  unreadable: z.array(z.string()),
  // Older assessments predate this field.
  unchecked: z.array(z.string()).default([]),
  // Earlier assessments have no coverage summary until the next run.
  uncheckedCount: z.number().int().nonnegative().optional(),
  partial: z.boolean().optional(),
  assessments: z.array(z.object({
    extension: z.string(),
    version: z.string().nullable(),
    review: z.object({
      version: z.string(),
      reviewedAt: z.string(),
      issues: z.array(z.string()),
    }).nullable(),
    reviewChecked: z.boolean().default(true),
    barriers: z.array(BarrierSchema),
    // A GitHub issue for a person to open in the extension's own repository.
    draft: z.object({
      title: z.string(),
      description: z.string(),
      repository: z.string().nullable(),
      externalRef: z.string(),
    }).nullable(),
  })),
});

const Score = z.any().optional().describe("Test hook: a score source stub.");

const PercentSchema = z.object({ percentage: z.number(), grade: z.string() });
const ScoreSchema = z.object({
  extension: z.string(),
  takenAt: z.string(),
  registry: z.object({
    name: z.string(),
    version: z.string().nullable(),
    repository: z.string().nullable(),
    repositoryVerified: z.boolean(),
    percentage: z.number().nullable(),
    grade: z.string().nullable(),
  }).nullable(),
  local: PercentSchema.extend({
    where: z.string(),
    version: z.string().nullable(),
    earnedPoints: z.number(),
    maxPoints: z.number(),
  }).nullable(),
  localNote: z.string(),
  gaps: z.array(z.object({
    id: z.string(),
    label: z.string(),
    points: z.number(),
    suggestion: z.string(),
    reaches: PercentSchema.nullable(),
  })),
  // The answer, line by line; empty when nothing is left to earn.
  items: z.array(z.object({ text: z.string() })),
});

/** The model type. */
export const model = {
  type: "@puddleworks/harvester",
  version: "2026.12.31.1",
  globalArguments: GlobalArgsSchema,
  upgrades: [
    {
      toVersion: "2026.11.06.3",
      description: "Links the repository; no schema changes.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.06.4",
      description: "Corrects the README; no schema changes.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.09.1",
      description: "Adds an HTML report file; no schema changes.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.12.1",
      description:
        "Adds calls for capabilities, negotiated adoption evidence and outcomes. Existing resource evidence is preserved; missing fields default on read without inferring adoption.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.13.1",
      description:
        "Adds the collective harvesting wave and untracked inventory. Stored evidence is unchanged. HTML reports now use the distinct weekly-html instance name.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.01.1",
      description:
        "Adds the platform's inspection, each party's own agreement to a trial and to adoption, retiring an adoption, and the supply-side assessment (assessSupply). Stored records load with no inspection and nobody's agreement; old agreement text is kept as terms, not read as consent.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.01.2",
      description:
        "track names the team that built the extension and the team adopting it (or the call it answers), refuses one team on both sides, and takes extensions in any collective, reading the registry only. Stored records load with no teams and report 'Teams not named'.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.02.1",
      description:
        "A call can name the adopted or retired extension it follows from (follows), and the report shows the link both ways. Stored calls load with follows null; nothing else changes.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.04.1",
      description:
        "assessSupply drafts a Beads task for the extension's own repository (title, description, repository, externalRef) instead of the inputs of @puddleworks/capture-log-request. It still creates nothing. Tracked extensions and calls are unchanged; the next assessSupply run writes drafts in the new shape.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.18.1",
      description:
        "checkCapture asks a Capture behavior whether an open call's need is already requested, adds the call's platform as a requester to a close match (minScore, 0.8), and records what it found on the call; the report shows it. Stored calls load with no check; nothing else changes.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.18.2",
      description:
        "checkCapture keeps a call with the request it was added to: a rerun never adds it to a second request, and a failed run keeps the link. It runs Capture in the swamp repository. Stored checks are unchanged.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.18.3",
      description:
        "checkCapture also keeps the request a failed add_requester tried, and tries it again next time; a request Capture no longer lists keeps the call's record as it was. Stored checks are unchanged.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.18.4",
      description:
        "checkCapture doesn't try a failed add again once Capture no longer lists that request, such as one closed as a duplicate; a person decides. Stored checks are unchanged.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.18.5",
      description:
        "assessSupply drafts a GitHub issue instead of a Beads task, with the same fields; the description now ends with the external reference, so a search of the repository's issues finds it. Stored assessments are unchanged; the next assessSupply run writes the new drafts.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.22.1",
      description:
        "Adds reviewScore, which compares one extension's registry score with a local quality run and says what would earn each missing point, its score resource, and the checkoutsDir setting (~/dev unless set). Everything stored is unchanged.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.28.1",
      description:
        "Adds a read-only Capture check and reports partial supply coverage, retrying unchecked extensions first. Existing calls and assessments are unchanged.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.31.1",
      description:
        "Adds demand and supply reconciliation: need, importCalls, importCapture, importDredge, offer, discover, reconcile, verify and resolve, the ledger and reconciliation resources and the demandReport file. " +
        "assessSupply issue drafts put @names and #numbers in code spans, checkCapture no longer retries a request Capture lists as a duplicate, asks Capture for 20 matches instead of 3, and settleCapture records what a person decided about a call's place in Capture (a Capture check gains note, null on checks stored before). Existing tracked extensions, calls and assessments are unchanged.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
  ],
  resources: {
    candidates: {
      description: "Every tracked extension, its stage, evidence and readings.",
      schema: CandidatesSchema,
      lifetime: "infinite" as const,
      // History lives inside the document, but keep many versions anyway.
      garbageCollection: 200,
    },
    supply: {
      description:
        "The latest supply-side assessment: adoption barriers per extension in your own collectives, and a draft GitHub issue for each extension that has any. Harvester opens none of the issues.",
      schema: SupplySchema,
      lifetime: "infinite" as const,
      garbageCollection: 52,
    },
    score: {
      description:
        "The latest score review: one extension's registry score, its checkout's score, and what would earn each missing point.",
      schema: ScoreSchema,
      lifetime: "infinite" as const,
      garbageCollection: 52,
    },
    ...demandResources,
  },
  files: {
    report: {
      description: "The weekly stage report.",
      contentType: "text/markdown",
      lifetime: "infinite" as const,
      garbageCollection: 52,
    },
    supplyReport: {
      description:
        "The supply-side assessment as markdown: barriers per extension, then the GitHub issue drafts.",
      contentType: "text/markdown",
      lifetime: "infinite" as const,
      garbageCollection: 52,
    },
    reportHtml: {
      description:
        "The collective harvesting wave and evidence as an HTML page.",
      contentType: "text/html",
      lifetime: "infinite" as const,
      garbageCollection: 52,
    },
    ...demandFiles,
  },
  methods: {
    need: {
      description:
        "Record a need a person or agent has. Criteria are short phrases, each met when all its words appear in a capability (write a|b for alternatives); without them, each content word of the statement is one. A need that repeats an open one (same source ref, or criteria overlapping 60%) adds its source there instead.",
      arguments: z.object({
        statement: z.string().trim().min(1).max(500).describe(
          "What is needed, in the asker's words.",
        ),
        criteria: criteriaArg.describe(
          'What a capability must do, as a list or comma-separated text, such as "git history, secret|credential".',
        ),
        importance: z.coerce.number().int().min(1).max(5).default(3).describe(
          "1 nice to have to 5 blocking.",
        ),
        by: z.string().trim().min(1).max(200).describe(
          "Who asked: a person, team or agent.",
        ),
        kind: z.enum(["human", "agent"]).default("human").describe(
          "Whether a person or an agent asked.",
        ),
        ref: z.string().max(200).default("").describe(
          "The asker's own reference, such as a thread or issue URL.",
        ),
        id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,59}$/).optional().describe(
          "An id to use; default: from the statement.",
        ),
        _now: Now,
      }),
      execute: async (
        args: {
          statement: string;
          criteria?: string[];
          importance: number;
          by: string;
          kind: "human" | "agent";
          ref: string;
          id?: string;
          _now?: string;
        },
        context: DemandCtx,
      ) => {
        const now = args._now ?? new Date().toISOString();
        const ledger = await loadLedger(context);
        const { need, merged } = addNeed(ledger, {
          id: args.id,
          statement: args.statement,
          criteria: args.criteria,
          importance: args.importance,
          source: { kind: args.kind, ref: args.ref, by: args.by, at: now },
        }, now);
        context.logger.info(
          merged
            ? "Added {by} to need {id}: it repeats it ({count} sources)"
            : "Recorded need {id} with criteria {criteria}",
          {
            by: args.by,
            id: need.id,
            count: need.sources.length,
            criteria: need.criteria.join(", "),
          },
        );
        return { dataHandles: [await saveLedger(context, ledger)] };
      },
    },

    importCapture: {
      description:
        "Read Capture's requests (list_requests, capture-request-list/v1) and record each one that still wants something built as a need with a capture source. A rerun adds nothing twice; a closed request's status is updated on its need, which a person then resolves.",
      arguments: z.object({
        capture: z.string().default("capture").describe(
          "The name of the Capture behavior in this repository.",
        ),
        as: z.union([z.literal(""), z.email()]).default("").describe(
          "Who reads in Capture. Blank: Capture's defaultAs.",
        ),
        scope: z.enum(["mine", "available", "shared"]).default("mine").describe(
          "Which requests: Capture's list_requests scope.",
        ),
        _capture: z.any().optional().describe("Test hook: a Capture stub."),
        _now: Now,
      }),
      execute: async (
        args: {
          capture: string;
          as: string;
          scope: string;
          _capture?: CaptureListPort;
          _now?: string;
        },
        context: DemandCtx,
      ) => {
        const now = args._now ?? new Date().toISOString();
        const list = parseCaptureList(
          await captureList(args, context).list(args.scope),
        );
        const ledger = await loadLedger(context);
        let added = 0, merged = 0, closed = 0;
        for (const item of list.items) {
          const ref = `capture:${item.number ? `#${item.number}` : item.id}`;
          const existing = Object.values(ledger.needs).flatMap((n) => n.sources)
            .find((s) => s.kind === "capture" && s.ref === ref);
          if (existing) {
            if (existing.status !== item.status) {
              existing.status = item.status;
              if (!OPEN_REQUEST.has(item.status)) closed++;
            }
            continue;
          }
          if (!OPEN_REQUEST.has(item.status)) continue;
          const r = addNeed(ledger, {
            statement: item.title,
            source: {
              kind: "capture",
              ref,
              by: `Capture ${ref.slice(8)}`,
              at: now,
              status: item.status,
            },
          }, now);
          if (r.merged) merged++;
          else added++;
        }
        context.logger.info(
          "Capture: {added} new needs, {merged} repeats of existing needs, {closed} requests closed since{more}",
          {
            added,
            merged,
            closed,
            more: list.truncated ? " (more than 1000: not all read)" : "",
          },
        );
        return { dataHandles: [await saveLedger(context, ledger)] };
      },
    },

    importCalls: {
      description:
        "Record each open call for capabilities as a need with a call source naming the call and its platform, so calls are reconciled with everything else. A rerun adds nothing twice; a closed call's need keeps its history and is marked closed on its source, for a person to resolve.",
      arguments: z.object({ _now: Now }),
      execute: async (args: { _now?: string }, context: Ctx) => {
        const now = args._now ?? new Date().toISOString();
        const state = await load(context);
        const ledger = await loadLedger(context);
        let added = 0, merged = 0, closed = 0;
        for (const call of Object.values(state.calls)) {
          const ref = `call:${call.id}`;
          const existing = Object.values(ledger.needs).flatMap((n) => n.sources)
            .find((s) => s.kind === "call" && s.ref === ref);
          const status = call.closedAt ? "closed" : "open";
          if (existing) {
            if (existing.status !== status) {
              existing.status = status;
              if (call.closedAt) closed++;
            }
            continue;
          }
          if (call.closedAt) continue;
          const r = addNeed(ledger, {
            statement: call.need,
            source: {
              kind: "call",
              ref,
              by: call.platform,
              at: call.openedAt,
              status,
            },
          }, now);
          if (r.merged) merged++;
          else added++;
        }
        context.logger.info(
          "Calls: {added} new needs, {merged} repeats of existing needs, {closed} calls closed since",
          { added, merged, closed },
        );
        return { dataHandles: [await saveLedger(context, ledger)] };
      },
    },

    importDredge: {
      description:
        "Record Dredge's candidates as needs. Reads one puddleworks.dev/dredge-candidates/v1 document (the file candidate-inbox sends), checks its count and checksum, and gives each candidate a dredge source counted by its thread count. A document that doesn't check out records nothing.",
      arguments: z.object({
        path: z.string().trim().min(1).max(1000).describe(
          "The dredge-candidates/v1 JSON file.",
        ),
        minSwampability: z.coerce.number().min(0).max(10).default(6).describe(
          "Skip candidates Dredge scored lower than this for swampability.",
        ),
        _now: Now,
      }),
      execute: async (
        args: { path: string; minSwampability: number; _now?: string },
        context: DemandCtx,
      ) => {
        const now = args._now ?? new Date().toISOString();
        const doc = await parseDredge(await Deno.readTextFile(args.path));
        const ledger = await loadLedger(context);
        let added = 0, merged = 0, skipped = 0;
        for (const c of doc.candidates) {
          if (c.scores.swampability < args.minSwampability) {
            skipped++;
            continue;
          }
          const r = addNeed(ledger, {
            statement: c.title,
            criteria: undefined,
            importance: c.scores.swampability >= 8 ? 4 : 3,
            source: {
              kind: "dredge",
              ref: `dredge:${c.key}`,
              by: "Dredge",
              at: now,
              count: Math.max(1, c.threadCount),
              note: c.summary.slice(0, 500),
            },
          }, now);
          if (r.merged) merged++;
          else added++;
        }
        context.logger.info(
          "Dredge: {added} new needs, {merged} repeats, {skipped} below swampability {min}",
          { added, merged, skipped, min: args.minSwampability },
        );
        return { dataHandles: [await saveLedger(context, ledger)] };
      },
    },

    offer: {
      description:
        "Record a capability that isn't a swamp extension, such as open-source software or a commercial product, so it is matched like any other. Recording it installs nothing. Recording it again updates it and notes what changed.",
      arguments: z.object({
        name: z.string().regex(/^[@a-z0-9][a-z0-9._:/@-]{0,99}$/i).describe(
          "Its id, such as oss:trufflehog or product:snyk.",
        ),
        kind: z.enum(["software", "product"]).describe(
          "software: open source or other installable software; product: a commercial service.",
        ),
        description: z.string().trim().min(1).max(2000).describe(
          "What it does.",
        ),
        version: z.string().max(100).optional(),
        homepage: z.url().optional().describe(
          "Its documentation or product page.",
        ),
        license: z.string().max(100).optional(),
        labels: z.union([
          z.array(z.string().trim().min(1).max(50)).max(20),
          z.string().max(1000).transform((s) =>
            s.split(",").map((l) => l.trim()).filter(Boolean)
          ),
        ]).optional(),
        deprecated: z.string().max(500).optional().describe(
          "Why it should no longer be used, if so.",
        ),
        _now: Now,
      }),
      execute: async (
        args: {
          name: string;
          kind: CapabilityKind;
          description: string;
          version?: string;
          homepage?: string;
          license?: string;
          labels?: string[];
          deprecated?: string;
          _now?: string;
        },
        context: DemandCtx,
      ) => {
        const now = args._now ?? new Date().toISOString();
        if (args.name.startsWith("@")) {
          throw new Error("Extensions come from the registry: run discover.");
        }
        const ledger = await loadLedger(context);
        const events = observe(ledger, args.name, args.kind, "manual", {
          description: args.description,
          ...(args.version !== undefined && { version: args.version }),
          ...(args.homepage !== undefined && { homepage: args.homepage }),
          ...(args.license !== undefined && { license: args.license }),
          ...(args.labels !== undefined && { labels: args.labels }),
          deprecated: args.deprecated ?? null,
        }, now);
        context.logger.info("Offered {name}: {changes}", {
          name: args.name,
          changes: events.map((e) => e.change).join(", ") || "no change",
        });
        return { dataHandles: [await saveLedger(context, ledger)] };
      },
    },

    discover: {
      description:
        "Search the registry for every open need (or one), store what is found in the catalogue and note what is new, changed, deprecated, yanked or removed. A query searched within searchTtlHours isn't searched again unless force; info is read only for hits whose version or update time changed, and for capabilities an open need relies on. Then reads what this repository has pulled and configured.",
      arguments: z.object({
        need: z.string().optional().describe(
          "Only this need. Default: every open need.",
        ),
        force: z.union([
          z.boolean(),
          z.enum(["true", "false"]).transform((v) => v === "true"),
        ]).default(false).describe("Search even if searched recently."),
        searchTtlHours: z.coerce.number().min(0).max(24 * 30).default(24),
        _discovery: z.any().optional().describe("Test hook: a registry stub."),
        _now: Now,
      }),
      execute: async (
        args: {
          need?: string;
          force: boolean;
          searchTtlHours: number;
          _discovery?: DiscoveryPort;
          _now?: string;
        },
        context: DemandCtx,
      ) => {
        const now = args._now ?? new Date().toISOString();
        const port = args._discovery ??
          swampDiscovery({ cwd: context.repoDir });
        const ledger = await loadLedger(context);
        const open = Object.values(ledger.needs).filter((n) =>
          n.status === "open" && (!args.need || n.id === args.need)
        );
        if (args.need && open.length === 0) {
          throw new Error(`No open need '${args.need}'.`);
        }
        const events: SupplyEvent[] = [];
        const seen = new Set<string>();
        let searched = 0, skipped = 0, failed = 0;
        for (const query of new Set(open.map(queryOf))) {
          if (
            !args.force && !needsCheck(ledger, query, now, args.searchTtlHours)
          ) {
            skipped++;
            continue;
          }
          try {
            const hits = await port.search(query);
            searched++;
            for (const hit of hits) {
              seen.add(hit.name);
              const old = ledger.capabilities[hit.name];
              const fresh = !old || old.version !== hit.version ||
                old.updatedAt !== hit.updatedAt;
              const { name: _, ...reading } = hit;
              let full: Reading = reading;
              if (fresh) {
                try {
                  full = { ...reading, ...(await port.info(hit.name) ?? {}) };
                  ledger.searches[`info:${hit.name}`] = {
                    query: `info:${hit.name}`,
                    at: now,
                    ok: true,
                    found: [hit.name],
                    error: null,
                  };
                } catch (e) {
                  context.logger.warn("Couldn't read {name}: {error}", {
                    name: hit.name,
                    error: e instanceof Error ? e.message : String(e),
                  });
                }
              }
              events.push(
                ...observe(
                  ledger,
                  hit.name,
                  "extension",
                  "registry",
                  full,
                  now,
                ),
              );
            }
            ledger.searches[query] = {
              query,
              at: now,
              ok: true,
              found: hits.map((h) => h.name),
              error: null,
            };
          } catch (e) {
            failed++;
            const error = (e instanceof Error ? e.message : String(e)).slice(
              0,
              500,
            );
            context.logger.warn("Search for {query} failed: {error}", {
              query,
              error,
            });
            // Keep an earlier good search; record the failure only if none.
            if (!ledger.searches[query]?.ok) {
              ledger.searches[query] = {
                query,
                at: now,
                ok: false,
                found: [],
                error,
              };
            }
          }
        }
        // Recheck what open needs rely on, so a deprecation or removal is seen
        // even when no search lists it.
        const relied = new Set(
          open.flatMap((n) =>
            n.assessment?.candidates.map((c) => c.capability) ?? []
          ),
        );
        for (const name of relied) {
          const c = ledger.capabilities[name];
          if (!c || c.origin !== "registry" || seen.has(name)) continue;
          if (
            !args.force &&
            !needsCheck(ledger, `info:${name}`, now, args.searchTtlHours)
          ) {
            continue;
          }
          try {
            const info = await port.info(name);
            events.push(
              ...(info
                ? observe(ledger, name, "extension", "registry", info, now)
                : markRemoved(ledger, name, now)),
            );
            ledger.searches[`info:${name}`] = {
              query: `info:${name}`,
              at: now,
              ok: true,
              found: info ? [name] : [],
              error: null,
            };
          } catch (e) {
            context.logger.warn("Couldn't recheck {name}: {error}", {
              name,
              error: e instanceof Error ? e.message : String(e),
            });
          }
        }
        try {
          const local = await port.local();
          events.push(
            ...observeLocal(ledger, local.installed, local.configured, now),
          );
        } catch (e) {
          context.logger.warn(
            "Couldn't read what this repository has: {error}",
            {
              error: e instanceof Error ? e.message : String(e),
            },
          );
        }
        context.logger.info(
          "Discovered: {searched} searches, {skipped} skipped as recent, {failed} failed; {events} supply changes",
          { searched, skipped, failed, events: events.length },
        );
        return { dataHandles: [await saveLedger(context, ledger)] };
      },
    },

    reconcile: {
      description:
        "Reassess every open need against the catalogue and recommend reuse, compose, adapt, build or defer, with the evidence. Compares each with its last assessment to find needs that became satisfiable or regressed, and whom to tell. Writes the reconciliation record and the demand report; drafts Capture work requests for adapt and build, and logs none.",
      arguments: z.object({
        minDemand: z.coerce.number().min(1).max(100).default(3).describe(
          "Least demand (frequency × importance) that justifies building.",
        ),
        _now: Now,
      }),
      execute: async (
        args: { minDemand: number; _now?: string },
        context: DemandCtx,
      ) => {
        const now = args._now ?? new Date().toISOString();
        const ledger = await loadLedger(context);
        const result = reconcile(ledger, now, { minDemand: args.minDemand });
        const markdown = renderDemand(result, ledger);
        // The ledger last: if a write fails, the next run reassesses from the
        // same starting point instead of reporting nothing as changed.
        const handles = [
          await context.writeResource(
            "reconciliation",
            "current",
            result as unknown as Record<string, unknown>,
          ),
          await context.createFileWriter("demandReport", "demand-md").writeText(
            markdown,
          ),
          await saveLedger(context, ledger),
        ];
        context.logger.info(
          "Reconciled {needs} open needs: {newly} newly satisfiable, {regressed} regressed, {opportunities} to adapt or build",
          {
            needs: result.needs.filter((n) => n.status === "open").length,
            newly: result.newlySatisfiable.length,
            regressed: result.regressed.length,
            opportunities: result.opportunities.length,
          },
        );
        return { dataHandles: handles };
      },
    },

    verify: {
      description:
        "Record that a person checked a capability works here, and how. Only this makes a capability verified; installing or configuring it doesn't.",
      arguments: z.object({
        capability: z.string().trim().min(1).max(200),
        by: z.string().trim().min(1).max(200).describe("Who checked it."),
        note: z.string().trim().min(1).max(2000).describe(
          "How: what was run and what it showed.",
        ),
        _now: Now,
      }),
      execute: async (
        args: { capability: string; by: string; note: string; _now?: string },
        context: DemandCtx,
      ) => {
        const now = args._now ?? new Date().toISOString();
        const ledger = await loadLedger(context);
        verifyCapability(ledger, args.capability, args.by, args.note, now);
        return { dataHandles: [await saveLedger(context, ledger)] };
      },
    },

    resolve: {
      description:
        "Record a person's decision on a need: satisfied (naming the capability), deferred, declined, or open again. Decided needs keep their history and are no longer reassessed until reopened.",
      arguments: z.object({
        need: z.string().trim().min(1).max(100),
        outcome: NeedStatusSchema,
        capability: z.string().max(200).optional().describe(
          "For satisfied: the capability that meets it.",
        ),
        by: z.string().trim().min(1).max(200),
        note: z.string().trim().min(1).max(2000).describe("Why."),
        _now: Now,
      }),
      execute: async (
        args: {
          need: string;
          outcome: "open" | "satisfied" | "deferred" | "declined";
          capability?: string;
          by: string;
          note: string;
          _now?: string;
        },
        context: DemandCtx,
      ) => {
        const now = args._now ?? new Date().toISOString();
        const ledger = await loadLedger(context);
        resolveNeed(ledger, args.need, {
          outcome: args.outcome,
          capability: args.capability ?? null,
          by: args.by,
          note: args.note,
          at: now,
        });
        return { dataHandles: [await saveLedger(context, ledger)] };
      },
    },

    call: {
      description:
        "Post a call for a capability a platform needs (stage 0). No extension needs to exist yet; candidates answer it with 'answer'. Pass follows when using an adopted or retired extension led to the need.",
      arguments: z.object({
        id: z.string().describe(
          "Short lower-case id, such as fast-onboarding.",
        ),
        need: z.string().trim().min(1).max(500).describe(
          "The capability needed and who would use it.",
        ),
        platform: z.string().trim().min(1).max(200).describe(
          "The platform area posting the call.",
        ),
        follows: z.string().optional().describe(
          "A tracked extension, adopted or since retired, whose use led to this need (the diagram's 6 to 0 arrow).",
        ),
      }),
      execute: async (
        args: { id: string; need: string; platform: string; follows?: string },
        context: Ctx,
      ) => {
        const state = await load(context);
        state.calls[args.id] = openCall(
          state.calls,
          args.id,
          args.need,
          args.platform,
          new Date().toISOString(),
          args.follows === undefined
            ? null
            : tracked(state.candidates, args.follows),
        );
        context.logger.info("Opened call {id}", { id: args.id });
        return save(context, state);
      },
    },
    closeCall: {
      description:
        "Close a call, with the reason. Candidates that answered it keep the link.",
      arguments: z.object({ id: z.string(), note: z.string() }),
      execute: async (args: { id: string; note: string }, context: Ctx) => {
        const state = await load(context);
        const call = Object.hasOwn(state.calls, args.id)
          ? state.calls[args.id]
          : undefined;
        if (!call) throw new Error(`No call '${args.id}'.`);
        state.calls[args.id] = closeCall(call, args.note);
        context.logger.info("Closed call {id}", { id: args.id });
        return save(context, state);
      },
    },
    checkCapture: {
      description:
        "Ask Capture whether an open call's need is already requested there. With readOnly, report matches without changing requesters; otherwise, when the closest request scores at least minScore, add the call's platform as a requester (sourceRef harvester:<call id>). " +
        "A lower match or none is only recorded on the call, for a person to decide; Harvester never logs a new request. " +
        "Once a call is added to a request it stays with that one: a rerun, even one where another request now scores higher or Capture can't be asked, adds it nowhere else and keeps the link. " +
        "A failed add_requester is tried again on the same request next time.",
      arguments: z.object({
        call: z.string().describe("The open call to check."),
        capture: z.string().default("capture").describe(
          "The name of the Capture behavior in this repository.",
        ),
        as: z.union([z.literal(""), z.email()]).default("").describe(
          "Who acts in Capture: a builder in its people list. Blank: Capture's defaultAs.",
        ),
        minScore: z.coerce.number().min(0.5).max(1).default(0.8).describe(
          "The lowest match score that adds the requester. Below it, the match is recorded as possible.",
        ),
        readOnly: z.boolean().default(false).describe(
          "Report matches without adding any requester in Capture.",
        ),
        _capture: z.any().optional().describe(
          "Test hook: a Capture stub.",
        ),
        _exec: z.any().optional().describe(
          "Test hook: runs swamp in place of the real CLI.",
        ),
      }),
      execute: async (
        args: {
          call: string;
          capture: string;
          as: string;
          minScore: number;
          readOnly?: boolean;
          _capture?: CapturePort;
          _exec?: SwampExec;
        },
        context: Ctx,
      ) => {
        const state = await load(context);
        const call = Object.hasOwn(state.calls, args.call)
          ? state.calls[args.call]
          : undefined;
        if (!call) throw new Error(`No call '${args.call}'.`);
        if (call.closedAt) throw new Error(`Call '${args.call}' is closed.`);
        const previous = call.capture ?? null;
        if (previous?.outcome === "settled") {
          // A person decided; Harvester doesn't second-guess them.
          context.logger.info(
            "Call {id}'s place in Capture was settled by a person; settleCapture with reset checks it again",
            { id: call.id },
          );
          return save(context, state);
        }
        const checkedAt = new Date().toISOString();
        const sourceRef = captureRef(call);
        const kept = keptRequest(previous);
        // Added once already: Capture has it, and it stays with that request.
        const alreadyAdded = previous?.outcome === "added" && kept !== null;
        const capture = args._capture ??
          swampCapture(args.capture, args.as, {
            cwd: context.repoDir,
            ...(args._exec && { exec: args._exec }),
          });
        const failed = (e: unknown) => {
          const error = (e instanceof Error ? e.message : String(e)).slice(
            0,
            500,
          );
          context.logger.warn("Couldn't ask Capture about call {id}: {error}", {
            id: call.id,
            error,
          });
          return error;
        };
        const check = await (async (): Promise<CaptureCheck> => {
          let matches: CaptureMatch[];
          try {
            matches = await capture.similar(call.need, sourceRef);
          } catch (e) {
            const error = failed(e);
            // A failed run never forgets which request the call belongs to.
            if (alreadyAdded) {
              return {
                ...previous!,
                error: `Capture couldn't be asked: ${error}`,
              };
            }
            return kept
              ? { ...previous!, error: `Capture couldn't be asked: ${error}` }
              : { checkedAt, outcome: "failed", request: null, error };
          }
          const listed = matches.find((m) => kept && m.id === kept.id);
          if (
            kept &&
            (listed
              ? listed.status === "duplicate"
              : matches.length < SIMILAR_MAX)
          ) {
            // Closed as a duplicate: gone from a list that had room for it,
            // or still listed with status duplicate. Capture refuses to add
            // to a duplicate, so it isn't tried again, and the call goes
            // nowhere else, as it may already be counted there. A full list
            // may only have cut it off, so that case goes on as if listed.
            context.logger.warn(
              "Call {id}'s request {request} is no longer among Capture's matches; it stays with it",
              { id: call.id, request: `#${kept.number ?? kept.id}` },
            );
            return alreadyAdded
              ? { ...previous!, error: NOT_LISTED_ADDED }
              : { ...previous!, checkedAt, error: NOT_LISTED_FAILED };
          }
          const judged = judgeMatches(matches, args.minScore, previous);
          if (args.readOnly && !alreadyAdded && judged.outcome === "added") {
            // A previously failed addition may have succeeded remotely; keep
            // that uncertainty rather than losing its existing request link.
            return kept
              ? { ...previous!, checkedAt, request: judged.request }
              : {
                checkedAt,
                outcome: "possible",
                request: judged.request,
                error: null,
              };
          }
          try {
            if (judged.outcome === "added" && judged.request && !alreadyAdded) {
              await capture.addRequester(judged.request.id, {
                name: call.platform,
                sourceRef,
                note: call.need,
              });
            }
            return { checkedAt, ...judged, error: null };
          } catch (e) {
            // Capture may have saved it anyway; the next run adds to the same
            // request again, which Capture ignores if it already has it.
            return {
              checkedAt,
              outcome: "failed",
              request: judged.request,
              error: failed(e),
            };
          }
        })();
        state.calls[call.id] = { ...call, capture: check };
        context.logger.info("Call {id} in Capture: {outcome} {request}", {
          id: call.id,
          outcome: check.outcome,
          request: check.request
            ? `#${check.request.number ?? check.request.id}`
            : "",
        });
        return save(context, state);
      },
    },
    settleCapture: {
      description:
        "Record what a person decided about a call's place in Capture, with the reason, such as which request it belongs to once its own was closed as a duplicate. checkCapture then leaves the call alone. With reset, clear the record instead, so the next checkCapture judges the call afresh. Changes nothing in Capture.",
      arguments: z.object({
        call: z.string().describe("The call whose Capture record to settle."),
        note: z.string().trim().min(1).max(500).describe(
          "What the person decided and why.",
        ),
        reset: z.boolean().default(false).describe(
          "Clear the call's Capture record so the next checkCapture starts afresh.",
        ),
      }),
      execute: async (
        args: { call: string; note: string; reset?: boolean },
        context: Ctx,
      ) => {
        const state = await load(context);
        const call = Object.hasOwn(state.calls, args.call)
          ? state.calls[args.call]
          : undefined;
        if (!call) throw new Error(`No call '${args.call}'.`);
        state.calls[call.id] = {
          ...call,
          capture: args.reset ? null : {
            checkedAt: new Date().toISOString(),
            outcome: "settled",
            request: call.capture?.request ?? null,
            error: null,
            note: args.note,
          },
        };
        context.logger.info("Call {id}'s Capture record {what}: {note}", {
          id: call.id,
          what: args.reset ? "reset" : "settled",
          note: args.note,
        });
        return save(context, state);
      },
    },
    answer: {
      description:
        "Link a tracked extension to the open call it answers. This is stage 0's evidence.",
      arguments: z.object({ extension: z.string(), call: z.string() }),
      execute: async (
        args: { extension: string; call: string },
        context: Ctx,
      ) => {
        const state = await load(context);
        const store = state.candidates;
        store[args.extension] = answerCall(
          tracked(store, args.extension),
          state.calls,
          args.call,
        );
        context.logger.info("{e} answers call {id}", {
          e: args.extension,
          id: args.call,
        });
        return save(context, state);
      },
    },
    track: {
      description:
        "Start tracking an extension one team built and another team adopts (stage 0 or 1). It may be in any collective; the registry is only read.",
      arguments: z.object({
        extension: z.string().describe("@collective/name"),
        stage: z.number().int().min(0).max(1).default(1),
        sourceTeam: z.string().describe("The team that built the extension."),
        adoptingTeam: z.string().optional().describe(
          "The team adopting it. Defaults to the platform of the call given in call.",
        ),
        call: z.string().optional().describe(
          "The open call this extension answers; its platform is the adopting team.",
        ),
        _registry: Registry,
      }),
      execute: async (
        args: {
          extension: string;
          stage: number;
          sourceTeam: string;
          adoptingTeam?: string;
          call?: string;
          _registry?: RegistryPort;
        },
        context: Ctx,
      ) => {
        const reg = args._registry ?? swampRegistry;
        const state = await load(context);
        const store = state.candidates;
        if (store[args.extension]) {
          throw new Error(`${args.extension} is already tracked.`);
        }
        let adoptingTeam = args.adoptingTeam ?? "";
        if (args.call !== undefined) {
          const call = Object.hasOwn(state.calls, args.call)
            ? state.calls[args.call]
            : undefined;
          if (!call) {
            throw new Error(
              `No call '${args.call}'. Open it with 'call' first.`,
            );
          }
          // The call's platform is the adopting team; a different name would
          // put the call under one platform and the adoption under another.
          if (
            args.adoptingTeam !== undefined &&
            args.adoptingTeam.trim().toLowerCase() !==
              call.platform.toLowerCase()
          ) {
            throw new Error(
              `Call '${call.id}' was posted by ${call.platform}, so ${call.platform} is the adopting team, not ${args.adoptingTeam.trim()}.`,
            );
          }
          adoptingTeam = call.platform;
        }
        let candidate = newCandidate(
          args.extension,
          args.stage as Stage,
          new Date().toISOString(),
          { sourceTeam: args.sourceTeam, adoptingTeam },
        );
        if (args.call !== undefined) {
          candidate = answerCall(candidate, state.calls, args.call);
        }
        try {
          await reg.info(args.extension);
        } catch (error) {
          throw new Error(
            `${args.extension} is not in the registry, or the registry could not be read: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
        store[args.extension] = candidate;
        context.logger.info("Tracking {e}", { e: args.extension });
        return save(context, state);
      },
    },
    record: {
      description: "Record the evidence a stage needs on a tracked extension.",
      arguments: z.object({
        extension: z.string(),
        requestRef: z.string().optional(),
        steward: z.string().optional().describe("Team or person. No default."),
        platform: z.string().optional().describe(
          "The platform considering adoption.",
        ),
        discoveryNotes: z.string().optional().describe(
          "Source team, discovery event or referral, and follow-up owner/action.",
        ),
        flowEvidence: z.string().optional().describe(
          "A demonstrated improvement to flow, with a reference.",
        ),
        valueStatement: z.string().optional().describe(
          "Wider value, beneficiaries, sharing incentives, costs and how to assess benefit.",
        ),
        showcase: z.string().optional().describe("Where it was shown."),
        interest: z.string().optional().describe(
          "Interested consumers/platforms and their feedback; not an adoption commitment.",
        ),
        negotiationNotes: z.string().optional(),
        inspectionNotes: z.string().optional().describe(
          "What the platform inspected and found, including any readiness flags. Needed before a trial and before adoption; replaces the last inspection.",
        ),
        collaborationAgreement: z.string().optional().describe(
          "The terms of the trial: scope and care responsibilities. Each party agrees with agree; new terms clear earlier agreement.",
        ),
        collaborationNotes: z.string().optional().describe(
          "Trial feedback, original team's needs and resulting changes.",
        ),
        adoptionAgreement: z.string().optional().describe(
          "The terms of the adoption: maintenance and support responsibilities; consumers remain free to choose. Each party agrees with agree; new terms clear earlier agreement.",
        ),
        offeringRef: z.string().optional().describe(
          "Link to the usable offering, documentation and support route.",
        ),
        reuseNotes: z.string().optional().describe(
          "Voluntary uptake, user feedback and observed outcomes, including no uptake.",
        ),
        decision: z.string().optional().describe(
          "Legacy free-text notes only. Use decide to set an outcome.",
        ),
        credit: z.string().optional().describe(
          "The value recognised, attributed back to the original grouping.",
        ),
      }),
      execute: async (
        args: { extension: string } & Record<string, string | undefined>,
        context: Ctx,
      ) => {
        const { extension, ...evidence } = args;
        const state = await load(context);
        const store = state.candidates;
        store[extension] = record(tracked(store, extension), evidence);
        context.logger.info("Recorded {fields} for {e}", {
          fields: Object.keys(evidence).join(", "),
          e: extension,
        });
        return save(context, state);
      },
    },
    agree: {
      description:
        "Record that one party agrees to the recorded terms of the trial (collaboration) or of the adoption. The handshake needs the platform and the original grouping to agree separately.",
      arguments: z.object({
        extension: z.string(),
        to: AgreementSchema,
        party: PartySchema.describe(
          "platform, or source for the original grouping.",
        ),
        by: z.string().trim().min(1).describe(
          "The team or role that agreed; no contact details.",
        ),
      }),
      execute: async (
        args: { extension: string; to: Agreement; party: Party; by: string },
        context: Ctx,
      ) => {
        const state = await load(context);
        const store = state.candidates;
        store[args.extension] = agree(
          tracked(store, args.extension),
          args.to,
          args.party,
          args.by,
        );
        context.logger.info("{party} agrees to the {to} terms for {e}", {
          party: args.party,
          to: args.to,
          e: args.extension,
        });
        return save(context, state);
      },
    },
    decide: {
      description:
        "Record a reasoned defer, decline, resume (active), adoption or retirement decision. Adoption requires an inspection and both parties' agreement at stage 5, and records stage 6. Retiring ends an adoption and keeps its record. No registry writes or ownership transfer.",
      arguments: z.object({
        extension: z.string(),
        outcome: OutcomeSchema,
        note: z.string().trim().min(1),
      }),
      execute: async (
        args: { extension: string; outcome: Outcome; note: string },
        context: Ctx,
      ) => {
        const state = await load(context);
        const store = state.candidates;
        store[args.extension] = decide(
          tracked(store, args.extension),
          args.outcome,
          args.note,
        );
        context.logger.info("Decision for {e}: {outcome}", {
          e: args.extension,
          outcome: args.outcome,
        });
        return save(context, state);
      },
    },
    untrack: {
      description:
        "Stop tracking an extension. Older stored versions keep its history.",
      arguments: z.object({ extension: z.string() }),
      execute: async (args: { extension: string }, context: Ctx) => {
        const state = await load(context);
        const store = state.candidates;
        tracked(store, args.extension);
        delete store[args.extension];
        context.logger.info("Untracked {e}", { e: args.extension });
        return save(context, state);
      },
    },
    refresh: {
      description:
        "Take a pull-count reading of every tracked extension (run weekly).",
      arguments: z.object({ _registry: Registry }),
      execute: async (
        args: { _registry?: RegistryPort },
        context: Ctx,
      ) => {
        const reg = args._registry ?? swampRegistry;
        const state = await load(context);
        const store = state.candidates;
        const now = new Date().toISOString();
        let read = 0;
        for (const name of Object.keys(store)) {
          // A rerun on the same day must not add a second reading.
          if (readToday(store[name], now)) continue;
          try {
            store[name] = addReading(store[name], await reg.info(name));
            read++;
          } catch (error) {
            // One unreadable extension must not lose this week's other readings.
            context.logger.warn("Could not read {e}: {error}", {
              e: name,
              error: error instanceof Error ? error.message : String(error),
            });
          }
        }
        context.logger.info(
          "Added {read} reading(s) for {total} extension(s)",
          {
            read,
            total: Object.keys(store).length,
          },
        );
        return save(context, state);
      },
    },
    advance: {
      description:
        "Move through activities 0–5 once their evidence is recorded. Use decide for adoption; stage 6 never loops back; what an adoption leads to is a new call with follows.",
      arguments: z.object({
        extension: z.string(),
        to: StageSchema,
        note: z.string().default(""),
      }),
      execute: async (
        args: { extension: string; to: number; note: string },
        context: Ctx,
      ) => {
        const state = await load(context);
        const store = state.candidates;
        store[args.extension] = advance(
          tracked(store, args.extension),
          args.to as Stage,
          args.note,
        );
        context.logger.info("Moved {e} to stage {to}", {
          e: args.extension,
          to: args.to,
        });
        return save(context, state);
      },
    },
    assessSupply: {
      description:
        "Assess every extension in your own collectives for adoption barriers, from the registry entry and the repository's swamp-extension-review files, and draft one GitHub issue per extension with barriers, for that extension's own repository, with a note to send it for BACKLOG.md when the repository is not on GitHub. Count incomplete reads and retry those extensions first next time. Opens no issue, never runs gh, tracks nothing and changes no extension.",
      arguments: z.object({ _registry: Registry, _supply: Supply }),
      execute: async (
        args: { _registry?: RegistryPort; _supply?: SupplySource },
        context: Ctx,
      ) => {
        const reg = args._registry ?? swampRegistry;
        const source = args._supply ?? swampSupply;
        const who = await reg.whoami();
        const collectives = [
          ...new Set(who.collectives.map((c) => c.toLowerCase())),
        ];
        const names: string[] = [];
        for (const collective of collectives) {
          // Scope locally too; do not trust a search result's prefix match.
          names.push(
            ...(await reg.list(collective)).filter((name) =>
              name.toLowerCase().startsWith(`@${collective}/`)
            ),
          );
        }
        const now = new Date().toISOString();
        const assessments: Assessment[] = [];
        const unreadable: string[] = [];
        const unchecked: { extension: string; reason: string }[] = [];
        const previous = await context.readResource?.("supply");
        const retry = new Set(
          z.array(z.string()).catch([]).parse(previous?.unchecked),
        );
        const ordered = [...new Set(names)].sort((a, b) =>
          Number(retry.has(b)) - Number(retry.has(a)) || a.localeCompare(b)
        );
        for (const name of ordered) {
          try {
            const facts = parseSupply(await source.info(name));
            let reviews: Review[] | null | undefined = null;
            let broken: string[] = [];
            if (facts.repository) {
              try {
                const files = await source.reviews(facts.repository);
                if (files) ({ reviews, broken } = parseReviewFiles(files));
              } catch (error) {
                reviews = undefined;
                unchecked.push({
                  extension: name,
                  reason: error instanceof Error
                    ? error.message
                    : String(error),
                });
                context.logger.warn("Could not read reviews for {e}: {error}", {
                  e: name,
                  error: error instanceof Error ? error.message : String(error),
                });
              }
            }
            assessments.push(assess(facts, reviews, now, broken));
          } catch (error) {
            // One unreadable extension must not lose the others.
            unreadable.push(name);
            if (!unchecked.some((u) => u.extension === name)) {
              unchecked.push({
                extension: name,
                reason: error instanceof Error ? error.message : String(error),
              });
            }
            context.logger.warn("Could not read {e}: {error}", {
              e: name,
              error: error instanceof Error ? error.message : String(error),
            });
          }
        }
        const markdown = renderSupply(
          assessments,
          unreadable,
          now,
          collectives,
          unchecked,
        );
        const stored = SupplySchema.parse({
          takenAt: now,
          collectives,
          unreadable,
          unchecked: unchecked.map((u) => u.extension),
          uncheckedCount: unchecked.length,
          partial: unchecked.length > 0,
          assessments,
        });
        const data = await context.writeResource("supply", "supply", stored);
        const file = await context.createFileWriter("supplyReport", "supply-md")
          .writeText(markdown);
        context.logger.info(
          "Assessed {n} extension(s): {drafts} GitHub issue draft(s), {failed} unreadable",
          {
            n: assessments.length,
            drafts: assessments.filter((a) => a.draft).length,
            failed: unreadable.length,
          },
        );
        return { dataHandles: [data, file] };
      },
    },
    reviewScore: {
      description:
        "Compare one extension's registry score with a local swamp extension quality run of its source, and list each factor not earned with the change that would earn it. Scores a temporary copy of the checkout under checkoutsDir, so the checkout never changes. Tracks nothing and moves no stage.",
      arguments: z.object({
        // The name becomes a subprocess argument; refuse anything but a name.
        extension: z.string().regex(
          /^@?[a-z0-9][a-z0-9_-]*\/[a-z0-9][a-z0-9_.-]*$/i,
          "extension must be collective/name, such as acme/tool",
        ).describe("The extension, as collective/name; a leading @ is fine."),
        _score: Score,
      }),
      execute: async (
        args: { extension: string; _score?: ScoreSource },
        context: Ctx,
      ) => {
        const source = args._score ?? swampScore;
        const deadline = new Deadline(SCORE_TIMEOUT_MS);
        const extension = `@${args.extension.replace(/^@/, "")}`;
        const info = await source.info(extension, deadline);
        const registry = info && parseRegistryScore(extension, info);
        const review = registry
          ? reviewScore(
            registry,
            await source.local(
              registry.name,
              registry.repository,
              context.globalArgs?.checkoutsDir ?? "~/dev",
              deadline,
            ),
          )
          : notInRegistry(extension);
        const handle = await context.writeResource(
          "score",
          "score",
          ScoreSchema.parse({
            extension: registry?.name ?? extension,
            takenAt: new Date().toISOString(),
            ...review,
          }),
        );
        context.logger.info(
          "Reviewed {extension}: registry {registry}%, checkout {local}%, {gaps} factor(s) to earn",
          {
            extension: registry?.name ?? extension,
            registry: review.registry?.percentage ?? "?",
            local: review.local?.percentage ?? "?",
            gaps: review.gaps.length,
          },
        );
        return { dataHandles: [handle] };
      },
    },
    report: {
      description:
        "Write markdown and HTML reports of the tracked extensions and of your own collectives, including untracked registry extensions. Reads one registry listing per collective (paginated above 100); never starts tracking automatically.",
      arguments: z.object({ _registry: Registry }),
      execute: async (args: { _registry?: RegistryPort }, context: Ctx) => {
        const reg = args._registry ?? swampRegistry;
        // Authenticate before rendering. A record that names its teams was
        // tracked from the registry and is shown wherever it lives. An older
        // record was tracked under the own-collective rule, so it is shown
        // only while the runner still belongs to its collective.
        const who = await reg.whoami();
        const collectives = [
          ...new Set(who.collectives.map((c) => c.toLowerCase())),
        ];
        const state = await load(context);
        const candidates = Object.values(state.candidates).filter((c) =>
          c.sourceTeam !== null ||
          collectives.includes(collectiveOf(c.extension))
        );
        // A call must not name a stored record this report hides.
        const calls = Object.values(state.calls).map((call) =>
          call.follows && Object.hasOwn(state.candidates, call.follows) &&
            !candidates.some((c) => c.extension === call.follows)
            ? { ...call, follows: null }
            : call
        );
        const inventory: CollectiveInventory = {
          collectives,
          extensions: [],
          complete: true,
        };
        try {
          for (const collective of collectives) {
            const names = await reg.list(collective);
            // Scope locally too; do not trust a search result's prefix match.
            inventory.extensions.push(
              ...names.filter((name) =>
                name.toLowerCase().startsWith(`@${collective}/`)
              ),
            );
          }
        } catch (error) {
          inventory.extensions = [];
          inventory.complete = false;
          context.logger.warn(
            "Collective inventory unavailable ({error}); reporting scoped tracked extensions only",
            { error: error instanceof Error ? error.message : String(error) },
          );
        }
        const now = new Date().toISOString();
        // Render both before writing either, so a failure writes neither.
        const markdown = renderReport(candidates, now, calls, inventory);
        const page = renderReportHtml(candidates, now, calls, inventory);
        const md = await context.createFileWriter("report", "weekly")
          .writeText(markdown);
        const html = await context.createFileWriter("reportHtml", "weekly-html")
          .writeText(page);
        context.logger.info(
          "Wrote the report: {extensions} extension(s), {calls} call(s)",
          { extensions: candidates.length, calls: calls.length },
        );
        return { dataHandles: [md, html] };
      },
    },
  },
};
