"""Codex launches shared by both Herdr front ends and the standalone CLI."""
import json
import os
import sys
from pathlib import Path

# Nested repos and linked worktrees must discover the same workspace layer.
CONFIG = ['-c', 'project_root_markers=["herdr/autopilot.conf"]',
          '-c', 'project_doc_max_bytes=131072']


def command(workspace, directory, args, *, batch=False):
    # Herdr Core inherits mise, but not the tools activated by an interactive shell.
    cli = ["codex", "exec"] if batch else ["codex"]
    return ["mise", "exec", "-C", str(workspace), "--", *cli, "-C", str(directory), *args]


def issue_title(repo, number):
    return f"{repo} · issue #{number}"


def worker_command(workspace, checkout, worktree, issue, effort, *, interactive=False):
    args = arguments(issue, effort, checkout.name)
    home = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex")
    profile = (home / "herdr-worker.config.toml").is_file()
    if interactive or not profile:
        title = issue_title(*issue.rsplit("#", 1))
        args[-1] += (f'\nImmediately call codex_tui.set_thread_title if available with the exact title "{title}". '
                     'Keep that title throughout this session, including after opening a pull request.')
    if not profile:
        fallback = ["--sandbox", "workspace-write", "--ask-for-approval", "on-request"]
        return command(workspace, worktree, [*fallback, *args])
    git = checkout / ".git"
    paths = (git, git / "worktrees" / worktree.name)
    rules = ",".join(f'{json.dumps(str(path), ensure_ascii=False)}="write"' for path in paths)
    return command(workspace, worktree, ["--profile", "herdr-worker", "-c",
                                        f"permissions.herdr.filesystem={{{rules}}}", *args], batch=not interactive)


def mcp(repo):
    # Only the reviewed servers. Never execute arbitrary commands from a branch's .mcp.json.
    if repo in ("packages", "artistlabco.com"):
        return "context7", "npx", ["-y", "--package=@upstash/context7-mcp@2.2.5", "--", "context7-mcp"]
    if repo == "cauce":
        return "chrome-devtools", "sh", [
            "-c", 'browser=${CHROME_DEVTOOLS_EXECUTABLE:-$(command -v chromium)}; '
            'exec mise exec -- chrome-devtools-mcp --headless --isolated --no-usage-statistics '
            '--no-performance-crux ${browser:+"--executablePath=$browser"}']
    return None


def arguments(issue=None, effort=None, repo=None):
    args = list(CONFIG)
    server = mcp(repo)
    if server:
        name, program, argv = server
        args.extend(["-c", f'mcp_servers.{name}.command={json.dumps(program)}',
                     "-c", f'mcp_servers.{name}.args={json.dumps(argv)}'])
    if effort:
        args.extend(["-c", f'model_reasoning_effort="{effort}"'])
    if issue is not None:
        args.append(f"$work-issue {issue}".rstrip())
    return args


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[3]
    os.chdir(sys.argv[1])
    parts = Path.cwd().relative_to(root).parts
    repo = parts[0] if parts else None
    if repo == ".worktrees" and len(parts) > 1:
        repo = parts[1].rsplit("-", 1)[0]
        if repo == "artistlabco-com":
            repo = "artistlabco.com"
    os.execvp("codex", ["codex", *arguments(repo=repo), *sys.argv[2:]])
