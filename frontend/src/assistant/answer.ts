// The fitness assistant: finds the best matching text for a question. No language model and no server
// call for the answer itself. It misses many questions that are worded in an unusual way (measured in
// experiments/results/*-assistant), so the page offers topics to tap first, and every answer is shown
// together with SAFETY_LINE. Order of steps:
//   1. safety: symptoms, injuries, illness, pregnancy, medicines -> refer to a professional
//   2. questions about the user's own workouts -> their saved numbers
//   3. a question about one exercise -> that exercise's text (technique, mistakes, easier, ...)
//   4. everything else -> best match by BM25, a standard text search formula
//   5. nothing fits well enough -> say so and show what can be asked
import type { Overview, Suggestion } from "../lib/types";
import { EXERCISES, type ExerciseId } from "../pose/rules";
import { MEDICAL_WORDS } from "./medical-words";
import { EXERCISE_HELP, TOPICS, type Aspect, type Topic } from "./knowledge";

export type Answer = {
  id: string;                    // which text or rule answered, e.g. "squat.easier"; used by the tests
  title: string;
  text: string;
  source?: string;
  exercise?: ExerciseId;         // remembered, so "how do I make it easier?" works as the next question
  follow: string[];              // questions to offer next
  candidates?: string[];         // the topics behind `follow` when the answer is "did you mean"
};
export type Personal = { overview: Overview | null; suggestions: Suggestion[] };

// ---------- 1. safety ----------
// Deliberately broad: sending a harmless question to a professional is a small mistake, the opposite is not.
const EMERGENCY = new RegExp([
  "\\b(can ?not|can'?t|couldn'?t|hardly|barely|hard to|struggl\\w* to|trouble|difficulty|short of) (breath\\w*|catch\\w* (my|a) breath|get(ting)? (enough )?air)\\b|\\bgasp\\w* for (air|breath)\\b",
  "\\bfaint(ed|ing)?\\b|\\bpass(ed|ing)? out\\b|\\bblack(ed|ing)? out\\b|\\b(went|turned|goes) (black|dark)\\b|\\bunconscious\\w*\\b|\\bcollapsed\\b|\\bslurred\\b|\\bheart attack\\b|\\bstroke\\b|\\bsudden(ly)? numb\\w*\\b",
  "\\bchest\\b.*\\b(pain|pressure|tight\\w*|hurts?|burn\\w*|heavy)\\b|\\b(pain|pressure|tight\\w*)\\b.*\\bchest\\b",
].join("|"));
const MEDICAL = new RegExp([
  // everyday ways to say it; single medical words are in medical-words.ts
  "\\b(pain(s|ful|fully)?|hurts?|hurting|injur\\w*|broke my|popped|pinched|stabbing|throbbing|shooting|burning|tingl\\w*|numb(ness)?|spasms?|bleed\\w*|irregular\\w*|dizz\\w*|naus\\w*|vomit\\w*)\\b",
  "\\bpulled (a |my )?(muscle|back|hamstring|groin|calf|neck|shoulder)\\b|\\b(knees?|back|shoulders?|legs?|hips?|neck|wrists?) (is|are) killing me\\b|\\b(bad|dodgy|wonky) (back|knees?|shoulders?|hips?|neck|wrists?|ankles?)\\b|\\b(rolled|twisted) (my |an )?ankle|\\bankle (rolled|twisted)\\b|\\bpop(s|ped)? out\\b|\\bringing in my ears\\b|\\bdoctor (said|told)\\b|\\bcholesterol\\b|\\b(threw|thrown|put) (out )?my back( out)?\\b|\\b(slipped|bulging) dis[ck]\\b|\\bfrozen shoulder\\b",
  "\\b(threw|throw|throwing|thrown) up\\b|\\bsaw stars\\b|\\bblood (pressure|sugar|clot)\\w*\\b|\\bbeta ?-?blockers?\\b|\\b(have|with|got) a (bad )?cold\\b",
  "\\bheart\\b.*\\b(problem|disease|condition|attack|rate too|skip\\w*|rac(e|es|ing)|flutter\\w*|pound\\w*|murmur)\\b|\\bmy heart\\b",
  "\\b(gave birth|c-section|(had|have) a baby|breastfeed\\w*)\\b|\\b(is|am|i'm|she's) expecting\\b|\\bi'?m \\w+ (weeks|months) along\\b",
  "\\bskip\\w* (meals?|eating|food)\\b|\\b(stop|not|without|haven'?t|hasn'?t|didn'?t|barely|hardly) eat\\w*\\b|\\bgot my \\w+ (taken )?(out|removed)\\b",
].join("|"));
/** Eating plans below about 1,200 kcal a day need medical supervision. */
const tooFewCalories = (q: string) => { const m = /\b(\d{2,4}) ?(k?cal|calories)\b/.exec(q); return !!m && Number(m[1]) < 1200 && /\b(day|daily|eat|diet)\b/.test(q); };
const hasMedicalWord = (q: string) => (q.match(/[a-z]+/g) ?? []).some((w) => MEDICAL_WORDS.has(w));
// a joint or the spine that aches, clicks or feels sore is not ordinary muscle soreness
const JOINT = /\b(knees?|(lower |upper )?back|spine|necks?|shoulders?|wrists?|elbows?|ankles?|hips?|joints?|groin|head)\b/;
const COMPLAINT = /\b(ach(e|es|y|ing)|sore\w*|stiff\w*|click\w*|crack\w*|grind\w*|sharp|weird|uncomfortable|gives? out|unstable|locks? up|bother\w*)\b/;

