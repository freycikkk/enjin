import {
  AttachmentBuilder,
  ContainerBuilder,
  EmbedBuilder,
  FileBuilder,
  MessageFlags,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
} from "discord.js";
import {
  CONTAINER_TEXT_LIMIT,
  DISCORD_EMBED_DESC_LIMIT,
  DISCORD_MESSAGE_LIMIT,
  ENJIN_ACCENT_COLOR,
} from "./constants.js";

import type { EnjinBuilder } from "../types/options.js";
import type { ActionRowBuilder, ButtonBuilder, MessageEditOptions, MessageReplyOptions } from "discord.js";

const NOTICE_PREFIX_PATTERN = /^\[ Enjin \]\s*/;

/** Builds a Components V2 container with a heading, divider, and body text. */
export function buildTextContainer(title: string, body: string): ContainerBuilder {
  return new ContainerBuilder()
    .setAccentColor(ENJIN_ACCENT_COLOR)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`### ${title}`))
    .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(body));
}

/** Builds a reply payload for plain-text output across all three UI modes. */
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

/** Builds an edit payload matching `buildTextReplyPayload` for live-updating messages. */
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

/** Strips the legacy `[ Enjin ] ` prefix when rendering inside titled embeds or containers. */
export function normalizeNoticeText(builder: EnjinBuilder, text: string): string {
  return builder === "legacy" ? text : text.replace(NOTICE_PREFIX_PATTERN, "");
}

/** Builds a concise status/error notice payload for the active UI builder. */
export function buildNoticePayload(builder: EnjinBuilder, text: string, title = "Enjin"): MessageReplyOptions {
  return buildTextReplyPayload(builder, title, normalizeNoticeText(builder, text));
}

/** Builds a reply payload attaching a redacted output file for the active UI builder. */
export function buildFilePayload(
  builder: EnjinBuilder,
  summary: string,
  content: string,
  filename: string
): MessageReplyOptions {
  const attachment = new AttachmentBuilder(Buffer.from(content, "utf8"), { name: filename });

  if (builder === "embed") {
    return {
      embeds: [new EmbedBuilder().setColor(ENJIN_ACCENT_COLOR).setTitle("Enjin Output").setDescription(summary)],
      files: [attachment],
    };
  }

  if (builder === "container") {
    const container = new ContainerBuilder()
      .setAccentColor(ENJIN_ACCENT_COLOR)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`### Enjin Output\n${summary}`))
      .addFileComponents(new FileBuilder().setURL(`attachment://${filename}`));

    return {
      components: [container],
      files: [attachment],
      flags: MessageFlags.IsComponentsV2,
    };
  }

  return { content: summary, files: [attachment] };
}

export interface PageRenderInput {
  readonly builder: EnjinBuilder;
  readonly codeBlock: string;
  readonly pageLabel: string;
  readonly rows: readonly ActionRowBuilder<ButtonBuilder>[];
}

function safeOverflowBlock(codeBlock: string, maxLen: number): string {
  return codeBlock.length > maxLen ? "```\nOutput too large\n```" : codeBlock;
}

function buildContainerPage(input: PageRenderInput): ContainerBuilder {
  const container = new ContainerBuilder()
    .setAccentColor(ENJIN_ACCENT_COLOR)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(safeOverflowBlock(input.codeBlock, CONTAINER_TEXT_LIMIT)),
      new TextDisplayBuilder().setContent(`-# ${input.pageLabel}`)
    );

  if (input.rows.length > 0) {
    container.addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true));
    for (const row of input.rows) {
      container.addActionRowComponents(row);
    }
  }

  return container;
}

/** Builds a reply payload for a paginated code-block page. */
export function buildPageReplyPayload(input: PageRenderInput): MessageReplyOptions {
  if (input.builder === "container") {
    return {
      components: [buildContainerPage(input)],
      flags: MessageFlags.IsComponentsV2,
    };
  }

  if (input.builder === "embed") {
    const embed = new EmbedBuilder()
      .setColor(ENJIN_ACCENT_COLOR)
      .setDescription(safeOverflowBlock(input.codeBlock, DISCORD_EMBED_DESC_LIMIT))
      .setFooter({ text: input.pageLabel });

    return { embeds: [embed], components: [...input.rows] };
  }

  const content = `${input.codeBlock}\n${input.pageLabel}`;
  return {
    content: content.length > DISCORD_MESSAGE_LIMIT ? "```\nOutput too large\n```" : content,
    components: [...input.rows],
  };
}

/** Builds an edit payload matching `buildPageReplyPayload`. */
export function buildPageEditPayload(input: PageRenderInput): MessageEditOptions {
  if (input.builder === "container") {
    return {
      components: [buildContainerPage(input)],
    };
  }

  if (input.builder === "embed") {
    const embed = new EmbedBuilder()
      .setColor(ENJIN_ACCENT_COLOR)
      .setDescription(safeOverflowBlock(input.codeBlock, DISCORD_EMBED_DESC_LIMIT))
      .setFooter({ text: input.pageLabel });

    return { embeds: [embed], components: [...input.rows] };
  }

  const content = `${input.codeBlock}\n${input.pageLabel}`;
  return {
    content: content.length > DISCORD_MESSAGE_LIMIT ? "```\nOutput too large\n```" : content,
    components: [...input.rows],
  };
}
