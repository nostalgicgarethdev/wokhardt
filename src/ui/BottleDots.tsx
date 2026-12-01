import { useEffect, useRef, useState } from "react";
// Hero bottle as a live halftone. Glass, liquid and glow are dots that pour in, shimmer, and part around the cursor.
// Cap and label are a crisp vector overlay. Phones and reduced motion get the static render.
type Data = { gap: number; palette: string[]; dots: [number, number, number, number, number][] };
const TAU = Math.PI * 2, S = 1000;
export function BottleDots() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(false);
  useEffect(() => {
    const ok = !matchMedia("(prefers-reduced-motion: reduce)").matches && matchMedia("(min-width: 761px)").matches;
    setLive(ok);
  }, []);
  useEffect(() => {
    if (!live) return;
    const cv = ref.current!, ctx = cv.getContext("2d")!;
    let raf = 0, visible = true, t = 0, prev = performance.now(), mx = -1e4, my = -1e4, hover = 0, data: Data | null = null, dead = false;
    const ph: number[] = [];
    const size = () => { const r = cv.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1); cv.width = r.width * dpr; cv.height = r.height * dpr; };
    const move = (e: PointerEvent) => { const b = cv.getBoundingClientRect(); mx = ((e.clientX - b.left) / b.width) * S; my = ((e.clientY - b.top) / b.height) * S; };
    const frame = (dt: number) => {
      if (!data) return;
      t += dt;
      const k = cv.width / S;
      ctx.setTransform(k, 0, 0, k, 0, 0); ctx.clearRect(0, 0, S, S);
      const pour = Math.min(1, t / 1700), level = 940 - (940 - 330) * (1 - (1 - pour) ** 3);
      const glowIn = Math.min(1, Math.max(0, (t - 900) / 1200));
      const near = Math.hypot(mx - 500, my - 560) < 520; hover += ((near ? 1 : 0) - hover) * Math.min(1, dt / 220);
      const sweep = ((t * 0.00011) % 1.6) - 0.3;
      const pal = data.palette;
      for (let i = 0; i < data.dots.length; i++) {
        const [x0, y0, r0, c, kind] = data.dots[i];
        if (kind === 1 && y0 < level) continue;
        let x = x0, y = y0, r = r0;
        const shim = 1 + 0.12 * Math.sin(t * 0.0023 + ph[i]);
        if (kind === 0) { r *= glowIn * (0.85 + 0.25 * Math.sin(t * 0.0012 + x0 * 0.01 + y0 * 0.008)); }
        else {
          const u = (x0 - 280) / 440 + (y0 - 330) / 1400 * 0.6;
          const g = Math.exp(-(((u - sweep) / 0.07) ** 2));
          r *= 1 - 0.55 * g;
          const dl = y0 - level; if (dl < 30) r *= 0.6 + 0.4 * (dl / 30);
        }
        if (hover > 0.01) {
          const dx = x0 - mx, dy = y0 - my, d = Math.hypot(dx, dy);
          if (d < 150) {
            const f = (1 - d / 150) ** 2 * hover;
            r *= 1 + f * 0.9; x += (dx / (d || 1)) * f * 14; y += (dy / (d || 1)) * f * 14;
          }
        }
        if (r < 0.35) continue;
        ctx.fillStyle = pal[c];
        ctx.beginPath(); ctx.arc(x, y, r * shim, 0, TAU); ctx.fill();
      }
    };
    fetch("/bottle-dots.json").then((r) => r.json()).then((d: Data) => { if (dead) return; data = d; for (let i = 0; i < d.dots.length; i++) ph.push(Math.random() * TAU); });
    size(); addEventListener("resize", size); addEventListener("pointermove", move, { passive: true });
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; }); io.observe(cv);
    const loop = (now: number) => { raf = requestAnimationFrame(loop); const dt = Math.min(40, now - prev); prev = now; if (visible && data) frame(dt); };
    raf = requestAnimationFrame(loop);
    return () => { dead = true; cancelAnimationFrame(raf); io.disconnect(); removeEventListener("resize", size); removeEventListener("pointermove", move); };
  }, [live]);
  return (
    <div className="bottle" role="img" aria-label="Wokhardt: a pint bottle of Lean-violet liquid drawn in halftone dots, labelled Proven with Lean 4">
      {live ? <><canvas ref={ref} /><img src="/bottle-label.svg" alt="" /></> : <img src="/bottle-dots.png" alt="" />}
    </div>
  );
}
