import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, MessageFlags } from "discord.js";
import { getAuthorId, isEphemeral } from "../core/context.js";
import { logError } from "../core/logger.js";
import { escapeCodeBlock } from "../utils/codeBlock.js";
import { DEFAULT_IDLE_TIMEOUT_MS, DEFAULT_PAGE_SIZE } from "./constants.js";
import { buildPageEditPayload, buildPageReplyPayload } from "./renderers.js";
import { StreamBuffer } from "./streamBuffer.js";
import { sendReply } from "./transport.js";

import type { Context } from "../core/context.js";
import type {
  ButtonInteraction,
  InteractionCollector,
  Message,
  MessageEditOptions,
  MessageReplyOptions,
} from "discord.js";

export interface PaginatorRefreshData {
  readonly pages: readonly string[];
  readonly footerSuffix?: string;
}

interface BasePaginatorOptions {
  readonly ctx: Context;
  readonly lang?: string;
  readonly limit?: number;
  readonly idleTimeoutMs?: number;
}

export interface StaticPaginatorOptions extends BasePaginatorOptions {
  readonly mode: "static";
  readonly pages: readonly string[];
  readonly footerSuffix?: string;
  readonly onRefresh?: () => Promise<PaginatorRefreshData> | PaginatorRefreshData;
}

export interface StreamingPaginatorOptions extends BasePaginatorOptions {
  readonly mode: "streaming";
  readonly sanitizer?: (text: string) => string;
  readonly killProcess?: () => void;
}

export type PaginatorOptions = StaticPaginatorOptions | StreamingPaginatorOptions;

/**
 * Interactive paginated code-block renderer supporting static reports and
 * live-streaming shell output with author-locked controls.
 */
export class Paginator {
  private readonly ctx: Context;
  private readonly mode: "static" | "streaming";
  private readonly lang: string;
  private readonly idleTimeoutMs: number;
  private readonly authorId: string;
  private readonly ephemeral: boolean;
  private readonly killProcess: (() => void) | undefined;
  private readonly onRefresh: (() => Promise<PaginatorRefreshData> | PaginatorRefreshData) | undefined;
  private readonly stream: StreamBuffer | null;

  private pages: string[];
  private index = 0;
  private stopped = false;
  private processKilled = false;
  private footerSuffix: string | undefined;
  private msg: Message | null = null;
  private collector: InteractionCollector<ButtonInteraction> | null = null;

  private readonly firstBtn = new ButtonBuilder()
    .setCustomId("first")
    .setLabel("First")
    .setStyle(ButtonStyle.Secondary);
  private readonly prevBtn = new ButtonBuilder().setCustomId("prev").setLabel("Prev").setStyle(ButtonStyle.Danger);
  private readonly nextBtn = new ButtonBuilder().setCustomId("next").setLabel("Next").setStyle(ButtonStyle.Success);
  private readonly lastBtn = new ButtonBuilder().setCustomId("last").setLabel("Last").setStyle(ButtonStyle.Secondary);
  private readonly refreshBtn = new ButtonBuilder()
    .setCustomId("refresh")
    .setLabel("Refresh")
    .setStyle(ButtonStyle.Primary);
  private readonly stopBtn = new ButtonBuilder().setCustomId("stop").setLabel("Stop").setStyle(ButtonStyle.Secondary);
  private readonly deleteBtn = new ButtonBuilder()
    .setCustomId("delete")
    .setLabel("Delete")
    .setStyle(ButtonStyle.Secondary);

  constructor(options: PaginatorOptions) {
    this.ctx = options.ctx;
    this.mode = options.mode;
    this.lang = options.lang ?? "js";
    this.idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
    this.authorId = getAuthorId(options.ctx);
    this.ephemeral = isEphemeral(options.ctx);

    if (options.mode === "static") {
      this.pages = options.pages.length > 0 ? options.pages.map(escapeCodeBlock) : [""];
      this.footerSuffix = options.footerSuffix;
      this.onRefresh = options.onRefresh;
      this.killProcess = undefined;
      this.stream = null;
    } else {
      this.pages = [""];
      this.footerSuffix = undefined;
      this.onRefresh = undefined;
      this.killProcess = options.killProcess;
      this.stream = new StreamBuffer({
        limit: options.limit ?? DEFAULT_PAGE_SIZE,
        ...(options.sanitizer ? { sanitizer: options.sanitizer } : {}),
        onFlush: () => {
          this.flush();
        },
      });
    }
  }

  /** Sends the initial paginated message and attaches button interaction listeners. */
  public async init(): Promise<void> {
    this.msg = await sendReply(this.ctx, this.buildReplyPayload());

    const collector = this.msg.createMessageComponentCollector({
      componentType: ComponentType.Button,
      idle: this.idleTimeoutMs,
    });
    this.collector = collector;

    collector.on("collect", (interaction) => {
      void this.handleButton(interaction, collector);
    });

    collector.on("end", (_collected, reason) => {
      this.stopped = true;
      this.stream?.clearTimer();
      if (reason !== "stopped" && reason !== "deleted" && this.msg) {
        void this.msg.edit(this.buildEditPayload(true)).catch(() => {});
      }
    });
  }

  /** Streaming mode: appends new output chunk to the capped, throttled stream buffer. */
  public append(chunk: string): void {
    if (this.mode !== "streaming" || this.stopped || !this.stream) return;
    this.stream.append(chunk);
  }

  /** Streaming mode: marks the underlying process exited, flushes final output, and hides Stop. */
  public markProcessKilled(): void {
    this.processKilled = true;
    this.stream?.clearTimer();
    if (this.stopped) return;

    const flushed = this.flush();
    if (!flushed && this.msg) {
      void this.msg.edit(this.buildEditPayload(false)).catch(() => {});
    }
  }

