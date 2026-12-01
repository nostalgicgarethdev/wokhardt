import https from "node:https";
import http from "node:http";
/**
 * Fetch-compatible request over a fresh socket (agent: false). Pooled keep-alive sockets
 * go stale between serverless invocations and hang, so every call opens its own connection.
 */
export function freshFetch(input, init = {}, timeoutMs = 8000) {
    const url = new URL(typeof input === "string" ? input : input.url ?? String(input));
    const mod = url.protocol === "http:" ? http : https;
    const headers = {};
    const h = init.headers;
    if (h)
        (typeof h.forEach === "function" && !Array.isArray(h) ? h.forEach((v, k) => (headers[k] = v)) : Object.assign(headers, Array.isArray(h) ? Object.fromEntries(h) : h));
    headers["connection"] = "close";
    return new Promise((resolve, reject) => {
        const req = mod.request(url, { method: init.method ?? "GET", headers, agent: false, timeout: timeoutMs }, (res) => {
            const chunks = [];
            res.on("data", (c) => chunks.push(c));
            res.on("end", () => resolve(new Response(Buffer.concat(chunks), { status: res.statusCode ?? 500, statusText: res.statusMessage ?? "", headers: { "content-type": String(res.headers["content-type"] ?? "application/json") } })));
            res.on("error", reject);
        });
        req.on("timeout", () => req.destroy(new Error("upstream timeout")));
        req.on("error", reject);
        if (init.body)
            req.write(init.body);
        req.end();
    });
}
