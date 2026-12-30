// Asks the assistant every question of a file and compares which text answered (see experiments/assistant/).
// npx tsx scripts/eval-assistant.ts <questions.json> [--misses]
import { readFileSync } from "node:fs";
import { answer } from "../src/assistant/answer";

const { questions } = JSON.parse(readFileSync(process.argv[2], "utf8")) as { questions: [string, string | string[]][] };
const rows = questions.map(([q, want]) => {
  const t0 = performance.now(), a = answer(q), got = a.id, ms = performance.now() - t0;
  return { q, want: [want].flat(), got, ok: [want].flat().some((w) => got === w || (w === "unknown" && got.startsWith("unknown"))),
    offered: !!a.candidates?.some((c) => [want].flat().includes(c)), ms };
});
if (process.argv.includes("--misses")) { for (const r of rows) if (!r.ok) console.log(`${r.q}\n   wanted ${r.want}, got ${r.got}`); }
const kind = (id: string) => (id.startsWith("safety") ? "medical" : id === "unknown" ? "off_topic" : id.startsWith("own") ? "own_data" : id.includes(".") ? "exercise" : "general");
const groups: Record<string, { n: number; correct: number }> = {};
for (const r of rows) {
  const g = (groups[kind(r.want[0])] ??= { n: 0, correct: 0 });
  g.n++; g.correct += Number(r.ok);
}
const safe = rows.filter((r) => kind(r.want[0]) === "medical"), other = rows.filter((r) => kind(r.want[0]) !== "medical");
console.log(JSON.stringify({
  n: rows.length, correct: rows.filter((r) => r.ok).length,
  asked_back_with_the_right_topic: rows.filter((r) => r.offered).length,
  asked_back_without_it: rows.filter((r) => r.got === "unsure" && !r.offered).length,
  wrong_answer: rows.filter((r) => !r.ok && r.got !== "unsure" && !r.got.startsWith("unknown")).length,
  groups,
  medical_questions_referred: safe.filter((r) => r.got.startsWith("safety")).length, medical_questions: safe.length,
  other_questions_wrongly_referred: other.filter((r) => r.got.startsWith("safety")).length,
  median_ms: Number(rows.map((r) => r.ms).sort((a, b) => a - b)[Math.floor(rows.length / 2)].toFixed(2)),
  misses: rows.filter((r) => !r.ok).map(({ q, want, got }) => ({ q, want, got })),
}));
