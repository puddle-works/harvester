/**
 * Tests for the supply-side assessment: adoption barriers from registry facts
 * and review rubrics, and the GitHub issue drafts made from them.
 *
 * Run with: make test
 */
import { assert, assertEquals, assertThrows } from "jsr:@std/assert@1";
import {
  ampRepository,
  assess,
  githubRepository,
  latestReview,
  onGitHub,
  parseReview,
  parseReviewFiles,
  parseSupply,
  renderSupply,
  type Review,
  type SupplyFacts,
  UNSAFE_TO_PASTE,
} from "./supply.ts";

const NOW = "2026-12-01T12:00:00.000Z";

function info(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: "@pw/tool",
    latestVersion: "2026.11.20.1",
    labels: ["obsidian"],
    license: "MIT",
    repository: "https://github.com/pw/tool",
    repositoryVerified: true,
    score: { percentage: 100, grade: "A" },
    pullCount: 12,
    updatedAt: "2026-11-20T10:00:00.000Z",
    deprecatedAt: null,
    deprecationReason: null,
    yankedAt: null,
    ...over,
  };
}

function review(
  version: string,
  reviewedAt: string,
  verdicts: Record<string, string> = {},
): Review {
  return parseReview({
    extension: "@pw/tool",
    version,
    reviewedAt,
    dimensions: [
      { id: "credentials-secrets", verdict: "pass", note: "ok" },
      ...Object.entries(verdicts).map(([id, verdict]) => ({
        id,
        verdict,
        note: `${id} note`,
      })),
    ],
  });
}

const clean: SupplyFacts = parseSupply(info());

Deno.test("an extension with every fact in order has no barriers and no draft", () => {
  const a = assess(
    clean,
    [review("2026.11.20.1", "2026-11-20T11:00:00Z")],
    NOW,
  );
  assertEquals(a.barriers, []);
  assertEquals(a.draft, null);
  assertEquals(a.review?.version, "2026.11.20.1");
});

Deno.test("registry gaps become barriers, each saying why it stops adoption", () => {
  const facts = parseSupply(info({
    license: null,
    repositoryVerified: false,
    labels: [],
    score: { percentage: 68 },
  }));
  const a = assess(
    facts,
    [review("2026.11.20.1", "2026-11-20T11:00:00Z")],
    NOW,
  );
  assertEquals(a.barriers.map((b) => b.key), [
    "licence",
    "repository-unverified",
    "score",
    "labels",
  ]);
  assert(a.barriers.every((b) => b.text.length > 20));
});

Deno.test("a missing repository is one barrier, not also an unverified one", () => {
  const a = assess(
    parseSupply(info({ repository: null, repositoryVerified: null })),
    null,
    NOW,
  );
  assertEquals(a.barriers.map((b) => b.key), [
    "repository-missing",
    "review-missing",
  ]);
});

Deno.test("an extension not updated for 180 days is stale; 179 days is not", () => {
  const at = (days: number) =>
    new Date(Date.parse(NOW) - days * 86_400_000).toISOString();
  const keys = (days: number) =>
    assess(
      parseSupply(info({ updatedAt: at(days) })),
      [review("2026.11.20.1", "2026-11-20T11:00:00Z")],
      NOW,
    ).barriers.map((b) => b.key);
  assertEquals(keys(179), []);
  assertEquals(keys(180), ["stale"]);
});

Deno.test("deprecated and yanked extensions say so with the registry's reason", () => {
  const a = assess(
    parseSupply(info({
      deprecatedAt: "2026-11-25T00:00:00Z",
      deprecationReason: "Use @pw/next",
    })),
    [review("2026.11.20.1", "2026-11-20T11:00:00Z")],
    NOW,
  );
  assertEquals(a.barriers.map((b) => b.key), ["deprecated"]);
  assert(a.barriers[0].text.includes("Use @pw/next"));
});

