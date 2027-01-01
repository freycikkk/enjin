import {
  ChannelType,
  GuildDefaultMessageNotifications,
  GuildExplicitContentFilter,
  GuildMFALevel,
  GuildNSFWLevel,
  GuildPremiumTier,
  GuildVerificationLevel,
} from "discord.js";
import { getGuildId } from "../core/context.js";
import { InfoReport } from "../reports/InfoReport.js";
import { sendReport } from "../ui/responder.js";
import { replyNotice } from "../ui/transport.js";
import { cacheSize } from "../utils/access.js";
import { fetchGuild, fetchUser } from "../utils/discordLookup.js";
import { clip, date, enumName, flags, list, num, str, yn } from "../utils/format.js";
import { parseSnowflake, snowflakeTime } from "../utils/snowflake.js";

import type { Context } from "../core/context.js";
import type { Client, Guild } from "discord.js";

/**
 * `guild [id]` (alias: `server`)
 * Displays detailed guild info from cache, REST fetch, or public preview fallback.
 */
export async function guild(client: Client, ctx: Context, input: string | undefined): Promise<void> {
  const trimmed = input?.trim();
  const parsed = parseSnowflake(trimmed);
  if (trimmed && !parsed) {
    await replyNotice(ctx, "[ Enjin ] Invalid guild id.");
    return;
  }

  const id = parsed ?? getGuildId(ctx);
  if (!id) {
    await replyNotice(ctx, "[ Enjin ] Missing guild id.");
    return;
  }

  const target = await fetchGuild(client, id);
  if (!target) {
    await previewFallback(client, ctx, id);
    return;
  }

  if (target.channels.cache.size === 0) {
    await target.channels.fetch().catch(() => null);
  }

  const me = target.members.me ?? (await target.members.fetchMe().catch(() => null));
  const owner = await fetchUser(client, target.ownerId);

  const report = new InfoReport(`Guild: ${target.name}`)
    .section("General")
    .field("Name", target.name)
    .field("ID", target.id)
    .field("Created", date(target.createdAt))
    .field("Owner", owner ? `${owner.username} (${owner.id})` : target.ownerId)
    .field("Description", clip(target.description))
    .field("Locale", target.preferredLocale)
    .field("Vanity URL", target.vanityURLCode ? `discord.gg/${target.vanityURLCode}` : "None")
    .field("Partnered", yn(target.partnered))
    .field("Verified", yn(target.verified))
    .field("Large", yn(target.large))
    .field("Available", yn(target.available))
    .field("Shard ID", target.shardId)
    .section("Members")
    .field("Member Count", num(target.memberCount))
    .field("Approx Members", num(target.approximateMemberCount))
    .field("Approx Online", num(target.approximatePresenceCount))
    .field("Max Members", num(target.maximumMembers))
    .field("Members Cached", num(target.members.cache.size))
    .field("Bot Joined", date(me?.joinedAt))
    .section("Content Counts")
    .field("Channels", channelBreakdown(target))
    .field("Roles", num(target.roles.cache.size))
    .field("Highest Role", str(target.roles.highest.name))
    .field("Emojis", emojiBreakdown(target))
    .field("Stickers", num(target.stickers.cache.size))
    .field("Scheduled Events", num(cacheSize(target, "scheduledEvents")))
    .section("Boosts")
    .field("Tier", enumName(GuildPremiumTier, target.premiumTier))
    .field("Boosts", num(target.premiumSubscriptionCount))
    .field("Progress Bar", yn(target.premiumProgressBarEnabled))
    .section("Moderation")
    .field("Verification", enumName(GuildVerificationLevel, target.verificationLevel))
    .field("Explicit Filter", enumName(GuildExplicitContentFilter, target.explicitContentFilter))
    .field("2FA Required", enumName(GuildMFALevel, target.mfaLevel))
    .field("NSFW Level", enumName(GuildNSFWLevel, target.nsfwLevel))
    .field("Default Notifs", enumName(GuildDefaultMessageNotifications, target.defaultMessageNotifications))
    .section("Special Channels")
    .field("System", str(target.systemChannelId))
    .field("Rules", str(target.rulesChannelId))
    .field("Updates", str(target.publicUpdatesChannelId))
    .field("AFK", target.afkChannelId ? `${target.afkChannelId} (${target.afkTimeout}s timeout)` : "None")
    .field("Widget", target.widgetEnabled ? `Enabled (channel ${str(target.widgetChannelId)})` : "Disabled")
    .section("Assets")
    .field("Icon", str(target.iconURL({ size: 1024 })))
    .field("Banner", str(target.bannerURL({ size: 1024 })))
    .field("Splash", str(target.splashURL({ size: 1024 })))
    .field("Discovery Splash", str(target.discoverySplashURL({ size: 1024 })))
    .section("Bot In This Guild")
    .field("Nickname", str(me?.nickname))
    .field("Administrator", yn(me?.permissions.has("Administrator")))
    .field("Top Role", str(me?.roles.highest.name))
    .section("Features")
    .field("Count", target.features.length)
    .field("List", flags(target.features))
    .field("Max Video Users", num(target.maxVideoChannelUsers));

  await sendReport(ctx, report, client.token);
}

function channelBreakdown(target: Guild): string {
  const counts = new Map<string, number>();

  for (const ch of target.channels.cache.values()) {
    const name = enumName(ChannelType, ch.type);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }

  if (counts.size === 0) return "0";
  const parts = [...counts.entries()].map(([name, count]) => `${name} ${count}`);
  return `${target.channels.cache.size} (${list(parts, 12)})`;
}

function emojiBreakdown(target: Guild): string {
  const all = target.emojis.cache;
  const animated = all.filter((e) => e.animated === true).size;
  return `${all.size} (Static ${all.size - animated}, Animated ${animated})`;
}

async function previewFallback(client: Client, ctx: Context, id: string): Promise<void> {
  try {
    const preview = await client.fetchGuildPreview(id);

    const report = new InfoReport(`Guild Preview: ${preview.name}`)
      .section("Public Preview (bot is not in this guild)")
      .field("Name", preview.name)
      .field("ID", preview.id)
      .field("Created", date(snowflakeTime(preview.id)))
      .field("Description", clip(preview.description))
      .field("Approx Members", num(preview.approximateMemberCount))
      .field("Approx Online", num(preview.approximatePresenceCount))
      .field("Emojis", num(preview.emojis.size))
      .field("Stickers", num(preview.stickers.size))
      .field("Icon", str(preview.iconURL({ size: 1024 })))
      .field("Features", flags(preview.features));

    await sendReport(ctx, report, client.token);
  } catch {
    await replyNotice(
      ctx,
      `[ Enjin ] Guild not found. The bot is not in it and it is not public.\nID created: ${date(snowflakeTime(id))}`
    );
  }
}
