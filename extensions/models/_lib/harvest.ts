/**
 * The harvesting stage rules: what each stage of Matthew Skelton's diagram
 * needs before an extension may move on, and which registry facts those rules
 * read. Pure functions only, so the rules are testable without swamp.
 *
 * Node 6 has no legend in the diagram. Here it records an agreed adoption
 * and a usable shared offering. This is a local interpretation, not Skelton's
 * stage definition. New discovery does not reset an adopted capability.
 *
 * @module
 */

/** A stage of the harvesting diagram (0 to 6). */
export type Stage = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** A harvesting decision, independent of the activity stage. */
export type Outcome =
  | "active"
  | "deferred"
  | "declined"
  | "adopted"
  | "retired";

/** Every outcome, for validation. */
export const OUTCOMES: readonly Outcome[] = [
  "active",
  "deferred",
  "declined",
  "adopted",
  "retired",
];

/**
 * Node 0: a platform area posts a call for a capability it needs. A call
 * exists before any extension answers it, and several candidates may answer.
 */
export interface CapabilityCall {
  id: string;
  need: string;
  platform: string;
  openedAt: string;
  closedAt: string | null;
  closeNote: string | null;
  /**
   * The adopted or retired extension whose use led to this call: the
   * diagram's 6→0 arrow. Null for calls that follow from nothing tracked.
   */
  follows: string | null;
  /**
   * What checkCapture last found in Capture for this call's need. Null until
   * it is checked.
   */
  capture?: CaptureCheck | null;
}

/** A Capture request that may already ask for a call's need. */
export interface CaptureMatch {
  id: string;
  number: number | null;
  title: string;
  status: string;
  /** 1 for the same sourceRef; otherwise the share of title words in common. */
  score: number;
  /** How many asked for it, counting this call once it is added. */
  askedBy: number;
}

/**
 * What checkCapture found. `added`: the call's platform was added as a
 * requester to `request`; `error` says why the last check failed, if it did.
 * `possible`: the closest request scored below the bar, so a person decides.
 * `none`: nothing close. `failed`: Capture couldn't be asked, and `error`
 * says why; with `request` set, adding to that request failed, and the next
 * run tries that request again. `settled`: a person decided where the call
 * belongs, in `note`; `request` is the one last seen, and checkCapture leaves
 * the record alone until settleCapture resets it.
 */
export interface CaptureCheck {
  checkedAt: string;
  outcome: "added" | "possible" | "none" | "failed" | "settled";
  request: CaptureMatch | null;
  error: string | null;
  /** What the person decided, for `settled`; null or missing otherwise. */
  note?: string | null;
}

/** The sourceRef a call is known by in Capture, the same every time. */
export function captureRef(call: CapabilityCall): string {
  return `harvester:${call.id}`;
}

/**
 * The request a call belongs to in Capture, once checkCapture chose one: the
 * one it was added to, or the one adding it to failed, which the next run
 * tries again. Null when it was never added anywhere.
 */
export function keptRequest(
  previous: CaptureCheck | null,
): CaptureMatch | null {
  if (!previous?.request) return null;
  return previous.outcome === "added" || previous.outcome === "failed"
    ? previous.request
    : null;
}

/**
 * Decides what to do with Capture's matches for a call: add the call's
 * platform to the closest request when it scores at least `minScore`. Once a
 * call was added to a request, or adding it failed, it stays with that one: a
 * later run keeps the link, with that request's latest facts when Capture
 * still lists it, even when another request now scores higher, so one call
 * never counts twice.
 */
export function judgeMatches(
  matches: CaptureMatch[],
  minScore: number,
  previous: CaptureCheck | null = null,
): { outcome: "added" | "possible" | "none"; request: CaptureMatch | null } {
  const kept = keptRequest(previous);
  if (kept) {
    return {
      outcome: "added",
      request: matches.find((m) => m.id === kept.id) ?? kept,
    };
  }
  const best = matches[0] ?? null;
  if (!best) return { outcome: "none", request: null };
  return {
    outcome: best.score >= minScore ? "added" : "possible",
    request: best,
  };
}

