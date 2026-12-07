import { parseArgs } from "node:util";

export const ORIGIN = "https://cauce-staging.0xc0.cc";

export const USERS = {
  admin: {
    email: "orchestrator-admin@cauce.invalid",
    kind: "admin",
    passwordKey: "admin_password",
  },
  member: {
    email: "orchestrator-member@cauce.invalid",
    kind: "organization",
    passwordKey: "member_password",
  },
};

export const VAULT_MOUNT = "apps";
export const VAULT_SECRET = "cauce-staging/orchestrator";

export const USAGE = `usage: cauce-staging-look --as admin|member [options] <path>...

  <path>            a path of Cauce staging with its query string: /operations?tab=open
  --as              the user to sign in as: admin or member
  --width <px>      repeat for several widths (default 1440)
  --height <px>     the viewport's height, 300 to 4000 (default 900)
  --locale <tag>    es-ES (default) or en-GB
  --theme <name>    light (default) or dark
  --out <dir>       an absolute path for the captures (default: a new directory
                    under the tool's state directory)
  --fresh           forget the kept session and sign in again
  --timeout <s>     seconds a page may take to settle, 5 to 120 (default 20)
`;

export class UsageError extends Error {}

function fail(message) {
  throw new UsageError(message);
}

function integerIn(name, text, low, high) {
  const value = Number(text);
  if (!Number.isInteger(value) || value < low || value > high) {
    fail(`${name} must be a whole number from ${low} to ${high}, not "${text}"`);
  }
  return value;
}

/** A path of staging as a URL, never another origin: a URL parser reads `//host` and `\\host` as one. */
export function stagingUrl(path) {
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) {
    fail(`"${path}" is not a path of staging: it must start with a single "/"`);
  }
  const url = new URL(path, ORIGIN);
  if (url.origin !== ORIGIN) {
    fail(`"${path}" leaves staging`);
  }
  return url;
}

/** What names a capture's files: its place in the run, its path and its width. */
export function captureName(index, path, width) {
  const words = path
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  return `${String(index + 1).padStart(2, "0")}-${words || "home"}-${width}`;
}

export function parseCommandLine(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        as: { type: "string" },
        width: { type: "string", multiple: true },
        height: { type: "string" },
        locale: { type: "string" },
        theme: { type: "string" },
        out: { type: "string" },
        fresh: { type: "boolean" },
        timeout: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (error) {
    fail(error.message);
  }
  const { values, positionals } = parsed;
  if (values.help) {
    return { help: USAGE };
  }
  if (!Object.hasOwn(USERS, values.as ?? "")) {
    fail("--as admin or --as member is required");
  }
  if (positionals.length === 0) {
    fail("give at least one path, such as /");
  }
  const locale = values.locale ?? "es-ES";
  if (locale !== "es-ES" && locale !== "en-GB") {
    fail(`--locale is es-ES or en-GB, not "${locale}"`);
  }
  const theme = values.theme ?? "light";
  if (theme !== "light" && theme !== "dark") {
    fail(`--theme is light or dark, not "${theme}"`);
  }
  if (values.out !== undefined && !values.out.startsWith("/")) {
    fail("--out must be an absolute path");
  }
  return {
    as: values.as,
    paths: positionals.map((path) => {
      const url = stagingUrl(path);
      return url.pathname + url.search;
    }),
    widths: (values.width ?? ["1440"]).map((text) => integerIn("--width", text, 200, 4000)),
    height: integerIn("--height", values.height ?? "900", 300, 4000),
    locale,
    theme,
    out: values.out,
    fresh: values.fresh === true,
    timeoutMs: integerIn("--timeout", values.timeout ?? "20", 5, 120) * 1000,
  };
}
