import util from "node:util";
import { createSanitizer } from "../security/sanitizer.js";
import { chunkText } from "../utils/chunking.js";
import { escapeCodeBlock } from "../utils/codeBlock.js";
import { bytes, formatDurationMs } from "../utils/format.js";
import { AUTO_FILE_PAGE_LIMIT, DEFAULT_PAGE_SIZE } from "./constants.js";
import { Paginator } from "./paginator.js";
import { buildFilePayload } from "./renderers.js";
import { sendReply } from "./transport.js";

import type { Context } from "../core/context.js";
import type { InfoReport } from "../reports/InfoReport.js";
import type { PaginatorRefreshData } from "./paginator.js";

/** Shared `util.inspect` defaults used by `sendResult` and `shard`. */
export const DEFAULT_INSPECT_OPTIONS = {
  depth: Infinity,
  maxArrayLength: Infinity,
  breakLength: 80,
  compact: false,
} as const;

export interface SendResultOptions {
  readonly lang?: string;
  readonly durationMs?: number;
  readonly depth?: number;
  readonly json?: boolean;
  readonly file?: boolean;
  readonly filename?: string;
  readonly onRefresh?: () => Promise<InfoReport | string> | InfoReport | string;
}

function stringifyValue(value: unknown, depth?: number, json?: boolean): { text: string; ext: string } {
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
    text: util.inspect(value, depth !== undefined ? { ...DEFAULT_INSPECT_OPTIONS, depth } : DEFAULT_INSPECT_OPTIONS),
    ext: "js",
  };
}

function sanitizeFilename(name: string): string {
  const cleaned = name.replace(/[^\w.-]/g, "_").replace(/^\.+/, "");
  return cleaned || "enjin-output.txt";
}

function preparePages(text: string, redact: (input: string) => string): { sanitized: string; pages: string[] } {
  const sanitized = redact(text);
  return {
    sanitized,
    pages: chunkText(escapeCodeBlock(sanitized), DEFAULT_PAGE_SIZE),
  };
}

/**
 * Sends any value back as a redacted paginated code block (or file attachment
 * when `--file` is requested or output exceeds `AUTO_FILE_PAGE_LIMIT` pages).
 */
export async function sendResult(
  ctx: Context,
  value: unknown,
  token: string | null | undefined,
  options: SendResultOptions = {}
): Promise<void> {
  const redact = createSanitizer(ctx.secrets, token);
  const { text, ext } = stringifyValue(value, options.depth, options.json);
  const lang = options.json && ext === "json" ? "json" : (options.lang ?? "js");
  const { sanitized, pages } = preparePages(text, redact);
  const durationText = formatDurationMs(options.durationMs);

  if (options.file || pages.length > AUTO_FILE_PAGE_LIMIT) {
    const resolvedExt = ext === "json" ? "json" : lang === "ini" ? "ini" : ext;
    const filename = sanitizeFilename(options.filename ?? `enjin-output.${resolvedExt}`);
    const byteSize = Buffer.byteLength(sanitized, "utf8");
    const lines = sanitized ? sanitized.split(/\r?\n/).length : 0;
    const suffix = durationText ? ` | ${durationText}` : "";
    const summary = `Output attached as \`${filename}\` (${bytes(byteSize)}, ${lines} lines${suffix}).`;
    await sendReply(ctx, buildFilePayload(ctx.builder, summary, sanitized, filename));
    return;
  }

  const refreshFn = options.onRefresh;
  const paginator = new Paginator({
    ctx,
    mode: "static",
    pages,
    lang,
    ...(durationText ? { footerSuffix: durationText } : {}),
    ...(refreshFn
      ? {
          onRefresh: async (): Promise<PaginatorRefreshData> => {
            const started = performance.now();
            const updated = await refreshFn();
            const raw = typeof updated === "string" ? updated : updated.render();
            const refreshed = preparePages(raw, redact);
            const elapsed = formatDurationMs(performance.now() - started);
            return {
              pages: refreshed.pages,
              ...(elapsed ? { footerSuffix: elapsed } : {}),
            };
          },
        }
      : {}),
  });

  await paginator.init();
}

/** Sends an `InfoReport` as a redacted, INI-highlighted paginated code block. */
export async function sendReport(
  ctx: Context,
  report: InfoReport,
  token: string | null | undefined,
  options: Omit<SendResultOptions, "lang"> = {}
): Promise<void> {
  await sendResult(ctx, report.render(), token, { ...options, lang: "ini" });
}