/** The two sides of the handshake: the platform and the original grouping. */
export type Party = "platform" | "source";

/** What a party agrees to: the trial, then the adoption. */
export type Agreement = "collaboration" | "adoption";

/** One party's agreement to the recorded terms. */
export interface Consent {
  /** The team or role that agreed. */
  by: string;
  at: string;
}

/** Each party's agreement, or null until it is recorded. */
export type Handshake = Record<Party, Consent | null>;

/** A registry fact worth inspecting before a trial or an adoption. */
export type ReadinessKey = "licence" | "repository" | "score";

/** What the platform inspected and found before shaking hands. */
export interface Inspection {
  notes: string;
  at: string;
  /** The readiness concerns the registry showed when it was recorded. */
  seen: ReadinessKey[];
}

/** Optional registry classification; never evidence of an agreement. */
export const CORE_LABEL = "harvest-core";

/** Local readiness guidance, not a harvesting gate from Skelton's diagram. */
export const MIN_SCORE = 80;

/** Display names, indexed by stage. */
export const STAGE_NAMES: readonly string[] = [
  "Call for capabilities",
  "Candidate",
  "Value proposition",
  "Showcase",
  "Stewardship",
  "Collaboration and possible adoption",
  "Re-commoned (local interpretation)",
];

/** The registry facts the rules read. Nothing about people is kept here. */
export interface RegistryFacts {
  latestVersion: string | null;
  labels: string[];
  license: string | null;
  repositoryVerified: boolean;
  scorePercentage: number | null;
  pullCount: number;
}

/** One saved pull-count reading. */
export interface Reading {
  at: string;
  pullCount: number;
  /** The stage the extension was at when the reading was taken. */
  stage: Stage;
}

/** One move between stages. */
export interface Move {
  from: Stage;
  to: Stage;
  at: string;
  note: string;
}

/** Everything tracked about one extension. */
export interface Candidate {
  extension: string;
  /** The team that built it; null on records made before teams were named. */
  sourceTeam: string | null;
  /** The team adopting it; null on records made before teams were named. */
  adoptingTeam: string | null;
  stage: Stage;
  /** Historical cycle number; retained for existing records. */
  cycle: number;
  outcome: Outcome;
  decisions: { outcome: Outcome; note: string; at: string }[];
  trackedAt: string;
  stageEnteredAt: string;
  steward: string | null;
  platform: string | null;
  requestRef: string | null;
  /** The {@link CapabilityCall} this candidate answers, if any. */
  callId: string | null;
  discoveryNotes: string | null;
  flowEvidence: string | null;
  valueStatement: string | null;
  showcases: { where: string; at: string }[];
  interest: string | null;
  negotiationNotes: string | null;
  inspection: Inspection | null;
  /** The terms of the trial; each party agrees to them in `consents`. */
  collaborationAgreement: string | null;
  collaborationNotes: string | null;
  /** The terms of the adoption; each party agrees to them in `consents`. */
  adoptionAgreement: string | null;
  consents: Record<Agreement, Handshake>;
  offeringRef: string | null;
  reuseNotes: string | null;
  decision: string | null;
  /** The value recognised, attributed back to the original grouping. */
  credit: string | null;
  /** The pull count when stage 5 began, for the before/after comparison. */
  baselinePulls: number | null;
  readings: Reading[];
  history: Move[];
  /** Facts from the latest reading. */
  facts: RegistryFacts | null;
}

/** The fields a person may set with {@link record}. */
export type Evidence = Partial<
  {
    requestRef: string;
    steward: string;
    platform: string;
    discoveryNotes: string;
    flowEvidence: string;
    valueStatement: string;
    interest: string;
    negotiationNotes: string;
    /** What the platform inspected and found. Replaces the last inspection. */
    inspectionNotes: string;
    collaborationAgreement: string;
    collaborationNotes: string;
    adoptionAgreement: string;
    offeringRef: string;
    reuseNotes: string;
    decision: string;
    credit: string;
    /** Where it was shown. Adds to the list rather than replacing it. */
    showcase: string;
  }
