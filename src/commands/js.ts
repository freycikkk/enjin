import { getReplyMessage } from "../core/context.js";
import { sendResult } from "../ui/responder.js";
import { replyNotice } from "../ui/transport.js";
import { parseEvalInput, runDirectEval } from "../utils/eval.js";

import type { Context } from "../core/context.js";
import type { Client } from "discord.js";

/**
 * `js [--depth=N] [--json] [--silent] [--file] <code>`
 * Evaluates JavaScript with `client`, `ctx`, and `message` in scope.
 * Promises are awaited and fenced code blocks are unwrapped first.
 */
export async function js(client: Client, ctx: Context, rawCode: string | undefined): Promise<void> {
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
    let result = await runDirectEval(client, ctx, getReplyMessage(ctx), body);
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
    // Intentionally omit `json` on error so `Error` instances inspect cleanly instead of `{}`.
    await sendResult(ctx, err, client.token, {
      lang: "js",
      durationMs,
      ...(depth !== undefined ? { depth } : {}),
      file,
    });
  }
}
