import { readSafeFile } from "../security/pathGuard.js";
import { sendResult } from "../ui/responder.js";
import { replyNotice } from "../ui/transport.js";
import { MAX_TEXT_BYTES } from "../utils/httpStream.js";

import type { Context } from "../core/context.js";
import type { Client } from "discord.js";

/**
 * `cat <path>`
 * Displays a regular UTF-8 file strictly inside the bot's working directory
 * (blocks path traversal, null bytes, symlink escapes, and files over 1 MB).
 */
export async function cat(client: Client, ctx: Context, filePath: string | undefined): Promise<void> {
  const target = filePath?.trim();
  if (!target) {
    await replyNotice(ctx, "[ Enjin ] Missing path.");
    return;
  }

  try {
    const result = await readSafeFile(process.cwd(), target, MAX_TEXT_BYTES);
    if (!result.ok) {
      await replyNotice(ctx, result.message);
      return;
    }

    await sendResult(ctx, result.content, client.token, {
      lang: "js",
      filename: result.filename,
    });
  } catch (err: unknown) {
    await sendResult(ctx, err, client.token, { lang: "js" });
  }
}
