/**
 * Tests for the harvester model: the methods, with a stub registry.
 *
 * Run with: make test
 */
import {
  assert,
  assertEquals,
  assertRejects,
  assertThrows,
} from "jsr:@std/assert@1";
import { createModelTestContext } from "jsr:@swamp-club/swamp-testing@0.20261030.68";
import {
  type CapturePort,
  githubReviews,
  model,
  type RegistryPort,
  type SupplySource,
  swampCapture,
} from "./harvester.ts";
import {
  addReading,
  type Candidate,
  type CaptureCheck,
  type CaptureMatch,
  closeCall,
  newCandidate,
  openCall,
  type RegistryFacts,
} from "./_lib/harvest.ts";
import { renderReport } from "./_lib/report.ts";
import type { ScoreSource } from "./_lib/score_source.ts";

const facts: RegistryFacts = {
  latestVersion: "1.0.0",
  labels: [],
  license: "MIT",
  repositoryVerified: true,
  scorePercentage: 90,
  pullCount: 40,
};

function registry(pulls = 40): RegistryPort {
  return {
    whoami: () => Promise.resolve({ username: "ada", collectives: ["acme"] }),
    info: () => Promise.resolve({ ...facts, pullCount: pulls }),
    list: () => Promise.resolve(["@acme/tool", "@acme/untracked"]),
  };
}

type Written = { data: { candidates: Record<string, unknown> } };

Deno.test("the model type is @puddleworks/harvester", () => {
  assertEquals(model.type, "@puddleworks/harvester");
});

Deno.test("track stores a candidate with the team that built it and the team adopting it", async () => {
  const { context, getWrittenResources } = createModelTestContext();
  await model.methods.track.execute(
    model.methods.track.arguments.parse({
      extension: "@acme/tool",
      sourceTeam: "Payments",
      adoptingTeam: "Developer platform",
      _registry: registry(),
    }),
    context,
  );
  const c = (getWrittenResources()[0].data as unknown as {
    candidates: Record<string, Candidate>;
  }).candidates["@acme/tool"];
  assertEquals([c.sourceTeam, c.adoptingTeam], [
    "Payments",
    "Developer platform",
  ]);
});

Deno.test("track takes another team's extension, reading the registry only", async () => {
  const asked: string[] = [];
  const reg: RegistryPort = {
    ...registry(),
    whoami: () => Promise.reject(new Error("whoami must not be needed")),
    info: (name) => {
      asked.push(name);
      return Promise.resolve(facts);
    },
  };
  const { context, getWrittenResources, getWrittenFiles } =
    createModelTestContext();
  await model.methods.track.execute(
    {
      extension: "@other/tool",
      stage: 1,
      sourceTeam: "Team A",
      adoptingTeam: "Team B",
      _registry: reg,
    },
    context,
  );
  assertEquals(asked, ["@other/tool"]);
  assertEquals(getWrittenResources().map((w) => w.specName), ["candidates"]);
  assertEquals(getWrittenFiles(), []);
  assert(
    "@other/tool" in
      (getWrittenResources()[0] as unknown as Written).data.candidates,
  );
});

Deno.test("track refuses an extension the registry doesn't have", async () => {
  const reg: RegistryPort = {
    ...registry(),
    info: () => Promise.reject(new Error("Extension not found")),
  };
  const { context, getWrittenResources } = createModelTestContext();
  await assertRejects(
    () =>
      model.methods.track.execute(
        {
          extension: "@other/typo",
          stage: 1,
          sourceTeam: "A",
          adoptingTeam: "B",
          _registry: reg,
        },
        context,
      ),
    Error,
    "not in the registry",
  );
  assertEquals(getWrittenResources().length, 0);
});

Deno.test("track refuses when one team is on both sides: this isn't a harvest", async () => {
  const { context, getWrittenResources } = createModelTestContext();
  await assertRejects(
    () =>
      model.methods.track.execute(
        {
          extension: "@acme/tool",
          stage: 1,
          sourceTeam: " payments ",
          adoptingTeam: "Payments",
          _registry: registry(),
        },
        context,
      ),
    Error,
    "this isn't a harvest",
  );
  assertEquals(getWrittenResources().length, 0);
});

Deno.test("track needs the adopting team or the call it answers", async () => {
  const call = openCall(
    {},
    "fast-onboarding",
    "Onboard in a day",
    "Developer platform",
  );
  const stored = () =>
    createModelTestContext({
      storedResources: {
        candidates: { candidates: {}, calls: { [call.id]: call } },
      },
    });
  const none = stored();
  await assertRejects(
    () =>
      model.methods.track.execute(
        {
          extension: "@acme/tool",
          stage: 0,
          sourceTeam: "Payments",
          _registry: registry(),
        },
        none.context,
      ),
    Error,
    "adoptingTeam",
  );
  const viaCall = stored();
  await model.methods.track.execute(
    {
      extension: "@acme/tool",
      stage: 0,
      sourceTeam: "Payments",
      call: "fast-onboarding",
      _registry: registry(),
    },
    viaCall.context,
  );
  const c = (viaCall.getWrittenResources()[0].data as unknown as {
    candidates: Record<string, Candidate>;
  }).candidates["@acme/tool"];
  assertEquals([c.adoptingTeam, c.callId], [
    "Developer platform",
    "fast-onboarding",
  ]);
  const same = stored();
  await assertRejects(
    () =>
      model.methods.track.execute(
        {
          extension: "@acme/tool",
          stage: 0,
          sourceTeam: "developer platform",
          call: "fast-onboarding",
          _registry: registry(),
        },
        same.context,
      ),
    Error,
    "this isn't a harvest",
  );
});

Deno.test("track names a missing call, and refuses an adopting team that isn't the call's platform", async () => {
  const call = openCall(
    {},
    "fast-onboarding",
    "Onboard in a day",
    "Developer platform",
  );
  const stored = () =>
    createModelTestContext({
      storedResources: {
        candidates: { candidates: {}, calls: { [call.id]: call } },
      },
    });
  await assertRejects(
    () =>
      model.methods.track.execute(
        {
          extension: "@acme/tool",
          stage: 0,
          sourceTeam: "Payments",
          call: "nope",
          _registry: registry(),
        },
        stored().context,
      ),
    Error,
    "No call 'nope'",
  );
  await assertRejects(
    () =>
      model.methods.track.execute(
        {
          extension: "@acme/tool",
          stage: 0,
          sourceTeam: "Payments",
          adoptingTeam: "Search",
          call: "fast-onboarding",
          _registry: registry(),
        },
        stored().context,
      ),
    Error,
    "Developer platform",
  );
  const same = stored();
  await model.methods.track.execute(
    {
      extension: "@acme/tool",
      stage: 0,
      sourceTeam: "Payments",
      adoptingTeam: " developer PLATFORM ",
      call: "fast-onboarding",
      _registry: registry(),
    },
    same.context,
  );
  assertEquals(same.getWrittenResources().length, 1);
});

Deno.test("track refuses a duplicate", async () => {
  const { context } = createModelTestContext({
    storedResources: {
      candidates: { candidates: { "@acme/tool": newCandidate("@acme/tool") } },
    },
  });
  await assertRejects(
    () =>
      model.methods.track.execute(
        {
          extension: "@acme/tool",
          stage: 1,
          sourceTeam: "A",
          adoptingTeam: "B",
          _registry: registry(),
        },
        context,
      ),
    Error,
    "already tracked",
  );
});

Deno.test("refresh adds a reading to every tracked extension", async () => {
  const { context, getWrittenResources } = createModelTestContext({
    storedResources: {
      candidates: { candidates: { "@acme/tool": newCandidate("@acme/tool") } },
    },
  });
  await model.methods.refresh.execute({ _registry: registry(77) }, context);
  const w = getWrittenResources()[0] as unknown as {
    data: { candidates: Record<string, { readings: { pullCount: number }[] }> };
  };
  assertEquals(w.data.candidates["@acme/tool"].readings[0].pullCount, 77);
});

