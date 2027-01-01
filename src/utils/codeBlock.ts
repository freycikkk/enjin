export interface ParsedCodeBlock {
  readonly lang: string;
  readonly content: string;
}

const MULTILINE_FENCE = /^```([^\s`]+)?[ \t]*\r?\n([\s\S]*?)\r?\n?```$/;
const SINGLELINE_FENCE = /^```([^\n\r`]+)```$/;

/**
 * Extracts code and optional language tag from a single fenced markdown block.
 * Returns `null` when the text is not a single fenced code block.
 */
export function parseCodeBlock(input: string): ParsedCodeBlock | null {
  const trimmed = input.trim();

  const multiline = trimmed.match(MULTILINE_FENCE);
  if (multiline) {
    return { lang: multiline[1] ?? "", content: multiline[2] ?? "" };
  }

  const singleline = trimmed.match(SINGLELINE_FENCE);
  if (singleline) {
    return { lang: "", content: singleline[1] ?? "" };
  }

  return null;
}

/** Prevents triple backticks inside output from breaking out of a Discord code block. */
export function escapeCodeBlock(text: string): string {
  return text.replace(/```/g, "``\u200b`");
}
