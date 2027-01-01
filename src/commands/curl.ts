import { safeFetch } from "../security/network.js";
import { sendResult } from "../ui/responder.js";
import { replyNotice } from "../ui/transport.js";

import type { Context } from "../core/context.js";
import type { Client } from "discord.js";

/**
 * `curl <url>`
 * Performs an SSRF-hardened HTTP(S) GET request with DNS pinning, redirect
 * validation, an overall timeout deadline, and a strict byte limit.
 */
export async function curl(client: Client, ctx: Context, input: string | undefined): Promise<void> {
  const rawUrl = input?.trim();
  if (!rawUrl) {
    await replyNotice(ctx, "[ Enjin ] Missing url to curl.");
    return;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch (err: unknown) {
    await sendResult(ctx, err, client.token, { lang: "js" });
    return;
  }

  try {
    const result = await safeFetch(parsedUrl);
    if (!result.ok) {
      await replyNotice(ctx, result.message);
      return;
    }

    await sendResult(ctx, result.text, client.token, { lang: "js" });
  } catch (err: unknown) {
    await sendResult(ctx, err, client.token, { lang: "js" });
  }
}