Deno.test("refresh keeps going when one extension cannot be read", async () => {
  const { context, getWrittenResources } = createModelTestContext({
    storedResources: {
      candidates: {
        candidates: {
          "@acme/bad": newCandidate("@acme/bad"),
          "@acme/good": newCandidate("@acme/good"),
        },
      },
    },
  });
  const reg = registry(9);
  reg.info = (name: string) =>
    name === "@acme/bad"
      ? Promise.reject(new Error("registry down"))
      : Promise.resolve({ ...facts, pullCount: 9 });
  await model.methods.refresh.execute({ _registry: reg }, context);
  const w = getWrittenResources()[0] as unknown as {
    data: { candidates: Record<string, { readings: unknown[] }> };
  };
  assertEquals(w.data.candidates["@acme/bad"].readings.length, 0);
  assertEquals(w.data.candidates["@acme/good"].readings.length, 1);
});

Deno.test("refresh does not add a second reading on the same day", async () => {
  const today = new Date().toISOString();
  const taken = addReading(newCandidate("@acme/tool"), facts, today);
  const { context, getWrittenResources } = createModelTestContext({
    storedResources: { candidates: { candidates: { "@acme/tool": taken } } },
  });
  await model.methods.refresh.execute({ _registry: registry(99) }, context);
  const w = getWrittenResources()[0] as unknown as {
    data: { candidates: Record<string, { readings: unknown[] }> };
  };
  assertEquals(w.data.candidates["@acme/tool"].readings.length, 1);
});

Deno.test("untrack removes an extension and keeps the others", async () => {
  const { context, getWrittenResources } = createModelTestContext({
    storedResources: {
      candidates: {
        candidates: {
          "@acme/a": newCandidate("@acme/a"),
          "@acme/b": newCandidate("@acme/b"),
        },
      },
    },
  });
  await model.methods.untrack.execute({ extension: "@acme/a" }, context);
  const w = getWrittenResources()[0] as unknown as Written;
  assertEquals(Object.keys(w.data.candidates), ["@acme/b"]);
});

Deno.test("untrack refuses an untracked extension", async () => {
  const { context } = createModelTestContext();
  await assertRejects(
    () => model.methods.untrack.execute({ extension: "@acme/a" }, context),
    Error,
    "not tracked",
  );
});

Deno.test("names every object inherits, such as constructor, are not tracked", async () => {
  const { context, getWrittenResources } = createModelTestContext();
  await assertRejects(
    () =>
      model.methods.record.execute(
        { extension: "constructor", steward: "x" },
        context,
      ),
    Error,
    "not tracked",
  );
  await assertRejects(
    () =>
      model.methods.untrack.execute({ extension: "hasOwnProperty" }, context),
    Error,
    "not tracked",
  );
  assertEquals(getWrittenResources(), []);
});

Deno.test("record stores evidence on a tracked extension", async () => {
  const { context, getWrittenResources } = createModelTestContext({
    storedResources: {
      candidates: { candidates: { "@acme/tool": newCandidate("@acme/tool") } },
    },
  });
  await model.methods.record.execute(
    { extension: "@acme/tool", steward: "platform-team" },
    context,
  );
  const w = getWrittenResources()[0] as unknown as {
    data: { candidates: Record<string, { steward: string }> };
  };
  assertEquals(w.data.candidates["@acme/tool"].steward, "platform-team");
});

Deno.test("record stores the platform's inspection with the concerns it saw", async () => {
  const tool = addReading(
    newCandidate("@acme/tool"),
    { ...facts, license: null },
  );
  const { context, getWrittenResources } = createModelTestContext({
    storedResources: { candidates: { candidates: { "@acme/tool": tool } } },
  });
  // Parse as swamp does, so an argument missing from the schema is dropped.
  const args = model.methods.record.arguments.parse({
    extension: "@acme/tool",
    inspectionNotes: "No licence yet; asked for MIT",
  });
  await model.methods.record.execute(args, context);
  const stored = getWrittenResources()[0].data as unknown as {
    candidates: Record<string, Candidate>;
  };
  // A later method must load the inspection back, not drop it.
  const next = createModelTestContext({
    storedResources: { candidates: stored },
  });
  await model.methods.record.execute(
    { extension: "@acme/tool", steward: "platform-team" },
    next.context,
  );
  const saved = (next.getWrittenResources()[0].data as unknown as {
    candidates: Record<string, Candidate>;
  }).candidates["@acme/tool"];
  assertEquals(saved.inspection?.notes, "No licence yet; asked for MIT");
  assertEquals(saved.inspection?.seen, ["licence"]);
});

Deno.test("record refuses an untracked extension", async () => {
  const { context } = createModelTestContext();
  await assertRejects(
    () =>
      model.methods.record.execute(
        { extension: "@acme/tool", steward: "x" },
        context,
      ),
    Error,
    "not tracked",
  );
});

Deno.test("advance refuses and names the blockers", async () => {
  const { context } = createModelTestContext({
    storedResources: {
      candidates: { candidates: { "@acme/tool": newCandidate("@acme/tool") } },
    },
  });
  await assertRejects(
    () =>
      model.methods.advance.execute(
        { extension: "@acme/tool", to: 2, note: "go" },
        context,
      ),
    Error,
    "flowEvidence",
  );
});

Deno.test("decide persists a decline and prevents advancement until resumed", async () => {
  const original = {
    ...newCandidate("@acme/tool"),
    discoveryNotes: "Payments demo",
    flowEvidence: "Two days of setup saved",
  };
  const first = createModelTestContext({
    storedResources: { candidates: { candidates: { "@acme/tool": original } } },
  });
  await model.methods.decide.execute({
    extension: "@acme/tool",
    outcome: "declined",
    note: "No platform capacity",
  }, first.context);
  const saved = first.getWrittenResources()[0].data as unknown as {
    candidates: Record<string, Candidate>;
  };
  assertEquals(saved.candidates["@acme/tool"].outcome, "declined");
  assertEquals(
    saved.candidates["@acme/tool"].flowEvidence,
    original.flowEvidence,
  );
  const second = createModelTestContext({
    storedResources: { candidates: saved },
  });
  await assertRejects(
    () =>
      model.methods.advance.execute({
        extension: "@acme/tool",
        to: 2,
        note: "go",
      }, second.context),
    Error,
    "declined",
  );
  await model.methods.decide.execute({
    extension: "@acme/tool",
    outcome: "active",
    note: "Capacity available",
  }, second.context);
  const resumed = second.getWrittenResources()[0].data as unknown as {
    candidates: Record<string, Candidate>;
  };
  assertEquals(
    resumed.candidates["@acme/tool"].decisions.map((d) => d.outcome),
    ["declined", "active"],
  );
});

Deno.test("decide accepts retired, and a retired record keeps its history", async () => {
  const adopted = {
    ...newCandidate("@acme/tool"),
    stage: 6,
    outcome: "adopted",
    decisions: [{
      outcome: "adopted",
      note: "Both agreed",
      at: "2026-11-13T09:00:00.000Z",
    }],
    credit: "Payments team",
  };
  const { context, getWrittenResources } = createModelTestContext({
    storedResources: { candidates: { candidates: { "@acme/tool": adopted } } },
  });
  await model.methods.decide.execute(
    model.methods.decide.arguments.parse({
      extension: "@acme/tool",
      outcome: "retired",
      note: "Platform stopped offering it",
    }),
    context,
  );
  const saved = getWrittenResources()[0].data as unknown as {
    candidates: Record<string, Candidate>;
  };
  // A later method must load the retired outcome back.
  const next = createModelTestContext({
    storedResources: { candidates: saved },
  });
  await model.methods.record.execute(
    { extension: "@acme/tool", reuseNotes: "Two teams moved off it" },
    next.context,
  );
  const c = (next.getWrittenResources()[0].data as unknown as {
    candidates: Record<string, Candidate>;
  }).candidates["@acme/tool"];
  assertEquals(c.outcome, "retired");
  assertEquals(c.decisions.map((d) => d.outcome), ["adopted", "retired"]);
  assertEquals(c.credit, "Payments team");
});

