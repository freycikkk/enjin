/** Minimum length for non-token secrets to prevent masking common words or ports. */
const MIN_SECRET_LENGTH = 8;

/** Common non-sensitive env values that should never be redacted. */
const HARMLESS_VALUES = new Set([
  "undefined",
  "null",
  "nan",
  "true",
  "false",
  "production",
  "development",
  "test",
  "staging",
  "localhost",
  "utf-8",
  "bash",
  "zsh",
  "linux",
]);

const DIGITS_ONLY = /^\d+$/;
const POSIX_OR_RELATIVE_PATH = /^[/\\~.]/;
const WINDOWS_DRIVE_PATH = /^[A-Za-z]:[/\\]/;

function normalizeSecrets(secrets: readonly string[] | undefined): string[] {
  if (!secrets?.length) return [];

  const unique = new Set<string>();
  for (const raw of secrets) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length < MIN_SECRET_LENGTH) continue;
    if (HARMLESS_VALUES.has(trimmed.toLowerCase())) continue;
    if (DIGITS_ONLY.test(trimmed)) continue;
    if (POSIX_OR_RELATIVE_PATH.test(trimmed)) continue;
    if (WINDOWS_DRIVE_PATH.test(trimmed)) continue;
    unique.add(trimmed);
  }

  // Longest first so nested secrets are masked as a single token.
  return [...unique].sort((a, b) => b.length - a.length);
}

/**
 * Compiles secret and token redaction patterns once so streaming commands
 * (such as `shell`) avoid re-filtering and re-sorting on every flush.
 */
export function createSanitizer(
  secrets: readonly string[] | undefined,
  token?: string | null
): (value: string) => string {
  const cleanToken = token?.trim() || null;
  const compiled = normalizeSecrets(secrets);

  if (!cleanToken && compiled.length === 0) {
    return (value: string): string => value;
  }

  return (value: string): string => {
    let out = value;
    if (cleanToken) out = out.replaceAll(cleanToken, "[access token hidden]");
    for (const secret of compiled) {
      out = out.replaceAll(secret, "[secret]");
    }
    return out;
  };
}

/** Redacts the bot token and configured secrets from `value`. */
export function sanitize(value: string, secrets: readonly string[] | undefined, token?: string | null): string {
  return createSanitizer(secrets, token)(value);
}
