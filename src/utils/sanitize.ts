/**
 * Hides secrets in text before it is sent to Discord.
 * The bot token gets its own label so it's obvious when the token leaked into an output.
 */
export function sanitize(value: string, secrets: string[] | undefined, token?: string | null): string {
  // Shorter values show up in normal text all the time (ports, "dev", "true"),
  // so masking them would blank out harmless output.
  const MIN_SECRET_LENGTH = 8;

  // Common env values that are settings, not secrets. If these get masked,
  // half of every output turns into [secret].
  const HARMLESS = new Set([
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

  const list = [
    ...new Set(
      (secrets ?? [])
        // Trim first so " \n" counts as empty and a padded real secret still matches.
        .map((s) => (typeof s === "string" ? s.trim() : ""))
        .filter((s): s is string => {
          if (!s || s.length < MIN_SECRET_LENGTH) return false;
          if (HARMLESS.has(s.toLowerCase())) return false;
          // Plain numbers (ports, ids, timeouts) and file paths are settings too.
          if (/^\d+$/.test(s)) return false;
          if (/^[/\\~.]/.test(s)) return false;
          if (/^[A-Za-z]:[/\\]/.test(s)) return false;
          return true;
        })
    ),
  ].sort((a, b) => b.length - a.length); // longest first, so nested secrets get hidden whole

  let out = value;

  // Token goes first so it always gets its own label.
  const cleanToken = token?.trim();
  if (cleanToken) out = out.replaceAll(cleanToken, "[access token hidden]");

  for (const secret of list) out = out.replaceAll(secret, "[secret]");
  return out;
}
