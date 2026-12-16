import { MessageType } from "discord.js";
import { sendReport } from "../utils/respond.js";
import { InfoReport } from "../class/InfoReport.js";
import { parseSnowflake } from "../utils/snowflake.js";
import { replyNotice, targetChannelId } from "../utils/ui.js";
import { bytes, clip, date, enumName, flags, list, num, str, yn } from "../utils/format.js";

import type { Client, Message } from "discord.js";
import type { Context } from "../interface/Context.js";

/**
 * `message [channelId] <messageId | link>`
 *
 * Fetches and inspects any message by ID, `<channelId> <messageId>`, or Discord message URL.
 * With no argument when replying to a message, inspects the replied-to message.
 */
export const messageCommand = async (client: Client, ctx: Context, input: string | undefined) => {
  const trimmed = input?.trim();
  let channelId: string | null = null;
  let messageId: string | null = null;

  if (trimmed) {
    const ids = trimmed.match(/\d{15,21}/g) ?? [];
    if (trimmed.includes("/channels/@me/")) {
      channelId = ids[0] ?? null;
      messageId = ids[1] ?? null;
    } else if (trimmed.includes("/channels/")) {
      channelId = ids[1] ?? null;
      messageId = ids[2] ?? null;
    } else if (ids.length >= 2) {
      channelId = ids[0] ?? null;
      messageId = ids[1] ?? null;
    } else if (ids.length === 1) {
      channelId = targetChannelId(ctx);
      messageId = ids[0] ?? null;
    }
  } else if (ctx.message?.reference?.messageId) {
    channelId = ctx.message.reference.channelId;
    messageId = ctx.message.reference.messageId;
  }

  if (!channelId || !messageId) {
    await replyNotice(ctx, ctx.builder, "[ Enjin ] Usage: `message [channelId] <messageId | link>`");
    return;
  }

  let ch = client.channels.cache.get(channelId);
  if (!ch) {
    ch = (await client.channels.fetch(channelId).catch(() => null)) ?? undefined;
  }

  if (!ch || !("messages" in ch)) {
    await replyNotice(ctx, ctx.builder, "[ Enjin ] Channel not found or has no messages.");
    return;
  }

  let target: Message | undefined = ch.messages.cache.get(messageId);
  if (!target) {
    target = await ch.messages.fetch(messageId).catch(() => undefined);
  }

  if (!target) {
    await replyNotice(ctx, ctx.builder, "[ Enjin ] Message not found or bot lacks ReadMessageHistory.");
    return;
  }

  const attachments = [...target.attachments.values()].map((a) => `${a.name} (${bytes(a.size)})`);
  const reactions = [...target.reactions.cache.values()].map((r) => `${r.emoji.name ?? r.emoji.id} x${r.count}`);

  const report = new InfoReport(`Message: ${target.id}`)
    .section("General")
    .field("ID", target.id)
    .field("Channel ID", target.channelId)
    .field("Guild", target.guild ? `${target.guild.name} (${target.guild.id})` : "None (DM)")
    .field("Author", `${target.author.username} (${target.author.id})`)
    .field("Author Bot / System", `${yn(target.author.bot)} / ${yn(target.author.system)}`)
    .field("Type", `${enumName(MessageType, target.type)} (${target.type})`)
    .field("Created", date(target.createdAt))
    .field("Edited", target.editedAt ? date(target.editedAt) : "Never")
    .field("URL", target.url)
    .field("Pinned / TTS", `${yn(target.pinned)} / ${yn(target.tts)}`)
    .field("Flags", flags(target.flags.toArray()))
    .optional("Webhook ID", target.webhookId)
    .optional("Interaction ID", target.interactionMetadata?.id)
    .optional("Reference Message", parseSnowflake(target.reference?.messageId))
    .optional("Thread ID", target.thread?.id)

    .section("Content")
    .field("Length", `${num(target.content.length)} chars`)
    .field("Preview", clip(target.content, 300))

    .section("Payloads")
    .field("Attachments", target.attachments.size ? `${target.attachments.size} (${list(attachments, 10)})` : "0")
    .field("Embeds", num(target.embeds.length))
    .field("Stickers", num(target.stickers.size))
    .field("Component Rows", num(target.components.length))
    .field("Reactions", reactions.length ? `${target.reactions.cache.size} (${list(reactions, 10)})` : "0")
    .field("Has Poll", yn(Boolean(target.poll)))
    .optional("Poll Question", target.poll?.question.text ?? undefined)
    .field("Mentions Users / Roles", `${num(target.mentions.users.size)} / ${num(target.mentions.roles.size)}`)
    .field("Mentioned Everyone", yn(target.mentions.everyone))
    .optional("Nonce", str(target.nonce) === "None" ? undefined : str(target.nonce));

  await sendReport(ctx, report, ctx.secrets, client.token, ctx.builder);
};
