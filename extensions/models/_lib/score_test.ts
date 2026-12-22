/**
 * Tests for judging a score review.
 *
 * Run with: make test
 */
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import {
  type LocalRead,
  notInRegistry,
  parseQuality,
  parseRegistryScore,
  type Quality,
  type RegistryScore,
  reviewScore,
  scoreOf,
  SUGGESTIONS,
} from "./score.ts";

const recorded = (name: string): Quality => {
  const quality = parseQuality(
    Deno.readTextFileSync(
      new URL(`./testdata/quality-${name}.json`, import.meta.url),
    ),
  );
  assert(quality, `${name} doesn't parse`);
  return quality;
};

const registry = (change: Partial<RegistryScore> = {}): RegistryScore => ({
  name: "@acme/tool",
  version: "2026.01.02.1",
  repository: "https://github.com/acme/tool",
  repositoryVerified: true,
  percentage: 100,
  grade: "A",
  ...change,
});

const read = (
  quality: Quality,
  version: string | null = "2026.01.02.1",
): LocalRead => ({ kind: "read", where: "~/dev/tool", version, quality });

/** Every factor of the rubric earned but for the changes, 16 points in all. */
function scorecard(
  changes: Record<
    string,
    { earned: number; status: string; remediation?: string }
  > = {},
  dependencyTrust: unknown = {},
): Quality {
  const two = [
    "has-readme",
    "dependency-trust",
    "platforms",
    "repository-verified",
  ];
  const quality = parseQuality(JSON.stringify({
    maxEarnablePoints: 16,
    factors: Object.keys(SUGGESTIONS).map((id) => {
      const maxPoints = two.includes(id) ? 2 : 1;
      const change = changes[id];
      return {
        id,
        label: `Label of ${id}`,
        maxPoints,
        earnedPoints: change?.earned ?? maxPoints,
        status: change?.status ?? "earned",
        remediation: change?.remediation,
      };
    }),
    dependencyTrust,
  }));
  assert(quality);
  return quality;
}
const lines = (r: { items: { text: string }[] }) => r.items.map((i) => i.text);

Deno.test("the recorded daily-processor result gives both scores, the difference and the one change left", () => {
  const review = reviewScore(
    registry({
      name: "@puddleworks/obsidian-daily-processor",
      version: "2026.10.27.1",
    }),
    {
      ...read(recorded("obsidian-daily-processor"), "2026.10.27.1"),
      where: "~/dev/obsidian-daily-processor",
    } as LocalRead,
  );
  const [first, second, third, fourth, ...rest] = lines(review);
  assertEquals(
    first,
    "@puddleworks/obsidian-daily-processor: the registry gives it 100% (A) for 2026.10.27.1.",
  );
  assertEquals(
    second,
    "The checkout in ~/dev/obsidian-daily-processor scores 87% (B), 14 of 16 points.",
  );
  assertEquals(
    third,
    "The two differ at the same version, 2026.10.27.1: the scoring rules or the checkout may have changed since it was published.",
  );
  assert(
    fourth.startsWith(
      "Dependencies pass trust audit: replace code from outside npm and JSR with an npm: or jsr: package (https://raw.githubusercontent.com/puddle-works/puddle-tooling/",
    ),
    fourth,
  );
  assert(fourth.endsWith(" +2 points, to 100% (A)."), fourth);
  assertStringIncludes(fourth, "swamp says: 1 dependency(ies) not audited");
  assertEquals(rest, []);
});

Deno.test("the recorded capture result has nothing left to earn, so no lines", () => {
  const review = reviewScore(
    registry(),
    read(recorded("puddleworks-capture"), "2025.01.01.1"),
  );
  assertEquals(review.items, []);
  assertEquals(review.gaps, []);
  assertEquals(review.local?.percentage, 100);
});

Deno.test("nothing left to earn is said only with 100% in the registry too", () => {
  for (const percentage of [87, null]) {
    const got = lines(reviewScore(registry({ percentage }), read(scorecard())));
    assertEquals(got.at(-1), "Every factor is earned in the checkout.");
    assertEquals(got.length, percentage === null ? 3 : 4);
  }
  assertStringIncludes(
    lines(reviewScore(registry({ percentage: null }), read(scorecard())))[0],
    "the registry has no score yet for 2026.01.02.1.",
  );
});

Deno.test("a repository the registry hasn't verified is still to earn", () => {
  const quality = scorecard({
    "repository-verified": { earned: 0, status: "provisional" },
  });
  const review = reviewScore(
    registry({ repositoryVerified: false }),
    read(quality),
  );
  assertEquals(review.local?.percentage, 87);
  assertEquals(review.gaps.map((g) => [g.id, g.points, g.reaches]), [
    ["repository-verified", 2, { percentage: 100, grade: "A" }],
  ]);
  assertStringIncludes(
    lines(review).at(-1)!,
    "make the repository public if it isn't, then publish, since only the registry can confirm it.",
  );
  assertEquals(reviewScore(registry(), read(quality)).items, []);
});

