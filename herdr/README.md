# herdr

The workspace's [Herdr](https://herdr.dev) integration: a plugin for its
terminal app and a mod for its desktop app, both called `0xc0-workspace`. One
key opens a repo's Codex session in its own Herdr workspace, or the
orchestrator. Another turns a repo's autopilot on or off: the autopilot
works the repo's Ready issues, one fresh session per issue, each in its own
tab and worktree, and turns itself off when nothing is left
(`docs/design/how-we-work.md`). The orchestrator starts it with
`bin/autopilot start <repo>` after it sets issues Ready. Both run in Herdr's
terminal app (the TUI) or in its desktop app, whichever is in use (Which front
end, below). In the TUI the keys are two plugin actions, each opening a
popup; in the app they are one popup with both (The picker in the app, below). With a machine named in
`herdr/machine.local.conf`, the same keys start and find the sessions and the
autopilots on that machine, and the app's window shows them (Sessions on
another machine, below).

Herdr also runs one third-party plugin the workspace installs, the file
viewer (File viewer, below).

## Moving an existing checkout to agent-config

Stop sessions using the old checkout. Run `herdr/bin/autopilot prepare agent-config`
from the workspace, or run `./bootstrap.sh`. Both rename the existing
`claude-config/` clone in place, repair linked worktrees and update the
organization origin while keeping the transport. Local changes stay in
place. If both directories exist, inspect them before continuing. The
migration refuses to combine them. The marketplace identifier remains
`0xc0-labs`.

## Codex

For a fresh machine run `./bootstrap.sh` from the workspace. On an existing
checkout with the org repos already present, run `mise install` and
`tools/codex/prepare-agent-skills`. The latter reads the pinned commit from
`agent-config` and keeps the checkout under the ignored `.agent-skills/`.
Run it again after a pin change. Herdr needs `mise` on its PATH. Both front ends
run `mise exec -C <workspace> -- codex -C <checkout>` so the workspace
selects the pinned CLI and Codex works in the selected checkout. The TUI
uses `pane run` and names the agent once Herdr detects it. Sign in with `mise exec -- codex login` if needed.

Open `./tools/codex/run` in the workspace. Review project trust and the hooks
with `/hooks` before using the autopilot. Restart the session after approving
hooks. Repeat the review if Codex flags a new project or changed hook.
The scripts leave trust and account settings to the operator.

| From the workspace | Result |
|---|---|
| `./tools/codex/run` | Interactive workspace session without Herdr |
| `./tools/codex/run '$repo-status'` | Summarize local Git state |
| `./tools/codex/run '$project-status'` | Summarize project 1 |
| `./tools/codex/run '$repo-branch feat/example gitops vault'` | Create the named branch in those repos |
| `cd gitops && ../tools/codex/run` | Interactive repo session without taking an issue |
| `herdr/bin/open-session .` | Open or focus the orchestrator |
| `herdr/bin/open-session gitops` | Open or focus the repo worker |
| `herdr/bin/autopilot run gitops --dry-run` | Inspect one round without claims or launches |

Claude Code and Codex share a single `AGENTS.md` in each checkout. Use the
wrapper or Herdr inside a nested repo. The launcher sets the project root
marker to `herdr/autopilot.conf` so Codex loads the workspace and local
guides, skills and trusted hooks even in linked worktrees. Bare `codex`
inside a repo can stop at its own Git root.

Manual sessions keep the operator's Codex sandbox and approval settings.
Only an autopilot worker with a named issue uses the optional native Codex
profile `herdr-worker`. To opt in, create `herdr-worker.config.toml` in
`$CODEX_HOME` (default `~/.codex`) on the machine running the pilot. At
launch the pilot checks for the file. Without it, the worker stays interactive
with `--sandbox workspace-write --ask-for-approval on-request`.

The app starts interactive `codex --profile herdr-worker` so Core can detect
the agent. The TUI starts `codex exec --profile herdr-worker`. The profile
must select a permission set named `herdr` and provide its base permissions
and approval policy. For each launch the pilot grants that set write access
to the repo's shared `.git` and the issue worktree's Git metadata. This permits
branch changes in the shared repo. Keep the profile on the worker machine and
review its network and filesystem permissions before enabling it.

Example `herdr-worker.config.toml` tested on the worker machine:

```toml
default_permissions = "herdr"
approval_policy = "never"

[permissions.herdr]
extends = ":workspace"

[permissions.herdr.filesystem.":workspace_roots"]
".git" = "write"

[permissions.herdr.network]
enabled = true
```

This enables outbound networking and disables approval prompts. The workspace
sandbox remains in effect without full filesystem access. Commands requiring
permissions outside this profile fail.

Review project trust and `/hooks` interactively before any unattended run.
The pilot leaves hook trust to Codex. Both front ends read the final marker
after the process exits. Missing output or an unexpected exit leaves the
worktree and branch available for recovery.

Context7 is configured in packages and artistlabco.com. Cauce gets Chrome
DevTools in an isolated headless browser. The launcher lists reviewed commands
in `lib/frontend/codex.py`. Run `tools/codex/check` from the workspace after
bootstrap to compare them with repo manifests and check the loaded instructions,
skills, linked worktree and hook adapter without a model request. Run
`herdr/bin/autopilot --self-test` for the Herdr backends.

The board hook and command checks use the local `agent-config` checkout.
The patch adapter checks each changed path, including move destinations.
These checks supplement the sandbox. Claude's file read permissions and
plugin-specific tools do not transfer. The org's sensitive-file restrictions
also appear in `AGENTS.md`. The issue report carries handoffs between sessions.

To use Claude Code again put the single word `claude` in the ignored
`herdr/agent.local.conf` and run bootstrap. Use `codex` to switch back.
Set the same choice at both ends of a remote setup. Stop pilots before
switching and close existing sessions when safe. The picker focuses an open
session by name regardless of the program it runs.

### Local Codex timers

Start a fresh workspace Codex session after adding these skills. In chat:

```text
$loop 15m for 4 ticks, report whether the current pull request passed CI
$cron create "0 9 * * 1-5" Europe/Madrid for 5 ticks, summarize the open issues
$cron list
$cron cancel 1234abcd
```

These are workspace skills. Codex CLI 0.178.0 has no built-in `/cron`.
A timer sends a prompt to the same thread via `codex queue --resume`.
It runs locally on Linux or macOS with Python 3.11+ and the pinned Codex
CLI. It installs no service and restarts neither itself nor Herdr. The
machine must stay awake and the launcher must allow a detached process
to survive. Verify with `list` after creation. An inactive timer cannot
wake the thread. A queued prompt may wait for a live Codex session. A
warning, timeout or queue failure stops the timer with uncertain delivery.
Check the thread before retrying. An idle timer makes no model calls.
Each resulting turn uses the account's normal model allowance.

For direct use from a separate Herdr terminal in the workspace, export
`CODEX_THREAD_ID` with the existing thread UUID or pass `--thread UUID`
to each action other than preview. The CLI defaults to one tick. Example:

```sh
tools/codex/schedule preview --cron '0 9 * * 1-5' --zone Europe/Madrid --count 5
tools/codex/schedule create --every 15m --zone UTC --count 4 --stdin <<'PROMPT'
Report the current CI status. Do not merge.
PROMPT
tools/codex/schedule list
tools/codex/schedule cancel 1234abcd
tools/codex/schedule run --every 10m --zone UTC --message 'Report CI status once.'
```

`run` waits in the foreground for one tick. Stop it with Ctrl-C.
`create` starts a detached timer for 1 to 24 ticks. Only one timer per
user and thread can run on a host. Cancellation stops future ticks within
about a second. It cannot retract a message already submitted. For a
recurring timer each delivery before the final slot includes a one-use
receipt instruction. Subsequent ticks are skipped until Codex acknowledges
that delivery. This limits pending prompts without detecting whether a
turn has finished. Skipped ticks are never replayed. Scheduling grants no
new permissions. Keep secrets out of prompts. The private directory
`~/.cache/codex-schedule` holds status, locks and temporary receipt IDs,
never prompt text. The message is visible in the queue command's arguments
and the conversation.

