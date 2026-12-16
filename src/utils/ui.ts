import {
  ContainerBuilder,
  EmbedBuilder,
  MessageFlags,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
} from "discord.js";

import type { EnjinBuilder } from "../interface/EnjinOptions.js";
import type { Message, MessageEditOptions, MessageReplyOptions } from "discord.js";

export const ENJIN_ACCENT_COLOR = 0x5865f2;

/** Builds a Components V2 container with a title, divider, and body text. */
export function buildTextContainer(title: string, body: string): ContainerBuilder {
  return new ContainerBuilder()
    .setAccentColor(ENJIN_ACCENT_COLOR)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`### ${title}`))
    .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(body));
}

/**
 * Builds a reply payload for plain text messages (notices, RTT, etc.)
 * in `"legacy"`, `"embed"`, or `"container"` mode with minimal UI clutter.
 */
export function buildTextReplyPayload(builder: EnjinBuilder, title: string, body: string): MessageReplyOptions {
  if (builder === "embed") {
    return {
      embeds: [new EmbedBuilder().setColor(ENJIN_ACCENT_COLOR).setTitle(title).setDescription(body)],
    };
  }

  if (builder === "container") {
    return {
      components: [buildTextContainer(title, body)],
      flags: MessageFlags.IsComponentsV2,
    };
  }

  return { content: body };
}

/**
 * Builds an edit payload matching `buildTextReplyPayload` for live-updating messages.
 */
export function buildTextEditPayload(builder: EnjinBuilder, title: string, body: string): MessageEditOptions {
  if (builder === "embed") {
    return {
      embeds: [new EmbedBuilder().setColor(ENJIN_ACCENT_COLOR).setTitle(title).setDescription(body)],
    };
  }

  if (builder === "container") {
    return {
      components: [buildTextContainer(title, body)],
    };
  }

  return { content: body };
}

/**
 * Sends a concise status/error notice formatted for the active builder.
 * Strips the leading `[ Enjin ] ` prefix when rendering inside titled embeds or containers.
 */
export async function replyNotice(
  message: Message,
  builder: EnjinBuilder | undefined,
  text: string,
  title = "Enjin"
): Promise<Message> {
  const mode = builder ?? "legacy";
  if (mode === "legacy") {
    return message.reply(text);
  }

  const clean = text.replace(/^\[ Enjin \]\s*/, "");
  return message.reply(buildTextReplyPayload(mode, title, clean));
}
