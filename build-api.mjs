import { build } from "esbuild";
for (const n of ["crank", "faucet", "rpc", "candles", "feed", "history"]) {
  await build({ entryPoints: [`api-src/${n}.ts`], outfile: `api/${n}.js`, bundle: true, platform: "node", target: "node20", format: "esm", minify: true,
    banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" }, logLevel: "warning" });
}
console.log("api built");
