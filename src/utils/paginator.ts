import { Chunking } from "./Chunking.js";
import { ENJIN_ACCENT_COLOR, isEphemeralTarget, sendContextReply, targetAuthorId } from "./ui.js";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  ContainerBuilder,
  EmbedBuilder,
  MessageFlags,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
} from "discord.js";

import type { ReplyTarget } from "./ui.js";
import type { EnjinBuilder } from "../interface/EnjinOptions.js";
import type { Message, MessageEditOptions, MessageReplyOptions } from "discord.js";

const MAX_STREAM_CHARS = 500_000;

/** Prevents triple backticks inside output from breaking out of the Discord code block. */
export function escapeCodeBlock(text: string): string {
  return text.replace(/```/g, "``\u200b`");
}

export interface PaginatorRefreshData {
  pages: string[];
  footerSuffix?: string;
}

export interface PaginatorExtraOptions {
  footerSuffix?: string;
  onRefresh?: () => Promise<PaginatorRefreshData> | PaginatorRefreshData;
}

/**
 * Shows long text in a code block with navigation, refresh, stop, and delete controls.
 *
 * Works in two modes, picked by the 2nd constructor argument:
 *   - static:    array of finished pages -> used for eval and info reports
 *   - streaming: language string + `append()` calls -> used by `shell`
 *
 * Only the command author can press buttons. Controls disable after idleTimeout
 * (or when Stop/Delete is pressed).
 */
export class Paginator {
  /** All text received so far (streaming mode). */
  private content = "";
  /** True once streaming output hit MAX_STREAM_CHARS. */
  private truncated = false;
  /** The text split into pages. */
  private pages: string[] = [];
  /** Page currently shown, starting at 0. */
  private index = 0;
  /** True once the buttons are dead (timeout, Stop, or Delete pressed). */
  private stopped = false;
  /** The reply message we keep editing. Set in `init()`. */
  private msg!: Message;
  /** True once the running process has ended, so the Stop button is no longer needed. */
  private processKilled = false;
  private readonly streaming: boolean;
  private readonly authorId: string;
  private readonly ephemeral: boolean;
  /** Output that arrived but is not on screen yet. */
  private buffer = "";
  private flushTimer: NodeJS.Timeout | null = null;
  private lastFlushAt = 0;
  /** Minimum ms between message edits. Discord rate limits edits, so we batch. */
  private readonly FLUSH_INTERVAL = 800;
  private footerSuffix: string | undefined;
  private readonly onRefresh: (() => Promise<PaginatorRefreshData> | PaginatorRefreshData) | undefined;

  private firstBtn = new ButtonBuilder().setCustomId("first").setLabel("First").setStyle(ButtonStyle.Secondary);
  private prevBtn = new ButtonBuilder().setCustomId("prev").setLabel("Prev").setStyle(ButtonStyle.Danger);
  private nextBtn = new ButtonBuilder().setCustomId("next").setLabel("Next").setStyle(ButtonStyle.Success);
  private lastBtn = new ButtonBuilder().setCustomId("last").setLabel("Last").setStyle(ButtonStyle.Secondary);
  private refreshBtn = new ButtonBuilder().setCustomId("refresh").setLabel("Refresh").setStyle(ButtonStyle.Primary);
  private stopBtn = new ButtonBuilder().setCustomId("stop").setLabel("Stop").setStyle(ButtonStyle.Secondary);
  private deleteBtn = new ButtonBuilder().setCustomId("delete").setLabel("Delete").setStyle(ButtonStyle.Secondary);

  /**
   * @param source        the owner's message or Context, replies go through this
   * @param pagesOrLang   array of pages (static mode) or language name (streaming mode)
   * @param lang          code block language, used if `pagesOrLang` is not a string
   * @param limit         max characters of one page
   * @param killProcess   called when Stop is pressed, should stop whatever is producing the output
   * @param idleTimeout   ms of no button use before the buttons are disabled
   * @param sanitizer     optional transform (e.g. secret redaction) applied before chunking streamed output
   * @param builder       UI style (`"legacy"`, `"embed"`, or `"container"`). Defaults to `"legacy"`
   * @param extra         optional execution duration suffix and Refresh callback
   */
  constructor(
    private source: ReplyTarget,
    pagesOrLang?: string[] | string,
    private lang = "js",
    private limit = 1900,
    private killProcess?: () => void,
    private idleTimeout = 600000,
    private sanitizer?: (text: string) => string,
    private builder: EnjinBuilder = "legacy",
    extra?: PaginatorExtraOptions
  ) {
    this.authorId = targetAuthorId(source);
    this.ephemeral = isEphemeralTarget(source);
    this.footerSuffix = extra?.footerSuffix;
    this.onRefresh = extra?.onRefresh;

    if (Array.isArray(pagesOrLang)) {
      this.pages = pagesOrLang.length ? pagesOrLang.map(escapeCodeBlock) : [""];
      this.streaming = false;
    } else {
      this.lang = pagesOrLang || this.lang;
      this.pages = [""];
      this.streaming = true;
    }
  }

  /** Shell output uses "sh", it is the only mode that gets a Stop button. */
  private isShell() {
    return this.lang === "sh";
  }

  /** Re-cuts the whole content into pages (streaming mode). */
  private split() {
    const clean = this.sanitizer ? this.sanitizer(this.content) : this.content;
    this.pages = Chunking(escapeCodeBlock(clean), this.limit);

    if (!this.pages.length) {
      this.pages = [""];
    }
  }

  /** Returns the current page code block and footer strings. */
  private currentPage() {
    if (this.streaming) this.split();

    const body = this.pages[this.index] ?? "";
    const codeBlock = `\`\`\`${this.lang}\n${body}\n\`\`\``;
    const suffix = this.footerSuffix ? ` | ${this.footerSuffix}` : "";
    const pageLabel = `Page ${this.index + 1}/${this.pages.length}${suffix}`;

    return { codeBlock, pageLabel };
  }

  /** Builds legacy plain-text content (`codeBlock` + footer), capped at 2000 chars. */
  private formatLegacy() {
    const { codeBlock, pageLabel } = this.currentPage();
    const content = `${codeBlock}\n${pageLabel}`;
    return content.length > 2000 ? "```Output too large```" : content;
  }

  /** Builds an EmbedBuilder for `"embed"` mode. */
  private buildEmbed() {
    const { codeBlock, pageLabel } = this.currentPage();
    const description = codeBlock.length > 4096 ? "```Output too large```" : codeBlock;

    return new EmbedBuilder().setColor(ENJIN_ACCENT_COLOR).setDescription(description).setFooter({ text: pageLabel });
  }

  /** Builds a Components V2 ContainerBuilder for `"container"` mode. */
  private buildContainer(disabled = false) {
    const { codeBlock, pageLabel } = this.currentPage();
    const safeCodeBlock = codeBlock.length > 3800 ? "```Output too large```" : codeBlock;

    const container = new ContainerBuilder()
      .setAccentColor(ENJIN_ACCENT_COLOR)
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(safeCodeBlock),
        new TextDisplayBuilder().setContent(`-# ${pageLabel}`)
      );

    const rows = this.buildButtonRows(disabled);
    if (rows.length) {
      container.addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true));
      for (const row of rows) {
        container.addActionRowComponents(row);
      }
    }

    return container;
  }

  /** Builds the initial reply options for the configured builder. */
  private buildReplyPayload(disabled = false): MessageReplyOptions {
    if (this.builder === "container") {
      return {
        components: [this.buildContainer(disabled)],
        flags: MessageFlags.IsComponentsV2,
      };
    }

    const components = this.buildButtonRows(disabled);

    if (this.builder === "embed") {
      return {
        embeds: [this.buildEmbed()],
        components,
      };
    }

    return {
      content: this.formatLegacy(),
      components,
    };
  }

  /** Builds message/interaction edit options for the configured builder. */
  private buildEditPayload(disabled = false): MessageEditOptions {
    if (this.builder === "container") {
      return {
        components: [this.buildContainer(disabled)],
      };
    }

    const components = this.buildButtonRows(disabled);

    if (this.builder === "embed") {
      return {
        embeds: [this.buildEmbed()],
        components,
      };
    }

    return {
      content: this.formatLegacy(),
      components,
    };
  }

  /** Sends the first message and starts listening for button clicks. Call once. */
  async init() {
    this.msg = await sendContextReply(this.source, this.buildReplyPayload());

    const collector = this.msg.createMessageComponentCollector({
      componentType: ComponentType.Button,
      idle: this.idleTimeout,
    });

    collector.on("collect", async (i) => {
      try {
        // Buttons are for the command author only.
        if (i.user.id !== this.authorId) {
          await i.reply({
            content: "[ Enjin ] Only the command author can use these controls.",
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        // Delete: remove the reply message and stop listening.
        if (i.customId === "delete") {
          this.stopped = true;
          this.clearFlushTimer();
          collector.stop("deleted");
          await i.message.delete().catch(() => {});
          return;
        }

        // Stop: kill the running process, then lock the buttons.
        if (i.customId === "stop") {
          this.killProcess?.();
          this.processKilled = true;
          this.stopped = true;
          this.clearFlushTimer();
          await i.update(this.buildEditPayload(true));
          collector.stop("stopped");
          return;
        }

        // Refresh: re-run diagnostic producer and redraw.
        if (i.customId === "refresh" && this.onRefresh) {
          await i.deferUpdate();
          const refreshed = await this.onRefresh();
          this.pages = refreshed.pages.length ? refreshed.pages.map(escapeCodeBlock) : [""];
          if (refreshed.footerSuffix !== undefined) this.footerSuffix = refreshed.footerSuffix;
          this.index = Math.max(0, Math.min(this.index, this.pages.length - 1));
          await i.editReply(this.buildEditPayload(this.stopped));
          return;
        }

        // Navigation buttons
        if (i.customId === "first") this.index = 0;
        if (i.customId === "prev" && this.index > 0) this.index--;
        if (i.customId === "next" && this.index < this.pages.length - 1) this.index++;
        if (i.customId === "last") this.index = this.pages.length - 1;

        await i.update(this.buildEditPayload());
      } catch {
        // Interaction may have expired or message may have been deleted.
      }
    });

    // Timeout or Stop: grey out all the buttons.
    collector.on("end", (_collected, reason) => {
      this.stopped = true;
      this.clearFlushTimer();
      if (reason !== "stopped" && reason !== "deleted") {
        this.msg?.edit(this.buildEditPayload(true)).catch(() => {});
      }
    });
  }

  private clearFlushTimer() {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
  }

  /** Streaming mode: add new output. The screen is updated at most every FLUSH_INTERVAL ms. */
  append(chunk: string) {
    if (!this.streaming || this.stopped || this.truncated) return;

    const remaining = MAX_STREAM_CHARS - (this.content.length + this.buffer.length);
    if (remaining <= 0) {
      this.truncated = true;
      this.buffer += "\n[truncated] Output limit reached.";
    } else if (chunk.length > remaining) {
      this.truncated = true;
      this.buffer += chunk.slice(0, remaining) + "\n[truncated] Output limit reached.";
    } else {
      this.buffer += chunk;
    }

    if (this.flushTimer) return;

    const elapsed = Date.now() - this.lastFlushAt;
    if (elapsed >= this.FLUSH_INTERVAL) {
      this.flush();
      return;
    }

    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      if (this.buffer && !this.stopped) {
        this.flush();
      }
    }, this.FLUSH_INTERVAL - elapsed);
  }

  /** Moves buffered output into the content and edits the message. Returns true if an edit was issued. */
  private flush(): boolean {
    if (!this.buffer || !this.msg) return false;

    this.content += this.buffer;
    this.buffer = "";
    this.lastFlushAt = Date.now();

    this.split();

    // Pages can change when content grows, keep the index inside the valid range.
    this.index = Math.max(0, Math.min(this.index, this.pages.length - 1));

    this.msg.edit(this.buildEditPayload(this.stopped)).catch(() => {});
    return true;
  }

  /** Static mode: swap in new pages and redraw. */
  updatePages(pages: string[]) {
    if (this.streaming) return;

    this.pages = pages.length ? pages.map(escapeCodeBlock) : [""];

    this.index = Math.max(0, Math.min(this.index, this.pages.length - 1));

    this.msg?.edit(this.buildEditPayload(this.stopped)).catch(() => {});
  }

  /**
   * Builds up to 2 button rows (Discord allows at most 5 buttons per row).
   * Single-page non-shell outputs still show controls when Refresh or Delete apply.
   */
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

    if (!this.streaming && this.onRefresh) {
      actions.push(ButtonBuilder.from(this.refreshBtn).setDisabled(disabled));
    }

    if (this.streaming && !this.processKilled) {
      actions.push(ButtonBuilder.from(this.stopBtn).setDisabled(disabled));
    }

    const showDelete = !this.ephemeral && (this.pages.length > 1 || this.isShell() || Boolean(this.onRefresh));
    if (showDelete) {
      actions.push(ButtonBuilder.from(this.deleteBtn).setDisabled(disabled));
    }

    const total = nav.length + actions.length;
    if (total === 0) return [];

    if (total <= 5) {
      return [new ActionRowBuilder<ButtonBuilder>().addComponents(...nav, ...actions)];
    }

    const rows: ActionRowBuilder<ButtonBuilder>[] = [];
    if (nav.length) rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(...nav));
    if (actions.length) rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(...actions));
    return rows;
  }

  /** Call when the process finished (or was killed). Shows the last output and removes the Stop button. */
  markProcessKilled() {
    this.processKilled = true;
    this.clearFlushTimer();
    const flushed = this.flush();
    if (!flushed && !this.stopped) {
      this.msg?.edit(this.buildEditPayload(this.stopped)).catch(() => {});
    }
  }
}
