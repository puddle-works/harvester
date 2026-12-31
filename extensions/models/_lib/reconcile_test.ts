/**
 * Tests for demand and supply reconciliation: matching, merging needs, the
 * recommendation rules and change detection.
 *
 * Run with: make test
 */
import { assert, assertEquals, assertThrows } from "jsr:@std/assert@1";
import {
  addNeed,
  assessNeed,
  compare,
  emptyLedger,
  type Ledger,
  markRemoved,
  match,
  needsCheck,
  observe,
  observeLocal,
  queryOf,
  reconcile,
  resolveNeed,
  stem,
  terms,
} from "./reconcile.ts";
import { canonical, parseCaptureList, parseDredge } from "./demand_sources.ts";

const T0 = "2027-01-04T09:00:00.000Z";
const T1 = "2027-01-11T09:00:00.000Z";

function ledgerWith(
  criteria: string[],
  caps: Record<string, string>,
  { searched = true, importance = 3 } = {},
): Ledger {
  const l = emptyLedger();
  const { need } = addNeed(l, {
    id: "n",
    statement: "The need",
    criteria,
    importance,
    source: { kind: "human", ref: "", by: "Ada", at: T0 },
  }, T0);
  for (const [name, description] of Object.entries(caps)) {
    observe(l, name, "extension", "registry", {
      version: "1.0",
      description,
      license: "MIT",
    }, T0);
  }
  if (searched) {
    l.searches[queryOf(need)] = {
      query: queryOf(need),
      at: T0,
      ok: true,
      found: Object.keys(caps),
      error: null,
    };
  }
  return l;
}

Deno.test("stemming makes plurals and verb forms meet their stem", () => {
  assertEquals(
    ["branches", "secrets", "policies", "processes", "renewing", "expired"]
      .map(stem),
    ["branch", "secret", "policy", "process", "renew", "expir"],
  );
  // "class" keeps its double s; "is" is too short to touch.
  assertEquals([stem("class"), stem("is")], ["class", "is"]);
});

Deno.test("generic verbs and function words are not terms", () => {
  assertEquals(terms("Find a tool that lists the stale branches"), [
    "stale",
    "branch",
  ]);
});

Deno.test("a criterion is met only when every word is present", () => {
  const l = ledgerWith(["git history"], {
    "@a/git-tags": "Lists git tags",
    "@a/git-history-secrets": "Reads every commit",
  });
  const n = l.needs.n;
  assertEquals(match(n, l.capabilities["@a/git-tags"]), null);
  const m = match(n, l.capabilities["@a/git-history-secrets"])!;
  assertEquals(m.fit, "full");
  assertEquals(m.covered[0].matched, [
    { term: "git", field: "name" },
    { term: "history", field: "name" },
  ]);
});

Deno.test("an alternative written a|b is met by either word", () => {
  const l = ledgerWith(["secret|credential"], {
    "@a/scan": "Finds credential-looking strings",
  });
  const m = match(l.needs.n, l.capabilities["@a/scan"])!;
  assertEquals(m.covered[0].matched, [{
    term: "credential",
    field: "description",
  }]);
});

Deno.test("the collective name is not evidence of what an extension does", () => {
  const l = ledgerWith(["backup"], { "@backup/thing": "Sends postcards" });
  assertEquals(match(l.needs.n, l.capabilities["@backup/thing"]), null);
});

Deno.test("a full, available match is recommended for reuse with its readiness", () => {
  const l = ledgerWith(["tls certificate", "renew"], {
    "@a/certs": "Renews TLS certificates",
    "@a/tls": "Shows a TLS certificate",
  });
  const a = assessNeed(l, l.needs.n, T0);
  assertEquals(a.recommendation.action, "reuse");
  assertEquals(a.recommendation.capabilities, ["@a/certs"]);
  assert(a.recommendation.reason.includes("not installed here yet"));
  assertEquals(a.draft, null);
});

Deno.test("a deprecated full match is not reused, and the reason says why", () => {
  const l = ledgerWith(["tls certificate", "renew"], {
    "@a/certs": "Renews TLS certificates",
  });
  observe(l, "@a/certs", "extension", "registry", {
    deprecated: "Use @a/certs2",
  }, T1);
  const a = assessNeed(l, l.needs.n, T1);
  assert(a.recommendation.action !== "reuse");
  assert(
    a.recommendation.reason.includes(
      "@a/certs would meet it but is deprecated",
    ),
  );
});

Deno.test("two capabilities that cover every criterion between them compose", () => {
  const l = ledgerWith(["tls certificate", "renew", "slack"], {
    "@a/renew": "Renews TLS certificates",
    "@a/notify": "Posts to Slack",
    "@a/other": "Posts to Slack and email",
  });
  const a = assessNeed(l, l.needs.n, T0);
  assertEquals(a.recommendation.action, "compose");
  assertEquals(a.recommendation.capabilities.length, 2);
  assertEquals(a.recommendation.capabilities[0], "@a/renew");
});

