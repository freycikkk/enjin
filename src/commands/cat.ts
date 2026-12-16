import { replyNotice } from "../utils/ui.js";
import { sendResult } from "../utils/respond.js";
import path from "node:path";
import { readFile, realpath, stat } from "node:fs/promises";

import type { Client } from "discord.js";
import type { Context } from "../interface/Context.js";

const MAX_FILE_BYTES = 1_000_000;

/** True if `target` sits strictly inside `base` (prevents `../` and prefix bypasses). */
function isInsideDir(base: string, target: string): boolean {
  const rel = path.relative(base, target);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

/**
 * `cat <path>`
 * Prints a text file. The path is relative to the bot's working directory and
 * cannot leave it (even through symlinks). Secrets in the file are hidden in the output.
 */
export const cat = async (client: Client, ctx: Context, filePath: string | undefined) => {
  const target = filePath?.trim();
  if (!target) {
    await replyNotice(ctx, ctx.builder, "[ Enjin ] Missing path.");
    return;
  }

  if (target.includes("\0")) {
    await replyNotice(ctx, ctx.builder, "[ Enjin ] Access denied.");
    return;
  }

  try {
    const cwd = process.cwd();
    const resolved = path.resolve(cwd, target);

    // Reject lexical escapes before hitting the filesystem so outside existence isn't leaked.
    if (!isInsideDir(cwd, resolved)) {
      await replyNotice(ctx, ctx.builder, "[ Enjin ] Access denied.");
      return;
    }

    const realBase = await realpath(cwd);
    const realTarget = await realpath(resolved);

    if (!isInsideDir(realBase, realTarget)) {
      await replyNotice(ctx, ctx.builder, "[ Enjin ] Access denied.");
      return;
    }

    const info = await stat(realTarget);
    if (!info.isFile()) {
      await replyNotice(ctx, ctx.builder, "[ Enjin ] Path is not a regular file.");
      return;
    }

    if (info.size > MAX_FILE_BYTES) {
      await replyNotice(ctx, ctx.builder, "[ Enjin ] File too large.");
      return;
    }

    const content = await readFile(realTarget, "utf8");
    await sendResult(ctx, content, ctx.secrets, client.token, {
      lang: "js",
      ...(ctx.builder ? { builder: ctx.builder } : {}),
      filename: path.basename(realTarget),
    });
  } catch (err: unknown) {
    await sendResult(ctx, err, ctx.secrets, client.token, "js", ctx.builder);
  }
};
