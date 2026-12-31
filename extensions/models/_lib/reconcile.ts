/**
 * Demand and supply reconciliation: the needs people and agents have, the
 * capabilities that exist, and a deterministic, explainable match between the
 * two. Pure functions over a {@link Ledger}; the model reads the registry and
 * stores the ledger.
 *
 * Matching uses no model: a need's criteria are short phrases, each covered
 * when all of its words, or one of a word's `a|b` alternatives, appear in a
 * capability's name, labels or description after light stemming (ADR 0012).
 *
 * @module
 */
import { clean } from "./supply.ts";

/** Who or what a need came from. */
export type SourceKind = "human" | "agent" | "capture" | "dredge" | "call";

/** One time a need was asked for. */
export interface NeedSource {
  kind: SourceKind;
  /** The asker's own reference, such as `capture:#12`; "" when none. */
  ref: string;
  by: string;
  at: string;
  /** How many times this source saw it, such as Dredge's thread count. */
  count: number;
  note: string | null;
  /** The source's own status, such as a Capture request's; null if none. */
  status: string | null;
}

export type NeedStatus = "open" | "satisfied" | "deferred" | "declined";

/** A person's decision about a need. */
export interface NeedDecision {
  outcome: NeedStatus;
  capability: string | null;
  note: string;
  by: string;
  at: string;
}

export type Action = "reuse" | "compose" | "adapt" | "build" | "defer";

/** Where a criterion's words were found in a capability. */
export interface Evidence {
  criterion: string;
  matched: { term: string; field: "name" | "label" | "description" }[];
}

export type Availability = "available" | "deprecated" | "yanked" | "removed";
export type Readiness = "discovered" | "installed" | "configured" | "verified";

/** How well one capability meets one need, and whether it can be used. */
export interface Candidate {
  capability: string;
  kind: CapabilityKind;
  version: string | null;
  fit: "full" | "partial";
  /** Covered criteria over all criteria, 0 to 1, two decimals. */
  coverage: number;
  covered: Evidence[];
  missing: string[];
  availability: Availability;
  /** Whether the licence lets another team tell if it may reuse it. */
  authorisation: "licensed" | "no-licence";
  readiness: Readiness;
}

/** What Harvester drafts for Capture's create_request; it logs nothing. */
export interface WorkRequestDraft {
  title: string;
  description: string;
  currentProcess: string;
  candidateExtensions: string[];
  change: { kind: "new" } | null;
  idempotencyKey: string;
}

export interface Recommendation {
  action: Action;
  capabilities: string[];
  reason: string;
}

/** One assessment of a need against the catalogue. */
export interface Assessment {
  at: string;
  query: string;
  recommendation: Recommendation;
  /** Best coverage among available candidates, 0 to 1. */
  coverage: number;
  candidates: Candidate[];
  demand: Demand;
  draft: WorkRequestDraft | null;
}

export interface Demand {
  /** Every source's count added up. */
  frequency: number;
  importance: number;
  /** frequency × importance. */
  score: number;
}

/** How an assessment compares with the one before it. */
export type Change =
  | "first"
  | "newly-satisfiable"
  | "improved"
  | "regressed"
  | "changed"
  | "unchanged";

export interface Need {
  id: string;
  statement: string;
  criteria: string[];
  /** 1 (nice to have) to 5 (blocking). */
  importance: number;
  status: NeedStatus;
  sources: NeedSource[];
  createdAt: string;
  updatedAt: string;
  decisions: NeedDecision[];
  assessment: Assessment | null;
  history: {
    at: string;
    action: Action;
    capabilities: string[];
    coverage: number;
    change: Change;
  }[];
}

export type CapabilityKind = "extension" | "software" | "product";

export interface Capability {
  name: string;
  kind: CapabilityKind;
  /** registry: found by discover; manual: recorded with offer. */
  origin: "registry" | "manual";
  version: string | null;
  description: string;
  labels: string[];
  repository: string | null;
  /** Documentation or product page. */
  homepage: string | null;
  license: string | null;
  score: number | null;
  dependencies: string[];
  updatedAt: string | null;
  deprecated: string | null;
  yanked: string | null;
  removedAt: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  versions: { version: string; at: string }[];
  /** The version pulled into this swamp repository, or null. */
  installed: string | null;
  /** Behavior instances of its types in this repository. */
  configured: string[];
  verified:
    | { by: string; note: string; at: string; version: string | null }
    | null;
}

export type EventChange =
  | "new"
  | "changed"
  | "deprecated"
  | "yanked"
  | "removed"
  | "restored"
  | "installed"
  | "uninstalled"
  | "configured"
  | "verified";

