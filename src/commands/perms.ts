import { cacheSize } from "../utils/access.js";
import { sendReport } from "../utils/respond.js";
import { InfoReport } from "../class/InfoReport.js";
import { flags, num, yn } from "../utils/format.js";
import { replyNotice, targetAuthorId, targetChannelId } from "../utils/ui.js";

import type { Context } from "../interface/Context.js";
import type { Client, GuildMember, Role } from "discord.js";

const KEY_PERMS = [
  "ViewChannel",
  "SendMessages",
  "ReadMessageHistory",
  "EmbedLinks",
  "AttachFiles",
  "ManageMessages",
  "ManageChannels",
  "Connect",
  "Speak",
] as const;

/**
 * `perms [channel] [user | role]`
 *
 * Computes effective permissions in a guild channel for a member or role,
 * and shows which permissions were granted or denied by channel overwrites.
 * Defaults to the current channel and the command author.
 */
export const perms = async (client: Client, ctx: Context, input: string | undefined) => {
  const trimmed = input?.trim();
  const ids = trimmed?.match(/\d{15,21}/g) ?? [];

  if (trimmed && !ids.length) {
    await replyNotice(ctx, ctx.builder, "[ Enjin ] Usage: `perms [channel] [user | role]`");
    return;
  }

  let channelId: string;
  let targetId: string;

  if (ids.length >= 2) {
    channelId = ids[0] ?? targetChannelId(ctx);
    targetId = ids[1] ?? targetAuthorId(ctx);
  } else if (ids.length === 1) {
    channelId = targetChannelId(ctx);
    targetId = ids[0] ?? targetAuthorId(ctx);
  } else {
    channelId = targetChannelId(ctx);
    targetId = targetAuthorId(ctx);
  }

  let channel = client.channels.cache.get(channelId);
  if (!channel) {
    channel = (await client.channels.fetch(channelId).catch(() => null)) ?? undefined;
  }

  if (!channel) {
    await replyNotice(ctx, ctx.builder, "[ Enjin ] Channel not found.");
    return;
  }

  if (channel.isDMBased()) {
    await replyNotice(ctx, ctx.builder, "[ Enjin ] Direct message channels do not have guild permissions.");
    return;
  }

  const guild = channel.guild;
  const isRoleMention = Boolean(trimmed?.includes(`<@&${targetId}>`));

  let roleTarget: Role | null = null;
  let memberTarget: GuildMember | null = null;

  if (isRoleMention) {
    roleTarget = guild.roles.cache.get(targetId) ?? (await guild.roles.fetch(targetId).catch(() => null));
  } else {
    memberTarget = guild.members.cache.get(targetId) ?? (await guild.members.fetch(targetId).catch(() => null));
    if (!memberTarget) {
      roleTarget = guild.roles.cache.get(targetId) ?? (await guild.roles.fetch(targetId).catch(() => null));
    }
  }

  const resolved =
    memberTarget ?
      {
        subject: memberTarget,
        guildPerms: memberTarget.permissions,
        label: `${memberTarget.user.username} (${memberTarget.id}) [Member]`,
      }
    : roleTarget ?
      {
        subject: roleTarget,
        guildPerms: roleTarget.permissions,
        label: `${roleTarget.name} (${roleTarget.id}) [Role]`,
      }
    : null;

  if (!resolved) {
    await replyNotice(ctx, ctx.builder, `[ Enjin ] Member or role \`${targetId}\` not found in ${guild.name}.`);
    return;
  }

  const effective = channel.permissionsFor(resolved.subject);
  const { guildPerms } = resolved;

  const effectiveNames = effective.toArray();
  const guildNames = guildPerms.toArray();

  const grantedByOverwrites = effectiveNames.filter((perm) => !guildPerms.has(perm));
  const deniedByOverwrites = guildNames.filter((perm) => !effective.has(perm));
  const missingKey = KEY_PERMS.filter((perm) => !effective.has(perm));

  const report = new InfoReport(`Permissions: ${channel.name}`)
    .section("Target")
    .field("Channel", `#${channel.name} (${channel.id})`)
    .field("Guild", `${guild.name} (${guild.id})`)
    .field("Subject", resolved.label)
    .field("Administrator", yn(effective.has("Administrator")))
    .field("Channel Overwrites", num(cacheSize(channel, "permissionOverwrites")))

    .section("Effective Permissions")
    .field("Count", effectiveNames.length)
    .field("List", flags(effectiveNames, 60))

    .section("Overwrite Diffs")
    .field("Granted Here", flags(grantedByOverwrites, 30))
    .field("Denied Here", flags(deniedByOverwrites, 30))
    .field("Missing Key Perms", flags(missingKey, 20));

  await sendReport(ctx, report, ctx.secrets, client.token, ctx.builder);
};
