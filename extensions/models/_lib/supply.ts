/**
 * The supply-side assessment: what may stop another team adopting an
 * extension, read only from facts that already exist (the registry entry and
 * the repository's `swamp-extension-review/*.json` rubrics), and a draft
 * improvement request for each extension that has any. Pure, so it is tested
 * without swamp or the network.
 *
 * Drafts take the inputs of the `@puddleworks/capture-log-request` workflow.
 * Nothing here logs them: a person reviews and logs them in Capture.
 *
 * @module
 */
import { parseInfo, readiness, type RegistryFacts } from "./harvest.ts";

/** Registry facts the assessment reads, beyond those tracking stores. */
export interface SupplyFacts extends RegistryFacts {
  extension: string;
  repository: string | null;
  updatedAt: string | null;
  deprecated: string | null;
  yanked: string | null;
}

/** One dimension of a review rubric. */
export interface Verdict {
  id: string;
  verdict: string;
  note: string;
}

/** One `swamp-extension-review/*.json` file. */
export interface Review {
  version: string;
  reviewedAt: string;
  dimensions: Verdict[];
}

/** Something that may stop another team adopting the extension. */
export interface Barrier {
  key: BarrierKey;
  text: string;
}

export type BarrierKey =
  | "licence"
  | "repository-missing"
  | "repository-unverified"
  | "score"
  | "labels"
  | "stale"
  | "deprecated"
  | "yanked"
  | "review-missing"
  | "review-outdated"
  | "review-issues";

/** The inputs `@puddleworks/capture-log-request` accepts. */
export const CAPTURE_INPUTS = [
  "title",
  "description",
  "currentProcess",
  "phrase",
  "candidateExtensions",
  "sourceRef",
  "requester",
] as const;

/** A request ready to log with `@puddleworks/capture-log-request`. */
export interface CaptureDraft {
  title: string;
  description: string;
  currentProcess: string;
  candidateExtensions: string[];
  /** The idempotency key: one request per extension version. */
  sourceRef: string;
}

/** What the assessment found for one extension. */
export interface Assessment {
  extension: string;
  version: string | null;
  facts: SupplyFacts;
  /** The review of the published version that counts, if any. */
  review: { version: string; reviewedAt: string; issues: string[] } | null;
  /** False when the review rubric could not be checked this run. */
  reviewChecked: boolean;
  barriers: Barrier[];
  draft: CaptureDraft | null;
}

