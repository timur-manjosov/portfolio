// Unit test of the hero curve (R7 §3, src/lib/curve.ts):
//
//   y² = x³ − x + 1,  Q = (1, 1),  x_P = −0.75 + 0.45·sin t,  R = P + Q.
//
// For many t over a full period (and the still image's t = 0): P, Q, −R and R
// lie on the curve; −R lies on the chord through P and Q; R is the mirror of
// −R; the three x-coordinates satisfy Vieta's relation x_P + x_Q + x_R = m²
// (an independent check of the addition formula); every point stays
// inside the view, so the animation never leaves its frame; and the still
// image in dist/index.html is exactly svgFrame(0).
//
//   node tests/curve.test.mjs [dist]
import { existsSync, readFileSync } from "node:fs";
import { add, frame, leftEnd, onCurve, Q, rhs, svgFrame, VIEW, xP } from "../src/lib/curve.ts";

const failures = [];
const fail = (msg) => failures.push(msg);
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));

// The curve constants themselves.
if (!onCurve(Q.x, Q.y)) fail("Q = (1, 1) is not on the curve");
const x0 = leftEnd();
if (Math.abs(rhs(x0)) > 1e-12) fail(`leftEnd ${x0} is not a root`);
if (!(xP(-Math.PI / 2) > x0)) fail("x_P can reach left of the curve's end: P would be undefined");

// Relative tolerance for onCurve: y² grows with x³ near the view's edge.
const onCurveRel = (p) => Math.abs(p.y * p.y - rhs(p.x)) <= 1e-9 * Math.max(1, Math.abs(rhs(p.x)));

const samples = [0];
for (let i = 1; i <= 2000; i++) samples.push((i / 2000) * 2 * Math.PI);
for (let i = 0; i < 500; i++) samples.push(Math.random() * 1000 - 500);

let checked = 0;
for (const t of samples) {
  const f = frame(t);
  const tag = `t=${t.toFixed(6)}`;
  for (const [name, p] of [
    ["P", f.P],
    ["Q", f.Q],
    ["-R", f.minusR],
    ["R", f.R],
  ])
    if (!onCurveRel(p)) fail(`${tag}: ${name} = (${p.x}, ${p.y}) is not on the curve`);
  if (!(f.P.y > 0)) fail(`${tag}: y_P must be positive`);
  // −R on the chord through P and Q.
  const yChord = f.P.y + f.slope * (f.minusR.x - f.P.x);
  if (!near(yChord, f.minusR.y)) fail(`${tag}: −R is not on the chord`);
  // R is the mirror image of −R.
  if (f.R.x !== f.minusR.x || f.R.y !== -f.minusR.y) fail(`${tag}: R is not the mirror of −R`);
  // Vieta: the three x-coordinates on a line y = m·x + c sum to m² (for a = −1, coefficient of x² is 0).
  if (!near(f.P.x + f.Q.x + f.minusR.x, f.slope ** 2)) fail(`${tag}: x_P + x_Q + x_R ≠ m²`);
  // Commutative: P + Q = Q + P.
  const back = add(f.Q, f.P).sum;
  if (!near(back.x, f.R.x) || !near(back.y, f.R.y)) fail(`${tag}: P + Q ≠ Q + P`);
  // Inside the view (with the point radius as margin).
  const s = svgFrame(t);
  for (const [name, p] of Object.entries(s)) {
    if (name.startsWith("c")) continue; // chord ends may be clipped by the SVG viewport
    if (p.x < 6 || p.x > VIEW.W - 6 || p.y < 6 || p.y > VIEW.H - 6)
      fail(`${tag}: ${name} at (${p.x}, ${p.y}) leaves the view`);
  }
  checked++;
}

// The still image (no JS, reduced motion) is t = 0.
const dist = process.argv[2] ?? "dist";
const home = `${dist}/index.html`;
let still = "not checked (no build)";
if (existsSync(home)) {
  const html = readFileSync(home, "utf8");
  const f = svgFrame(0);
  const want = [
    `data-point="P"><circle cx="${f.P.x}" cy="${f.P.y}"`,
    `data-point="Q"><circle cx="${f.Q.x}" cy="${f.Q.y}"`,
    `data-point="R"><circle cx="${f.R.x}" cy="${f.R.y}"`,
    `data-minus-r cx="${f.minusR.x}" cy="${f.minusR.y}"`,
  ];
  const flat = html.replace(/\s+/g, " ").replace(/> </g, "><");
  for (const w of want) if (!flat.includes(w)) fail(`${home}: still image does not contain ${w}`);
  still = "still image = svgFrame(0)";
}

if (failures.length) {
  console.error(`✗ curve: ${failures.length} problem(s)`);
  for (const f of failures.slice(0, 20)) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(
  `✓ curve: ${checked} frames, P, Q, −R and R on y² = x³ − x + 1, chord, mirror, Vieta, inside the view; ${still}`,
);