Deno.test("a repository swamp says is missing stays missing, whatever the registry verified", () => {
  const review = reviewScore(
    registry(),
    read(
      scorecard({ "repository-verified": { earned: 0, status: "missing" } }),
    ),
  );
  assertStringIncludes(
    review.gaps[0].suggestion,
    "https URL of a public repository",
  );
});

Deno.test("the difference line names both versions, and only when the scores differ", () => {
  const less = scorecard({ "license-file": { earned: 0, status: "missing" } });
  const older = lines(reviewScore(registry(), read(less, "2026.01.03.1")));
  assertEquals(
    older[2],
    "The two differ: the published version (2026.01.02.1) may be older than the checkout (2026.01.03.1).",
  );
  assertStringIncludes(
    lines(reviewScore(registry(), read(less)))[2],
    "at the same version, 2026.01.02.1",
  );
  // 9 is lower than 10, though "9" sorts after "10".
  assertEquals(
    lines(
      reviewScore(
        registry({ version: "2026.10.02.1" }),
        read(less, "2026.9.03.1"),
      ),
    )[2],
    "The two differ: the published version may be older, but its number (2026.10.02.1) is higher than the checkout's (2026.9.03.1), so the checkout is probably behind. Pull and review it again.",
  );
  for (const odd of ["next", null]) {
    assertStringIncludes(
      lines(reviewScore(registry(), read(less, odd)))[2],
      "may be older than the checkout",
    );
  }
  const same = lines(
    reviewScore(registry({ percentage: 93 }), read(less, "2026.01.03.1")),
  );
  assert(!same.some((l) => l.includes("differ")), same.join("\n"));
});

Deno.test("each gap lacks what it hasn't earned and says the score it alone reaches", () => {
  const review = reviewScore(
    registry(),
    read(scorecard({
      "has-readme": { earned: 0, status: "missing" },
      "dependency-trust": { earned: 1, status: "partial" },
      "description": { earned: 0, status: "missing" },
    }, {
      warnings: [{ dependency: "npm:ms@^2", cause: "loose-specifier" }],
    })),
  );
  assertEquals(review.local?.percentage, 75);
  assertEquals(
    review.gaps.map((g) => [g.id, g.points, g.reaches?.percentage]),
    [
      ["has-readme", 2, 87],
      ["dependency-trust", 1, 81],
      ["description", 1, 81],
    ],
  );
  assertStringIncludes(
    lines(review).find((l) => l.startsWith("Label of description"))!,
    "+1 point, to 81% (B).",
  );
});

Deno.test("every factor of the recorded scorecards has a suggestion", () => {
  for (const name of ["obsidian-daily-processor", "puddleworks-capture"]) {
    for (const { id } of recorded(name).factors) {
      assert(SUGGESTIONS[id], `${id} has no suggestion`);
    }
  }
  assertEquals(Object.keys(SUGGESTIONS).length, 12);
});

Deno.test("a factor the rubric gains later gets swamp's own words, once", () => {
  const quality = scorecard();
  quality.factors.push({
    id: "constructor",
    label: "New",
    earnedPoints: 0,
    maxPoints: 1,
    status: "missing",
    remediation: "Do the new thing.",
  });
  const line = lines(reviewScore(registry(), read(quality))).at(-1)!;
  assert(line.startsWith("New: Do the new thing. +1 point"), line);
});

