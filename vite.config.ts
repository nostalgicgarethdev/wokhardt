import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  envPrefix: "VITE_",
  plugins: [react()],
  define: { "process.env": {}, global: "globalThis" },
  resolve: { alias: { buffer: "buffer/" } },
  server: { host: "127.0.0.1" },
  optimizeDeps: { include: ["buffer"] },
  build: { target: "es2022", chunkSizeWarningLimit: 2000 },
});
