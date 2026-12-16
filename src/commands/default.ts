import { TextReport } from "../class/TextReport.js";
import pkg from "../../package.json" with { type: "json" };
import { DateFormatting } from "../utils/DateFormatting.js";
import { ENJIN_ACCENT_COLOR, sendContextReply } from "../utils/ui.js";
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

import type { Client } from "discord.js";
import type { Context } from "../interface/Context.js";
import type { EngineClient } from "../interface/EnjinClient.js";

// Intents shown in the overview. These are the privileged ones that people most often forget to enable.
const INTENTS = [GatewayIntentBits.GuildPresences, GatewayIntentBits.GuildMembers, GatewayIntentBits.MessageContent];

/**
 * Runs when you type just the alias (`!enjin`) with no engine.
 * Replies with a compact status overview: versions, uptime, ping, memory,
 * CPU, sharding, cache sizes and intents.
 */
export const Default = async (client: Client, ctx: Context) => {
  const { version } = pkg;

  const engineClient = client as EngineClient;
  const meta = engineClient.__Enjin;

  const intents = new IntentsBitField(client.options.intents);

  // Uptime is shown as a Discord timestamp, so work out when the process started.
  const now = Date.now();
  const processStart = now - process.uptime() * 1000;

  // Raw numbers are in bytes / microseconds, converted to MB / ms below.
  const mem = process.memoryUsage();
  const cpu = process.cpuUsage();

  const rss = (mem.rss / 1024 / 1024).toFixed(1);
  const heapUsed = (mem.heapUsed / 1024 / 1024).toFixed(1);
  const heapTotal = (mem.heapTotal / 1024 / 1024).toFixed(1);
  const heapPct = mem.heapTotal > 0 ? ((mem.heapUsed / mem.heapTotal) * 100).toFixed(1) : "0.0";

  const cpuUser = (cpu.user / 1000).toFixed(1);
  const cpuSys = (cpu.system / 1000).toFixed(1);

  const shardTypeLabel = { hybrid: "Hybrid", djs: "DJS", none: "None" } as const;
  const shardType = shardTypeLabel[meta?.shardType ?? "none"];
  const shardCount =
    meta?.shardType === "hybrid" ? String(meta.cluster?.info?.TOTAL_SHARDS ?? client.options.shardCount ?? 1)
    : meta?.shardType === "djs" ? String(client.shard?.count ?? client.options.shardCount ?? 1)
    : "1 (Single Shard By Default)";

  // When sharded, ask every shard / cluster for its numbers and add them up.
  // They stay null on a single process, and the report falls back to the local cache.
  let globalGuilds: number | null = null;
  let globalUsers: number | null = null;

  try {
    if (meta?.cluster) {
      const results = await meta.cluster.broadcastEval((c) => ({
        guilds: c.guilds.cache.size,
        users: c.users.cache.size,
      }));

      globalGuilds = results.reduce((a, b) => a + b.guilds, 0);
      globalUsers = results.reduce((a, b) => a + b.users, 0);
    } else if (client.shard) {
      const results = await client.shard.broadcastEval((c) => ({
        guilds: c.guilds.cache.size,
        users: c.users.cache.size,
      }));

      globalGuilds = results.reduce((a, b) => a + b.guilds, 0);
      globalUsers = results.reduce((a, b) => a + b.users, 0);
    }
  } catch (err: unknown) {
    // Shards may not be ready yet. Not worth failing the whole report over.
    console.error("[ Enjin ] ", err);
  }

  // "GuildMembers: Enabled | GuildPresences: Disabled | ..."
  const intentInfo = INTENTS.map((i) => `${GatewayIntentBits[i]}:${intents.has(i) ? " Enabled" : " Disabled"}`).join(
    " | "
  );

  const uptimeText = DateFormatting.relative(processStart);
  const readyText = client.readyAt ? DateFormatting.relative(client.readyAt) : "Not ready";
  const pingText = client.ws.ping >= 0 ? `${client.ws.ping} ms` : "N/A";
  const memText = `${rss} MB RSS | Heap ${heapUsed}/${heapTotal} MB (${heapPct}%)`;
  const cpuText = `${cpuUser} ms user | ${cpuSys} ms sys`;
  const guildsText =
    globalGuilds !== null ? `${globalGuilds} (global cache)` : `${client.guilds.cache.size} (local cache)`;
  const usersText = globalUsers !== null ? `${globalUsers} (global cache)` : `${client.users.cache.size} (local cache)`;

  const builder = ctx.builder ?? "legacy";

  if (builder === "embed") {
    const embed = new EmbedBuilder()
      .setColor(ENJIN_ACCENT_COLOR)
      .setTitle(`Enjin v${version}`)
      .setDescription(`Node ${process.version} | discord.js ${djsVersion} | ${process.platform} (PID ${process.pid})`)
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

    await sendContextReply(ctx, { embeds: [embed] });
    return;
  }

  if (builder === "container") {
    const container = new ContainerBuilder()
      .setAccentColor(ENJIN_ACCENT_COLOR)
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `### Enjin v${version}\n-# Node ${process.version} | discord.js ${djsVersion} | OS ${process.platform} | PID ${process.pid} | PPID ${process.ppid}`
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

    await sendContextReply(ctx, { components: [container], flags: MessageFlags.IsComponentsV2 });
    return;
  }

  const report = new TextReport()
    .line(`Enjin v${version}`)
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

  await sendContextReply(ctx, { content: report.render() });
};
