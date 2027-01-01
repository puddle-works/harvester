/**
 * The supply-side assessment: what may stop another team adopting an
 * extension, read only from facts that already exist (the registry entry and
 * the repository's `swamp-extension-review/*.json` rubrics), and a draft GitHub
 * issue for each extension that has any. Pure, so it is tested without swamp or
 * the network.
 *
 * An improvement to an extension is a GitHub issue in that extension's own
 * repository (ADR 0009). Nothing here opens one or runs `gh`: a person reviews
 * each draft and opens the issue. A repository not on GitHub gets a note to
 * send the draft for BACKLOG.md instead.
 *
 * @module
 */
import {
  collectiveOf,
  parseInfo,
  readiness,
  type RegistryFacts,
} from "./harvest.ts";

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
  | "review-unreadable"
  | "review-outdated"
  | "review-issues";

/** A GitHub issue for a person to open in the extension's own repository. */
export interface IssueDraft {
  title: string;
  /**
   * The issue body: the barriers, what "done" means, then the external
   * reference, so a search of the repository's issues finds it.
   */
  description: string;
  /** Where the issue goes: the repository as the registry gives it, if any. */
  repository: string | null;
  /**
   * The draft's external reference: one per extension version, so an issue
   * already opened from this draft can be found before opening another.
   */
  externalRef: string;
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
  draft: IssueDraft | null;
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

/**
 * Whether a repository URL is on GitHub, by its parsed host, in any form the
 * registry may give: any scheme, www, any case, git+, a user, git@host:path,
 * no scheme at all, or a path below the repository. A host that only starts
 * with github.com, or github.com before an `@`, is not GitHub. Decides only
 * the BACKLOG.md note; API paths use githubRepository.
 */
export function onGitHub(url: string): boolean {
  const u = url.trim();
  const isGitHub = (host: string) => /^(?:www\.)?github\.com$/i.test(host);
  // git@github.com:owner/repo, which is not a URL.
  const scp = /^[^@/\s]+@([^:/\s]+):/.exec(u);
  if (scp) return isGitHub(scp[1]);
  const withScheme = u.replace(/^git\+/i, "");
  try {
    return isGitHub(
      new URL(
        /^[a-z][a-z0-9+.-]*:\/\//i.test(withScheme)
          ? withScheme
          : `https://${withScheme}`,
      ).hostname,
    );
  } catch {
    return false;
  }
}

const GITHUB_REPO =
  /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/;

/**
 * The owner and name of a GitHub repository URL, or null. They become parts
 * of API paths, so dot segments are refused.
 */
export function githubRepository(
  url: string,
): { owner: string; repo: string } | null {
  const match = GITHUB_REPO.exec(url);
  if (!match) return null;
  const [, owner, repo] = match;
  if ([owner, repo].some((part) => part === "." || part === "..")) return null;
  return { owner, repo };
}

/** One review file as read from a repository; text is null when too large. */
export interface ReviewFile {
  name: string;
  text: string | null;
}

/**
 * Registry and repository text is untrusted and ends up in drafts a person
 * copies into a GitHub issue: keep it to one line of bounded length.
 */
export function clean(text: string, max = 300): string {
  // deno-lint-ignore no-control-regex
  const flat = text.replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** Days without a registry update before an extension counts as stale. */
export const STALE_DAYS = 180;

const str = (v: unknown) => (typeof v === "string" && v ? v : null);

/** Pick the facts the assessment needs out of `swamp extension info --json`. */
export function parseSupply(info: Record<string, unknown>): SupplyFacts {
  const extension = str(info.name);
  if (!extension) throw new Error("Registry output has no extension name.");
  collectiveOf(extension);
  const deprecatedAt = str(info.deprecatedAt);
  const yankedAt = str(info.yankedAt);
  const reason = (v: unknown) => clean(str(v) ?? "no reason given");
  const facts = parseInfo(info);
  const text = (v: string | null) => (v === null ? null : clean(v));
  return {
    ...facts,
    latestVersion: text(facts.latestVersion),
    license: text(facts.license),
    labels: facts.labels.map((l) => clean(l, 60)),
    extension,
    repository: text(str(info.repository)),
    updatedAt: text(str(info.updatedAt)),
    deprecated: deprecatedAt ? reason(info.deprecationReason) : null,
    yanked: yankedAt ? reason(info.yankReason) : null,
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
    version: clean(version, 60),
    reviewedAt: clean(str(raw.reviewedAt) ?? "", 40),
    // Ids and verdicts end up in drafts, so they are reduced to the rubric's
    // own shapes; a dimension is never dropped, so no finding can be hidden.
    dimensions: raw.dimensions.map((d: Record<string, unknown>) => {
      const id = typeof d?.id === "string"
        ? d.id.trim().toLowerCase().replace(/_/g, "-")
        : "";
      const verdict = typeof d?.verdict === "string"
        ? d.verdict.trim().toLowerCase()
        : "";
      return {
        id: DIMENSION_ID.test(id) ? id : "unnamed",
        verdict: /^[a-z]{1,20}$/.test(verdict) ? verdict : "unknown",
        note: String(d?.note ?? ""),
      };
    }),
  };
}

const DIMENSION_ID = /^[a-z0-9][a-z0-9-]{0,59}$/;

/**
 * Parse every review file. A file that isn't a valid rubric is a defect in the
 * repository, so it is reported by name rather than skipped.
 */
export function parseReviewFiles(
  files: ReviewFile[],
): { reviews: Review[]; broken: string[] } {
  const reviews: Review[] = [];
  const broken: string[] = [];
  for (const file of files) {
    try {
      if (file.text === null) throw new Error("too large");
      const raw = JSON.parse(file.text);
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        throw new Error("not an object");
      }
      reviews.push(parseReview(raw));
    } catch {
      broken.push(clean(file.name, 120));
    }
  }
  return { reviews, broken };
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

function unreadableText(repository: string | null): string {
  if (!repository) {
    return "There is no repository to read a review rubric from, so nothing shows the published version was reviewed.";
  }
  if (ampRepository(repository)) {
    return `The repository is Amp-hosted (${repository}) and its review rubric couldn't be read, so nothing shows the published version was reviewed.`;
  }
  if (/^https:\/\/github\.com\//.test(repository)) {
    if (!githubRepository(repository)) {
      return `${repository} is not a valid repository URL, so no review rubric can be read from it.`;
    }
    return `The review rubric in ${repository} could not be read publicly (the repository may be private), so another team can't see that the published version was reviewed.`;
  }
  let host = repository;
  try {
    host = new URL(repository).host || repository;
  } catch {
    // Not a URL: name it as given.
  }
  return `Harvester can't read review rubrics from ${host} (only GitHub and Amp-hosted repositories), so nothing here shows the published version was reviewed.`;
}

function reviewBarriers(
  facts: SupplyFacts,
  reviews: Review[] | null | undefined,
  broken: string[],
): { barriers: Barrier[]; review: Assessment["review"] } {
  const version = facts.latestVersion;
  // Not checked this run: no judgement either way.
  if (reviews === undefined) return { review: null, barriers: [] };
  const unreadable: Barrier[] = broken.length
    ? [{
      key: "review-unreadable",
      text: `These review files are not valid rubrics: ${broken.join(", ")}.`,
    }]
    : [];
  const result = reviewResult(facts, version, reviews, broken.length > 0);
  return { ...result, barriers: [...unreadable, ...result.barriers] };
}

function reviewResult(
  facts: SupplyFacts,
  version: string | null,
  reviews: Review[] | null,
  anyBroken: boolean,
): { barriers: Barrier[]; review: Assessment["review"] } {
  if (reviews === null) {
    return {
      review: null,
      barriers: [{
        key: "review-missing",
        text: unreadableText(facts.repository),
      }],
    };
  }
  if (reviews.length === 0) {
    // Broken files were found, so the folder exists: no second barrier.
    if (anyBroken) return { review: null, barriers: [] };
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
    // Anything but pass or na is open, including an unfinished "pending".
    d.verdict !== "pass" && d.verdict !== "na"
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

/**
 * Put `@name` and `#123` in code spans, so an issue body never mentions a
 * person or team (an extension name such as `@acme/tool` reads as one) or
 * links another issue. Inside a URL GitHub links neither, so those are left
 * alone, and the reference line is never changed, so a search still finds it.
 */
export function quiet(text: string): string {
  return text.replace(
    /(^|[\s(,;:"'])([@#][A-Za-z0-9][\w./-]*[\w/])/g,
    "$1`$2`",
  );
}

/**
 * Whether every part of a draft the README's gh commands take holds only
 * letters, digits and `@ / . _ : + ~ -`. A quote, `$`, a space or anything
 * else from the registry could break out of the commands' quotes.
 */
export function pasteSafe(...parts: (string | null)[]): boolean {
  return parts.every((t) => /^[A-Za-z0-9@/._:+~-]*$/.test(t ?? ""));
}

/** Put under a draft whose values aren't safe to paste into a shell. */
export const UNSAFE_TO_PASTE =
  "Its name, version or repository holds a character the README's gh commands can't quote safely: don't paste them; send this draft to the portfolio manager.";

function draftFor(a: Omit<Assessment, "draft">): IssueDraft {
  const name = a.extension;
  const version = a.version ?? "unpublished";
  const externalRef = `harvester-supply:${name}@${version}`;
  return {
    title: `Lower the adoption barriers in ${name}`.slice(0, 200),
    // Paragraphs, so the list and the last line stay apart when rendered.
    description: [
      quiet(
        `Harvester's supply-side assessment of ${name} ${version} found what may stop another team adopting it:`,
      ),
      "",
      ...a.barriers.map((b) => `- ${quiet(b.text)}`),
      "",
      "Done when a new assessment of the next published version finds none of these.",
      "",
      `Harvester reference: ${externalRef}`,
    ].join("\n"),
    repository: a.facts.repository,
    externalRef,
  };
}

/**
 * Assess one extension. `reviews` is null when the repository's rubrics could
 * not be read, empty when it has none, and undefined when the read failed this
 * run for a reason that says nothing about the repository, such as a rate limit.
 * `broken` names review files that are not valid rubrics.
 */
export function assess(
  facts: SupplyFacts,
  reviews: Review[] | null | undefined,
  now: string,
  broken: string[] = [],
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
  const checked = reviewBarriers(facts, reviews, broken);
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

/** The supply-side report: barriers per extension, then the issue drafts. */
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
    }. Read from the registry and each repository's swamp-extension-review files. Harvester opened no issue and changed nothing.`,
    "",
    unchecked.length
      ? `Partial coverage: ${unchecked.length} ${
        unchecked.length === 1 ? "extension" : "extensions"
      } not checked. These are read first next time.`
      : "Coverage complete: no extensions left unchecked.",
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
    if (unreadable.includes(u.extension)) continue;
    out.push(
      `- ${u.extension}: review rubric not checked this run (${u.reason}). Run again later; this is not a barrier.`,
    );
  }
  if (unreadable.length || unchecked.length) out.push("");
  out.push("## GitHub issue drafts", "");
  out.push(
    "One draft per extension with barriers. Harvester opened none of them and ran no gh command. Review each, then open the ones you want yourself, in the repository named, after searching its issues for the external reference.",
    "",
  );
  for (const a of sorted) {
    if (!a.draft) continue;
    out.push(
      `### ${a.draft.title}`,
      "",
      `Repository: ${
        a.draft.repository ??
          "none in the registry. Find the extension's repository before opening the issue."
      }`,
      "",
    );
    if (a.draft.repository && !onGitHub(a.draft.repository)) {
      out.push(
        "Not on GitHub, so it can't be an issue there: send this draft to the portfolio manager for BACKLOG.md.",
        "",
      );
    }
    if (!pasteSafe(a.extension, a.version, a.draft.repository)) {
      out.push(UNSAFE_TO_PASTE, "");
    }
    out.push(
      `External reference: ${a.draft.externalRef}`,
      "",
      a.draft.description,
      "",
    );
  }
  return out.join("\n");
}
