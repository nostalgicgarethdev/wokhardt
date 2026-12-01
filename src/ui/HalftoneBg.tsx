import { useEffect, useRef } from "react";
const TAU = Math.PI * 2;
export function HalftoneBg({ gap = 15, strength = 1, className = "" }: { gap?: number; strength?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!, ctx = cv.getContext("2d")!;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0, dpr = 1, raf = 0, visible = true, mx = -1e4, my = -1e4, t = 0, fill = reduce ? 1 : 0, prev = performance.now();
    let dots: { x: number; y: number; ph: number }[] = [];
    const size = () => {
      const r = cv.getBoundingClientRect(); dpr = Math.min(2, devicePixelRatio || 1); w = r.width; h = r.height;
      cv.width = w * dpr; cv.height = h * dpr; dots = [];
      for (let y = gap / 2; y < h; y += gap) for (let x = gap / 2; x < w; x += gap) dots.push({ x, y, ph: Math.random() * TAU });
      if (reduce) frame(16);
    };
    const move = (e: PointerEvent) => { const r = cv.getBoundingClientRect(); mx = e.clientX - r.left; my = e.clientY - r.top; };
    const frame = (dt: number) => {
      t += dt; fill = Math.min(1, fill + dt / 1600);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
      const reach = Math.hypot(w, h) * (1 - (1 - fill) ** 3), cx = w * 0.72, cy = h * 0.45;
      for (const d of dots) {
        if (Math.hypot(d.x - cx, d.y - cy) > reach) continue;
        const wave = Math.sin(d.x * 0.006 + t * 0.00042) * Math.cos(d.y * 0.008 - t * 0.00031);
        const shim = 1 + 0.18 * Math.sin(t * 0.0024 + d.ph);
        const md = Math.hypot(d.x - mx, d.y - my), lift = md < 140 ? (1 - md / 140) ** 2 : 0;
        const r = (0.9 + Math.max(0, wave) * 1.5 + lift * 1.8) * shim * strength;
        const a = 0.22 + Math.max(0, wave) * 0.35 + lift * 0.4;
        ctx.fillStyle = `rgba(${lift > 0.3 ? "109,74,224" : "150,128,240"},${Math.min(0.85, a)})`;
        ctx.beginPath(); ctx.arc(d.x, d.y, r, 0, TAU); ctx.fill();
      }
    };
    size(); addEventListener("resize", size); addEventListener("pointermove", move, { passive: true });
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; }); io.observe(cv);
    if (!reduce) { const loop = (now: number) => { raf = requestAnimationFrame(loop); const dt = Math.min(40, now - prev); prev = now; if (visible) frame(dt); }; raf = requestAnimationFrame(loop); }
    return () => { cancelAnimationFrame(raf); io.disconnect(); removeEventListener("resize", size); removeEventListener("pointermove", move); };
  }, [gap, strength]);
  return <canvas ref={ref} className={`halftone ${className}`} aria-hidden="true" />;
}
