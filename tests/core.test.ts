import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseCommandMessage } from "../src/core/commandParser.js";
import {
  createInteractionContext,
  createMessageContext,
  getAuthorId,
  getChannelId,
  isEphemeral,
} from "../src/core/context.js";
import { COMMANDS, ENGINE_DEFINITIONS, dispatchEngine } from "../src/core/registry.js";
import { getShardInfo } from "../src/core/sharding.js";
import {
  asInteraction,
  asMessage,
  createFakeInteraction,
  createFakeMessage,
  createTestClient,
} from "./helpers/mockDiscord.js";

describe("Core layer", () => {
  it("parseCommandMessage handles prefix, aliases, engine, and raw input", () => {
    assert.deepEqual(parseCommandMessage("!enjin js 1 + 1", "!", ["enjin"]), {
      alias: "enjin",
      engine: "js",
      rawInput: "1 + 1",
    });
    assert.deepEqual(parseCommandMessage("!enjin", "!", ["enjin"]), {
      alias: "enjin",
      engine: undefined,
      rawInput: "",
    });
    assert.equal(parseCommandMessage("!other js 1", "!", ["enjin"]), null);
    assert.equal(parseCommandMessage("?enjin js 1", "!", ["enjin"]), null);
  });

  it("discriminated Context accessors work for message and interaction contexts", () => {
    const msg = createFakeMessage({ channelId: "111" });
    const msgCtx = createMessageContext(asMessage(msg), [], "legacy");
    assert.equal(getAuthorId(msgCtx), msg.author.id);
    assert.equal(getChannelId(msgCtx), "111");
    assert.equal(isEphemeral(msgCtx), false);

    const interaction = createFakeInteraction({ userId: "999" });
    const intCtx = createInteractionContext(asInteraction(interaction), true, [], "embed");
    assert.equal(getAuthorId(intCtx), "999");
    assert.equal(getChannelId(intCtx), interaction.channelId);
    assert.equal(isEphemeral(intCtx), true);
  });

  it("registry keeps unique names/aliases and stays within Discord's 25-choice limit", () => {
    assert.equal(COMMANDS.length, 20);
    assert.ok(COMMANDS.length <= 25);
    assert.equal(new Set(COMMANDS).size, COMMANDS.length);

    const seen = new Set<string>();
    for (const def of ENGINE_DEFINITIONS) {
      assert.equal(seen.has(def.name), false, `Duplicate engine name: ${def.name}`);
      seen.add(def.name);
      if ("aliases" in def) {
        for (const alias of def.aliases) {
          assert.equal(seen.has(alias), false, `Duplicate alias: ${alias}`);
          seen.add(alias);
        }
      }
    }
  });

  it("dispatchEngine returns false for unknown engine and true for help", async () => {
    const client = createTestClient();
    const msg = createFakeMessage();
    const ctx = createMessageContext(asMessage(msg), [], "legacy");

    assert.equal(await dispatchEngine(client, ctx, "nope", ""), false);
    assert.equal(await dispatchEngine(client, ctx, "HELP", ""), true);
  });

  it("getShardInfo caches via WeakMap without mutating Client with __Enjin", () => {
    const client = createTestClient();
    const info = getShardInfo(client);
    assert.equal(info.shardType, "none");
    assert.equal(getShardInfo(client), info);
    assert.equal("__Enjin" in client, false);
  });
});
