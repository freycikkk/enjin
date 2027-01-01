import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MessageFlags } from "discord.js";
import { createInteractionContext, createMessageContext } from "../src/core/context.js";
import { Paginator } from "../src/ui/paginator.js";
import { buildNoticePayload } from "../src/ui/renderers.js";
import { sendResult } from "../src/ui/responder.js";
import { StreamBuffer } from "../src/ui/streamBuffer.js";
import { sendReply } from "../src/ui/transport.js";
import {
  asInteraction,
  asMessage,
  createFakeButtonInteraction,
  createFakeInteraction,
  createFakeMessage,
} from "./helpers/mockDiscord.js";

describe("UI layer", () => {
  it("buildNoticePayload formats legacy, embed, and container modes", () => {
    const legacy = buildNoticePayload("legacy", "[ Enjin ] Hello");
    assert.equal(legacy.content, "[ Enjin ] Hello");

    const embed = buildNoticePayload("embed", "[ Enjin ] Hello", "Title");
    assert.equal(embed.embeds?.length, 1);

    const container = buildNoticePayload("container", "[ Enjin ] Hello", "Title");
    assert.equal(container.components?.length, 1);
    assert.equal(container.flags, MessageFlags.IsComponentsV2);
  });

  it("sendReply preserves combined MessageFlags bitmasks on interactions", async () => {
    const interaction = createFakeInteraction();
    const ctx = createInteractionContext(asInteraction(interaction), true, [], "container");
    await sendReply(ctx, { flags: MessageFlags.IsComponentsV2 | MessageFlags.SuppressEmbeds, components: [] });

    const sent = interaction.calls[0]?.payload as { flags?: number };
    assert.equal(sent.flags, MessageFlags.IsComponentsV2 | MessageFlags.SuppressEmbeds | MessageFlags.Ephemeral);
  });

  it("StreamBuffer truncates at maxChars and runs sanitizer once per commit", () => {
    let sanitizeCalls = 0;
    let flushes = 0;
    const buffer = new StreamBuffer({
      limit: 50,
      maxChars: 10,
      flushIntervalMs: 0,
      sanitizer: (text) => {
        sanitizeCalls++;
        return text;
      },
      onFlush: () => {
        flushes++;
        buffer.commit();
      },
    });

    buffer.append("123456789012345");
    assert.equal(flushes, 1);
    assert.equal(sanitizeCalls, 1);
    assert.ok(buffer.getPages().join("\n").includes("[truncated]"));
  });

  it("Paginator Delete button kills a live streaming process and Stop blocks later flushes", async () => {
    let killed = 0;
    const msg = createFakeMessage();
    const ctx = createMessageContext(asMessage(msg), [], "legacy");

    const paginator = new Paginator({
      ctx,
      mode: "streaming",
      lang: "sh",
      killProcess: () => {
        killed++;
      },
    });
    await paginator.init();

    const replyMsg = msg.replies[0];
    assert.ok(replyMsg);

    const deleteClick = createFakeButtonInteraction("delete", msg.author.id, replyMsg);
    replyMsg.collector.emit("collect", deleteClick);
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(killed, 1);
    assert.equal(replyMsg.collector.stoppedReason, "deleted");

    // Calling markProcessKilled after deletion must not edit the deleted message.
    const editsBefore = replyMsg.calls.filter((c) => c.kind === "edit").length;
    paginator.markProcessKilled();
    assert.equal(replyMsg.calls.filter((c) => c.kind === "edit").length, editsBefore);
  });

  it("Paginator rejects unauthorized clicks and reports Refresh errors instead of swallowing them", async () => {
    const msg = createFakeMessage();
    const ctx = createMessageContext(asMessage(msg), [], "legacy");

    const paginator = new Paginator({
      ctx,
      mode: "static",
      pages: ["page 1", "page 2"],
      onRefresh: async () => {
        throw new Error("boom");
      },
    });
    await paginator.init();

    const replyMsg = msg.replies[0];
    assert.ok(replyMsg);

    const intruder = createFakeButtonInteraction("next", "999999999999999999", replyMsg);
    replyMsg.collector.emit("collect", intruder);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(intruder.calls[0]?.kind, "reply");

    let followedUp = false;
    const refreshClick = {
      ...createFakeButtonInteraction("refresh", msg.author.id, replyMsg),
      async followUp() {
        followedUp = true;
      },
    };
    const origError = console.error;
    console.error = () => {};
    try {
      replyMsg.collector.emit("collect", refreshClick);
      await new Promise((r) => setTimeout(r, 10));
    } finally {
      console.error = origError;
    }
    assert.equal(followedUp, true);

    paginator.dispose();
  });

  it("sendResult falls back to .js filename when circular --json fails JSON.stringify", async () => {
    const circular: Record<string, unknown> = {};
    circular["self"] = circular;

    const msg = createFakeMessage();
    const ctx = createMessageContext(asMessage(msg), [], "legacy");
    await sendResult(ctx, circular, null, { json: true, file: true });

    const payload = msg.calls[0]?.payload as { content?: string };
    assert.ok(payload.content?.includes("enjin-output.js"));
    assert.ok(!payload.content?.includes(".json"));
  });
});
