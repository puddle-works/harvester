/**
 * Judging one extension's review score: its registry entry beside a local
 * `swamp extension quality` result, and what would earn each missing point.
 * Pure: it reads nothing and runs nothing (see score_source.ts for that).
 *
 * @module
 */
import { clean } from "./supply.ts";

/** What the registry says about the published version's score. */
export interface RegistryScore {
  name: string;
  version: string | null;
  repository: string | null;
  repositoryVerified: boolean;
  /** Null until the registry has scored the version. */
  percentage: number | null;
  grade: string | null;
}

/** One line of the scorecard, as `swamp extension quality --json` gives it. */
export interface Factor {
  id: string;
  label: string;
  earnedPoints: number;
  maxPoints: number;
  status: string;
  remediation: string;
}

/** What cost the dependency-trust points, one entry for each finding. */
export interface DependencyFinding {
  /** blocker, loose, or for a dependency nobody audited, swamp's fix for it. */
  kind: string;
  dependency: string;
  remediation: string;
}

/** The parts of a quality result the review uses. */
export interface Quality {
  maxPoints: number;
  factors: Factor[];
  dependencies: DependencyFinding[];
}

/** What came of looking for the checkout and scoring it. */
export type LocalRead =
  | { kind: "missing"; reason: string }
  | { kind: "failed"; where: string; reason: string }
  | { kind: "read"; where: string; version: string | null; quality: Quality };

/** A percentage with its grade. */
export interface Score {
  percentage: number;
  grade: string;
}

/** A factor not earned, and what would earn it. */
export interface Gap {
  id: string;
  label: string;
  points: number;
  suggestion: string;
  /** The score with only this factor put right; null when that isn't known. */
  reaches: Score | null;
}

/** The whole review: the figures, and the answer's lines. */
export interface ScoreReview {
  registry: RegistryScore | null;
  local:
    | (Score & {
      where: string;
      version: string | null;
      earnedPoints: number;
      maxPoints: number;
    })
    | null;
  /** Why there is no local score; empty when there is one. */
  localNote: string;
  gaps: Gap[];
  /** Empty only when nothing is left to earn, here and in the registry. */
  items: { text: string }[];
}

const text = (v: unknown): string => typeof v === "string" ? v : "";
const list = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter((x) => typeof x === "object" && x !== null) : [];

/** Pick the score out of `swamp extension info --json`. */
export function parseRegistryScore(
  extension: string,
  info: Record<string, unknown>,
): RegistryScore {
  const score = info.score as Record<string, unknown> | null | undefined;
  return {
    name: text(info.name) || extension,
    version: text(info.latestVersion) || null,
    repository: text(info.repository) || null,
    repositoryVerified: info.repositoryVerified === true,
    percentage: typeof score?.percentage === "number" ? score.percentage : null,
    grade: text(score?.grade) || null,
  };
}

const BLOCKERS = ["deprecated-version", "jsr-missing", "jsr-yanked"];

function dependencyFindings(trust: unknown): DependencyFinding[] {
  const result = (trust ?? {}) as Record<string, unknown>;
  const finding = (kind: string, issue: Record<string, unknown>) => ({
    kind,
    dependency: clean(text(issue.dependency), 120),
    remediation: clean(text(issue.remediation)),
  });
  return [
    ...list(result.errors).map((issue) => finding("blocker", issue)),
    // A warning with no cause is advice and costs no points.
    ...list(result.warnings).filter((w) => text(w.cause)).map((issue) => {
      const cause = text(issue.cause);
      if (BLOCKERS.includes(cause)) return finding("blocker", issue);
      if (cause === "loose-specifier") return finding("loose", issue);
      return finding(
        cause === "not-audited" ? text(issue.notAuditedFix) || "other" : cause,
        issue,
      );
    }),
  ];
}

/**
 * Read `swamp extension quality --json`. It prints its result even when it
 * exits 1 over something that would block a push. Null when `output` isn't one.
 */
export function parseQuality(output: string): Quality | null {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(output);
  } catch {
    return null;
  }
  const factors = list(raw?.factors).map((f) => ({
    id: text(f.id),
    label: clean(text(f.label) || text(f.id), 120),
    earnedPoints: Number(f.earnedPoints),
    maxPoints: Number(f.maxPoints),
    status: text(f.status),
    remediation: clean(text(f.remediation)),
  }));
  const maxPoints = Number(raw?.maxEarnablePoints);
  const readable = factors.length > 0 && maxPoints > 0 &&
    factors.every((f) =>
      f.id && Number.isFinite(f.earnedPoints) && Number.isFinite(f.maxPoints)
    );
  if (!readable) return null;
  return {
    maxPoints,
    factors,
    dependencies: dependencyFindings(raw.dependencyTrust),
  };
}

