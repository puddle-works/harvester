/**
 * Tests for the weekly markdown report.
 *
 * Run with: make test
 */
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  addReading,
  agree,
  closeCall,
  decide,
  newCandidate,
  openCall,
  record,
  type RegistryFacts,
} from "./harvest.ts";
import { renderReport, renderReportHtml } from "./report.ts";

const facts: RegistryFacts = {
  latestVersion: "1.0.0",
  labels: [],
  license: "MIT",
  repositoryVerified: true,
  scorePercentage: 90,
  pullCount: 40,
};
const T0 = "2026-11-06T09:00:00.000Z";
const T1 = "2026-11-13T09:00:00.000Z";

Deno.test("an empty report says nothing is tracked", () => {
  assert(renderReport([], T0).includes("No extensions are tracked."));
});

Deno.test("each extension shows stage, pulls, change and blockers", () => {
  let c = newCandidate("@a/b", 1, T0);
  c = addReading(c, facts, T0);
  c = addReading(c, { ...facts, pullCount: 55 }, T1);
  const md = renderReport([c], T1);
  assert(md.includes("| @a/b | 1 Candidate |"));
  assert(md.includes("| 55 | +15 |"));
  assert(md.includes("Steward: none named"));
});

Deno.test("blockers and flags are listed under the extension", () => {
  const c = newCandidate("@a/b", 1, T0);
  const md = renderReport([c], T0);
  assert(md.includes("flowEvidence"));
});

Deno.test("no reading shows a dash, not a number", () => {
  const md = renderReport([newCandidate("@a/b", 1, T0)], T0);
  assert(md.includes("| – | – |"));
});

Deno.test("the report keeps no personal data", () => {
  const md = renderReport([newCandidate("@a/b", 1, T0)], T0);
  assertEquals(md.includes("@") && md.includes("mailto"), false);
});

Deno.test("the HTML report shows blockers, escapes names and counts who can move", () => {
  const stuck = newCandidate("@a/<b>", 1, T0);
  let ready = newCandidate("@a/ok", 1, T0);
  ready = addReading(ready, facts, T0);
  ready = addReading(ready, { ...facts, pullCount: 55 }, T1);
  ready = record(ready, {
    discoveryNotes: "Team demo",
    flowEvidence: "Less onboarding effort",
  });
  const html = renderReportHtml([stuck, ready], T1);
  assert(
    html.includes(
      "1 ready · 1 waiting for evidence · 0 adopted, retired, paused or under review",
    ),
  );
  assert(html.includes("flowEvidence"));
  assert(html.includes("@a/&lt;b&gt;") && !html.includes("@a/<b>"));
  assert(html.includes('<i class="now ready"></i>'));
  assert(html.includes("Ready to move to stage 2."));
});

Deno.test("the HTML report for no extensions says so", () => {
  assert(renderReportHtml([], T0).includes("No extensions are tracked"));
});

Deno.test("reports distinguish closed outcomes and legacy adoption from missing evidence", () => {
  const candidate = record(newCandidate("@a/tool"), {
    flowEvidence: "Faster setup",
    discoveryNotes: "Team demo",
  });
  const deferred = decide(candidate, "deferred", "No capacity <yet>", T1);
  const declined = decide(
    { ...candidate, extension: "@a/declined" },
    "declined",
    "Wrong fit",
    T1,
  );
  const adopted = {
    ...candidate,
    extension: "@a/adopted",
    stage: 6 as const,
    outcome: "adopted" as const,
    reuseNotes: "No voluntary uptake <yet>",
  };
  const legacy = { ...candidate, extension: "@a/legacy", stage: 6 as const };
  const candidates = [deferred, declined, adopted, legacy];
  const html = renderReportHtml(candidates, T1);
  assert(
    html.includes(
      "0 ready · 0 waiting for evidence · 4 adopted, retired, paused or under review",
    ),
  );
  for (const label of ["Deferred", "Declined", "Adopted", "Review adoption"]) {
    assert(html.includes(label));
  }
  assert(
    html.includes("No capacity &lt;yet&gt;") &&
      !html.includes("No capacity <yet>"),
  );
  assert(html.includes("No voluntary uptake &lt;yet&gt;"));
  for (const report of [html, renderReport(candidates, T1)]) {
    assert(!report.includes("move to stage 0"));
    assert(!report.includes("flowEvidence"));
    assert(report.includes("voluntary use"));
    assert(report.includes("current owner retains care"));
    assert(report.includes("Legacy stage 6"));
    assert(report.includes("Reuse review:"));
  }
});

