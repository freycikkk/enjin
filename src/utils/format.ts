/**
 * Plain-text formatting helpers shared across commands and reports.
 * Avoids Discord `<t:...>` markup because reports render inside code blocks.
 */

const UNITS = ["B", "KB", "MB", "GB", "TB"] as const;
const MAX_DATE_MS = 8_640_000_000_000_000;

/** Formats a byte count into `"1.50 KB"`. Handles negatives and non-finite numbers. */
export function bytes(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "N/A";

  const sign = value < 0 ? "-" : "";
  let size = Math.abs(value);
  let unit = 0;

  while (size >= 1024 && unit < UNITS.length - 1) {
    size /= 1024;
    unit++;
  }

  return `${sign}${unit === 0 ? size : size.toFixed(2)} ${UNITS[unit]}`;
}

/** Formats a number or bigint with thousands separators (`"1,234,567"`). */
export function num(value: number | bigint | null | undefined): string {
  if (value === null || value === undefined) return "N/A";
  if (typeof value === "number" && !Number.isFinite(value)) return "N/A";
  return value.toLocaleString("en-US");
}

/** Formats a boolean as `"Yes"`, `"No"`, or `"N/A"`. */
export function yn(value: boolean | null | undefined): string {
  if (value === null || value === undefined) return "N/A";
  return value ? "Yes" : "No";
}

/** Formats `part` as a percentage of `total`, returning `"N/A"` when `total <= 0`. */
export function percent(part: number, total: number, decimals = 1): string {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return "N/A";
  return `${((part / total) * 100).toFixed(decimals)}%`;
}

/** Formats a duration in milliseconds as `"2d 3h 4m 5s"`. */
export function duration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "N/A";

  const total = Math.floor(ms / 1000);
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;

  const parts: string[] = [];
  if (d) parts.push(`${d}d`);
  if (d || h) parts.push(`${h}h`);
  if (d || h || m) parts.push(`${m}m`);
  parts.push(`${s}s`);

  return parts.join(" ");
}

/** Formats an execution duration in ms as `"12.3 ms"` or `"1.45 s"`. */
export function formatDurationMs(durationMs: number | undefined): string | undefined {
  if (durationMs === undefined || !Number.isFinite(durationMs)) return undefined;
  return durationMs < 1000 ? `${durationMs.toFixed(1)} ms` : `${(durationMs / 1000).toFixed(2)} s`;
}

/** Formats a nanosecond measurement as `"1.23 ms"`. */
export function formatNsToMs(ns: number): string {
  if (!Number.isFinite(ns)) return "N/A";
  return `${(ns / 1e6).toFixed(2)} ms`;
}

function approx(ms: number): string {
  const days = Math.floor(ms / 86_400_000);
  if (days < 365) return duration(ms);
  return `${Math.floor(days / 365)}y ${days % 365}d`;
}

/** Formats a `Date` or ms timestamp as `"2024-05-01 12:30:00 UTC (3y 41d ago)"`. */
export function date(value: Date | number | null | undefined): string {
  if (value === null || value === undefined) return "N/A";

  const ms = value instanceof Date ? value.getTime() : value;
  if (!Number.isFinite(ms) || Math.abs(ms) > MAX_DATE_MS) return "N/A";

  const iso = new Date(ms).toISOString().replace("T", " ").slice(0, 19);
  const diff = Date.now() - ms;
  const rel = diff >= 0 ? `${approx(diff)} ago` : `in ${approx(-diff)}`;
  return `${iso} UTC (${rel})`;
}

/** Joins items with a cap: `"a, b, c (+12 more)"`. */
export function list(items: readonly (string | number)[], max = 15): string {
  if (!items.length) return "None";
  const shown = items.slice(0, max).join(", ");
  return items.length > max ? `${shown} (+${items.length - max} more)` : shown;
}

/** Alias of `list` with a higher default cap for flags and permission lists. */
export function flags(items: readonly string[], max = 30): string {
  return list(items, max);
}

/** Returns string representation, or `"None"` for nullish / empty strings. */
export function str(value: unknown): string {
  if (value === null || value === undefined || value === "") return "None";
  return String(value);
}

/** Collapses whitespace and truncates text to at most `max` characters. */
export function clip(value: string | null | undefined, max = 200): string {
  if (!value) return "None";
  const flat = value.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  if (max <= 3) return flat.slice(0, Math.max(0, max));
  return `${flat.slice(0, max - 3)}...`;
}

/** Resolves a numeric enum value to its label, falling back to the raw number. */
export function enumName(enumObject: Readonly<Record<number, string>>, value: number | null | undefined): string {
  if (value === null || value === undefined) return "N/A";
  return enumObject[value] ?? String(value);
}

/** Formats a numeric RGB color (`0x5865f2`) as `"#5865F2"`. */
export function hex(color: number | null | undefined): string {
  if (color === null || color === undefined || !Number.isFinite(color)) return "None";
  const masked = Math.trunc(color) & 0xffffff;
  return `#${masked.toString(16).padStart(6, "0").toUpperCase()}`;
}
