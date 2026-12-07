import assert from "node:assert/strict";
import { test } from "node:test";

import { UsageError, captureName, parseCommandLine, stagingUrl } from "./lib.mjs";

test("a path keeps its query string and defaults to 1440 px, es-ES and light", () => {
  const options = parseCommandLine(["--as", "admin", "/operations?tab=open&page=2"]);
  assert.deepEqual(options.paths, ["/operations?tab=open&page=2"]);
  assert.deepEqual(options.widths, [1440]);
  assert.equal(options.locale, "es-ES");
  assert.equal(options.theme, "light");
});

test("--width repeats", () => {
  const options = parseCommandLine(["--as", "member", "--width", "1440", "--width", "1024", "/"]);
  assert.deepEqual(options.widths, [1440, 1024]);
});

test("a user is required and is admin or member", () => {
  assert.throws(() => parseCommandLine(["/"]), UsageError);
  assert.throws(() => parseCommandLine(["--as", "root", "/"]), UsageError);
  assert.throws(() => parseCommandLine(["--as", "toString", "/"]), UsageError);
});

test("nothing leaves staging", () => {
  for (const path of ["//evil.example/", "https://evil.example/", "evil.example", "/\\evil.example", "\\\\evil.example"]) {
    assert.throws(() => stagingUrl(path), UsageError, path);
  }
  assert.equal(stagingUrl("/@evil.example/x").origin, "https://cauce-staging.0xc0.cc");
});

test("a bad width, height, locale, theme or out is refused", () => {
  for (const flags of [
    ["--width", "10"],
    ["--width", "1440px"],
    ["--height", "99999"],
    ["--locale", "fr-FR"],
    ["--theme", "sepia"],
    ["--out", "captures"],
    ["--timeout", "0"],
  ]) {
    assert.throws(() => parseCommandLine(["--as", "admin", ...flags, "/"]), UsageError, flags.join(" "));
  }
});

test("captures are named by place, path and width", () => {
  assert.equal(captureName(0, "/", 1440), "01-home-1440");
  assert.equal(captureName(1, "/operations?tab=open", 390), "02-operations-tab-open-390");
  assert.equal(captureName(11, "/a/".repeat(40), 1440).length <= 3 + 60 + 6, true);
});
