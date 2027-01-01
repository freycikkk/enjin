import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { InfoReport } from "../src/reports/InfoReport.js";
import { TextReport } from "../src/reports/TextReport.js";

describe("Reports", () => {
  it("aligns keys per section independently and supports bigint/boolean optional fields", () => {
    const report = new InfoReport("Guild")
      .field("ID", "123")
      .section("General")
      .field("Name", "Test")
      .field("Member Count", 42)
      .optional("Skipped", null)
      .optional("Empty", "")
      .optional("Big", 99n)
      .optional("Flag", false)
      .optional("Shown", "yes")
      .render();

    assert.equal(
      report,
      [
        "# Guild",
        "ID : 123",
        "",
        "[General]",
        "Name         : Test",
        "Member Count : 42",
        "Big          : 99",
        "Flag         : false",
        "Shown        : yes",
      ].join("\n")
    );
  });

  it("formats compact subtext lines in TextReport", () => {
    const report = new TextReport().line("Enjin v1.4.0").blank().line("Uptime: <t:0:R>").render();
    assert.equal(report, "-# Enjin v1.4.0\n\n-# Uptime: <t:0:R>");
  });
});
