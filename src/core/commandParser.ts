import { readTextAttachment } from "../utils/attachments.js";

import type { Attachment, ChatInputCommandInteraction, Collection, Message } from "discord.js";

export interface ParsedCommand {
  readonly alias: string;
  readonly engine: string | undefined;
  readonly rawInput: string;
}

const TOKEN_PATTERN = /^(\S+)\s*/;

/**
 * Parses `<prefix><alias> [engine] [input]` into its components.
 * Returns `null` when the content does not match the prefix or configured aliases.
 */
export function parseCommandMessage(content: string, prefix: string, aliases: readonly string[]): ParsedCommand | null {
  if (!content.startsWith(prefix)) return null;

  const raw = content.slice(prefix.length).trim();
  const aliasMatch = raw.match(TOKEN_PATTERN);
  const alias = aliasMatch?.[1];
  if (!alias || !aliases.includes(alias)) return null;

  const afterAlias = aliasMatch ? raw.slice(aliasMatch[0].length) : "";
  const engineMatch = afterAlias.match(TOKEN_PATTERN);
  const engine = engineMatch?.[1];
  const rawInput = engineMatch ? afterAlias.slice(engineMatch[0].length) : afterAlias;

  return { alias, engine, rawInput };
}

async function readFirstTextAttachment(attachments: Collection<string, Attachment>): Promise<string | null> {
  for (const attachment of attachments.values()) {
    const text = await readTextAttachment(attachment);
    if (text !== null) return text;
  }
  return null;
}

/**
 * Resolves command input in priority order:
 * 1. Inline text typed by the owner
 * 2. First text attachment on the owner's message
 * 3. Replied-to message content or text attachment
 */
export async function resolveMessageInput(message: Message, rawInput: string): Promise<string> {
  if (rawInput.trim()) return rawInput;

  const ownAttachment = await readFirstTextAttachment(message.attachments);
  if (ownAttachment !== null) return ownAttachment;

  if (!message.reference?.messageId) return "";

  try {
    const referenced = await message.fetchReference();
    if (referenced.content) return referenced.content;
    return (await readFirstTextAttachment(referenced.attachments)) ?? "";
  } catch {
    return "";
  }
}

/** Resolves slash command input from the `input` option or fallback `file` attachment. */
export async function resolveInteractionInput(interaction: ChatInputCommandInteraction): Promise<string> {
  const inline = interaction.options.getString("input") ?? "";
  if (inline.trim()) return inline;

  const attachment = interaction.options.getAttachment("file");
  if (!attachment) return "";

  return (await readTextAttachment(attachment)) ?? "";
}
