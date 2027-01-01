import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import vm from "node:vm";

/**
 * Verifies broadcastEval-serialized functions stay 100% self-contained
 * (no imports or outer module closures).
 */
describe("Serialized broadcastEval function contracts", () => {
  it("collectCounts in cache.ts compiles and runs in an isolated VM context", async () => {
    const src = await readFile(path.resolve("src/commands/cache.ts"), "utf8");
    const match = src.match(/const collectCounts = \(client: Client\): CacheCounts => \{[\s\S]*?\n\};/);
    assert.ok(match, "collectCounts definition should exist");

    const jsFn = match[0]
      .replace("const collectCounts = (client: Client): CacheCounts =>", "collectCounts = (client) =>")
      .replace(/;$/, "");

    const fakeClient = {
      guilds: { cache: new Map() },
      users: { cache: new Map() },
      channels: { cache: new Map() },
      emojis: { cache: new Map() },
      application: { commands: { cache: new Map() } },
      voice: { adapters: new Map() },
    };

    const sandbox: Record<string, unknown> = { client: fakeClient };
    vm.runInNewContext(`${jsFn}; result = collectCounts(client);`, sandbox);
    const result = sandbox["result"] as Record<string, number>;
    assert.equal(result["guilds"], 0);
    assert.equal(result["messages"], 0);
  });

  it("evalOnShard in shard.ts compiles and runs in an isolated VM context", async () => {
    const src = await readFile(path.resolve("src/commands/shard.ts"), "utf8");
    const match = src.match(
      /const evalOnShard = async \(client: Client, code: string\): Promise<unknown> => \{[\s\S]*?\n\};/
    );
    assert.ok(match, "evalOnShard definition should exist");

    const jsFn = match[0]
      .replace(
        "const evalOnShard = async (client: Client, code: string): Promise<unknown> =>",
        "evalOnShard = async (client, code) =>"
      )
      .replace(/if \(!\(err instanceof SyntaxError\)\)/g, "if (!(err instanceof SyntaxError))")
      .replace(/: unknown/g, "")
      .replace(/: \(\) => Promise<unknown>/g, "")
      .replace(/;$/, "");

    const sandbox: Record<string, unknown> = { client: { id: 7 } };
    const value = await vm.runInNewContext(`${jsFn}; evalOnShard(client, "client.id * 6")`, sandbox);
    assert.equal(value, 42);
  });
});
