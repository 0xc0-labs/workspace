#!/usr/bin/env node
import { execFile } from "node:child_process";
import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { findBrowser, launchBrowser } from "./cdp.mjs";
import {
  ORIGIN,
  USAGE,
  USERS,
  UsageError,
  VAULT_MOUNT,
  VAULT_SECRET,
  captureName,
  parseCommandLine,
  stagingUrl,
} from "./lib.mjs";

// Everything this process writes, the browser's profile included, is the user's alone.
process.umask(0o077);

const QUIET_MS = 700;
const SIGN_IN_MS = 30_000;
// Chromium's texture limit: a taller page is cut, and the index says so.
const MAX_CAPTURE_HEIGHT = 16_000;
// Requests that stay open by design never end: the page is not waiting on them.
const OPEN_BY_DESIGN = new Set(["EventSource", "WebSocket", "Ping"]);

function stateDirectory() {
  const base = process.env.XDG_STATE_HOME || join(homedir(), ".local", "state");
  return join(base, "cauce-staging-look");
}

function privateDirectory(path) {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  chmodSync(path, 0o700);
}

/** The password, for the caller to type into the form and keep nowhere else. */
function readPassword(user) {
  const env = { ...process.env, VAULT_ADDR: process.env.VAULT_ADDR || "http://127.0.0.1:8200" };
  return new Promise((resolve, reject) => {
    execFile(
      "vault",
      ["kv", "get", `-mount=${VAULT_MOUNT}`, `-field=${user.passwordKey}`, VAULT_SECRET],
      { env, encoding: "utf8", timeout: 30_000, maxBuffer: 1 << 16 },
      (error, stdout, stderr) => {
        if (error) {
          const reason = String(stderr).split("\n").find((line) => line.trim() !== "") ?? error.message.split("\n")[0];
          reject(new Error(`vault could not read ${user.passwordKey} at ${VAULT_MOUNT}/${VAULT_SECRET}: ${reason}`));
        } else if (stdout === "") {
          reject(new Error(`${user.passwordKey} at ${VAULT_MOUNT}/${VAULT_SECRET} is empty`));
        } else {
          resolve(stdout.replace(/\r?\n$/, ""));
        }
      },
    );
  });
}

class Page {
  inflight = new Map();
  #cdp;
  #sessionId;

  constructor(cdp, sessionId) {
    this.#cdp = cdp;
    this.#sessionId = sessionId;
    cdp.onEvent((message) => {
      if (message.sessionId !== this.#sessionId) {
        return;
      }
      if (message.method === "Network.requestWillBeSent" && !OPEN_BY_DESIGN.has(message.params.type)) {
        const { method, url } = message.params.request;
        this.inflight.set(message.params.requestId, `${method} ${new URL(url).pathname}`);
      } else if (message.method === "Network.loadingFinished" || message.method === "Network.loadingFailed") {
        this.inflight.delete(message.params.requestId);
      }
    });
  }

  call(method, params) {
    return this.#cdp.send(method, params, this.#sessionId);
  }

  async evaluate(expression) {
    const { result, exceptionDetails } = await this.call("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (exceptionDetails) {
      throw new Error(`the page threw: ${exceptionDetails.exception?.description?.split("\n")[0] ?? exceptionDetails.text}`);
    }
    return result.value;
  }