const AMP_REPO =
  /^https:\/\/ampcode\.com\/(@[a-z0-9][a-z0-9_-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*?)\/?$/;

/**
 * The clone URL of an Amp-hosted repository (`https://ampcode.com/@ns/name`),
 * or null. The result becomes a git argument, so anything else is refused.
 */
export function ampRepository(url: string): string | null {
  const match = AMP_REPO.exec(url);
  if (!match || match[1].includes("..")) return null;
  return `https://ampcode.com/${match[1]}`;
}

/** Days without a registry update before an extension counts as stale. */
export const STALE_DAYS = 180;

const str = (v: unknown) => (typeof v === "string" && v ? v : null);

/** Pick the facts the assessment needs out of `swamp extension info --json`. */
export function parseSupply(info: Record<string, unknown>): SupplyFacts {
  const extension = str(info.name);
  if (!extension) throw new Error("Registry output has no extension name.");
  const deprecatedAt = str(info.deprecatedAt);
  const yankedAt = str(info.yankedAt);
  return {
    ...parseInfo(info),
    extension,
    repository: str(info.repository),
    updatedAt: str(info.updatedAt),
    deprecated: deprecatedAt
      ? str(info.deprecationReason) ?? "no reason given"
      : null,
    yanked: yankedAt ? str(info.yankReason) ?? "no reason given" : null,
  };
}

/** Check a review file's shape, keeping only what the assessment reads. */
export function parseReview(raw: Record<string, unknown>): Review {
  const version = str(raw.version);
  if (!version) throw new Error("A review has no version.");
  if (!Array.isArray(raw.dimensions)) {
    throw new Error(`The review of ${version} has no dimensions.`);
  }
  return {
    version,
    reviewedAt: str(raw.reviewedAt) ?? "",
    dimensions: raw.dimensions.map((d: Record<string, unknown>) => ({
      id: String(d?.id ?? ""),
      verdict: String(d?.verdict ?? ""),
      note: String(d?.note ?? ""),
    })),
  };
}

/** The latest review of `version`; repos keep one file per review round. */
export function latestReview(
  reviews: Review[],
  version: string | null,
): Review | null {
  return reviews.filter((r) => r.version === version)
    .sort((a, b) => a.reviewedAt.localeCompare(b.reviewedAt)).at(-1) ?? null;
}

const READINESS_TEXT: Record<string, Barrier> = {
  licence: {
    key: "licence",
    text:
      "No licence in the registry, so another team can't tell whether they may reuse it.",
  },
  repository: {
    key: "repository-unverified",
    text:
      "The registry has not verified the repository, so a team can't confirm the published code comes from it.",
  },
  score: {
    key: "score",
    text: "The registry quality score is below the local guideline of 80.",
  },
};

function reviewBarriers(
  facts: SupplyFacts,
  reviews: Review[] | null | undefined,
): { barriers: Barrier[]; review: Assessment["review"] } {
  const version = facts.latestVersion;
  // Not checked this run: no judgement either way.
  if (reviews === undefined) return { review: null, barriers: [] };
  if (reviews === null) {
    return {
      review: null,
      barriers: [{
        key: "review-missing",
        text: !facts.repository
          ? "There is no repository to read a review rubric from, so nothing shows the published version was reviewed."
          : ampRepository(facts.repository)
          ? `The repository is Amp-hosted (${facts.repository}) and its review rubric couldn't be read, so nothing shows the published version was reviewed.`
          : `The review rubric in ${facts.repository} could not be read publicly (the repository may be private), so another team can't see that the published version was reviewed.`,
      }],
    };
  }
  if (reviews.length === 0) {
    return {
      review: null,
      barriers: [{
        key: "review-missing",
        text:
          "The repository has no swamp-extension-review files, so nothing shows the extension was reviewed.",
      }],
    };
  }
  const current = latestReview(reviews, version);
  if (!current) {
    const newest = [...reviews].sort((a, b) =>
      a.reviewedAt.localeCompare(b.reviewedAt)
    ).at(-1)!;
    return {
      review: null,
      barriers: [{
        key: "review-outdated",
        text:
          `The published version ${version} has no review; the latest review covers ${newest.version}.`,
      }],
    };
  }
  const issues = current.dimensions.filter((d) =>
    d.verdict === "issue" || d.verdict === "fail"
  );
  return {
    review: {
      version: current.version,
      reviewedAt: current.reviewedAt,
      issues: issues.map((d) => d.id),
    },
    barriers: issues.length === 0 ? [] : [{
      key: "review-issues",
      text: `The review of ${version} left open findings: ${
        issues.map((d) => `${d.id} (${d.verdict})`).join(", ")
      }.`,
    }],
  };
}

function draftFor(a: Omit<Assessment, "draft">): CaptureDraft {
  const name = a.extension;
  const version = a.version ?? "unpublished";
  return {
    title: `Lower the adoption barriers in ${name}`.slice(0, 200),
    description: [
      `Harvester's supply-side assessment of ${name} ${version} found what may stop another team adopting it:`,
      ...a.barriers.map((b) => `- ${b.text}`),
      "Done when a new assessment of the next published version finds none of these.",
    ].join("\n"),
    currentProcess: `Published as ${name} ${version}. Licence: ${
      a.facts.license ?? "none"
    }. Repository: ${a.facts.repository ?? "none"} (${
      a.facts.repositoryVerified ? "verified" : "not verified"
    }). Score: ${a.facts.scorePercentage ?? "none"}. Labels: ${
      a.facts.labels.join(", ") || "none"
    }. Last updated: ${a.facts.updatedAt?.slice(0, 10) ?? "unknown"}. Review: ${
      a.review
        ? `${a.review.version}, ${a.review.reviewedAt.slice(0, 10)}`
        : a.reviewChecked
        ? "none for this version"
        : "not checked this run"
    }.`,
    candidateExtensions: [],
    sourceRef: `harvester-supply:${name}@${version}`,
  };
}

/**
 * Assess one extension. `reviews` is null when the repository's rubrics could
 * not be read, empty when it has none, and undefined when the read failed this
 * run for a reason that says nothing about the repository, such as a rate limit.
 */
export function assess(
  facts: SupplyFacts,
  reviews: Review[] | null | undefined,
  now: string,
): Assessment {
  const barriers: Barrier[] = [];
  for (const concern of readiness(facts)) {
    if (concern.key === "repository" && !facts.repository) {
      barriers.push({
        key: "repository-missing",
        text:
          "The registry links no repository, so a team can't read the source or raise an issue.",
      });
    } else {
      barriers.push(READINESS_TEXT[concern.key]);
    }
  }
  if (facts.labels.length === 0) {
    barriers.push({
      key: "labels",
      text: "No labels, so it is hard to find by searching the registry.",
    });
  }
  if (
    facts.updatedAt &&
    Date.parse(now) - Date.parse(facts.updatedAt) >= STALE_DAYS * 86_400_000
  ) {
    barriers.push({
      key: "stale",
      text: `Not updated in the registry since ${
        facts.updatedAt.slice(0, 10)
      }, over ${STALE_DAYS} days ago.`,
    });
  }
  if (facts.deprecated) {
    barriers.push({
      key: "deprecated",
      text: `Deprecated in the registry: ${facts.deprecated}.`,
    });
  }
  if (facts.yanked) {
    barriers.push({
      key: "yanked",
      text: `Yanked from the registry: ${facts.yanked}.`,
    });
  }
  const checked = reviewBarriers(facts, reviews);
  barriers.push(...checked.barriers);
  const found = {
    extension: facts.extension,
    version: facts.latestVersion,
    facts,
    review: checked.review,
    reviewChecked: reviews !== undefined,
    barriers,
  };
  return { ...found, draft: barriers.length ? draftFor(found) : null };
}

/** The supply-side report: barriers per extension, then the drafts. */
export function renderSupply(
  assessments: Assessment[],
  unreadable: string[],
  now: string,
  collectives: string[],
  unchecked: { extension: string; reason: string }[] = [],
): string {
  const sorted = [...assessments].sort((a, b) =>
    b.barriers.length - a.barriers.length ||
    a.extension.localeCompare(b.extension)
  );
  const out = [
    "# Supply-side assessment",
    "",
    `Taken ${now}. Own collectives only: ${
      collectives.map((c) => `@${c}`).join(", ") || "none"
    }. Read from the registry and each repository's swamp-extension-review files. Nothing was logged in Capture.`,
    "",
    "| Extension | Version | Barriers |",
    "| --- | --- | --- |",
    ...sorted.map((a) =>
      `| ${a.extension} | ${a.version ?? "–"} | ${
        a.barriers.map((b) => b.key).join(", ") || "none"
      } |`
    ),
    "",
  ];
  for (const name of unreadable) {
    out.push(`- ${name} could not be read from the registry.`);
  }
  for (const u of unchecked) {
    out.push(
      `- ${u.extension}: review rubric not checked this run (${u.reason}). Run again later; this is not a barrier.`,
    );
  }
  if (unreadable.length || unchecked.length) out.push("");
  out.push("## Draft improvement requests", "");
  out.push(
    "Inputs for `@puddleworks/capture-log-request`. Review each, then log it in Capture yourself.",
    "",
  );
  for (const a of sorted) {
    if (!a.draft) continue;
    out.push(
      `### ${a.draft.title}`,
      "",
      `sourceRef: ${a.draft.sourceRef}`,
      "",
      a.draft.description,
      "",
      `Current process: ${a.draft.currentProcess}`,
      "",
    );
  }
  return out.join("\n");
}
