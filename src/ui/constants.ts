/** Discord blurple accent color used by embeds and Components V2 containers. */
export const ENJIN_ACCENT_COLOR = 0x5865f2;

/** Discord hard limit for message `content` strings. */
export const DISCORD_MESSAGE_LIMIT = 2000;

/** Discord hard limit for embed descriptions. */
export const DISCORD_EMBED_DESC_LIMIT = 4096;

/** Safe limit for Components V2 text display inside a container. */
export const CONTAINER_TEXT_LIMIT = 3800;

/** Default character limit per paginated code-block page. */
export const DEFAULT_PAGE_SIZE = 1900;

/** Default inactivity timeout before pagination controls are disabled (10 minutes). */
export const DEFAULT_IDLE_TIMEOUT_MS = 600_000;

/** Minimum interval between live streaming edits to respect Discord rate limits. */
export const STREAM_FLUSH_INTERVAL_MS = 800;

/** Hard cap on accumulated streamed output per command invocation. */
export const MAX_STREAM_CHARS = 500_000;

/** Outputs spanning more than this many pages are uploaded as a file attachment automatically. */
export const AUTO_FILE_PAGE_LIMIT = 15;
