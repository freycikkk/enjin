import { ChannelType, ForumLayoutType, SortOrderType, VideoQualityMode } from "discord.js";
import { getChannelId } from "../core/context.js";
import { InfoReport } from "../reports/InfoReport.js";
import { sendReport } from "../ui/responder.js";
import { replyNotice } from "../ui/transport.js";
import { cacheSize, isUnknownArray, read, readBool, readNum, readStr } from "../utils/access.js";
import { fetchChannel } from "../utils/discordLookup.js";
import { clip, date, duration, enumName, flags, list, num, str, yn } from "../utils/format.js";
import { parseSnowflake } from "../utils/snowflake.js";

import type { Context } from "../core/context.js";
import type { Channel, Client } from "discord.js";

/**
 * `channel [id]`
 * Displays detailed info about any channel (text, voice, thread, forum, media, DM)
 * using native discord.js type guards for type-specific sections.
 */
export async function channel(client: Client, ctx: Context, input: string | undefined): Promise<void> {
  const trimmed = input?.trim();
  const isGuildLink = Boolean(trimmed?.includes("/channels/") && !trimmed.includes("/channels/@me/"));
  const parsed = parseSnowflake(trimmed, isGuildLink ? 1 : 0);

  if (trimmed && !parsed) {
    await replyNotice(ctx, "[ Enjin ] Invalid channel id.");
    return;
  }

  const id = parsed ?? getChannelId(ctx);
  const target = await fetchChannel(client, id);

  if (!target) {
    await replyNotice(ctx, "[ Enjin ] Channel not found. The bot can't see it or the id is wrong.");
    return;
  }

  const type = enumName(ChannelType, target.type);
  const name = "name" in target && typeof target.name === "string" ? target.name : undefined;
  const guildRef = "guild" in target ? target.guild : undefined;
  const parentId = "parentId" in target ? target.parentId : undefined;
  const position = "position" in target && typeof target.position === "number" ? target.position : undefined;

  const report = new InfoReport(`Channel: ${str(name ?? target.id)}`)
    .section("General")
    .field("Name", str(name))
    .field("ID", target.id)
    .field("Type", `${type} (${target.type})`)
    .field("Created", date(target.createdAt))
    .field("URL", target.url)
    .field("Guild", guildRef ? `${guildRef.name} (${guildRef.id})` : "None (DM)")
    .field("Parent", str(parentId))
    .field("Position", str(position))
    .field("Flags", flags(channelFlags(target)));

  const topic = readStr(target, "topic");
  const nsfw = readBool(target, "nsfw");
  if (topic !== undefined || nsfw !== undefined) {
    report
      .section("Text Settings")
      .field("Topic", clip(topic))
      .field("NSFW", yn(nsfw))
      .field("Slowmode", slowmode(readNum(target, "rateLimitPerUser")))
      .field("Default Auto-Archive", archiveMinutes(readNum(target, "defaultAutoArchiveDuration")))
      .field("Last Message ID", str(readStr(target, "lastMessageId")))
      .field("Last Pin", date(readNum(target, "lastPinTimestamp")));
  }

  if (target.isVoiceBased()) {
    const userLimit = target.userLimit;
    report
      .section("Voice Settings")
      .field("Bitrate", `${Math.round(target.bitrate / 1000)} kbps`)
      .field("User Limit", userLimit > 0 ? num(userLimit) : "Unlimited")
      .field("Region", str(target.rtcRegion ?? "Automatic"))
      .field(
        "Video Quality",
        target.videoQualityMode !== null ? enumName(VideoQualityMode, target.videoQualityMode) : "N/A"
      )
      .field("Members Inside", num(target.members.size));
  }

  if (target.isThread()) {
    report
      .section("Thread")
      .field("Archived", yn(target.archived))
      .field("Locked", yn(target.locked))
      .field("Owner ID", str(target.ownerId))
      .field("Auto-Archive", archiveMinutes(target.autoArchiveDuration ?? undefined))
      .field("Archived At", date(target.archiveTimestamp))
      .field("Messages", num(target.messageCount))
      .field("Total Sent", num(target.totalMessageSent))
      .field("Members", num(target.memberCount))
      .field("Invitable", yn(target.invitable))
      .field("Applied Tags", list(target.appliedTags));
  }

  if (target.type === ChannelType.GuildForum || target.type === ChannelType.GuildMedia) {
    report
      .section("Forum")
      .field("Tags", list(target.availableTags.map((t) => t.name)))
      .field(
        "Default Layout",
        "defaultForumLayout" in target ? enumName(ForumLayoutType, target.defaultForumLayout) : "N/A"
      )
      .field(
        "Default Sort",
        target.defaultSortOrder !== null ? enumName(SortOrderType, target.defaultSortOrder) : "N/A"
      )
      .field(
        "Default Reaction",
        target.defaultReactionEmoji ? str(target.defaultReactionEmoji.name ?? target.defaultReactionEmoji.id) : "None"
      )
      .field("Thread Slowmode", slowmode(target.defaultThreadRateLimitPerUser ?? undefined));
  }

  if (target.type === ChannelType.DM && target.recipient) {
    report.section("Direct Message").field("Recipient", `${target.recipient.username} (${target.recipient.id})`);
  }

  report
    .section("Cache")
    .field("Messages Cached", num(cacheSize(target, "messages")))
    .field("Threads Cached", num(cacheSize(target, "threads")))
    .field("Permission Overwrites", num(cacheSize(target, "permissionOverwrites")));

  report.section("Bot Permissions").field("In This Channel", botPermissions(client, target));

  await sendReport(ctx, report, client.token);
}

function channelFlags(target: Channel): string[] {
  const bitfield = read(target, "flags");
  const toArray = read(bitfield, "toArray");
  if (typeof toArray !== "function") return [];

  const result: unknown = toArray.call(bitfield);
  if (!isUnknownArray(result)) return [];
  return result.filter((item): item is string => typeof item === "string");
}

function slowmode(seconds: number | undefined): string {
  if (seconds === undefined) return "N/A";
  return seconds === 0 ? "Off" : duration(seconds * 1000);
}

function archiveMinutes(minutes: number | undefined): string {
  if (minutes === undefined) return "N/A";
  return duration(minutes * 60_000);
}

function botPermissions(client: Client, target: Channel): string {
  if (target.isDMBased() || !client.user) return "N/A";

  try {
    const permissions = target.permissionsFor(client.user);
    const names = permissions?.toArray() ?? [];
    return names.length > 0 ? `${names.length} (${flags(names, 40)})` : "None / not visible";
  } catch {
    return "N/A";
  }
}
