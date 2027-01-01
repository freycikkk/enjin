/** Discord's epoch: 2015-01-01T00:00:00.000Z. */
const DISCORD_EPOCH = 1420070400000n;

/** Matches Discord snowflake IDs without slicing substrings of longer numeric tokens. */
export const SNOWFLAKE_PATTERN = /(?<!\d)\d{15,21}(?!\d)/g;

const EXACT_SNOWFLAKE = /^\d{15,21}$/;

/** Extracts all snowflake-shaped IDs from arbitrary text (raw IDs, mentions, URLs). */
export function extractSnowflakes(input: string | undefined): string[] {
  if (!input) return [];
  return input.match(SNOWFLAKE_PATTERN) ?? [];
}

/**
 * Extracts a single snowflake ID by index from arbitrary input.
 * Returns `null` if no matching ID is present at `index`.
 */
export function parseSnowflake(input: string | undefined, index = 0): string | null {
  const matches = extractSnowflakes(input);
  return matches[index] ?? null;
}

/**
 * Parses channel/message IDs from Discord URLs (`/channels/@me/CH/MSG` or
 * `/channels/GUILD/CH/MSG`), space-separated pairs, or single IDs.
 */
export function parseChannelOrMessageIds(input: string | undefined): {
  readonly guildId: string | null;
  readonly channelId: string | null;
  readonly messageId: string | null;
} {
  const trimmed = input?.trim();
  if (!trimmed) return { guildId: null, channelId: null, messageId: null };

  const ids = extractSnowflakes(trimmed);
  if (trimmed.includes("/channels/@me/")) {
    return { guildId: null, channelId: ids[0] ?? null, messageId: ids[1] ?? null };
  }

  if (trimmed.includes("/channels/")) {
    return { guildId: ids[0] ?? null, channelId: ids[1] ?? null, messageId: ids[2] ?? null };
  }

  if (ids.length >= 2) {
    return { guildId: null, channelId: ids[0] ?? null, messageId: ids[1] ?? null };
  }

  if (ids.length === 1) {
    return { guildId: null, channelId: null, messageId: ids[0] ?? null };
  }

  return { guildId: null, channelId: null, messageId: null };
}

/** Computes the Unix millisecond creation timestamp encoded in a Discord snowflake. */
export function snowflakeTime(id: string): number {
  if (!EXACT_SNOWFLAKE.test(id)) {
    throw new RangeError(`[ Enjin ] Invalid snowflake ID: "${id}".`);
  }
  return Number((BigInt(id) >> 22n) + DISCORD_EPOCH);
}
