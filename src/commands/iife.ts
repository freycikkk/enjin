import { getReplyMessage } from "../core/context.js";
import { sendResult } from "../ui/responder.js";
import { replyNotice } from "../ui/transport.js";
import { parseEvalInput, runIifeEval } from "../utils/eval.js";

import type { Context } from "../core/context.js";
import type { Client } from "discord.js";

/**
 * `iife [--depth=N] [--json] [--silent] [--file] <code>`
 * Runs JavaScript inside its own async IIFE with `client`, `ctx`, and `message`
 * in scope. Supports top-level `await`/`return` and auto-returns single expressions.
 */
export async function iife(client: Client, ctx: Context, rawCode: string | undefined): Promise<void> {
  if (!rawCode?.trim()) {
    await replyNotice(ctx, "[ Enjin ] Missing code to execute.");
    return;
  }

  const { body, depth, json, silent, file } = parseEvalInput(rawCode);
  if (!body) {
    await replyNotice(ctx, "[ Enjin ] Missing code to execute.");
    return;
  }

  const started = performance.now();

  try {
    let result = await runIifeEval(client, ctx, getReplyMessage(ctx), body);
    const durationMs = performance.now() - started;
    if (silent) return;

    if (typeof result === "function") result = result.toString();
    await sendResult(ctx, result, client.token, {
      lang: "js",
      durationMs,
      ...(depth !== undefined ? { depth } : {}),
      json,
      file,
    });
  } catch (err: unknown) {
    const durationMs = performance.now() - started;
    await sendResult(ctx, err, client.token, {
      lang: "js",
      durationMs,
      ...(depth !== undefined ? { depth } : {}),
      file,
    });
  }
}
