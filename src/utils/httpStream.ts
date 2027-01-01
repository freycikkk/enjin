/** Maximum text payload size read from files or HTTP responses (1 MB). */
export const MAX_TEXT_BYTES = 1_000_000;

export type LimitedBodyResult = { ok: true; text: string } | { ok: false; reason: "too_large" | "empty" };

interface ReadableBody {
  readonly body: (AsyncIterable<unknown> & { cancel(): Promise<unknown> }) | null;
  readonly headers: { get(name: string): string | null };
}

/**
 * Reads a streaming HTTP body into UTF-8 text while enforcing a strict byte limit.
 * Cancels the underlying stream immediately once `maxBytes` is exceeded.
 */
export async function readLimitedBody(res: ReadableBody, maxBytes: number): Promise<LimitedBodyResult> {
  const body = res.body;

  const headerLength = res.headers.get("content-length");
  if (headerLength !== null) {
    const parsedLength = Number(headerLength);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      await body?.cancel().catch(() => {});
      return { ok: false, reason: "too_large" };
    }
  }

  if (!body) return { ok: true, text: "" };

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  for await (const chunk of body) {
    if (!(chunk instanceof Uint8Array)) continue;

    totalBytes += chunk.byteLength;
    if (totalBytes > maxBytes) {
      await body.cancel().catch(() => {});
      return { ok: false, reason: "too_large" };
    }
    chunks.push(chunk);
  }

  return { ok: true, text: Buffer.concat(chunks).toString("utf8") };
}
