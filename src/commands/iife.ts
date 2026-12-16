import { replyNotice } from "../utils/ui.js";
import { sendResult } from "../utils/respond.js";
import { CodeBlock } from "../utils/codeBlock.js";
import { parseEvalFlags } from "../utils/evalFlags.js";

import type { Client } from "discord.js";
import type { Context } from "../interface/Context.js";

/**
 * `iife [--depth=N] [--json] [--silent] [--file] <code>`
 * Like `js`, but the code runs inside its own async function, so you can use
 * `await` and `return` at the top level and your variables don't leak out.
 */
export const iife = async (client: Client, ctx: Context, rawCode: string | undefined) => {
  const { message } = ctx;
  void message;

  if (!rawCode?.trim()) {
    await replyNotice(ctx, ctx.builder, "[ Enjin ] Missing code to execute.");
    return;
  }

  const { code: rawBody, depth, json, silent, file } = parseEvalFlags(rawCode);
  const parsed = CodeBlock.parse(rawBody);
  const code = (parsed?.content ?? rawBody).trim();
  if (!code) {
    await replyNotice(ctx, ctx.builder, "[ Enjin ] Missing code to execute.");
    return;
  }

  const started = performance.now();

  try {
    let fn: () => Promise<unknown>;

    try {
      // Compile as an expression first without running it, so runtime SyntaxErrors don't run twice.
      fn = eval(`(async () => {\nreturn (\n${code}\n);\n})`);
    } catch (err: unknown) {
      if (!(err instanceof SyntaxError)) throw err;
      fn = eval(`(async () => {\n${code}\n})`);
    }

    let result: unknown = await fn();
    const durationMs = performance.now() - started;
    if (silent) return;

    if (typeof result === "function") result = result.toString();
    await sendResult(ctx, result, ctx.secrets, client.token, {
      lang: "js",
      ...(ctx.builder ? { builder: ctx.builder } : {}),
      durationMs,
      ...(depth !== undefined ? { depth } : {}),
      json,
      file,
    });
  } catch (err: unknown) {
    const durationMs = performance.now() - started;
    await sendResult(ctx, err, ctx.secrets, client.token, {
      lang: "js",
      ...(ctx.builder ? { builder: ctx.builder } : {}),
      durationMs,
      ...(depth !== undefined ? { depth } : {}),
      file,
    });
  }
};
