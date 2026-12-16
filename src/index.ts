import { js } from "./commands/js.js";
import { cat } from "./commands/cat.js";
import { rtt } from "./commands/rtt.js";
import { curl } from "./commands/curl.js";
import { iife } from "./commands/iife.js";
import { role } from "./commands/role.js";
import { user } from "./commands/user.js";
import { cache } from "./commands/cache.js";
import { emoji } from "./commands/emoji.js";
import { guild } from "./commands/guild.js";
import { perms } from "./commands/perms.js";
import { shard } from "./commands/shard.js";
import { shell } from "./commands/shell.js";
import { replyNotice } from "./utils/ui.js";
import { invite } from "./commands/invite.js";
import { member } from "./commands/member.js";
import { memory } from "./commands/memory.js";
import { channel } from "./commands/channel.js";
import { Default } from "./commands/default.js";
import { Commands } from "./readonly/Commands.js";
import { processInfo } from "./commands/process.js";
import { messageCommand } from "./commands/message.js";
import { detectShard } from "./utils/detectShardType.js";
import { readTextAttachment } from "./utils/attachments.js";
import { Client, MessageFlags, SlashCommandBuilder } from "discord.js";

import type { Context } from "./interface/Context.js";
import type { EngineClient } from "./interface/EnjinClient.js";
import type { EnjinBuilder, EnjinOptions } from "./interface/EnjinOptions.js";
import type {
  ChatInputCommandInteraction,
  Message,
  OmitPartialGroupDMChannel,
  PartialMessage,
  Snowflake,
} from "discord.js";

const VALID_BUILDERS = new Set<EnjinBuilder>(["legacy", "embed", "container"]);

export interface InteractionRunOptions {
  /** Send interaction responses ephemerally. Defaults to `false`. */
  ephemeral?: boolean;
}

/**
 * Enjin is the entry point of the package.
 *
 * You create one instance with your discord.js client, then call `run()` with
 * every message you receive (and optionally `runInteraction()` for `/enjin`).
 * Enjin checks that the author is an owner and hands execution over to the
 * selected engine (js, shell, guild, memory, ...).
 */
class Enjin {
  /** The current Node process, wrapped in an array. */
  process: NodeJS.Process[];
  /** User ids that are allowed to run anything. Everybody else is silently ignored. */
  private owners: Snowflake[];
  /** Whether to react to the message once the command finished fine. */
  private react: boolean;
  /** The emoji used for that reaction. */
  private reactEmoji: string;
  /** UI rendering mode used for responses. */
  private builder: EnjinBuilder;
  /** Automatically include `process.env` values in secret redaction. */
  private redactEnv: boolean;

  constructor(
    public client: Client,
    public options: EnjinOptions
  ) {
    // Fail early with a clear message if the setup is wrong.
    if (!(client instanceof Client)) throw new TypeError("[ Enjin ] Client must be an instance of Discord.js Client");
    if (!options || typeof options !== "object") throw new TypeError("[ Enjin ] Options must be an object");
    if (!options.owners) throw new Error("[ Enjin ] Owners not provided.");
    if (!Array.isArray(options.owners)) throw new TypeError("[ Enjin ] Owners must be an array of Snowflake IDs");
    if (!options.owners.every((id) => typeof id === "string" && id.trim().length > 0)) {
      throw new TypeError("[ Enjin ] Owners must be non-empty Snowflake ID strings");
    }
    if (options.builder !== undefined && !VALID_BUILDERS.has(options.builder)) {
      throw new TypeError("[ Enjin ] Builder must be 'legacy', 'embed', or 'container'");
    }

    const secrets = Array.isArray(options.secrets) ? [...options.secrets] : [];
    const normalizedAliases =
      Array.isArray(options.aliases) ? options.aliases.map((alias) => alias.trim()).filter(Boolean) : [];
    // No aliases given -> fall back to "enjin". Set() removes duplicates.
    const aliases = normalizedAliases.length > 0 ? [...new Set(normalizedAliases)] : ["enjin"];
    const builder = options.builder ?? "legacy";
    const redactEnv = options.redactEnv ?? false;

    this.options = {
      ...options,
      aliases,
      secrets,
      builder,
      redactEnv,
    };

    // Work out once how the bot is sharded and stash it on the client for the commands to use.
    const engineClient = client as EngineClient;
    if (!engineClient.__Enjin) engineClient.__Enjin = detectShard(client);

    this.owners = [...options.owners];
    this.process = [process];
    this.react = options.react ?? true;
    this.reactEmoji = options.reactEmoji?.trim() ? options.reactEmoji : "✅";
    this.builder = builder;
    this.redactEnv = redactEnv;
  }

