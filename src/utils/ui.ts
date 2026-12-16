import {
  ContainerBuilder,
  EmbedBuilder,
  MessageFlags,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
} from "discord.js";

import type { Context } from "../interface/Context.js";
import type { EnjinBuilder } from "../interface/EnjinOptions.js";
import type {
  Guild,
  InteractionEditReplyOptions,
  InteractionReplyOptions,
  Message,
  MessageEditOptions,
  MessageReplyOptions,
} from "discord.js";

export const ENJIN_ACCENT_COLOR = 0x5865f2;

export type ReplyTarget = Message | Context;

export function isContextTarget(target: ReplyTarget): target is Context {
  return "secrets" in target || "interaction" in target || "builder" in target;
}

export function targetAuthorId(target: ReplyTarget): string {
  if (!isContextTarget(target)) return target.author.id;
  return target.interaction?.user.id ?? target.message?.author.id ?? "";
}

export function targetChannelId(ctx: Context): string {
  return ctx.interaction?.channelId ?? ctx.message?.channelId ?? "";
}

export function targetGuildId(ctx: Context): string | null {
  return ctx.interaction?.guildId ?? ctx.message?.guildId ?? null;
}

export function targetGuild(ctx: Context): Guild | null {
  return ctx.interaction?.guild ?? ctx.message?.guild ?? null;
}

export function targetBuilder(target: ReplyTarget): EnjinBuilder {
  return isContextTarget(target) ? (target.builder ?? "legacy") : "legacy";
}

export function isEphemeralTarget(target: ReplyTarget): boolean {
  return isContextTarget(target) && Boolean(target.interaction && target.ephemeral);
}

/** Sends an initial reply to either a `Message` or `Context` (Message or ChatInputCommandInteraction). */
export async function sendContextReply(target: ReplyTarget, options: MessageReplyOptions): Promise<Message> {
  if (!isContextTarget(target) || !target.interaction) {
    const msg = isContextTarget(target) ? target.message : target;
    if (!msg) throw new Error("[ Enjin ] Missing reply target.");
    return msg.reply(options);
  }

  const interaction = target.interaction;
  const isV2 = options.flags === MessageFlags.IsComponentsV2;

  if (interaction.replied || interaction.deferred) {
    const editOptions: InteractionEditReplyOptions = {};
    if (options.content !== undefined) editOptions.content = options.content;
    if (options.embeds !== undefined) editOptions.embeds = options.embeds;
    if (options.components !== undefined) editOptions.components = options.components;
    if (options.files !== undefined) editOptions.files = options.files;
    if (options.allowedMentions !== undefined) editOptions.allowedMentions = options.allowedMentions;
    if (isV2) editOptions.flags = MessageFlags.IsComponentsV2;
    return interaction.editReply(editOptions);
  }

  const flags =
    isV2 && target.ephemeral ? MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral
    : isV2 ? MessageFlags.IsComponentsV2
    : target.ephemeral ? MessageFlags.Ephemeral
    : undefined;

  const replyOptions: InteractionReplyOptions & { withResponse: true } = { withResponse: true };
  if (options.content !== undefined) replyOptions.content = options.content;
  if (options.embeds !== undefined) replyOptions.embeds = options.embeds;
  if (options.components !== undefined) replyOptions.components = options.components;
  if (options.files !== undefined) replyOptions.files = options.files;
  if (options.allowedMentions !== undefined) replyOptions.allowedMentions = options.allowedMentions;
  if (flags !== undefined) replyOptions.flags = flags;

  const response = await interaction.reply(replyOptions);
  return response.resource?.message ?? (await interaction.fetchReply());
}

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
  target: ReplyTarget,
  builder: EnjinBuilder | undefined,
  text: string,
  title = "Enjin"
): Promise<Message> {
  const mode = builder ?? targetBuilder(target);
  if (mode === "legacy") {
    return sendContextReply(target, { content: text });
  }

  const clean = text.replace(/^\[ Enjin \]\s*/, "");
  return sendContextReply(target, buildTextReplyPayload(mode, title, clean));
}