/** The scorecard's own sum: whole percent rounded down, then the grade. */
export function scoreOf(points: number, maxPoints: number): Score {
  const percentage = Math.floor((points * 100) / maxPoints);
  const grade = percentage >= 90
    ? "A"
    : percentage >= 75
    ? "B"
    : percentage >= 60
    ? "C"
    : percentage >= 40
    ? "D"
    : "F";
  return { percentage, grade };
}

/**
 * What earns each factor of rubric v7. dependency-trust and
 * repository-verified depend on the cause; these are their general forms.
 */
export const SUGGESTIONS: Record<string, string> = {
  "has-readme":
    "write a README.md and list it under additionalFiles in manifest.yaml",
  "readme-example": "add a fenced code block with an example to the README",
  "rich-readme":
    "make the README at least 500 characters long, with at least two fenced code blocks",
  "symbols-docs":
    "give at least 80% of the exported symbols a JSDoc description",
  "fast-check":
    "fix the file swamp could not analyse; the check itself is always earned",
  "dependency-trust":
    "import every dependency as npm: or jsr: at an exact version that passes the audit",
  "secret-safe-docs":
    "show secrets in the docs only as vault expressions, never as values on a command line",
  "description": "add a description to manifest.yaml",
  "platforms":
    "correct platforms in manifest.yaml, or leave it out if every platform works",
  "has-license":
    "set license in manifest.yaml to a current SPDX id, such as MIT",
  "license-file":
    "add a LICENSE file and list it under additionalFiles in manifest.yaml",
  "repository-verified":
    "set repository in manifest.yaml to the https URL of a public repository on github.com, gitlab.com, codeberg.org or bitbucket.org",
};

const VERIFY_BY_PUBLISHING =
  "make the repository public if it isn't, then publish, since only the registry can confirm it";

const DEPENDENCY_FIXES: Record<string, string> = {
  blocker:
    "change the version or the package, since this one is vulnerable, deprecated, yanked or missing",
  loose: "pin the exact version",
  origin: "replace code from outside npm and JSR with an npm: or jsr: package",
  specifier: "change to a version npm has published",
  name: "correct the npm package name",
  outage: "run the review again, since a registry lookup failed",
};

/** Every unaudited dependency is down to a failed lookup, and nothing else is wrong. */
function onlyOutages(quality: Quality): boolean {
  return quality.dependencies.length > 0 &&
    quality.dependencies.every((d) => d.kind === "outage");
}

function dependencySuggestion(quality: Quality): string {
  const byKind = Map.groupBy(quality.dependencies, (d) => d.kind);
  const parts = [...byKind].map(([kind, found]) => {
    const names = [...new Set(found.map((d) => d.dependency).filter(Boolean))];
    const more = names.length > 3 ? ` and ${names.length - 3} more` : "";
    const fix = DEPENDENCY_FIXES[kind] ?? (found[0].remediation ||
      SUGGESTIONS["dependency-trust"]);
    return names.length
      ? `${fix.replace(/\.$/, "")} (${names.slice(0, 3).join(", ")}${more})`
      : fix.replace(/\.$/, "");
  });
  return parts.join("; ") || SUGGESTIONS["dependency-trust"];
}

function suggestionFor(factor: Factor, quality: Quality): string {
  if (factor.id === "dependency-trust") return dependencySuggestion(quality);
  if (factor.id === "repository-verified" && factor.status === "provisional") {
    return VERIFY_BY_PUBLISHING;
  }
  return Object.hasOwn(SUGGESTIONS, factor.id)
    ? SUGGESTIONS[factor.id]
    : factor.remediation || "see the scorecard rubric in swamp's docs";
}

const show = (score: Score) => `${score.percentage}% (${score.grade})`;
const points = (n: number) => `${n} point${n === 1 ? "" : "s"}`;

function registryLine(registry: RegistryScore): string {
  const version = registry.version ? ` for ${registry.version}` : "";
  return registry.percentage === null
    ? `${registry.name}: the registry has no score yet${version}.`
    : `${registry.name}: the registry gives it ${registry.percentage}%${
      registry.grade ? ` (${registry.grade})` : ""
    }${version}.`;
}

