import type { EnjinBuilder } from "./EnjinOptions.js";
import type { ChatInputCommandInteraction, Message } from "discord.js";

/**
 * What every command receives besides the client: the message (or interaction)
 * that triggered it, the list of secrets to hide, and the UI builder mode.
 */
export interface Context {
  /** The message the owner sent. Present for message-based commands. */
  message?: Message;
  /** Slash command interaction, present when invoked via `Enjin.runInteraction()`. */
  interaction?: ChatInputCommandInteraction;
  /** Whether interaction replies should be ephemeral. */
  ephemeral?: boolean;
  /** Strings that must never appear in a reply. Replaced by `[secret]` before sending. */
  secrets: string[] | undefined;
  /** UI rendering mode configured on Enjin (`"legacy"`, `"embed"`, or `"container"`). */
  builder?: EnjinBuilder;
}
