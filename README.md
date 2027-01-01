# Enjin

Enjin is an owner-only evaluation engine for Discord.js bots that provides a safe, production-ready way to inspect, debug, and execute commands at runtime without modifying your bot's source code.

## Features

- JavaScript evaluation (`js`, `iife`) with eval flags (`--depth=N`, `--json`, `--silent`, `--file`) and execution timing
- Shell command execution (PowerShell, `cmd.exe`, Bash, Zsh) with live-updating output, process-tree termination on `Stop`/`Delete`, and a 60s hard timeout
- SSRF-hardened HTTP requests (`curl`) with DNS pinning, redirect validation, overall deadline timeout, and 1 MB response cap
- Sandboxed file inspection (`cat`) restricted to the bot's working directory (blocks traversal, null bytes, symlink escapes, and files over 1 MB)
- Round-trip latency (`rtt`) probing Discord's gateway directly
- Shard inspection (`shard`)
- Detailed info on guilds, channels, users, members, roles, emojis, invites, messages, and channel permissions
- Memory, cache, and process reports with live `Refresh` controls
- Automatic pagination (`First` / `Prev` / `Next` / `Last` / `Delete` / `Stop`), plus automatic file attachments when outputs exceed 15 pages
- File attachment input (text/code attachments on messages, replies, and slash commands)
- Slash command adapter (`Enjin.slashCommand()`, `enjin.runInteraction()`) for running without `MessageContent` intent (`ephemeral` defaults to `false`)
- Run commands from a replied message, or when a message is edited
- Three UI builder modes (`legacy`, `embed`, `container`)
- Automatic sharding detection
  - Native `discord.js`
  - Single process
- Secret value redaction and optional `process.env` auto-redaction (`redactEnv`)

## Installation

```bash
npm install @freycikkk/enjin
```

## Usage

```js
import { Client, Events, GatewayIntentBits } from 'discord.js';
import { Enjin } from '@freycikkk/enjin';

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

const enjin = new Enjin(client, {
  owners: ['YOUR_DISCORD_ID'],
  prefix: '!',
  aliases: ['enjin', 'debug'],
  secrets: ['SENSITIVE_VALUE'],
  redactEnv: false,   // set to true to auto-redact non-trivial process.env values
  builder: 'legacy',  // 'legacy' | 'embed' | 'container'
  react: true,        // set to false to disable reacting entirely
  reactEmoji: '✅',    // custom emoji used on a successful run
});

client.on(Events.MessageCreate, async (message) => {
  await enjin.run(message);
});

// Optional: also run commands that were edited into a message after the fact.
// Provide the old message as second argument.
client.on(Events.MessageUpdate, async (oldMessage, newMessage) => {
  await enjin.run(newMessage, oldMessage);
});

// Optional: register Enjin.slashCommand() and handle /enjin interactions.
client.on(Events.InteractionCreate, async (interaction) => {
  if (interaction.isChatInputCommand() && interaction.commandName === 'enjin') {
    await enjin.runInteraction(interaction, { ephemeral: true });
  }
});

client.login(process.env.BOT_TOKEN);
```

### Running a command on a replied message

If you trigger a command without inline input (or reply to a message) Enjin will fall back to the
content of the message you replied to (or its first text attachment). Inline input always takes priority.

### Reactions

By default Enjin reacts with ✅ once a command has been detected, the author authorized, and the
command finished running without throwing (unknown engines do not react). Set `react: false` to disable
this entirely, or `reactEmoji` to use a different emoji.

## Command Format

```text
<prefix><alias> <engine> <input>
```

Example:

```text
!enjin js client.guilds.cache.size
!enjin shell ls -la
!enjin curl https://api.github.com
!enjin shard client.ws.ping
```

## Engines

| Engine | Aliases | Description |
|--------|---------|-------------|
| `help` | — | Lists all built-in engine names |
| `js` | `javascript` | JavaScript evaluation (`client`, `ctx`, `message` in scope) |
| `iife` | — | Async IIFE evaluation (top-level `return`/`await`, auto-returns single expressions) |
| `shell` | `sh`, `bash`, `ps`, `powershell`, `zsh`, `exec` | Shell execution with live-updating output (60s timeout) |
| `curl` | — | SSRF-hardened HTTP(S) GET request (1 MB limit, DNS pinning) |
| `cat` | — | CWD-sandboxed text file inspection (1 MB limit) |
| `rtt` | — | Round-trip gateway latency (5 probes) |
| `shard` | — | Evaluate code across all shards |
| `guild` | `server` | Detailed guild info by id (falls back to public preview) |
| `channel` | — | Detailed channel / thread / forum / DM info by id, mention, or link |
| `emoji` | — | Custom emoji (cached, application, or CDN lookup) or Unicode code points |
| `invite` | — | Invite lookup by code or link without joining |
| `user` | — | Full user info fetched from the API by id or mention |
| `member` | — | Guild-specific member info: `member <guildId> <userId>` |
| `role` | — | Role info by id or mention (cached guilds) |
| `message` | `msg` | Message info by id, `<channelId> <messageId>`, link, or replied message |
| `perms` | `permissions` | Effective channel permissions and overwrite diffs: `perms [channel] [user \| role]` |
| `memory` | `mem` | Memory report (RSS, V8 heap, heap spaces, system memory) |
| `cache` | — | Client cache counts, combined across shards when sharded |
| `process` | `proc` | Node.js process, event loop, resource, and client report |

## Security

- Owner-only execution (webhooks are always ignored)
- No postinstall scripts
- Automatic bot-token and secret redaction (plus optional `redactEnv`)
- SSRF protection with DNS-pinned sockets and IPv4/IPv6 private-range blocking
- Path traversal and symlink escape protection in `cat`

## License

MIT
