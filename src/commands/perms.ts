import { getAuthorId, getChannelId } from "../core/context.js";
import { InfoReport } from "../reports/InfoReport.js";
import { sendReport } from "../ui/responder.js";
import { replyNotice } from "../ui/transport.js";
import { cacheSize } from "../utils/access.js";
import { fetchChannel, fetchMember, fetchRole } from "../utils/discordLookup.js";
import { flags, num, yn } from "../utils/format.js";
import { extractSnowflakes } from "../utils/snowflake.js";

import type { Context } from "../core/context.js";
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
 * `perms [channel] [user | role]` (alias: `permissions`)
 * Computes effective channel permissions and overwrite diffs for a member or role.
 */
export async function perms(client: Client, ctx: Context, input: string | undefined): Promise<void> {
  const trimmed = input?.trim();
  const ids = extractSnowflakes(trimmed);

  if (trimmed && ids.length === 0) {
    await replyNotice(ctx, "[ Enjin ] Usage: `perms [channel] [user | role]`");
    return;
  }

  let channelId: string;
  let targetId: string;

  if (ids.length >= 2) {
    channelId = ids[0] ?? getChannelId(ctx);
    targetId = ids[1] ?? getAuthorId(ctx);
  } else if (ids.length === 1) {
    channelId = getChannelId(ctx);
    targetId = ids[0] ?? getAuthorId(ctx);
  } else {
    channelId = getChannelId(ctx);
    targetId = getAuthorId(ctx);
  }

  const targetChannel = await fetchChannel(client, channelId);
  if (!targetChannel) {
    await replyNotice(ctx, "[ Enjin ] Channel not found.");
    return;
  }

  if (targetChannel.isDMBased()) {
    await replyNotice(ctx, "[ Enjin ] Direct message channels do not have guild permissions.");
    return;
  }

  const targetGuild = targetChannel.guild;
  const isRoleMention = Boolean(trimmed?.includes(`<@&${targetId}>`));

  let roleTarget: Role | null = null;
  let memberTarget: GuildMember | null = null;

  if (isRoleMention) {
    roleTarget = await fetchRole(targetGuild, targetId);
  } else {
    memberTarget = await fetchMember(targetGuild, targetId);
    if (!memberTarget) {
      roleTarget = await fetchRole(targetGuild, targetId);
    }
  }

  const resolved = memberTarget
    ? {
        subject: memberTarget,
        guildPerms: memberTarget.permissions,
        label: `${memberTarget.user.username} (${memberTarget.id}) [Member]`,
      }
    : roleTarget
      ? {
          subject: roleTarget,
          guildPerms: roleTarget.permissions,
          label: `${roleTarget.name} (${roleTarget.id}) [Role]`,
        }
      : null;

  if (!resolved) {
    await replyNotice(ctx, `[ Enjin ] Member or role \`${targetId}\` not found in ${targetGuild.name}.`);
    return;
  }

  const effective = targetChannel.permissionsFor(resolved.subject);
  const { guildPerms } = resolved;

  const effectiveNames = effective.toArray();
  const guildNames = guildPerms.toArray();

  const grantedByOverwrites = effectiveNames.filter((perm) => !guildPerms.has(perm));
  const deniedByOverwrites = guildNames.filter((perm) => !effective.has(perm));
  const missingKey = KEY_PERMS.filter((perm) => !effective.has(perm));

  const report = new InfoReport(`Permissions: ${targetChannel.name}`)
    .section("Target")
    .field("Channel", `#${targetChannel.name} (${targetChannel.id})`)
    .field("Guild", `${targetGuild.name} (${targetGuild.id})`)
    .field("Subject", resolved.label)
    .field("Administrator", yn(effective.has("Administrator")))
    .field("Channel Overwrites", num(cacheSize(targetChannel, "permissionOverwrites")))
    .section("Effective Permissions")
    .field("Count", effectiveNames.length)
    .field("List", flags(effectiveNames, 60))
    .section("Overwrite Diffs")
    .field("Granted Here", flags(grantedByOverwrites, 30))
    .field("Denied Here", flags(deniedByOverwrites, 30))
    .field("Missing Key Perms", flags(missingKey, 20));

  await sendReport(ctx, report, client.token);
}
