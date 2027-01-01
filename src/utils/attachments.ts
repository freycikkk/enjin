import path from "node:path";
import { readLimitedBody } from "./httpStream.js";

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
] as const;

function isDiscordCdnUrl(rawUrl: string): URL | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }

  if (url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (url.port !== "" && url.port !== "443") return null;

  const host = url.hostname.toLowerCase();
  const allowed =
    host === "cdn.discordapp.com" ||
    host === "media.discordapp.net" ||
    host.endsWith(".discordapp.com") ||
    host.endsWith(".discordapp.net");

  return allowed ? url : null;
}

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

/** Downloads a text attachment from Discord's CDN with strict host, port, and size checks. */
export async function readTextAttachment(attachment: Attachment): Promise<string | null> {
  if (!isTextAttachment(attachment)) return null;

  const url = isDiscordCdnUrl(attachment.url);
  if (!url) return null;

  try {
    const res = await fetch(url.toString(), {
      redirect: "error",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return null;

    const result = await readLimitedBody(res, MAX_ATTACHMENT_BYTES);
    return result.ok ? result.text : null;
  } catch {
    return null;
  }
}