  /**
   * Builds a `/enjin` SlashCommandBuilder configured with every built-in engine,
   * an optional `input` string, and an optional `file` attachment input.
   */
  static slashCommand(name = "enjin", description = "Enjin evaluation and diagnostics engine") {
    return new SlashCommandBuilder()
      .setName(name)
      .setDescription(description)
      .addStringOption((opt) =>
        opt
          .setName("engine")
          .setDescription("Engine to run (leave empty for status overview)")
          .setRequired(false)
          .addChoices(...Commands.map((cmd) => ({ name: cmd, value: cmd })))
      )
      .addStringOption((opt) =>
        opt.setName("input").setDescription("Code, URL, path, ID, or eval flags").setRequired(false)
      )
      .addAttachmentOption((opt) =>
        opt.setName("file").setDescription("Optional text or code attachment input").setRequired(false)
      );
  }

  /** Collects configured secrets plus `process.env` values when `redactEnv` is enabled. */
  private getSecrets(): string[] {
    const base = this.options.secrets ?? [];
    if (!this.redactEnv) return base;

    const envValues = Object.values(process.env).filter((v): v is string => typeof v === "string" && v.length > 0);
    return [...base, ...envValues];
  }

  /**
   * Decides what the command input really is:
   *   1. Inline text typed by the owner
   *   2. Text attachment on the owner's message
   *   3. Replied-to message content or text attachment
   */
  private async resolveInput(message: Message, input: string): Promise<string> {
    if (input.trim()) return input;

    for (const attachment of message.attachments.values()) {
      const text = await readTextAttachment(attachment);
      if (text !== null) return text;
    }

    if (!message.reference?.messageId) return "";

    try {
      const referenced = await message.fetchReference();
      if (referenced.content) return referenced.content;

      for (const attachment of referenced.attachments.values()) {
        const text = await readTextAttachment(attachment);
        if (text !== null) return text;
      }

      return "";
    } catch {
      return "";
    }
  }

