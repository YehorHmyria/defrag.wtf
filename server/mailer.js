/** Email through Resend (https://resend.com/docs). Free plan: 100 emails a day, 3000 a month. */
export function createMailer({ apiKey, from, fetchFn = fetch }) {
  return async ({ to, subject, html, text, headers, idempotencyKey }) => {
    const res = await fetchFn("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "User-Agent": "defrag/2.0",
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      body: JSON.stringify({ from, to: [to], subject, html, text, headers }),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) return;
    const body = await res.json().catch(() => ({}));
    // the message may quote the address: only the kind of error goes to the log
    const err = new Error(`Resend answered ${res.status} ${body.name || ""}`.trim());
    err.quota = res.status === 429 && /quota/.test(body.name || "");
    throw err;
  };
}