export interface SupplyEvent {
  at: string;
  capability: string;
  change: EventChange;
  detail: string;
}

export interface SearchRecord {
  query: string;
  at: string;
  ok: boolean;
  found: string[];
  error: string | null;
}

/** Everything the reconciliation keeps between runs. */
export interface Ledger {
  needs: Record<string, Need>;
  capabilities: Record<string, Capability>;
  searches: Record<string, SearchRecord>;
  events: SupplyEvent[];
  lastReconciledAt: string | null;
}

export const emptyLedger = (): Ledger => ({
  needs: {},
  capabilities: {},
  searches: {},
  events: [],
  lastReconciledAt: null,
});

/** How many events the ledger keeps, newest last. */
export const MAX_EVENTS = 500;
/** How many assessments each need's history keeps. */
const MAX_HISTORY = 50;
/** How many candidates an assessment keeps. */
const MAX_CANDIDATES = 5;
/** Needs whose criteria overlap this much are the same need. */
export const SAME_NEED = 0.6;

// ---------------------------------------------------------------------------
// Words

// Function words, and verbs so generic that every tool "does" them. They are
// dropped when criteria are derived from a statement; a person can still name
// one in an explicit criterion.
const STOP = new Set(
  (
    "a an and any are as at be been by can could do does each every for from " +
    "get give gives has have how i if in into is it its me my need needs of " +
    "on one or our out own so some than that the their them then there these " +
    "they this to up us use want wants we what when where whether which who " +
    "why will with without would you your " +
    "able automate automatically check checks find finds help list lists make " +
    "makes run runs show shows something thing things tool tools turn turns way"
  ).split(" "),
);

/** A word reduced to a rough stem, so "branches" meets "branch". */
export function stem(word: string): string {
  const w = word.toLowerCase();
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 5 && w.endsWith("ing")) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith("ed") && !w.endsWith("eed")) {
    return w.slice(0, -2);
  }
  if (/(?:ss|sh|ch|x)es$/.test(w) && w.length > 4) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) {
    return w.slice(0, -1);
  }
  return w;
}

function words(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9|]+/).filter(Boolean);
}

/** The content terms of a text, stemmed, without repeats, in order. */
export function terms(text: string): string[] {
  const out: string[] = [];
  for (const w of words(text.replaceAll("|", " "))) {
    if (STOP.has(w) || w.length < 2) continue;
    const s = stem(w);
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

/**
 * Criteria for a statement that names none: one per content word, at most
 * eight. "Rotate expiring TLS certificates" gives rotate, expir, tls,
 * certificate.
 */
export function deriveCriteria(statement: string): string[] {
  const out: string[] = [];
  for (const w of words(statement.replaceAll("|", " "))) {
    if (STOP.has(w) || w.length < 2) continue;
    if (!out.some((c) => stem(c) === stem(w))) out.push(w);
    if (out.length === 8) break;
  }
  return out;
}

/** A criterion's word groups: each group is satisfied by any alternative. */
function groups(criterion: string): string[][] {
  return words(criterion)
    .map((w) => w.split("|").filter((a) => a && !STOP.has(a)).map(stem))
    .filter((g) => g.length > 0);
}

/** Every stemmed term a need's criteria use, for comparing needs. */
function criteriaTerms(criteria: string[]): Set<string> {
  return new Set(criteria.flatMap((c) => groups(c).flat()));
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let both = 0;
  for (const t of a) if (b.has(t)) both++;
  return both / (a.size + b.size - both);
}

/** The search words for a need: the first alternative of each, at most six. */
export function queryOf(need: Pick<Need, "criteria">): string {
  const out: string[] = [];
  for (const c of need.criteria) {
    for (const w of words(c)) {
      const first = w.split("|").find((a) => a && !STOP.has(a));
      if (first && !out.includes(first)) out.push(first);
    }
  }
  return out.slice(0, 6).join(" ");
}

/**
 * Whether a query (or an `info:<name>` recheck) is due: never done, last done
 * without success, or done at least `ttlHours` ago.
 */
export function needsCheck(
  ledger: Ledger,
  query: string,
  now: string,
  ttlHours: number,
): boolean {
  const s = Object.hasOwn(ledger.searches, query)
    ? ledger.searches[query]
    : undefined;
  if (!s || !s.ok) return true;
  return Date.parse(now) - Date.parse(s.at) >= ttlHours * 3_600_000;
}

// ---------------------------------------------------------------------------
// Demand

export interface NeedInput {
  id?: string;
  statement: string;
  criteria?: string[];
  importance?: number;
  source: Omit<NeedSource, "count" | "note" | "status"> & {
    count?: number;
    note?: string | null;
    status?: string | null;
  };
}

/** An id from a statement: its words joined by hyphens, cut at a word, 48 at most. */
function slug(text: string): string {
  let out = "";
  for (const w of text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)) {
    const next = out ? `${out}-${w}` : w;
    if (next.length > 48) break;
    out = next;
  }
  return out || text.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 48) ||
    "need";
}