>;

const NAME = /^@([a-z0-9][a-z0-9_-]*)\/([^/\s]+)$/i;

/** The collective part of `@collective/name`. */
export function collectiveOf(extension: string): string {
  const match = NAME.exec(extension);
  if (!match) {
    throw new Error(
      `'${extension}' is not an @collective/name extension name.`,
    );
  }
  return match[1].toLowerCase();
}

/**
 * The two sides of a harvest: the team that built the extension and the team
 * adopting it. One team on both sides is not a harvest.
 */
export interface Teams {
  sourceTeam: string;
  adoptingTeam: string;
}

function checkTeams(teams: Teams): Teams {
  const sourceTeam = teams.sourceTeam.trim();
  const adoptingTeam = teams.adoptingTeam.trim();
  if (!sourceTeam) throw new Error("Name the team that built it (sourceTeam).");
  if (!adoptingTeam) {
    throw new Error(
      "Name the team adopting it (adoptingTeam), or the open call it answers (call).",
    );
  }
  if (sourceTeam.toLowerCase() === adoptingTeam.toLowerCase()) {
    throw new Error(
      `${sourceTeam} is on both sides, so this isn't a harvest: Harvester tracks an extension one team built and another team adopts.`,
    );
  }
  return { sourceTeam, adoptingTeam };
}

/** Nobody has agreed to anything yet. */
export function noConsents(): Record<Agreement, Handshake> {
  return {
    collaboration: { platform: null, source: null },
    adoption: { platform: null, source: null },
  };
}

/**
 * Start tracking an extension at stage 0 or 1. `track` always names the
 * teams; records made before teams were named have none.
 */
export function newCandidate(
  extension: string,
  stage: Stage = 1,
  now: string = new Date().toISOString(),
  teams?: Teams,
): Candidate {
  collectiveOf(extension);
  if (stage !== 0 && stage !== 1) {
    throw new Error("Tracking starts at stage 0 or 1.");
  }
  const named = teams ? checkTeams(teams) : null;
  return {
    extension,
    sourceTeam: named?.sourceTeam ?? null,
    adoptingTeam: named?.adoptingTeam ?? null,
    stage,
    cycle: 1,
    outcome: "active",
    decisions: [],
    trackedAt: now,
    stageEnteredAt: now,
    steward: null,
    platform: null,
    requestRef: null,
    callId: null,
    discoveryNotes: null,
    flowEvidence: null,
    valueStatement: null,
    showcases: [],
    interest: null,
    negotiationNotes: null,
    inspection: null,
    collaborationAgreement: null,
    collaborationNotes: null,
    adoptionAgreement: null,
    consents: noConsents(),
    offeringRef: null,
    reuseNotes: null,
    decision: null,
    credit: null,
    baselinePulls: null,
    readings: [],
    history: [],
    facts: null,
  };
}

/** Save a pull-count reading and the facts that came with it. */
export function addReading(
  candidate: Candidate,
  facts: RegistryFacts,
  now: string = new Date().toISOString(),
): Candidate {
  return {
    ...candidate,
    facts,
    readings: [...candidate.readings, {
      at: now,
      pullCount: facts.pullCount,
      stage: candidate.stage,
    }],
  };
}

/** Whether a reading was already taken on the UTC day of `now`. */
export function readToday(candidate: Candidate, now: string): boolean {
  const day = now.slice(0, 10);
  return candidate.readings.some((r) => r.at.slice(0, 10) === day);
}

const TEXT_FIELDS = [
  "requestRef",
  "steward",
  "platform",
  "discoveryNotes",
  "flowEvidence",
  "valueStatement",
  "interest",
  "negotiationNotes",
  "collaborationAgreement",
  "collaborationNotes",
  "adoptionAgreement",
  "offeringRef",
  "reuseNotes",
  "decision",
  "credit",
] as const;

