import type { TimestampStylesString } from "discord.js";

/** Either a `Date` instance or a Unix millisecond timestamp. */
export type DateLike = Date | number;

function toUnixSeconds(date: DateLike): number | null {
  const ms = date instanceof Date ? date.getTime() : date;
  if (!Number.isFinite(ms)) return null;
  return Math.floor(ms / 1000);
}

/**
 * Formats a Discord timestamp (`<t:unix>` or `<t:unix:style>`).
 * Returns `"N/A"` for invalid dates or non-finite timestamps.
 */
export function formatDiscordTimestamp(date: DateLike, style?: TimestampStylesString): string {
  const unix = toUnixSeconds(date);
  if (unix === null) return "N/A";
  return `<t:${unix}${style ? `:${style}` : ""}>`;
}

/** Shortcut for Discord's relative timestamp style (`<t:unix:R>`). */
export function formatRelativeTimestamp(date: DateLike): string {
  return formatDiscordTimestamp(date, "R");
}
