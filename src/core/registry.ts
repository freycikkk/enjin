import { cache } from "../commands/cache.js";
import { cat } from "../commands/cat.js";
import { channel } from "../commands/channel.js";
import { curl } from "../commands/curl.js";
import { defaultStatus } from "../commands/default.js";
import { emoji } from "../commands/emoji.js";
import { guild } from "../commands/guild.js";
import { iife } from "../commands/iife.js";
import { invite } from "../commands/invite.js";
import { js } from "../commands/js.js";
import { member } from "../commands/member.js";
import { memory } from "../commands/memory.js";
import { messageCommand } from "../commands/message.js";
import { perms } from "../commands/perms.js";
import { processInfo } from "../commands/process.js";
import { role } from "../commands/role.js";
import { rtt } from "../commands/rtt.js";
import { shard } from "../commands/shard.js";
import { shell } from "../commands/shell.js";
import { user } from "../commands/user.js";
import { replyNotice } from "../ui/transport.js";

import type { Context } from "./context.js";
import type { Client } from "discord.js";

export type EngineHandler = (client: Client, ctx: Context, input: string) => Promise<void>;

export interface EngineDefinition {
  readonly name: string;
  readonly aliases?: readonly string[];
  readonly run: EngineHandler;
}

const formatAvailableOptions = (): string =>
  `[ Enjin ] Available Options: ${COMMANDS.map((name) => `\`${name}\``).join(", ")}`;

async function showHelp(_client: Client, ctx: Context): Promise<void> {
  await replyNotice(ctx, formatAvailableOptions(), "Enjin Commands");
}

/**
 * Single source of truth for every built-in engine, its aliases, and its handler.
 * Drives both `COMMANDS` (slash command choices & help output) and runtime dispatch.
 */
export const ENGINE_DEFINITIONS = [
  { name: "help", run: showHelp },
  { name: "cat", run: cat },
  { name: "curl", run: curl },
  { name: "shell", aliases: ["sh", "bash", "ps", "powershell", "zsh", "exec"], run: shell },
  { name: "js", aliases: ["javascript"], run: js },
  { name: "iife", run: iife },
  { name: "rtt", run: rtt },
  { name: "shard", run: shard },
  { name: "guild", aliases: ["server"], run: guild },
  { name: "channel", run: channel },
  { name: "emoji", run: emoji },
  { name: "invite", run: invite },
  { name: "user", run: user },
  { name: "member", run: member },
  { name: "role", run: role },
  { name: "message", aliases: ["msg"], run: messageCommand },
  { name: "perms", aliases: ["permissions"], run: perms },
  { name: "memory", aliases: ["mem"], run: memory },
  { name: "cache", run: cache },
  { name: "process", aliases: ["proc"], run: processInfo },
] as const satisfies readonly EngineDefinition[];

/** Canonical list of engine names shown in help and `/enjin` slash command choices. */
export const COMMANDS = ENGINE_DEFINITIONS.map((def) => def.name);

const ENGINE_MAP = new Map<string, EngineDefinition>();
for (const def of ENGINE_DEFINITIONS) {
  ENGINE_MAP.set(def.name, def);
  if ("aliases" in def) {
    for (const alias of def.aliases) {
      ENGINE_MAP.set(alias, def);
    }
  }
}

/** Dispatches an engine name and input to its handler. Returns `false` for unknown engines. */
export async function dispatchEngine(
  client: Client,
  ctx: Context,
  engine: string | undefined,
  input: string
): Promise<boolean> {
  if (!engine) {
    await defaultStatus(client, ctx);
    return true;
  }

  const def = ENGINE_MAP.get(engine.toLowerCase());
  if (!def) {
    await replyNotice(ctx, formatAvailableOptions(), "Enjin Commands");
    return false;
  }

  await def.run(client, ctx, input);
  return true;
}
