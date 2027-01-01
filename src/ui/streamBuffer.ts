import { chunkText } from "../utils/chunking.js";
import { escapeCodeBlock } from "../utils/codeBlock.js";
import { MAX_STREAM_CHARS, STREAM_FLUSH_INTERVAL_MS } from "./constants.js";

export interface StreamBufferOptions {
  readonly limit: number;
  readonly sanitizer?: (text: string) => string;
  readonly flushIntervalMs?: number;
  readonly maxChars?: number;
  readonly onFlush: () => void;
}

/**
 * Accumulates streaming text with a hard character cap and throttled flush timer.
 * Caches split pages so rendering never re-sanitizes or re-chunks unchanged output.
 */
export class StreamBuffer {
  private content = "";
  private pending = "";
  private truncated = false;
  private cachedPages: string[] = [""];
  private flushTimer: NodeJS.Timeout | null = null;
  private lastFlushAt = 0;

  private readonly limit: number;
  private readonly sanitizer: ((text: string) => string) | undefined;
  private readonly flushIntervalMs: number;
  private readonly maxChars: number;
  private readonly onFlush: () => void;

  constructor(options: StreamBufferOptions) {
    this.limit = options.limit;
    this.sanitizer = options.sanitizer;
    this.flushIntervalMs = options.flushIntervalMs ?? STREAM_FLUSH_INTERVAL_MS;
    this.maxChars = options.maxChars ?? MAX_STREAM_CHARS;
    this.onFlush = options.onFlush;
  }

  /** Appends a chunk and schedules a throttled flush if needed. */
  public append(chunk: string): void {
    if (this.truncated) return;

    const remaining = this.maxChars - (this.content.length + this.pending.length);
    if (remaining <= 0) {
      this.truncated = true;
      this.pending += "\n[truncated] Output limit reached.";
    } else if (chunk.length > remaining) {
      this.truncated = true;
      this.pending += `${chunk.slice(0, remaining)}\n[truncated] Output limit reached.`;
    } else {
      this.pending += chunk;
    }

    if (this.flushTimer) return;

    const elapsed = Date.now() - this.lastFlushAt;
    if (elapsed >= this.flushIntervalMs) {
      this.onFlush();
      return;
    }

    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      if (this.pending) {
        this.onFlush();
      }
    }, this.flushIntervalMs - elapsed);
  }

  /** Commits pending text into cached paginated output. Returns `true` if new output was flushed. */
  public commit(): boolean {
    if (!this.pending) return false;

    this.content += this.pending;
    this.pending = "";
    this.lastFlushAt = Date.now();

    const clean = this.sanitizer ? this.sanitizer(this.content) : this.content;
    const pages = chunkText(escapeCodeBlock(clean), this.limit);
    this.cachedPages = pages.length > 0 ? pages : [""];
    return true;
  }

  /** Returns the latest committed pages without re-running sanitization or chunking. */
  public getPages(): string[] {
    return this.cachedPages;
  }

  /** Cancels any scheduled flush timer. */
  public clearTimer(): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
  }
}