  /** Stops the collector and clears any pending timers deterministically. */
  public dispose(): void {
    this.stopped = true;
    this.stream?.clearTimer();
    this.collector?.stop("stopped");
    this.collector = null;
  }

  private async handleButton(
    interaction: ButtonInteraction,
    collector: InteractionCollector<ButtonInteraction>
  ): Promise<void> {
    try {
      if (interaction.user.id !== this.authorId) {
        await interaction.reply({
          content: "[ Enjin ] Only the command author can use these controls.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (interaction.customId === "delete") {
        // Always terminate any live child process when the owner deletes the output message.
        if (this.mode === "streaming" && !this.processKilled) {
          this.killProcess?.();
          this.processKilled = true;
        }
        this.stopped = true;
        this.stream?.clearTimer();
        collector.stop("deleted");
        await interaction.message.delete().catch(() => {});
        return;
      }

      if (interaction.customId === "stop") {
        this.killProcess?.();
        this.processKilled = true;
        this.stopped = true;
        this.stream?.clearTimer();
        await interaction.update(this.buildEditPayload(true));
        collector.stop("stopped");
        return;
      }

      if (interaction.customId === "refresh" && this.onRefresh) {
        await interaction.deferUpdate();
        try {
          const refreshed = await this.onRefresh();
          this.pages = refreshed.pages.length > 0 ? refreshed.pages.map(escapeCodeBlock) : [""];
          if (refreshed.footerSuffix !== undefined) this.footerSuffix = refreshed.footerSuffix;
          this.index = Math.max(0, Math.min(this.index, this.pages.length - 1));
          await interaction.editReply(this.buildEditPayload(this.stopped));
        } catch (err: unknown) {
          logError("paginator:refresh", err);
          await interaction
            .followUp({
              content: "[ Enjin ] Refresh failed.",
              flags: MessageFlags.Ephemeral,
            })
            .catch(() => {});
        }
        return;
      }

      if (interaction.customId === "first") this.index = 0;
      if (interaction.customId === "prev" && this.index > 0) this.index--;
      if (interaction.customId === "next" && this.index < this.pages.length - 1) this.index++;
      if (interaction.customId === "last") this.index = this.pages.length - 1;

      await interaction.update(this.buildEditPayload());
    } catch {
      // Interaction token may have expired or message may have been deleted.
    }
  }

  private flush(): boolean {
    if (this.stopped || !this.stream || !this.msg) return false;
    if (!this.stream.commit()) return false;

    this.pages = this.stream.getPages();
    this.index = Math.max(0, Math.min(this.index, this.pages.length - 1));
    void this.msg.edit(this.buildEditPayload(false)).catch(() => {});
    return true;
  }

  private currentPage(): { codeBlock: string; pageLabel: string } {
    const body = this.pages[this.index] ?? "";
    const codeBlock = `\`\`\`${this.lang}\n${body}\n\`\`\``;
    const suffix = this.footerSuffix ? ` | ${this.footerSuffix}` : "";
    const pageLabel = `Page ${this.index + 1}/${this.pages.length}${suffix}`;
    return { codeBlock, pageLabel };
  }

  private buildReplyPayload(disabled = false): MessageReplyOptions {
    const { codeBlock, pageLabel } = this.currentPage();
    return buildPageReplyPayload({
      builder: this.ctx.builder,
      codeBlock,
      pageLabel,
      rows: this.buildButtonRows(disabled),
    });
  }

  private buildEditPayload(disabled = false): MessageEditOptions {
    const { codeBlock, pageLabel } = this.currentPage();
    return buildPageEditPayload({
      builder: this.ctx.builder,
      codeBlock,
      pageLabel,
      rows: this.buildButtonRows(disabled),
    });
  }

  private buildButtonRows(disabled = false): ActionRowBuilder<ButtonBuilder>[] {
    const nav: ButtonBuilder[] = [];
    const actions: ButtonBuilder[] = [];

    if (this.pages.length > 2) {
      nav.push(
        ButtonBuilder.from(this.firstBtn).setDisabled(disabled || this.index === 0),
        ButtonBuilder.from(this.prevBtn).setDisabled(disabled || this.index === 0),
        ButtonBuilder.from(this.nextBtn).setDisabled(disabled || this.index === this.pages.length - 1),
        ButtonBuilder.from(this.lastBtn).setDisabled(disabled || this.index === this.pages.length - 1)
      );
    } else if (this.pages.length === 2) {
      nav.push(
        ButtonBuilder.from(this.prevBtn).setDisabled(disabled || this.index === 0),
        ButtonBuilder.from(this.nextBtn).setDisabled(disabled || this.index === 1)
      );
    }

    if (this.mode === "static" && this.onRefresh) {
      actions.push(ButtonBuilder.from(this.refreshBtn).setDisabled(disabled));
    }

    if (this.mode === "streaming" && !this.processKilled) {
      actions.push(ButtonBuilder.from(this.stopBtn).setDisabled(disabled));
    }

    const showDelete =
      !this.ephemeral && (this.pages.length > 1 || this.mode === "streaming" || Boolean(this.onRefresh));
    if (showDelete) {
      actions.push(ButtonBuilder.from(this.deleteBtn).setDisabled(disabled));
    }

    const total = nav.length + actions.length;
    if (total === 0) return [];
    if (total <= 5) {
      return [new ActionRowBuilder<ButtonBuilder>().addComponents(...nav, ...actions)];
    }

    const rows: ActionRowBuilder<ButtonBuilder>[] = [];
    if (nav.length > 0) rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(...nav));
    if (actions.length > 0) rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(...actions));
    return rows;
  }
}
