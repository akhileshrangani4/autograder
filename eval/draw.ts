import { join } from "node:path";
import { PROBLEMS, VARIANTS } from "./problems.ts";

// A throwaway page for drawing the test answers by hand. Run with `bun run eval:draw`.

export type SampleLabel = {
  readonly file: string;
  readonly problemId: string;
  readonly variant: string;
  /** For each rubric criterion id, whether this drawing really meets it. */
  readonly met: Readonly<Record<string, boolean>>;
};

type SavedSample = {
  readonly problemId: string;
  readonly variant: string;
  readonly met: Readonly<Record<string, boolean>>;
  readonly png: string;
};

const SAMPLES_DIR = join(import.meta.dir, "samples");
const LABELS_PATH = join(SAMPLES_DIR, "labels.json");
const PNG_PREFIX = "data:image/png;base64,";
const PORT = 4747;

export async function readLabels(): Promise<SampleLabel[]> {
  const file = Bun.file(LABELS_PATH);
  if (!(await file.exists())) return [];
  return file.json();
}

function parseSample(body: unknown): SavedSample | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const { problemId, variant, met, png } = body as Record<string, unknown>;
  if (typeof problemId !== "string" || typeof variant !== "string") return undefined;
  if (typeof png !== "string" || !png.startsWith(PNG_PREFIX)) return undefined;
  if (typeof met !== "object" || met === null) return undefined;
  if (!PROBLEMS.some((problem) => problem.id === problemId)) return undefined;
  if (!VARIANTS.some((known) => known.id === variant)) return undefined;
  const flags: Record<string, boolean> = {};
  for (const [id, value] of Object.entries(met)) flags[id] = value === true;
  return { problemId, variant, met: flags, png };
}

async function saveSample(body: unknown): Promise<Response> {
  const sample = parseSample(body);
  if (sample === undefined) {
    return Response.json({ error: "unknown problem, variant or image format" }, { status: 400 });
  }

  const file = `${sample.problemId}-${sample.variant}.png`;
  await Bun.write(
    join(SAMPLES_DIR, file),
    Buffer.from(sample.png.slice(PNG_PREFIX.length), "base64"),
  );

  const others = (await readLabels()).filter((label) => label.file !== file);
  const label: SampleLabel = {
    file,
    problemId: sample.problemId,
    variant: sample.variant,
    met: sample.met,
  };
  const labels = [...others, label].sort((a, b) => a.file.localeCompare(b.file));
  await Bun.write(LABELS_PATH, `${JSON.stringify(labels, null, 2)}\n`);
  return Response.json({ saved: file });
}

if (import.meta.main) {
  Bun.serve({
    port: PORT,
    routes: {
      "/": () => new Response(Bun.file(join(import.meta.dir, "draw.html"))),
      "/api/state": async () =>
        Response.json({ problems: PROBLEMS, variants: VARIANTS, labels: await readLabels() }),
      "/api/sample": { POST: async (request) => saveSample(await request.json()) },
    },
  });
  process.stdout.write(`Draw the test answers at http://localhost:${PORT}\n`);
}
