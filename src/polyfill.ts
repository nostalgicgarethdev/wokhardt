import { Buffer } from "buffer";
const g = globalThis as any;
g.Buffer = Buffer;
g.global = g;
if (typeof window !== "undefined") {
  (window as any).Buffer = Buffer;
  (window as any).global = window;
}
