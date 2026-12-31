/**
 * What the harvester model's demand and supply methods share: the stored
 * shapes of the ledger and the reconciliation record, and the ports that read
 * the registry, this repository and Capture. The methods themselves are in
 * harvester.ts, where the registry listing reads them.
 *
 * Everything outside the model's own data is read through the `swamp` CLI:
 * `extension search` and `extension info` for the registry, `extension list`
 * and `model list` for what this repository has, and Capture's
 * `list_requests`. Nothing is installed, logged or sent.
 *
 * @module
 */
import { z } from "npm:zod@4";
import {
  emptyLedger,
  type Ledger,
  type Reading,
  RECONCILIATION_FORMAT,
} from "./reconcile.ts";

// ---------------------------------------------------------------------------
// Stored shapes

const SourceSchema = z.object({
  kind: z.enum(["human", "agent", "capture", "dredge", "call"]),
  ref: z.string(),
  by: z.string(),
  at: z.string(),
  count: z.number().int().min(1),
  note: z.string().nullable(),
  status: z.string().nullable(),
});

const EvidenceSchema = z.object({
  criterion: z.string(),
  matched: z.array(z.object({
    term: z.string(),
    field: z.enum(["name", "label", "description"]),
  })),
});

const CandidateSchema = z.object({
  capability: z.string(),
  kind: z.enum(["extension", "software", "product"]),
  version: z.string().nullable(),
  fit: z.enum(["full", "partial"]),
  coverage: z.number(),
  covered: z.array(EvidenceSchema),
  missing: z.array(z.string()),
  availability: z.enum(["available", "deprecated", "yanked", "removed"]),
  authorisation: z.enum(["licensed", "no-licence"]),
  readiness: z.enum(["discovered", "installed", "configured", "verified"]),
});

const ActionSchema = z.enum(["reuse", "compose", "adapt", "build", "defer"]);
const ChangeSchema = z.enum([
  "first",
  "newly-satisfiable",
  "improved",
  "regressed",
  "changed",
  "unchanged",
]);
const DemandSchema = z.object({
  frequency: z.number(),
  importance: z.number(),
  score: z.number(),
});

const AssessmentSchema = z.object({
  at: z.string(),
  query: z.string(),
  recommendation: z.object({
    action: ActionSchema,
    capabilities: z.array(z.string()),
    reason: z.string(),
  }),
  coverage: z.number(),
  candidates: z.array(CandidateSchema),
  demand: DemandSchema,
  draft: z.object({
    title: z.string(),
    description: z.string(),
    currentProcess: z.string(),
    candidateExtensions: z.array(z.string()),
    change: z.object({ kind: z.literal("new") }).nullable(),
    idempotencyKey: z.string(),
  }).nullable(),
});

export const NeedStatusSchema = z.enum([
  "open",
  "satisfied",
  "deferred",
  "declined",
]);

