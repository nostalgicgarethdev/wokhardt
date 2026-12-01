import type { Sym } from "../engine/client";
export const dpFor = (s: Sym | string) => (s === "SOL" ? 3 : 2);
export const fmtPx = (s: Sym | string, v: bigint | number) => {
  const n = typeof v === "bigint" ? Number(v) / 1e6 : v;
  return n.toLocaleString("en-US", { minimumFractionDigits: dpFor(s), maximumFractionDigits: dpFor(s) });
};
export const fmtUsd = (v: bigint | number, dp = 2) => {
  const n = typeof v === "bigint" ? Number(v) / 1e6 : v;
  const sign = n < 0 ? "-" : "";
  return `${sign}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
};
export const fmtQty = (s: Sym | string, v: bigint | number) => {
  const n = typeof v === "bigint" ? Number(v) / 1e6 : v;
  const dp = s === "BTC" ? 5 : s === "ETH" ? 4 : 3;
  return n.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
};
export const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
