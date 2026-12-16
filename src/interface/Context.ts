import type { Message } from "discord.js";
import type { EnjinBuilder } from "./EnjinOptions.js";

/**
 * What every command receives besides the client: the message that triggered
 * it, the list of secrets to hide from the output, and the UI builder mode.
 */
export interface Context {
  /** The message the owner sent. Replies and reactions go through this. */
  message: Message;
  /** Strings that must never appear in a reply. Replaced by `[secret]` before sending. */
  secrets: string[] | undefined;
  /** UI rendering mode configured on Enjin (`"legacy"`, `"embed"`, or `"container"`). */
  builder?: EnjinBuilder;
}