/** The terms each agreement's consents refer to. */
const TERMS: Record<Agreement, "collaborationAgreement" | "adoptionAgreement"> =
  {
    collaboration: "collaborationAgreement",
    adoption: "adoptionAgreement",
  };

/** What both parties shook hands on; fixed once the capability is adopted. */
const AGREED = ["collaborationAgreement", "adoptionAgreement", "credit"];

/**
 * Set the evidence a person supplies. Empty values are refused. Changing an
 * agreement's terms clears the consents given to the old terms.
 */
export function record(
  candidate: Candidate,
  evidence: Evidence,
  now: string = new Date().toISOString(),
): Candidate {
  const next = { ...candidate };
  const settled = candidate.outcome === "adopted" ||
    candidate.outcome === "retired";
  for (const [key, value] of Object.entries(evidence)) {
    if (value === undefined) continue;
    const known = key === "showcase" || key === "inspectionNotes" ||
      (TEXT_FIELDS as readonly string[]).includes(key);
    if (!known) throw new Error(`Unknown field '${key}'.`);
    if (typeof value !== "string" || value.trim() === "") {
      throw new Error(`'${key}' must not be empty.`);
    }
    if (settled && AGREED.includes(key)) {
      throw new Error(
        `'${key}' is what both parties agreed when ${candidate.extension} was adopted; it is kept as agreed.`,
      );
    }
    if (key === "showcase") {
      next.showcases = [...next.showcases, { where: value.trim(), at: now }];
    } else if (key === "inspectionNotes") {
      next.inspection = {
        notes: value.trim(),
        at: now,
        seen: readiness(candidate.facts).map((r) => r.key),
      };
    } else {
      for (const agreement of ["collaboration", "adoption"] as const) {
        if (key === TERMS[agreement] && value.trim() !== candidate[key]) {
          next.consents = {
            ...next.consents,
            [agreement]: { platform: null, source: null },
          };
        }
      }
      (next as Record<string, unknown>)[key] = value.trim();
    }
  }
  return next;
}

const PARTY_NAMES: Record<Party, string> = {
  platform: "the platform",
  source: "the original grouping",
};

/**
 * Record one party's agreement to the terms already recorded. The handshake
 * needs both parties, so one party cannot agree for the other.
 */
export function agree(
  candidate: Candidate,
  to: Agreement,
  party: Party,
  by: string,
  now: string = new Date().toISOString(),
): Candidate {
  if (!Object.hasOwn(TERMS, to)) throw new Error("Unknown agreement.");
  if (!Object.hasOwn(PARTY_NAMES, party)) throw new Error("Unknown party.");
  if (!by.trim()) throw new Error("Say which team or role agreed (by).");
  if (candidate.outcome !== "active") {
    throw new Error(
      `${candidate.extension} is ${candidate.outcome}; only an active candidate takes new agreements.`,
    );
  }
  if (!candidate[TERMS[to]]) {
    throw new Error(
      `Record the terms first (${TERMS[to]}); a party agrees to terms.`,
    );
  }
  if (to === "adoption" && candidate.stage < 5) {
    throw new Error(
      "Adoption is agreed after the period of collaboration (stage 5).",
    );
  }
  return {
    ...candidate,
    consents: {
      ...candidate.consents,
      [to]: { ...candidate.consents[to], [party]: { by: by.trim(), at: now } },
    },
  };
}

const CALL_ID = /^[a-z0-9][a-z0-9-]*$/;

/**
 * Post a call for a capability. No extension needs to exist yet. `follows` is
 * the adopted (or since retired) capability whose use led to this need.
 */
