/**
 * The demand report: what reconciliation found, as markdown a person reads.
 *
 * @module
 */
import type { Candidate, Ledger, Need, Reconciliation } from "./reconcile.ts";

const ACTION: Record<string, string> = {
  reuse: "Reuse",
  compose: "Compose",
  adapt: "Adapt",
  build: "Build",
  defer: "Defer",
};

/** Keep text on one table cell: no pipes or line breaks. */
const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\s+/g, " ");

function candidateLine(c: Candidate): string {
  const covered = c.covered.map((e) =>
    `${e.criterion} (${
      e.matched.map((m) => `"${m.term}" in ${m.field}`).join(", ")
    })`
  ).join("; ");
  const parts = [
    `**${c.capability}**${c.version ? ` ${c.version}` : ""}: ${
      Math.round(c.coverage * 100)
    }%, ${c.fit} fit`,
    `covers ${covered}`,
  ];
  if (c.missing.length > 0) parts.push(`missing ${c.missing.join(", ")}`);
  parts.push(
    `${c.availability}, ${
      c.authorisation === "licensed" ? "licensed" : "no licence"
    }, ${c.readiness}`,
  );
  return `- ${parts.join("; ")}`;
}

function needSection(need: Need): string[] {
  const a = need.assessment;
  const askers = need.sources.map((s) =>
    `${s.by} (${s.kind}${s.ref ? `, ${s.ref}` : ""}${
      s.count > 1 ? `, seen ${s.count} times` : ""
    })`
  );
  const out = [
    `### ${need.statement}`,
    "",
    `Need \`${need.id}\`. Criteria: ${need.criteria.join(", ")}. Asked by ${
      askers.join("; ")
    }.`,
    "",
  ];
  if (!a) return [...out, "Not assessed yet.", ""];
  out.push(
    `**${ACTION[a.recommendation.action]}.** ${a.recommendation.reason}`,
    "",
  );
  if (a.candidates.length > 0) {
    out.push("Evidence:", "", ...a.candidates.map(candidateLine), "");
  } else out.push("No capability in the catalogue meets any criterion.", "");
  if (a.draft) {
    out.push(
      "<details><summary>Capture work request draft</summary>",
      "",
      "```json",
      JSON.stringify(a.draft, null, 2),
      "```",
      "",
      "</details>",
      "",
    );
  }
  return out;
}

/** Render a reconciliation and the ledger it came from. */
export function renderDemand(result: Reconciliation, ledger: Ledger): string {
  const needs = Object.values(ledger.needs).sort((a, b) =>
    a.id.localeCompare(b.id)
  );
  const open = needs.filter((n) => n.status === "open");
  const lines = [
    "# Harvester demand and supply",
    "",
    `Reconciled ${result.at}. ${open.length} open ${
      open.length === 1 ? "need" : "needs"
    }, ${result.catalogue.capabilities} capabilities in the catalogue (${result.catalogue.available} available).`,
    "",
    "Harvester recommends; a person decides. It installs, logs and contacts nothing.",
    "",
  ];

  lines.push("## Newly satisfiable", "");
  if (result.newlySatisfiable.length === 0) lines.push("None this run.", "");
  for (
    const n of result.notifications.filter((n) =>
      n.change === "newly-satisfiable"
    )
  ) {
    lines.push(
      `- **${ledger.needs[n.need].statement}** (\`${n.need}\`): ${
        ACTION[n.action]
      } ${n.capabilities.join(" + ")}. Tell ${
        [...new Set(n.notify.map((p) => p.by))].join(", ")
      }.`,
    );
  }
  if (result.newlySatisfiable.length > 0) lines.push("");

  if (result.regressed.length > 0) {
    lines.push("## Regressed", "");
    for (
      const n of result.notifications.filter((n) => n.change === "regressed")
    ) {
      lines.push(
        `- **${ledger.needs[n.need].statement}** (\`${n.need}\`): ${n.reason}`,
      );
    }
    lines.push("");
  }

  lines.push(
    "## Recommendations",
    "",
    "| Need | Demand | Recommendation | Coverage | Change |",
    "| ---- | ------ | -------------- | -------- | ------ |",
  );
  for (const s of result.needs.filter((s) => s.status === "open")) {
    lines.push(
      `| ${cell(s.statement)} | ${s.demand.score} | ${
        s.action ? ACTION[s.action] : "—"
      }${
        s.capabilities.length ? ` ${cell(s.capabilities.join(" + "))}` : ""
      } | ${Math.round(s.coverage * 100)}% | ${s.change ?? "—"} |`,
    );
  }
  lines.push("");

  lines.push("## Development opportunities", "");
  if (result.opportunities.length === 0) {
    lines.push("Nothing needs adapting or building.", "");
  } else {
    lines.push(
      "Ranked by demand × (1 + needs sharing the gap) ÷ effort (adapt 1, build 2).",
      "",
      "| Rank | Need | Do | Missing | Demand | Shared with | Priority |",
      "| ---- | ---- | -- | ------- | ------ | ----------- | -------- |",
      ...result.opportunities.map((o, i) =>
        `| ${i + 1} | ${cell(o.statement)} | ${
          o.action === "adapt" ? `Adapt ${cell(o.capability ?? "")}` : "Build"
        } | ${cell(o.missing.join(", "))} | ${o.demand} | ${
          o.sharedWith.length ? cell(o.sharedWith.join(", ")) : "—"
        } | ${o.priority} |`
      ),
      "",
    );
  }

  if (result.underused.length > 0 || result.widelyUseful.length > 0) {
    lines.push("## Ecosystem", "");
    for (const u of result.underused) {
      lines.push(
        `- ${u.capability} meets ${
          u.needs.join(", ")
        } but isn't installed here.`,
      );
    }
    for (const w of result.widelyUseful) {
      lines.push(
        `- ${w.capability} is a candidate for ${w.needs.length} needs: ${
          w.needs.join(", ")
        }.`,
      );
    }
    lines.push("");
  }

  lines.push("## Needs", "");
  for (const need of open) lines.push(...needSection(need));
  const closed = needs.filter((n) => n.status !== "open");
  if (closed.length > 0) {
    lines.push("## Decided", "");
    for (const n of closed) {
      const d = n.decisions.at(-1);
      lines.push(
        `- **${n.statement}** (\`${n.id}\`): ${n.status}${
          d?.capability ? ` by ${d.capability}` : ""
        }${d ? `, ${d.by}: ${d.note}` : ""}`,
      );
    }
    lines.push("");
  }

  lines.push("## Supply changes since the last run", "");
  if (result.events.length === 0) lines.push("None.", "");
  else {
    for (const e of result.events) {
      lines.push(
        `- ${e.at.slice(0, 10)} ${e.capability}: ${e.change}. ${e.detail}`,
      );
    }
    lines.push("");
  }
  return lines.join("\n");
}
