/**
 * Tiny builder for compact Discord subtext status messages (`-# `).
 * For multi-section aligned `"key : value"` reports, use `InfoReport`.
 */
class TextReport {
  private readonly lines: string[] = [];

  /** Adds one line of subtext. Chainable. */
  public line(text: string): this {
    this.lines.push(`-# ${text}`);
    return this;
  }

  /** Adds an empty line to separate groups. Chainable. */
  public blank(): this {
    this.lines.push("");
    return this;
  }

  /** Joins all lines into the final message text. */
  public render(): string {
    return this.lines.join("\n");
  }
}

export { TextReport };
