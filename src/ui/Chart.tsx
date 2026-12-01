import { useEffect, useRef, useState } from "react";
import { createChart, type IChartApi, type ISeriesApi, type IPriceLine, ColorType, CrosshairMode } from "lightweight-charts";

const TF = [{ k: "1m", g: 60 }, { k: "5m", g: 300 }, { k: "15m", g: 900 }, { k: "1h", g: 3600 }];

export function Chart({ sym, mark, entry, liq, onStats }: { sym: string; mark: number | null; entry: number | null; liq: number | null; onStats?: (s: any) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const lines = useRef<Record<string, IPriceLine | null>>({});
  const [g, setG] = useState(300);
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");

  useEffect(() => {
    if (!el.current) return;
    const c = createChart(el.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#6e6558", fontFamily: "Manrope, ui-sans-serif, system-ui, sans-serif", fontSize: 11, attributionLogo: false } as any,
      grid: { vertLines: { color: "rgba(36,28,20,0.06)" }, horzLines: { color: "rgba(36,28,20,0.06)" } },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, tickMarkFormatter: (t: number) => { const d = new Date(t * 1000); return d.getHours() === 0 && d.getMinutes() === 0 ? d.toLocaleDateString([], { month: "short", day: "numeric" }) : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }); } },
      localization: { timeFormatter: (t: number) => new Date(t * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: "rgba(168,107,40,0.4)", labelBackgroundColor: "#241c14" }, horzLine: { color: "rgba(168,107,40,0.4)", labelBackgroundColor: "#241c14" } },
    });
    const s = c.addCandlestickSeries({ upColor: "#2f7d5f", downColor: "#c44c4a", borderVisible: false, wickUpColor: "#2f7d5f", wickDownColor: "#c44c4a", priceLineVisible: false, lastValueVisible: false });
    chart.current = c; series.current = s; lines.current = {};
    return () => { c.remove(); chart.current = null; series.current = null; };
  }, []);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const r = await fetch(`/api/candles?sym=${sym}&g=${g}`);
        const j = await r.json();
        if (!alive || !series.current) return;
        if (!r.ok) throw new Error(j.error);
        const dp = sym === "SOL" ? 3 : 2;
        series.current.applyOptions({ priceFormat: { type: "price", precision: dp, minMove: 1 / 10 ** dp } });
        series.current.setData(j.candles);
        onStats?.(j.stats);
        setState("ok");
      } catch { if (alive) setState("error"); }
    };
    setState("loading");
    load().then(() => chart.current?.timeScale().scrollToRealTime());
    const t = setInterval(load, 30_000);
    return () => { alive = false; clearInterval(t); };
  }, [sym, g]);

  const setLine = (key: string, price: number | null, color: string, title: string, style = 0) => {
    const s = series.current; if (!s) return;
    const cur = lines.current[key];
    if (price == null || !isFinite(price)) { if (cur) { s.removePriceLine(cur); lines.current[key] = null; } return; }
    if (cur) cur.applyOptions({ price, title }); else lines.current[key] = s.createPriceLine({ price, color, lineWidth: 1, lineStyle: style, axisLabelVisible: true, title });
  };
  useEffect(() => { setLine("mark", mark, "#d4893a", "Mark", 0); }, [mark, state]);
  useEffect(() => { setLine("entry", entry, "#8a8074", "Entry", 2); }, [entry, state]);
  useEffect(() => { setLine("liq", liq, "#d45a58", "Liq", 2); }, [liq, state]);

  return (
    <div className="chart">
      <div className="chart-bar">
        <div className="seg seg-sm">
          {TF.map((t) => <button key={t.k} className={g === t.g ? "on" : ""} onClick={() => setG(t.g)}>{t.k}</button>)}
        </div>
        <span className="chart-note">Candles: Coinbase spot reference. Violet line: on-chain mark.</span>
        <a className="tv-attrib" href="https://www.tradingview.com/" target="_blank" rel="noreferrer">Charting by TradingView</a>
      </div>
      <div className="chart-canvas" ref={el} />
      {state === "error" && <div className="chart-empty">Chart data unavailable right now.</div>}
    </div>
  );
}
