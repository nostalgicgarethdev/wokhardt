import http from "http";
import * as fs from "fs";
import { crankHandler, faucetHandler, rpcHandler, candlesHandler } from "./handlers.js";
const S = "/workspace/wokhardt-secrets";
process.env.KEEPER_SECRET ??= fs.readFileSync(`${S}/keeper.json`, "utf8");
process.env.ORACLE_SECRET ??= fs.readFileSync(`${S}/oracle.json`, "utf8");
if (process.env.HELIUS_RPC_URL) { process.env.DEVNET_RPC_URL ??= process.env.HELIUS_RPC_URL.replace("mainnet", "devnet"); process.env.MAINNET_RPC_URL ??= process.env.HELIUS_RPC_URL; }
const routes: Record<string, any> = { "/api/crank": crankHandler, "/api/faucet": faucetHandler, "/api/rpc": rpcHandler, "/api/candles": candlesHandler };
http.createServer((req, res) => { const h = routes[(req.url ?? "").split("?")[0]]; if (!h) { res.statusCode = 404; return res.end("nf"); } h(req, res); }).listen(43313, () => console.log("dev api on 43313"));
