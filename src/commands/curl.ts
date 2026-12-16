import { replyNotice } from "../utils/ui.js";
import { sendResult } from "../utils/respond.js";
import { isPrivateAddress } from "../utils/network.js";
import { isIP } from "node:net";
import dns from "node:dns/promises";

import type { Client } from "discord.js";
import type { Context } from "../interface/Context.js";

// Responses bigger than this are refused (checked in bytes while streaming).
const MAX_BYTES = 1_000_000;
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 5;

/** Validates protocol and ensures every resolved IP for the URL host is public. */
async function assertSafeUrl(url: URL): Promise<string | null> {
  if (!["http:", "https:"].includes(url.protocol)) {
    return "[ Enjin ] Only http/https URLs are allowed.";
  }

  // URL.hostname keeps brackets around IPv6 literals, e.g. "[::1]".
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!host) return "[ Enjin ] Invalid URL host.";

  if (isIP(host) !== 0) {
    return isPrivateAddress(host) ? "[ Enjin ] Access to private networks is blocked." : null;
  }

  let records: { address: string }[];
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    return "[ Enjin ] Failed to resolve host.";
  }

  if (!records.length) return "[ Enjin ] Failed to resolve host.";

  if (records.some((r) => isPrivateAddress(r.address))) {
    return "[ Enjin ] Access to private networks is blocked.";
  }

  return null;
}

/** Reads the response stream up to MAX_BYTES to prevent unbounded memory growth. */
async function readLimitedText(res: Response): Promise<{ text?: string; error?: string }> {
  const body: (AsyncIterable<unknown> & { cancel(): Promise<unknown> }) | null = res.body;

  const headerLength = res.headers.get("content-length");
  if (headerLength && Number(headerLength) > MAX_BYTES) {
    await body?.cancel().catch(() => {});
    return { error: "[ Enjin ] Response too large." };
  }

  if (!body) return { text: "" };

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  for await (const chunk of body) {
    if (!(chunk instanceof Uint8Array)) continue;

    totalBytes += chunk.byteLength;
    if (totalBytes > MAX_BYTES) {
      await body.cancel().catch(() => {});
      return { error: "[ Enjin ] Response too large." };
    }
    chunks.push(chunk);
  }

  return { text: Buffer.concat(chunks).toString("utf8") };
}

/**
 * `curl <url>`
 * Downloads a http/https url and shows the response body.
 * Blocks private / local addresses (including redirects) so it can't reach internal services.
 */
export const curl = async (client: Client, ctx: Context, input: string | undefined) => {
  const { message } = ctx;

  const rawUrl = input?.trim();
  if (!rawUrl) {
    await replyNotice(message, ctx.builder, "[ Enjin ] Missing url to curl.");
    return;
  }

  try {
    let currentUrl = new URL(rawUrl);
    let res: Response | null = null;

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const blocked = await assertSafeUrl(currentUrl);
      if (blocked) {
        await replyNotice(message, ctx.builder, blocked);
        return;
      }

      res = await fetch(currentUrl.toString(), {
        redirect: "manual",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        const redirectBody: { cancel(): Promise<unknown> } | null = res.body;
        await redirectBody?.cancel().catch(() => {});

        if (!location) break;
        if (hop === MAX_REDIRECTS) {
          await replyNotice(message, ctx.builder, "[ Enjin ] Too many redirects.");
          return;
        }

        currentUrl = new URL(location, currentUrl);
        continue;
      }

      break;
    }

    if (!res) {
      await replyNotice(message, ctx.builder, "[ Enjin ] Request failed.");
      return;
    }

    if (!res.ok) {
      const errorBody: { cancel(): Promise<unknown> } | null = res.body;
      await errorBody?.cancel().catch(() => {});
      await replyNotice(message, ctx.builder, `[ Enjin ] HTTP ${res.status}: ${res.statusText}`);
      return;
    }

    const { text, error } = await readLimitedText(res);
    if (error) {
      await replyNotice(message, ctx.builder, error);
      return;
    }

    await sendResult(message, text ?? "", ctx.secrets, client.token, "js", ctx.builder);
  } catch (err: unknown) {
    await sendResult(message, err, ctx.secrets, client.token, "js", ctx.builder);
  }
};