export function openCall(
  calls: Record<string, CapabilityCall>,
  id: string,
  need: string,
  platform: string,
  now: string = new Date().toISOString(),
  follows: Candidate | null = null,
): CapabilityCall {
  if (
    follows && follows.outcome !== "adopted" && follows.outcome !== "retired"
  ) {
    throw new Error(
      `A call follows an adopted or retired capability: ${follows.extension} is at stage ${follows.stage} (${follows.outcome}).`,
    );
  }
  if (!CALL_ID.test(id)) {
    throw new Error(
      `Call id '${id}' must be lower-case letters, digits and hyphens.`,
    );
  }
  if (Object.hasOwn(calls, id)) throw new Error(`Call '${id}' already exists.`);
  if (!need.trim()) throw new Error("Describe the capability needed (need).");
  if (!platform.trim()) {
    throw new Error("Name the platform posting the call (platform).");
  }
  return {
    id,
    need: need.trim(),
    platform: platform.trim(),
    openedAt: now,
    closedAt: null,
    closeNote: null,
    follows: follows?.extension ?? null,
  };
}

/** Close a call, with the reason. Candidates that answered it keep the link. */
export function closeCall(
  call: CapabilityCall,
  note: string,
  now: string = new Date().toISOString(),
): CapabilityCall {
  if (call.closedAt) throw new Error(`Call '${call.id}' is already closed.`);
  if (!note.trim()) throw new Error("Closing a call needs a reason.");
  return { ...call, closedAt: now, closeNote: note.trim() };
}

/** Link a candidate to the open call it answers. */
export function answerCall(
  candidate: Candidate,
  calls: Record<string, CapabilityCall>,
  id: string,
): Candidate {
  const call = Object.hasOwn(calls, id) ? calls[id] : undefined;
  if (!call) throw new Error(`No call '${id}'. Open it with 'call' first.`);
  if (call.closedAt) throw new Error(`Call '${id}' is closed.`);
  return { ...candidate, callId: id };
}

/** The registry facts a platform should inspect, with the reason for each. */
export function readiness(
  facts: RegistryFacts | null,
): { key: ReadinessKey; text: string }[] {
  if (!facts) return [];
  const out: { key: ReadinessKey; text: string }[] = [];
  if (!facts.license) {
    out.push({
      key: "licence",
      text: "review the missing licence before reuse.",
    });
  }
  if (!facts.repositoryVerified) {
    out.push({ key: "repository", text: "the repository is not verified." });
  }
  if ((facts.scorePercentage ?? 0) < MIN_SCORE) {
    out.push({
      key: "score",
      text: `quality score is below the local guideline of ${MIN_SCORE}.`,
    });
  }
  return out;
}

/** "The platform inspects it": before the handshake, and of what is known now. */
function inspectionBlockers(c: Candidate): string[] {
  if (!c.inspection) {
    return ["Record what the platform inspected and found (inspectionNotes)."];
  }
  const seen = c.inspection.seen;
  const unseen = readiness(c.facts).filter((r) => !seen.includes(r.key));
  if (unseen.length === 0) return [];
  return [
    `Inspect again (inspectionNotes): since the inspection of ${
      c.inspection.at.slice(0, 10)
    } the registry shows a concern with the ${
      unseen.map((r) => r.key).join(", ")
    }.`,
  ];
}

/** Terms, then each party's own agreement to them. */
function handshakeBlockers(c: Candidate, to: Agreement): string[] {
  if (!c[TERMS[to]]) {
    return [
      to === "collaboration"
        ? "Record the terms of the trial: scope and care responsibilities (collaborationAgreement)."
        : "Record the terms of the adoption: maintenance and support responsibilities (adoptionAgreement).",
    ];
  }
  return (["platform", "source"] as const)
    .filter((party) => !c.consents[to][party])
    .map((party) =>
      `Record that ${
        PARTY_NAMES[party]
      } agrees to the ${to} terms (agree to=${to} party=${party}).`
    );
}

/** What a trial needs: named parties, a negotiation, an inspection, a handshake. */
function collaborationBlockers(c: Candidate): string[] {
  const out: string[] = [];
  if (!c.platform) out.push("Name the adopting platform (platform).");
  if (!c.steward) out.push("Name the steward (steward).");
  if (!c.negotiationNotes) {
    out.push("Record the negotiation notes (negotiationNotes).");
  }
  out.push(...inspectionBlockers(c));
  out.push(...handshakeBlockers(c, "collaboration"));
  return out;
}

