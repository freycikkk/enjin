# Enjin

Enjin is an owner-only evaluation engine for Discord.js bots that provides a safe, production-ready way to inspect, debug, and execute commands at runtime without modifying your bot's source code.

## Features

- JavaScript evaluation (`js`, `iife`) with eval flags (`--depth=N`, `--json`, `--silent`, `--file`) and execution timing
- Shell command execution (PowerShell, Bash, Zsh)
- HTTP requests (`curl`)
- File inspection (`cat`)
- Round-trip latency (`rtt`)
- Shard and cluster inspection
- Detailed info on guilds, channels, users, members, roles, emojis, invites, messages, and channel permissions
- Memory, cache and process reports with live `Refresh` controls
- Automatic pagination (`First` / `Prev` / `Next` / `Last` / `Delete` / `Stop`), plus automatic file attachments for large outputs
- File attachment input (text/code attachments on messages, replies, and slash commands)
- Live-updating shell output
- Slash command adapter (`Enjin.slashCommand()`, `enjin.runInteraction()`) for running without `MessageContent` intent
- Run commands from a replied message, or when a message is edited
- Three UI builder modes (`legacy`, `embed`, `container`)
- Automatic sharding detection
  - Native `discord.js`
  - `discord-hybrid-sharding`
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
content of the message you replied to. This lets you reply to a message containing a code block /
URL / file path and just run `!enjin js`, `!enjin curl`, etc. with no extra typing. Inline input, when
provided, always takes priority over the replied-to message.

### Reactions

By default Enjin reacts with ✅ once a command has been detected, the author authorized, and the
command finished running without throwing. Set `react: false` to disable this entirely, or
`reactEmoji` to use a different emoji.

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

| Engine | Description |
|--------|-------------|
| `js` | JavaScript evaluation |
| `iife` | JavaScript evaluation wrapped in its own async IIFE (supports top-level `return`/`await` and scoped declarations). A single expression (e.g. `client.guilds.cache.size`) is automatically returned even without `return`; multi-statement code still needs an explicit `return`. |
| `shell` | Shell execution |
| `curl` | HTTP requests |
| `cat` | File inspection |
| `rtt` | Round-trip latency |
| `shard` | Shard and cluster information |
| `guild` | Detailed guild info by id (falls back to the public preview for guilds the bot is not in) |
| `channel` | Detailed channel / thread / forum / DM info by id, mention or link |
| `emoji` | Custom emoji (cached, application or CDN lookup) or unicode emoji code points |
| `invite` | Invite lookup by code or link, without joining |
| `user` | Full user info fetched from the API, by id or mention |
| `member` | Guild specific info for a user: `member <guildId> <userId>` (roles, join date, permissions, voice, presence) |
| `role` | Role info by id or mention |
| `message` | Detailed message info by id, `<channelId> <messageId>`, link, or replied message |
| `perms` | Effective channel permissions and overwrite diffs: `perms [channel] [user \| role]` |
| `memory` | Very detailed memory report (RSS, V8 heap, heap spaces, system memory) |
| `cache` | Count of everything in the client cache, combined across shards when sharded |
| `process` | Detailed report of the running Node process |

### Info engines

```text
!enjin guild 123456789012345678       (no id = current guild)
!enjin channel #general               (no id = current channel)
!enjin user @someone                  (no id = yourself)
!enjin member <guildId> <userId>
!enjin role @Moderators
!enjin message https://discord.com/channels/123/456/789
!enjin perms #general @someone
!enjin emoji <:name:123456789012345678>
!enjin emoji 🔥
!enjin invite discord.gg/abc123
!enjin memory
!enjin cache
!enjin process
```

Short aliases: `server` (guild), `mem` (memory), `proc` (process).

Notes:

- `role` can only find roles in guilds cached by the current shard, because Discord has no "get role by id" endpoint.
- Environment variables are never printed by `process`, only their count.
- All reports go through secret redaction and are paginated like every other output.

## Security

- Owner-only execution
- No postinstall scripts
- Automatic secret redaction

## License

MIT