import { Client } from "discord.js";

import type { EnjinBuilder, EnjinOptions } from "../types/options.js";
import type { Snowflake } from "discord.js";

const VALID_BUILDERS: ReadonlySet<EnjinBuilder> = new Set<EnjinBuilder>(["legacy", "embed", "container"]);

export const DEFAULT_ALIAS = "enjin";
export const DEFAULT_REACT_EMOJI = "✅";

/** Immutable validated runtime configuration derived from `EnjinOptions`. */
export interface NormalizedConfig {
  readonly owners: readonly Snowflake[];
  readonly prefix: string;
  readonly aliases: readonly string[];
  readonly secrets: readonly string[];
  readonly builder: EnjinBuilder;
  readonly redactEnv: boolean;
  readonly react: boolean;
  readonly reactEmoji: string;
  /** Publicly exposed normalized copy stored on `enjin.options`. */
  readonly publicOptions: EnjinOptions;
}

/**
 * Validates constructor inputs and returns both the immutable runtime config
 * and the normalized `EnjinOptions` copy for backward compatibility.
 */
export function validateAndNormalizeOptions(client: Client, options: EnjinOptions): NormalizedConfig {
  if (!(client instanceof Client)) {
    throw new TypeError("[ Enjin ] Client must be an instance of Discord.js Client");
  }
  if (!options || typeof options !== "object") {
    throw new TypeError("[ Enjin ] Options must be an object");
  }
  if (!options.owners) {
    throw new Error("[ Enjin ] Owners not provided.");
  }
  if (!Array.isArray(options.owners)) {
    throw new TypeError("[ Enjin ] Owners must be an array of Snowflake IDs");
  }
  if (!options.owners.every((id) => typeof id === "string" && id.trim().length > 0)) {
    throw new TypeError("[ Enjin ] Owners must be non-empty Snowflake ID strings");
  }
  if (options.builder !== undefined && !VALID_BUILDERS.has(options.builder)) {
    throw new TypeError("[ Enjin ] Builder must be 'legacy', 'embed', or 'container'");
  }

  const secrets = Array.isArray(options.secrets) ? [...options.secrets] : [];
  const normalizedAliases = Array.isArray(options.aliases)
    ? options.aliases.map((alias) => alias.trim()).filter(Boolean)
    : [];
  const aliases = normalizedAliases.length > 0 ? [...new Set(normalizedAliases)] : [DEFAULT_ALIAS];
  const builder: EnjinBuilder = options.builder ?? "legacy";
  const redactEnv = options.redactEnv ?? false;
  const react = options.react ?? true;
  const reactEmoji = options.reactEmoji?.trim() ? options.reactEmoji : DEFAULT_REACT_EMOJI;
  const owners = [...options.owners];

  const publicOptions: EnjinOptions = {
    ...options,
    aliases,
    secrets,
    builder,
    redactEnv,
  };

  return {
    owners,
    prefix: options.prefix ?? "",
    aliases,
    secrets,
    builder,
    redactEnv,
    react,
    reactEmoji,
    publicOptions,
  };
}
