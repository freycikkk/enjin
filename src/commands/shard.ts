import util from "node:util";
import { broadcastEvalWithContext, getShardInfo } from "../core/sharding.js";
import { DEFAULT_INSPECT_OPTIONS, sendResult } from "../ui/responder.js";
import { replyNotice } from "../ui/transport.js";
import { parseEvalInput } from "../utils/eval.js";

import type { Context } from "../core/context.js";
import type { Client } from "discord.js";

/**
 * SERIALIZED via `broadcastEval`: MUST remain 100% self-contained
 * (no imports, no outer module closures).
 */
const evalOnShard = async (client: Client, code: string): Promise<unknown> => {
  void client;
  let fn: () => Promise<unknown>;

  try {
    fn = eval(`(async () => {\nreturn (\n${code}\n);\n})`);
  } catch (err: unknown) {
    if (!(err instanceof SyntaxError)) throw err;
    fn = eval(`(async () => {\n${code}\n})`);
  }

  return fn();
};

function isNumberArray(values: unknown[]): values is number[] {
  return values.every((v) => typeof v === "number");
}

function isNestedArray(values: unknown[]): values is unknown[][] {
  return values.every((v) => Array.isArray(v));
}

/**
 * `shard <code>`
 * Evaluates code across every shard via `broadcastEval` and prints
 * a combined TOTAL (numbers summed, arrays flattened) plus each shard result.
 */
export async function shard(client: Client, ctx: Context, rawCode: string | undefined): Promise<void> {
  if (!rawCode?.trim()) {
    await replyNotice(ctx, "[ Enjin ] Missing code to execute.");
    return;
  }

  const info = getShardInfo(client);
  if (info.shardType === "none") {
    await replyNotice(ctx, "[ Enjin ] Shard manager not found.");
    return;
  }

  const { body, depth, json, silent, file } = parseEvalInput(rawCode);
  if (!body) {
    await replyNotice(ctx, "[ Enjin ] Missing code to execute.");
    return;
  }

  const started = performance.now();

  try {
    const results = await broadcastEvalWithContext(client, evalOnShard, body);
    if (results === null) {
      await replyNotice(ctx, "[ Enjin ] Shard manager not found.");
      return;
    }

    const durationMs = performance.now() - started;
    if (silent) return;

    const valid = results.filter((v) => v !== undefined);
    let total: unknown = valid;

    if (valid.length > 0 && isNumberArray(valid)) {
      total = valid.reduce((a, b) => a + b, 0);
    } else if (valid.length > 0 && isNestedArray(valid)) {
      total = valid.flat();
    }

    if (json) {
      await sendResult(ctx, { total, results }, client.token, {
        lang: "json",
        durationMs,
        ...(depth !== undefined ? { depth } : {}),
        json: true,
        file,
      });
      return;
    }

    const inspectOpts = depth !== undefined ? { ...DEFAULT_INSPECT_OPTIONS, depth } : DEFAULT_INSPECT_OPTIONS;
    const unit = "SHARD";

    const output = [
      "// TOTAL",
      util.inspect(total, inspectOpts),
      "",
      ...results.map((value, index) => `// #${index} ${unit}\n${util.inspect(value, inspectOpts)}`),
    ].join("\n\n");

    await sendResult(ctx, output, client.token, { lang: "js", durationMs, file });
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