/** Whether dotted version `a` is lower than `b`; false when either isn't numbers. */
function isLower(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  if ([...x, ...y].some(Number.isNaN)) return false;
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const by = (x[i] ?? 0) - (y[i] ?? 0);
    if (by !== 0) return by < 0;
  }
  return false;
}

function differenceLine(
  registry: RegistryScore,
  version: string | null,
): string {
  if (version && version === registry.version) {
    return `The two differ at the same version, ${version}: the scoring rules or the checkout may have changed since it was published.`;
  }
  if (version && registry.version && isLower(version, registry.version)) {
    return `The two differ: the published version may be older, but its number (${registry.version}) is higher than the checkout's (${version}), so the checkout is probably behind. Pull and review it again.`;
  }
  return `The two differ: the published version (${
    registry.version ?? "unknown"
  }) may be older than the checkout (${version ?? "no version"}).`;
}

function gapLine(gap: Gap, factor: Factor): string {
  // Only the general suggestion leaves out what swamp found.
  const says = factor.remediation && gap.suggestion !== factor.remediation
    ? ` swamp says: ${factor.remediation.replace(/\.?$/, ".")}`
    : "";
  const worth = gap.reaches
    ? `+${points(gap.points)}, to ${show(gap.reaches)}.`
    : `The audit could not finish, so its ${
      points(gap.points)
    } may not be lost.`;
  return `${gap.label}: ${gap.suggestion.replace(/\.$/, "")}.${says} ${worth}`;
}

/** Put the registry's score beside the checkout's and say what is left to earn. */
export function reviewScore(
  registry: RegistryScore,
  local: LocalRead,
): ScoreReview {
  const items = [{ text: registryLine(registry) }];
  if (local.kind !== "read") {
    const note = local.kind === "missing"
      ? `No source checkout to score: ${local.reason}`
      : `The checkout in ${local.where} could not be scored: ${local.reason}`;
    return {
      registry,
      local: null,
      localNote: note,
      gaps: [],
      items: [...items, { text: note }],
    };
  }
  const { quality, where, version } = local;
  // Before a publish nothing local can confirm the repository. The registry
  // already has, so its word counts.
  const factors = quality.factors.map((f) =>
    f.id === "repository-verified" && f.status === "provisional" &&
      registry.repositoryVerified
      ? { ...f, status: "earned", earnedPoints: f.maxPoints }
      : f
  );
  const earnedPoints = factors.reduce((sum, f) => sum + f.earnedPoints, 0);
  const score = scoreOf(earnedPoints, quality.maxPoints);
  const outage = onlyOutages(quality);
  const open = factors.filter((f) => f.status !== "earned");
  const gaps = open.map((f): Gap => {
    const missing = f.maxPoints - f.earnedPoints;
    return {
      id: f.id,
      label: f.label,
      points: missing,
      suggestion: suggestionFor(f, quality),
      reaches: f.id === "dependency-trust" && outage
        ? null
        : scoreOf(earnedPoints + missing, quality.maxPoints),
    };
  });
  const done = gaps.length === 0 && registry.percentage === 100;
  items.push({
    text: `The checkout in ${where} scores ${show(score)}, ${earnedPoints} of ${
      points(quality.maxPoints)
    }.`,
  });
  if (
    registry.percentage !== null && registry.percentage !== score.percentage
  ) {
    // An unfinished audit only ever lowers the checkout's score.
    const unaudited = outage && registry.percentage > score.percentage &&
      open.some((f) => f.id === "dependency-trust");
    const audit = !unaudited
      ? ""
      : open.length === 1
      ? " It may only be that the dependency audit could not finish: run the review again."
      : " Part of it may be that the dependency audit could not finish.";
    items.push({ text: differenceLine(registry, version) + audit });
  }
  gaps.forEach((gap, i) => items.push({ text: gapLine(gap, open[i]) }));
  if (gaps.length === 0) {
    items.push({ text: "Every factor is earned in the checkout." });
  }
  return {
    registry,
    local: {
      ...score,
      where,
      version,
      earnedPoints,
      maxPoints: quality.maxPoints,
    },
    localNote: "",
    gaps,
    items: done ? [] : items,
  };
}

/** The review of a name the registry doesn't have. */
export function notInRegistry(extension: string): ScoreReview {
  return {
    registry: null,
    local: null,
    localNote: "",
    gaps: [],
    items: [{ text: `${extension} is not in the registry.` }],
  };
}