const NeedSchema = z.object({
  id: z.string(),
  statement: z.string(),
  criteria: z.array(z.string()),
  importance: z.number().int().min(1).max(5),
  status: NeedStatusSchema,
  sources: z.array(SourceSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
  decisions: z.array(z.object({
    outcome: NeedStatusSchema,
    capability: z.string().nullable(),
    note: z.string(),
    by: z.string(),
    at: z.string(),
  })),
  assessment: AssessmentSchema.nullable(),
  history: z.array(z.object({
    at: z.string(),
    action: ActionSchema,
    capabilities: z.array(z.string()),
    coverage: z.number(),
    change: ChangeSchema,
  })),
});

const CapabilitySchema = z.object({
  name: z.string(),
  kind: z.enum(["extension", "software", "product"]),
  origin: z.enum(["registry", "manual"]),
  version: z.string().nullable(),
  description: z.string(),
  labels: z.array(z.string()),
  repository: z.string().nullable(),
  homepage: z.string().nullable(),
  license: z.string().nullable(),
  score: z.number().nullable(),
  dependencies: z.array(z.string()),
  updatedAt: z.string().nullable(),
  deprecated: z.string().nullable(),
  yanked: z.string().nullable(),
  removedAt: z.string().nullable(),
  firstSeenAt: z.string(),
  lastSeenAt: z.string(),
  versions: z.array(z.object({ version: z.string(), at: z.string() })),
  installed: z.string().nullable(),
  configured: z.array(z.string()),
  verified: z.object({
    by: z.string(),
    note: z.string(),
    at: z.string(),
    version: z.string().nullable(),
  }).nullable(),
});

const EventSchema = z.object({
  at: z.string(),
  capability: z.string(),
  change: z.enum([
    "new",
    "changed",
    "deprecated",
    "yanked",
    "removed",
    "restored",
    "installed",
    "uninstalled",
    "configured",
    "verified",
  ]),
  detail: z.string(),
});

/** The ledger as stored in the `ledger` resource. */
export const LedgerSchema = z.object({
  needs: z.record(z.string(), NeedSchema),
  capabilities: z.record(z.string(), CapabilitySchema),
  searches: z.record(
    z.string(),
    z.object({
      query: z.string(),
      at: z.string(),
      ok: z.boolean(),
      found: z.array(z.string()),
      error: z.string().nullable(),
    }),
  ),
  events: z.array(EventSchema),
  lastReconciledAt: z.string().nullable(),
});

/** The reconciliation record other workflows read (contract v1). */
export const ReconciliationSchema = z.object({
  format: z.literal(RECONCILIATION_FORMAT),
  at: z.string(),
  since: z.string().nullable(),
  needs: z.array(z.object({
    id: z.string(),
    statement: z.string(),
    status: NeedStatusSchema,
    demand: DemandSchema,
    action: ActionSchema.nullable(),
    capabilities: z.array(z.string()),
    reason: z.string().nullable(),
    coverage: z.number(),
    change: ChangeSchema.nullable(),
  })),
  newlySatisfiable: z.array(z.string()),
  regressed: z.array(z.string()),
  notifications: z.array(z.object({
    need: z.string(),
    change: z.enum(["newly-satisfiable", "regressed"]),
    action: ActionSchema,
    capabilities: z.array(z.string()),
    reason: z.string(),
    notify: z.array(z.object({
      by: z.string(),
      kind: SourceSchema.shape.kind,
      ref: z.string(),
    })),
  })),
  opportunities: z.array(z.object({
    need: z.string(),
    statement: z.string(),
    action: z.enum(["adapt", "build"]),
    capability: z.string().nullable(),
    missing: z.array(z.string()),
    demand: z.number(),
    sharedWith: z.array(z.string()),
    effort: z.number(),
    priority: z.number(),
  })),
  underused: z.array(z.object({
    capability: z.string(),
    needs: z.array(z.string()),
  })),
  widelyUseful: z.array(z.object({
    capability: z.string(),
    needs: z.array(z.string()),
  })),
  events: z.array(EventSchema),
  catalogue: z.object({ capabilities: z.number(), available: z.number() }),
});

// ---------------------------------------------------------------------------
// Ports

/** One registry search hit, as `swamp extension search --json` gives it. */
export interface SearchHit extends Reading {
  name: string;
}

/** How discover reads the registry and this repository. Tests pass a stub. */
export interface DiscoveryPort {
  search(query: string): Promise<SearchHit[]>;
  /** The registry entry, or null when the registry says it doesn't exist. */
  info(name: string): Promise<Reading | null>;
  local(): Promise<{
    installed: Record<string, string>;
    configured: { name: string; type: string }[];
  }>;
}

/** How importCapture reads Capture's list_requests. Tests pass a stub. */
export interface CaptureListPort {
  list(scope: string): Promise<unknown>;
}

/** Runs swamp with `args` in `cwd`. */
export type Exec = (
  args: string[],
  cwd?: string,
) => Promise<{ success: boolean; stdout: Uint8Array; stderr: Uint8Array }>;

const TIMEOUT_MS = 30_000;

const exec: Exec = (args, cwd) =>
  new Deno.Command("swamp", {
    args,
    ...(cwd && { cwd }),
    stdin: "null",
    stdout: "piped",
    stderr: "piped",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).output();

const dec = new TextDecoder();

async function json(
  run: Exec,
  args: string[],
  cwd?: string,
): Promise<{ ok: boolean; body: Record<string, unknown>; err: string }> {
  const out = await run([...args, "--json"], cwd);
  const text = dec.decode(out.stdout);
  let body: Record<string, unknown> = {};
  try {
    body = text.trim() ? JSON.parse(text) : {};
  } catch {
    if (out.success) {
      throw new Error(`swamp ${args[0]} ${args[1]} gave no JSON.`);
    }
  }
  return { ok: out.success, body, err: dec.decode(out.stderr).slice(0, 500) };
}

const str = (v: unknown) => typeof v === "string" ? v : null;
const strs = (v: unknown) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

/** Read a registry entry's fields into a {@link Reading}. */
export function readingOf(raw: Record<string, unknown>): Reading {
  const score = raw.score as { percentage?: unknown } | null | undefined;
  const deps = Array.isArray(raw.dependencies)
    ? raw.dependencies.map((d) =>
      typeof d === "string"
        ? d
        : str((d as Record<string, unknown>)?.name) ?? ""
    ).filter(Boolean)
    : undefined;
  return {
    version: str(raw.latestVersion),
    description: str(raw.description) ?? "",
    labels: strs(raw.labels),
    repository: str(raw.repository),
    updatedAt: str(raw.updatedAt),
    ...("license" in raw && { license: str(raw.license) }),
    ...("homepageUrl" in raw && { homepage: str(raw.homepageUrl) }),
    ...("score" in raw && {
      score: typeof score?.percentage === "number" ? score.percentage : null,
    }),
    ...(deps && { dependencies: deps }),
    ...("deprecatedAt" in raw && {
      deprecated: raw.deprecatedAt
        ? str(raw.deprecationReason) ?? "Deprecated by its owner."
        : null,
    }),
    ...("yankedAt" in raw && {
      yanked: raw.yankedAt
        ? str(raw.yankReason) ?? "Yanked by its owner."
        : null,
    }),
  };
}

const QUERY = /^[a-z0-9][a-z0-9 ]{0,99}$/;
const EXTENSION = /^@[a-z0-9][a-z0-9_-]*\/[a-z0-9][a-z0-9_/-]*$/i;

/** The real registry and repository, read through the swamp CLI. */
export function swampDiscovery(
  { cwd, run = exec }: { cwd?: string; run?: Exec } = {},
): DiscoveryPort {
  return {
    search: async (query) => {
      if (!QUERY.test(query)) throw new Error(`'${query}' is not a search.`);
      const r = await json(run, [
        "extension",
        "search",
        query,
        "--per-page",
        "20",
      ]);
      if (!r.ok) throw new Error(`swamp extension search failed: ${r.err}`);
      const list = Array.isArray(r.body.extensions) ? r.body.extensions : [];
      return list
        .filter((e): e is Record<string, unknown> =>
          typeof e?.name === "string" && EXTENSION.test(e.name)
        )
        .map((e) => ({ name: e.name as string, ...readingOf(e) }));
    },
    info: async (name) => {
      if (!EXTENSION.test(name)) {
        throw new Error(`'${name}' is not an extension.`);
      }
      const r = await json(run, ["extension", "info", name]);
      if (!r.ok) {
        const error = str(r.body.error) ?? r.err;
        if (/not found/i.test(error)) return null;
        throw new Error(`swamp extension info failed: ${error}`);
      }
      return readingOf(r.body);
    },
    local: async () => {
      const ext = await json(run, ["extension", "list"], cwd);
      const models = await json(run, ["model", "list"], cwd);
      if (!ext.ok || !models.ok) {
        throw new Error(
          `Couldn't read this repository: ${ext.err || models.err}`,
        );
      }
      const installed: Record<string, string> = {};
      for (
        const e of Array.isArray(ext.body.extensions) ? ext.body.extensions : []
      ) {
        if (typeof e?.name === "string" && typeof e?.version === "string") {
          installed[e.name] = e.version;
        }
      }
      const configured =
        (Array.isArray(models.body.results) ? models.body.results : [])
          .filter((m) =>
            typeof m?.name === "string" && typeof m?.type === "string"
          )
          .map((m) => ({ name: m.name as string, type: m.type as string }));
      return { installed, configured };
    },
  };
}

const BEHAVIOR = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;

/** Capture's list_requests, run as its own swamp run. */
export function swampCaptureList(
  behavior: string,
  as: string,
  { cwd, run = exec }: { cwd?: string; run?: Exec } = {},
): CaptureListPort {
  if (!BEHAVIOR.test(behavior)) {
    throw new Error(`'${behavior}' is not a behavior name.`);
  }
  return {
    list: async (scope) => {
      const input = { scope, max: 1000, ...(as && { as }) };
      const out = await run([
        "behavior",
        "run",
        behavior,
        "list_requests",
        "--input",
        JSON.stringify(input),
        "--literal-inputs",
        "--json",
      ], cwd);
      if (!out.success) {
        throw new Error(
          `Capture's list_requests failed: ${
            dec.decode(out.stderr).slice(0, 500)
          }`,
        );
      }
      const body = JSON.parse(dec.decode(out.stdout)) as {
        dataArtifacts?: unknown;
      };
      const artifact = Array.isArray(body.dataArtifacts)
        ? body.dataArtifacts.find((a) => a?.tags?.specName === "requestList") ??
          body.dataArtifacts.find((a) =>
            a?.attributes?.format === "puddleworks.dev/capture-request-list/v1"
          )
        : undefined;
      return artifact?.attributes;
    },
  };
}

// ---------------------------------------------------------------------------
// What the methods share

export interface DemandCtx {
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

export async function loadLedger(context: DemandCtx): Promise<Ledger> {
  const stored = await context.readResource?.("ledger");
  return stored ? LedgerSchema.parse(stored) as Ledger : emptyLedger();
}

export async function saveLedger(context: DemandCtx, ledger: Ledger) {
  return await context.writeResource("ledger", "ledger", {
    ...ledger,
  } as unknown as Record<string, unknown>);
}

export const Now = z.string().optional().describe(
  "Test hook: the time to use.",
);
export const text = (max: number) => z.string().trim().min(1).max(max);
export const criteriaArg = z.union([
  z.array(text(100)).max(12),
  z.string().max(1200).transform((s) =>
    s.split(",").map((c) => c.trim()).filter(Boolean)
  ),
]).optional();

export const captureList = (
  args: { capture: string; as: string; _capture?: CaptureListPort },
  context: DemandCtx,
) =>
  args._capture ??
    swampCaptureList(args.capture, args.as, { cwd: context.repoDir });

/** Statuses of a Capture request that still wants something built. */
export const OPEN_REQUEST = new Set([
  "draft",
  "discussing",
  "ready_for_agreement",
  "agreed",
  "building",
]);

export const demandResources = {
  ledger: {
    description:
      "Every need (with its sources, criteria and latest assessment), every capability discovered or offered (with versions, readiness and changes), the searches made and the supply events seen.",
    schema: LedgerSchema,
    lifetime: "infinite" as const,
    garbageCollection: 100,
  },
  reconciliation: {
    description:
      "The latest reconciliation in format puddleworks.dev/harvester-reconciliation/v1: each need's recommendation, newly satisfiable and regressed needs, whom to tell, ranked development opportunities and supply changes.",
    schema: ReconciliationSchema,
    lifetime: "infinite" as const,
    garbageCollection: 52,
  },
};

export const demandFiles = {
  demandReport: {
    description:
      "The reconciliation as markdown: newly satisfiable needs, recommendations with evidence, opportunities, Capture drafts and supply changes.",
    contentType: "text/markdown",
    lifetime: "infinite" as const,
    garbageCollection: 52,
  },
};