/**
 * Add a need, or add its source to the open need it repeats: one with a
 * source of the same kind and ref, or whose criteria overlap by at least
 * {@link SAME_NEED}. Returns the need and whether it merged.
 */
export function addNeed(
  ledger: Ledger,
  input: NeedInput,
  now: string,
): { need: Need; merged: boolean } {
  const statement = clean(input.statement);
  if (!statement) throw new Error("A need needs a statement.");
  const criteria = (input.criteria ?? []).map((c) => clean(c, 100)).filter(
    Boolean,
  );
  const finalCriteria = criteria.length > 0
    ? criteria
    : deriveCriteria(statement);
  if (finalCriteria.length === 0) {
    throw new Error(
      "The statement has no content words to match on; give criteria.",
    );
  }
  const source: NeedSource = {
    kind: input.source.kind,
    ref: input.source.ref,
    by: input.source.by,
    at: input.source.at,
    count: input.source.count ?? 1,
    note: input.source.note ?? null,
    status: input.source.status ?? null,
  };
  const importance = input.importance ?? 3;

  const all = Object.values(ledger.needs);
  const byRef = source.ref
    ? all.find((n) =>
      n.sources.some((s) => s.kind === source.kind && s.ref === source.ref)
    )
    : undefined;
  const mine = criteriaTerms(finalCriteria);
  const similar = byRef ??
    (input.id && ledger.needs[input.id]
      ? ledger.needs[input.id]
      : all.find((n) =>
        n.status === "open" &&
        jaccard(criteriaTerms(n.criteria), mine) >= SAME_NEED
      ));
  if (similar) {
    const same = similar.sources.findIndex((s) =>
      s.kind === source.kind && s.ref === source.ref && s.by === source.by
    );
    if (same >= 0) {
      // The same asker again: refresh what it says, never count it twice.
      similar.sources[same] = { ...source, at: similar.sources[same].at };
    } else similar.sources.push(source);
    similar.importance = Math.max(similar.importance, importance);
    similar.updatedAt = now;
    return { need: similar, merged: true };
  }

  let id = input.id ?? slug(statement);
  if (!input.id) {
    for (let n = 2; Object.hasOwn(ledger.needs, id); n++) {
      id = `${slug(statement)}-${n}`;
    }
  }
  const need: Need = {
    id,
    statement,
    criteria: finalCriteria,
    importance,
    status: "open",
    sources: [source],
    createdAt: now,
    updatedAt: now,
    decisions: [],
    assessment: null,
    history: [],
  };
  ledger.needs[id] = need;
  return { need, merged: false };
}

export function demandOf(need: Need): Demand {
  const frequency = need.sources.reduce((n, s) => n + Math.max(1, s.count), 0);
  return {
    frequency,
    importance: need.importance,
    score: frequency * need.importance,
  };
}

/** Record a person's decision on a need. */
export function resolveNeed(
  ledger: Ledger,
  id: string,
  decision: Omit<NeedDecision, "outcome"> & { outcome: NeedStatus },
): Need {
  const need = Object.hasOwn(ledger.needs, id) ? ledger.needs[id] : undefined;
  if (!need) throw new Error(`No need '${id}'.`);
  if (decision.outcome === "satisfied") {
    if (!decision.capability) {
      throw new Error("Name the capability that satisfies it.");
    }
    if (!Object.hasOwn(ledger.capabilities, decision.capability)) {
      throw new Error(
        `${decision.capability} is not in the catalogue; discover or offer it first.`,
      );
    }
  } else if (decision.capability) {
    throw new Error("Only a satisfied need names a capability.");
  }
  if (!decision.note.trim()) throw new Error("Say why.");
  need.status = decision.outcome;
  need.decisions.push(decision);
  need.updatedAt = decision.at;
  return need;
}

// ---------------------------------------------------------------------------
// Supply

/** What a registry listing says about one extension. */
export interface Reading {
  version?: string | null;
  description?: string;
  labels?: string[];
  repository?: string | null;
  homepage?: string | null;
  license?: string | null;
  score?: number | null;
  dependencies?: string[];
  updatedAt?: string | null;
  deprecated?: string | null;
  yanked?: string | null;
}

function pushEvent(ledger: Ledger, event: SupplyEvent) {
  ledger.events.push(event);
  if (ledger.events.length > MAX_EVENTS) {
    ledger.events.splice(0, ledger.events.length - MAX_EVENTS);
  }
}

