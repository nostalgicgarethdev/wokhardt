/** HTTP-polling confirmation (no websockets, safe in serverless). Throws on tx error or timeout. */
export async function pollConfirm(c, sig, timeoutMs = 12_000) {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
        const { value } = await c.getSignatureStatuses([sig]);
        const s = value[0];
        if (s?.err)
            throw new Error("tx failed: " + JSON.stringify(s.err));
        if (s && (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized"))
            return;
        await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error("confirmation timeout");
}
