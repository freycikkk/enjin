import { replyNotice } from "../utils/ui.js";
import { sendResult } from "../utils/respond.js";
import { CodeBlock } from "../utils/codeBlock.js";
import util from "node:util";

import type { Client } from "discord.js";
import type { Context } from "../interface/Context.js";
import type { EngineClient } from "../interface/EnjinClient.js";

// util.inspect settings: show everything, one property per line.
const INSPECT_OPTIONS = { depth: Infinity, maxArrayLength: Infinity, breakLength: 80, compact: false } as const;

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
 * `shard <code>`  (alias: `cluster`)
 * Runs the code on EVERY shard / cluster with `broadcastEval` and shows each
 * result, plus a TOTAL on top. Numbers are summed and arrays are merged.
 *
 * The code gets `client` (the one of that shard) and can be an expression
 * (e.g. `client.guilds.cache.size`) or statements with `return`.
 */
export const shard = async (client: Client, ctx: Context, rawCode: string | undefined) => {
  const { message } = ctx;

  if (!rawCode?.trim()) {
    await replyNotice(message, ctx.builder, "[ Enjin ] Missing code to execute.");
    return;
  }

  const engineClient = client as EngineClient;
  const meta = engineClient.__Enjin;

  // No sharding in use, there is nobody to broadcast to.
  if (!meta || meta.shardType === "none") {
    await replyNotice(message, ctx.builder, "[ Enjin ] Shard manager not found.");
    return;
  }

  const parsed = CodeBlock.parse(rawCode);
  const code = (parsed?.content ?? rawCode).trim();
  if (!code) {
    await replyNotice(message, ctx.builder, "[ Enjin ] Missing code to execute.");
    return;
  }

  try {
    let results: unknown[];

    // The two sharding libraries have different APIs for the same thing.
    if (meta.shardType === "hybrid") {
      if (!meta.cluster) throw new Error("[ Enjin ] Cluster manager not ready.");
      results = await meta.cluster.broadcastEval(evalOnShard, { context: code });
    } else {
      if (!client.shard) throw new Error("[ Enjin ] Shard manager not ready.");
      results = await client.shard.broadcastEval(evalOnShard, { context: code });
    }

    // Shards that returned nothing (undefined) are left out of the total.
    const valid = results.filter((v) => v !== undefined);

    let total: unknown = valid;

    // All numbers -> add them. All arrays -> join them. Anything else is shown as a list.
    if (valid.length && isNumberArray(valid)) {
      total = valid.reduce((a, b) => a + b, 0);
    } else if (valid.length && isNestedArray(valid)) {
      total = valid.flat();
    }

    const unit = meta.shardType === "hybrid" ? "CLUSTER" : "SHARD";

    const output = [
      "// TOTAL",
      util.inspect(total, INSPECT_OPTIONS),
      "",
      ...results.map((value, index) => `// #${index} ${unit}\n` + util.inspect(value, INSPECT_OPTIONS)),
    ].join("\n\n");

    await sendResult(message, output, ctx.secrets, client.token, "js", ctx.builder);
  } catch (err: unknown) {
    await sendResult(message, err, ctx.secrets, client.token, "js", ctx.builder);
  }
};
