import { MessageType } from "discord.js";
import { getChannelId } from "../core/context.js";
import { InfoReport } from "../reports/InfoReport.js";
import { sendReport } from "../ui/responder.js";
import { replyNotice } from "../ui/transport.js";
import { fetchChannel } from "../utils/discordLookup.js";
import { bytes, clip, date, enumName, flags, list, num, yn } from "../utils/format.js";
import { parseChannelOrMessageIds, parseSnowflake } from "../utils/snowflake.js";

import type { Context } from "../core/context.js";
import type { Client, Message } from "discord.js";

/**
 * `message [channelId] <messageId | link>` (alias: `msg`)
 * Fetches and inspects any message by ID, `<channelId> <messageId>`, link, or replied message.
 */
export async function messageCommand(client: Client, ctx: Context, input: string | undefined): Promise<void> {
  const trimmed = input?.trim();
  let channelId: string | null = null;
  let messageId: string | null = null;

  if (trimmed) {
    const parsed = parseChannelOrMessageIds(trimmed);
    channelId = parsed.channelId ?? (parsed.messageId ? getChannelId(ctx) : null);
    messageId = parsed.messageId;
  } else if (ctx.kind === "message" && ctx.message.reference?.messageId) {
    channelId = ctx.message.reference.channelId;
    messageId = ctx.message.reference.messageId;
  }

  if (!channelId || !messageId) {
    await replyNotice(ctx, "[ Enjin ] Usage: `message [channelId] <messageId | link>`");
    return;
  }

  const ch = await fetchChannel(client, channelId);
  if (!ch || !ch.isTextBased()) {
    await replyNotice(ctx, "[ Enjin ] Channel not found or has no messages.");
    return;
  }

  let target: Message | undefined = ch.messages.cache.get(messageId);
  if (!target) {
    target = await ch.messages.fetch(messageId).catch(() => undefined);
  }

  if (!target) {
    await replyNotice(ctx, "[ Enjin ] Message not found or bot lacks ReadMessageHistory.");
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
    .optional("Nonce", target.nonce === null ? undefined : String(target.nonce));

  await sendReport(ctx, report, client.token);
}
