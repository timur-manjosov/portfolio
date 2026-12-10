/**
 * The hero curve (R7 §3): y² = x³ − x + 1 over the reals, the fixed point
 * Q = (1, 1), a moving point P with x_P = −0.75 + 0.45·sin t and y_P > 0,
 * the chord through P and Q, its third intersection −R and the mirror
 * image R = P + Q. Pure functions: the build draws the still image at
 * t = 0 with them, the browser animates with the same code, and
 * tests/curve.test.mjs checks that R lies on the curve.
 */
export const A = -1;
export const B = 1;
export const Q = { x: 1, y: 1 } as const;

export interface Pt {
  x: number;
  y: number;
}

/** Right-hand side x³ + a·x + b. */
export const rhs = (x: number): number => x ** 3 + A * x + B;

/** Whether (x, y) satisfies y² = x³ − x + 1 up to `eps` (absolute). */
export const onCurve = (x: number, y: number, eps = 1e-9): boolean => Math.abs(y * y - rhs(x)) <= eps;

/** Real root of x³ − x + 1 (the curve's leftmost point), by bisection. */
export function leftEnd(): number {
  let lo = -2;
  let hi = 0;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (rhs(mid) < 0) lo = mid;
    else hi = mid;
  }
  return hi;
}

export const xP = (t: number): number => -0.75 + 0.45 * Math.sin(t);

export function pointP(t: number): Pt {
  const x = xP(t);
  return { x, y: Math.sqrt(rhs(x)) };
}

/** Chord addition of two distinct points with different x. */
export function add(p: Pt, q: Pt): { third: Pt; sum: Pt; slope: number } {
  const slope = (q.y - p.y) / (q.x - p.x);
  const x = slope * slope - p.x - q.x;
  const y = p.y + slope * (x - p.x);
  return { third: { x, y }, sum: { x, y: -y }, slope };
}

export interface Frame {
  P: Pt;
  Q: Pt;
  minusR: Pt;
  R: Pt;
  slope: number;
}

export function frame(t: number): Frame {
  const P = pointP(t);
  const { third, sum, slope } = add(P, Q);
  return { P, Q, minusR: third, R: sum, slope };
}

/** The view: x ∈ [X0, X1], y ∈ [−Y, Y]; SVG units per curve unit. */
export const VIEW = { X0: -1.7, X1: 2.1, Y: 2.5, W: 380, H: 500 } as const;

export const sx = (x: number): number => ((x - VIEW.X0) / (VIEW.X1 - VIEW.X0)) * VIEW.W;
export const sy = (y: number): number => ((VIEW.Y - y) / (2 * VIEW.Y)) * VIEW.H;

const r2 = (n: number) => Math.round(n * 100) / 100;

/** SVG path of both branches of the curve inside the view (one closed-at-the-left stroke). */
export function curvePath(steps = 160): string {
  const x0 = leftEnd();
  const top: string[] = [];
  const bottom: string[] = [];
  for (let i = 0; i <= steps; i++) {
    // Denser near the left end, where the curve turns vertically.
    const u = i / steps;
    const x = x0 + (VIEW.X1 - x0) * u * u;
    const y = Math.sqrt(Math.max(rhs(x), 0));
    if (y > VIEW.Y * 1.02) break;
    top.push(`${r2(sx(x))},${r2(sy(y))}`);
    bottom.push(`${r2(sx(x))},${r2(sy(-y))}`);
  }
  return `M${top.reverse().join(" L")} L${bottom.join(" L")}`;
}

/** The chord line through P and Q, extended past both, clipped to the view. */
export function chordSegment(f: Frame): [Pt, Pt] {
  const xs = [f.P.x, f.Q.x, f.minusR.x];
  const lo = Math.min(...xs) - 0.35;
  const hi = Math.max(...xs) + 0.35;
  const y = (x: number) => f.P.y + f.slope * (x - f.P.x);
  return [
    { x: lo, y: y(lo) },
    { x: hi, y: y(hi) },
  ];
}

/** Rounded SVG coordinates of a frame (what the still image and the animation set). */
export function svgFrame(t: number) {
  const f = frame(t);
  const [c0, c1] = chordSegment(f);
  const pt = (p: Pt) => ({ x: r2(sx(p.x)), y: r2(sy(p.y)) });
  return { P: pt(f.P), Q: pt(f.Q), minusR: pt(f.minusR), R: pt(f.R), c0: pt(c0), c1: pt(c1) };
}
