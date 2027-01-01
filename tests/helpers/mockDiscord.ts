import { EventEmitter } from "node:events";
import { Client, Collection, GatewayIntentBits } from "discord.js";

import type { ChatInputCommandInteraction, Message, MessageReplyOptions, OmitPartialGroupDMChannel } from "discord.js";

export interface RecordedCall {
  kind: "reply" | "edit" | "delete" | "react" | "update" | "deferUpdate" | "editReply";
  payload?: unknown;
}

export class FakeCollector extends EventEmitter {
  public stoppedReason: string | null = null;

  public stop(reason = "user"): void {
    this.stoppedReason = reason;
    this.emit("end", new Collection(), reason);
  }
}

export interface FakeMessage {
  id: string;
  content: string;
  channelId: string;
  guildId: string | null;
  guild: unknown;
  webhookId: string | null;
  partial: boolean;
  author: { id: string; username: string; bot: boolean; system: boolean };
  attachments: Collection<string, unknown>;
  reference: { messageId: string; channelId: string } | null;
  calls: RecordedCall[];
  collector: FakeCollector;
  replies: FakeMessage[];
  reply: (options: MessageReplyOptions) => Promise<FakeMessage>;
  edit: (options: unknown) => Promise<FakeMessage>;
  delete: () => Promise<void>;
  react: (emoji: string) => Promise<void>;
  fetchReference: () => Promise<FakeMessage>;
  createMessageComponentCollector: () => FakeCollector;
}

export function createFakeMessage(overrides: Partial<FakeMessage> = {}): FakeMessage {
  const calls: RecordedCall[] = [];
  const replies: FakeMessage[] = [];
  const collector = new FakeCollector();

  const msg: FakeMessage = {
    id: "123456789012345678",
    content: "",
    channelId: "223456789012345678",
    guildId: "323456789012345678",
    guild: null,
    webhookId: null,
    partial: false,
    author: { id: "423456789012345678", username: "owner", bot: false, system: false },
    attachments: new Collection(),
    reference: null,
    calls,
    collector,
    replies,
    async reply(options: MessageReplyOptions) {
      calls.push({ kind: "reply", payload: options });
      const child = createFakeMessage({
        id: "523456789012345678",
        content: typeof options.content === "string" ? options.content : "",
        channelId: msg.channelId,
        guildId: msg.guildId,
        author: { id: "999999999999999999", username: "bot", bot: true, system: false },
      });
      replies.push(child);
      return child;
    },
    async edit(options: unknown) {
      calls.push({ kind: "edit", payload: options });
      return msg;
    },
    async delete() {
      calls.push({ kind: "delete" });
    },
    async react(emoji: string) {
      calls.push({ kind: "react", payload: emoji });
    },
    async fetchReference() {
      throw new Error("No reference configured");
    },
    createMessageComponentCollector() {
      return collector;
    },
    ...overrides,
  };

  return msg;
}

export interface FakeInteraction {
  user: { id: string; username: string };
  channelId: string;
  guildId: string | null;
  guild: unknown;
  replied: boolean;
  deferred: boolean;
  calls: RecordedCall[];
  sentMessage: FakeMessage;
  options: {
    getString: (name: string) => string | null;
    getAttachment: (name: string) => unknown;
  };
  reply: (options: unknown) => Promise<{ resource: { message: FakeMessage } }>;
  editReply: (options: unknown) => Promise<FakeMessage>;
  fetchReply: () => Promise<FakeMessage>;
}

export function createFakeInteraction(
  values: { engine?: string | null; input?: string | null; file?: unknown; userId?: string } = {}
): FakeInteraction {
  const calls: RecordedCall[] = [];
  const sentMessage = createFakeMessage({ id: "623456789012345678" });

  const interaction: FakeInteraction = {
    user: { id: values.userId ?? "423456789012345678", username: "owner" },
    channelId: "223456789012345678",
    guildId: "323456789012345678",
    guild: null,
    replied: false,
    deferred: false,
    calls,
    sentMessage,
    options: {
      getString(name: string) {
        if (name === "engine") return values.engine ?? null;
        if (name === "input") return values.input ?? null;
        return null;
      },
      getAttachment(name: string) {
        return name === "file" ? (values.file ?? null) : null;
      },
    },
    async reply(options: unknown) {
      interaction.replied = true;
      calls.push({ kind: "reply", payload: options });
      return { resource: { message: sentMessage } };
    },
    async editReply(options: unknown) {
      calls.push({ kind: "editReply", payload: options });
      return sentMessage;
    },
    async fetchReply() {
      return sentMessage;
    },
  };

  return interaction;
}

export function createTestClient(): Client {
  return new Client({ intents: [GatewayIntentBits.Guilds] });
}

export function asMessage(fake: FakeMessage): OmitPartialGroupDMChannel<Message> {
  return fake as unknown as OmitPartialGroupDMChannel<Message>;
}

export function asInteraction(fake: FakeInteraction): ChatInputCommandInteraction {
  return fake as unknown as ChatInputCommandInteraction;
}

export interface FakeButtonInteraction {
  customId: string;
  user: { id: string };
  message: FakeMessage;
  calls: RecordedCall[];
  reply: (options: unknown) => Promise<void>;
  update: (options: unknown) => Promise<void>;
  deferUpdate: () => Promise<void>;
  editReply: (options: unknown) => Promise<void>;
}

export function createFakeButtonInteraction(
  customId: string,
  userId: string,
  message: FakeMessage
): FakeButtonInteraction {
  const calls: RecordedCall[] = [];
  return {
    customId,
    user: { id: userId },
    message,
    calls,
    async reply(options: unknown) {
      calls.push({ kind: "reply", payload: options });
    },
    async update(options: unknown) {
      calls.push({ kind: "update", payload: options });
    },
    async deferUpdate() {
      calls.push({ kind: "deferUpdate" });
    },
    async editReply(options: unknown) {
      calls.push({ kind: "editReply", payload: options });
    },
  };
}