Deno.test("old stage 6 data retains its evidence without inferring adoption", async () => {
  const legacy = {
    extension: "@acme/tool",
    stage: 6,
    cycle: 2,
    trackedAt: "2026-11-06T09:00:00.000Z",
    stageEnteredAt: "2026-11-09T09:00:00.000Z",
    steward: "platform-team",
    requestRef: "Lab request",
    valueStatement: "Shared onboarding",
    showcases: [{ where: "Community demo", at: "2026-11-07T09:00:00.000Z" }],
    negotiationNotes: "Discussed support",
    decision: "Not accepted yet",
    credit: "Payments team",
    baselinePulls: 40,
    readings: [],
    history: [],
    facts: { ...facts, labels: ["harvest-core"] },
  };
  const first = createModelTestContext({
    storedResources: { candidates: { candidates: { "@acme/tool": legacy } } },
  });
  await model.methods.report.execute({ _registry: registry() }, first.context);
  assert(first.getWrittenFiles()[0].text?.includes("Legacy stage 6"));
  await assertRejects(
    () =>
      model.methods.decide.execute({
        extension: "@acme/tool",
        outcome: "adopted",
        note: "Review",
      }, first.context),
    Error,
    "adoptionAgreement",
  );
  await model.methods.record.execute({
    extension: "@acme/tool",
    reuseNotes: "Review scheduled",
  }, first.context);
  const saved = first.getWrittenResources()[0].data as unknown as {
    candidates: Record<string, Candidate>;
  };
  const c = saved.candidates["@acme/tool"];
  assertEquals(c.outcome, "active");
  assertEquals(c.decisions, []);
  assertEquals(c.inspection, null);
  for (const key of Object.keys(legacy) as (keyof typeof legacy)[]) {
    assertEquals(c[key], legacy[key]);
  }
  const second = createModelTestContext({
    storedResources: {
      candidates: {
        candidates: {
          "@acme/tool": {
            ...c,
            platform: "developer platform",
            inspection: {
              notes: "Code, docs and licence reviewed",
              at: "2026-11-10T09:00:00.000Z",
              seen: [],
            },
            collaborationAgreement: "Both teams agreed to trial",
            collaborationNotes: "Trial worked",
            adoptionAgreement: "Both teams approved support responsibilities",
            offeringRef: "https://example.com/tool/docs",
          },
        },
      },
    },
  });
  // Agreement text from an old record is not either party's agreement.
  await assertRejects(
    () =>
      model.methods.decide.execute({
        extension: "@acme/tool",
        outcome: "adopted",
        note: "Agreement reviewed",
      }, second.context),
    Error,
    "agree to=collaboration party=platform",
  );
  for (const to of ["collaboration", "adoption"] as const) {
    for (const party of ["platform", "source"] as const) {
      // Parse as swamp does, so an argument missing from the schema fails.
      await model.methods.agree.execute(
        model.methods.agree.arguments.parse({
          extension: "@acme/tool",
          to,
          party,
          by: `${party} lead`,
        }),
        second.context,
      );
    }
  }
  await model.methods.decide.execute({
    extension: "@acme/tool",
    outcome: "adopted",
    note: "Agreement reviewed",
  }, second.context);
  const adopted = (second.getWrittenResources().at(-1)!.data as unknown as {
    candidates: Record<string, Candidate>;
  }).candidates["@acme/tool"];
  assertEquals(adopted.consents.adoption.source?.by, "source lead");
  assertEquals(adopted.outcome, "adopted");
  assertEquals(adopted.stageEnteredAt, legacy.stageEnteredAt);
  assertEquals(adopted.credit, legacy.credit);
  assertEquals(adopted.cycle, 2);
});

Deno.test("a call is stored, answered, reported and closed", async () => {
  const first = createModelTestContext({
    storedResources: {
      // Data from before calls existed has no calls key.
      candidates: {
        candidates: { "@acme/tool": newCandidate("@acme/tool", 0) },
      },
    },
  });
  await model.methods.call.execute({
    id: "fast-onboarding",
    need: "Onboard a new team in a day",
    platform: "Developer platform",
  }, first.context);
  type Saved = {
    candidates: Record<string, Candidate>;
    calls: Record<string, { closedAt: string | null }>;
  };
  let saved = first.getWrittenResources()[0].data as unknown as Saved;
  assert("@acme/tool" in saved.candidates);
  const second = createModelTestContext({
    storedResources: { candidates: saved },
  });
  await model.methods.answer.execute(
    { extension: "@acme/tool", call: "fast-onboarding" },
    second.context,
  );
  saved = second.getWrittenResources()[0].data as unknown as Saved;
  assertEquals(saved.candidates["@acme/tool"].callId, "fast-onboarding");
  const third = createModelTestContext({
    storedResources: { candidates: saved },
  });
  await model.methods.advance.execute(
    { extension: "@acme/tool", to: 1, note: "answers the call" },
    third.context,
  );
  await model.methods.report.execute({ _registry: registry() }, third.context);
  const md = third.getWrittenFiles()[0].text ?? "";
  assert(md.includes("Answered by @acme/tool"));
  await model.methods.closeCall.execute(
    { id: "fast-onboarding", note: "Met" },
    third.context,
  );
  const closed = third.getWrittenResources().at(-1)!.data as unknown as Saved;
  assert(closed.calls["fast-onboarding"].closedAt);
  assertEquals(closed.candidates["@acme/tool"].stage, 1);
  await assertRejects(
    () =>
      model.methods.closeCall.execute(
        { id: "missing", note: "x" },
        third.context,
      ),
    Error,
    "No call",
  );
});

Deno.test("call can follow an adopted extension only; old calls load with no follows", async () => {
  const adopted = {
    ...newCandidate("@acme/tool"),
    stage: 6,
    outcome: "adopted",
  };
  const oldCall = {
    id: "old",
    need: "Older need",
    platform: "Developer platform",
    openedAt: "2026-11-12T09:00:00.000Z",
    closedAt: null,
    closeNote: null,
  };
  const stored = {
    candidates: {
      "@acme/tool": adopted,
      "@acme/new": newCandidate("@acme/new"),
    },
    calls: { old: oldCall },
  };
  const { context, getWrittenResources } = createModelTestContext({
    storedResources: { candidates: stored },
  });
  for (
    const [follows, message] of [
      ["@acme/new", "follows an adopted or retired capability"],
      ["@acme/missing", "not tracked"],
    ]
  ) {
    await assertRejects(
      () =>
        model.methods.call.execute({
          id: "audit",
          need: "Audit trail",
          platform: "Data platform",
          follows,
        }, context),
      Error,
      message,
    );
  }
  assertEquals(getWrittenResources(), []);
  await model.methods.call.execute({
    id: "audit",
    need: "Audit trail",
    platform: "Data platform",
    follows: "@acme/tool",
  }, context);
  const saved = getWrittenResources()[0].data as unknown as {
    candidates: Record<string, Candidate>;
    calls: Record<string, { follows: string | null }>;
  };
  assertEquals(saved.calls.audit.follows, "@acme/tool");
  assertEquals(saved.calls.old.follows, null);
  assertEquals(saved.candidates["@acme/tool"].stage, 6);
});

Deno.test("report writes a markdown file", async () => {
  const { context, getWrittenFiles } = createModelTestContext({
    storedResources: {
      candidates: { candidates: { "@acme/tool": newCandidate("@acme/tool") } },
    },
  });
  await model.methods.report.execute({ _registry: registry() }, context);
  const f = getWrittenFiles()[0];
  assertEquals(f.specName, "report");
  assert(f.text?.includes("@acme/tool"));
  const h = getWrittenFiles()[1];
  assertEquals(h.specName, "reportHtml");
  assert(h.text?.includes("<!doctype html>") && h.text.includes("@acme/tool"));
  assertEquals(getWrittenFiles().map((file) => file.name), [
    "weekly",
    "weekly-html",
  ]);
});

