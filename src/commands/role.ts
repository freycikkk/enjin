import { getGuild } from "../core/context.js";
import { InfoReport } from "../reports/InfoReport.js";
import { sendReport } from "../ui/responder.js";
import { replyNotice } from "../ui/transport.js";
import { date, flags, hex, num, str, yn } from "../utils/format.js";
import { parseSnowflake } from "../utils/snowflake.js";

import type { Context } from "../core/context.js";
import type { Client, Role } from "discord.js";

/**
 * `role <id>`
 * Looks up a role in the current guild first, then across all guilds cached by this shard.
 */
export async function role(client: Client, ctx: Context, input: string | undefined): Promise<void> {
  const trimmed = input?.trim();
  const id = parseSnowflake(trimmed);
  if (!id) {
    await replyNotice(ctx, trimmed ? "[ Enjin ] Invalid role id." : "[ Enjin ] Missing role id.");
    return;
  }

  const target = findRole(client, ctx, id);
  if (!target) {
    await replyNotice(
      ctx,
      "[ Enjin ] Role not found in any cached guild. (If you use sharding, it may be on another shard.)"
    );
    return;
  }

  const guild = target.guild;
  const botTop = guild.members.me?.roles.highest;
  let relation = "N/A";
  if (botTop) {
    if (botTop.id === target.id) relation = "This is the bot's top role";
    else if (botTop.comparePositionTo(target) > 0) relation = "Bot role is higher";
    else relation = "Bot role is lower";
  }

  const permNames = target.permissions.toArray();

  const report = new InfoReport(`Role: ${target.name}`)
    .section("General")
    .field("Name", target.name)
    .field("ID", target.id)
    .field("Guild", `${guild.name} (${guild.id})`)
    .field("Created", date(target.createdAt))
    .field("Mention", `<@&${target.id}>`)
    .field("Is @everyone", yn(target.id === guild.id))
    .section("Appearance")
    .field("Colour", hex(target.color))
    .field("Icon", str(target.iconURL({ size: 256 })))
    .field("Unicode Emoji", str(target.unicodeEmoji))
    .field("Displayed Separately", yn(target.hoist))
    .section("Position")
    .field("Position", target.position)
    .field("Raw Position", target.rawPosition)
    .field("Total Roles In Guild", guild.roles.cache.size)
    .section("Behaviour")
    .field("Mentionable", yn(target.mentionable))
    .field("Managed (bot/integration)", yn(target.managed))
    .field("Editable By Bot", yn(target.editable))
    .field("Bot Comparison", relation)
    .field("Members With Role (cached)", `${num(target.members.size)} of ${num(guild.memberCount)} total`)
    .section("Tags")
    .field("Bot ID", str(target.tags?.botId))
    .field("Integration ID", str(target.tags?.integrationId))
    .field("Server Booster Role", yn(target.tags?.premiumSubscriberRole === true))
    .section("Permissions")
    .field("Administrator", yn(target.permissions.has("Administrator")))
    .field("Count", permNames.length)
    .field("List", flags(permNames, 60));

  await sendReport(ctx, report, client.token);
}

function findRole(client: Client, ctx: Context, id: string): Role | undefined {
  const local = getGuild(ctx)?.roles.cache.get(id);
  if (local) return local;

  for (const guild of client.guilds.cache.values()) {
    const found = guild.roles.cache.get(id);
    if (found) return found;
  }

  return undefined;
}
