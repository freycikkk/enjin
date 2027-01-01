import assert from "node:assert/strict";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { isPrivateAddress, safeFetch, validateSafeUrl } from "../src/security/network.js";
import { isInsideDir, readSafeFile } from "../src/security/pathGuard.js";
import { createSanitizer, sanitize } from "../src/security/sanitizer.js";

describe("Security primitives", () => {
  it("blocks private, loopback, metadata, tunneling, and reserved IPv4/IPv6 addresses", () => {
    const blocked = [
      "0.0.0.0",
      "10.0.0.1",
      "100.64.0.1",
      "127.0.0.1",
      "169.254.169.254",
      "172.16.0.1",
      "192.168.1.1",
      "198.18.0.1",
      "224.0.0.1",
      "::",
      "::1",
      "::ffff:127.0.0.1",
      "64:ff9b::127.0.0.1",
      "64:ff9b:1::1",
      "64:ff9b:1:abcd::1",
      "2001::1",
      "2001:db8::1",
      "2002:7f00:0001::",
      "fc00::1",
      "fe80::1",
      "fec0::1",
      "ff02::1",
    ];
    for (const ip of blocked) {
      assert.equal(isPrivateAddress(ip), true, `Expected ${ip} to be blocked`);
    }

    const allowed = ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"];
    for (const ip of allowed) {
      assert.equal(isPrivateAddress(ip), false, `Expected ${ip} to be allowed`);
    }
  });

  it("validateSafeUrl rejects non-http protocols, private literals, and DNS responses containing private IPs", async () => {
    const badProto = await validateSafeUrl(new URL("file:///etc/passwd"));
    assert.equal(badProto.ok, false);

    const loopback = await validateSafeUrl(new URL("http://[::1]/"));
    assert.equal(loopback.ok, false);

    const mixedDns = await validateSafeUrl(new URL("https://example.test/"), async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "127.0.0.1", family: 4 },
    ]);
    assert.equal(mixedDns.ok, false);
  });

  it("safeFetch blocks rebinding host when resolver returns a private address", async () => {
    let calls = 0;
    const res = await safeFetch(new URL("https://rebind.test/"), {
      resolver: async () => {
        calls++;
        return [{ address: "169.254.169.254", family: 4 }];
      },
    });
    assert.equal(res.ok, false);
    assert.equal(calls, 1);
  });

  it("pathGuard allows ..foo.txt inside baseDir while blocking traversal and symlinks", async () => {
    const base = await mkdtemp(path.join(os.tmpdir(), "enjin-guard-"));
    const outside = await mkdtemp(path.join(os.tmpdir(), "enjin-outside-"));

    try {
      const trickyName = "..foo.txt";
      await writeFile(path.join(base, trickyName), "ok", "utf8");
      await writeFile(path.join(outside, "secret.txt"), "nope", "utf8");

      assert.equal(isInsideDir(base, path.join(base, trickyName)), true);
      assert.equal(isInsideDir(base, path.join(base, "..", "secret.txt")), false);
      assert.equal(isInsideDir(base, base), false);

      const okRes = await readSafeFile(base, trickyName, 100);
      assert.deepEqual(okRes, { ok: true, filename: trickyName, content: "ok" });

      const travRes = await readSafeFile(base, "../secret.txt", 100);
      assert.equal(travRes.ok, false);

      const nullRes = await readSafeFile(base, "a\0b.txt", 100);
      assert.equal(nullRes.ok, false);

      const dirRes = await readSafeFile(base, ".", 100);
      assert.equal(dirRes.ok, false);

      try {
        await symlink(path.join(outside, "secret.txt"), path.join(base, "link.txt"));
        const symRes = await readSafeFile(base, "link.txt", 100);
        assert.equal(symRes.ok, false);
      } catch {
        // Symlink creation may require elevated privileges on Windows.
      }
    } finally {
      await rm(base, { recursive: true, force: true });
      await rm(outside, { recursive: true, force: true });
    }
  });

  it("createSanitizer redacts token first, nested secrets longest-first, and skips harmless values", () => {
    const token = "bot-token-value-12345";
    const redact = createSanitizer(["abcdefgh", "abcdefgh123456", "production", "tiny", "123456789"], token);
    const input = `tok=${token} long=abcdefgh123456 short=abcdefgh prod=production num=123456789`;
    const expected = "tok=[access token hidden] long=[secret] short=[secret] prod=production num=123456789";

    assert.equal(redact(input), expected);
    assert.equal(sanitize(input, ["abcdefgh", "abcdefgh123456", "production", "tiny", "123456789"], token), expected);
  });
});