  #nextLoad(timeoutMs) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        off();
        reject(new Error(`the page did not load in ${timeoutMs / 1000} s`));
      }, timeoutMs).unref();
      const off = this.#cdp.onEvent((message) => {
        if (message.sessionId === this.#sessionId && message.method === "Page.loadEventFired") {
          clearTimeout(timer);
          off();
          resolve();
        }
      });
    });
  }

  async goto(url, timeoutMs) {
    this.inflight.clear();
    const loaded = this.#nextLoad(timeoutMs);
    loaded.catch(() => undefined);
    const { errorText } = await this.call("Page.navigate", { url });
    if (errorText) {
      throw new Error(`could not open ${url}: ${errorText}`);
    }
    await loaded;
  }

  /** Null once the page has text, no request has been in flight for a moment and the fonts are in; else why not. */
  async settle(timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    let quietSince = null;
    let ready = false;
    while (Date.now() < deadline) {
      try {
        ready = await this.evaluate(
          `document.readyState === "complete" && document.body !== null && document.body.innerText.trim() !== ""`,
        );
      } catch {
        // The document was replaced under the question: ask again.
        ready = false;
      }
      if (ready && this.inflight.size === 0) {
        quietSince ??= Date.now();
        if (Date.now() - quietSince >= QUIET_MS) {
          await this.evaluate("document.fonts.ready.then(() => true)");
          return null;
        }
      } else {
        quietSince = null;
      }
      await sleep(100);
    }
    return ready ? `still open: ${[...this.inflight.values()].slice(0, 3).join(", ")}` : "no text on the page";
  }
}

const WHO_AM_I = `fetch("/api/v1/me", { headers: { Accept: "application/json" }, credentials: "same-origin" })
  .then(async (response) => {
    const body = response.ok ? await response.json() : {};
    return { status: response.status, kind: body.kind ?? null, name: body.displayName ?? null };
  })`;

async function signIn(page, user, timeoutMs) {
  await page.goto(`${ORIGIN}/login`, timeoutMs);
  await page.settle(timeoutMs);
  const kept = await page.evaluate(WHO_AM_I);
  if (kept.status === 200) {
    if (kept.kind !== user.kind) {
      throw new Error(`the kept session is a ${kept.kind}'s, not a ${user.kind}'s: run again with --fresh`);
    }
    return `kept session of ${kept.name}`;
  }
  if (!(await page.evaluate(`location.origin === ${JSON.stringify(ORIGIN)} && location.pathname === "/login"`))) {
    throw new Error("staging did not show its sign-in page");
  }
  if (!(await page.evaluate(`document.querySelector('input[name="email"]') !== null`))) {
    throw new Error("the sign-in page has no email field: staging's form is not the provider's");
  }

  await page.evaluate(`document.querySelector('input[name="email"]').focus()`);
  await page.call("Input.insertText", { text: user.email });
  await page.evaluate(`document.querySelector('input[name="password"]').focus()`);
  const password = await readPassword(user);
  await page.call("Input.insertText", { text: password });
  await page.evaluate(`document.querySelector('input[name="password"]').form.requestSubmit()`);

  // One attempt only: a wrong password counts toward Cauce's streak and the provider's lock.
  const deadline = Date.now() + SIGN_IN_MS;
  let path = "/login";
  while (path === "/login" && Date.now() < deadline) {
    await sleep(250);
    path = await page.evaluate("location.pathname");
  }
  if (path.startsWith("/login/")) {
    throw new Error(`staging asked for a further step (${path}): it wants a second factor of this user`);
  }
  if (path === "/login") {
    const said = await page.evaluate(`(document.querySelector("form")?.innerText ?? "").replace(/\\s+/g, " ").slice(0, 200)`);
    throw new Error(`the sign-in did not complete; the form says: "${said}"`);
  }
  const now = await page.evaluate(WHO_AM_I);
  if (now.status !== 200 || now.kind !== user.kind) {
    throw new Error(`signed in, but staging says the session is a ${now.kind}'s, not a ${user.kind}'s`);
  }
  return `signed in as ${now.name}`;
}