/**
 * Store what was read about a capability and record what changed since the
 * last reading: new, a new version or description, a deprecation or yank, or
 * a return after removal.
 */
export function observe(
  ledger: Ledger,
  name: string,
  kind: CapabilityKind,
  origin: Capability["origin"],
  reading: Reading,
  now: string,
): SupplyEvent[] {
  const before = ledger.events.length;
  const old = Object.hasOwn(ledger.capabilities, name)
    ? ledger.capabilities[name]
    : undefined;
  const text = (s: string | undefined) =>
    s === undefined ? undefined : clean(s);
  if (!old) {
    const version = reading.version ?? null;
    ledger.capabilities[name] = {
      name,
      kind,
      origin,
      version,
      description: text(reading.description) ?? "",
      labels: reading.labels ?? [],
      repository: reading.repository ?? null,
      homepage: reading.homepage ?? null,
      license: reading.license ?? null,
      score: reading.score ?? null,
      dependencies: reading.dependencies ?? [],
      updatedAt: reading.updatedAt ?? null,
      deprecated: reading.deprecated ?? null,
      yanked: reading.yanked ?? null,
      removedAt: null,
      firstSeenAt: now,
      lastSeenAt: now,
      versions: version ? [{ version, at: now }] : [],
      installed: null,
      configured: [],
      verified: null,
    };
    pushEvent(ledger, {
      at: now,
      capability: name,
      change: "new",
      detail: version ? `First seen at ${version}.` : "First seen.",
    });
    return ledger.events.slice(before);
  }
  if (old.removedAt) {
    old.removedAt = null;
    pushEvent(ledger, {
      at: now,
      capability: name,
      change: "restored",
      detail: "Listed again after it was removed.",
    });
  }
  const changes: string[] = [];
  if (
    reading.version !== undefined && reading.version !== null &&
    reading.version !== old.version
  ) {
    changes.push(`version ${old.version ?? "none"} → ${reading.version}`);
    old.version = reading.version;
    old.versions.push({ version: reading.version, at: now });
    if (old.versions.length > 50) old.versions.shift();
  }
  const description = text(reading.description);
  if (description !== undefined && description !== old.description) {
    changes.push("description changed");
    old.description = description;
  }
  if (
    reading.labels !== undefined &&
    reading.labels.join(",") !== old.labels.join(",")
  ) {
    changes.push("labels changed");
    old.labels = reading.labels;
  }
  if (changes.length > 0) {
    pushEvent(ledger, {
      at: now,
      capability: name,
      change: "changed",
      detail: changes.join("; ") + ".",
    });
  }
  for (const key of ["deprecated", "yanked"] as const) {
    const value = reading[key];
    if (value === undefined) continue;
    if (value && !old[key]) {
      pushEvent(ledger, {
        at: now,
        capability: name,
        change: key,
        detail: clean(value),
      });
    } else if (!value && old[key]) {
      pushEvent(ledger, {
        at: now,
        capability: name,
        change: "restored",
        detail: `No longer ${key}.`,
      });
    }
    old[key] = value ? clean(value) : null;
  }
  for (
    const key of [
      "repository",
      "homepage",
      "license",
      "score",
      "updatedAt",
    ] as const
  ) {
    if (reading[key] !== undefined) {
      (old as unknown as Record<string, unknown>)[key] = reading[key];
    }
  }
  if (reading.dependencies !== undefined) {
    old.dependencies = reading.dependencies;
  }
  old.lastSeenAt = now;
  return ledger.events.slice(before);
}

/** The registry says this extension no longer exists. */
export function markRemoved(
  ledger: Ledger,
  name: string,
  now: string,
): SupplyEvent[] {
  const c = Object.hasOwn(ledger.capabilities, name)
    ? ledger.capabilities[name]
    : undefined;
  if (!c || c.removedAt) return [];
  c.removedAt = now;
  const event: SupplyEvent = {
    at: now,
    capability: name,
    change: "removed",
    detail: "The registry no longer has it.",
  };
  pushEvent(ledger, event);
  return [event];
}

/**
 * Set what this swamp repository has pulled and configured. A behavior
 * instance configures an extension when its type is the extension's name or
 * one of its types (`@acme/tool/thing`).
 */