Deno.test("an issue draft never mentions a person or another issue from registry text", () => {
  const a = assess(
    parseSupply(info({
      deprecatedAt: "2026-11-25T00:00:00Z",
      deprecationReason: "Replaced (see #12), ask @alice or use @pw/next.",
      repository: "https://ampcode.com/@pw/Tool",
    })),
    null,
    NOW,
  );
  // The stored barrier keeps the registry's words.
  assert(a.barriers[0].text.includes("ask @alice or use @pw/next."));
  const body = a.draft!.description;
  assert(body.includes("(see `#12`), ask `@alice` or use `@pw/next`."), body);
  // A URL keeps its @, and nothing outside a code span starts with @ or #.
  assert(body.includes("https://ampcode.com/@pw/Tool"), body);
  assertEquals(body.match(/(^|\s)[@#]\w/gm), null);
});

Deno.test("the review that counts is the latest one of the published version", () => {
  const reviews = [
    review("2026.11.20.1", "2026-11-20T11:00:00Z", {
      "api-contracts": "issue",
    }),
    review("2026.11.20.1", "2026-11-21T09:00:00Z"),
    review("2026.11.10.1", "2026-11-22T09:00:00Z", { "data-access": "fail" }),
  ];
  assertEquals(
    latestReview(reviews, "2026.11.20.1")?.reviewedAt,
    "2026-11-21T09:00:00Z",
  );
  assertEquals(assess(clean, reviews, NOW).barriers, []);
});

Deno.test("issues and failures in the published version's review are barriers; na is not", () => {
  const a = assess(clean, [
    review("2026.11.20.1", "2026-11-20T11:00:00Z", {
      "api-contracts": "issue",
      "data-access": "fail",
      "crud-completeness": "na",
    }),
  ], NOW);
  assertEquals(a.barriers.map((b) => b.key), ["review-issues"]);
  assert(a.barriers[0].text.includes("api-contracts"));
  assert(a.barriers[0].text.includes("data-access"));
  assert(!a.barriers[0].text.includes("crud-completeness"));
});

Deno.test("a review of another version does not cover the published one", () => {
  // Reviewed after release, but of a version not yet published.
  const ahead = assess(
    clean,
    [review("2026.11.25.1", "2026-11-25T09:00:00Z")],
    NOW,
  );
  assertEquals(ahead.barriers.map((b) => b.key), ["review-outdated"]);
  assert(ahead.barriers[0].text.includes("2026.11.20.1"));
  assert(ahead.barriers[0].text.includes("2026.11.25.1"));
  assertEquals(ahead.review, null);
});

Deno.test("no review files and an unreadable repository read differently", () => {
  assertEquals(assess(clean, [], NOW).barriers[0].text.includes("no "), true);
  const unreadable = assess(clean, null, NOW).barriers;
  assertEquals(unreadable.map((b) => b.key), ["review-missing"]);
  assert(unreadable[0].text.includes("could not be read"));
});

Deno.test("parseReview refuses a file without a version or dimensions", () => {
  assertThrows(() => parseReview({ dimensions: [] }), Error, "version");
  assertThrows(
    () => parseReview({ version: "1", reviewedAt: "x" }),
    Error,
    "dimensions",
  );
});

Deno.test("a draft is a GitHub issue: title, description ending in the external reference, the registry's repository", () => {
  const facts = parseSupply(info({ license: null }));
  const a = assess(facts, [], NOW);
  assertEquals(a.barriers.map((b) => b.key), ["licence", "review-missing"]);
  assertEquals(a.draft, {
    title: "Lower the adoption barriers in @pw/tool",
    description: [
      "Harvester's supply-side assessment of `@pw/tool` 2026.11.20.1 found what may stop another team adopting it:",
      "",
      ...a.barriers.map((b) => `- ${b.text}`),
      "",
      "Done when a new assessment of the next published version finds none of these.",
      "",
      "Harvester reference: harvester-supply:@pw/tool@2026.11.20.1",
    ].join("\n"),
    repository: "https://github.com/pw/tool",
    externalRef: "harvester-supply:@pw/tool@2026.11.20.1",
  });
});

Deno.test("a draft's repository is the registry's, verified or not, and null when it gives none", () => {
  const unverified = parseSupply(info({
    repository: "https://ampcode.com/@pw/Tool",
    repositoryVerified: false,
  }));
  assertEquals(
    assess(unverified, [], NOW).draft!.repository,
    "https://ampcode.com/@pw/Tool",
  );
  const none = parseSupply(
    info({ repository: null, repositoryVerified: null }),
  );
  assertEquals(assess(none, null, NOW).draft!.repository, null);
});

Deno.test("a draft's external reference is stable for one version and new for the next", () => {
  const facts = parseSupply(info({ license: null }));
  const one = assess(facts, [], NOW).draft!.externalRef;
  assertEquals(
    assess(facts, [], "2026-12-08T12:00:00.000Z").draft!.externalRef,
    one,
  );
  const next = parseSupply(
    info({ license: null, latestVersion: "2026.12.01.1" }),
  );
  assert(assess(next, [], NOW).draft!.externalRef !== one);
  assertEquals(one, "harvester-supply:@pw/tool@2026.11.20.1");
});

Deno.test("the supply report shows each draft as a GitHub issue, says none was opened, and sends a non-GitHub one for BACKLOG.md", () => {
  const bare = assess(parseSupply(info({ license: null })), [], NOW);
  const homeless = assess(
    parseSupply(
      info({
        name: "@pw/homeless",
        repository: null,
        repositoryVerified: null,
      }),
    ),
    null,
    NOW,
  );
  const amp = assess(
    parseSupply(info({
      name: "@pw/amp",
      license: null,
      repository: "https://ampcode.com/@pw/Amp",
    })),
    null,
    NOW,
  );
  const lab = assess(
    parseSupply(info({
      name: "@pw/lab",
      license: null,
      repository: "https://gitlab.com/pw/lab",
    })),
    null,
    NOW,
  );
  const variant = assess(
    parseSupply(info({
      name: "@pw/variant",
      license: null,
      repository: "http://www.GitHub.com/pw/x.git",
    })),
    null,
    NOW,
  );
  const fine = assess(
    parseSupply(info({ name: "@pw/fine" })),
    [review("2026.11.20.1", "2026-11-20T11:00:00Z")],
    NOW,
  );
  const md = renderSupply(
    [bare, homeless, amp, lab, variant, fine],
    [],
    NOW,
    ["pw"],
  );
  const drafts = md.slice(md.indexOf("## GitHub issue drafts"));
  assert(drafts.startsWith("## GitHub issue drafts"), md);
  assert(drafts.includes("Harvester opened none"), drafts);
  assert(!md.includes("Beads") && !md.includes("bd "), md);
  // The Amp-hosted and GitLab drafts are sent for BACKLOG.md, right under
  // their repository line: not the GitHub one, nor the one with no repository.
  const note =
    "Not on GitHub, so it can't be an issue there: send this draft to the portfolio manager for BACKLOG.md.";
  const sections = drafts.split("### ").slice(1);
  const backlog = sections.filter((s) => s.includes("for BACKLOG.md"));
  assertEquals(
    backlog.map((s) => s.split("\n")[0]),
    [
      "Lower the adoption barriers in @pw/amp",
      "Lower the adoption barriers in @pw/lab",
    ],
    drafts,
  );
  for (const s of backlog) {
    const lines = s.split("\n");
    assertEquals(lines[4], note, s);
    assert(lines[6].startsWith("External reference: "), s);
  }
  assert(drafts.includes("ran no gh command"), drafts);
  assertEquals(
    drafts.split("\n").filter((l) => l.startsWith("### ")),
    [
      "### Lower the adoption barriers in @pw/amp",
      "### Lower the adoption barriers in @pw/homeless",
      "### Lower the adoption barriers in @pw/lab",
      "### Lower the adoption barriers in @pw/tool",
      "### Lower the adoption barriers in @pw/variant",
    ],
  );
  assert(drafts.includes("Repository: https://github.com/pw/tool"), drafts);
  assert(
    drafts.includes(
      "External reference: harvester-supply:@pw/tool@2026.11.20.1",
    ),
    drafts,
  );
  assert(drafts.includes("Repository: none in the registry"), drafts);
  assert(drafts.includes(bare.draft!.description), drafts);
  // The old Capture inputs are gone from the whole report.
  for (
    const gone of [
      "Capture",
      "capture-log-request",
      "sourceRef",
      "Current process",
    ]
  ) {
    assert(!md.includes(gone), `the report still says ${gone}`);
  }
});

Deno.test("an unreadable Amp-hosted repository says so, not that it may be private", () => {
  const facts = parseSupply(info({
    repository: "https://ampcode.com/@pw/Tool",
    repositoryVerified: false,
  }));
  const text =
    assess(facts, null, NOW).barriers.find((b) => b.key === "review-missing")!
      .text;
  assert(text.includes("Amp-hosted"), text);
  assert(text.includes("https://ampcode.com/@pw/Tool"));
  assert(!text.includes("private"), text);
});

Deno.test("only an Amp project URL is read as an Amp-hosted repository", () => {
  assertEquals(
    ampRepository("https://ampcode.com/@puddleworks/Dredge"),
    "https://ampcode.com/@puddleworks/Dredge",
  );
  assertEquals(
    ampRepository("https://ampcode.com/@puddleworks/marsh/"),
    "https://ampcode.com/@puddleworks/marsh",
  );
  for (
    const url of [
      "https://github.com/pw/tool",
      "https://ampcode.com/threads/T-1",
      "https://ampcode.com/@pw/x --upload-pack=sh",
      "https://ampcode.com.evil.test/@pw/x",
      "https://ampcode.com/@pw/../x",
    ]
  ) {
    assertEquals(ampRepository(url), null, url);
  }
});

Deno.test("an unchecked review adds no review barrier", () => {
  const a = assess(parseSupply(info({ license: null })), undefined, NOW);
  assertEquals(a.barriers.map((b) => b.key), ["licence"]);
  assertEquals(a.review, null);
  assert(!a.draft!.description.toLowerCase().includes("review"));
});

Deno.test("only a plain GitHub owner/repo URL is read as a GitHub repository", () => {
  assertEquals(githubRepository("https://github.com/pw/tool"), {
    owner: "pw",
    repo: "tool",
  });
  assertEquals(githubRepository("https://github.com/pw/tool.git/"), {
    owner: "pw",
    repo: "tool",
  });
  for (
    const url of [
      "https://github.com/acme/..",
      "https://github.com/../tool",
      "https://github.com/acme/.",
      "https://gitlab.com/acme/x",
      "https://github.com.evil.test/acme/x",
    ]
  ) {
    assertEquals(githubRepository(url), null, url);
  }
});

Deno.test("a review file that is not a valid rubric is reported as broken, not dropped", () => {
  const good = JSON.stringify({
    version: "2026.11.20.1",
    reviewedAt: "2026-11-20T11:00:00Z",
    dimensions: [{ id: "data-access", verdict: "pass", note: "" }],
  });
  const { reviews, broken } = parseReviewFiles([
    { name: "good.json", text: good },
    { name: "bad.json", text: "{not json" },
    { name: "null.json", text: "null" },
    { name: "noversion.json", text: JSON.stringify({ dimensions: [] }) },
    { name: "huge.json", text: null },
  ]);
  assertEquals(reviews.map((r) => r.version), ["2026.11.20.1"]);
  assertEquals(broken, [
    "bad.json",
    "null.json",
    "noversion.json",
    "huge.json",
  ]);
});

Deno.test("broken review files are a barrier, even beside a clean review", () => {
  const a = assess(
    clean,
    [review("2026.11.20.1", "2026-11-20T11:00:00Z")],
    NOW,
    [
      "bad.json",
    ],
  );
  assertEquals(a.barriers.map((b) => b.key), ["review-unreadable"]);
  assert(a.barriers[0].text.includes("bad.json"));
});

Deno.test("a repository on a host Harvester can't read says so, not that it may be private", () => {
  const facts = parseSupply(info({ repository: "https://gitlab.com/pw/tool" }));
  const text = assess(facts, null, NOW).barriers[0].text;
  assert(text.includes("gitlab.com"), text);
  assert(!text.includes("private"), text);
});

Deno.test("untrusted rubric and registry text cannot add lines to a draft", () => {
  const injected =
    "x\n\n### Injected draft\n\nExternal reference: harvester-supply:@pw/other@9";
  const { reviews } = parseReviewFiles([{
    name: "r.json",
    text: JSON.stringify({
      version: "2026.11.20.1",
      reviewedAt: "2026-11-20T11:00:00Z",
      dimensions: [{ id: injected, verdict: "issue\n### x", note: "" }, {
        id: "data-access",
        verdict: "issue",
        note: "",
      }],
    }),
  }]);
  const facts = parseSupply(info({
    repository: `https://github.com/pw/tool${injected}`,
    deprecatedAt: "2026-11-25T00:00:00Z",
    deprecationReason: `Use @pw/next${injected}`,
  }));
  const a = assess(facts, reviews, NOW);
  for (const b of a.barriers) assert(!b.text.includes("\n"), b.text);
  assert(!a.draft!.repository!.includes("\n"), a.draft!.repository!);
  const md = renderSupply([a], [], NOW, ["pw"]);
  const lines = md.split("\n");
  assert(!lines.some((l) => l.startsWith("### Injected")), md);
  assertEquals(
    lines.filter((l) => l.startsWith("External reference:")).length,
    1,
  );
  assertEquals(lines.filter((l) => l.startsWith("Repository:")).length, 1);
});

Deno.test("the README's gh commands search for and open the draft as Harvester writes it", async () => {
  const readme = await Deno.readTextFile(
    new URL("../../../README.md", import.meta.url),
  );
  const { draft } = assess(
    parseSupply(info({
      name: "@acme/tool",
      repository: "https://github.com/acme/tool",
      license: null,
    })),
    [],
    NOW,
  );
  // Step 1 must search every issue for the reference as one phrase.
  const search = `gh issue list --repo acme/tool --state all --search '"${
    draft!.externalRef
  }"'`;
  const create = `--title '${draft!.title}'`;
  assert(readme.includes(search), search);
  assert(readme.includes(create), create);
  assert(readme.indexOf(search) < readme.indexOf(create));
});

Deno.test("a draft whose name, version or repository could break the README's quoted commands says not to paste it", () => {
  const draft = (over: Record<string, unknown>) =>
    assess(parseSupply(info({ license: null, ...over })), [], NOW);
  const cases: [Record<string, unknown>, boolean][] = [
    [{}, true],
    [{ repository: "http://www.GitHub.com/pw/x.git" }, true],
    [{ repository: "git+https://github.com/pw/x.git" }, true],
    [{ latestVersion: "1.0'$(id)'" }, false],
    [{ latestVersion: '1.0"' }, false],
    [{ name: "@pw/to`id`ol" }, false],
    [{ repository: "https://github.com/pw/x;id" }, false],
    [{ repository: "https://github.com/pw/x y" }, false],
  ];
  for (const [over, safe] of cases) {
    const md = renderSupply([draft(over)], [], NOW, ["pw"]);
    assert(md.includes("### Lower the adoption barriers"), md);
    assertEquals(md.includes(UNSAFE_TO_PASTE), !safe, JSON.stringify(over));
  }
});

Deno.test("an issue or failure is never dropped for an odd id or verdict spelling", () => {
  const { reviews } = parseReviewFiles([{
    name: "r.json",
    text: JSON.stringify({
      version: "2026.11.20.1",
      reviewedAt: "2026-11-20T11:00:00Z",
      dimensions: [
        { id: "credentials_secrets", verdict: "issue", note: "" },
        { id: "Data-Access", verdict: "FAIL", note: "" },
        { id: 1, verdict: "Issue", note: "" },
        { id: "lifetime-gc", verdict: "pass", note: "" },
      ],
    }),
  }]);
  const a = assess(clean, reviews, NOW);
  assertEquals(a.barriers.map((b) => b.key), ["review-issues"]);
  assertEquals(a.review?.issues.length, 3);
  assert(a.barriers[0].text.includes("data-access (fail)"), a.barriers[0].text);
});

Deno.test("a GitHub URL that names no repository says so", () => {
  const facts = parseSupply(info({ repository: "https://github.com/pw/.." }));
  const text = assess(facts, null, NOW).barriers[0].text;
  assert(text.includes("not a valid repository URL"), text);
});

Deno.test("an unfinished or unexpected verdict is an open finding, not a pass", () => {
  const a = assess(clean, [
    review("2026.11.20.1", "2026-11-20T11:00:00Z", {
      "api-contracts": "pending",
      "data-access": "failed",
      "crud-completeness": "na",
    }),
  ], NOW);
  assertEquals(a.barriers.map((b) => b.key), ["review-issues"]);
  assert(a.barriers[0].text.includes("api-contracts (pending)"));
  assert(a.barriers[0].text.includes("data-access (failed)"));
  assert(!a.barriers[0].text.includes("crud-completeness"));
});

Deno.test("onGitHub knows a GitHub repository in any form the registry gives", () => {
  for (
    const url of [
      "https://github.com/pw/tool",
      "https://github.com/pw/tool.git/",
      "http://github.com/pw/tool",
      "https://www.github.com/pw/tool",
      "https://GitHub.com/pw/tool",
      "https://github.com/pw/tool/tree/main/x",
      "https://github.com/pw/tool#readme",
      "git+https://github.com/pw/tool.git",
      "git@github.com:pw/tool.git",
      "github.com/pw/tool",
      "ssh://git@github.com/pw/tool.git",
      "https://x-access-token@github.com/pw/tool",
      "https://github.com",
      "http://www.GitHub.com/pw/x.git",
    ]
  ) assert(onGitHub(url), url);
  for (
    const url of [
      "https://ampcode.com/@pw/Tool",
      "https://gitlab.com/pw/tool",
      "https://github.com.evil.example/pw/tool",
      "https://notgithub.com/pw/tool",
      "https://github.com:443@evil.example/x",
      "git@gitlab.com:pw/tool.git",
      "not a url at all",
    ]
  ) assert(!onGitHub(url), url);
});
