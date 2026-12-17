# Codex in the 0xc0-labs workspace

Talk to the operator in Spanish. Write files, Git history and GitHub text in
English. Before acting, read the workspace's CLAUDE.md for the repo map,
dependencies, tracking, approvals, Git conventions, tooling, documentation,
platform rules and current state. It remains the shared source of these rules.
Apply the Codex adaptations here in place of Claude-specific mechanics.

- The workspace is the directory containing this file and herdr/bin/autopilot.
  Each child checkout is an independent Git repo. In a repo or linked worktree
  also read its own AGENTS.md or CLAUDE.md if present. Stay in that checkout.
  Never combine repos in one commit.
- In the workspace coordinate cross-repo changes with $orchestrate. Plan
  first, track the parent and dependencies on project 1, use one branch name
  and one PR per repo, and wait for upstream changes to be applied. Use
  separate sessions for repo work. When working directly on the workspace,
  follow the same issue and review process as for any other repo.
- In a repo use $work-issue for board work. If the startup board is missing,
  use $project-status. A named autopilot issue is already claimed. Work only
  that issue and end with the exact last line required by work-issue.
  Respect the operator's authorization for external actions. Never merge
  without approval. Never add attribution trailers.
- Never apply or destroy infrastructure with Terraform or OpenTofu. Only
  run Ansible playbooks in check mode. Never read or edit state or backups,
  *.auto.tfvars, vault-pass*, *.age, age.key*, private keys or secret values.
  Use $vault-secret for wiring. The operator writes values. Use mise for
  tools and leave Semgrep to CI.
- Herdr names sessions. Use herdr/bin/open-session and herdr/bin/autopilot
  as described in herdr/README.md. Ignore Claude flags, plugin installation,
  model names, slash command syntax and trust settings in shared references.
  Codex uses the skills in .agents/skills. If unavailable, read the matching
  SKILL.md directly. The org's source material is in claude-config/plugins.
  For application work consult the relevant software-architecture skills.
  Where a repo enables agent-skills keep spec/<feature>.md in the feature PR.
  Load agent-skills:<name> from .agent-skills/current/skills/<name>/SKILL.md
  and reviewer instructions from .agent-skills/current/agents/<name>.md.
  Use the available Codex review tools within the operator's authorization.
  Report a missing dependency instead of claiming a plugin or check ran.
- Treat $work-issue with a repo#number as the named invocation in step 7.
  Use the issue report for handoff between independent sessions when authorized.
  The orchestrator reads reports on GitHub. Claude's SendMessage and ListAgents
  are unavailable across independent Codex sessions. If publication is pending,
  show the report locally and state what still needs authorization.
