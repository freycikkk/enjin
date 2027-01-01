import {
  ContainerBuilder,
  EmbedBuilder,
  GatewayIntentBits,
  IntentsBitField,
  MessageFlags,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  version as djsVersion,
} from "discord.js";
import { logError } from "../core/logger.js";
import { broadcastEvalAll, getShardInfo } from "../core/sharding.js";
import { PACKAGE_VERSION } from "../core/version.js";
import { TextReport } from "../reports/TextReport.js";
import { ENJIN_ACCENT_COLOR } from "../ui/constants.js";
import { sendReply } from "../ui/transport.js";
import { formatRelativeTimestamp } from "../utils/dateFormatting.js";
import { bytes, percent } from "../utils/format.js";

import type { Context } from "../core/context.js";
import type { Client } from "discord.js";

const PRIVILEGED_INTENTS = [
  GatewayIntentBits.GuildPresences,
  GatewayIntentBits.GuildMembers,
  GatewayIntentBits.MessageContent,
] as const;

const SHARD_LABELS = { djs: "DJS", none: "None" } as const;

interface ShardCacheCounts {
  readonly guilds: number;
  readonly users: number;
}

/**
 * Default overview command when only the alias (`!enjin`) is invoked.
 * Displays versions, uptime, latency, memory, CPU, sharding, cache sizes, and intents.
 */
export async function defaultStatus(client: Client, ctx: Context): Promise<void> {
  const info = getShardInfo(client);
  const intents = new IntentsBitField(client.options.intents);
  const processStart = Date.now() - process.uptime() * 1000;

  const mem = process.memoryUsage();
  const cpu = process.cpuUsage();

  const cpuUser = (cpu.user / 1000).toFixed(1);
  const cpuSys = (cpu.system / 1000).toFixed(1);

  const shardType = SHARD_LABELS[info.shardType];
  const shardCount =
    info.shardType === "djs"
      ? String(client.shard?.count ?? client.options.shardCount ?? 1)
      : "1 (Single Shard By Default)";

  let globalGuilds: number | null = null;
  let globalUsers: number | null = null;

  try {
    const results = await broadcastEvalAll<ShardCacheCounts>(client, (c) => ({
      guilds: c.guilds.cache.size,
      users: c.users.cache.size,
    }));

    if (results) {
      const valid = results.filter((entry): entry is ShardCacheCounts => Boolean(entry));
      if (valid.length > 0) {
        globalGuilds = valid.reduce((sum, item) => sum + item.guilds, 0);
        globalUsers = valid.reduce((sum, item) => sum + item.users, 0);
      }
    }
  } catch (err: unknown) {
    logError("default:broadcastEval", err);
  }

  const intentInfo = PRIVILEGED_INTENTS.map(
    (intent) => `${GatewayIntentBits[intent]}:${intents.has(intent) ? " Enabled" : " Disabled"}`
  ).join(" | ");

  const uptimeText = formatRelativeTimestamp(processStart);
  const readyText = client.readyAt ? formatRelativeTimestamp(client.readyAt) : "Not ready";
  const pingText = client.ws.ping >= 0 ? `${client.ws.ping} ms` : "N/A";
  const memText = `${bytes(mem.rss)} RSS | Heap ${bytes(mem.heapUsed)} / ${bytes(mem.heapTotal)} (${percent(mem.heapUsed, mem.heapTotal)})`;
  const cpuText = `${cpuUser} ms user | ${cpuSys} ms sys`;
  const guildsText =
    globalGuilds !== null ? `${globalGuilds} (global cache)` : `${client.guilds.cache.size} (local cache)`;
  const usersText = globalUsers !== null ? `${globalUsers} (global cache)` : `${client.users.cache.size} (local cache)`;

  if (ctx.builder === "embed") {
    const embed = new EmbedBuilder()
      .setColor(ENJIN_ACCENT_COLOR)
      .setTitle(`Enjin v${PACKAGE_VERSION}`)
      .setDescription(
        `Node ${process.version} | discord.js ${djsVersion} | ${process.platform} | PID ${process.pid} | PPID ${process.ppid}`
      )
      .addFields(
        { name: "Uptime", value: uptimeText, inline: true },
        { name: "Ready", value: readyText, inline: true },
        { name: "WS Ping", value: pingText, inline: true },
        { name: "Memory", value: memText, inline: false },
        { name: "CPU", value: cpuText, inline: true },
        { name: "Sharding", value: `${shardType} (${shardCount})`, inline: true },
        { name: "Cache", value: `Guilds: ${guildsText} | Users: ${usersText}`, inline: false },
        { name: "Intents", value: intentInfo, inline: false }
      );

    await sendReply(ctx, { embeds: [embed] });
    return;
  }

  if (ctx.builder === "container") {
    const container = new ContainerBuilder()
      .setAccentColor(ENJIN_ACCENT_COLOR)
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `### Enjin v${PACKAGE_VERSION}\n-# Node ${process.version} | discord.js ${djsVersion} | OS ${process.platform} | PID ${process.pid} | PPID ${process.ppid}`
        )
      )
      .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `Uptime: ${uptimeText}\nReady: ${readyText}\nWS Ping: ${pingText}\nMemory: ${memText}\nCPU: ${cpuText}`
        )
      )
      .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `Sharding: ${shardType} (${shardCount})\nGuilds: ${guildsText}\nUsers: ${usersText}\nIntents: ${intentInfo}`
        )
      );

    await sendReply(ctx, { components: [container], flags: MessageFlags.IsComponentsV2 });
    return;
  }

  const report = new TextReport()
    .line(`Enjin v${PACKAGE_VERSION}`)
    .line(`Node ${process.version} • discord.js ${djsVersion}`)
    .line(`OS ${process.platform} • PID ${process.pid} • PPID ${process.ppid}`)
    .blank()
    .line(`Uptime: ${uptimeText}`)
    .line(`Ready: ${readyText}`)
    .line(`WS Ping: ${pingText}`)
    .blank()
    .line(`Memory: ${memText}`)
    .line(`CPU: ${cpuText}`)
    .blank()
    .line(`Sharding Type: ${shardType}`)
    .line(`Shard Count: ${shardCount}`)
    .blank()
    .line(`Guilds: ${guildsText}`)
    .line(`Users: ${usersText}`)
    .blank()
    .line(`Intents: ${intentInfo}`);

  await sendReply(ctx, { content: report.render() });
}
