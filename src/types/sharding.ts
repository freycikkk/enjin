/** Detected sharding runtime: native discord.js ShardingManager or single process. */
export type ShardType = "djs" | "none";

/** Cached sharding metadata associated with a Discord.js Client via WeakMap. */
export interface ShardInfo {
  readonly shardType: ShardType;
}
