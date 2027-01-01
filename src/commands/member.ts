import { InfoReport } from "../reports/InfoReport.js";
import { sendReport } from "../ui/responder.js";
import { replyNotice } from "../ui/transport.js";
import { fetchGuild, fetchMember, fetchUser } from "../utils/discordLookup.js";
import { clip, date, flags, hex, list, str, yn } from "../utils/format.js";
import { extractSnowflakes, snowflakeTime } from "../utils/snowflake.js";

import type { Context } from "../core/context.js";
import type { Client } from "discord.js";

/**
 * `member <guildId> <userId>`
 * Displays guild-specific member data (nickname, join date, roles, permissions, voice, presence).
 */
export async function member(client: Client, ctx: Context, input: string | undefined): Promise<void> {
  const ids = extractSnowflakes(input);
  const guildId = ids[0];
  const userId = ids[1];

  if (!guildId || !userId) {
    await replyNotice(ctx, "[ Enjin ] Usage: `member <guildId> <userId>`");
    return;
  }

  const targetGuild = await fetchGuild(client, guildId);
  if (!targetGuild) {
    await replyNotice(ctx, "[ Enjin ] Guild not found. The bot has to be in it.");
    return;
  }

  const target = await fetchMember(targetGuild, userId, true);
  if (!target) {
    await replyNotice(
      ctx,
      `[ Enjin ] Member not found in ${targetGuild.name}.\nUser id created: ${date(snowflakeTime(userId))}`
    );
    return;
  }

  const account = (await fetchUser(client, userId, true)) ?? target.user;
  const roles = target.roles.cache
    .filter((r) => r.id !== targetGuild.id)
    .sort((a, b) => b.position - a.position)
    .map((r) => r.name);

  const permNames = target.permissions.toArray();
  const timeout = target.communicationDisabledUntil;

  const report = new InfoReport(`Member: ${target.displayName} in ${targetGuild.name}`)
    .section("Account")
    .field("Username", account.username)
    .field("User ID", account.id)
    .field("Created", date(account.createdAt))
    .field("Bot", yn(account.bot))
    .field("Public Flags", flags(account.flags?.toArray() ?? []))
    .field("Banner", str(account.bannerURL({ size: 1024 })))
    .section("Guild")
    .field("Guild", `${targetGuild.name} (${targetGuild.id})`)
    .field("Is Owner", yn(targetGuild.ownerId === target.id))
    .field("Nickname", str(target.nickname))
    .field("Display Name", target.displayName)
    .field("Joined", date(target.joinedAt))
    .field("Boosting Since", target.premiumSince ? date(target.premiumSince) : "Not boosting")
    .field("Guild Avatar", str(target.avatar ? target.displayAvatarURL({ size: 1024 }) : null))
    .field("Pending Screening", yn(target.pending))
    .field("Timed Out Until", timeout && timeout.getTime() > Date.now() ? date(timeout) : "No")
    .field("Colour", hex(target.displayColor))
    .field("Flags", flags(target.flags.toArray()))
    .section("Roles")
    .field("Highest Role", target.roles.highest.name)
    .field("Role Count", roles.length)
    .field("Roles", list(roles, 25))
    .section("Permissions")
    .field("Administrator", yn(target.permissions.has("Administrator")))
    .field("Count", permNames.length)
    .field("List", flags(permNames, 60))
    .section("Voice")
    .field("Channel", str(target.voice.channel?.name))
    .field("Muted / Deafened", `${yn(target.voice.mute)} / ${yn(target.voice.deaf)}`)
    .field("Streaming", yn(target.voice.streaming))
    .section("Presence")
    .field("Status", target.presence?.status ?? "Unknown (needs GuildPresences intent)")
    .field("Platforms", list(Object.keys(target.presence?.clientStatus ?? {})))
    .field("Activities", clip(target.presence?.activities.map((a) => a.name).join(", ")))
    .section("Bot Access")
    .field("Manageable", yn(target.manageable))
    .field("Kickable", yn(target.kickable))
    .field("Bannable", yn(target.bannable));

  await sendReport(ctx, report, client.token);
}