Deno.test("report includes all own collectives without tracking registry entries or leaking other collectives", async () => {
  const original = {
    "@acme/tool": newCandidate("@acme/tool"),
    "@acme/unlisted": newCandidate("@acme/unlisted"),
    "@outsider/private": newCandidate("@outsider/private"),
  };
  const { context, getWrittenFiles, getWrittenResources } =
    createModelTestContext({
      storedResources: { candidates: { candidates: original } },
    });
  const reg = registry();
  reg.whoami = () =>
    Promise.resolve({ username: "ada", collectives: ["acme", "other-owned"] });
  reg.list = (collective) =>
    Promise.resolve(
      collective === "acme"
        ? [
          "@acme/tool",
          "@acme/untracked",
          "@acme/untracked",
          "@acme/cloud/nested",
          "@acme-extra/no",
          "@outsider/no",
        ]
        : ["@other-owned/another"],
    );
  await model.methods.report.execute({ _registry: reg }, context);
  const [markdown, html] = getWrittenFiles().map((file) => file.text!);
  for (const text of [markdown, html]) {
    for (
      const name of [
        "@acme/tool",
        "@acme/unlisted",
        "@acme/untracked",
        "@acme/cloud/nested",
        "@other-owned/another",
      ]
    ) assert(text.includes(name));
    assert(!text.includes("@outsider"));
    assert(!text.includes("@acme-extra"));
  }
  assert(markdown.includes("Not yet tracked (3)"));
  assert(html.includes("<strong>5</strong>extensions"));
  assertEquals(getWrittenResources(), []);
  assertEquals(original["@acme/tool"].stage, 1);
});

Deno.test("report shows another team's tracked extension with its teams, but not an old record from a collective you left", async () => {
  const harvest = {
    ...newCandidate("@other/tool"),
    sourceTeam: "Payments",
    adoptingTeam: "Developer platform",
  };
  const { context, getWrittenFiles } = createModelTestContext({
    storedResources: {
      candidates: {
        candidates: {
          "@other/tool": harvest,
          "@left/private": newCandidate("@left/private"),
          "@acme/tool": newCandidate("@acme/tool"),
        },
      },
    },
  });
  await model.methods.report.execute({ _registry: registry() }, context);
  for (const file of getWrittenFiles()) {
    assert(file.text?.includes("@other/tool"));
    assert(file.text?.includes("Source team: Payments"));
    assert(file.text?.includes("Adopting team: Developer platform"));
    assert(file.text?.includes("Teams not named"));
    assert(!file.text?.includes("@left/private"));
    assert(!file.text?.includes("@other/tool, untracked"));
  }
  for (const file of getWrittenFiles()) {
    assert(
      file.text?.includes("Untracked listing from your own collectives: @acme"),
    );
    assert(!file.text?.includes("Own collectives only"));
  }
  assert(getWrittenFiles()[0].text?.includes("Not yet tracked (1)"));
});

Deno.test("report does not name a hidden record through a call that follows it", async () => {
  const hidden = {
    ...newCandidate("@left/legacy"),
    stage: 6,
    outcome: "adopted",
  };
  const call = {
    ...openCall({}, "audit", "Audit trail", "Data platform"),
    follows: "@left/legacy",
  };
  const { context, getWrittenFiles } = createModelTestContext({
    storedResources: {
      candidates: {
        candidates: { "@left/legacy": hidden },
        calls: { audit: call },
      },
    },
  });
  await model.methods.report.execute({ _registry: registry() }, context);
  for (const file of getWrittenFiles()) {
    assert(file.text?.includes("Audit trail"));
    assert(!file.text?.includes("@left/legacy"));
  }
});

Deno.test("report distinguishes failed inventory from empty membership and fails closed on identity errors", async () => {
  const setup = () =>
    createModelTestContext({
      storedResources: {
        candidates: {
          candidates: { "@acme/tool": newCandidate("@acme/tool") },
        },
      },
    });
  const reg = registry();
  reg.list = () => Promise.reject(new Error("Offline"));
  const offline = setup();
  await model.methods.report.execute({ _registry: reg }, offline.context);
  for (const file of offline.getWrittenFiles()) {
    assert(file.text?.includes("untracked count is unknown"));
    assert(file.text?.includes("@acme/tool"));
  }
  reg.whoami = () => Promise.resolve({ username: "ada", collectives: [] });
  const empty = setup();
  await model.methods.report.execute({ _registry: reg }, empty.context);
  for (const file of empty.getWrittenFiles()) {
    assert(file.text?.includes("no collectives"));
    assert(!file.text?.includes("@acme/tool"));
    assert(!file.text?.includes("inventory unavailable"));
  }
  reg.whoami = () => Promise.reject(new Error("Sign in required"));
  const anonymous = setup();
  await assertRejects(
    () => model.methods.report.execute({ _registry: reg }, anonymous.context),
    Error,
    "Sign in required",
  );
  assertEquals(anonymous.getWrittenFiles(), []);
});

Deno.test("the current version has an upgrade that keeps the arguments", () => {
  const entry = model.upgrades.find((u) => u.toVersion === model.version);
  assert(entry, `no upgrade entry for ${model.version}`);
  const args = { kept: "value" };
  assertEquals(entry.upgradeAttributes(args), args);
});

Deno.test("the README pulls the extension before creating the model", async () => {
  const readme = await Deno.readTextFile(
    new URL("../../README.md", import.meta.url),
  );
  const pull = readme.indexOf("swamp extension pull @puddleworks/harvester");
  assert(pull !== -1, "README never pulls the extension");
  assert(pull < readme.indexOf("swamp model create"));
});

Deno.test("assessSupply assesses only your own collectives and drafts GitHub issues without opening any", async () => {
  const asked: string[] = [];
  const supply: SupplySource = {
    info: (name) => {
      asked.push(name);
      if (name === "@acme/broken") return Promise.reject(new Error("gone"));
      return Promise.resolve({
        name,
        latestVersion: "1.0.0",
        labels: name === "@acme/tool" ? ["x"] : [],
        license: "MIT",
        repository: `https://github.com/acme/${name.slice(6)}`,
        repositoryVerified: true,
        score: { percentage: 100 },
        pullCount: 3,
        updatedAt: "2026-11-20T00:00:00Z",
      });
    },
    reviews: (repo) =>
      Promise.resolve(
        repo.endsWith("/tool")
          ? [{
            name: "r.json",
            text: JSON.stringify({
              version: "1.0.0",
              reviewedAt: "2026-11-20",
              dimensions: [],
            }),
          }]
          : [],
      ),
  };
  const reg: RegistryPort = {
    ...registry(),
    list: () =>
      Promise.resolve([
        "@acme/tool",
        "@acme/bare",
        "@acme/broken",
        "@acme-extra/lookalike",
      ]),
  };
  const { context, getWrittenResources, getWrittenFiles } =
    createModelTestContext();
  await model.methods.assessSupply.execute(
    { _registry: reg, _supply: supply },
    context,
  );
  assertEquals(asked.sort(), ["@acme/bare", "@acme/broken", "@acme/tool"]);
  const written = getWrittenResources();
  assertEquals(written.map((w) => w.specName), ["supply"]);
  // swamp refuses two outputs with one instance name in a run.
  const names = [...written, ...getWrittenFiles()].map((w) => w.name);
  assertEquals(new Set(names).size, names.length, names.join(", "));
  const data = written[0].data as unknown as {
    assessments: {
      extension: string;
      barriers: { key: string; text: string }[];
      draft: Record<string, unknown> | null;
    }[];
    unreadable: string[];
    unchecked: string[];
    uncheckedCount: number;
    partial: boolean;
  };
  const by = Object.fromEntries(data.assessments.map((a) => [a.extension, a]));
  assertEquals(by["@acme/tool"].barriers, []);
  assertEquals(by["@acme/tool"].draft, null);
  assertEquals(by["@acme/bare"].barriers.map((b) => b.key), [
    "labels",
    "review-missing",
  ]);
  // The stored draft is a GitHub issue, with nothing left of the Capture inputs.
  assertEquals(by["@acme/bare"].draft, {
    title: "Lower the adoption barriers in @acme/bare",
    description: [
      "Harvester's supply-side assessment of @acme/bare 1.0.0 found what may stop another team adopting it:",
      "",
      ...by["@acme/bare"].barriers.map((b) => `- ${b.text}`),
      "",
      "Done when a new assessment of the next published version finds none of these.",
      "",
      "Harvester reference: harvester-supply:@acme/bare@1.0.0",
    ].join("\n"),
    repository: "https://github.com/acme/bare",
    externalRef: "harvester-supply:@acme/bare@1.0.0",
  });
  assertEquals(data.unreadable, ["@acme/broken"]);
  assertEquals(data.unchecked, ["@acme/broken"]);
  assertEquals([data.partial, data.uncheckedCount], [true, 1]);
  // It writes its own two outputs and nothing else.
  assertEquals(getWrittenFiles().map((f) => f.specName), ["supplyReport"]);
  const md = getWrittenFiles().find((f) => f.specName === "supplyReport");
  assert(md?.text?.includes("## GitHub issue drafts"));
  assert(md?.text?.includes("Repository: https://github.com/acme/bare"));
  assert(
    md?.text?.includes("External reference: harvester-supply:@acme/bare@1.0.0"),
  );
  assert(!md?.text?.includes("Capture"));
  assert(md?.text?.includes("@acme/broken could not be read"));
  assert(!md?.text?.includes("@acme-extra"));
});

