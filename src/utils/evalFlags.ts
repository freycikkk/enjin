export interface EvalFlags {
  code: string;
  depth?: number;
  json: boolean;
  silent: boolean;
  file: boolean;
}

/**
 * Parses leading Enjin eval flags (`--depth=N`, `--json`, `--silent`, `--file`)
 * before the code body so tokens inside the JS code itself are never altered.
 */
export function parseEvalFlags(rawInput: string): EvalFlags {
  let rest = rawInput.trimStart();
  let depth: number | undefined;
  let json = false;
  let silent = false;
  let file = false;

  while (rest.startsWith("--")) {
    const match = rest.match(/^(--[^\s]+)(?:\s+([\s\S]*))?$/);
    if (!match) break;

    const flag = match[1] ?? "";
    const remaining = match[2] ?? "";

    if (flag === "--json") {
      json = true;
      rest = remaining.trimStart();
      continue;
    }

    if (flag === "--silent") {
      silent = true;
      rest = remaining.trimStart();
      continue;
    }

    if (flag === "--file") {
      file = true;
      rest = remaining.trimStart();
      continue;
    }

    const depthMatch = flag.match(/^--depth=(\d+)$/);
    if (depthMatch) {
      const parsed = Number(depthMatch[1]);
      if (Number.isFinite(parsed)) {
        depth = Math.max(0, Math.min(20, Math.floor(parsed)));
      }
      rest = remaining.trimStart();
      continue;
    }

    break;
  }

  const out: EvalFlags = { code: rest, json, silent, file };
  if (depth !== undefined) out.depth = depth;
  return out;
}