function adoptionBlockers(c: Candidate): string[] {
  const out = collaborationBlockers(c);
  if (!c.collaborationNotes) {
    out.push(
      "Record trial feedback and the originating team's needs (collaborationNotes).",
    );
  }
  out.push(...handshakeBlockers(c, "adoption"));
  if (!c.credit) {
    out.push(
      "Record the value recognised and attribute it back to the original grouping (credit).",
    );
  }
  if (!c.offeringRef) {
    out.push(
      "Link the usable offering, documentation and support route (offeringRef).",
    );
  }
  return out;
}

/** What stops the candidate moving to `to`. Empty means it may move. */
export function blockers(candidate: Candidate, to: Stage): string[] {
  const c = candidate;
  const out: string[] = [];
  if (c.outcome === "deferred" || c.outcome === "declined") {
    return [
      `${c.outcome}: use decide with outcome=active and a reason to resume.`,
    ];
  }
  if (c.stage === 6) {
    return [
      "Stage 6 does not restart; keep the agreement and record reuseNotes.",
    ];
  }
  if (to !== c.stage + 1) return ["Move only to the next stage."];
  switch (c.stage) {
    case 0:
      if (!c.requestRef && !c.callId) {
        out.push(
          "Link it to an open call with 'answer', or record the outside request (requestRef).",
        );
      }
      break;
    case 1:
      if (!c.discoveryNotes) {
        out.push(
          "Record the source team, discovery source and follow-up (discoveryNotes).",
        );
      }
      if (!c.flowEvidence) {
        out.push("Record a demonstrated improvement to flow (flowEvidence).");
      }
      break;
    case 2:
      if (!c.valueStatement) {
        out.push(
          "Describe wider value, beneficiaries and incentives to share (valueStatement).",
        );
      }
      break;
    case 3:
      if (c.showcases.length === 0) {
        out.push("Record where it was shown (showcase).");
      }
      if (!c.interest) {
        out.push("Record prospective buyers and their feedback (interest).");
      }
      break;
    case 4:
      out.push(...collaborationBlockers(c));
      break;
    case 5:
      out.push(...adoptionBlockers(c));
      break;
  }
  return out;
}

/** Move through activities 0–5; adoption is an explicit decision, not a label. */
export function advance(
  candidate: Candidate,
  to: Stage,
  note: string,
  now: string = new Date().toISOString(),
): Candidate {
  if (candidate.stage === 6 || to !== candidate.stage + 1) {
    throw new Error(
      "Move only to the next stage; stage 6 never resets an adoption.",
    );
  }
  if (to === 6) {
    throw new Error("Use decide with outcome=adopted and a reason to adopt.");
  }
  const stops = blockers(candidate, to);
  if (stops.length > 0) {
    throw new Error(
      `${candidate.extension} cannot move to stage ${to}:\n- ${
        stops.join("\n- ")
      }`,
    );
  }
  const moved: Candidate = {
    ...candidate,
    stage: to,
    stageEnteredAt: now,
    history: [...candidate.history, {
      from: candidate.stage,
      to,
      at: now,
      note,
    }],
  };
  if (to === 5) {
    moved.baselinePulls = candidate.readings.at(-1)?.pullCount ?? null;
  }
  return moved;
}

/**
 * Defer, decline, resume, adopt or retire without discarding evidence or
 * ownership. Retiring ends an adoption: the platform stops offering the
 * capability, and the record stays.
 */