Deno.test("a failed review read is not checked this run, never a barrier", async () => {
  const supply: SupplySource = {
    info: (name) =>
      Promise.resolve({
        name,
        latestVersion: "1.0.0",
        labels: ["x"],
        license: "MIT",
        repository: "https://github.com/acme/tool",
        repositoryVerified: true,
        score: { percentage: 100 },
        pullCount: 3,
        updatedAt: "2026-11-20T00:00:00Z",
      }),
    reviews: () => Promise.reject(new Error("GitHub rate limit (403)")),
  };
  const reg: RegistryPort = {
    ...registry(),
    list: () => Promise.resolve(["@acme/tool"]),
  };
  const { context, getWrittenResources, getWrittenFiles } =
    createModelTestContext();
  await model.methods.assessSupply.execute(
    { _registry: reg, _supply: supply },
    context,
  );
  const data = getWrittenResources()[0].data as unknown as {
    assessments: { barriers: unknown[]; draft: unknown }[];
    unchecked: string[];
  };
  assertEquals(data.assessments[0].barriers, []);
  assertEquals(data.assessments[0].draft, null);
  assertEquals(data.unchecked, ["@acme/tool"]);
  assert(
    getWrittenFiles()[0].text?.includes(
      "@acme/tool: review rubric not checked this run (GitHub rate limit (403))",
    ),
  );
});

Deno.test("assessSupply counts incomplete reads and retries them first until coverage is complete", async () => {
  let failures = new Set(["bravo", "zulu"]);
  const registryFailures = new Set<string>();
  let names = ["@acme/zulu", "@acme/alpha", "@acme/bravo"];
  const asked: string[] = [];
  const supply: SupplySource = {
    info: (name) => {
      asked.push(name);
      if (registryFailures.has(name)) {
        return Promise.reject(new Error("registry 503"));
      }
      return Promise.resolve({
        name,
        latestVersion: "1.0.0",
        labels: ["x"],
        license: "MIT",
        repository: `https://github.com/acme/${name.slice(6)}`,
        repositoryVerified: true,
        score: { percentage: 100 },
        pullCount: 3,
        updatedAt: "2026-11-20T00:00:00Z",
      });
    },
    reviews: (repo) => {
      const name = repo.split("/").at(-1)!;
      return failures.has(name)
        ? Promise.reject(new Error(name === "bravo" ? "rate limit" : "timeout"))
        : Promise.resolve([]);
    },
  };
  const reg: RegistryPort = {
    ...registry(),
    list: () => Promise.resolve(names),
  };
  const run = async (previous?: Record<string, unknown>) => {
    const result = createModelTestContext({
      storedResources: previous ? { supply: previous } : {},
    });
    await model.methods.assessSupply.execute(
      { _registry: reg, _supply: supply },
      result.context,
    );
    return {
      data: result.getWrittenResources()[0].data as unknown as {
        unchecked: string[];
        uncheckedCount: number;
        partial: boolean;
      },
      report: result.getWrittenFiles()[0].text ?? "",
    };
  };

  const first = await run();
  assertEquals(asked.splice(0), ["@acme/alpha", "@acme/bravo", "@acme/zulu"]);
  assertEquals(first.data.unchecked, ["@acme/bravo", "@acme/zulu"]);
  assertEquals([first.data.partial, first.data.uncheckedCount], [true, 2]);
  assert(first.report.includes("Partial coverage"));
  assert(first.report.includes("2 extensions not checked"));

  failures = new Set(["zulu"]);
  const second = await run(first.data);
  assertEquals(asked.splice(0), ["@acme/bravo", "@acme/zulu", "@acme/alpha"]);
  assertEquals(second.data.unchecked, ["@acme/zulu"]);
  assertEquals([second.data.partial, second.data.uncheckedCount], [true, 1]);
  assert(second.report.includes("Partial coverage"));

  failures.clear();
  const third = await run(second.data);
  assertEquals(asked.splice(0), ["@acme/zulu", "@acme/alpha", "@acme/bravo"]);
  assertEquals(third.data.unchecked, []);
  assertEquals([third.data.partial, third.data.uncheckedCount], [false, 0]);
  assert(third.report.includes("Coverage complete"));

  registryFailures.add("@acme/zulu");
  const registryFailure = await run(third.data);
  assertEquals(asked.splice(0), ["@acme/alpha", "@acme/bravo", "@acme/zulu"]);
  assertEquals(registryFailure.data.unchecked, ["@acme/zulu"]);
  assertEquals([
    registryFailure.data.partial,
    registryFailure.data.uncheckedCount,
  ], [true, 1]);
  assert(
    registryFailure.report.includes(
      "@acme/zulu could not be read from the registry.",
    ),
  );
  assert(
    !registryFailure.report.includes("@acme/zulu: review rubric not checked"),
  );

  registryFailures.clear();
  const oldRecord = {
    takenAt: "2026-12-22T00:00:00Z",
    collectives: ["acme"],
    unreadable: ["@acme/zulu"],
    unchecked: registryFailure.data.unchecked,
    assessments: [],
  };
  const retried = await run(oldRecord);
  assertEquals(asked.splice(0), ["@acme/zulu", "@acme/alpha", "@acme/bravo"]);
  assertEquals(retried.data.unchecked, []);
  assertEquals([retried.data.partial, retried.data.uncheckedCount], [false, 0]);

  names = ["@acme/bravo", "@acme/alpha"];
  const departed = await run(registryFailure.data);
  assertEquals(asked.splice(0), ["@acme/alpha", "@acme/bravo"]);
  assertEquals(departed.data.unchecked, []);
  assertEquals([departed.data.partial, departed.data.uncheckedCount], [
    false,
    0,
  ]);
  assert(departed.report.includes("Coverage complete"));
});

