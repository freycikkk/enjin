import { broadcastEvalAll } from "../core/sharding.js";
import { InfoReport } from "../reports/InfoReport.js";
import { sendReport } from "../ui/responder.js";
import { list, num } from "../utils/format.js";

import type { Context } from "../core/context.js";
import type { Client } from "discord.js";

/** Every numeric counter collected per shard. */
interface CacheCounts {
  guilds: number;
  users: number;
  channels: number;
  emojis: number;
  threads: number;
  dmChannels: number;
  commands: number;
  voiceAdapters: number;
  members: number;
  roles: number;
  stickers: number;
  presences: number;
  voiceStates: number;
  invites: number;
  bans: number;
  scheduledEvents: number;
  stageInstances: number;
  autoModRules: number;
  messages: number;
  reactions: number;
}

const CACHE_KEYS: readonly (keyof CacheCounts)[] = [
  "guilds",
  "users",
  "channels",
  "emojis",
  "threads",
  "dmChannels",
  "commands",
  "voiceAdapters",
  "members",
  "roles",
  "stickers",
  "presences",
  "voiceStates",
  "invites",
  "bans",
  "scheduledEvents",
  "stageInstances",
  "autoModRules",
  "messages",
  "reactions",
];

/**
 * SERIALIZED via `broadcastEval`: MUST remain 100% self-contained
 * (no imports, no outer module closures).
 */
const collectCounts = (client: Client): CacheCounts => {
  const counts = {
    guilds: client.guilds.cache.size,
    users: client.users.cache.size,
    channels: client.channels.cache.size,
    emojis: client.emojis.cache.size,
    threads: 0,
    dmChannels: 0,
    commands: client.application?.commands.cache.size ?? 0,
    voiceAdapters: client.voice?.adapters?.size ?? 0,
    members: 0,
    roles: 0,
    stickers: 0,
    presences: 0,
    voiceStates: 0,
    invites: 0,
    bans: 0,
    scheduledEvents: 0,
    stageInstances: 0,
    autoModRules: 0,
    messages: 0,
    reactions: 0,
  };

  for (const guild of client.guilds.cache.values()) {
    counts.members += guild.members.cache.size;
    counts.roles += guild.roles.cache.size;
    counts.stickers += guild.stickers.cache.size;
    counts.presences += guild.presences.cache.size;
    counts.voiceStates += guild.voiceStates.cache.size;
    counts.invites += guild.invites.cache.size;
    counts.bans += guild.bans.cache.size;
    counts.scheduledEvents += guild.scheduledEvents.cache.size;
    counts.stageInstances += guild.stageInstances.cache.size;
    counts.autoModRules += guild.autoModerationRules.cache.size;
  }

  for (const channel of client.channels.cache.values()) {
    if (channel.isThread()) counts.threads++;
    if (channel.isDMBased()) counts.dmChannels++;

    if ("messages" in channel && channel.messages?.cache) {
      counts.messages += channel.messages.cache.size;
      for (const msg of channel.messages.cache.values()) counts.reactions += msg.reactions.cache.size;
    }
  }

  return counts;
};

function createEmptyCounts(): CacheCounts {
  return {
    guilds: 0,
    users: 0,
    channels: 0,
    emojis: 0,
    threads: 0,
    dmChannels: 0,
    commands: 0,
    voiceAdapters: 0,
    members: 0,
    roles: 0,
    stickers: 0,
    presences: 0,
    voiceStates: 0,
    invites: 0,
    bans: 0,
    scheduledEvents: 0,
    stageInstances: 0,
    autoModRules: 0,
    messages: 0,
    reactions: 0,
  };
}

function sumCounts(all: readonly CacheCounts[]): CacheCounts {
  const total = createEmptyCounts();
  for (const item of all) {
    for (const key of CACHE_KEYS) {
      total[key] += item[key];
    }
  }
  return total;
}

function countTotal(counts: CacheCounts): number {
  let sum = 0;
  for (const key of CACHE_KEYS) {
    sum += counts[key];
  }
  return sum;
}

function addCounts(report: InfoReport, c: CacheCounts): void {
  const total = countTotal(c);

  report
    .section("Client Cache")
    .field("Guilds", num(c.guilds))
    .field("Users", num(c.users))
    .field("Channels", num(c.channels))
    .field("  of which threads", num(c.threads))
    .field("  of which DMs", num(c.dmChannels))
    .field("Emojis", num(c.emojis))
    .field("Application Commands", num(c.commands))
    .field("Voice Adapters", num(c.voiceAdapters))
    .section("Guild Caches (all guilds combined)")
    .field("Members", num(c.members))
    .field("Roles", num(c.roles))
    .field("Stickers", num(c.stickers))
    .field("Presences", num(c.presences))
    .field("Voice States", num(c.voiceStates))
    .field("Invites", num(c.invites))
    .field("Bans", num(c.bans))
    .field("Scheduled Events", num(c.scheduledEvents))
    .field("Stage Instances", num(c.stageInstances))
    .field("AutoMod Rules", num(c.autoModRules))
    .section("Message Caches")
    .field("Messages", num(c.messages))
    .field("Reactions", num(c.reactions))
    .section("Summary")
    .field("Total Cached Objects", num(total))
    .field("Avg Members / Guild", c.guilds ? (c.members / c.guilds).toFixed(1) : "N/A")
    .field("Avg Messages / Channel", c.channels ? (c.messages / c.channels).toFixed(1) : "N/A");
}

async function buildCacheReport(client: Client): Promise<InfoReport> {
  const local = collectCounts(client);
  const report = new InfoReport("Cache Report");

  addCounts(report, local);

  const biggest = [...client.guilds.cache.values()]
    .sort((a, b) => b.members.cache.size - a.members.cache.size)
    .slice(0, 5)
    .map((g) => `${g.name} (${num(g.members.cache.size)})`);

  report
    .section("Biggest Member Caches")
    .field("Top 5", list(biggest, 5))
    .section("Cache Settings")
    .field("Sweepers Configured", list(Object.keys(client.options.sweepers ?? {})));

  const unit = "Shard";
  try {
    const all = await broadcastEvalAll<CacheCounts>(client, collectCounts);
    if (all) {
      // Preserve original shard indices even if an entry returned null/undefined.
      const indexed = all
        .map((entry, idx) => ({ idx, entry }))
        .filter((pair): pair is { idx: number; entry: CacheCounts } => Boolean(pair.entry));

      if (indexed.length > 1) {
        const total = sumCounts(indexed.map((pair) => pair.entry));
        report
          .section(`All ${unit}s Combined`)
          .field("Guilds", num(total.guilds))
          .field("Users", num(total.users))
          .field("Channels", num(total.channels))
          .field("Members", num(total.members))
          .field("Messages", num(total.messages))
          .field("Reactions", num(total.reactions));

        report.section(`Per ${unit}`);
        for (const { idx, entry } of indexed) {
          report.field(
            `${unit} #${idx}`,
            `${num(entry.guilds)} guilds | ${num(entry.users)} users | ${num(entry.members)} members | ${num(entry.messages)} msgs`
          );
        }
      }
    }
  } catch (err: unknown) {
    report.section(`All ${unit}s Combined`).field("Error", err instanceof Error ? err.message : String(err));
  }

  return report;
}

/**
 * `cache`
 * Counts cached Discord objects locally and, when sharded, combined across shards.
 */
export async function cache(client: Client, ctx: Context): Promise<void> {
  const report = await buildCacheReport(client);
  await sendReport(ctx, report, client.token, {
    onRefresh: () => buildCacheReport(client),
  });
}