export function decide(
  candidate: Candidate,
  outcome: Outcome,
  note: string,
  now: string = new Date().toISOString(),
): Candidate {
  if (!OUTCOMES.includes(outcome)) {
    throw new Error("Unknown harvesting outcome.");
  }
  if (!note.trim()) throw new Error("A decision needs a reason.");
  if (candidate.outcome === "retired") {
    throw new Error(
      "A retired adoption stays as history; what follows it is a new call or candidate.",
    );
  }
  if (candidate.outcome === "adopted" && outcome !== "retired") {
    throw new Error(
      "An adoption ends only with outcome=retired and a reason; until then record reuseNotes.",
    );
  }
  if (outcome === "retired" && candidate.outcome !== "adopted") {
    throw new Error(
      "Only an adopted capability is retired; before adoption use deferred or declined.",
    );
  }
  if (outcome === "adopted") {
    if (candidate.outcome !== "active" || candidate.stage < 5) {
      throw new Error(
        "Adoption needs an active candidate at stage 5 (or legacy stage 6).",
      );
    }
    const stops = adoptionBlockers(candidate);
    if (stops.length > 0) {
      throw new Error(`Cannot adopt:\n- ${stops.join("\n- ")}`);
    }
  }
  const adopting = outcome === "adopted" && candidate.stage === 5;
  return {
    ...candidate,
    outcome,
    decision: note.trim(),
    decisions: [...candidate.decisions, {
      outcome,
      note: note.trim(),
      at: now,
    }],
    stage: adopting ? 6 : candidate.stage,
    stageEnteredAt: adopting ? now : candidate.stageEnteredAt,
    history: adopting
      ? [...candidate.history, { from: 5, to: 6, at: now, note: note.trim() }]
      : candidate.history,
  };
}

/** Things worth a person's attention that are not blockers. */
export function flags(candidate: Candidate): string[] {
  const out: string[] = [];
  const facts = candidate.facts;
  if (facts?.labels.includes(CORE_LABEL) && candidate.outcome !== "adopted") {
    out.push(
      candidate.outcome === "retired"
        ? `Still has the '${CORE_LABEL}' label after the adoption was retired.`
        : `Has the '${CORE_LABEL}' label but no explicit adoption is recorded.`,
    );
  }
  if (
    candidate.stage === 6 && candidate.outcome !== "adopted" &&
    candidate.outcome !== "retired"
  ) {
    out.push(
      "Legacy stage 6: review the agreement before recording adoption with decide.",
    );
  }
  for (const concern of readiness(facts)) {
    out.push(`Readiness: ${concern.text}`);
  }
  return out;
}

/** Pick the facts the rules need out of `swamp extension info --json`. */
export function parseInfo(info: Record<string, unknown>): RegistryFacts {
  if (typeof info.pullCount !== "number") {
    throw new Error("Registry output has no numeric pullCount.");
  }
  const score = info.score as { percentage?: unknown } | null | undefined;
  return {
    latestVersion: typeof info.latestVersion === "string"
      ? info.latestVersion
      : null,
    labels: Array.isArray(info.labels)
      ? info.labels.filter((l): l is string => typeof l === "string")
      : [],
    license: typeof info.license === "string" ? info.license : null,
    repositoryVerified: info.repositoryVerified === true,
    scorePercentage: typeof score?.percentage === "number"
      ? score.percentage
      : null,
    pullCount: info.pullCount,
  };
}

/**
 * Pick the username and collectives out of `swamp auth whoami --json`. A
 * collective token (as used in CI) has no username: it acts for the one
 * collective in `collectiveSlug`, which stands in for the name.
 */
export function parseWhoami(
  who: Record<string, unknown>,
): { username: string; collectives: string[] } {
  const slug = who.collectiveToken === true &&
      typeof who.collectiveSlug === "string" && who.collectiveSlug
    ? who.collectiveSlug
    : null;
  const username = typeof who.username === "string" && who.username
    ? who.username
    : slug;
  if (!username) throw new Error("Not signed in: run `swamp auth login`.");
  const listed = Array.isArray(who.collectives)
    ? who.collectives.filter((c): c is string => typeof c === "string")
    : [];
  return {
    username,
    collectives: slug && !listed.includes(slug) ? [...listed, slug] : listed,
  };
}
