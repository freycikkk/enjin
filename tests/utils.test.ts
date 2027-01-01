import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { read } from "../src/utils/access.js";
import { chunkText } from "../src/utils/chunking.js";
import { escapeCodeBlock, parseCodeBlock } from "../src/utils/codeBlock.js";
import { formatDiscordTimestamp, formatRelativeTimestamp } from "../src/utils/dateFormatting.js";
import { parseEvalFlags, parseEvalInput } from "../src/utils/eval.js";
import {
  bytes,
  clip,
  duration,
  enumName,
  formatDurationMs,
  formatNsToMs,
  hex,
  list,
  num,
  percent,
  str,
  yn,
} from "../src/utils/format.js";
import { readLimitedBody } from "../src/utils/httpStream.js";
import { extractSnowflakes, parseChannelOrMessageIds, parseSnowflake, snowflakeTime } from "../src/utils/snowflake.js";

describe("Pure utility modules", () => {
  it("chunkText splits on lines, handles CR/CRLF, slices oversized lines, and rejects invalid maxSize", () => {
    assert.deepEqual(chunkText(""), [""]);
    assert.deepEqual(chunkText("a\nb\nc", 3), ["a\nb", "c"]);
    assert.deepEqual(chunkText("abcdefghij", 4), ["abcd", "efgh", "ij"]);
    assert.deepEqual(chunkText("a\r\nb\rc", 10), ["a\nb\nc"]);
    assert.throws(() => chunkText("abc", 0), RangeError);
    assert.throws(() => chunkText("abc", -5), RangeError);
  });

  it("parseCodeBlock and escapeCodeBlock handle fenced blocks safely", () => {
    assert.deepEqual(parseCodeBlock("```js\n1 + 1\n```"), { lang: "js", content: "1 + 1" });
    assert.deepEqual(parseCodeBlock("```1 + 1```"), { lang: "", content: "1 + 1" });
    assert.equal(parseCodeBlock("1 + 1"), null);
    assert.equal(escapeCodeBlock("a```b"), "a``\u200b`b");
  });

  it("dateFormatting formats timestamps and handles invalid dates", () => {
    assert.equal(formatDiscordTimestamp(1_700_000_000_000), "<t:1700000000>");
    assert.equal(formatRelativeTimestamp(1_700_000_000_000), "<t:1700000000:R>");
    assert.equal(formatDiscordTimestamp(new Date("invalid")), "N/A");
    assert.equal(formatRelativeTimestamp(Number.NaN), "N/A");
  });

  it("eval flag parser parses leading flags and unwraps fenced code blocks", () => {
    assert.deepEqual(parseEvalFlags("--depth=50 --json --silent --file const x = '--json'"), {
      code: "const x = '--json'",
      depth: 20,
      json: true,
      silent: true,
      file: true,
    });
    assert.equal(parseEvalInput("--json ```js\n{ ok: true }\n```").body, "{ ok: true }");
    assert.equal(parseEvalInput("1 + 1").json, false);
  });

  it("format helpers handle edge cases safely", () => {
    assert.equal(bytes(1536), "1.50 KB");
    assert.equal(bytes(512), "512 B");
    assert.equal(bytes(null), "N/A");
    assert.equal(num(1234567), "1,234,567");
    assert.equal(num(Number.NaN), "N/A");
    assert.equal(num(Number.POSITIVE_INFINITY), "N/A");
    assert.equal(yn(true), "Yes");
    assert.equal(yn(false), "No");
    assert.equal(yn(undefined), "N/A");
    assert.equal(percent(1, 4), "25.0%");
    assert.equal(percent(1, 0), "N/A");
    assert.equal(duration(90_000), "1m 30s");
    assert.equal(formatDurationMs(42.34), "42.3 ms");
    assert.equal(formatDurationMs(1500), "1.50 s");
    assert.equal(formatDurationMs(undefined), undefined);
    assert.equal(formatNsToMs(2_500_000), "2.50 ms");
    assert.equal(list(["a", "b", "c"], 2), "a, b (+1 more)");
    assert.equal(str(""), "None");
    assert.equal(clip("hello   world", 8), "hello...");
    assert.equal(clip("abcdef", 3), "abc");
    assert.equal(clip("abcdef", 2), "ab");
    assert.equal(hex(0x5865f2), "#5865F2");
    assert.equal(hex(-1), "#FFFFFF");
    assert.equal(enumName({ 0: "Zero" }, 0), "Zero");
    assert.equal(enumName({ 0: "Zero" }, 9), "9");
  });

  it("access.read blocks prototype keys", () => {
    assert.equal(read({ a: 1 }, "a"), 1);
    assert.equal(read({}, "__proto__"), undefined);
    assert.equal(read({}, "constructor"), undefined);
    assert.equal(read({}, "prototype"), undefined);
  });

  it("snowflake enforces numeric boundaries and validates snowflakeTime input", () => {
    assert.equal(parseSnowflake("<@123456789012345678>"), "123456789012345678");
    assert.equal(parseSnowflake("12345678901234567890123456"), null);
    assert.deepEqual(extractSnowflakes("123456789012345678 223456789012345678"), [
      "123456789012345678",
      "223456789012345678",
    ]);
    assert.deepEqual(parseChannelOrMessageIds("/channels/@me/123456789012345678/223456789012345678"), {
      guildId: null,
      channelId: "123456789012345678",
      messageId: "223456789012345678",
    });
    assert.deepEqual(parseChannelOrMessageIds("/channels/111111111111111111/222222222222222222/333333333333333333"), {
      guildId: "111111111111111111",
      channelId: "222222222222222222",
      messageId: "333333333333333333",
    });
    assert.ok(snowflakeTime("123456789012345678") > 1420070400000);
    assert.throws(() => snowflakeTime("not-a-snowflake"), RangeError);
  });

  it("readLimitedBody cancels stream when byte cap is exceeded", async () => {
    let cancelled = false;
    const stream = {
      async *[Symbol.asyncIterator]() {
        yield Buffer.from("123456");
        yield Buffer.from("789012");
      },
      async cancel() {
        cancelled = true;
      },
    };
    const result = await readLimitedBody({ body: stream, headers: { get: () => null } }, 8);
    assert.deepEqual(result, { ok: false, reason: "too_large" });
    assert.equal(cancelled, true);
  });
});
