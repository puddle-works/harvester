/**
 * Readers for the two demand contracts Harvester takes in: Capture's
 * `capture-request-list/v1` and Dredge's `dredge-candidates/v1`. Each keeps
 * only the fields Harvester uses and refuses any other format.
 *
 * @module
 */

export interface CaptureItem {
  id: string;
  number: number | null;
  title: string;
  status: string;
}

/** Read a `puddleworks.dev/capture-request-list/v1`. */
export function parseCaptureList(
  raw: unknown,
): { items: CaptureItem[]; truncated: boolean } {
  const doc = raw as Record<string, unknown> | null | undefined;
  if (doc?.format !== "puddleworks.dev/capture-request-list/v1") {
    throw new Error(
      `Capture gave ${
        typeof doc?.format === "string" ? doc.format : "no format"
      }, not puddleworks.dev/capture-request-list/v1.`,
    );
  }
  if (!Array.isArray(doc.items)) {
    throw new Error("Capture's list has no items.");
  }
  const items = doc.items.map((i, n) => {
    const item = i as Record<string, unknown>;
    if (
      typeof item?.id !== "string" || typeof item.title !== "string" ||
      typeof item.status !== "string"
    ) throw new Error(`Capture's item ${n} lacks id, title or status.`);
    return {
      id: item.id,
      number: typeof item.number === "number" ? item.number : null,
      title: item.title,
      status: item.status,
    };
  });
  return { items, truncated: doc.truncated === true };
}

export interface DredgeCandidate {
  key: string;
  title: string;
  summary: string;
  threadCount: number;
  scores: { swampability: number; fun: number; enterprisiness: number };
}

/** JSON with every object's keys sorted and no spaces (Dredge's checksum). */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${
      entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")
    }}`;
  }
  return JSON.stringify(value);
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Read a `puddleworks.dev/dredge-candidates/v1` document. Its count and
 * checksum must match the candidates, as Dredge's own receiver requires.
 */
export async function parseDredge(
  text: string,
): Promise<{ candidates: DredgeCandidate[] }> {
  const doc = JSON.parse(text) as Record<string, unknown>;
  if (doc?.format !== "puddleworks.dev/dredge-candidates/v1") {
    throw new Error("Not a puddleworks.dev/dredge-candidates/v1 document.");
  }
  if (!Array.isArray(doc.candidates) || doc.candidates.length === 0) {
    throw new Error("The document has no candidates.");
  }
  if (doc.count !== doc.candidates.length) {
    throw new Error(
      `The document says ${doc.count} candidates but holds ${doc.candidates.length}.`,
    );
  }
  if (doc.sha256 !== await sha256(canonical(doc.candidates))) {
    throw new Error("The candidates don't match the document's checksum.");
  }
  return {
    candidates: doc.candidates.map((c, n) => {
      const x = c as Record<string, unknown>;
      const scores = x.scores as Record<string, unknown> | undefined;
      if (
        typeof x.key !== "string" || typeof x.title !== "string" ||
        typeof scores?.swampability !== "number"
      ) throw new Error(`Candidate ${n} lacks key, title or scores.`);
      return {
        key: x.key,
        title: x.title,
        summary: typeof x.summary === "string" ? x.summary : "",
        threadCount: typeof x.threadCount === "number" ? x.threadCount : 1,
        scores: {
          swampability: scores.swampability,
          fun: typeof scores.fun === "number" ? scores.fun : 0,
          enterprisiness: typeof scores.enterprisiness === "number"
            ? scores.enterprisiness
            : 0,
        },
      };
    }),
  };
}
