import path from "node:path";

import type { Attachment } from "discord.js";

const MAX_ATTACHMENT_BYTES = 512_000;
const FETCH_TIMEOUT_MS = 10_000;

const TEXT_EXTENSIONS = new Set([
  ".txt",
  ".js",
  ".mjs",
  ".cjs",
  ".ts",
  ".mts",
  ".cts",
  ".json",
  ".sh",
  ".bash",
  ".zsh",
  ".ps1",
  ".py",
  ".md",
  ".yml",
  ".yaml",
  ".ini",
  ".toml",
  ".log",
  ".env",
  ".csv",
  ".xml",
  ".html",
  ".css",
  ".sql",
]);

const TEXT_CONTENT_TYPES = [
  "text/",
  "application/json",
  "application/javascript",
  "application/typescript",
  "application/x-sh",
  "application/xml",
];

/** True when a Discord attachment is a reasonably sized text or code file. */
export function isTextAttachment(attachment: Attachment): boolean {
  if (attachment.size <= 0 || attachment.size > MAX_ATTACHMENT_BYTES) return false;

  const contentType = attachment.contentType?.toLowerCase();
  if (contentType && TEXT_CONTENT_TYPES.some((prefix) => contentType.startsWith(prefix))) {
    return true;
  }

  const ext = path.extname(attachment.name).toLowerCase();
  return TEXT_EXTENSIONS.has(ext);
}

/** Downloads a text attachment from Discord's CDN with size and host checks. */
export async function readTextAttachment(attachment: Attachment): Promise<string | null> {
  if (!isTextAttachment(attachment)) return null;

  let url: URL;
  try {
    url = new URL(attachment.url);
  } catch {
    return null;
  }

  if (url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase();
  if (
    host !== "cdn.discordapp.com"
    && host !== "media.discordapp.net"
    && !host.endsWith(".discordapp.com")
    && !host.endsWith(".discordapp.net")
  ) {
    return null;
  }

  try {
    const res = await fetch(url.toString(), {
      redirect: "error",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return null;

    const body: (AsyncIterable<unknown> & { cancel(): Promise<unknown> }) | null = res.body;
    if (!body) return null;

    const chunks: Uint8Array[] = [];
    let total = 0;

    for await (const chunk of body) {
      if (!(chunk instanceof Uint8Array)) continue;
      total += chunk.byteLength;
      if (total > MAX_ATTACHMENT_BYTES) {
        await body.cancel().catch(() => {});
        return null;
      }
      chunks.push(chunk);
    }

    return Buffer.concat(chunks).toString("utf8");
  } catch {
    return null;
  }
}