Deno.test("the dependency suggestion follows what the audit found", () => {
  const suggestion = (trust: unknown) =>
    reviewScore(
      registry(),
      read(scorecard({
        "dependency-trust": { earned: 0, status: "missing", remediation: "R." },
      }, trust)),
    );
  const audit = (notAuditedFix: string, dependency = "a") => ({
    dependency,
    cause: "not-audited",
    notAuditedFix,
    remediation: `Fix ${notAuditedFix}.`,
  });
  const cases: [unknown, string][] = [
    [{ errors: [{ dependency: "a" }] }, "vulnerable, deprecated, yanked"],
    [
      { warnings: [{ dependency: "a", cause: "deprecated-version" }] },
      "change the version",
    ],
    [
      { warnings: [{ dependency: "a", cause: "jsr-yanked" }] },
      "change the version",
    ],
    [
      { warnings: [{ dependency: "a", cause: "loose-specifier" }] },
      "pin the exact version (a)",
    ],
    [{ warnings: [audit("origin")] }, "replace code from outside npm and JSR"],
    [{ warnings: [audit("specifier")] }, "a version npm has published"],
    [{ warnings: [audit("name")] }, "correct the npm package name"],
    [{ warnings: [audit("other")] }, "Fix other (a)"],
    [{
      warnings: [{
        dependency: "a",
        cause: "brand-new",
        remediation: "Try it.",
      }],
    }, "Try it (a)"],
    [{}, SUGGESTIONS["dependency-trust"]],
    // Advice, which costs nothing, is not a reason.
    [
      { warnings: [{ dependency: "a", message: "few downloads" }] },
      SUGGESTIONS["dependency-trust"],
    ],
  ];
  for (const [trust, wanted] of cases) {
    const review = suggestion(trust);
    assertStringIncludes(review.gaps[0].suggestion, wanted);
    assertEquals(review.gaps[0].reaches?.percentage, 100, wanted);
  }

  const outage = suggestion({
    warnings: [audit("outage"), audit("outage", "b")],
  });
  assertStringIncludes(outage.gaps[0].suggestion, "run the review again");
  assertEquals(outage.gaps[0].reaches, null);
  assertEquals(
    lines(outage)[2],
    "The two differ at the same version, 2026.01.02.1: the scoring rules or the checkout may have changed since it was published. It may only be that the dependency audit could not finish: run the review again.",
  );
  assertStringIncludes(lines(outage)[3], "may not be lost");

  // With something else to earn too, the audit is not the only reason.
  const both = reviewScore(
    registry(),
    read(
      scorecard({
        "dependency-trust": { earned: 0, status: "missing" },
        "license-file": { earned: 0, status: "missing" },
      }, { warnings: [audit("outage")] }),
      "2026.02.03.1",
    ),
  );
  assertEquals(
    lines(both)[2],
    "The two differ: the published version (2026.01.02.1) may be older than the checkout (2026.02.03.1). Part of it may be that the dependency audit could not finish.",
  );

  // An unfinished audit can't be why the checkout scores higher.
  const higher = reviewScore(
    registry({ percentage: 75, grade: "B" }),
    read(
      scorecard({ "dependency-trust": { earned: 0, status: "missing" } }, {
        warnings: [audit("outage")],
      }),
    ),
  );
  assertEquals(higher.local?.percentage, 87);
  assert(!lines(higher)[2].includes("audit"), lines(higher)[2]);

  // A re-run won't earn the points when something else is wrong too.
  for (
    const mixed of [
      { errors: [{ dependency: "b" }], warnings: [audit("outage")] },
      { warnings: [audit("outage"), audit("origin", "b")] },
      {
        warnings: [audit("outage"), {
          dependency: "b",
          cause: "loose-specifier",
        }],
      },
    ]
  ) {
    const review = suggestion(mixed);
    assertStringIncludes(review.gaps[0].suggestion, "run the review again");
    assertStringIncludes(review.gaps[0].suggestion, "(b)");
    assertEquals(review.gaps[0].reaches?.percentage, 100);
    assertStringIncludes(lines(review)[2], "at the same version");
  }
});

Deno.test("no checkout or no local score still gives the registry's score", () => {
  const missing = reviewScore(registry(), {
    kind: "missing",
    reason: "looked in ~/dev/tool, which doesn't exist.",
  });
  assertEquals(lines(missing), [
    "@acme/tool: the registry gives it 100% (A) for 2026.01.02.1.",
    "No source checkout to score: looked in ~/dev/tool, which doesn't exist.",
  ]);
  const failed = reviewScore(registry(), {
    kind: "failed",
    where: "~/dev/tool",
    reason: "it did not finish in time.",
  });
  assertEquals(
    lines(failed)[1],
    "The checkout in ~/dev/tool could not be scored: it did not finish in time.",
  );
  assertEquals(lines(notInRegistry("@acme/none")), [
    "@acme/none is not in the registry.",
  ]);
});

Deno.test("the grades change where the scorecard says", () => {
  assertEquals(
    [15, 14, 12, 11, 10, 9, 7, 6].map((p) => scoreOf(p, 16)).map((s) =>
      `${s.percentage}${s.grade}`
    ),
    ["93A", "87B", "75B", "68C", "62C", "56D", "43D", "37F"],
  );
});

Deno.test("output that isn't a quality result is refused", () => {
  for (
    const bad of [
      "",
      "null",
      "{}",
      '{"error":"x"}',
      '{"factors":[],"maxEarnablePoints":16}',
      '{"factors":[{"id":"a"}],"maxEarnablePoints":16}',
    ]
  ) assertEquals(parseQuality(bad), null, bad);
});

Deno.test("the registry entry is read with what may be missing", () => {
  assertEquals(parseRegistryScore("@acme/tool", { score: null }), {
    name: "@acme/tool",
    version: null,
    repository: null,
    repositoryVerified: false,
    percentage: null,
    grade: null,
  });
});