export function observeLocal(
  ledger: Ledger,
  installed: Record<string, string>,
  configured: { name: string; type: string }[],
  now: string,
): SupplyEvent[] {
  const before = ledger.events.length;
  for (const c of Object.values(ledger.capabilities)) {
    if (c.kind !== "extension") continue;
    const version = Object.hasOwn(installed, c.name) ? installed[c.name] : null;
    if (version !== c.installed) {
      pushEvent(ledger, {
        at: now,
        capability: c.name,
        change: version ? "installed" : "uninstalled",
        detail: version ? `Pulled at ${version}.` : "No longer pulled here.",
      });
      c.installed = version;
    }
    const instances = configured
      .filter((m) => m.type === c.name || m.type.startsWith(`${c.name}/`))
      .map((m) => m.name)
      .sort();
    if (instances.join(",") !== c.configured.join(",")) {
      if (instances.some((i) => !c.configured.includes(i))) {
        pushEvent(ledger, {
          at: now,
          capability: c.name,
          change: "configured",
          detail: `Behaviors: ${instances.join(", ")}.`,
        });
      }
      c.configured = instances;
    }
  }
  return ledger.events.slice(before);
}

/** A person says a capability works here, and how they know. */
export function verifyCapability(
  ledger: Ledger,
  name: string,
  by: string,
  note: string,
  now: string,
): Capability {
  const c = Object.hasOwn(ledger.capabilities, name)
    ? ledger.capabilities[name]
    : undefined;
  if (!c) throw new Error(`${name} is not in the catalogue.`);
  if (!note.trim()) throw new Error("Say how it was verified.");
  c.verified = { by, note: clean(note), at: now, version: c.version };
  pushEvent(ledger, {
    at: now,
    capability: name,
    change: "verified",
    detail: `${by}: ${clean(note)}`,
  });
  return c;
}

// ---------------------------------------------------------------------------
// Matching

type Field = "name" | "label" | "description";

