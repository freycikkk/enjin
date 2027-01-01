import { InfoReport } from "../reports/InfoReport.js";
import { sendReport } from "../ui/responder.js";
import { replyNotice } from "../ui/transport.js";
import { date, list, str, yn } from "../utils/format.js";
import { parseSnowflake, snowflakeTime } from "../utils/snowflake.js";

import type { Context } from "../core/context.js";
import type { ApplicationEmoji, Client } from "discord.js";

const EMOJI_MENTION_PATTERN = /^<(a)?:(\w+):\d+>$/;

/**
 * `emoji <emoji | id>`
 * Inspects custom emojis (cached guild, application, or CDN probe) and Unicode code points.
 */
export async function emoji(client: Client, ctx: Context, input: string | undefined): Promise<void> {
  const text = input?.trim();
  if (!text) {
    await replyNotice(ctx, "[ Enjin ] Missing emoji or emoji id.");
    return;
  }

  const id = parseSnowflake(text);
  if (!id) {
    await sendReport(ctx, unicodeReport(text), client.token);
    return;
  }

  const mention = text.match(EMOJI_MENTION_PATTERN);
  const mentionAnimated = mention ? mention[1] === "a" : undefined;
  const mentionName = mention?.[2];

  const cached = client.emojis.cache.get(id);
  if (cached) {
    const animated = cached.animated === true;
    const author = await cached.fetchAuthor().catch(() => null);

    const report = new InfoReport(`Emoji: ${cached.name ?? id}`)
      .section("General")
      .field("Name", str(cached.name))
      .field("ID", cached.id)
      .field("Source", "Guild emoji (cached)")
      .field("Created", date(cached.createdAt))
      .field("Animated", yn(animated))
      .field("Available", yn(cached.available))
      .field("Managed (integration)", yn(cached.managed))
      .field("Requires Colons", yn(cached.requiresColons))
      .field("Guild", `${cached.guild.name} (${cached.guild.id})`)
      .field("Uploaded By", author ? `${author.username} (${author.id})` : "Unknown (needs ManageGuildExpressions)")
      .section("Usage")
      .field("Raw Format", `\\${cached.toString()}`)
      .field("Identifier", cached.identifier)
      .field("Role Restricted", yn(cached.roles.cache.size > 0))
      .field("Allowed Roles", list(cached.roles.cache.map((r) => r.name)))
      .field("URL", `https://cdn.discordapp.com/emojis/${cached.id}.${animated ? "gif" : "png"}?size=256`);

    await sendReport(ctx, report, client.token);
    return;
  }

  const appEmoji = await fetchApplicationEmoji(client, id);
  if (appEmoji) {
    const animated = appEmoji.animated === true;
    const ext = animated ? "gif" : "png";

    const report = new InfoReport(`Emoji: ${appEmoji.name ?? id}`)
      .section("General")
      .field("Name", str(appEmoji.name))
      .field("ID", id)
      .field("Source", "Application emoji (owned by this bot)")
      .field("Created", date(snowflakeTime(id)))
      .field("Animated", yn(animated))
      .field("URL", `https://cdn.discordapp.com/emojis/${id}.${ext}?size=256`);

    await sendReport(ctx, report, client.token);
    return;
  }

  const probe = await probeCdn(id);

  const report = new InfoReport(`Emoji: ${mentionName ?? id}`)
    .section("Not Cached (limited info)")
    .field("Name", str(mentionName))
    .field("ID", id)
    .field("Created", date(snowflakeTime(id)))
    .field("Exists On CDN", yn(probe.exists))
    .field("Animated", yn(probe.exists ? probe.animated : mentionAnimated))
    .field("URL", probe.exists ? probe.url : "None")
    .field("Note", "The bot isn't in the guild that owns it (or it's on another shard).");

  await sendReport(ctx, report, client.token);
}

function unicodeReport(text: string): InfoReport {
  const codePoints = [...text].map((ch) => ch.codePointAt(0) ?? 0);
  const formatted = codePoints.map((cp) => `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`);

  return new InfoReport(`Emoji: ${text}`)
    .section("Unicode Emoji")
    .field("Emoji", text)
    .field("Code Points", formatted.join(" "))
    .field("Code Point Count", formatted.length)
    .field("UTF-16 Length", text.length)
    .field("UTF-8 Bytes", Buffer.byteLength(text, "utf8"))
    .field("Escape", codePoints.map((cp) => `\\u{${cp.toString(16)}}`).join(""))
    .field("Note", "Unicode emojis are not tied to a guild, so there is nothing else to look up.");
}

async function fetchApplicationEmoji(client: Client, id: string): Promise<ApplicationEmoji | null> {
  const manager = client.application?.emojis;
  if (!manager) return null;

  const cached = manager.cache.get(id);
  if (cached) return cached;

  try {
    return await manager.fetch(id);
  } catch {
    return null;
  }
}

async function probeCdn(id: string): Promise<{ exists: boolean; animated: boolean; url: string }> {
  const check = async (ext: "gif" | "png"): Promise<string | null> => {
    const url = `https://cdn.discordapp.com/emojis/${id}.${ext}`;
    try {
      const res = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(5_000) });
      return res.ok ? url : null;
    } catch {
      return null;
    }
  };

  const gif = await check("gif");
  if (gif) return { exists: true, animated: true, url: gif };

  const png = await check("png");
  if (png) return { exists: true, animated: false, url: png };

  return { exists: false, animated: false, url: "" };
}
