import { getAuthorId } from "../core/context.js";
import { InfoReport } from "../reports/InfoReport.js";
import { sendReport } from "../ui/responder.js";
import { replyNotice } from "../ui/transport.js";
import { fetchUser } from "../utils/discordLookup.js";
import { date, flags, hex, str, yn } from "../utils/format.js";
import { parseSnowflake, snowflakeTime } from "../utils/snowflake.js";

import type { Context } from "../core/context.js";
import type { Client } from "discord.js";

/**
 * `user [id]`
 * Fetches full account-level Discord user info (including banner and accent color).
 */
export async function user(client: Client, ctx: Context, input: string | undefined): Promise<void> {
  const trimmed = input?.trim();
  const parsed = parseSnowflake(trimmed);
  if (trimmed && !parsed) {
    await replyNotice(ctx, "[ Enjin ] Invalid user id.");
    return;
  }

  const id = parsed ?? getAuthorId(ctx);
  const target = await fetchUser(client, id, true);

  if (!target) {
    await replyNotice(ctx, `[ Enjin ] User not found.\nID created: ${date(snowflakeTime(id))}`);
    return;
  }

  const report = new InfoReport(`User: ${target.username}`)
    .section("General")
    .field("Username", target.username)
    .field("Display Name", str(target.globalName))
    .field("Discriminator", target.discriminator === "0" ? "None (new username system)" : target.discriminator)
    .field("ID", target.id)
    .field("Created", date(target.createdAt))
    .field("Bot", yn(target.bot))
    .field("System", yn(target.system))
    .field("Mention", `<@${target.id}>`)
    .field("Is This Bot", yn(client.user?.id === target.id))
    .section("Appearance")
    .field("Avatar", target.displayAvatarURL({ size: 1024 }))
    .field("Custom Avatar", yn(target.avatar !== null))
    .field("Banner", str(target.bannerURL({ size: 1024 })))
    .field("Accent Colour", hex(target.accentColor))
    .section("Badges")
    .field("Public Flags", flags(target.flags?.toArray() ?? []));

  await sendReport(ctx, report, client.token);
}
