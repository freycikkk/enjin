import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";

export type SafeFileResult =
  | { readonly ok: true; readonly filename: string; readonly content: string }
  | { readonly ok: false; readonly message: string };

/**
 * Returns `true` when `target` lies strictly inside `base`.
 * Checks path separator boundaries so filenames starting with `..` (e.g. `..foo.txt`)
 * inside `base` are permitted while `../` escapes and sibling prefix tricks are blocked.
 */
export function isInsideDir(base: string, target: string): boolean {
  const rel = path.relative(base, target);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/**
 * Safely resolves and reads a regular UTF-8 file strictly inside `baseDir`
 * (blocking null bytes, lexical escapes, symlink escapes, directories, and oversized files).
 */
export async function readSafeFile(baseDir: string, input: string, maxBytes: number): Promise<SafeFileResult> {
  const target = input.trim();
  if (!target) {
    return { ok: false, message: "[ Enjin ] Missing path." };
  }

  if (target.includes("\0")) {
    return { ok: false, message: "[ Enjin ] Access denied." };
  }

  const resolved = path.resolve(baseDir, target);

  // Reject lexical escapes before touching the filesystem so outside existence isn't leaked.
  if (!isInsideDir(baseDir, resolved)) {
    return { ok: false, message: "[ Enjin ] Access denied." };
  }

  const realBase = await realpath(baseDir);
  const realTarget = await realpath(resolved);

  if (!isInsideDir(realBase, realTarget)) {
    return { ok: false, message: "[ Enjin ] Access denied." };
  }

  const info = await stat(realTarget);
  if (!info.isFile()) {
    return { ok: false, message: "[ Enjin ] Path is not a regular file." };
  }

  if (info.size > maxBytes) {
    return { ok: false, message: "[ Enjin ] File too large." };
  }

  const content = await readFile(realTarget, "utf8");
  return { ok: true, filename: path.basename(realTarget), content };
}