function capabilityTerms(c: Capability): Map<string, Field> {
  const out = new Map<string, Field>();
  const add = (text: string, field: Field) => {
    for (const w of words(text.replaceAll("|", " "))) {
      const s = stem(w);
      if (!out.has(s)) out.set(s, field);
    }
  };
  // The collective names the owner, not what it does.
  add(c.name.replace(/^@[^/]*\//, ""), "name");
  for (const l of c.labels) add(l, "label");
  add(c.description, "description");
  return out;
}

function availabilityOf(c: Capability): Availability {
  if (c.removedAt) return "removed";
  if (c.yanked) return "yanked";
  if (c.deprecated) return "deprecated";
  return "available";
}

export function readinessOf(c: Capability): Readiness {
  if (c.verified) return "verified";
  if (c.configured.length > 0) return "configured";
  if (c.installed) return "installed";
  return "discovered";
}

const READY_RANK: Record<Readiness, number> = {
  discovered: 0,
  installed: 1,
  configured: 2,
  verified: 3,
};

/** How one capability meets one need's criteria; null when it meets none. */
export function match(need: Need, c: Capability): Candidate | null {
  const have = capabilityTerms(c);
  const covered: Evidence[] = [];
  const missing: string[] = [];
  for (const criterion of need.criteria) {
    const gs = groups(criterion);
    const matched: Evidence["matched"] = [];
    for (const g of gs) {
      const hit = g.find((t) => have.has(t));
      if (hit === undefined) break;
      matched.push({ term: hit, field: have.get(hit)! });
    }
    if (gs.length > 0 && matched.length === gs.length) {
      covered.push({ criterion, matched });
    } else missing.push(criterion);
  }
  if (covered.length === 0) return null;
  return {
    capability: c.name,
    kind: c.kind,
    version: c.version,
    fit: missing.length === 0 ? "full" : "partial",
    coverage: Math.round(covered.length / need.criteria.length * 100) / 100,
    covered,
    missing,
    availability: availabilityOf(c),
    authorisation: c.license ? "licensed" : "no-licence",
    readiness: readinessOf(c),
  };
}

export interface AssessOptions {
  /** Least demand score that justifies building. Default 3. */
  minDemand?: number;
}

/** Assess one need against the whole catalogue. */
export function assessNeed(
  ledger: Ledger,
  need: Need,
  now: string,
  { minDemand = 3 }: AssessOptions = {},
): Assessment {
  const all = Object.values(ledger.capabilities)
    .map((c) => match(need, c))
    .filter((m): m is Candidate => m !== null)
    .sort((a, b) =>
      (a.availability === "available" ? 0 : 1) -
        (b.availability === "available" ? 0 : 1) ||
      b.covered.length - a.covered.length ||
      READY_RANK[b.readiness] - READY_RANK[a.readiness] ||
      (ledger.capabilities[b.capability].score ?? -1) -
        (ledger.capabilities[a.capability].score ?? -1) ||
      a.capability.localeCompare(b.capability)
    );
  const available = all.filter((c) => c.availability === "available");
  const query = queryOf(need);
  const demand = demandOf(need);
  const coverage = available[0]?.coverage ?? 0;
  const searched = ledger.searches[query]?.ok === true;
  const recommendation = recommend(need, available, all, demand, searched, {
    minDemand,
  });
  const candidates = all.slice(0, MAX_CANDIDATES);
  for (const name of recommendation.capabilities) {
    if (!candidates.some((c) => c.capability === name)) {
      candidates.push(all.find((c) => c.capability === name)!);
    }
  }
  return {
    at: now,
    query,
    recommendation,
    coverage,
    candidates,
    demand,
    draft: recommendation.action === "build" ||
        recommendation.action === "adapt"
      ? draftFor(need, recommendation, available)
      : null,
  };
}

function names(list: string[]): string {
  return list.length <= 1
    ? list.join("")
    : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`;
}

function readinessNote(c: Candidate): string {
  const notes: string[] = [];
  if (c.authorisation === "no-licence") {
    notes.push("it has no licence, so check you may reuse it");
  }
  notes.push(
    c.readiness === "discovered"
      ? "it is not installed here yet"
      : `it is ${c.readiness} here`,
  );
  return notes.join("; ");
}

function recommend(
  need: Need,
  available: Candidate[],
  all: Candidate[],
  demand: Demand,
  searched: boolean,
  { minDemand }: Required<AssessOptions>,
): Recommendation {
  const full = available.find((c) => c.fit === "full");
  if (full) {
    return {
      action: "reuse",
      capabilities: [full.capability],
      reason: `${full.capability} meets every criterion (${
        need.criteria.join(", ")
      }); ${readinessNote(full)}.`,
    };
  }
  // Greedy cover by at most three available capabilities.
  const left = new Set(need.criteria);
  const picked: Candidate[] = [];
  for (let i = 0; i < 3 && left.size > 0; i++) {
    const best = available
      .filter((c) => !picked.includes(c))
      .map((c) => ({
        c,
        gain: c.covered.filter((e) => left.has(e.criterion)).length,
      }))
      .sort((a, b) => b.gain - a.gain)[0];
    if (!best || best.gain === 0) break;
    picked.push(best.c);
    for (const e of best.c.covered) left.delete(e.criterion);
  }
  if (left.size === 0 && picked.length > 1) {
    return {
      action: "compose",
      capabilities: picked.map((c) => c.capability),
      reason: `Together ${
        names(picked.map((c) => c.capability))
      } meet every criterion: ${
        picked.map((c) =>
          `${c.capability} covers ${
            c.covered.map((e) => e.criterion).join(", ")
          }`
        ).join("; ")
      }.`,
    };
  }
  const withdrawn = all.filter((c) =>
    c.availability !== "available" && c.fit === "full"
  );
  const withdrawnNote = withdrawn.length > 0
    ? ` ${names(withdrawn.map((c) => c.capability))} would meet it but ${
      withdrawn.length === 1 ? "is" : "are"
    } ${names([...new Set(withdrawn.map((c) => c.availability))])}.`
    : "";
  if (!searched) {
    return {
      action: "defer",
      capabilities: [],
      reason: `Not enough evidence: the registry has not been searched for "${
        queryOf(need)
      }" successfully yet. Run discover.${withdrawnNote}`,
    };
  }
  const best = available[0];
  if (best && best.coverage >= 0.5) {
    return {
      action: "adapt",
      capabilities: [best.capability],
      reason: `${best.capability} covers ${
        best.covered.map((e) => e.criterion).join(", ")
      } but not ${
        best.missing.join(", ")
      }; extending it is likely cheaper than building.${withdrawnNote}`,
    };
  }
  if (demand.score >= minDemand) {
    return {
      action: "build",
      capabilities: [],
      reason: (best
        ? `The closest, ${best.capability}, covers only ${
          Math.round(best.coverage * 100)
        }% of the criteria`
        : "Nothing in the catalogue meets any criterion") +
        `, and demand (${demand.frequency} × importance ${demand.importance} = ${demand.score}) reaches ${minDemand}.${withdrawnNote}`,
    };
  }
  return {
    action: "defer",
    capabilities: [],
    reason:
      `Nothing meets it, but demand (${demand.score}) is below ${minDemand}: not enough value yet to build. More askers or higher importance would change this.${withdrawnNote}`,
  };
}