Deno.test("reports list calls, including unanswered ones, even with nothing tracked", () => {
  const open = openCall(
    {},
    "fast-onboarding",
    "Onboard <fast>",
    "Dev platform",
    T0,
  );
  const quiet = openCall({}, "audit-logs", "Shared audit logs", "Security", T0);
  const answering = { ...newCandidate("@a/tool"), callId: open.id };
  const md = renderReport([answering], T1, [quiet, open]);
  assert(md.includes("## Calls for capabilities"));
  assert(
    md.includes(
      "audit-logs (Security): Shared audit logs Open. No candidate has answered yet.",
    ),
  );
  assert(md.includes("Answered by @a/tool"));
  assert(md.includes("Answers call: fast-onboarding"));
  assert(
    renderReport([], T1, [quiet]).includes("No candidate has answered yet"),
  );
  const html = renderReportHtml([], T1, [open]);
  assert(html.includes("Calls for capabilities"));
  assert(
    html.includes("Onboard &lt;fast&gt;") && !html.includes("Onboard <fast>"),
  );
  assert(!renderReport([answering], T1).includes("Calls for capabilities"));
});

Deno.test("reports show which capability a call follows from, and the calls each one led to", () => {
  const adopted = {
    ...newCandidate("@a/tool", 1, T0),
    stage: 6 as const,
    outcome: "adopted" as const,
  };
  const next = openCall(
    {},
    "audit",
    "Audit <trail>",
    "Data platform",
    T1,
    adopted,
  );
  const done = closeCall(
    openCall({}, "export", "Export", "Data platform", T1, adopted),
    "Met",
    T1,
  );
  const plain = openCall({}, "other", "Other", "Security", T1);
  const md = renderReport([adopted], T1, [next, done, plain]);
  assert(
    md.includes(
      "audit (Data platform): Audit <trail> Follows from @a/tool. Open.",
    ),
  );
  assert(md.includes("Led to calls: audit, export (closed)"));
  assert(!md.includes("other (Security): Other Follows"));
  const html = renderReportHtml([adopted], T1, [next, done, plain]);
  assert(html.includes("Follows from @a/tool."));
  assert(html.includes("Led to calls: audit, export (closed)"));
  assert(html.includes("Audit &lt;trail&gt;"));
});

Deno.test("a re-tracked extension does not list calls that followed its old adoption", () => {
  const adopted = {
    ...newCandidate("@a/tool", 1, T0),
    stage: 6 as const,
    outcome: "adopted" as const,
  };
  const next = openCall({}, "audit", "Audit", "Data platform", T1, adopted);
  const again = newCandidate("@a/tool", 1, T1);
  assert(!renderReport([again], T1, [next]).includes("Led to calls"));
  assert(!renderReportHtml([again], T1, [next]).includes("Led to calls"));
  const retired = { ...adopted, outcome: "retired" as const };
  assert(renderReport([retired], T1, [next]).includes("Led to calls: audit"));
});

