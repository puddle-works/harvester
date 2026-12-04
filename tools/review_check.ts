/**
 * The release check behind `make review-check`: the version the registry has
 * published must still have its review in `swamp-extension-review/`.
 *
 * A release adds the new version's review. If it also removed the published
 * version's review, Harvester's own supply-side assessment would find the
 * published version unreviewed until the new one is published (ADR 0007). The
 * check reads the registry and the review files the way Harvester does, so it
 * fails exactly when Harvester would raise that barrier.
 *
 * It is not part of the published extension.
 *
 * @module
 */
import { parse } from "jsr:@std/yaml@1";
import {
  type SupplySource,
  swampSupply,
} from "../extensions/models/harvester.ts";
import {
  latestReview,
  parseReviewFiles,
  parseSupply,
  type ReviewFile,
} from "../extensions/models/_lib/supply.ts";

const FOLDER = "swamp-extension-review";

/**
 * `published` is the registry's latest version, or null when the extension
 * was never published. `releasing` is the manifest's version. A review may be
 * removed when it covers neither.
 */
export function checkPublishedReview(
  files: ReviewFile[],
  published: string | null,
  releasing: string,
): { problems: string[]; removable: string[] } {
  // Files Harvester can't read as rubrics are left alone: they neither count
  // as a review nor are offered for removal.
  const reviewed = files.flatMap((file) =>
    parseReviewFiles([file]).reviews.map((review) => ({ file, review }))
  );
  const problems: string[] = [];
  if (
    published !== null &&
    !latestReview(reviewed.map((r) => r.review), published)
  ) {
    problems.push(
      `The registry's published version is ${published}, but ${FOLDER}/ has no review of it, so Harvester would report the published version as unreviewed. Keep that review until a newer version is published. If it was deleted, find it with 'git log --diff-filter=D -- ${FOLDER}' and restore it.`,
    );
  }
  const removable = reviewed
    .filter((r) =>
      r.review.version !== published && r.review.version !== releasing
    )
    .map((r) => r.file.name);
  return { problems, removable };
}

async function reviewFiles(root: URL): Promise<ReviewFile[]> {
  const dir = new URL(`${FOLDER}/`, root);
  const files: ReviewFile[] = [];
  try {
    for await (const entry of Deno.readDir(dir)) {
      if (!entry.isFile || !entry.name.endsWith(".json")) continue;
      files.push({
        name: entry.name,
        text: await Deno.readTextFile(new URL(entry.name, dir)),
      });
    }
  } catch (error) {
    // No folder is no reviews; the check then says what is missing.
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
  return files.sort((a, b) => a.name.localeCompare(b.name));
}

/** Run the check for the puddle at `root`; `lines` is what to print. */
export async function reviewCheck(
  source: SupplySource,
  root: URL,
): Promise<{ ok: boolean; lines: string[] }> {
  const manifest = parse(
    await Deno.readTextFile(new URL("manifest.yaml", root)),
  ) as { name?: unknown; version?: unknown };
  if (
    typeof manifest.name !== "string" || typeof manifest.version !== "string"
  ) {
    return {
      ok: false,
      lines: ["review-check: manifest.yaml needs a name and a version."],
    };
  }
  let published: string | null;
  try {
    published = parseSupply(await source.info(manifest.name)).latestVersion;
  } catch (error) {
    // Not knowing what is published is not a pass.
    return {
      ok: false,
      lines: [
        `review-check: could not read ${manifest.name} from the registry, so it can't tell which version's review must stay: ${
          error instanceof Error ? error.message : String(error)
        }`,
      ],
    };
  }
  const { problems, removable } = checkPublishedReview(
    await reviewFiles(root),
    published,
    manifest.version,
  );
  const lines = problems.map((problem) => `review-check: ${problem}`);
  if (problems.length === 0) {
    lines.push(
      published === null
        ? `review-check: ok. ${manifest.name} is not published yet, so there is no review to keep.`
        : `review-check: ok. The published version ${published} has its review in ${FOLDER}/.`,
    );
  }
  if (removable.length) {
    lines.push(
      `review-check: these reviews cover a version that is neither published (${
        published ?? "none"
      }) nor being released (${manifest.version}), so they may be deleted: ${
        removable.join(", ")
      }`,
    );
  }
  return { ok: problems.length === 0, lines };
}

if (import.meta.main) {
  const result = await reviewCheck(
    swampSupply,
    new URL("../", import.meta.url),
  );
  for (const line of result.lines) console.log(line);
  Deno.exit(result.ok ? 0 : 1);
}
