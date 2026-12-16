import { bytes } from "./format.js";
import { Chunking } from "./Chunking.js";
import { sanitize } from "./sanitize.js";
import { Paginator, escapeCodeBlock } from "./paginator.js";
import { ENJIN_ACCENT_COLOR, sendContextReply, targetBuilder } from "./ui.js";
import {
  AttachmentBuilder,
  ContainerBuilder,
  EmbedBuilder,
  FileBuilder,
  MessageFlags,
  TextDisplayBuilder,
} from "discord.js";
import util from "node:util";

import type { ReplyTarget } from "./ui.js";
import type { InfoReport } from "../class/InfoReport.js";
import type { PaginatorRefreshData } from "./paginator.js";
import type { EnjinBuilder } from "../interface/EnjinOptions.js";

const AUTO_FILE_PAGE_LIMIT = 15;

export interface SendResultOptions {
  lang?: string;
  builder?: EnjinBuilder;
  durationMs?: number;
  depth?: number;
  json?: boolean;
  file?: boolean;
  filename?: string;
  onRefresh?: () => Promise<InfoReport | string> | InfoReport | string;
}

/** Converts a value to display text using inspect or JSON formatting. */
function stringify(value: unknown, depth?: number, json?: boolean): { text: string; ext: string } {
  if (typeof value === "string") {
    return { text: value, ext: json ? "json" : "txt" };
  }

  if (json) {
    try {
      const text = JSON.stringify(
        value,
        (_key, item: unknown) => (typeof item === "bigint" ? item.toString() : item),
        2
      );
      return { text: text ?? "undefined", ext: "json" };
    } catch {
      // Circular or non-serializable values fall back to util.inspect.
    }
  }

  return {
    text: util.inspect(value, {
      depth: depth ?? Infinity,
      maxArrayLength: Infinity,
      breakLength: 80,
      compact: false,
    }),
    ext: "js",
  };
}

function formatDuration(durationMs: number | undefined): string | undefined {
  if (durationMs === undefined || !Number.isFinite(durationMs)) return undefined;
  return durationMs < 1000 ? `${durationMs.toFixed(1)} ms` : `${(durationMs / 1000).toFixed(2)} s`;
}

/** Sends a redacted file attachment formatted for the active UI builder. */
async function sendAsFile(
  target: ReplyTarget,
  content: string,
  builder: EnjinBuilder,
  filename: string,
  durationText: string | undefined
) {
  const byteSize = Buffer.byteLength(content, "utf8");
  const lines = content ? content.split(/\r?\n/).length : 0;
  const suffix = durationText ? ` | ${durationText}` : "";
  const summary = `Output attached as \`${filename}\` (${bytes(byteSize)}, ${lines} lines${suffix}).`;
  const attachment = new AttachmentBuilder(Buffer.from(content, "utf8"), { name: filename });

  if (builder === "embed") {
    await sendContextReply(target, {
      embeds: [new EmbedBuilder().setColor(ENJIN_ACCENT_COLOR).setTitle("Enjin Output").setDescription(summary)],
      files: [attachment],
    });
    return;
  }

  if (builder === "container") {
    const container = new ContainerBuilder()
      .setAccentColor(ENJIN_ACCENT_COLOR)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`### Enjin Output\n${summary}`))
      .addFileComponents(new FileBuilder().setURL(`attachment://${filename}`));

    await sendContextReply(target, {
      components: [container],
      files: [attachment],
      flags: MessageFlags.IsComponentsV2,
    });
    return;
  }

  await sendContextReply(target, {
    content: summary,
    files: [attachment],
  });
}

/**
 * Sends any value back to the channel as a paginated code block (or file attachment).
 * Accepts either legacy positional options or a `SendResultOptions` object.
 */
export async function sendResult(
  target: ReplyTarget,
  value: unknown,
  secrets: string[] | undefined,
  token: string | null | undefined,
  langOrOptions: string | SendResultOptions = "js",
  builderArg?: EnjinBuilder
) {
  const opts: SendResultOptions =
    typeof langOrOptions === "string" ?
      { lang: langOrOptions, ...(builderArg ? { builder: builderArg } : {}) }
    : langOrOptions;

  const builder = opts.builder ?? targetBuilder(target);
  const { text, ext } = stringify(value, opts.depth, opts.json);
  const lang = opts.json && ext === "json" ? "json" : (opts.lang ?? "js");
  const sanitized = sanitize(text, secrets, token);
  const durationText = formatDuration(opts.durationMs);
  const pages = Chunking(escapeCodeBlock(sanitized));

  if (opts.file || pages.length > AUTO_FILE_PAGE_LIMIT) {
    const filename =
      opts.filename
      ?? `enjin-output.${
        opts.json ? "json"
        : lang === "ini" ? "ini"
        : ext
      }`;
    await sendAsFile(target, sanitized, builder, filename, durationText);
    return;
  }

  const refreshFn = opts.onRefresh;
  const paginator = new Paginator(target, pages, lang, 1900, undefined, 600000, undefined, builder, {
    ...(durationText ? { footerSuffix: durationText } : {}),
    ...(refreshFn ?
      {
        onRefresh: async (): Promise<PaginatorRefreshData> => {
          const started = performance.now();
          const updated = await refreshFn();
          const raw = typeof updated === "string" ? updated : updated.render();
          const cleaned = escapeCodeBlock(sanitize(raw, secrets, token));
          const elapsed = formatDuration(performance.now() - started);
          return {
            pages: Chunking(cleaned),
            ...(elapsed ? { footerSuffix: elapsed } : {}),
          };
        },
      }
    : {}),
  });
  await paginator.init();
}

/**
 * Sends an InfoReport as a paginated code block.
 * Goes through `sendResult` so secrets and the bot token are still scrubbed.
 * "ini" is used as the language because it colours `[Section]` headers nicely.
 */
export async function sendReport(
  target: ReplyTarget,
  report: InfoReport,
  secrets: string[] | undefined,
  token: string | null | undefined,
  builderOrOptions?: EnjinBuilder | Omit<SendResultOptions, "lang">
) {
  const opts: SendResultOptions =
    typeof builderOrOptions === "string" ?
      { lang: "ini", builder: builderOrOptions }
    : { ...builderOrOptions, lang: "ini" };

  await sendResult(target, report.render(), secrets, token, opts);
}
