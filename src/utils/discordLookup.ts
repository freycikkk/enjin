import type { Channel, Client, Guild, GuildMember, Role, User } from "discord.js";

/** Returns a guild from cache, falling back to a REST fetch. Returns `null` if unavailable. */
export async function fetchGuild(client: Client, id: string): Promise<Guild | null> {
  const cached = client.guilds.cache.get(id);
  if (cached) return cached;

  try {
    return await client.guilds.fetch(id);
  } catch {
    return null;
  }
}

/** Returns a channel from cache, falling back to a REST fetch. Returns `null` if unavailable. */
export async function fetchChannel(client: Client, id: string): Promise<Channel | null> {
  const cached = client.channels.cache.get(id);
  if (cached) return cached;

  try {
    return (await client.channels.fetch(id)) ?? null;
  } catch {
    return null;
  }
}

/** Fetches a user from the Discord API (optionally bypassing cache for banner/accent color). */
export async function fetchUser(client: Client, id: string, force = false): Promise<User | null> {
  if (!force) {
    const cached = client.users.cache.get(id);
    if (cached) return cached;
  }

  try {
    return await client.users.fetch(id, { force });
  } catch {
    return null;
  }
}

/** Fetches a guild member by id (cache first unless `force` is true). */
export async function fetchMember(guild: Guild, id: string, force = false): Promise<GuildMember | null> {
  if (!force) {
    const cached = guild.members.cache.get(id);
    if (cached) return cached;
  }

  try {
    return await guild.members.fetch({ user: id, force });
  } catch {
    return null;
  }
}

/** Fetches a guild role by id (cache first). */
export async function fetchRole(guild: Guild, id: string): Promise<Role | null> {
  const cached = guild.roles.cache.get(id);
  if (cached) return cached;

  try {
    return (await guild.roles.fetch(id)) ?? null;
  } catch {
    return null;
  }
}
