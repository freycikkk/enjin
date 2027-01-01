import { MessageFlags } from "discord.js";
import { buildNoticePayload } from "./renderers.js";

import type { Context } from "../core/context.js";
import type { InteractionEditReplyOptions, InteractionReplyOptions, Message, MessageReplyOptions } from "discord.js";

function extractNumericFlags(flags: MessageReplyOptions["flags"]): number {
  if (typeof flags === "number") return flags;
  if (flags && typeof flags === "object" && "bitfield" in flags && typeof flags.bitfield === "number") {
    return flags.bitfield;
  }
  return 0;
}

type CommonPayloadTarget = Pick<
  InteractionEditReplyOptions,
  "content" | "embeds" | "components" | "files" | "allowedMentions"
>;

function copyCommonPayload(source: MessageReplyOptions, target: CommonPayloadTarget): void {
  if (source.content !== undefined) target.content = source.content;
  if (source.embeds !== undefined) target.embeds = source.embeds;
  if (source.components !== undefined) target.components = source.components;
  if (source.files !== undefined) target.files = source.files;
  if (source.allowedMentions !== undefined) target.allowedMentions = source.allowedMentions;
}

/** Sends a reply to either a message context or a slash-command interaction context. */
export async function sendReply(ctx: Context, options: MessageReplyOptions): Promise<Message> {
  if (ctx.kind === "message") {
    return ctx.message.reply(options);
  }

  const { interaction, ephemeral } = ctx;
  const rawFlags = extractNumericFlags(options.flags);

  if (interaction.replied || interaction.deferred) {
    const editOptions: InteractionEditReplyOptions = {};
    copyCommonPayload(options, editOptions);
    if ((rawFlags & MessageFlags.IsComponentsV2) !== 0) {
      editOptions.flags = MessageFlags.IsComponentsV2;
    }
    return interaction.editReply(editOptions);
  }

  const combinedFlags = ephemeral ? rawFlags | MessageFlags.Ephemeral : rawFlags;
  const replyOptions: InteractionReplyOptions & { withResponse: true } = { withResponse: true };
  copyCommonPayload(options, replyOptions);
  if (combinedFlags !== 0) {
    replyOptions.flags = combinedFlags;
  }

  const response = await interaction.reply(replyOptions);
  return response.resource?.message ?? (await interaction.fetchReply());
}

/** Sends a concise status or error notice formatted for the active UI builder. */
export async function replyNotice(ctx: Context, text: string, title = "Enjin"): Promise<Message> {
  return sendReply(ctx, buildNoticePayload(ctx.builder, text, title));
}
