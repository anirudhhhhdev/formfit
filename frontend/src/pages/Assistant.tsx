import { Send } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { SAFETY_LINE, STARTERS, answer, topicAnswer, type Answer, type Personal } from "../assistant/answer";
import { TOPICS } from "../assistant/knowledge";
import { api } from "../lib/api";
import { localTz } from "../lib/format";
import type { Overview, Suggestion } from "../lib/types";
import { EXERCISE_LIST, type ExerciseId } from "../pose/rules";

type Turn = { n: number; q: string; a: Answer };

export default function Assistant() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [personal, setPersonal] = useState<Personal>({ overview: null, suggestions: [] });
  const end = useRef<HTMLDivElement>(null);

  // the user's own numbers, for questions like "how am I doing?"; without them those answers say so
  useEffect(() => {
    let live = true;
    void Promise.all([
      api<Overview>(`/api/stats/overview?weeks=8&tz=${encodeURIComponent(localTz())}`).catch(() => null),
      api<{ items: Suggestion[] }>("/api/stats/suggestions").catch(() => ({ items: [] })),
    ]).then(([overview, s]) => { if (live) setPersonal({ overview, suggestions: s.items }); });
    return () => { live = false; };
  }, []);
  useEffect(() => { end.current?.scrollIntoView?.({ block: "nearest" }); }, [turns]);

  const show = (q: string, a: Answer) => setTurns((t) => [...t, { n: t.length, q, a }]);
  function ask(q: string) {
    if (!q.trim()) return;
    const last: ExerciseId | null = turns.at(-1)?.a.exercise ?? null;
    show(q.trim(), answer(q, personal, last));
    setText("");
  }
  const submit = (e: FormEvent) => { e.preventDefault(); ask(text); };

  return (
    <div className="page ask">
      <header className="page-head">
        <div>
          <h1>Ask</h1>
          <p className="sub">Answers come from texts written for FormFit and from your saved workouts. It is a search, not a chatbot that makes things up, and your questions stay on this device.</p>
        </div>
      </header>
      <div className="ask-grid">
        <section className="ask-main" aria-label="Questions and answers">
          <div className="ask-log" aria-live="polite">
            {turns.length === 0 && <Chips items={STARTERS} onPick={ask} />}
            {turns.map(({ n, q, a }) => (
              <article key={n} className={"qa" + (a.id.startsWith("safety") ? " safety" : "")} data-testid="answer" data-answer={a.id}>
                <p className="q">{q}</p>
                <h2>{a.title}</h2>
                {a.text.split("\n").map((line) => <p key={line}>{line}</p>)}
                {a.source && <p className="tiny muted">Source: {a.source}</p>}
                {!a.id.startsWith("safety") && <p className="tiny muted" data-testid="safety-line">{SAFETY_LINE}</p>}
                {n === turns.length - 1 && <Chips items={a.follow} onPick={ask} />}
              </article>
            ))}
            <div ref={end} />
          </div>
          <form className="ask-form" onSubmit={submit}>
            <label className="sr-only" htmlFor="question">Your question</label>
            <input id="question" value={text} onChange={(e) => setText(e.target.value)} maxLength={200} autoComplete="off" placeholder="Ask about an exercise, rest, planning or your progress" />
            <button className="btn primary" disabled={!text.trim()}><Send size={16} /> Ask</button>
          </form>
        </section>
        <aside className="panel" aria-label="All topics">
          <h2>Exercises</h2>
          <div className="chips">
            {EXERCISE_LIST.map((e) => <button key={e.id} className="chip" onClick={() => ask(`How do I do a ${e.label.toLowerCase()}?`)}>{e.label}</button>)}
          </div>
          <h2>Topics</h2>
          <div className="chips">
            {TOPICS.map((t) => <button key={t.id} className="chip" onClick={() => show(t.title, topicAnswer(t.id))}>{t.title}</button>)}
          </div>
        </aside>
      </div>
    </div>
  );
}

function Chips({ items, onPick }: { items: string[]; onPick: (q: string) => void }) {
  return items.length ? <div className="chips">{items.map((q) => <button key={q} className="chip" onClick={() => onPick(q)}>{q}</button>)}</div> : null;
}
