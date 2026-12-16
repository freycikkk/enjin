/** Helpers for markdown code blocks. */
export class CodeBlock {
  /**
   * Takes the code out of a fenced block:
   *   ```js
   *   console.log(1)
   *   ```
   * gives `{ lang: "js", content: "console.log(1)" }`.
   * Returns null if the text isn't one single fenced block, so callers can use the raw text instead.
   */
  static parse(input: string) {
    const trimmed = input.trim();
    const multiline = trimmed.match(/^```([^\s`]+)?[ \t]*\r?\n([\s\S]*?)\r?\n?```$/);
    if (multiline) {
      return { lang: multiline[1] ?? "", content: multiline[2] ?? "" };
    }

    const singleline = trimmed.match(/^```([^\n\r`]+)```$/);
    if (singleline) {
      return { lang: "", content: singleline[1] ?? "" };
    }

    return null;
  }
}