function draftFor(
  need: Need,
  rec: Recommendation,
  available: Candidate[],
): WorkRequestDraft {
  const askers = [
    ...new Set(
      need.sources.map((s) =>
        s.ref ? `${s.by} (${s.kind}, ${s.ref})` : `${s.by} (${s.kind})`
      ),
    ),
  ];
  const partial = available.filter((c) => c.fit === "partial").slice(0, 3);
  const lines = [
    need.statement,
    "",
    "Done when it meets each of these:",
    ...need.criteria.map((c) => `- ${c}`),
    "",
    rec.action === "adapt"
      ? `Harvester recommends extending ${rec.capabilities[0]}: ${rec.reason}`
      : `Harvester recommends building it: ${rec.reason}`,
    ...(partial.length > 0
      ? [
        "",
        "Closest existing capabilities:",
        ...partial.map((c) =>
          `- ${c.capability} ${c.version ?? ""}: covers ${
            c.covered.map((e) => e.criterion).join(", ")
          }; missing ${c.missing.join(", ")}`.replace("  ", " ")
        ),
      ]
      : []),
    "",
    `Asked by: ${askers.join("; ")}.`,
    "",
    `Harvester reference: harvester-need:${need.id}`,
  ];
  return {
    title: need.statement.slice(0, 200),
    description: lines.join("\n"),
    currentProcess: "",
    candidateExtensions:
      (rec.action === "adapt"
        ? rec.capabilities
        : partial.map((c) => c.capability))
        .filter((n) => n.startsWith("@")),
    change: rec.action === "build" ? { kind: "new" } : null,
    idempotencyKey: `harvester-need:${need.id}`,
  };
}

const SATISFIABLE = new Set<Action>(["reuse", "compose"]);
const ORDER: Record<Action, number> = {
  defer: 0,
  build: 1,
  adapt: 2,
  compose: 3,
  reuse: 4,
};

/** How a new assessment compares with the last one. */
export function compare(prev: Assessment | null, next: Assessment): Change {
  if (!prev) return "first";
  const was = SATISFIABLE.has(prev.recommendation.action);
  const is = SATISFIABLE.has(next.recommendation.action);
  if (!was && is) return "newly-satisfiable";
  if (was && !is) return "regressed";
  if (next.coverage < prev.coverage) return "regressed";
  if (
    next.coverage > prev.coverage ||
    ORDER[next.recommendation.action] > ORDER[prev.recommendation.action]
  ) return "improved";
  if (ORDER[next.recommendation.action] < ORDER[prev.recommendation.action]) {
    return "regressed";
  }
  if (
    prev.recommendation.capabilities.join(",") !==
      next.recommendation.capabilities.join(",")
  ) return "changed";
  return "unchanged";
}

// ---------------------------------------------------------------------------
// Reconciliation

export const RECONCILIATION_FORMAT =
  "puddleworks.dev/harvester-reconciliation/v1";

export interface NeedSummary {
  id: string;
  statement: string;
  status: NeedStatus;
  demand: Demand;
  action: Action | null;
  capabilities: string[];
  reason: string | null;
  coverage: number;
  change: Change | null;
}

export interface Opportunity {
  need: string;
  statement: string;
  action: "adapt" | "build";
  capability: string | null;
  missing: string[];
  demand: number;
  /** Other open needs that miss at least one of the same criteria terms. */
  sharedWith: string[];
  /** 1 for adapt, 2 for build. */
  effort: number;
  /** demand × (1 + sharedWith) ÷ effort. */
  priority: number;
}

export interface Notification {
  need: string;
  change: "newly-satisfiable" | "regressed";
  action: Action;
  capabilities: string[];
  reason: string;
  notify: { by: string; kind: SourceKind; ref: string }[];
}

export interface Reconciliation {
  format: typeof RECONCILIATION_FORMAT;
  at: string;
  since: string | null;
  needs: NeedSummary[];
  newlySatisfiable: string[];
  regressed: string[];
  notifications: Notification[];
  opportunities: Opportunity[];
  /** Capabilities chosen for an open need but only discovered so far. */
  underused: { capability: string; needs: string[] }[];
  /** Capabilities covering half or more of two or more open needs. */
  widelyUseful: { capability: string; needs: string[] }[];
  events: SupplyEvent[];
  catalogue: { capabilities: number; available: number };
}

/**
 * Reassess every open need against the catalogue, compare each with its last
 * assessment, and gather what changed into a {@link Reconciliation}.
 */