Deno.test("the only commands Harvester runs are swamp and git, never gh or bd", async () => {
  const commands = new Set<string>();
  const sources = ["harvester.ts"];
  for await (const entry of Deno.readDir(new URL("./_lib/", import.meta.url))) {
    if (entry.name.endsWith(".ts") && !entry.name.endsWith("_test.ts")) {
      sources.push(`_lib/${entry.name}`);
    }
  }
  for (const source of sources) {
    const text = await Deno.readTextFile(new URL(source, import.meta.url));
    for (const run of text.matchAll(/Deno\.Command\(\s*([^,)]+)/g)) {
      commands.add(run[1].trim());
    }
  }
  assertEquals([...commands].sort(), ['"git"', '"swamp"']);
  assert(!model.methods.assessSupply.description.includes("Capture"));
  assert(model.methods.assessSupply.description.includes("GitHub issue"));
});

/** A fetch stub answering by URL, recording each call and whether it had a timeout. */
function stubFetch(routes: Record<string, () => Response>) {
  const calls: { url: string; signal: boolean }[] = [];
  const get = (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, signal: init?.signal instanceof AbortSignal });
    const route = routes[url];
    return Promise.resolve(route ? route() : new Response("", { status: 404 }));
  };
  return { get: get as typeof fetch, calls };
}

const API = "https://api.github.com/repos/acme/tool";
const RAW =
  "https://raw.githubusercontent.com/acme/tool/main/swamp-extension-review";
const listing = (files: { name: string; download_url: string }[]) => () =>
  Response.json(files);

Deno.test("GitHub reads time out, and an outage or rate limit is never a barrier", async () => {
  const outage = stubFetch({
    [`${API}`]: () => new Response("", { status: 503 }),
  });
  await assertRejects(
    () => githubReviews("acme", "tool", outage.get),
    Error,
    "503",
  );
  assert(outage.calls.every((c) => c.signal));

  const limited = stubFetch({
    [`${API}/contents/swamp-extension-review`]: listing([
      { name: "a.json", download_url: `${RAW}/a.json` },
    ]),
    [`${RAW}/a.json`]: () => new Response("", { status: 429 }),
  });
  await assertRejects(
    () => githubReviews("acme", "tool", limited.get),
    Error,
    "429",
  );
});

Deno.test("GitHub review files come only from raw.githubusercontent.com and are size-capped", async () => {
  const big = "x".repeat(1_100_000);
  const s = stubFetch({
    [`${API}/contents/swamp-extension-review`]: listing([
      { name: "a.json", download_url: `${RAW}/a.json` },
      { name: "big.json", download_url: `${RAW}/big.json` },
    ]),
    [`${RAW}/a.json`]: () => new Response('{"version":"1"}'),
    [`${RAW}/big.json`]: () => new Response(big),
  });
  assertEquals(await githubReviews("acme", "tool", s.get), [
    { name: "a.json", text: '{"version":"1"}' },
    { name: "big.json", text: null },
  ]);
  // A file elsewhere is never fetched, and is reported as not a valid rubric.
  const elsewhere = stubFetch({
    [`${API}/contents/swamp-extension-review`]: listing([
      { name: "a.json", download_url: "http://169.254.169.254/a.json" },
    ]),
  });
  assertEquals(await githubReviews("acme", "tool", elsewhere.get), [
    { name: "a.json", text: null },
  ]);
  assert(!elsewhere.calls.some((c) => c.url.startsWith("http://169")));
  // swamp-extension-review is a file, not a folder.
  const file = stubFetch({
    [`${API}/contents/swamp-extension-review`]: () =>
      Response.json({ name: "swamp-extension-review", type: "file" }),
  });
  assertEquals(await githubReviews("acme", "tool", file.get), [
    { name: "swamp-extension-review", text: null },
  ]);
});

Deno.test("assessSupply reports a broken review file as a barrier", async () => {
  const supply: SupplySource = {
    info: (name) =>
      Promise.resolve({
        name,
        latestVersion: "1.0.0",
        labels: ["x"],
        license: "MIT",
        repository: "https://github.com/acme/tool",
        repositoryVerified: true,
        score: { percentage: 100 },
        pullCount: 3,
        updatedAt: "2026-11-20T00:00:00Z",
      }),
    reviews: () => Promise.resolve([{ name: "r.json", text: "{oops" }]),
  };
  const reg: RegistryPort = {
    ...registry(),
    list: () => Promise.resolve(["@acme/tool"]),
  };
  const { context, getWrittenResources } = createModelTestContext();
  await model.methods.assessSupply.execute(
    { _registry: reg, _supply: supply },
    context,
  );
  const data = getWrittenResources()[0].data as unknown as {
    assessments: { barriers: { key: string }[] }[];
    unchecked: string[];
  };
  assertEquals(data.unchecked, []);
  assertEquals(data.assessments[0].barriers.map((b) => b.key), [
    "review-unreadable",
  ]);
});

/** A Capture stub that answers with `matches` and records each requester added. */
function captureStub(matches: CaptureMatch[] | Error, addFails = false) {
  const added: { id: string; name: string; sourceRef: string; note: string }[] =
    [];
  const port: CapturePort = {
    similar: () =>
      matches instanceof Error
        ? Promise.reject(matches)
        : Promise.resolve(matches),
    addRequester: (id, r) => {
      if (addFails) return Promise.reject(new Error("add_requester refused"));
      added.push({ id, ...r });
      return Promise.resolve();
    },
  };
  return { port, added };
}

const secretsCall = {
  calls: {
    "secrets-in-history": openCall(
      {},
      "secrets-in-history",
      "Find secrets committed anywhere in git history",
      "Payments platform",
    ),
  },
};

const match = (score: number): CaptureMatch => ({
  id: "req-9",
  number: 9,
  title: "Scan git history for leaked secrets",
  status: "draft",
  score,
  askedBy: 2,
});

async function checkCapture(
  matches: CaptureMatch[] | Error,
  minScore = 0.8,
  { previous = null, addFails = false }: {
    previous?: CaptureCheck | null;
    addFails?: boolean;
  } = {},
) {
  const call = {
    ...secretsCall.calls["secrets-in-history"],
    capture: previous,
  };
  const { context, getWrittenResources } = createModelTestContext({
    storedResources: {
      candidates: { candidates: {}, calls: { "secrets-in-history": call } },
    },
  });
  const stub = captureStub(matches, addFails);
  const warns: string[] = [];
  await model.methods.checkCapture.execute({
    call: "secrets-in-history",
    capture: "capture",
    as: "",
    minScore,
    _capture: stub.port,
  }, {
    ...context,
    logger: { ...context.logger, warn: (m: string) => warns.push(m) },
  });
  const w = getWrittenResources()[0] as unknown as {
    data: { calls: Record<string, { capture: CaptureCheck }> };
  };
  return {
    added: stub.added,
    check: w.data.calls["secrets-in-history"].capture,
    warns,
  };
}

Deno.test("checkCapture adds the call's platform to a request that already asks for its need", async () => {
  const { added, check } = await checkCapture([match(0.8), {
    ...match(0.6),
    id: "req-3",
  }]);
  assertEquals(added, [{
    id: "req-9",
    name: "Payments platform",
    sourceRef: "harvester:secrets-in-history",
    note: "Find secrets committed anywhere in git history",
  }]);
  assertEquals([check.outcome, check.request?.number], ["added", 9]);
});

