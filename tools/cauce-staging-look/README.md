# cauce-staging-look

The orchestrator's eyes on **Cauce's staging**, `https://cauce-staging.0xc0.cc`:
it signs in as one of its own two users, opens the pages it is given at the
widths it asks for, and writes a full-page PNG and the page's visible text for
each. It is the last check of a front's PR after the merge, which used to wait
for the operator's account ([how we work](../../docs/design/how-we-work.md)).

**It only ever opens staging.** Each path is joined to that one origin and
refused if it names another, the password is typed only on a page whose origin
is staging's, and a page that ends anywhere else fails the run. Production has
no such users ([accepted risks](../../docs/accepted-risks.md)).

## Run

From the workspace root, or by its full path from anywhere (`mise` picks
the pinned tools by where the script lives, not by where it is called from):

```sh
tools/cauce-staging-look/cauce-staging-look --as admin / /organizations
tools/cauce-staging-look/cauce-staging-look --as member --width 1440 --width 1024 "/operations?tab=open"
```

It prints one line on stdout, the directory it wrote, and what it has to say
on stderr:

```
cauce-staging-look: member signed in as Orquestador (pruebas)
/home/ops/.local/state/cauce-staging-look/captures/2026-12-07T14-33-01-123Z-member
```

| Option | |
|---|---|
| `--as admin\|member` | Required. The user to sign in as, below. |
| `<path>...` | One or more paths of staging, with their query string. |
| `--width <px>` | Repeat for several widths. Default 1440. |
| `--height <px>` | The viewport's height. Default 900. A page is captured whole, whatever its height, up to 16 000 px. |
| `--locale es-ES\|en-GB` | Default `es-ES`. |
| `--theme light\|dark` | Default `light`. |
| `--out <dir>` | An absolute path. Default: a new directory under `~/.local/state/cauce-staging-look/captures/`. |
| `--fresh` | Forget the kept session and sign in again. |
| `--timeout <s>` | How long a page may take to settle. Default 20. |

Per page and width, the directory holds `NN-<path>-<width>.png` and
`NN-<path>-<width>.txt`, the page's `innerText`: what a person reads, in the
order the page lays it out. `index.txt` has a line per capture, tab separated:
the files' name, the path asked for, the path the page **ended at** (a
redirect shows there), the page's `lang` and theme as the page set them, and
whether the page settled (text rendered, no request in flight for 700 ms) and
was captured whole. Read it before the PNG. A capture that ended at the
sign-in page is an error, and the run fails rather than hand it over; one that
did not settle is kept, with the requests that were still open.

The files are mode 0600 in a 0700 directory. They show the demo's data.

## The users

Staging runs with `CAUCE_FORCE_MFA=false`, so these two sign in with a
password alone (workspace#360):

| `--as` | Email | Is |
|---|---|---|
| `admin` | `orchestrator-admin@cauce.invalid` | the staff organization's administrator |
| `member` | `orchestrator-member@cauce.invalid` | the requester and provider of «Pruebas del orquestador» |

Their passwords are in Vault, mount `apps`, path `cauce-staging/orchestrator`,
keys `admin_password` and `member_password`. The tool reads one with
`vault kv get -field=…`, keeps what it prints in memory only, and types it into
the sign-in form through the browser's debugging pipe. It goes no further: the
password is in no file, no argument, no environment variable and no line of
output, and the browser is started without the `VAULT_*` variables. The session's Vault
token is the one in `~/.vault-token`, and `VAULT_ADDR` is `http://127.0.0.1:8200`
unless set.

It makes **one attempt**. A wrong password counts toward Cauce's streak of four
in 24 hours and the provider's lock at five
([identity design, 4.4](https://github.com/0xc0-labs/cauce/blob/main/docs/design/identity.md#44-the-throttle)),
so it stops, says what the form said, and never retries. If staging asks for a
second factor (`/login/second-factor`), `CAUCE_FORCE_MFA` is on again and
these users cannot sign in until it is off.

## The session kept between runs

Cauce's cookie is `__Host-session`, `Max-Age=43200`, `HttpOnly`, `Secure`,
`SameSite=Lax`: **it lasts 12 hours from the sign-in, and nothing renews it**.
Chromium writes it to the profile when the run closes the browser, so each user
has one, `~/.local/state/cauce-staging-look/profile-<admin|member>/`, outside
any repo, mode 0700, readable by `ops` alone. A run inside the 12 hours says
`kept session of …` and does not sign in; a later one, or one with `--fresh`,
signs in again. Two runs of one user at once share a profile and the second one fails at
start: run them one after the other.

## What it needs

`node` and `vault` come from the workspace's `mise.toml`, pinned and locked,
and `cauce-staging-look` runs through `mise exec`. The browser is the machine's
own `chromium`, the one `cauce`'s `.mcp.json` drives: found on the `PATH`, or
at `CAUCE_STAGING_LOOK_CHROME`. It runs headless, over a pipe, with no port.

No dependency: the Chrome DevTools Protocol client is `cdp.mjs`.

```sh
mise exec -- node --test tools/cauce-staging-look/lib.test.mjs
```

## Limits

- A page whose own scroller is inside a fixed-height layout is captured at the
  viewport's height: raise `--height`.
- The page's text is `innerText`: it leaves out what CSS hides and what only
  an image or a chart's marks say.
- A request that never ends (a stream) is not waited for. A page that still
  has ordinary requests open when `--timeout` ends is captured as it is, and
  `index.txt` says `not settled`.