async function capture(page, options, outDirectory) {
  const index = [];
  let count = 0;
  for (const path of options.paths) {
    const url = stagingUrl(path);
    for (const width of options.widths) {
      const name = captureName(count++, path, width);
      await page.call("Emulation.setDeviceMetricsOverride", {
        width,
        height: options.height,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await page.goto(url.href, options.timeoutMs);
      const unsettled = await page.settle(options.timeoutMs);
      const seen = await page.evaluate(`({
        origin: location.origin,
        path: location.pathname + location.search,
        lang: document.documentElement.lang,
        theme: document.documentElement.getAttribute("data-theme") ?? "",
        text: document.body.innerText,
      })`);
      if (seen.origin !== ORIGIN) {
        throw new Error(`${path} ended at ${seen.origin}, which is not staging`);
      }
      if (seen.path.startsWith("/login") && !path.startsWith("/login")) {
        throw new Error(`${path} went to the sign-in page: the session is not open (try --fresh)`);
      }
      const { cssContentSize } = await page.call("Page.getLayoutMetrics");
      const full = Math.ceil(cssContentSize.height);
      const height = Math.max(Math.min(full, MAX_CAPTURE_HEIGHT), options.height);
      const { data } = await page.call("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width, height, scale: 1 },
      });
      writeFileSync(join(outDirectory, `${name}.png`), Buffer.from(data, "base64"));
      writeFileSync(join(outDirectory, `${name}.txt`), seen.text.endsWith("\n") ? seen.text : `${seen.text}\n`);
      index.push(
        [
          name,
          path,
          `ended at ${seen.path}`,
          `lang=${seen.lang}`,
          `theme=${seen.theme}`,
          unsettled === null ? "settled" : `not settled: ${unsettled}`,
          full > MAX_CAPTURE_HEIGHT ? `cut at ${MAX_CAPTURE_HEIGHT} px of ${full}` : "whole page",
        ].join("\t"),
      );
    }
  }
  writeFileSync(join(outDirectory, "index.txt"), `${index.join("\n")}\n`);
}

async function run(options) {
  const user = USERS[options.as];
  const state = stateDirectory();
  privateDirectory(state);
  const profile = join(state, `profile-${options.as}`);
  if (options.fresh) {
    rmSync(profile, { recursive: true, force: true });
  }
  privateDirectory(profile);
  const outDirectory = options.out ?? join(state, "captures", `${new Date().toISOString().replace(/[:.]/g, "-")}-${options.as}`);
  privateDirectory(outDirectory);

  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("VAULT_")));
  const browser = launchBrowser({
    executable: findBrowser(process.env.CAUCE_STAGING_LOOK_CHROME, process.env),
    profileDir: profile,
    locale: options.locale,
    env,
  });
  const stop = () => browser.kill();
  process.once("exit", stop);
  process.once("SIGINT", () => process.exit(130));
  process.once("SIGTERM", () => process.exit(143));

  try {
    await browser.spawned;
    const version = await browser.cdp.send("Browser.getVersion").catch((error) => {
      throw new Error(`the browser did not start (is another run using the profile ${profile}?): ${error.message}`);
    });
    const { targetId } = await browser.cdp.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await browser.cdp.send("Target.attachToTarget", { targetId, flatten: true });
    const page = new Page(browser.cdp, sessionId);
    await page.call("Page.enable");
    await page.call("Network.enable");
    await page.call("Emulation.setFocusEmulationEnabled", { enabled: true });
    await page.call("Emulation.setLocaleOverride", { locale: options.locale });
    await page.call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: options.theme }] });
    await page.call("Network.setUserAgentOverride", {
      userAgent: version.userAgent.replace("HeadlessChrome", "Chrome"),
      acceptLanguage: options.locale,
    });

    const how = await signIn(page, user, options.timeoutMs);
    process.stderr.write(`cauce-staging-look: ${options.as} ${how}\n`);
    await capture(page, options, outDirectory);
  } finally {
    // Only a graceful close writes the session's cookie to the profile, for the next run.
    await browser.cdp.send("Browser.close").catch(() => undefined);
    await Promise.race([browser.exited, sleep(5_000, undefined, { ref: false })]);
    stop();
  }
  return outDirectory;
}

try {
  const options = parseCommandLine(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(options.help);
  } else {
    process.stdout.write(`${await run(options)}\n`);
  }
} catch (error) {
  process.stderr.write(`cauce-staging-look: ${error.message}\n`);
  if (error instanceof UsageError) {
    process.stderr.write(`\n${USAGE}`);
  }
  process.exitCode = 1;
}
