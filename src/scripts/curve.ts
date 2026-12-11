/**
 * Hero curve animation (R7 §3): P moves along the curve (x_P = −0.75 +
 * 0.45·sin t), the chord, −R, the mirror line and R follow (src/lib/curve.ts,
 * the same functions that drew the still image). requestAnimationFrame only
 * while the figure is on screen and the tab is visible; nothing at all
 * under reduced motion. Only SVG attributes change (CSP: no inline styles).
 */
import { svgFrame } from "../lib/curve";

const fig = document.querySelector<HTMLElement>("[data-curve]");
const motion = matchMedia("(prefers-reduced-motion: reduce)");

if (fig && "IntersectionObserver" in window) {
  const q = <T extends Element>(sel: string) => fig.querySelector<T>(sel);
  const chord = q<SVGLineElement>("[data-chord]");
  const mirror = q<SVGLineElement>("[data-mirror]");
  const ghost = q<SVGCircleElement>("[data-minus-r]");
  const point = (name: string) => ({
    c: q<SVGCircleElement>(`[data-point='${name}'] circle`),
    t: q<SVGTextElement>(`[data-point='${name}'] text`),
  });
  const P = point("P");
  const R = point("R");
  const set = (el: Element | null, attrs: Record<string, number>) => {
    if (el) for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  };
  const SPEED = 0.00045; // radians per ms: one full swing in about 14 s
  let visible = false;
  let raf = 0;
  let last = 0;
  let t = 0;

  const draw = (time: number) => {
    t += (time - (last || time)) * SPEED;
    last = time;
    const f = svgFrame(t);
    set(chord, { x1: f.c0.x, y1: f.c0.y, x2: f.c1.x, y2: f.c1.y });
    set(mirror, { x1: f.minusR.x, y1: f.minusR.y, x2: f.R.x, y2: f.R.y });
    set(ghost, { cx: f.minusR.x, cy: f.minusR.y });
    set(P.c, { cx: f.P.x, cy: f.P.y });
    set(P.t, { x: f.P.x - 14, y: f.P.y - 12 });
    set(R.c, { cx: f.R.x, cy: f.R.y });
    set(R.t, { x: f.R.x + 12, y: f.R.y + 22 });
    raf = requestAnimationFrame(draw);
  };
  const update = () => {
    const run = visible && document.visibilityState === "visible" && !motion.matches;
    if (run && !raf) {
      last = 0;
      raf = requestAnimationFrame(draw);
    } else if (!run && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };
  new IntersectionObserver((entries) => {
    visible = entries.some((e) => e.isIntersecting);
    update();
  }).observe(fig);
  document.addEventListener("visibilitychange", update);
  motion.addEventListener("change", update);
}
