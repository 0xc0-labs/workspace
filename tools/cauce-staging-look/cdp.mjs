import { spawn } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { delimiter, join } from "node:path";

const CANDIDATES = ["chromium", "chromium-browser", "google-chrome-stable", "google-chrome"];

/** `--chrome`'s value, else the first browser on the PATH: the VM's own Chromium, as cauce's .mcp.json uses. */
export function findBrowser(explicit, env) {
  if (explicit) {
    return explicit;
  }
  for (const directory of (env.PATH ?? "").split(delimiter)) {
    for (const name of CANDIDATES) {
      const candidate = join(directory, name);
      try {
        accessSync(candidate, constants.X_OK);
        return candidate;
      } catch {
        // Not here.
      }
    }
  }
  throw new Error("no Chromium on the PATH: set CAUCE_STAGING_LOOK_CHROME to its path");
}

/** The Chrome DevTools Protocol over the pipe Chromium opens on fds 3 and 4: no port, nothing to reach it. */
export class Cdp {
  #nextId = 0;
  #pending = new Map();
  #listeners = new Set();
  #buffer = "";
  #closed = false;
  #toBrowser;

  constructor(toBrowser, fromBrowser) {
    this.#toBrowser = toBrowser;
    fromBrowser.setEncoding("utf8");
    fromBrowser.on("data", (chunk) => {
      this.#buffer += chunk;
      for (let end = this.#buffer.indexOf("\0"); end >= 0; end = this.#buffer.indexOf("\0")) {
        const message = JSON.parse(this.#buffer.slice(0, end));
        this.#buffer = this.#buffer.slice(end + 1);
        this.#receive(message);
      }
    });
    fromBrowser.on("close", () => {
      this.#closed = true;
      for (const { reject, method } of this.#pending.values()) {
        reject(new Error(`the browser closed before answering ${method}`));
      }
      this.#pending.clear();
    });
    toBrowser.on("error", () => {
      // The read side reports the closed pipe.
    });
  }

  #receive(message) {
    if (message.id !== undefined) {
      const waiting = this.#pending.get(message.id);
      this.#pending.delete(message.id);
      if (message.error) {
        waiting?.reject(new Error(`${waiting.method}: ${message.error.message}`));
      } else {
        waiting?.resolve(message.result);
      }
      return;
    }
    for (const listener of this.#listeners) {
      listener(message);
    }
  }

  /** The error names the method and never its parameters: some carry a password. */
  send(method, params = {}, sessionId = undefined) {
    if (this.#closed) {
      return Promise.reject(new Error(`the browser is closed: ${method}`));
    }
    const id = ++this.#nextId;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject, method });
      this.#toBrowser.write(JSON.stringify({ id, method, params, sessionId }) + "\0");
    });
  }

  onEvent(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
}

/** A headless Chromium on `profileDir`, driven over a pipe. */
export function launchBrowser({ executable, profileDir, locale, env }) {
  const child = spawn(
    executable,
    [
      "--headless=new",
      "--remote-debugging-pipe",
      `--user-data-dir=${profileDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--password-store=basic",
      "--hide-scrollbars",
      "--force-color-profile=srgb",
      `--lang=${locale}`,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"], env },
  );
  const exited = new Promise((resolve) => child.once("exit", resolve));
  const spawned = new Promise((resolve, reject) => {
    child.once("spawn", resolve);
    child.once("error", reject);
  });
  return {
    cdp: new Cdp(child.stdio[3], child.stdio[4]),
    spawned,
    exited,
    kill: () => child.kill("SIGKILL"),
  };
}
