// Short safety notes for beginners (B11). General advice, not medical advice.
import type { ExerciseId } from "../pose/rules";

export const SAFETY_ALWAYS = [
  "Warm up for 5 minutes first: easy movement, then a few slow reps without weight.",
  "Stop at once if you feel pain, dizziness or chest discomfort. Tired muscles are fine, pain is not.",
];

export const SAFETY: Record<ExerciseId, string> = {
  squat: "Learn it without weight. Go only as low as you can with your heels on the floor and your back straight.",
  pushup: "Too hard? Do them on your knees or with your hands on a bench, and keep your body in one line.",
  curl: "Pick a weight you can lift without swinging. Lower it slowly.",
  press: "Start light, brace your stomach and don't lean back. Make sure there is room above your head.",
  lunge: "Clear the floor around you. Hold a wall or chair if you wobble, and lower your knee gently.",
};