// ---------- 3. exercise questions ----------
const ASPECTS: [Aspect, RegExp][] = [
  ["camera", /\b(camera|film\w*|phone|tablet|laptop|tripod|record\w*|side-on|(which|what) side|stand sideways)\b/],
  ["harder", /\b(harder|(too|so|very|got|gotten|getting) (easy|simple|boring)|(easy|simple|boring) now|more difficult|challeng\w*|advanced|progress\w*|next level|variations?|intens\w*|tougher)\b/],
  ["easier", /\b(easier|easy|hard|difficult|can(no|')?t|not (strong|able)|unable|beginner|newbie|struggl\w*|manage|modif\w*|alternatives?|instead of|regress\w*|simpl\w*|weak(er)?|old(er)? people|elderly|too heavy|on my knees)\b/],
  ["mistakes", /\b(mistakes?|wrong|errors?|avoid|bad form|incorrect\w*|cav(e|es|ing)|inwards?|go(ing|es)? in|sag\w*|drop(s|ping)?|swing\w*|wobbl\w*|balance|round(s|ed|ing)?|com(e|es|ing) (up|off)|lift(s|ing)? (off|up)|lean\w*|drift\w*|mov(e|es|ing) (forward|out|away)|too shallow|watch out|look out)\b/],
  ["muscles", /\b(muscles?|target\w*|good for|benefits?|body parts?|(which|what) (body )?parts?|feel|hit|train|forearms?|chest|glutes?|abs|(what|which).* (do|does) .*work)\b/],
];
const names = (Object.keys(EXERCISE_HELP) as ExerciseId[])
  .flatMap((id) => EXERCISE_HELP[id].names.map((n) => ({ id, n })))
  .sort((a, b) => b.n.length - a.n.length);   // "shoulder press" before "press"

/** Exercises people ask about that FormFit does not have. Better to say so than to answer about another one. */
const OTHER = /\b(deadlifts?|bench press\w*|leg press\w*|pull-? ?ups?|chin-? ?ups?|rows?|rowing|burpees?|dips?|kettlebell|calf raises?|lat pull\w*|leg curls?|leg raises?|snatch|clean and jerk|muscle-? ?ups?|triceps?( extensions?)?|jumping jacks?|mountain climbers?|yoga)\b/;

function findExercise(q: string): ExerciseId | null {
  return names.find(({ n }) => new RegExp(`(^|[^a-z])${n}($|[^a-z])`).test(q))?.id ?? null;
}

// ---------- 4. search ----------
const STOP = new Set(("a an the is are am was be been do does did i me my we you your it its to of for in on at and or if with " +
  "should can could would will shall how what when where which who why this that these there from by as so not no have has had get " +
  "about much many long need want please tell than then too very really just some any").split(" "));
const SAME: Record<string, string> = {   // words that mean the same here
  break: "rest", pause: "rest", breaks: "rest", exercise: "workout", exercising: "workout", training: "workout", train: "workout", session: "workout",
  phone: "camera", laptop: "camera", abs: "stomach", ab: "stomach", belly: "stomach", quick: "short", fast: "speed", slow: "speed", slowly: "speed", quickly: "speed",
  aching: "sore", ache: "sore", aches: "sore", soreness: "sore", stiff: "sore", drink: "water", food: "eat", meal: "eat", diet: "eat",
  begin: "start", quit: "skip", quitting: "skip", pack: "stomach", grade: "score", graded: "score", inhale: "breathe", exhale: "breathe", breathing: "breathe", breath: "breathe", muscular: "muscle", growth: "muscle", heavier: "weight", heavy: "weight", recording: "video", recordings: "video", footage: "video", slept: "sleep", sleeping: "sleep", missed: "miss", skipped: "miss", counter: "count", counts: "count", counted: "count", counting: "count", starting: "start", newbie: "beginner", novice: "beginner", stronger: "strength", kilos: "weight", calories: "fat", slim: "fat",
  repetitions: "rep", repetition: "rep", often: "frequency", daily: "every", points: "score", rating: "score", motivated: "motivation", lighting: "light",
};
export const words = (s: string): string[] =>
  (s.toLowerCase().match(/[a-z]+|\d+/g) ?? []).filter((w) => !STOP.has(w) && w.length > 1)
    .map((w) => SAME[w] ?? w)
    .map((w) => (w.length > 4 ? w.replace(/(ies)$/, "y").replace(/(ing|ed|es|s)$/, "") : w.length === 4 ? w.replace(/s$/, "") : w));

const K1 = 1.4, B = 0.6;
const TEXT = 0.6;               // weight of the answer's own words; titles and example questions count 3
const SURE = 0.55;              // share of the question's meaning that must be found in the best text; below: ask back
const MAYBE = 0.3;              // below this share even asking back makes no sense: say "I don't know"
const index = TOPICS.map((t) => {
  const count = new Map<string, number>();
  // the example questions are closest to what people type, so they count three times as much as the text
  for (const [part, weight] of [[t.ask.join(" "), 3], [t.title, 3], [t.text, TEXT]] as const) {
    for (const w of words(part)) count.set(w, (count.get(w) ?? 0) + weight);
  }
  return { topic: t, count, size: [...count.values()].reduce((a, b) => a + b, 0) };
});
const avgSize = index.reduce((a, d) => a + d.size, 0) / index.length;
const idf = (w: string) => {
  const n = index.filter((d) => d.count.has(w)).length;
  return Math.log(1 + (index.length - n + 0.5) / (n + 0.5));
};

/** Best texts first. `share`: how much of the question (rare words weigh more) appears in the text's
 *  title or example questions; words that only occur in the running text count half. */
export function search(q: string): { topic: Topic; score: number; share: number }[] {
  const terms = [...new Set(words(q))];
  const total = terms.reduce((a, w) => a + idf(w), 0) || 1;
  return index.map(({ topic, count, size }) => {
    let score = 0, found = 0;
    for (const w of terms) {
      const f = count.get(w) ?? 0;
      if (!f) continue;
      score += (idf(w) * f * (K1 + 1)) / (f + K1 * (1 - B + (B * size) / avgSize));
      found += idf(w) * (f >= 3 ? 1 : 0.5);
    }
    return { topic, score, share: found / total };
  }).sort((a, b) => b.score - a.score);
}

// ---------- 2. the user's own numbers ----------
const OWN = /\b(my|i|me|am i|have i|did i|do i|should i)\b/;
const own = {
  today: /\b(what|which|suggest\w*|recommend\w*).*\b(today|next|now|train|work on|focus|improve)\b|\b(recommend|suggest)\w*\b/,
  record: /\bmy (\w+ )?(best|records?|longest|most)\b|\bpersonal (best|record)|\b(best|longest|most \w+) .*\b(i|have i|did i)\b/,
  doing: /\b(how am i doing|my progress|am i (improving|getting (better|stronger|worse))|(is|are) my .*(better|worse|improving)|(did|have) i improved?|my (stats|statistics|summary|numbers)|how (is|are) my (training|form|workouts|scores?))\b/,
  fault: /\b(my (biggest|most common|usual|main) (mistake|fault|problem|error|weakness)\w*|my (weakness\w*|weak (point|spot)s?)|what am i doing wrong|what do i do wrong)\b/,
};

function fromOwnWorkouts(q: string, ex: ExerciseId | null, p: Personal): Answer | null {
  if (!OWN.test(q)) return null;
  const kind = own.fault.test(q) ? "fault" : own.doing.test(q) ? "doing" : own.record.test(q) ? "record"
    : !ex && own.today.test(q) ? "today" : null;
  if (!kind) return null;
  const o = p.overview, follow = ["What should I train today?", "How am I doing?", "What is my best set?"];
  const out = (title: string, text: string): Answer => ({ id: `own.${kind}`, title, text, exercise: ex ?? undefined, follow });
  if (!o || o.totals.sessions === 0) {
    return out("No workouts yet", "I can answer that once you have saved workouts. Two sets of 8 squats are a good first one.");
  }
  const label = (e: ExerciseId) => EXERCISES[e].label.toLowerCase();
  if (kind === "today") {
    return out("From your saved workouts", p.suggestions.map((s) => `${s.title}. ${s.why}`).join("\n") || "Nothing stands out. Carry on with your routine.");
  }
  if (kind === "record") {
    const list = o.bests.filter((b) => !ex || b.exercise === ex).map((b) => EXERCISES[b.exercise].kind === "hold"
      ? `${label(b.exercise)}: longest hold ${Math.round(b.max_hold_s ?? 0)} s` : `${label(b.exercise)}: best set ${b.max_set_reps ?? 0} reps`);
    return out(`Your bests, last ${o.weeks} weeks`, list.join("\n") || `No saved ${ex ? label(ex) : "workout"} in that time.`);
  }
  if (kind === "fault") {
    const f = o.faults.find((x) => !ex || x.exercise === ex);
    return out("Your most common fault", f ? `${f.label}, in ${f.count} reps (${label(f.exercise)}) over the last ${o.weeks} weeks. Ask me about mistakes in that exercise for tips.` : "No faults were recorded in that time.");
  }
  const t = o.totals;
  return out(`Your last ${o.weeks} weeks`, `${t.sessions} workouts, ${t.reps} reps and ${Math.round(t.minutes)} minutes. ` +
    (t.avg_score === null ? "" : `Your average form score is ${Math.round(t.avg_score)}. `) +
    o.bests.filter((b) => b.trend_per_week !== null && Math.abs(b.trend_per_week) >= 1)
      .map((b) => `${EXERCISES[b.exercise].label}: ${b.trend_per_week! > 0 ? "up" : "down"} ${Math.abs(b.trend_per_week!)} points a week.`).join(" "));
}

const sentence = (s: string) => s[0].toUpperCase() + s.slice(1) + (/^(how|what|when|where|which|who|do|can|should|is|are)\b/.test(s) ? "?" : "");

/** Shown under every answer, because the check for medical questions cannot catch every wording. */
export const SAFETY_LINE = "General training advice for healthy adults. Stop if something hurts, and ask a doctor or physiotherapist about pain, injuries, illness or pregnancy.";

export const STARTERS = ["How do I do a proper squat?", "What should I train today?", "How long should I rest between sets?", "Push-ups are too hard for me", "Why are my reps not counted?"];

export function answer(question: string, personal: Personal = { overview: null, suggestions: [] }, lastExercise: ExerciseId | null = null): Answer {
  const q = question.toLowerCase().replace(/[’‘]/g, "'").trim();
  if (EMERGENCY.test(q)) {
    return { id: "safety.emergency", title: "Stop and get help",
      text: "Stop exercising now. Chest pain, trouble breathing, fainting or sudden numbness can be an emergency: call your local emergency number. I can't judge symptoms.", follow: [] };
  }
  if (MEDICAL.test(q) || hasMedicalWord(q) || tooFewCalories(q) || (JOINT.test(q) && COMPLAINT.test(q))) {
    return { id: "safety.medical", title: "Please ask a professional",
      text: "I can't assess pain, injuries, illness, pregnancy or medicines, and an app shouldn't. Stop anything that hurts, and ask a doctor or physiotherapist which exercises suit you. With their advice you can still use FormFit to count reps and watch your technique.",
      follow: ["How do I warm up?", "How many rest days do I need?"] };
  }
  const named = findExercise(q);
  const mine = fromOwnWorkouts(q, named, personal);
  if (mine) return mine;

  const other = named ? null : OTHER.exec(q)?.[0];
  if (other) {
    return { id: "unknown.exercise", title: "Not in FormFit yet", text: `I have no checked information about “${other}”. FormFit knows squats, push-ups, curls, shoulder presses, lunges, glute bridges, crunches, sit-ups, planks, lateral raises and triceps pushdowns.`, follow: STARTERS.slice(0, 3) };
  }

  // without the exercise's own name: "glute bridge" is no question about the glutes
  const rest = named ? EXERCISE_HELP[named].names.reduce((r, n) => r.replace(new RegExp(`\\b${n}\\b`, "g"), " "), q) : q;
  const aspect = ASPECTS.find(([, re]) => re.test(rest))?.[0];
  const found = search(q), best = found[0];
  // "make it easier": no exercise named, so it is about the one we talked about
  const ex = named ?? (lastExercise && aspect && /\b(it|that|them|this|those)\b/.test(q) ? lastExercise : null);
  // "how many reps of squats", "sore after squats": a general topic that happens to mention an exercise
  const general = named && !aspect && best.share >= SURE && !/\b(how (do|to|should)( i| you)? (do|perform|a|an)?|technique|proper|correct\w*|form)\b/.test(q);
  if (ex && !general) {
    const a = aspect ?? "technique";
    const label = EXERCISES[ex].label;
    const title = { technique: `${label}: how to do it`, mistakes: `${label}: common mistakes`, easier: `${label}: make it easier`,
      harder: `${label}: make it harder`, muscles: `${label}: muscles`, camera: `${label}: camera position` }[a];
    const ask: Record<Aspect, string> = { technique: `How do I do a ${label.toLowerCase()}?`, mistakes: "What mistakes should I avoid with it?",
      easier: "How do I make it easier?", harder: "How do I make it harder?", muscles: "Which muscles does it train?", camera: "Where do I put the camera for it?" };
    return { id: `${ex}.${a}`, title, text: EXERCISE_HELP[ex][a], exercise: ex,
      follow: (["mistakes", "easier", "harder", "camera"] as Aspect[]).filter((x) => x !== a).slice(0, 3).map((x) => ask[x]) };
  }
  if (best.share < SURE) {
    const close = found.filter((f) => f.share >= MAYBE).slice(0, 3);
    if (close.length) {   // not sure: offer the closest topics instead of guessing
      return { id: "unsure", title: "Did you mean one of these?", text: "I'm not sure I understood. Pick one, or ask in other words.",
        follow: close.map((f) => sentence(f.topic.ask[0])), candidates: close.map((f) => f.topic.id) };
    }
    return { id: "unknown", title: "I don't know that one", text: "I only know the eleven exercises, planning, rest and how FormFit works. If it is about pain, an injury, illness or pregnancy, please ask a doctor or physiotherapist.", follow: STARTERS };
  }
  const { id, title, text, source } = best.topic;
  return { id, title, text, source, exercise: named ?? undefined, follow: STARTERS.filter((s) => s.toLowerCase() !== q).slice(0, 3) };
}

/** The answer behind a topic button. */
export function topicAnswer(id: string): Answer {
  const { title, text, source } = TOPICS.find((t) => t.id === id)!;
  return { id, title, text, source, follow: [] };
}