Deno.test("read-only checkCapture reports close matches without any requester write", async () => {
  const failed: CaptureCheck = {
    checkedAt: "2026-12-18T10:00:00.000Z",
    outcome: "failed",
    request: match(0.9),
    error: "previous add timed out",
  };
  const added: CaptureCheck = {
    ...failed,
    outcome: "added",
    error: "Capture couldn't be asked: timed out",
  };
  for (const previous of [null, failed, added]) {
    const call = {
      ...secretsCall.calls["secrets-in-history"],
      capture: previous,
    };
    const { context, getWrittenResources } = createModelTestContext({
      storedResources: {
        candidates: { candidates: {}, calls: { "secrets-in-history": call } },
      },
    });
    const methods: string[] = [];
    const args = model.methods.checkCapture.arguments.parse({
      call: "secrets-in-history",
      readOnly: true,
      _exec: (argv: string[]) => {
        methods.push(argv[3]);
        if (argv[3] !== "find_similar") {
          return Promise.reject(new Error("requester writes are forbidden"));
        }
        return Promise.resolve({
          success: true,
          stdout: new TextEncoder().encode(JSON.stringify({
            dataArtifacts: [{
              name: "similar-latest",
              attributes: {
                format: "puddleworks.dev/capture-similar/v1",
                matches: [match(0.9)],
              },
            }],
          })),
          stderr: new Uint8Array(),
        });
      },
    });
    await model.methods.checkCapture.execute(args, context);
    assertEquals(methods, ["find_similar"]);
    const data = getWrittenResources()[0].data as unknown as {
      calls: Record<string, { capture: CaptureCheck }>;
    };
    const check = data.calls["secrets-in-history"].capture;
    assertEquals(check.request?.id, "req-9");
    assertEquals(check.outcome, previous?.outcome ?? "possible");
    assertEquals(
      reportOf(check).includes("is one of its requesters"),
      previous?.outcome === "added",
    );
    if (previous?.outcome === "failed") {
      assertEquals(check.error, previous.error);
    }
    if (previous?.outcome === "added") {
      assertEquals(check.error, null);
      assert(!reportOf(check).includes("Last check:"));
    }
  }
});

Deno.test("checkCapture only records a match below minScore, and adds nobody", async () => {
  const { added, check } = await checkCapture([match(0.79)]);
  assertEquals(added, []);
  assertEquals([check.outcome, check.request?.score], ["possible", 0.79]);
  const none = await checkCapture([]);
  assertEquals([none.added, none.check.outcome], [[], "none"]);
});

Deno.test("checkCapture records a Capture it couldn't ask, and keeps the call", async () => {
  const { added, check } = await checkCapture(new Error("model_not_found"));
  assertEquals(added, []);
  assertEquals(check.outcome, "failed");
  assert(check.error?.includes("model_not_found"));
});

Deno.test("checkCapture refuses a closed call, and a behavior name that isn't one", async () => {
  const closed = closeCall(
    secretsCall.calls["secrets-in-history"],
    "Met by @acme/scan",
  );
  const { context } = createModelTestContext({
    storedResources: {
      candidates: { candidates: {}, calls: { "secrets-in-history": closed } },
    },
  });
  await assertRejects(
    () =>
      model.methods.checkCapture.execute({
        call: "secrets-in-history",
        capture: "capture",
        as: "",
        minScore: 0.8,
      }, context),
    Error,
    "is closed",
  );
  assertThrows(
    () => swampCapture("capture; rm -rf /", ""),
    Error,
    "not a behavior name",
  );
});

Deno.test("the report says where each checked call stands in Capture", () => {
  const call = secretsCall.calls["secrets-in-history"];
  const at = "2026-12-18T09:00:00.000Z";
  const md = renderReport([], at, [
    {
      ...call,
      id: "a",
      capture: {
        checkedAt: at,
        outcome: "added",
        request: match(1),
        error: null,
      },
    },
    {
      ...call,
      id: "b",
      capture: {
        checkedAt: at,
        outcome: "possible",
        request: match(0.6),
        error: null,
      },
    },
    {
      ...call,
      id: "c",
      capture: { checkedAt: at, outcome: "none", request: null, error: null },
    },
  ]);
  assert(
    md.includes(
      'In Capture as #9 "Scan git history for leaked secrets" (draft): Payments platform is one of its requesters.',
    ),
  );
  assert(md.includes("Possibly in Capture as #9"));
  assert(md.includes("score 0.6: a person decides."));
  assert(
    md.includes("Not in Capture yet: a person decides whether to log it."),
  );
});

const addedTo9: CaptureCheck = {
  checkedAt: "2026-12-18T10:00:00.000Z",
  outcome: "added",
  request: match(0.8),
  error: null,
};

Deno.test("checkCapture rerun: a call added to one request is never added to another that now scores higher", async () => {
  const { added, check } = await checkCapture(
    [{ ...match(0.95), id: "req-12", number: 12 }, {
      ...match(0.8),
      askedBy: 3,
    }],
    0.8,
    { previous: addedTo9 },
  );
  assertEquals(added, []);
  assertEquals(
    [check.outcome, check.request?.id, check.request?.askedBy],
    ["added", "req-9", 3],
  );
  // Capture no longer lists req-9 at all: the link stays as it was.
  const gone = await checkCapture(
    [{ ...match(0.95), id: "req-12", number: 12 }],
    0.8,
    { previous: addedTo9 },
  );
  assertEquals([gone.added, gone.check.request?.id], [[], "req-9"]);
});

const reportOf = (check: CaptureCheck) =>
  renderReport([], "2026-12-18T12:00:00.000Z", [{
    ...secretsCall.calls["secrets-in-history"],
    capture: check,
  }]);

Deno.test("checkCapture rerun: a Capture it can't ask keeps the request the call was added to, and says why", async () => {
  const { added, check, warns } = await checkCapture(
    new Error("timed out"),
    0.8,
    { previous: addedTo9 },
  );
  assertEquals(added, []);
  assertEquals(check, {
    ...addedTo9,
    error: "Capture couldn't be asked: timed out",
  });
  assertEquals(warns.length, 1);
  assert(
    reportOf(check).includes(
      "is one of its requesters. Last check: Capture couldn't be asked: timed out",
    ),
  );
});

Deno.test("checkCapture rerun: a request Capture no longer lists, such as one closed as a duplicate, keeps the call and its last-seen facts", async () => {
  const { added, check, warns } = await checkCapture(
    [{ ...match(1), id: "req-12", number: 12 }],
    0.8,
    { previous: addedTo9 },
  );
  assertEquals(added, []);
  // The same request and checkedAt as when it was last seen, with why.
  assertEquals({ ...check, error: null }, addedTo9);
  assert(check.error?.startsWith("Capture no longer lists this request"));
  assertEquals(warns.length, 1);
});

Deno.test("checkCapture records a failed add_requester with its request, and the next run tries that request only", async () => {
  const { check } = await checkCapture([match(0.9)], 0.8, { addFails: true });
  assertEquals([check.outcome, check.request?.id], ["failed", "req-9"]);
  assert(check.error?.includes("add_requester refused"));
  assert(
    reportOf(check).includes(
      'Adding Payments platform to #9 "Scan git history for leaked secrets" (draft) in Capture isn\'t confirmed: add_requester refused',
    ),
  );
  // Capture may have saved it: a rerun goes back to req-9, even with a
  // better match, and never to req-12.
  const rerun = await checkCapture(
    [{ ...match(0.95), id: "req-12", number: 12 }, match(0.9)],
    0.8,
    { previous: { ...check, checkedAt: "2026-12-18T10:00:00.000Z" } },
  );
  assertEquals(rerun.added.map((a) => a.id), ["req-9"]);
  assertEquals([rerun.check.outcome, rerun.check.request?.id], [
    "added",
    "req-9",
  ]);
  assert(rerun.check.checkedAt !== "2026-12-18T10:00:00.000Z");
  assertEquals(rerun.check.error, null);
  // Asking Capture fails: still req-9, still to try.
  const down = await checkCapture(new Error("timed out"), 0.8, {
    previous: check,
  });
  assertEquals([down.added, down.check.outcome, down.check.request?.id], [
    [],
    "failed",
    "req-9",
  ]);
});

