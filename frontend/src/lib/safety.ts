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
  bridge: "Push through your heels and stop when your body is straight. Don't push your back into a hollow.",
  crunch: "Lift with your stomach, not by pulling on your neck. Your lower back stays on the floor.",
  situp: "Move slowly. If your lower back complains, do crunches instead.",
  plank: "Stop when your hips start to drop: a short clean hold is better than a long sagging one. Keep breathing.",
  lunge: "Clear the floor around you. Hold a wall or chair if you wobble, and lower your knee gently.",
  lateral: "Start very light: small weights feel heavy here. Stop at shoulder height and don't swing them up.",
  pushdown: "Keep your elbows at your sides and let the weight back up slowly. Check that the cable handle is clipped in.",
};
