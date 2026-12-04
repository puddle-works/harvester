/**
 * Tests for the release check that keeps the published version's review in
 * swamp-extension-review/ until a newer version is published.
 *
 * Run with: make test
 */
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupplySource } from "../extensions/models/harvester.ts";
import { checkPublishedReview, reviewCheck } from "./review_check.ts";

const PUBLISHED = "2026.11.13.1";
const RELEASING = "2026.12.04.1";

function file(version: string, name = `review-${version}.json`) {
  return {
    name,
    text: JSON.stringify({
      extension: "@pw/tool",
      version,
      reviewedAt: "2026-11-13T13:57:15Z",
      dimensions: [{ id: "data-access", verdict: "pass", note: "" }],
    }),
  };
}

Deno.test("a release that drops the published version's review fails and names the version", () => {
  const result = checkPublishedReview([file(RELEASING)], PUBLISHED, RELEASING);
  assertEquals(result.problems.length, 1);
  assert(result.problems[0].includes(PUBLISHED), result.problems[0]);
  assert(result.problems[0].includes("git log"), result.problems[0]);
});

Deno.test("the published version's review beside the new one passes, and neither may be removed", () => {
  const result = checkPublishedReview(
    [file(PUBLISHED), file(RELEASING)],
    PUBLISHED,
    RELEASING,
  );
  assertEquals(result, { problems: [], removable: [] });
});

Deno.test("once the new version is published, the older review may be removed", () => {
  const both = checkPublishedReview(
    [file(PUBLISHED), file(RELEASING)],
    RELEASING,
    RELEASING,
  );
  assertEquals(both, {
    problems: [],
    removable: [`review-${PUBLISHED}.json`],
  });
  // And removing it is then accepted.
  assertEquals(checkPublishedReview([file(RELEASING)], RELEASING, RELEASING), {
    problems: [],
    removable: [],
  });
});

Deno.test("the review of a version that was never published may be replaced", () => {
  const result = checkPublishedReview(
    [file(PUBLISHED), file("2026.12.02.1"), file(RELEASING)],
    PUBLISHED,
    RELEASING,
  );
  assertEquals(result, {
    problems: [],
    removable: ["review-2026.12.02.1.json"],
  });
});

Deno.test("a published review that is not a valid rubric does not count, as Harvester would not read it", () => {
  const result = checkPublishedReview(
    [{ name: "broken.json", text: "{oops" }, file(RELEASING)],
    PUBLISHED,
    RELEASING,
  );
  assertEquals(result.problems.length, 1);
  // A file the check can't read is never offered for removal.
  assertEquals(result.removable, []);
});

Deno.test("an extension that was never published has no review to keep", () => {
  assertEquals(checkPublishedReview([file(RELEASING)], null, RELEASING), {
    problems: [],
    removable: [],
  });
});

const root = new URL("../", import.meta.url);

function registry(latestVersion: string | null): SupplySource {
  return {
    // The registry's own shape: Harvester refuses output without a pull count.
    info: (name) => Promise.resolve({ name, latestVersion, pullCount: 0 }),
    reviews: () => Promise.reject(new Error("the check reads local files")),
  };
}

Deno.test("the check reads this repository's manifest and review folder and asks the registry what is published", async () => {
  const asked: string[] = [];
  const source = registry("0.0.0-never-reviewed");
  const unreviewed = await reviewCheck({
    ...source,
    info: (name) => {
      asked.push(name);
      return source.info(name);
    },
  }, root);
  assertEquals(asked, ["@puddleworks/harvester"]);
  assertEquals(unreviewed.ok, false);
  assert(
    unreviewed.lines.join("\n").includes(
      "published version is 0.0.0-never-reviewed",
    ),
    unreviewed.lines.join("\n"),
  );

  const unpublished = await reviewCheck(registry(null), root);
  assertEquals(unpublished.ok, true, unpublished.lines.join("\n"));
});

Deno.test("when the registry can't be read the check fails rather than guessing", async () => {
  const result = await reviewCheck({
    ...registry(null),
    info: () => Promise.reject(new Error("Sign in required")),
  }, root);
  assertEquals(result.ok, false);
  assert(result.lines.join("\n").includes("Sign in required"));
});