Deno.test("wave keeps outcomes at recorded stages, open calls at zero, and untracked names off the wave", () => {
  const candidates = [
    { ...newCandidate("@a/trial"), stage: 5 as const },
    decide(
      { ...newCandidate("@a/later"), stage: 3 as const },
      "deferred",
      "Next quarter",
    ),
    decide(
      { ...newCandidate("@a/no"), stage: 2 as const },
      "declined",
      "Wrong fit",
    ),
  ];
  const calls = [
    openCall({}, "audit", "Evidence", "Security", T0),
    {
      ...openCall({}, "closed", "Old need", "Tools", T0),
      closedAt: T1,
      closeNote: "Met",
    },
  ];
  const inventory = {
    collectives: ["a"],
    extensions: ["@a/trial", "@a/<new>", "@a/<new>"],
    complete: true,
  };
  const html = renderReportHtml(candidates, T1, calls, inventory);
  const wave = html.slice(
    html.indexOf('<section id="wave"'),
    html.indexOf('<section class="untracked"'),
  );
  const stage = (n: number) =>
    wave.split(`data-stage="${n}"`)[1].split("data-stage=")[0];
  assert(stage(0).includes('href="#call-0"'));
  assert(!wave.includes('href="#call-1"'));
  assert(
    stage(2).includes('href="#extension-2"') && stage(2).includes("Declined"),
  );
  assert(
    stage(3).includes('href="#extension-1"') && stage(3).includes("Deferred"),
  );
  assert(stage(5).includes('href="#extension-0"'));
  assert(!stage(6).includes('href="#extension-0"'));
  assert(!wave.includes("&lt;new&gt;"));
  assert(html.includes("Not yet tracked · 1"));
  assert(html.includes("@a/&lt;new&gt;") && !html.includes("@a/<new>"));
  assert(html.includes("local interpretation"));
  assert(html.includes("<strong>4</strong>extensions"));
  assertEquals((wave.match(/href="#extension-/g) ?? []).length, 3);
});

Deno.test("reports show what the platform inspected, escaped in HTML", () => {
  const c = record(newCandidate("@a/tool", 1, T0), {
    inspectionNotes: "Licence <MIT> and docs read",
  }, T1);
  assert(
    renderReport([c], T1).includes(
      "Inspected 2026-11-13: Licence <MIT> and docs read",
    ),
  );
  const html = renderReportHtml([c], T1);
  assert(
    html.includes("Inspected 2026-11-13: Licence &lt;MIT&gt; and docs read"),
  );
  assert(!html.includes("<MIT>"));
});

Deno.test("reports name the source and adopting teams, or say they are not named", () => {
  const named = {
    ...newCandidate("@a/tool", 1, T0),
    sourceTeam: "Payments <core>",
    adoptingTeam: "Developer platform",
  };
  const old = newCandidate("@a/old", 1, T0);
  const md = renderReport([named, old], T0);
  assert(
    md.includes(
      "Source team: Payments <core>. Adopting team: Developer platform.",
    ),
  );
  assert(md.includes("Teams not named."));
  const html = renderReportHtml([named, old], T0);
  assert(
    html.includes(
      "Source team: Payments &lt;core&gt;. Adopting team: Developer platform.",
    ),
  );
  assert(!html.includes("<core>"));
  assert(html.includes("Teams not named."));
});

Deno.test("reports show each party's agreement and the credit", () => {
  let c = record({ ...newCandidate("@a/tool", 1, T0), stage: 4 }, {
    collaborationAgreement: "Two-team trial",
    credit: "Payments team cut onboarding to a day",
  }, T0);
  c = agree(c, "collaboration", "platform", "platform-team", T1);
  for (const report of [renderReport([c], T1), renderReportHtml([c], T1)]) {
    assert(
      report.includes(
        "Trial handshake – platform: agreed (platform-team); original grouping: not recorded.",
      ),
    );
    assert(!report.includes("Adoption handshake"));
    assert(
      report.includes(
        "Value attributed to the original grouping: Payments team cut onboarding to a day",
      ),
    );
  }
});

Deno.test("reports show a retired adoption with its reason, apart from adopted ones", () => {
  const retired = {
    ...newCandidate("@a/retired", 1, T0),
    stage: 6 as const,
    outcome: "retired" as const,
    decision: "Superseded by <native> onboarding",
  };
  const md = renderReport([retired], T1);
  assert(md.includes("| 6 Re-commoned (local interpretation) | retired |"));
  assert(md.includes("No longer offered by the platform"));
  assert(!md.includes("Legacy stage 6"));
  const html = renderReportHtml([retired], T1);
  assert(html.includes('class="wave-item retired"'));
  assert(html.includes(">Retired<"));
  assert(html.includes("Superseded by &lt;native&gt; onboarding"));
  assert(html.includes("1 adopted, retired, paused or under review"));
});

Deno.test("an adoption recorded before each side agreed separately does not read as unagreed", () => {
  const old = {
    ...newCandidate("@a/old", 1, T0),
    stage: 6 as const,
    outcome: "adopted" as const,
    collaborationAgreement: "Trial agreed",
    adoptionAgreement: "Support agreed",
  };
  for (const report of [renderReport([old], T1), renderReportHtml([old], T1)]) {
    assert(!report.includes("not recorded"));
    assert(
      report.includes(
        "agreement was recorded separately",
      ),
    );
  }
});