Deno.test("checkCapture never retries a failed add on a request Capture no longer lists, and adds the call nowhere else", async () => {
  const failedOn9: CaptureCheck = {
    checkedAt: "2026-12-18T10:00:00.000Z",
    outcome: "failed",
    request: match(0.9),
    error: "timed out",
  };
  // req-9 was closed as a duplicate of req-12: Capture would refuse it.
  const { added, check, warns } = await checkCapture(
    [{ ...match(1), id: "req-12", number: 12 }],
    0.8,
    { previous: failedOn9 },
  );
  assertEquals(added, []);
  assertEquals([check.outcome, check.request?.id], ["failed", "req-9"]);
  assert(check.checkedAt !== failedOn9.checkedAt);
  assert(check.error?.includes("isn't tried again; a person decides"));
  assertEquals(warns.length, 1);
  const again = await checkCapture(
    [{ ...match(1), id: "req-12", number: 12 }],
    0.8,
    { previous: check },
  );
  assertEquals([again.added, again.check.request?.id], [[], "req-9"]);
});

Deno.test("checkCapture treats an added record with no request as never added", async () => {
  const { added, check } = await checkCapture([match(0.9)], 0.8, {
    previous: { ...addedTo9, request: null },
  });
  assertEquals(added.map((a) => a.id), ["req-9"]);
  assertEquals(check.outcome, "added");
});

Deno.test("checkCapture rerun after a possible match judges afresh", async () => {
  const possible: CaptureCheck = {
    ...addedTo9,
    outcome: "possible",
    request: match(0.6),
  };
  const { added } = await checkCapture(
    [{ ...match(0.9), id: "req-12", number: 12 }],
    0.8,
    { previous: possible },
  );
  assertEquals(added.map((a) => a.id), ["req-12"]);
});

Deno.test("checkCapture runs Capture in the swamp repository, and refuses a Capture name that isn't one before writing anything", async () => {
  const { context, getWrittenResources } = createModelTestContext({
    storedResources: { candidates: { candidates: {}, ...secretsCall } },
  });
  const cwds: (string | undefined)[] = [];
  await model.methods.checkCapture.execute({
    call: "secrets-in-history",
    capture: "capture",
    as: "",
    minScore: 0.8,
    _exec: (_args: string[], cwd?: string) => {
      cwds.push(cwd);
      return Promise.resolve({
        success: true,
        stdout: new TextEncoder().encode(JSON.stringify({
          dataArtifacts: [{
            name: "similar-latest",
            attributes: {
              format: "puddleworks.dev/capture-similar/v1",
              matches: [],
            },
          }],
        })),
        stderr: new Uint8Array(),
      });
    },
  }, { ...context, repoDir: "/work/desk" });
  assertEquals(cwds, ["/work/desk"]);
  const written = getWrittenResources().length;
  await assertRejects(
    () =>
      model.methods.checkCapture.execute({
        call: "secrets-in-history",
        capture: "a b",
        as: "",
        minScore: 0.8,
      }, context),
    Error,
    "not a behavior name",
  );
  assertEquals(getWrittenResources().length, written);
});

Deno.test("swampCapture runs swamp behavior run with JSON inputs in the repository, and reads similar-latest", async () => {
  const runs: { args: string[]; cwd?: string }[] = [];
  const enc = new TextEncoder();
  const exec = (args: string[], cwd?: string) => {
    runs.push({ args, cwd });
    const out = args[3] === "find_similar"
      ? {
        dataArtifacts: [{ name: "other", attributes: {} }, {
          name: "similar-latest",
          attributes: {
            format: "puddleworks.dev/capture-similar/v1",
            text: "x",
            sourceRef: "harvester:c",
            matches: [match(0.8)],
            searchedAt: "2026-12-18T10:00:00.000Z",
          },
        }],
      }
      : {};
    return Promise.resolve({
      success: true,
      stdout: enc.encode(JSON.stringify(out)),
      stderr: new Uint8Array(),
    });
  };
  const port = swampCapture("capture", "bea@example.com", {
    cwd: "/repo",
    exec,
  });
  assertEquals(await port.similar("Scan history", "harvester:c"), [match(0.8)]);
  await port.addRequester("req-9", {
    name: "Payments",
    sourceRef: "harvester:c",
    note: "n",
  });
  assertEquals(runs, [{
    args: [
      "behavior",
      "run",
      "capture",
      "find_similar",
      "--input",
      JSON.stringify({
        text: "Scan history",
        sourceRef: "harvester:c",
        max: 3,
        as: "bea@example.com",
      }),
      "--literal-inputs",
      "--json",
    ],
    cwd: "/repo",
  }, {
    args: [
      "behavior",
      "run",
      "capture",
      "add_requester",
      "--input",
      JSON.stringify({
        id: "req-9",
        name: "Payments",
        sourceRef: "harvester:c",
        note: "n",
        as: "bea@example.com",
      }),
      "--literal-inputs",
      "--json",
    ],
    cwd: "/repo",
  }]);
  const failing = swampCapture("capture", "", {
    exec: () =>
      Promise.resolve({
        success: false,
        stdout: new Uint8Array(),
        stderr: enc.encode("model_not_found"),
      }),
  });
  await assertRejects(
    () => failing.similar("x", "harvester:c"),
    Error,
    "Capture's find_similar failed: model_not_found",
  );
});

/** A score source with one scored checkout, recording what it was asked. */
function scoreSource(info: Record<string, unknown> | null) {
  const asked: unknown[] = [];
  const source: ScoreSource = {
    info: (extension) => {
      asked.push(extension);
      return Promise.resolve(info);
    },
    local: (extension, repository, root) => {
      asked.push([extension, repository, root]);
      return Promise.resolve({
        kind: "missing",
        reason: `looked in ${root}/tool, which doesn't exist.`,
      });
    },
  };
  return { source, asked };
}

const entry = {
  name: "@acme/tool",
  latestVersion: "2026.01.02.1",
  repository: "https://github.com/acme/tool",
  repositoryVerified: true,
  score: { percentage: 87, grade: "B" },
};

Deno.test("reviewScore writes the score resource and nothing else", async () => {
  for (const extension of ["acme/tool", "@acme/tool"]) {
    const { source, asked } = scoreSource(entry);
    const { context, getWrittenResources, getWrittenFiles } =
      createModelTestContext({ globalArgs: { checkoutsDir: "/src" } });
    await model.methods.reviewScore.execute(
      { extension, _score: source },
      context,
    );
    assertEquals(asked, [
      "@acme/tool",
      ["@acme/tool", "https://github.com/acme/tool", "/src"],
    ]);
    assertEquals(getWrittenFiles(), []);
    const written = getWrittenResources();
    assertEquals(written.map((w) => [w.specName, w.name]), [[
      "score",
      "score",
    ]]);
    const data = written[0].data as Record<string, unknown>;
    assertEquals(data.items, [
      { text: "@acme/tool: the registry gives it 87% (B) for 2026.01.02.1." },
      {
        text:
          "No source checkout to score: looked in /src/tool, which doesn't exist.",
      },
    ]);
  }
});

Deno.test("reviewScore looks for no checkout of an extension the registry doesn't have", async () => {
  const { source, asked } = scoreSource(null);
  const { context, getWrittenResources } = createModelTestContext();
  await model.methods.reviewScore.execute(
    { extension: "acme/none", _score: source },
    context,
  );
  assertEquals(asked, ["@acme/none"]);
  assertEquals(
    (getWrittenResources()[0].data as { items: unknown }).items,
    [{ text: "@acme/none is not in the registry." }],
  );
});

Deno.test("reviewScore refuses a name that isn't one, and a checkoutsDir that isn't a full path", () => {
  const takes = model.methods.reviewScore.arguments;
  for (
    const extension of ["tool", "--json", "@-a/b", "a/b c", "a/../b", "a/"]
  ) {
    assertThrows(() => takes.parse({ extension }), Error, "", extension);
  }
  assertEquals(model.globalArguments.parse({}).checkoutsDir, "~/dev");
  for (const checkoutsDir of ["dev", "../x", "~other/x", ""]) {
    assertThrows(() => model.globalArguments.parse({ checkoutsDir }));
  }
  assertEquals(
    model.globalArguments.parse({ checkoutsDir: "~" }).checkoutsDir,
    "~",
  );
});