export function reconcile(
  ledger: Ledger,
  now: string,
  options: AssessOptions = {},
): Reconciliation {
  const since = ledger.lastReconciledAt;
  const summaries: NeedSummary[] = [];
  const notifications: Notification[] = [];
  const open = Object.values(ledger.needs).filter((n) => n.status === "open")
    .sort((a, b) => a.id.localeCompare(b.id));
  for (const need of open) {
    const next = assessNeed(ledger, need, now, options);
    const change = compare(need.assessment, next);
    need.assessment = next;
    need.history.push({
      at: now,
      action: next.recommendation.action,
      capabilities: next.recommendation.capabilities,
      coverage: next.coverage,
      change,
    });
    if (need.history.length > MAX_HISTORY) need.history.shift();
    if (change === "newly-satisfiable" || change === "regressed") {
      notifications.push({
        need: need.id,
        change,
        action: next.recommendation.action,
        capabilities: next.recommendation.capabilities,
        reason: next.recommendation.reason,
        notify: need.sources.map((s) => ({
          by: s.by,
          kind: s.kind,
          ref: s.ref,
        })),
      });
    }
  }
  for (
    const need of Object.values(ledger.needs).sort((a, b) =>
      a.id.localeCompare(b.id)
    )
  ) {
    const a = need.status === "open" ? need.assessment : null;
    summaries.push({
      id: need.id,
      statement: need.statement,
      status: need.status,
      demand: demandOf(need),
      action: a?.recommendation.action ?? null,
      capabilities: a?.recommendation.capabilities ?? [],
      reason: a?.recommendation.reason ?? null,
      coverage: a?.coverage ?? 0,
      change: need.status === "open"
        ? need.history.at(-1)?.change ?? null
        : null,
    });
  }

  const missingTerms = new Map<string, Set<string>>();
  for (const need of open) {
    const a = need.assessment!;
    const best = a.candidates.find((c) => c.availability === "available");
    const missing = best ? best.missing : need.criteria;
    missingTerms.set(need.id, criteriaTerms(missing));
  }
  const opportunities: Opportunity[] = open
    .filter((n) =>
      n.assessment!.recommendation.action === "build" ||
      n.assessment!.recommendation.action === "adapt"
    )
    .map((n) => {
      const a = n.assessment!;
      const action = a.recommendation.action as "adapt" | "build";
      const mine = missingTerms.get(n.id)!;
      const sharedWith = open
        .filter((o) =>
          o.id !== n.id && [...missingTerms.get(o.id)!].some((t) => mine.has(t))
        )
        .map((o) => o.id);
      const effort = action === "adapt" ? 1 : 2;
      const capability = action === "adapt"
        ? a.recommendation.capabilities[0]
        : null;
      const best = capability
        ? a.candidates.find((c) => c.capability === capability)
        : null;
      return {
        need: n.id,
        statement: n.statement,
        action,
        capability,
        missing: best ? best.missing : n.criteria,
        demand: a.demand.score,
        sharedWith,
        effort,
        priority:
          Math.round(a.demand.score * (1 + sharedWith.length) / effort * 100) /
          100,
      };
    })
    .sort((a, b) =>
      b.priority - a.priority || a.effort - b.effort ||
      a.need.localeCompare(b.need)
    );

  const chosen = new Map<string, string[]>();
  const candidateOf = new Map<string, string[]>();
  for (const n of open) {
    const a = n.assessment!;
    if (SATISFIABLE.has(a.recommendation.action)) {
      for (const c of a.recommendation.capabilities) {
        chosen.set(c, [...(chosen.get(c) ?? []), n.id]);
      }
    }
    for (const c of a.candidates) {
      // A one-word overlap with a long need is not evidence of usefulness.
      if (c.availability !== "available" || c.coverage < 0.5) continue;
      candidateOf.set(c.capability, [
        ...(candidateOf.get(c.capability) ?? []),
        n.id,
      ]);
    }
  }
  const underused = [...chosen]
    .filter(([c]) => readinessOf(ledger.capabilities[c]) === "discovered")
    .map(([capability, needs]) => ({ capability, needs }))
    .sort((a, b) =>
      b.needs.length - a.needs.length ||
      a.capability.localeCompare(b.capability)
    );
  const widelyUseful = [...candidateOf]
    .filter(([, needs]) => needs.length >= 2)
    .map(([capability, needs]) => ({ capability, needs }))
    .sort((a, b) =>
      b.needs.length - a.needs.length ||
      a.capability.localeCompare(b.capability)
    );

  const caps = Object.values(ledger.capabilities);
  ledger.lastReconciledAt = now;
  return {
    format: RECONCILIATION_FORMAT,
    at: now,
    since,
    needs: summaries,
    newlySatisfiable: notifications.filter((n) =>
      n.change === "newly-satisfiable"
    ).map((n) => n.need),
    regressed: notifications.filter((n) => n.change === "regressed").map((n) =>
      n.need
    ),
    notifications,
    opportunities,
    underused,
    widelyUseful,
    events: ledger.events.filter((e) => since === null || e.at > since),
    catalogue: {
      capabilities: caps.length,
      available: caps.filter((c) => availabilityOf(c) === "available").length,
    },
  };
}
