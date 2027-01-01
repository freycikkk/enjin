type ReportRow =
  | { readonly type: "field"; readonly key: string; readonly value: string }
  | { readonly type: "section"; readonly title: string }
  | { readonly type: "blank" };

type FieldValue = string | number | bigint | boolean | null | undefined;

/**
 * Builds the aligned `"key : value"` reports used by the info commands.
 *
 * Keys inside each section are padded independently to keep output readable
 * inside a Discord code block without wide gaps caused by unrelated sections.
 */
class InfoReport {
  private readonly rows: ReportRow[] = [];

  constructor(private readonly title?: string) {}

  /** Starts a new titled block. A blank line is inserted before it automatically. */
  public section(title: string): this {
    if (this.rows.length > 0) this.rows.push({ type: "blank" });
    this.rows.push({ type: "section", title });
    return this;
  }

  /** Adds one `"key : value"` row. Null/undefined values are shown as `"N/A"`. */
  public field(key: string, value: FieldValue): this {
    const text = value === null || value === undefined ? "N/A" : String(value);
    this.rows.push({ type: "field", key, value: text });
    return this;
  }

  /** Same as `field`, but skips the row entirely when the value is nullish or empty. */
  public optional(key: string, value: FieldValue): this {
    if (value === null || value === undefined || value === "") return this;
    return this.field(key, value);
  }

  /** Renders all sections and aligned rows into a single string. */
  public render(): string {
    const out: string[] = [];
    if (this.title) out.push(`# ${this.title}`);

    // Precompute widest key per section block in a single O(n) pass.
    const widths: number[] = [];
    let currentWidth = 0;
    for (const row of this.rows) {
      if (row.type === "section") {
        widths.push(currentWidth);
        currentWidth = 0;
      } else if (row.type === "field") {
        currentWidth = Math.max(currentWidth, row.key.length);
      }
    }
    widths.push(currentWidth);

    let blockIndex = 0;
    let width = widths[0] ?? 0;

    for (const row of this.rows) {
      if (row.type === "section") {
        blockIndex++;
        width = widths[blockIndex] ?? 0;
        out.push(`[${row.title}]`);
      } else if (row.type === "blank") {
        out.push("");
      } else {
        out.push(`${row.key.padEnd(width)} : ${row.value}`);
      }
    }

    return out.join("\n");
  }
}

export { InfoReport };
