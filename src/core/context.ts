import type { EnjinBuilder } from "../types/options.js";
import type { ChatInputCommandInteraction, Guild, Message } from "discord.js";

interface BaseContext {
  readonly secrets: readonly string[];
  readonly builder: EnjinBuilder;
}

export interface MessageContext extends BaseContext {
  readonly kind: "message";
  readonly message: Message;
}

export interface InteractionContext extends BaseContext {
  readonly kind: "interaction";
  readonly interaction: ChatInputCommandInteraction;
  readonly ephemeral: boolean;
}

/** Discriminated execution context passed to every command handler. */
export type Context = MessageContext | InteractionContext;

export function createMessageContext(
  message: Message,
  secrets: readonly string[],
  builder: EnjinBuilder
): MessageContext {
  return { kind: "message", message, secrets, builder };
}

export function createInteractionContext(
  interaction: ChatInputCommandInteraction,
  ephemeral: boolean,
  secrets: readonly string[],
  builder: EnjinBuilder
): InteractionContext {
  return { kind: "interaction", interaction, ephemeral, secrets, builder };
}

export function getAuthorId(ctx: Context): string {
  return ctx.kind === "interaction" ? ctx.interaction.user.id : ctx.message.author.id;
}

export function getChannelId(ctx: Context): string {
  return ctx.kind === "interaction" ? ctx.interaction.channelId : ctx.message.channelId;
}

export function getGuildId(ctx: Context): string | null {
  return ctx.kind === "interaction" ? ctx.interaction.guildId : ctx.message.guildId;
}

export function getGuild(ctx: Context): Guild | null {
  return ctx.kind === "interaction" ? ctx.interaction.guild : ctx.message.guild;
}

export function isEphemeral(ctx: Context): boolean {
  return ctx.kind === "interaction" && ctx.ephemeral;
}

export function getReplyMessage(ctx: Context): Message | undefined {
  return ctx.kind === "message" ? ctx.message : undefined;
}