  /** Routes an engine name and resolved input to the matching handler. Returns false for unknown engines. */
  private async executeEngine(ctx: Context, engine: string | undefined, input: string): Promise<boolean> {
    if (!engine) {
      await Default(this.client, ctx);
      return true;
    }

    switch (engine.toLowerCase()) {
      case "js":
      case "javascript":
        await js(this.client, ctx, input);
        return true;

      case "iife":
        await iife(this.client, ctx, input);
        return true;

      case "sh":
      case "bash":
      case "ps":
      case "powershell":
      case "shell":
      case "zsh":
      case "exec":
        await shell(this.client, ctx, input);
        return true;

      case "curl":
        await curl(this.client, ctx, input);
        return true;

      case "cat":
        await cat(this.client, ctx, input);
        return true;

      case "shard":
      case "cluster":
        await shard(this.client, ctx, input);
        return true;

      case "rtt":
        await rtt(this.client, ctx);
        return true;

      case "guild":
      case "server":
        await guild(this.client, ctx, input);
        return true;

      case "channel":
        await channel(this.client, ctx, input);
        return true;

      case "emoji":
        await emoji(this.client, ctx, input);
        return true;

      case "invite":
        await invite(this.client, ctx, input);
        return true;

      case "user":
        await user(this.client, ctx, input);
        return true;

      case "member":
        await member(this.client, ctx, input);
        return true;

      case "role":
        await role(this.client, ctx, input);
        return true;

      case "message":
      case "msg":
        await messageCommand(this.client, ctx, input);
        return true;

      case "perms":
      case "permissions":
        await perms(this.client, ctx, input);
        return true;

      case "memory":
      case "mem":
        await memory(this.client, ctx);
        return true;

      case "cache":
        await cache(this.client, ctx);
        return true;

      case "process":
      case "proc":
        await processInfo(this.client, ctx);
        return true;

      case "help":
        await replyNotice(
          ctx,
          this.builder,
          `[ Enjin ] Available Options: ${Commands.map((t) => `\`${t}\``).join(", ")}`,
          "Enjin Commands"
        );
        return true;

      default:
        await replyNotice(
          ctx,
          this.builder,
          `[ Enjin ] Available Options: ${Commands.map((t) => `\`${t}\``).join(", ")}`,
          "Enjin Commands"
        );
        return false;
    }
  }

  /**
   * Call this for every message (and edited message) your bot receives.
   * It does nothing unless the message starts with the prefix, uses one of the
   * aliases and was sent by an owner.
   *
   * @param message    the message that was just sent
   * @param oldMessage the message before the edit, only for `messageUpdate` events
   */
  public async run(
    message: OmitPartialGroupDMChannel<Message>,
    oldMessage?: OmitPartialGroupDMChannel<Message | PartialMessage>
  ) {
    // Nothing to do for empty messages (embeds only, attachments only...).
    if (!message.content) return;
    // On edits, ignore events where the text did not change (embed updates also fire messageUpdate).
    if (oldMessage && !oldMessage.partial && oldMessage.content === message.content) return;

    const prefix = this.options.prefix ?? "";

    if (!message.content.startsWith(prefix)) return;
    // Security check: webhooks are never owners, and only configured owners go past this line.
    if (message.webhookId || !this.owners.includes(message.author.id)) return;

    // Message format is: <prefix><alias> <engine> <input>
    // Example: "!enjin js 1 + 1" -> alias "enjin", engine "js", input "1 + 1".
    const raw = message.content.slice(prefix.length).trim();

    const commandMatch = raw.match(/^(\S+)\s*/);
    const command = commandMatch?.[1];
    const afterCommand = commandMatch ? raw.slice(commandMatch[0].length) : "";

    const engineMatch = afterCommand.match(/^(\S+)\s*/);
    const engine = engineMatch?.[1];
    const rawInput = engineMatch ? afterCommand.slice(engineMatch[0].length) : afterCommand;

    // First word must be one of our aliases, otherwise it is somebody else's command.
    if (!command || !this.options.aliases?.includes(command)) return;
    const ctx: Context = { message, secrets: this.getSecrets(), builder: this.builder };

    try {
      const input = engine ? await this.resolveInput(message, rawInput) : "";
      const handled = await this.executeEngine(ctx, engine, input);

      // Success reaction. Ignore errors (missing permission, message deleted...).
      if (handled && this.react) {
        await message.react(this.reactEmoji).catch(() => {});
      }
    } catch (err: unknown) {
      // Anything an engine did not catch itself ends up here.
      console.error("[ Enjin ] ", err);
      await replyNotice(ctx, this.builder, "[ Enjin ] Eval execution failed.").catch(() => {});
    }
  }

  /**
   * Handles a `/enjin` chat input interaction created with `Enjin.slashCommand()`.
   * Useful when running without `MessageContent` intent.
   */
  public async runInteraction(interaction: ChatInputCommandInteraction, options: InteractionRunOptions = {}) {
    if (!this.owners.includes(interaction.user.id)) {
      await interaction.reply({ content: "[ Enjin ] Unauthorized.", flags: MessageFlags.Ephemeral }).catch(() => {});
      return;
    }

    const ephemeral = options.ephemeral ?? false;
    const engine = interaction.options.getString("engine") ?? undefined;
    let input = interaction.options.getString("input") ?? "";

    if (!input.trim()) {
      const attachment = interaction.options.getAttachment("file");
      if (attachment) {
        const text = await readTextAttachment(attachment);
        if (text !== null) input = text;
      }
    }

    const ctx: Context = {
      interaction,
      ephemeral,
      secrets: this.getSecrets(),
      builder: this.builder,
    };

    try {
      await this.executeEngine(ctx, engine, input);
    } catch (err: unknown) {
      console.error("[ Enjin ] ", err);
      await replyNotice(ctx, this.builder, "[ Enjin ] Eval execution failed.").catch(() => {});
    }
  }
}

export { Enjin };
export type { EnjinBuilder, EnjinOptions };
