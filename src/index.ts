import { MessageFlags, SlashCommandBuilder } from "discord.js";
import { parseCommandMessage, resolveInteractionInput, resolveMessageInput } from "./core/commandParser.js";
import { validateAndNormalizeOptions } from "./core/config.js";
import { createInteractionContext, createMessageContext } from "./core/context.js";
import { logError } from "./core/logger.js";
import { COMMANDS, dispatchEngine } from "./core/registry.js";
import { getShardInfo } from "./core/sharding.js";
import { replyNotice } from "./ui/transport.js";

import type { NormalizedConfig } from "./core/config.js";
import type { EnjinBuilder, EnjinOptions } from "./types/options.js";
import type {
  ChatInputCommandInteraction,
  Client,
  Message,
  OmitPartialGroupDMChannel,
  PartialMessage,
} from "discord.js";

export interface InteractionRunOptions {
  /** Send interaction responses ephemerally. Defaults to `false`. */
  ephemeral?: boolean;
}

/**
 * Enjin is the entry point of the package.
 *
 * Create one instance with your discord.js `Client`, then call `run()` on
 * every message (and optionally `runInteraction()` for `/enjin`). Enjin
 * authorizes owners and dispatches to the selected diagnostic/eval engine.
 */
class Enjin {
  /** @deprecated Kept for backwards compatibility. Prefer reading `process` directly. */
  public process: NodeJS.Process[];
  public options: EnjinOptions;
  private readonly config: NormalizedConfig;

  constructor(
    public client: Client,
    options: EnjinOptions
  ) {
    this.config = validateAndNormalizeOptions(client, options);
    this.options = this.config.publicOptions;
    this.process = [process];

    // Detect and cache sharding metadata once via WeakMap without mutating Client.
    getShardInfo(client);
  }

  /**
   * Builds a `/enjin` SlashCommandBuilder populated with every built-in engine,
   * an optional `input` string, and an optional `file` attachment input.
   */
  public static slashCommand(name = "enjin", description = "Enjin evaluation and diagnostics engine") {
    return new SlashCommandBuilder()
      .setName(name)
      .setDescription(description)
      .addStringOption((opt) =>
        opt
          .setName("engine")
          .setDescription("Engine to run (leave empty for status overview)")
          .setRequired(false)
          .addChoices(...COMMANDS.map((cmd) => ({ name: cmd, value: cmd })))
      )
      .addStringOption((opt) =>
        opt.setName("input").setDescription("Code, URL, path, ID, or eval flags").setRequired(false)
      )
      .addAttachmentOption((opt) =>
        opt.setName("file").setDescription("Optional text or code attachment input").setRequired(false)
      );
  }

  /**
   * Call this for every message (and edited message) your bot receives.
   * Silently ignores non-owners, webhooks, unchanged edits, and non-matching prefixes/aliases.
   */
  public async run(
    message: OmitPartialGroupDMChannel<Message>,
    oldMessage?: OmitPartialGroupDMChannel<Message | PartialMessage>
  ): Promise<void> {
    if (!message.content) return;
    if (oldMessage && !oldMessage.partial && oldMessage.content === message.content) return;
    if (message.webhookId || !this.config.owners.includes(message.author.id)) return;

    const parsed = parseCommandMessage(message.content, this.config.prefix, this.config.aliases);
    if (!parsed) return;

    const ctx = createMessageContext(message, this.getSecrets(), this.config.builder);

    try {
      const input = parsed.engine ? await resolveMessageInput(message, parsed.rawInput) : "";
      const handled = await dispatchEngine(this.client, ctx, parsed.engine, input);

      if (handled && this.config.react) {
        await message.react(this.config.reactEmoji).catch(() => {});
      }
    } catch (err: unknown) {
      logError("run", err);
      await replyNotice(ctx, "[ Enjin ] Eval execution failed.").catch(() => {});
    }
  }

  /**
   * Handles a `/enjin` chat input interaction created with `Enjin.slashCommand()`.
   * Useful when running without the `MessageContent` intent.
   */
  public async runInteraction(
    interaction: ChatInputCommandInteraction,
    options: InteractionRunOptions = {}
  ): Promise<void> {
    if (!this.config.owners.includes(interaction.user.id)) {
      await interaction.reply({ content: "[ Enjin ] Unauthorized.", flags: MessageFlags.Ephemeral }).catch(() => {});
      return;
    }

    const ephemeral = options.ephemeral ?? false;
    const engine = interaction.options.getString("engine") ?? undefined;
    const input = engine ? await resolveInteractionInput(interaction) : "";
    const ctx = createInteractionContext(interaction, ephemeral, this.getSecrets(), this.config.builder);

    try {
      await dispatchEngine(this.client, ctx, engine, input);
    } catch (err: unknown) {
      logError("runInteraction", err);
      await replyNotice(ctx, "[ Enjin ] Eval execution failed.").catch(() => {});
    }
  }

  private getSecrets(): string[] {
    const base = this.options.secrets ?? [];
    if (!this.config.redactEnv) return base;

    const envValues = Object.values(process.env).filter((v): v is string => typeof v === "string" && v.length > 0);
    return [...base, ...envValues];
  }
}

export { Enjin };
export type { EnjinBuilder, EnjinOptions };