Deno.test("half coverage or more is adapt; less is build when demand is enough, defer when not", () => {
  const caps = { "@a/tls": "Shows a TLS certificate and its expiry" };
  const adapt = ledgerWith(["tls certificate", "expiry", "renew"], caps);
  const a = assessNeed(adapt, adapt.needs.n, T0);
  assertEquals(a.recommendation.action, "adapt");
  assertEquals(a.draft?.candidateExtensions, ["@a/tls"]);
  assertEquals(a.draft?.change, null);

  const build = ledgerWith(["tls certificate", "renew", "rotate"], caps);
  const b = assessNeed(build, build.needs.n, T0);
  assertEquals(b.recommendation.action, "build");
  assertEquals(b.draft?.change, { kind: "new" });
  assert(
    b.draft!.description.endsWith("Harvester reference: harvester-need:n"),
  );
  assertEquals(b.draft!.idempotencyKey, "harvester-need:n");

  const low = ledgerWith(["tls certificate", "renew", "rotate"], caps, {
    importance: 2,
  });
  const d = assessNeed(low, low.needs.n, T0);
  assertEquals(d.recommendation.action, "defer");
  assert(d.recommendation.reason.includes("below 3"));
});

Deno.test("a need never searched for is deferred for lack of evidence, not built", () => {
  const l = ledgerWith(["quantum", "teleport"], {}, { searched: false });
  const a = assessNeed(l, l.needs.n, T0);
  assertEquals(a.recommendation.action, "defer");
  assert(a.recommendation.reason.includes("Run discover"));
});

Deno.test("needs with the same source ref or overlapping criteria merge, counting each asker once", () => {
  const l = emptyLedger();
  const first = addNeed(l, {
    statement: "Renew expiring TLS certificates",
    source: { kind: "human", ref: "", by: "Ada", at: T0 },
  }, T0);
  assertEquals(first.need.criteria, [
    "renew",
    "expiring",
    "tls",
    "certificates",
  ]);
  const again = addNeed(l, {
    statement: "renew the expiring tls certificate",
    importance: 5,
    source: { kind: "agent", ref: "thread:1", by: "Bot", at: T1 },
  }, T1);
  assertEquals([again.merged, again.need.id], [true, first.need.id]);
  assertEquals(again.need.importance, 5);
  // Same asker, same ref: refreshed, not counted twice.
  addNeed(l, {
    statement: "Renew TLS certs",
    source: { kind: "agent", ref: "thread:1", by: "Bot", at: T1 },
  }, T1);
  assertEquals(l.needs[first.need.id].sources.length, 2);
  const other = addNeed(l, {
    statement: "Rotate database passwords",
    source: { kind: "human", ref: "", by: "Ada", at: T1 },
  }, T1);
  assertEquals(other.merged, false);
  assertEquals(Object.keys(l.needs).length, 2);
});

Deno.test("a statement with no content words needs explicit criteria", () => {
  assertThrows(
    () =>
      addNeed(emptyLedger(), {
        statement: "Make a tool that does this",
        source: { kind: "human", ref: "", by: "Ada", at: T0 },
      }, T0),
    Error,
    "give criteria",
  );
});

Deno.test("observe records new, changed, deprecated, removed and restored", () => {
  const l = emptyLedger();
  const changes = () => l.events.map((e) => e.change);
  observe(l, "@a/x", "extension", "registry", {
    version: "1",
    description: "A",
  }, T0);
  observe(l, "@a/x", "extension", "registry", {
    version: "1",
    description: "A",
  }, T0);
  assertEquals(changes(), ["new"]);
  observe(l, "@a/x", "extension", "registry", {
    version: "2",
    description: "B",
  }, T1);
  assertEquals(l.events.at(-1)!.detail, "version 1 → 2; description changed.");
  observe(l, "@a/x", "extension", "registry", { deprecated: "old" }, T1);
  markRemoved(l, "@a/x", T1);
  markRemoved(l, "@a/x", T1);
  observe(l, "@a/x", "extension", "registry", { deprecated: null }, T1);
  assertEquals(changes(), [
    "new",
    "changed",
    "deprecated",
    "removed",
    "restored",
    "restored",
  ]);
  assertEquals(l.capabilities["@a/x"].versions.map((v) => v.version), [
    "1",
    "2",
  ]);
});

Deno.test("installed and configured come from this repository; a multi-type extension counts its types", () => {
  const l = emptyLedger();
  observe(l, "@a/capture", "extension", "registry", { description: "x" }, T0);
  observe(l, "@a/cap", "extension", "registry", { description: "x" }, T0);
  observeLocal(l, { "@a/capture": "2" }, [
    { name: "capture", type: "@a/capture/requests" },
    { name: "other", type: "@a/captured" },
  ], T0);
  assertEquals(l.capabilities["@a/capture"].installed, "2");
  assertEquals(l.capabilities["@a/capture"].configured, ["capture"]);
  assertEquals(l.capabilities["@a/cap"].configured, []);
  assertEquals(l.events.map((e) => e.change), [
    "new",
    "new",
    "installed",
    "configured",
  ]);
});

