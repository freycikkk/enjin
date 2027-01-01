import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MessageFlags } from "discord.js";
import { Enjin } from "../src/index.js";
import {
  asInteraction,
  asMessage,
  createFakeInteraction,
  createFakeMessage,
  createTestClient,
} from "./helpers/mockDiscord.js";

const OWNER_ID = "423456789012345678";
const OTHER_ID = "111111111111111111";

describe("Enjin public API contract", () => {
  it("validates constructor arguments", () => {
    const client = createTestClient();

    assert.throws(() => new Enjin("nope" as never, { owners: [OWNER_ID] }), TypeError);
    assert.throws(() => new Enjin(client, null as never), TypeError);
    assert.throws(() => new Enjin(client, {} as never), /Owners not provided/);
    assert.throws(() => new Enjin(client, { owners: "123" as never }), TypeError);
    assert.throws(() => new Enjin(client, { owners: ["  "] }), TypeError);
    assert.throws(() => new Enjin(client, { owners: [OWNER_ID], builder: "invalid" as never }), TypeError);
  });

  it("exposes client, normalized options, and process array", () => {
    const client = createTestClient();
    const enjin = new Enjin(client, {
      owners: [OWNER_ID],
      aliases: [" enjin ", "debug", "enjin", ""],
      prefix: "!",
      secrets: ["my-secret-value"],
    });

    assert.equal(enjin.client, client);
    assert.deepEqual(enjin.options.aliases, ["enjin", "debug"]);
    assert.equal(enjin.options.builder, "legacy");
    assert.equal(enjin.options.redactEnv, false);
    assert.ok(Array.isArray(enjin.process));
    assert.equal(enjin.process[0], process);
  });

  it("builds a slash command within Discord's 25-choice limit", () => {
    const json = Enjin.slashCommand("debug", "Custom description").toJSON();
    assert.equal(json.name, "debug");
    assert.equal(json.description, "Custom description");

    const engineOpt = json.options?.find((o) => o.name === "engine");
    assert.ok(engineOpt && "choices" in engineOpt && Array.isArray(engineOpt.choices));
    assert.ok(engineOpt.choices.length > 0 && engineOpt.choices.length <= 25);
    assert.equal(engineOpt.choices.length, 20);
  });

  it("ignores non-owners, webhooks, wrong prefix, wrong alias, and unchanged edits", async () => {
    const client = createTestClient();
    const enjin = new Enjin(client, { owners: [OWNER_ID], prefix: "!" });

    const nonOwner = createFakeMessage({
      content: "!enjin help",
      author: { id: OTHER_ID, username: "x", bot: false, system: false },
    });
    await enjin.run(asMessage(nonOwner));
    assert.equal(nonOwner.calls.length, 0);

    const webhook = createFakeMessage({ content: "!enjin help", webhookId: "777777777777777777" });
    await enjin.run(asMessage(webhook));
    assert.equal(webhook.calls.length, 0);

    const wrongPrefix = createFakeMessage({ content: "?enjin help" });
    await enjin.run(asMessage(wrongPrefix));
    assert.equal(wrongPrefix.calls.length, 0);

    const wrongAlias = createFakeMessage({ content: "!other help" });
    await enjin.run(asMessage(wrongAlias));
    assert.equal(wrongAlias.calls.length, 0);

    const unchangedNew = createFakeMessage({ content: "!enjin help" });
    const unchangedOld = createFakeMessage({ content: "!enjin help", partial: false });
    await enjin.run(asMessage(unchangedNew), asMessage(unchangedOld));
    assert.equal(unchangedNew.calls.length, 0);
  });

  it("runs help, unknown engine (no react), and js eval with message in scope", async () => {
    const client = createTestClient();
    const enjin = new Enjin(client, { owners: [OWNER_ID], prefix: "!", reactEmoji: "🔥" });

    const helpMsg = createFakeMessage({ content: "!enjin help" });
    await enjin.run(asMessage(helpMsg));
    assert.equal(helpMsg.calls.filter((c) => c.kind === "reply").length, 1);
    assert.deepEqual(helpMsg.calls.find((c) => c.kind === "react")?.payload, "🔥");

    const unknownMsg = createFakeMessage({ content: "!enjin doesnotexist" });
    await enjin.run(asMessage(unknownMsg));
    assert.equal(unknownMsg.calls.filter((c) => c.kind === "reply").length, 1);
    assert.equal(unknownMsg.calls.filter((c) => c.kind === "react").length, 0);

    const jsMsg = createFakeMessage({ content: "!enjin js message.id + ':' + Boolean(client) + ':' + Boolean(ctx)" });
    await enjin.run(asMessage(jsMsg));
    const replyPayload = jsMsg.calls.find((c) => c.kind === "reply")?.payload as { content?: string };
    assert.ok(replyPayload.content?.includes(`${jsMsg.id}:true:true`));
  });

  it("runs iife with top-level await and message in scope", async () => {
    const client = createTestClient();
    const enjin = new Enjin(client, { owners: [OWNER_ID], prefix: "!" });

    const msg = createFakeMessage({ content: "!enjin iife await Promise.resolve(message.id)" });
    await enjin.run(asMessage(msg));
    const replyPayload = msg.calls.find((c) => c.kind === "reply")?.payload as { content?: string };
    assert.ok(replyPayload.content?.includes(msg.id));
  });

  it("supports --silent and redacts configured secrets", async () => {
    const secret = "super-top-secret-token-123";
    const client = createTestClient();
    const enjin = new Enjin(client, { owners: [OWNER_ID], prefix: "!", secrets: [secret] });

    const silentMsg = createFakeMessage({ content: "!enjin js --silent 1 + 1" });
    await enjin.run(asMessage(silentMsg));
    assert.equal(silentMsg.calls.filter((c) => c.kind === "reply").length, 0);
    assert.equal(silentMsg.calls.filter((c) => c.kind === "react").length, 1);

    const secretMsg = createFakeMessage({ content: `!enjin js "${secret}"` });
    await enjin.run(asMessage(secretMsg));
    const payload = secretMsg.calls.find((c) => c.kind === "reply")?.payload as { content?: string };
    assert.ok(payload.content?.includes("[secret]"));
    assert.ok(!payload.content?.includes(secret));
  });

  it("rejects unauthorized slash command interactions ephemerally and authorizes owners", async () => {
    const client = createTestClient();
    const enjin = new Enjin(client, { owners: [OWNER_ID] });

    const unauth = createFakeInteraction({ userId: OTHER_ID, engine: "help" });
    await enjin.runInteraction(asInteraction(unauth));
    const unauthPayload = unauth.calls[0]?.payload as { content?: string; flags?: number };
    assert.equal(unauthPayload.content, "[ Enjin ] Unauthorized.");
    assert.equal(unauthPayload.flags, MessageFlags.Ephemeral);

    const auth = createFakeInteraction({ userId: OWNER_ID, engine: "help" });
    await enjin.runInteraction(asInteraction(auth), { ephemeral: true });
    const authPayload = auth.calls[0]?.payload as { content?: string; flags?: number };
    assert.ok(authPayload.content?.includes("Available Options"));
    assert.equal(authPayload.flags, MessageFlags.Ephemeral);
  });
});
