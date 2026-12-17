"""Codex launches shared by both Herdr front ends and the standalone CLI."""
import json
import os
import sys
from pathlib import Path

# Nested repos and linked worktrees must discover the same workspace layer.
CONFIG = ['-c', 'project_root_markers=["herdr/autopilot.conf"]',
          '-c', 'project_doc_max_bytes=131072']


def command(workspace, directory, args):
    # Herdr Core inherits mise, but not the tools activated by an interactive shell.
    return ["mise", "exec", "-C", str(workspace), "--", "codex", "-C", str(directory), *args]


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
    args = [*CONFIG, "--sandbox", "workspace-write", "--ask-for-approval", "on-request"]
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
