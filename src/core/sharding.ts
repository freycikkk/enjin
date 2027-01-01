import { ShardClientUtil } from "discord.js";

import type { ShardInfo } from "../types/sharding.js";
import type { Client, Serialized } from "discord.js";

/** WeakMap storage avoids mutating discord.js `Client` instances with custom string keys. */
const shardRegistry = new WeakMap<Client, ShardInfo>();

/**
 * Detects how the bot is sharded:
 * - `"djs"`: native discord.js `ShardingManager` (`client.shard`)
 * - `"none"`: single-process bot
 */
export function detectShard(client: Client): ShardInfo {
  if (client.shard instanceof ShardClientUtil) {
    return { shardType: "djs" };
  }

  return { shardType: "none" };
}

/** Returns cached sharding info for `client`, detecting and caching it once if absent. */
export function getShardInfo(client: Client): ShardInfo {
  const existing = shardRegistry.get(client);
  if (existing) return existing;

  const detected = detectShard(client);
  shardRegistry.set(client, detected);
  return detected;
}

/**
 * Evaluates a self-contained function (no context) across every shard.
 * Returns `null` when the bot runs in a single process.
 */
export async function broadcastEvalAll<T>(
  client: Client,
  fn: (client: Client) => T | Promise<T>
): Promise<Serialized<T>[] | null> {
  const info = getShardInfo(client);
  if (info.shardType !== "djs") return null;

  if (!client.shard) throw new Error("[ Enjin ] Shard manager not ready.");
  return client.shard.broadcastEval(fn);
}

/**
 * Evaluates a self-contained function with serializable `context` across every shard.
 * Returns `null` when the bot runs in a single process.
 */
export async function broadcastEvalWithContext<T, C>(
  client: Client,
  fn: (client: Client, context: Serialized<C>) => T | Promise<T>,
  context: C
): Promise<Serialized<T>[] | null> {
  const info = getShardInfo(client);
  if (info.shardType !== "djs") return null;

  if (!client.shard) throw new Error("[ Enjin ] Shard manager not ready.");
  return client.shard.broadcastEval(fn, { context });
}
