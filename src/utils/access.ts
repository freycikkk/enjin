/**
 * Minimal safe property readers for union/partial Discord.js structures
 * (such as `Invite.channel`, `Invite.targetApplication`, and `process.features`).
 * Prefer native discord.js type guards whenever available.
 */

function isRecord(obj: unknown): obj is Record<string, unknown> {
  return obj !== null && obj !== undefined && typeof obj === "object";
}

export function isMap(value: unknown): value is ReadonlyMap<unknown, unknown> {
  return value instanceof Map;
}

export function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

/** Reads a property from an object record, rejecting prototype-pollution keys. */
export function read(obj: unknown, key: string): unknown {
  if (!isRecord(obj)) return undefined;
  if (key === "__proto__" || key === "constructor" || key === "prototype") return undefined;
  return obj[key];
}

export function readStr(obj: unknown, key: string): string | undefined {
  const value = read(obj, key);
  return typeof value === "string" ? value : undefined;
}

export function readNum(obj: unknown, key: string): number | undefined {
  const value = read(obj, key);
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function readBool(obj: unknown, key: string): boolean | undefined {
  const value = read(obj, key);
  return typeof value === "boolean" ? value : undefined;
}

/** Returns `.cache.size` of a manager property on `obj`, if present. */
export function cacheSize(obj: unknown, key: string): number | undefined {
  const manager = read(obj, key);
  const cache = read(manager, "cache");
  return isMap(cache) ? cache.size : undefined;
}