Use `--every` with 1 to 9999 whole minutes, hours or days (`m`, `h`, `d`).
Or use `--cron` with minute (0–59), hour (0–23), day (1–31), month (1–12)
and weekday (0–7, Sunday 0 or 7). Each field accepts `*`, `*/n` with a
positive step up to 99, comma-separated numbers, or one inclusive range.
When both day fields are restricted either may match. Provide an IANA zone.
Missing local times are skipped and repeated times fire only once.

Run the offline checks with `mise exec -- python3 -B tools/codex/test_schedule.py`.

## Autopilot

`bin/autopilot start <repo>`, or picking a repo from the key, gives the
repo's Herdr workspace an `autopilot` tab running `bin/autopilot run <repo>`,
which logs a line for everything it does. In the desktop app that tab is a
terminal of the app's core (The autopilot in the app, below). It first gets
the repo's clone ready, as `bin/autopilot prepare <repo>` does:

- it clones the repo into the workspace if it is missing. The clone stays in place.
- it moves the clone to an up-to-date `main`, from a branch origin no longer
  has and with nothing uncommitted. A branch origin still has, or uncommitted
  work, is someone's: it leaves it and says so;
- it checks that mise can run Codex. The optional Claude backend keeps its
  plugin installation and Claude project trust setup.

Then, every minute, it:

1. closes the tab of each session that printed its last line,
   `work-issue: done <repo>#<n>` or `work-issue: stopped <repo>#<n>: <reason>`,
   alone on its line (only whitespace and a `•` or `⏺` bullet may come
   before it; a sentence that quotes it does not count; a panel Claude Code
   draws beside the conversation does not matter, since a line is read only
   up to the panel's border `│`, and the line inside the panel does not
   count; `autopilot --self-test` checks this, #352), and of each session
   at rest whose issue is closed, whatever its last line says: a session
   that paraphrased it (`done` with a link to its pull request) would
   otherwise hold its slot for ever (#274). The log says `its issue is closed`, which is when the
   issue is no longer among the repo's open issues in the board read below.
   A session that is working, or at rest with its issue open, is left.
   An unexpected Codex exit leaves the worktree and branch available for
   recovery. Closing an old tab while a replacement for the same issue
   exists also preserves them. For a normally completed session, the pilot
   removes the worktree if it has no uncommitted changes
   and no commit missing from `origin`: a clean worktree whose HEAD is already in
   `origin/main` goes at once, whatever its branch, even one never pushed
   (#166). A branch GitHub deleted when its PR
   merged counts as on `origin` if that PR holds the worktree's last commit,
   since a squash merge puts its commits in `main` under other SHAs (#134).
   Otherwise it keeps the worktree and says so: uncommitted changes,
   commits only here, or a deleted branch whose PR is not merged. The
   operator looks at what is in it, saves or discards it, and removes it
   (`git worktree remove --force .worktrees/<name>-<n>` from the repo's
   clone). It never closes a session that is working or waiting on the operator;
2. starts one session per free slot, in a dedicated tab, on the repo's
   Ready issues blocked by nothing open, by priority, then number:

   ```sh
   mise exec -C <workspace> -- codex -C <checkout> <workspace options> '$work-issue <repo>#<n>'
   ```

   The pilot fetches origin and creates a detached worktree at
   `origin/main` under `.worktrees/<name>-<n>`. An existing worktree holds
   that issue back. A failed claim removes the new, unused worktree.

   Right before it starts a session, the autopilot moves the issue to In
   Progress on the board (`gh project item-edit`, by the issue's URL), so the
   claim does not depend on the session's own step (#161). If the move fails,
   the session is not started in that round and the next retries it. The
   `work-issue` skill keeps its own claim step for sessions started by hand.

   Each session runs with `OXC0_AUTOPILOT=1` so the board hook skips the
   full project read. See Models below for per-issue settings.

After a round with no session tab and nothing Ready on the board, it closes
its own tab. The board is read fresh in that round, after the finished
sessions' tabs are closed, and an issue the pilot already started that is
still Ready counts as Ready: its session may have stopped, so the pilot stays
on and logs `waiting, started before and unchanged since its session ended`,
instead of going quiet beside it (#159). It starts such an issue again only
when its board item changed after its session ended (the item's `updatedAt`,
already in the round's board read, against the time the pilot saw the session
end): an issue set Ready again is relaunched without toggling the pilot, and
one whose session stopped on a block nobody touched is not (#164). A round that could not read the board, on a low API budget,
does not count.

Between rounds, it compares `bin/autopilot`, `autopilot.conf` and the files of
`lib/frontend/`, listed again each time so that a file added there counts as a
change, with what it loaded at start. When one changed, it logs
`autopilot code changed; restarting` and re-executes itself (`os.execv`) with
the same arguments, in the same tab: the issues it already started are
carried over, `prepare` is not repeated, and a round in progress is never cut.
Code that does not compile, the script or any file of `lib/frontend/`, is not
run: the loop keeps the old code until a watched file changes again. A pilot
therefore picks a pulled change to `herdr/` up on its own, and one that read a
deleted file no longer dies on it.

`bin/autopilot state <repo>` prints `on` only when the loop is running in its
tab, `dead` when the tab is there and the loop exited, and `off` without the
tab. `start` closes a dead tab and opens a new one. It looks in every front end
that answers, not only the one in use: `on` anywhere is `on`, and `start` then
starts nothing, since a repo never has two autopilots (Where it runs, below).

`autopilot.conf` holds each repo's slots: three in `matchmark`, `gitops` and
`cauce`, two in the other application repos and in `packages`, one in the
others. Picking the repo again, or closing the `autopilot` tab, turns it off:
nothing more starts, and the running sessions finish in their tabs. To hold
one issue, set it Blocked on the board. An issue it started once is not
started again until it is turned off and on, even if its session left it
Ready.

Its look at the board is one GraphQL query, one point of the GitHub API's
hourly 5,000, made at most once per round, and only when a slot is free or a
session is at rest without its last line (which the query tells from one whose
issue is closed: it lists the repo's open issues, 100 at most, beside the
board's items). The same read serves both, so the closed check adds no
request to a round that reads anyway, and none per session: with every slot
held, one point a minute, while some session is at rest without its last
line. When the repo has more than 100 open issues the list cannot say an issue
is closed: the pilot leaves such a session and logs it. Below 500 points left,
it starts nothing until the budget resets, and closes nothing for its issue.

`bin/autopilot run <repo> --dry-run` prints one round, what it would close,
remove and start, changing nothing; with the app, the `hc` commands it would
run to start a session and to end one, and the window's commands that would
name them. It still reads the board once, and the sessions, and the answer of
`hc read` for a session at rest, whose text goes to the search for the last
line and nowhere else. A session at rest whose issue is closed shows as
`<repo>#<n>: its issue is closed; would close tab …`.

### Where it runs

The front end is the one `open-session` takes, by the same rule (Which front
end, below): `--frontend tui|app`, else `OXC0_HERDR_FRONTEND`, else the one the
script runs in, else the app if its window answers. `run`, `start`, `toggle`
and `state` take the option. A pilot's loop is told its front end when it is
started, so the rule does not decide it again where it runs: in the app
through `env OXC0_HERDR_FRONTEND=app` in its terminal's command, in the TUI
through `--frontend tui` in the command typed into its pane. Its sessions open
where the loop runs, and it restarts itself with the same arguments.

`start`, `toggle` and `state` look for the pilot in the front end picked and
in every other that answers (the TUI's server, the app's core) before acting,
and never start a server that is not running to ask: no `hc` command is run
for a front end that was not picked until its core's socket accepted a
connection. A pilot found in another front end than the one picked is
reported there, `gitops: autopilot already on (in the app)`, or turned off
there by `toggle`, and `start` starts none while one is on anywhere. A dead
one in any front end is closed, and `start` starts a new one in the front end
picked. With only the TUI in use nothing changes: the same calls to `herdr`,
the same lines.

With a machine named (Sessions on another machine, below), `start` puts the
loop on that machine's core, where it runs `run` itself with the core alone,
and `run` is not run from the computer that names it. `prepare` stays local.

### The autopilot in the app

The pilot's loop, and each session it starts, are terminals of the app's core,
found by labels of ours (`oxc0.space=<name>`, `oxc0.role`), as the sessions
opened by hand are (In the app, below):

| Terminal | `--name` | `herdr.tab` | Labels of ours |
|---|---|---|---|
| a repo's session, opened by hand | `<name>` | `oxc0-<name>` | `oxc0.space=<name>`, `oxc0.role=session` |
| a pilot's session | `<name>-<n>` | `oxc0-<name>-<n>` | `oxc0.space=<name>`, `oxc0.role=worker`, `oxc0.issue=<n>` |
| a pilot's loop | `<name>-autopilot` | `oxc0-<name>-autopilot` | `oxc0.space=<name>`, `oxc0.role=autopilot` |

Everything of one repo carries `herdr.space=oxc0-<name>`, which puts it in one
space of the app. When the window answers (`herdr-app status` exits 0), the
space is named `<name>` and the tabs `#<n>` and `autopilot`. When the window
does not answer, they still start, with the space and the tab unnamed
and nothing else different. Each is made in the background, with no parent
and no notes (`--no-parent --no-notify`), so the focus does not move:

```sh
hc run --bg --keep --no-parent --no-notify --json --name <name>-<n> --cwd <repo> \
  --label herdr.space=oxc0-<name> --label herdr.tab=oxc0-<name>-<n> \
  --label oxc0.space=<name> --label oxc0.role=worker --label oxc0.issue=<n> \
  -- env OXC0_AUTOPILOT=1 mise exec -C <workspace> -- codex -C <issue worktree> <workspace options> '$work-issue <repo>#<n>'

hc run --bg --no-parent --no-notify --json --name <name>-autopilot --cwd <cwd> \
  --label herdr.space=oxc0-<name> --label herdr.tab=oxc0-<name>-autopilot \
  --label oxc0.space=<name> --label oxc0.role=autopilot \
  -- env OXC0_HERDR_FRONTEND=app <workspace>/herdr/bin/autopilot run <repo's directory>
```

The arguments run as given, with no shell
in between, and the core gives a terminal its own environment, not the
caller's: that is why the variables go through `env`. A session has `--keep`,
so that the core never runs its command again by itself, which would start a
new conversation; a loop has none, since a loop run again reads the board and
the sessions and goes on (`hc get` reads `"keep": true` for it all the same:
what a restart of the core does to them, below). Neither has `--rm`: what is
left of a terminal that ended is what the pilot reads.

A session's state comes from the core, from `hc ls --all` filtered by the
labels, and is read at every round:

| The row says | The session is |
|---|---|
| `state: "finished"` | ended: its program left (`reason` `exited` or `killed`, with `exit_code`): handled as "its session exited" |
| `live`, no `status` yet | starting: busy, unless a shell took its program's place (below): then ended |
| `live`, `turn` 0, any `status` | busy. Claude Code reports `idle` once before it takes its prompt |
| `live`, `turn` 1 or more, `status` `idle` or `done` | at rest: its last lines are read, and the session is closed if one is its last line, or if its issue is closed (Autopilot, above) |
| `live`, anything else | busy. A session stopped at a question of Claude Code's (`blocked`, as at "trust this folder") is busy: the operator's to answer, never the pilot's |

The first row's exception is the one `hc ls` cannot show. `hc run --help` says
`--keep` replaces lost programs with a shell in place, and `hc schema` says
the new shell never reports; its row is `live` and stays with no `status`,
like a session still starting. `hc ls` does not say what runs in front, but
`hc get` does, in `foreground`: for a session that reports nothing, the pilot
asks `hc get` and takes the session as ended when the command line in front
has stopped running Codex, Claude Code or their launcher. That
is one of the two places the pilot runs `hc get`, the other being a live loop's
terminal (below): it drops the answer's `screen`, the terminal's whole text, as
it reads it, and a call that fails never says what it wrote, only the `error`
it answered as JSON or else its exit status, as for `hc read`. No test could
reach a shell in a session's place, because it takes restarting the core: the
self-test holds a stand-in for that answer, built from `hc schema`.

A session ends in this order: its screen is read (`hc read <t> --json --lines
80`, whose `text` goes to the search for the last line and nowhere else: a
killed terminal answers an incomplete screen), then `hc kill <t>`, `hc wait <t>
--timeout 10 --json`, which ends when the terminal does and never waits for ever,
and `hc rm <t>`, which takes a finished terminal only. The app closes the tab
when the terminal ends. A session whose program was gone is killed and
removed all the same, and one already finished is removed. No finished
session stays in the core. The pilot never types into a terminal: no
`hc send`, `hc keys` or `hc attach`, and nothing with `--force`.

A pilot's state, from `hc ls --all` filtered by `oxc0.role=autopilot`:

| The core has | `state` prints | What `start` and `toggle` do first |
|---|---|---|
| a live terminal with the loop in front, or `env`, or nothing yet | `on` | `toggle`: `hc kill`, then `hc rm` |
| a live terminal with anything else in front, a shell included | `dead` | `hc kill`, `hc wait`, then `hc rm` it |
| none live, a finished one that exited with 0 | `off` | `hc rm` it |
| none live, a finished one with another exit code, or none | `dead` | `hc rm` it |
| none | `off` | |

`live` says a program runs in the loop's terminal, not which: a loop that was
lost may be a shell in its place, live with no loop. So for a live terminal
`state` asks `hc get`, as it does for a session that reports nothing, and reads
`foreground.argv`, as recorded from a running loop (2026-11-17, `hc` 0.1.21): the
interpreter, then `<workspace>/herdr/bin/autopilot`, then `run`, then the
repo's directory. The loop is the command line whose second word ends in
`herdr/bin/autopilot` and whose third is `run`: the path is not compared whole,
so a loop started from another checkout of the workspace is the loop. `env` in
front is the loop a moment after `start`, before it is, and a terminal with no
`foreground` yet is the same moment. Anything else, a shell or another
program, is not the loop: `dead`, so that `start` closes the terminal and
starts a new loop, as for one that finished. The call is one `hc get` per live
terminal, its `screen` dropped.

A loop that ends because nothing is left exits 0: its tab closes by itself,
and the next `state`, `start` or `toggle` removes what is left of it. A loop
that died leaves its last lines and exit code in the core until then, so read
them first:

```sh
hc read <name>-autopilot --lines 80
```

`start` on a dead pilot then removes it and starts a new loop, printing
`<repo>: autopilot was dead; restarting`.

What a restart of the core does to them, as far as `hc`'s help and `hc schema`
say, since it ends the operator's sessions and none was tried:

- `hc server restart`, after an update: "programs keep running" and the next
  core adopts them. The pilot and its sessions go on.
- `hc server stop`: "stops the core and its programs. Kept terminals remain
  pending and get new shells when the core next starts". The sessions, which
  are kept, come back as a shell each, `live` with nothing in front and
  nothing reported: the pilot ends them as above. What the core does to the
  loop is not known: started without `--keep`, it reads `"keep": true` in `hc
  get` (observed 2026-11-17, `hc` 0.1.21), and `hc run` has no flag that turns
  it off. It may come back as a shell like a session, `live` with no loop, or
  finish with an exit code. `state` does not depend on which: it tells a loop
  from what took its place by what runs in front (above), and says `dead` or
  `off` by the exit code for a finished one. `start` is what brings it back, as
  after the TUI's server stops. A worktree with unpushed work stays.
- The core or a program lost: a kept terminal is replaced by a shell after a
  grace delay, one that is not kept finishes with a `reason` (`holder_lost`,
  `signaled`), a session a shell again. A loop reads as kept, so which of the
  two it gets was not seen. Either way `state` does not say `on`.

Untried: what the core does to a loop when it stops or loses it. Stopping the
core is the operator's, and it ends every session, so it was not tried.

## Opening a session by hand

Pick a repo, and a tab named after it opens in its Herdr workspace, or a new
workspace, with `mise exec -C <workspace> -- codex -C <checkout> <workspace options> '$work-issue'`: the session takes that
repo's Ready issue of highest priority, and the next when it finishes. Pick
the workspace, and the orchestrator opens: `mise exec -C <workspace> -- codex -C <checkout> <workspace options>`. A
session already open is focused, not opened twice, in whichever front end it
lives.

### Which front end

Herdr is two products with no shared base: the terminal app (`herdr`, the
TUI), which has its own server, and the desktop app (`herdr-app`), a client of
`herdr-core` that runs every terminal it shows, driven with `hc`. What runs in
one does not show up in the other. `bin/open-session <dir>` opens the session
in the front end in use, and `bin/autopilot` runs its loop and its sessions in
it (Autopilot, above), picked by the first rule that applies:

1. The one asked for: `--frontend tui|app`, or `OXC0_HERDR_FRONTEND=tui|app`.
   The option wins over the variable.
2. The app, when a machine is named in `herdr/machine.local.conf`: its
   sessions are terminals of that machine's core, which only the app's
   backend runs (Sessions on another machine, below). The TUI asked for by
   rule 1 then ends with a message, and never starts a session here in its
   place.
3. The one the script is launched from: a terminal of the app has
   `HC_TERMINAL_ID`; whatever the TUI starts has `HERDR_ENV=1`, a pane as much
   as a plugin's popup. `HERDR_PANE_ID` does not tell: the TUI starts a popup
   without it, and `bin/pick` runs `open-session` from one. With both set, the
   TUI: its server hands its own environment to what it starts, so one
   started from a terminal of the app has both, while the core gives its
   terminals no `HERDR*` variable.
4. Outside both: the app if its window answers (`herdr-app status` exits 0);
   else the app's core alone, when its socket accepts a connection and the
   TUI's server does not answer (a machine that runs the core and has no
   window, where `herdr` may be installed with no server running); otherwise
   the TUI.

A value that is neither `tui` nor `app`, or a front end whose programs are not
in `PATH` (`herdr` for the TUI, `hc` for the app), ends with a message that
says which. `herdr-app` is not one of them: it is the window, and the app's
front end works without it, with the core alone. What a script asks of the
window, to name a space and a tab and to focus the session, is then not done,
and the script says that the window was not there; that is not an error. The
same goes for a window that is installed and not open.

Before opening anything, it looks for the session in the front end picked and
in every other that answers, and focuses it where it finds it, whichever
front end was picked. A front end answers when its server does, and the
question never starts a server that is not running:

- TUI: `herdr status server` reports the server's status, running or not.
- The app's window, which the rule's fourth row and focusing use:
  `herdr-app status` exits 0, and a `herdr-app` that is not installed does not.
- The app's core, which looking a session up and the rule's fourth row use:
  whether its socket accepts
  a connection, closed at once, with no `hc` command. `hc server status` is
  not that question: on macOS and Linux it starts a core that is not running,
  and so does every `hc` command that asks. The socket is where `hc` looks for
  it (`herdr-core` 0.1.21): `HC_SOCKET` when set; else the top-level `socket`
  key of `${XDG_CONFIG_HOME:-~/.config}/herdr-core/config.toml`; else
  `<run>/<session>.sock`, with `<session>` the `HC_SESSION` or `default`, and
  `<run>` the `$XDG_RUNTIME_DIR/herdr-core`, or `/run/user/<uid>/herdr-core`
  when that is a directory, or else
  `${XDG_STATE_HOME:-~/.local/state}/herdr-core/<session>`. A socket file
  nobody listens on refuses the connection: the core is not running.

In the app a session is found by the core, so it is found while the window is
closed too: the script then says the session runs and the window is not there
to show it, and opens nothing.

### In the app

A session opened by hand is a core terminal:

```sh
hc run --bg --keep --rm --no-parent --no-notify --json --name <name> --cwd <dir> \
  --label herdr.space=oxc0-<name> --label herdr.tab=oxc0-<name> \
  --label oxc0.space=<name> --label oxc0.role=session \
  -- mise exec -C <workspace> -- codex -C <checkout> <workspace options> '$work-issue'
```

The orchestrator's is `mise exec -C <workspace> -- codex -C <checkout> <workspace options>`, with no prompt. Each part has
a reason:

- `herdr.space` and `herdr.tab` place the terminal in the app: a tab of the
  space with that id. The app makes a new space and a new tab out of ids it
  does not know, with exactly those ids, so they are ours and need no lookup.
  `oxc0.space` and `oxc0.role` are how the script finds the session
  (`hc ls --label oxc0.space=<name> --label oxc0.role=session`): a session the
  operator opened by hand lives in a space with an id of the app's own.
- `--no-parent --no-notify`: started from inside a terminal, a new terminal is
  otherwise that terminal's sub-agent, ends with it, and has notes about it
  typed into it.
- `--keep`: without it the core runs a lost program's command again, which
  here would start a new conversation by itself; with it, a shell takes its
  place.
- `--rm`: when Codex exits, the app closes the tab, and the space when
  it was its last tab. No shell stays behind, unlike in the TUI, where a tab
  outlives its session, and nothing finished is left in the core.

The window, when it answers, only names and shows it: the space and the tab
are renamed `<name>` (retried for a few seconds, since the app shows a new
terminal a moment after `hc run` returns), and the session is focused. When it
does not answer, the session still starts, with its space and tab unnamed, and
the script says the window was not there. For the script to find a session
the operator opened without it, the operator adopts it with
`hc label <terminal> oxc0.space=<name> oxc0.role=session`; the script never
does it.

Opening a session types into no terminal and reads no screen: no `hc send`,
`hc keys`, `hc attach`, `hc get` or `hc read`, and nothing with `--force`. The
autopilot reads a session's screen only as The autopilot in the app, above,
says.

## Issue workers in the app

Each worker opens in its repo's space alongside the pilot. Core starts the
terminal in the primary repo so the app can infer the space name even when
only worker tabs remain. Codex uses `-C` to work in the issue worktree.
For example, the tab for `matchmark#413` is named `#413` locally and remotely. The launch
prompt asks Codex to set its session title to `#413` when the title tool is
available and keep it after opening a PR. The Core name stays `matchmark-413`.

On the machine running the workers, open the workspace with
`./tools/codex/run`, review the project
and use `/hooks` to review and trust the hooks once. Repeat if a hook changes
or a checkout asks for review. A worker waiting at a trust prompt needs
the operator. The pilot never answers it.

## The picker in the app

The desktop app has no plugins like the TUI's: it loads mods, a folder with a
`main.js` and a `mod.json`, and a mod is trusted code with no isolation, as the
TUI's plugin linked from this repo already is. `mods/0xc0-workspace/` is ours.
In the TUI a popup is a script that reads a number, so the two keys are two
popups. In the app it is one popup with a list and two actions, and one key to
bind.

The picker lists each live issue worker by repo and issue (e.g. `matchmark #413`),
with its full Core address and status. Filter by issue or address, then press Enter or click
the worker to focus it. An expired address gives an error. Reopen the
picker to refresh the list. Ctrl+T has no effect on a worker row.

It also lists the workspace and every repo cloned in it, filtered by name as you
type, and fills in each repo's autopilot, `on`, `off` or `dead`, once the list
shows. A popup of the app takes its height from its content (`"height"` in
`mod.json` only caps it), so the list sets its own: that of its rows, up to
eleven of them, and it scrolls beyond that. The keys:

| Key | What it runs | Then |
|---|---|---|
| Enter or click a worker | `bin/app-workers --focus <address>` | checks the live worker list again and focuses only that exact terminal, including its machine prefix |
| Enter or click a repo | `bin/open-session <dir> --frontend app` for the entry marked | the popup closes; if the script fails, it stays and shows what it printed |
| Ctrl+T | `bin/autopilot toggle <dir> --frontend app`, then `bin/autopilot state <dir> --frontend app` | the line the toggle printed, and the entry's new state |
| ↑ and ↓ | | mark another entry |
| Esc | | closes the popup |

The mod has no logic about sessions or pilots of its own, and no path written
by hand. It runs `bin/app-workers --list` for live workers, `bin/pick --list`
for the repos, `bin/pick --autopilot --list
--frontend app` for the states, and the two scripts above, and shows what they
print, their errors included. `bin/pick --list` prints the list the TUI's
popups show, one entry a line, tab-separated: the directory and the label.
With `--autopilot` each line has the state as a third field. The workspace's
own entry has no autopilot: Ctrl+T on it shows what the script says, that it is
not a repo of the workspace. Ctrl+T does nothing while the states are being
read, so that a late answer does not overwrite the new one. The mod's `exec`,
which runs the scripts, takes no environment of its own, so the front end goes
as the option `--frontend app` and not as `OXC0_HERDR_FRONTEND` (Which front
end, above). The environment it has is the login one, with no mise: the scripts
run with the OS's `bash` and `python3` (3.9 on the operator's machine), so
nothing in them may ask for a newer Python, and
`/usr/bin/python3 bin/autopilot --self-test` checks it.

How the mod finds the workspace: a mod cannot ask where it is. The app holds
it as a link, `<app home>/mods/0xc0-workspace`, to `herdr/mods/0xc0-workspace`
here; the mod resolves that link physically (`pwd -P`) and takes the folder
three levels up. A copy of the mod instead of a link, or a link to a folder
that is not in this repo, does not load: the popup says it is not a link to
`herdr/mods/0xc0-workspace` of the workspace.

Installing it: `./bootstrap.sh` links it, once per machine. A link needs no
refresh: each open of the popup reads the files as they are then, so a pull is
enough. A change made while the popup is shown is not seen until the next open.
Without `bootstrap.sh`:

```sh
ln -s "$PWD/herdr/mods/0xc0-workspace" ~/.config/herdr-app/mods/0xc0-workspace
```

The key is the operator's. Nothing here writes `keys.json`, `settings.json` or
a layout, `bootstrap.sh` and the mod included. To bind the popup, add this line
to the `global` section of `~/.config/herdr-app/keys.json`
(`cmd-shift-a` is free in the default `keys.json` of 0.1.16; the same command
opens the popup and, called again, closes it):

```json
"cmd-shift-a": "mod.open:0xc0-workspace"
```

`herdr-app commands` lists `mod.open`. It works from the terminal too, which is
how to open the popup without a key: `herdr-app do mod.open --name
0xc0-workspace`.

What a session and a pilot look like there is in In the app and The autopilot
in the app, above: a session is a terminal of the core, shown as a tab of a
space of the app, both named after the repo; a pilot's loop is a terminal named
`<name>-autopilot`, shown as the `autopilot` tab of that space, and each session
it starts has a `#<n>` tab. The popup only has them started, found and ended,
through the scripts.

What the app keeps of the mod, once it has seen it:

- its name in `~/.config/herdr-app/seen.json`, and an empty folder
  `~/.config/herdr-app/data/0xc0-workspace/`;
- while the app's telemetry is on, its name in the day's list of mods
  (`telemetry/today.json`). The setting is the operator's, in `settings.json`:
  nothing here changes it;
- in the mod's own folder, when it loads it or `herdr-app check` does,
  `jsconfig.json` and `gpui-kit.d.ts` (820 KB). They are the app's, and the
  root `.gitignore` keeps them out of git.

`herdr-app check herdr/mods/0xc0-workspace` loads the mod and renders it once.
The mod starts nothing during a check (`checking()`): its scripts run only in a
live window. A check does not lay a mod out either, so a change to how the
popup looks is looked at in the live window with `herdr-app shot <file.png>`,
which saves the app's window frame as a PNG without anyone at the screen.
`herdr-app status` lists the mod under `overlays` once it is opened, with its
`errors`, empty when it is fine.

Checked on 2026-11-17 with `herdr-app` 0.1.16 and `hc` 0.1.21, with throwaway
mods in the live window: a linked mod loads, a name that starts with a digit
works, and each open reads the files as they are then. The popup itself was
seen that way too, from a scratch copy of the mod linked under another name: the
list with each autopilot's state, the list scrolled to an entry below the fold,
and the line shown when the filter matches nothing. The app and its core are
0.1.x and update themselves, so an update can break what this relies on, with
no change here:

- the mod's own API, the `herdr` and `gpui-kit` modules, or `mod.json`: the mod
  stops loading, or draws wrong. `herdr-app check herdr/mods/0xc0-workspace`
  says so with the exact error, and `herdr-app status` lists it under the
  mod's `errors`. The popup is the only thing that breaks;
- the commands the backend uses (`hc`, `herdr-app do`): `open-session` and the
  autopilot stop working in the app, wherever they are asked from.
  `bin/autopilot state <repo> --frontend app` asks the real core and changes
  nothing; `bin/autopilot --self-test` only says the backend still reads the
  answers recorded from 0.1.x, not that the programs still give them.

The way back is the TUI, and nothing there depends on the app: its plugin and
its two keys stay as they are, and `bootstrap.sh` keeps setting them up.
`--frontend tui`, or `OXC0_HERDR_FRONTEND=tui`, on `open-session` and
`autopilot` asks for the TUI from any terminal, and an autopilot already
running in the app is found and turned off there by `toggle` (Where it runs,
above). To stop loading the mod, remove its link, `rm
~/.config/herdr-app/mods/0xc0-workspace`: the link only, not the folder it
points to.

## Sessions on another machine

The operator's computer has 16 GB and is switched off at night, so the
orchestrator's session, every repo's session and each repo's autopilot can run
on a machine of his own instead, and be opened, focused and followed from the
app's window here, with the same keys, the same names and the same autopilot
(operator decision, 2026-12-06; workspace#350). The machine is `vm-dev-01`,
reached by the SSH host of that name, made by hand and outside `infrastructure`.
It holds the workspace, with every repo cloned, `mise`, Codex, `hc`, and
no desktop app and no window. With no machine named, nothing here changes.

A session is an `hc` terminal either way, so the machine only changes whose core
runs it. `hc` on this computer talks to the core of every machine added to it:

| | Here | With a machine named |
|---|---|---|
| A session or a loop is made by | `hc run` | `hc run --on <machine>`, answering `<machine>/t7` |
| Its working directory | the repo's directory here | the same directory in the workspace there |
| Its name and labels (Names; In the app) | `<name>`, `oxc0.space`, `oxc0.role`, `herdr.space`, `herdr.tab` | the same, written on the machine's core |
| It is found by | `hc ls --label …` | the same: this computer's `hc ls` lists the machine's terminals under `<machine>/`, and `hc ls` there lists them bare |
| The window calls its space and tab | `oxc0-<name>` | `<machine>/oxc0-<name>` |

### The setting

One file in this checkout, `herdr/machine.local.conf`, that git ignores and each
computer has by itself, as `mise.local.toml`. It holds one line: the machine as
`hc machine ls` names it, and the workspace's absolute path there.

```
# the machine the sessions run on, and where the workspace is on it
vm-dev-01  /home/ops/git/github/0xc0-homelab/workspace
```

It is a file, and not a variable, because the desktop app's mod runs the scripts
with the login environment alone (The picker in the app) and the TUI's plugin
with whatever started its server: only a file reaches them all. A file that
exists and cannot be read as that one line ends every command with a message: a
session meant for the machine is never started here instead. Without the file,
or on the machine itself, where it is not there, nothing here is different.
Removing it is the way back.

### Adding the machine

On this computer, once:

```sh
hc machine add vm-dev-01 --install --name vm-dev-01
hc machine ls
```

`--install` copies `hc` there when it has none. `hc machine ls` says `connected`
for it. What must be on the machine, once: the workspace at the path of the
file, with `./bootstrap.sh` run from it (it clones every repo, installs the tools
and the plugins, and prepares each repo for its sessions); Codex signed in,
with `codex login`, since a session needs its own sign-in and no
credential is copied from here; and `gh` signed in, which the autopilot's reads
of the board need. The machine's copy of `herdr/` is the one its loops run and
restart on (Autopilot, above): a pull of `main` there is how a change to it
arrives.

### What the commands do

With the file in place, the app's picker, the TUI's plugin and the two scripts
behind them act on the machine:

- `bin/open-session <dir>` finds the repo's session by its name, on the machine
  first, and focuses it in the window; else it starts it there, in the repo's
  directory there, as `hc run --on <machine> …`, then names its space and tab in
  the window by the machine's ids, `<machine>/oxc0-<name>`, and focuses it. A
  session found running on this computer, started before the file was
  there, is focused too, not started twice; none is moved.
- `bin/autopilot start`, `toggle` and `state` look for the repo's loop on the
  machine and here, and `start` puts a loop there as `hc run --on <machine> … env
  OXC0_HERDR_FRONTEND=app <workspace there>/herdr/bin/autopilot run <repo
  there>`. The loop is the machine's own script on its own core, with the core
  alone (Which front end), so it goes on when this computer is off; the sessions
  it starts have the labels of any other, `herdr.space` and `herdr.tab` among
  them, and the window here shows them as soon as it is open. `run` is not run
  from here: it says where it runs and the line that prints a round there,
  `hc exec --on <machine> '<workspace there>/herdr/bin/autopilot run <repo there>
  --dry-run --frontend app'`. `prepare` stays local: it is what `bootstrap.sh`
  runs on each computer.
- The front end is always the app's, whatever started the script, the TUI's
  plugin popups included. `--frontend tui`, or `OXC0_HERDR_FRONTEND=tui`, ends
  with a message that names the file.

Each command first asks `hc machine ls`, and says plainly when the machine does
not answer: `vm-dev-01 does not answer (unreachable: …); nothing was started`,
with `needs_login` or `connecting` as it says it, or that `hc` here does not have
a machine of that name. A machine lost between that and `hc run` is the error
`hc run` gives. In both, nothing is started here in its place, and `autopilot
state` never says `off` for a loop it could not look for.

### What the window shows

The window keeps each machine's spaces apart from this computer's (`herdr-app
ls` gives each space its `machine`, and its id and its tabs' ids start with the
machine's name). A session opened by a script here is named at once, as it is on
this computer. A session a loop on the machine starts has no window to name it
there, so its tab shows as a number, and its space as its folder's name, until
a `state`, `start` or `toggle` on that repo, the picker's own among them, names
them as Names says: only those that still have the window's default name, so a
tab or a space the operator renamed keeps its name. When `herdr-app` is not
installed or the window is not open, `open-session` still starts the session
and says so, with the `hc attach <machine>/<terminal>` that takes it over in
the terminal you are in.

### What does not work there

- The TUI cannot show a machine's terminal: it is the other product, with no
  view of the core's terminals (Which front end). With the file in place its
  plugin starts and finds the sessions on the machine all the same, and says
  that the window was not there; the session is then seen with `hc attach`, or
  in the app's window.
- The picker lists the repos cloned here, not those that only the machine has.
- The file viewer, `bin/merge-current` and `bin/skill-usage` stay on this
  computer: they read this checkout, its transcripts and `gh`.
- A session on the machine reads the machine's files: its `mise`, its
  `codex`, its skills and its sign-in. Nothing of this computer's paths reaches
  it.
- Moving a session that runs here to the machine, and `herdr --remote`, which
  works with none of this, are not done.

### Checked

On 2026-12-06 with `hc` 0.1.21 on both ends, `herdr-app` 0.1.16 here and Python
3.13 on the machine, from this change's own checkout, whose `herdr/` files were
copied to the machine's checkout for the trial and put back, with throw-away
names:

- `hc run --on` answers `vm-dev-01/tN`; `hc ls --label …`, `hc get`, `hc read`,
  `hc kill`, `hc wait` and `hc rm` take that address from here; the terminal
  has the repo's directory there as its working directory and the machine's own
  `PATH`, with its `mise` and `claude`.
- A terminal with `herdr.space` and `herdr.tab` labels made on the machine
  appears in the window as the space and tab `vm-dev-01/<label>`, whether this
  computer's `hc run --on` or the machine's own `hc run` made it, and
  `space.rename`, `tab.rename` and `agent.focus` take those ids and the
  address. The tab goes when its terminal ends.
- `open-session` opened it, named its space and tab, and focused it; run again
  it focused it and started no other. `autopilot start` put a loop on the
  machine, `state` said `on`, a second `start` said it was on, `toggle` ended it
  and `state` said `off`, and the loop's tab was named `autopilot`. A terminal
  the machine's `hc` made, as its loop would, showed as the tab `2`, and the
  next `state` named it.
- The loop's own code ran on the machine with the core alone and no `herdr-app`:
  `bin/autopilot --self-test`, `state` and `open-session --dry-run` there, and
  `start` ran the real `run`, which went as far as cloning a repo that does not
  exist. Claude Code is not signed in there yet, so a session ran a shell in its
  place: it is the one thing not seen.
- A name that `hc machine ls` does not have ended `autopilot state`, `start`,
  `toggle` and `open-session` with the message above, and started nothing here.

What no trial could do is switch the machine off: the answers of a machine that is
`unreachable`, `needs_login` or `connecting`, and `hc run`'s error when it is lost,
are stand-ins of the documented shape (`hc schema`, `MachineView`).

## Models

Codex uses the operator's configured model. A board item with Low, Medium
or High effort sets `model_reasoning_effort` for that worker only. Opus,
Sonnet and Haiku apply only to the Claude backend, which keeps the repo's
`.claude/settings.json` defaults and per-issue overrides.

## Names

A repo's name is its own as Herdr takes an agent's (`[a-z][a-z0-9_-]`): dots
to dashes, a leading dot dropped. An issue's session adds the issue's number.
The orchestrator finds sessions by their Herdr names.

| Directory | Repo's workspace and session | An issue's session |
|---|---|---|
| the workspace | `orchestrator` | |
| `.github` | `github` | `github-61` |
| `offby1.cc` | `offby1-cc` | `offby1-cc-27` |
| `artistlabco.com` | `artistlabco-com` | `artistlabco-com-5` |
| any other repo | its name | `gitops-19` |

On a machine (Sessions on another machine) they are the same: `hc ls --all --json`
and `hc read <name>` there find them as they do here, and from this computer a
session on it is `<machine>/<name>`.

## File viewer

[`herdr-file-viewer`](https://github.com/smarzban/herdr-file-viewer) (MIT) is
a git-aware, read-only viewer in a Herdr pane: a keyboard-driven TUI over a
repo's files, their diffs and their rendered Markdown, beside the session
that works on them. Two of its actions are bound below: one splits the
current pane (pressed again, it focuses or closes the viewer), the other
opens it in its own tab.

It is not ours, so it stays pinned. `bootstrap.sh` installs it at the tag
its `file_viewer_ref` holds, the only place the version is written:

```sh
herdr plugin install smarzban/herdr-file-viewer --ref "$file_viewer_ref" --yes
```

It runs only when `herdr plugin list` does not show the plugin at that tag,
so a second run changes nothing. Herdr never updates a plugin by itself.
From Herdr 0.9.4, `herdr plugin update` does, on request only, at the ref
recorded when the plugin was installed. For the file viewer that is the tag
in `file_viewer_ref`: the command fetches it again and, if it now holds
another commit than the installed one, installs that commit and runs the
build step again; otherwise it says the plugin is up to date. It takes no
`--ref`, so it cannot move the plugin to another tag, and fetching the same
tag a second time is the case workspace#157 is about (Supply chain, below).
It never updates a linked plugin, so it does not touch `0xc0-workspace`.
To bump the file viewer, change `file_viewer_ref` in its own commit,
`chore(herdr): bump herdr-file-viewer to X.Y.Z`, and run `./bootstrap.sh`
on each machine: installing again with another `--ref` changes the version.

The viewer runs `glow` for Markdown, `delta` for diffs and `bat` for source,
from `PATH`, handing them the file on stdin, and shows plain text without
them. They come from the workspace's `mise.toml`, pinned and locked like
every tool, and `bootstrap.sh` runs `mise install` so they are there. They
resolve through mise's shims (`~/.local/share/mise/shims`), which the shell
that starts Herdr has in its `PATH` once it runs `mise activate`. They bump
as any tool does: `chore(mise): bump glow to X.Y.Z`, then `mise lock`.

Supply chain: Herdr runs the plugin's build step on install,
`scripts/fetch-or-build.sh`, which downloads a prebuilt binary from the
plugin's GitHub release and checks it against the `SHA256SUMS` of that same
release. When no binary exists for the machine, it builds from source with
`cargo build --release`. The pin fixes the version, but not what the tag
holds: it does not protect against a tag that is published again, which
would bring a new binary and its new checksums together (workspace#157).

## Skill usage

This transcript report covers Claude Code only. For Codex use the Skills and
Reviews lines in the issue report.

`bin/skill-usage [--since <days>] [--repo <name>]` prints which skills and
subagents the workspace's Claude Code sessions used, by repo and by issue
session, so the org can see what its harness really uses and whether a change
to it had an effect (workspace#275, agent-config#96). It reads the
transcripts Claude Code keeps under `~/.claude/projects/` (or
`$CLAUDE_CONFIG_DIR/projects/`): the orchestrator's, each repo's and each
issue session's, with their subagents' files, written in the last `--since`
days (7 by default). `--repo` limits it to one repo, named as in Names
(`orchestrator` for the workspace's own session). It reads those files and
nothing else, makes no network request and writes no file; it needs `python3`
and its standard library alone.

For each repo it prints:

- the skills loaded with the Skill tool, and how many sessions loaded each;
- the slash commands the sessions ran, counted once per session;
- the subagent types started, with their counts;
- for each plugin the repo's `.claude/settings.json` enables, how many of the
  repo's sessions loaded at least one of its skills, 0 included;
- one line per issue session, `<repo>-<n>`, with its skills and its subagents.

A subagent's skills count for the session that started it. Output is counts
and names only: a name that is not a plain identifier prints as `(unnamed)`,
and no text of a prompt, a message or a tool's result is ever printed. A line
of a transcript that does not parse is skipped and counted in the last line.

```
$ bin/skill-usage --since 2        (trimmed)
skill-usage: the last 2 days
read 138 sessions and 438 subagent transcripts

orchestrator: 2 sessions
  skills loaded, by sessions
       1  0xc0:orchestrate
       1  claude-api
  slash commands, by sessions
       1  /clear
  subagents started
      21  general-purpose
       1  Explore
  enabled plugins, sessions that loaded one of their skills
       1  0xc0 (of 2)
       0  claude-md-management (of 2)

gitops: 26 sessions
  skills loaded, by sessions
    none
  slash commands, by sessions
      26  /0xc0:work-issue
  subagents started
       1  agent-skills:code-reviewer
       1  web-fetch
  enabled plugins, sessions that loaded one of their skills
       0  0xc0 (of 26)
  issue sessions
    gitops-493: skills none; subagents web-fetch
    gitops-562: skills none; subagents agent-skills:code-reviewer, agent-skills:test-engineer

skipped 0 lines that did not parse
```

What it cannot see:

- what a plugin or a hook puts in a session when it starts, a skill's text or
  the board among them: the session has it without calling the Skill tool, so
  it counts as not loaded. A skill a session started as a slash command shows
  as a command, and not as a skill of its plugin;
- sessions run on another machine, and transcripts Claude Code has already
  removed;
- whether a session followed the skill it loaded.

## Merging a pull request

`bin/merge-current <repo> <number> --subject "<subject>" --body-file <file>
[--current] [--watch] [--ready] [--dry-run]` merges one pull request of the
org once its checks are green, as it is: it does not take the default branch
in (workspace#277, workspace#280). It is what the orchestrator runs to merge
several pull requests of a repo one after another, once per pull request, in
the order it wants, stopping at the first status that is not 0. `<repo>` is a
repo's name (`matchmark`): the org is always `0xc0-labs`. The subject and the
body are the squash commit's: the subject has 72 characters at most and ends
with ` (#<number>)`, and the body is read from the file.

The default is the pull request as it is, because taking the default branch
in before every merge cost each pull request one more CI pass, ten to twenty
minutes, one after another (operator decision, 2026-11-22; workspace#280).
The orchestrator judges instead: it adds `--current` when the pull request
changes a shared interface, or when the default branch changed one it uses.
After the merge, `--watch` follows the default branch's own `ci` run.

Until the pull request is merged, it:

1. looks at what the default branch has that the head lacks and prints it as
   information, the count of code files and the first names, or that nothing
   is missing. A file under `docs/` or `spec/`, or ending in `.md`, is not
   code. It does not update the branch. If GitHub reports the pull request as
   conflicting, it stops with status 2: the pull request needs a session. A
   conflict GitHub has not computed yet is waited for, two minutes at most.
   With `--current` it runs `gh pr update-branch` instead when code is
   missing, and a conflict there is status 2;
2. waits until the head is green, every 20 seconds for up to 90 minutes, and
   stops at the first red one, naming it. Green is both of: the head's checks
   (at least one, none failed or cancelled, none pending) and its workflow
   runs (at least one run of the head's sha, every run completed, the newest
   run of each workflow not failed, cancelled or timed out: a re-run
   supersedes the failed one; skipped and neutral are fine). Checks alone are
   read too early: a job that waits for another has no check until it is
   queued, and a pull request marked ready starts its workflows again on the
   same head while the previous results are still listed as passed;
3. with `--ready`, marks a draft ready once it is green, waits up to two
   minutes for a workflow run that did not exist before (a repo's image jobs
   start when a pull request becomes ready), and waits until it is green
   again. Without `--ready` a draft is refused;
4. looks again at the head, and starts over if it moved (five rounds at most),
   and again for a conflict (status 2); else it squash merges with the head it
   checked (`--match-head-commit`) and confirms with `gh pr view` that the
   state is `MERGED`. Code landing on the default branch while it waited
   starts no round. With `--current` it also looks again for that code, and
   starts over if there is any. A refused merge, such as "Base branch was
   modified", is tried again in the next round; a repo whose ruleset requires
   the branch to be up to date refuses every round as it is, and wants
   `--current`.

After the merge it prints the merge commit whose `ci` run on the default
branch is the one to look at. With `--watch` it waits for that run instead:
the workflow run named `ci` on the default branch for the merge commit,
polling every 30 seconds. A run that completes with success (skipped and
neutral count) ends with status 0. A run that fails, is cancelled or times
out ends with status 4 and the names of its failed jobs.
If no such run appears in ten minutes, because the repo has none, it says so
in a line and ends with status 0. A run that has not finished in 90 minutes is
status 1.

A repo whose default branch has a merge queue is not merged here: the queue is
the gate, and the command says so and stops before it changes anything.

| Status | Meaning |
|---|---|
| 0 | merged (already merged counts), or the dry run printed its steps; with `--watch`, the `ci` run passed or none appeared in ten minutes |
| 1 | refused (subject, draft, not open, a base other than the default branch, bad arguments), a red check or run, a timeout or a failed `gh` call |
| 2 | the pull request conflicts with the default branch, or with `--current` the default branch cannot be taken in: it needs a session |
| 3 | the default branch has a merge queue |
| 4 | merged, and with `--watch` the `ci` run of the merge commit failed: the default branch is red |

Every line it prints starts with the UTC time. `--dry-run` runs the refusals
above and then prints the mode it would use and each step it would take, with
the state it finds now: what the head lacks, whether it would update the
branch, the checks and the workflow runs, whether it would mark the pull
request ready, whether it would merge, and what it would do after. It changes
nothing, and a red check or run, or a conflict, is a line in it, not a status.
It needs `python3` and its standard library alone, and `gh`, taken from `PATH`
or else from mise.

```
$ bin/merge-current matchmark 224 --subject "fix(api): start an attempt only from a project member's comment (#224)" --body-file body.md --dry-run
17:28:34 matchmark#224: mode as it is (the default): merges the head without taking main in
17:28:34 matchmark#224: the head holds every code change of main: would not update it
17:28:35 matchmark#224: checks now: pending (5 pass, 1 pending): check / check: pending
17:28:35 matchmark#224: workflow runs now: pending (4 runs): ci: in_progress
17:28:35 matchmark#224: would wait until both are green, every 20 seconds for up to 90 minutes
17:28:35 matchmark#224: would look again at the head and for a conflict, then squash merge it with the subject "fix(api): start an attempt only from a project member's comment (#224)" and the body of body.md, whatever code main gets meanwhile
17:28:35 matchmark#224: then would print the merge commit whose ci run on main is the one to look at

$ bin/merge-current matchmark 224 --subject "fix(api): start an attempt only from a project member's comment (#224)" --body-file body.md --current --watch --dry-run
17:28:38 matchmark#224: mode --current: takes main in when the head lacks code, and looks again for code before merging
17:28:38 matchmark#224: the head holds every code change of main: would not update it
17:28:40 matchmark#224: checks now: pending (5 pass, 1 pending): check / check: pending
17:28:40 matchmark#224: workflow runs now: pending (4 runs): ci: in_progress
17:28:40 matchmark#224: would wait until both are green, every 20 seconds for up to 90 minutes
17:28:40 matchmark#224: would look again for code on main, then squash merge it with the subject "fix(api): start an attempt only from a project member's comment (#224)" and the body of body.md
17:28:40 matchmark#224: then would wait for the ci run of the merge commit on main, every 30 seconds: 10 minutes for it to appear (then exit 0), exit 4 naming the failed jobs if it fails

$ bin/merge-current gitops 591 --subject "chore(actions-runners): stop the runners before retiring them (#591)" --body-file body.md --dry-run
17:28:41 gitops#591: main has a merge queue: the queue is the gate there, and nothing is done here
(exit status 3)
```

## Setting it up, once per machine

`bootstrap.sh` sets up each Herdr front end that is installed, and says which
it skipped. With the TUI (`herdr` in `PATH`) it links the plugin in place, so a
change here reaches Herdr with no reinstall, and installs the file viewer. With
the desktop app (`herdr-app` in `PATH`) it links the mod into
`~/.config/herdr-app/mods/` (The picker in the app, above): a link that already
leads here stays, anything else it finds at that path it refuses to replace and
fails, and so it does when the app's `mods/` folder is not there yet, since the
app has to start once to make it. It fails too when neither front end is
installed. It writes no `keys.json`, `settings.json` or layout of either. It
also installs the renderers the file viewer needs (File viewer, above). It has
mise trust every config under
`~/git/github/0xc0-homelab/`, so a new worktree's `mise.toml` asks for no
`mise trust`, creates `.worktrees/`, and runs `bin/autopilot prepare` for
every org repo and for the workspace. See Codex above for trust and sign-in.

It also leaves the machine able to install the org's private packages
(`.github`'s README, Shared packages, step 5): it keeps any
`//npm.pkg.github.com/:_authToken=` line `~/.npmrc` already holds, and
changes nothing in the file. With none, it writes nothing and prints how to
add a read-only token: a classic token with only `read:packages`, entered
with `read -s` and written into `~/.npmrc` (mode 600). It never reads,
prints or stores the token, and gh's token is not used for installs.

The keys go in your own Herdr `config.toml` (`prefix+a`, `prefix+shift+a`,
`prefix+f` and `prefix+shift+f` are free in the defaults), then
`prefix+shift+r` reloads it:

```toml
[[keys.command]]
key = "prefix+a"
type = "plugin_action"
command = "0xc0-workspace.open-session"
description = "Open a repo session"

[[keys.command]]
key = "prefix+shift+a"
type = "plugin_action"
command = "0xc0-workspace.autopilot"
description = "Turn a repo's autopilot on or off"

[[keys.command]]
key = "prefix+f"
type = "plugin_action"
command = "herdr-file-viewer.open-file-viewer"
description = "Open the file viewer beside this pane"

[[keys.command]]
key = "prefix+shift+f"
type = "plugin_action"
command = "herdr-file-viewer.open-file-viewer-tab"
description = "Open the file viewer in its own tab"
```

The desktop app's one key is a line in the `global` section of its own
`keys.json`, which the operator edits: The picker in the app, above, has it.

## Upgrading Herdr

Herdr is the operator's own install, not the workspace's: a Homebrew one on
the operator's machine. Four steps, and only the third ends anything:

1. The binary first, with whatever installed it: `brew upgrade herdr`
   (Herdr's own `herdr update` is disabled for a Homebrew install). No
   session ends. The server that is running keeps the version it started
   with, and the new binary's commands talk to it while both speak the same
   protocol version. When they do not, a command that talks to the server
   fails with `protocol_mismatch` until step 3.
2. Check what can be checked then, touching nothing: `herdr --version`;
   `herdr status`, which shows both versions and whether the server's
   protocol is compatible with the client's; `herdr plugin list`, which
   still lists `0xc0-workspace` and the file viewer at its tag;
   `bin/autopilot --self-test`; `bin/open-session <dir> --dry-run`; and
   `bin/autopilot state <repo>`.
3. The server runs the new version only once it is started again.
   `herdr server stop` stops it, and that ends every pane's process: the
   orchestrator, every repo session and every autopilot. So it is done when
   nothing is working, never in passing, from a terminal outside Herdr.
   Running `herdr` starts it again.
4. Afterwards, `herdr plugin list` again, and `bin/autopilot start <repo>`
   for each repo whose autopilot was on: it does not come back by itself.
   Herdr restores the workspaces and their tabs, not their processes, so an
   autopilot's tab may be there with no loop in it; `start` replaces it
   (Autopilot, above).

## Files

```
herdr-plugin.toml         the TUI's actions and their popups
autopilot.conf            each repo's slots
machine.local.conf        not in git: the machine the sessions run on and the
                          workspace's path there, when one is named (Sessions
                          on another machine)
bin/open-picker           an action: opens a popup
bin/pick                  the TUI's popups: the workspace and every repo cloned
                          in it; with --list, the list they show, for the app's
                          mod to read
bin/open-session          opens or focuses one directory's session, in the
                          front end in use
bin/autopilot             the autopilot: its loop, and starting or toggling it
bin/skill-usage           which skills and subagents the sessions used, from their
                          transcripts (Skill usage)
bin/merge-current         merges one pull request once its checks are green, as
                          it is or on the current default branch, and can watch
                          the default branch's ci run (Merging a pull request)
lib/frontend/__init__.py  what the two scripts ask of Herdr, the rule that
                          picks the front end, and the loading of the backend
                          that does it
lib/frontend/tui.py       the backend for Herdr's terminal app: every call to
                          the `herdr` binary the two scripts make
lib/frontend/app.py       the backend for Herdr's desktop app: every call to
                          `hc` and `herdr-app` the two scripts make
mods/0xc0-workspace/      the app's mod, linked into its folder by
                          bootstrap.sh: main.js and mod.json, one popup with
                          both keys (The picker in the app)
```

The two scripts never run `herdr`, `hc` or `herdr-app`: they ask
`lib/frontend/`, in terms of spaces, tabs and sessions, and its backend
translates them: `tui` into `herdr`'s workspaces, tabs and agents, `app` into
the core's terminals and the window's spaces and tabs. Both scripts take the
backend by the rule in Opening a session by hand, and each backend has every
operation they use. Asking a backend for an operation it lacks fails with a
message.

`bin/open-session <dir> --dry-run`, with either `--frontend`, prints what it
would do, touching nothing, and so does `bin/autopilot run <repo> --dry-run`.
`bin/autopilot --self-test` checks the rule, where the app's core socket is
looked for and whether it answers (on a temporary socket), the app backend
reading the answers of `hc` and `herdr-app`, and the autopilot's flow of
`start`, `toggle` and `state` over stand-in backends, with no Herdr running; a
round's choice of which sessions to close (a session at rest with its issue
closed, open or unreadable, one working, one with its last line) and the
board read it rests on, with and without the `Model` and `Effort` fields; how
a session starts with a model only, an effort only, both or neither (its
settings file and the log line); it also says what each backend has. Of those answers, the rows of `hc ls`, the
answers of `hc run`, `hc rm`, `hc wait` and `hc read` (`{"complete": true,
"how": "stitched", "text": …}`), the fields of `hc get` (including
`foreground`, a running loop's too, 0xc0-labs/workspace#235) and `herdr-app
do`'s `{"ok": true}` were recorded from the real programs
(0xc0-labs/workspace#226, #231); the last line of a session is found in a
recorded answer of `hc read`. The others are stand-ins of the documented
shape, from `hc schema` and each command's help: the `hc get` of a session or
a loop left as a shell, which takes restarting the core, the answer of `hc
kill`, which the backend does not read, the window's list of commands and the
errors. It also checks that a failed `hc get` or `hc read` says only its JSON
`error` or its exit status, and that a live loop's terminal is `on` with the
loop, `env` or nothing in front and `dead` with anything else. It checks the
app's front end where `herdr-app` is not installed (what it needs, the
window that does not answer, the rule that takes the core alone) and, with a
temporary `machine.local.conf` that is never the operator's, the setting and
where a path is on the machine, the rule that picks the front end, the commands
of the backend on the machine, `open-session`'s directory and the loop's command
there, and a machine that does not answer; of those, the answers of `hc machine
ls` with the machine connected, of `hc ls` and `hc run --on`, and of `herdr-app
ls` for a machine's space were recorded on 2026-12-06 (workspace#350), and a
machine that is not connected and `hc run`'s error when it is lost are
stand-ins of the documented shape. Both scripts
need `python3`, from the OS: they are written in it, with its standard library
alone. The autopilot runs `gh` through mise, from the workspace's `mise.toml`.
