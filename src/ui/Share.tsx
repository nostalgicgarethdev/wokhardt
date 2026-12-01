import { useEffect, useRef } from "react";

export interface ShareData {
  sig: string;
  sym: string;
  isLong: boolean;
  qty?: number;
  entry?: number | null;
  exit?: number | null;
  pnlUsd?: number;
  pnlPct?: number;
  lev?: number | null;
  time?: number;
  owner?: string | null;
}

function renderShareCard(d: ShareData): HTMLCanvasElement {
  const W = 1200, H = 675;
  const cnv = document.createElement("canvas"); cnv.width = W; cnv.height = H;
  const c = cnv.getContext("2d")!;
  const paper = "#f7f5fb", ink = "#17132b", mute = "#7a7491", acc = "#6d4ae0", lav = "#b9a6ff";
  c.fillStyle = paper; c.fillRect(0, 0, W, H);
  // sparse violet halftone field on the right
  for (let y = 40, row = 0; y < H - 20; y += 16, row++) {
    for (let x = 640 + (row % 2) * 8; x < W - 30; x += 16) {
      const dx = (x - 920) / 280, dy = (y - 330) / 280;
      const g = Math.exp(-(dx * dx + dy * dy) * 1.2);
      const r = 1.2 + g * 4.2;
      c.fillStyle = g > 0.45 ? acc : lav;
      c.globalAlpha = 0.18 + g * 0.55;
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
    }
  }
  c.globalAlpha = 1;
  c.fillStyle = ink; c.font = "italic 500 44px Newsreader, 'EB Garamond', serif"; c.fillText("Wokhardt", 84, 112);
  c.fillStyle = mute; c.font = "500 18px Manrope, sans-serif"; c.fillText("Lean Percolator  ·  Solana mainnet", 84, 148);
  const side = d.isLong ? "Long" : "Short";
  const title = `${d.lev != null ? `${d.lev.toFixed(1)}× ` : ""}${side} ${d.sym}-PERP`;
  c.fillStyle = ink; c.font = "500 56px Newsreader, serif"; c.fillText(title, 84, 260);
  const pct = d.pnlPct != null ? `${d.pnlPct >= 0 ? "+" : ""}${d.pnlPct.toFixed(2)}%` : "";
  const usd = d.pnlUsd != null ? `${d.pnlUsd >= 0 ? "+" : "−"}$${Math.abs(d.pnlUsd).toFixed(2)}` : "";
  c.fillStyle = (d.pnlUsd ?? 0) >= 0 ? "#2f7a5a" : "#c43d3d";
  c.font = "500 72px Newsreader, serif";
  c.fillText(pct || usd || "Closed", 84, 360);
  const col = (x: number, k: string, v: string) => {
    c.fillStyle = mute; c.font = "500 17px Manrope, sans-serif"; c.fillText(k, x, 512);
    c.fillStyle = ink; c.font = "500 34px Newsreader, serif"; c.fillText(v, x, 552);
  };
  if (d.entry != null) col(84, "Entry", d.entry.toLocaleString());
  if (d.exit != null) col(340, "Exit", d.exit.toLocaleString());
  if (usd) col(600, "PnL", usd);
  c.fillStyle = acc; c.font = "600 20px Manrope, sans-serif"; c.fillText("wokhardt.vercel.app", 84, 634);
  return cnv;
}

function shareText(d: ShareData) {
  const pct = d.pnlPct != null ? `${d.pnlPct >= 0 ? "+" : ""}${d.pnlPct.toFixed(2)}% realized` : "";
  return `Closed a ${d.lev != null ? `${d.lev.toFixed(1)}x ` : ""}${d.isLong ? "long" : "short"} on ${d.sym}-PERP at Wokhardt${pct ? `: ${pct}` : ""}. Perps on Lean Percolator, settled on Solana mainnet.`;
}

export function ShareSheet({ data, onClose }: { data: ShareData; onClose: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const src = renderShareCard(data);
    const dst = ref.current; if (!dst) return;
    dst.width = src.width; dst.height = src.height;
    dst.getContext("2d")!.drawImage(src, 0, 0);
  }, [data]);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, []);
  const file = `wokhardt-${data.sym.toLowerCase()}-${data.isLong ? "long" : "short"}-${data.sig.slice(0, 6)}.png`;
  const download = () => {
    const a = document.createElement("a");
    a.href = ref.current!.toDataURL("image/png"); a.download = file; a.click();
  };
  const copy = async () => {
    const blob = await new Promise<Blob | null>((res) => ref.current!.toBlob(res, "image/png"));
    if (blob && navigator.clipboard && "write" in navigator.clipboard) {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    }
  };
  return (
    <div className="scrim" onMouseDown={onClose}>
      <div className="sheet share-sheet" role="dialog" aria-label="Share close" onMouseDown={(e) => e.stopPropagation()}>
        <div className="sheet-head"><h2>Share this close</h2><button className="x" onClick={onClose} aria-label="Close" /></div>
        <div className="sheet-body">
          <canvas ref={ref} className="share-card" />
          <p className="fine">{shareText(data)}</p>
          <div className="sheet-actions">
            <button className="ghost strong" onClick={download}>Download image</button>
            <button className="ghost" onClick={copy}>Copy image</button>
          </div>
        </div>
      </div>
    </div>
  );
}
if (typeof window !== "undefined") (window as any).__wokhardtShareCard = renderShareCard;
