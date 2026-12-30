// Stick figures lying on the floor or in a plank, seen from the side (image units, y grows downwards).
import type { Point } from "../angles";

const R = Math.PI / 180;
type P = { x: number; y: number };
const at = (p: P, deg: number, len: number): P => ({ x: p.x + len * Math.cos(deg * R), y: p.y - len * Math.sin(deg * R) });

function build(j: { ear: P; sh: P; el: P; wr: P; hip: P; kn: P; an: P; toe: P }, v = 0.95): Point[] {
  const lms: Point[] = Array.from({ length: 33 }, () => ({ ...j.ear, visibility: v }));
  const pairs: [number, number, P][] = [[7, 8, j.ear], [11, 12, j.sh], [13, 14, j.el], [15, 16, j.wr], [23, 24, j.hip],
    [25, 26, j.kn], [27, 28, j.an], [29, 30, j.an], [31, 32, j.toe]];
  for (const [l, r, p] of pairs) {
    lms[l] = { ...p, visibility: v };
    lms[r] = { x: p.x + 0.01, y: p.y, visibility: v * 0.7 };
  }
  return lms;
}

/** On the back with bent knees. trunk = upper body above the floor (deg), head = extra lift of the head. */
export function lying(trunk: number, head = 0): Point[] {
  const hip = { x: 0.5, y: 0.8 }, sh = at(hip, 180 - trunk, 0.25), ear = at(sh, 180 - trunk - head, 0.08);
  const kn = at(hip, 50, 0.2), an = at(kn, -60, 0.2);
  return build({ ear, sh, el: at(sh, 0, 0.1), wr: at(sh, 0, 0.2), hip, kn, an, toe: at(an, 0, 0.06) });
}

/** Glute bridge: shoulders stay on the floor, the hips go up until the hip angle is `hipAngle`. */
export function bridge(hipAngle: number): Point[] {
  const sh = { x: 0.25, y: 0.8 }, lift = Math.max(0, (hipAngle - 125) / 55) * 28;   // 125 lying, 180 straight
  const hip = at(sh, lift, 0.25), kn = at(hip, 180 + lift - hipAngle, 0.2), an = at(kn, -80, 0.2);
  return build({ ear: at(sh, 180, 0.08), sh, el: at(sh, 0, 0.1), wr: at(sh, 0, 0.2), hip, kn, an, toe: at(an, 0, 0.06) });
}

/** Forearm plank. hips > 0 = raised, < 0 = sagging (distance from the straight line). knees bent when `kneeling`. */
export function plank(hips = 0, opts: { lyingDown?: boolean; kneeling?: boolean } = {}): Point[] {
  const an = { x: 0.8, y: 0.85 }, sh = { x: 0.2, y: opts.lyingDown ? 0.83 : 0.7 };
  const on = (u: number, off = 0): P => ({ x: sh.x + (an.x - sh.x) * u, y: sh.y + (an.y - sh.y) * u - off });
  const hip = on(0.45, hips), kn = opts.kneeling ? { x: 0.6, y: 0.86 } : on(0.72, hips / 2);
  const el = { x: sh.x, y: 0.85 }, ankle = opts.kneeling ? { x: 0.6, y: 0.66 } : an;
  return build({ ear: at(sh, 175, 0.08), sh, el, wr: at(el, 180, 0.1), hip, kn, an: ankle, toe: at(ankle, -80, 0.04) });
}
