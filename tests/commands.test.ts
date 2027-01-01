import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cache } from "../src/commands/cache.js";
import { cat } from "../src/commands/cat.js";
import { curl } from "../src/commands/curl.js";
import { defaultStatus } from "../src/commands/default.js";
import { memory } from "../src/commands/memory.js";
import { createMessageContext } from "../src/core/context.js";
import { asMessage, createFakeMessage, createTestClient } from "./helpers/mockDiscord.js";

describe("Command smoke tests", () => {
  it("defaultStatus renders legacy, embed (with PPID), and container modes", async () => {
    const client = createTestClient();

    for (const builder of ["legacy", "embed", "container"] as const) {
      const msg = createFakeMessage();
      const ctx = createMessageContext(asMessage(msg), [], builder);
      await defaultStatus(client, ctx);
      assert.equal(msg.calls.filter((c) => c.kind === "reply").length, 1);

      if (builder === "embed") {
        const payload = msg.calls[0]?.payload as { embeds?: { toJSON: () => { description?: string } }[] };
        assert.ok(payload.embeds?.[0]?.toJSON().description?.includes("PPID"));
      }
    }
  });

  it("memory and cache produce InfoReport outputs with Refresh support", async () => {
    const client = createTestClient();

    const memMsg = createFakeMessage();
    await memory(client, createMessageContext(asMessage(memMsg), [], "legacy"));
    const memPayload = memMsg.calls[0]?.payload as { content?: string; components?: unknown[] };
    assert.ok(memPayload.content?.includes("Memory Report"));
    assert.ok(memPayload.components && memPayload.components.length > 0);

    const cacheMsg = createFakeMessage();
    await cache(client, createMessageContext(asMessage(cacheMsg), [], "legacy"));
    const cachePayload = cacheMsg.calls[0]?.payload as { content?: string };
    assert.ok(cachePayload.content?.includes("Cache Report"));
  });

  it("cat blocks traversal and curl blocks loopback URLs", async () => {
    const client = createTestClient();

    const catMsg = createFakeMessage();
    await cat(client, createMessageContext(asMessage(catMsg), [], "legacy"), "../package.json");
    const catPayload = catMsg.calls[0]?.payload as { content?: string } | undefined;
    assert.equal(catPayload?.content, "[ Enjin ] Access denied.");

    const curlMsg = createFakeMessage();
    await curl(client, createMessageContext(asMessage(curlMsg), [], "legacy"), "http://127.0.0.1:8080/");
    const curlPayload = curlMsg.calls[0]?.payload as { content?: string } | undefined;
    assert.equal(curlPayload?.content, "[ Enjin ] Access to private networks is blocked.");
  });
});