Deno.test("comparing assessments finds newly satisfiable, improved and regressed needs", () => {
  const l = ledgerWith(["tls certificate", "renew"], {
    "@a/tls": "Shows a TLS certificate",
  });
  const before = assessNeed(l, l.needs.n, T0);
  assertEquals(before.recommendation.action, "adapt");
  observe(l, "@a/renew", "extension", "registry", {
    description: "Renews TLS certificates",
  }, T1);
  const after = assessNeed(l, l.needs.n, T1);
  assertEquals(compare(before, after), "newly-satisfiable");
  assertEquals(compare(after, before), "regressed");
  assertEquals(compare(after, after), "unchanged");
  assertEquals(compare(null, after), "first");
});

Deno.test("reconcile ranks opportunities by demand, shared gaps and effort, and lists whom to tell", () => {
  const l = emptyLedger();
  for (
    const [id, criteria, by] of [
      ["a", ["kafka", "lag"], "Ada"],
      ["b", ["kafka", "topic"], "Bo"],
      ["c", ["tls certificate", "renew"], "Cy"],
    ] as const
  ) {
    addNeed(l, {
      id,
      statement: id,
      criteria: [...criteria],
      source: { kind: "human", ref: "", by, at: T0 },
    }, T0);
  }
  observe(l, "@a/tls", "extension", "registry", {
    description: "TLS certificate viewer",
  }, T0);
  for (const n of Object.values(l.needs)) {
    l.searches[queryOf(n)] = {
      query: queryOf(n),
      at: T0,
      ok: true,
      found: [],
      error: null,
    };
  }
  const first = reconcile(l, T0);
  // a and b both miss "kafka", so each shares its gap with the other.
  assertEquals(
    first.opportunities.map((o) => [o.need, o.action, o.priority]),
    [["c", "adapt", 3], ["a", "build", 3], ["b", "build", 3]],
  );
  assertEquals(first.opportunities[1].sharedWith, ["b"]);
  observe(l, "@a/renew", "extension", "registry", {
    description: "Renews TLS certificates",
  }, T1);
  const second = reconcile(l, T1);
  assertEquals(second.newlySatisfiable, ["c"]);
  assertEquals(second.notifications[0].notify, [{
    by: "Cy",
    kind: "human",
    ref: "",
  }]);
  assertEquals(second.underused, [{ capability: "@a/renew", needs: ["c"] }]);
  assertEquals(second.events.map((e) => e.capability), ["@a/renew"]);
});

Deno.test("a satisfied need names a capability in the catalogue and is not reassessed", () => {
  const l = ledgerWith(["renew"], { "@a/renew": "Renews things" });
  assertThrows(
    () =>
      resolveNeed(l, "n", {
        outcome: "satisfied",
        capability: "@a/none",
        note: "x",
        by: "Ada",
        at: T1,
      }),
    Error,
    "not in the catalogue",
  );
  resolveNeed(l, "n", {
    outcome: "satisfied",
    capability: "@a/renew",
    note: "Works",
    by: "Ada",
    at: T1,
  });
  const r = reconcile(l, T1);
  assertEquals(r.needs[0].status, "satisfied");
  assertEquals(l.needs.n.assessment, null);
});

Deno.test("a search is due again only after its time to live, or after a failure", () => {
  const l = emptyLedger();
  assert(needsCheck(l, "q", T0, 24));
  l.searches.q = { query: "q", at: T0, ok: true, found: [], error: null };
  assert(!needsCheck(l, "q", "2027-01-05T08:59:59.000Z", 24));
  assert(needsCheck(l, "q", "2027-01-05T09:00:00.000Z", 24));
  l.searches.q.ok = false;
  assert(needsCheck(l, "q", T0, 24));
});

Deno.test("Dredge's own example passes its checksum; a changed candidate does not", async () => {
  const text = await Deno.readTextFile(
    new URL("./testdata/dredge-candidates-v1.example.json", import.meta.url),
  );
  const { candidates } = await parseDredge(text);
  assertEquals(candidates.map((c) => [c.key, c.threadCount]), [[
    "deploy-box",
    2,
  ]]);
  const tampered = JSON.parse(text);
  tampered.candidates[0].threadCount = 9;
  let error = "";
  await parseDredge(JSON.stringify(tampered)).catch((e) => error = e.message);
  assertEquals(error, "The candidates don't match the document's checksum.");
  assertEquals(
    canonical({ b: 1, a: [true, null], c: undefined }),
    '{"a":[true,null],"b":1}',
  );
});

Deno.test("Capture's own list example is read; another format is refused", async () => {
  const doc = JSON.parse(
    await Deno.readTextFile(
      new URL(
        "./testdata/capture-request-list-v1.example.json",
        import.meta.url,
      ),
    ),
  );
  assertEquals(parseCaptureList(doc).items.map((i) => [i.number, i.status]), [
    [12, "building"],
    [13, "draft"],
  ]);
  assertThrows(
    () => parseCaptureList({ ...doc, format: "x/v2" }),
    Error,
    "not puddleworks",
  );
});
