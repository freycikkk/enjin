/** Default page size staying below Discord's 2000-character message limit. */
export const MAX_PAGE_SIZE = 1900;

/**
 * Splits text into pages that fit within `maxSize` characters.
 * Cuts on line breaks whenever possible; slices lines longer than `maxSize`.
 */
export function chunkText(text: string, maxSize = MAX_PAGE_SIZE): string[] {
  if (!Number.isInteger(maxSize) || maxSize < 1) {
    throw new RangeError(`[ Enjin ] chunkText maxSize must be a positive integer, received ${maxSize}.`);
  }

  if (!text) return [""];

  const lines = text.replace(/\r\n|\r/g, "\n").split("\n");
  const chunks: string[] = [];
  let buffer = "";

  for (const line of lines) {
    const next = buffer ? `${buffer}\n${line}` : line;

    if (line.length > maxSize) {
      if (buffer.trim().length > 0) {
        chunks.push(buffer.trimEnd());
        buffer = "";
      }

      for (let i = 0; i < line.length; i += maxSize) {
        chunks.push(line.slice(i, i + maxSize));
      }
      continue;
    }

    if (next.length > maxSize) {
      if (buffer.trim().length > 0) {
        chunks.push(buffer.trimEnd());
      }
      buffer = line;
      continue;
    }

    buffer = next;
  }

  if (buffer.trim().length > 0) {
    chunks.push(buffer.trimEnd());
  }

  return chunks.length > 0 ? chunks : [""];
}
