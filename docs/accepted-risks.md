# Accepted risks

Part of the closed design ([the index](design.md)): not reopened without an
explicit decision from the operator.


- Everything but the sandbox node runs on `pve-2` (operator decision,
  2026-11-25; workspace#285): its loss stops the estate until it returns or
  is restored from PBS onto `pve-1`, an RTO of hours, with `ct-base-01` first
  since it holds the OpenTofu state. That restore has to be tested and timed.
- `pve-1` alone has no quorum (operator decision, 2026-11-23; workspace#285,
  votes 2 and 1): it starts nothing and its configuration is read-only until
  `pve-2` returns.
- A guest on `pve-1` loses its egress while `pve-2` is down (operator decision,
  2026-11-25; workspace#285, no egress per node): the gateways and the SNAT are
  `pve-2`'s. `pve-1` itself is reached on its public SSH.
- Longhorn with two replicas (operator decision, 2026-11-25; workspace#285):
  while a node reboots, the volumes with a copy on it run on one copy until it
  is rebuilt.
- `pve-2`'s NVMe are worn (accepted on 2026-11-25; workspace#285): 73 % of
  their rated life used, and one has 23 media and data integrity errors. The
  system and the VM disks are on them, and RAID 1 survives one failing. The
  operator will ask Hetzner to replace it, in his words of 2026-11-24: «si lo
  pediré, pero más tarde/otro día, nosotros seguimos adelante».
- Grafana's alerts reach nobody until a contact point is chosen (accepted on
  2026-11-25; workspace#290): the sixteen rules are evaluated and listed in
  Grafana, but its notification policy has no destination, so a volume
  filling, a node not ready or a sealed Vault shows only to whoever opens
  Grafana. A contact point carries secrets, so it comes from Vault in a later
  change. What limits it is that Grafana's `Alerting` lists what fires. What
  ends it is the contact point: email through Resend, as the applications
  send, or a chat webhook, to be chosen.
- Grafana's admin login is a password generated into Vault at the operator's
  request (accepted on 2026-11-25; workspace#290), an exception to the
  operator writing every secret himself. He asked the orchestrator to create
  the secrets' paths empty for him to fill («créame tú los secretos vacíos pls
  y yo los relleno») and, for Grafana's, said: «el de grafana créalo tú mismo,
  admin password al azar que tú generes». The orchestrator generated it with
  `openssl rand` straight into Vault, and it was never shown. It is one local
  admin account, the fallback since 2026-11-26, when people began to sign in
  through Cloudflare Access ([platform](design/platform.md#access-for-operators)),
  with no second factor, whose value lives in Vault alone. What limits it is
  that Grafana is reached over WARP only, and that the secret, at
  `platform/grafana/admin`, is read by the `monitoring` role alone, apart from
  an admin's own login. What ends it is the operator writing a new value, which
  Vault Secrets Operator takes to Grafana by restarting it.
- Dependency on Cloudflare to get in, with Hetzner Rescue as the way out.
- One cluster holds shared services and applications, Vault included: they are
  separated by namespace and NetworkPolicy, not by zone.
- Vault is sealed after every restart until it is unsealed by hand; meanwhile
  applications get no new secrets. A site's Strapi keeps its integrations'
  keys only in memory, read from Vault, so a Strapi pod that starts in that
  window has none (operator decision, 2026-10-17; workspace#187, for Payload;
  restated for Strapi, 2026-10-21; workspace#203): the site's payments,
  video, community, mail and storage answer as not configured until the
  unseal, and come back on their own once Vault is unsealed. There is
  nothing to unseal automatically with, so it stays by hand.
- Inside the cluster Vault's API is plain HTTP, held in by NetworkPolicies,
  until Vault is meshed or serves TLS itself (workspace#349 leaves it out):
  tokens and secrets cross from Traefik to the pod unencrypted.
- The public tunnel's connectors run on the LB VMs: public traffic enters
  `platform`, never `mgmt`.
- The CI VMs reach the vm-access connectors over SSH, so a compromised CI VM
  reaches the admin way in. It already holds the keys that change the whole
  infrastructure.
- The WAF (CrowdSec) learns nothing and protects only what its rules know:
  virtual patching for known CVEs and IP reputation, not a model of each
  application's normal traffic.
- Longhorn's pods may egress anywhere: restricting it risks breaking storage
  silently, for little gain (operator decision, 2026-09-29, gitops#10).
- cert-manager and external-dns use OpenTofu's Cloudflare token, which can
  also change the tunnels, Zero Trust and Access: whoever reads its Secret in
  the cluster gets all of that (operator decision, 2026-09-29). One token
  serves both, in Vault (`platform/shared/cloudflare`); a DNS-only one was
  turned down (operator decision, 2026-09-30). It also administers R2, so
  whoever reads it can read and delete every application's files; a second
  token for R2 alone was turned down (operator decision, 2026-10-11;
  workspace#88).
- The applications' files in R2 have no copy outside Cloudflare: PBS does
  not see them, and a nightly copy to the Storage Box was turned down. A
  deleted bucket or object, by mistake or through the shared Cloudflare
  token, is lost (operator decision, 2026-10-12; workspace#89).
- Every secret lives in Vault and nowhere else (operator decision,
  2026-10-01). With the cluster or Vault down, no pipeline runs and no local
  script gets credentials until Vault is restored from PBS and unsealed (the
  runbook is in the `vault` repo's README). PBS's backup of the RKE2 servers is
  the only other copy.
- The control plane's metrics are reachable from the whole `platform` zone
  (operator decision, 2026-10-02; infrastructure#158): etcd's on 2381, plain
  HTTP and unauthenticated, and the scheduler's and controller manager's on
  10259 and 10257, behind the API's authorization. That includes the load
  balancers, whose cloudflared connectors face the internet. They expose
  telemetry, not data or control; narrowing them to the RKE2 VMs needs the
  transit matrix to name cluster VMs as sources.
- A portal on the public path (`websecure`) stays internal only by having no
  public record. Every internal service goes on the internal path instead,
  which the public tunnel cannot reach.
- A site's Strapi pods may reach HTTPS 443 on the public internet, except
  private, reserved and cluster ranges (operator decision, 2026-10-17;
  workspace#187, for Payload; restated for Strapi, 2026-10-21;
  workspace#203): a site picks its integrations in its admin, so no rule per
  provider is possible. Exfiltration is already open through Cloudflare's
  ranges, and internal services stay closed at the network layer. Strapi
  refuses an endpoint that is not HTTPS or that resolves to a private
  address.
- The controller of Matchmark's agentgateway reads the Secrets and
  ConfigMaps of every namespace (accepted on 2026-11-19: the operator was
  told and left it to the orchestrator; workspace#252): its chart cannot
  narrow its `ClusterRole`, so whoever compromises that pod reads every
  Secret of the cluster. What limits it is that the controller writes in
  `matchmark` alone, builds its configuration from that namespace alone, and
  takes no connection from outside it. The detail is in `gitops`'
  [`apps/matchmark/README.md`](https://github.com/0xc0-labs/gitops/blob/main/apps/matchmark/README.md#what-the-controller-can-reach).
- Temporal's panel in Matchmark has no login of its own, until Zitadel is
  deployed in Matchmark's phase 4 (accepted by the operator on 2026-11-20;
  workspace#260): Temporal ships with no authentication, and the cluster has
  no identity provider to log in against yet. Whoever reaches the panel sees
  every run with its input and its output, and can start, cancel or terminate
  one. What limits it is that the panel is reached over WARP only, which today
  is the admins alone, and that inside the cluster only the panel, the API,
  the worker and the Job that creates Temporal's namespace reach its
  frontend. What ends it is the panel logging in through Zitadel, which
  Temporal's UI supports (OIDC), with the server asking for a token. The
  detail is in `gitops`'
  [`apps/matchmark/README.md`](https://github.com/0xc0-labs/gitops/blob/main/apps/matchmark/README.md#temporal).
- The pod of Matchmark's factory worker holds the token of the operator's
  Claude subscription (accepted by the operator on 2026-11-20;
  workspace#260): the operator's own workspace runs on the Claude Agent SDK,
  paid by that subscription, and the SDK's process needs the token where it
  runs. Whoever gets into that pod, or reads its Secret, can spend the
  operator's plan from elsewhere until the token is revoked. What limits it is
  that the token can only make model requests and lasts one year; that
  nothing connects to the worker; that the agents it runs today have no
  tools, so an idea that tries to manipulate one has nothing to read the
  token with; and that the token is in Vault, at
  `apps/matchmark/claude-subscription`, and in that pod and, from phase 2, in
  the sandboxes' namespace too (see below). What ends an incident is the
  operator revoking the token and writing a new one in Vault. The detail is
  in `gitops`'
  [`apps/matchmark/README.md`](https://github.com/0xc0-labs/gitops/blob/main/apps/matchmark/README.md#the-factory-worker)
  and its
  [route](https://github.com/0xc0-labs/gitops/blob/main/apps/matchmark/README.md#the-subscription-route).
- The containers of `vm-rke2-06`, the sandbox node, run without an SELinux
  label (accepted by the operator on 2026-11-20; workspace#266, narrowed to
  that node alone on 2026-11-25; workspace#288): gVisor's `runsc`, which
  isolates the sandboxes Matchmark's coding agents run in, refuses a container
  that carries a label, and containerd labels all of a node's containers or
  none. Every pod of that node runs unlabelled, so SELinux would not hold a
  container that broke out of its runtime from the others' files there. What
  limits it is that nothing but the sandboxes and the per-node agents runs on
  that node, its taint keeping every other pod off, so the shared PostgreSQL,
  MariaDB, Vault and Plane, and every other node's containers, label as
  before; that a sandbox is disposable, with no volume on the node, which is
  left out of the backup; that the host stays Enforcing; and that the pods keep
  their Pod Security level, seccomp and dropped capabilities. What ends it is a
  runtime for the sandboxes that runs with labels. The detail is in
  `infrastructure`'s
  [README](https://github.com/0xc0-labs/infrastructure/blob/main/README.md#gvisor-on-the-sandbox-node),
  section "gVisor on the sandbox node".
- Nothing but Matchmark's own code stops its factory from merging a pull
  request in `matchmark-playground` (accepted by the operator on 2026-11-20;
  workspace#272): the factory acts on GitHub as an App, `matchmark-bot`, that
  can write contents, which it needs to create a branch and a commit; the
  repo is private, in a free organization, which cannot have a ruleset; and
  an App that can push can merge. What limits it is that the factory's port
  to the Git host has no operation that merges, approves or force-pushes, and
  its adapter sends a fixed list of requests; that the App has no `workflows`
  permission, so GitHub refuses its pushes to `.github/workflows`; and that
  nothing of value lives in that repo. What the operator accepted is that
  repo alone: the App must be installed on the repos it works on and no
  others, selected one by one, never on all of the organization's, and
  before the factory works in any other repo, a lock that GitHub itself
  enforces must exist. What ends it is that lock. The detail is in
  `matchmark`'s
  [`docs/factory/git-host.md`](https://github.com/0xc0-labs/matchmark/blob/main/docs/factory/git-host.md#it-opens-pull-requests-and-never-merges),
  section "It opens pull requests and never merges".
- A sandbox of Matchmark's coding agent holds the token of the operator's
  Claude subscription (accepted by the operator on 2026-11-20;
  workspace#272): in the operator's workspace the coding agent is the Claude
  Agent SDK, paid by that subscription, and it runs inside the sandbox, so
  the token is where the agent's own commands run. Vault delivers it to the
  sandboxes' namespace, `matchmark-sandboxes`, which reads that one path and
  nothing else (vault#95, applied on 2026-11-20). A coding agent that is
  manipulated by what it reads could read the token. What limits it is that
  the commands the agent runs do not inherit the token (the runner sets
  `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1`), which lowers the risk and does not
  remove it; that the sandbox's network reaches Matchmark's gateway and a
  proxy with a fixed list of hosts, and nothing else, DNS included; that the
  worker looks for the token in the change before it pushes anything; and
  that the token can only make model requests. What ends an incident is the
  operator revoking the token and writing a new one in Vault. The detail is
  in `matchmark`'s
  [`docs/architecture/sandbox.md`](https://github.com/0xc0-labs/matchmark/blob/main/docs/architecture/sandbox.md#what-the-sandbox-holds),
  section "What the sandbox holds".
- The bootstrap key of Cauce's staging Zitadel stays in the cluster as a Secret
  (accepted on 2026-12-04; workspace#332): the key belongs to a machine user
  that owns the instance, and Zitadel writes it to a Kubernetes Secret at its
  first start, so it is outside Vault ([secrets](design/secrets.md)). Whoever
  reads that Secret acts as the owner of the instance, which can make and
  remove organizations, users and keys. What limits it is that the Secret is
  mounted by the application's setup Job alone and by no pod that faces the
  Internet; that the provider has no public name and its console is reached
  over WARP only ([network](design/network.md)); and that the key expires on
  2027-12-04, after which the setup step fails to sign rather than keep
  working. What ends it is the setup step making a narrower
  credential and the key being rotated or removed. The detail is in `gitops`'
  [`apps/cauce/README.md`](https://github.com/0xc0-labs/gitops/blob/main/apps/cauce/README.md#the-first-instance),
  section "The first instance".
- The login client of Cauce's identity provider has a wide reach, and the
  broker's pod holds its key (recorded on 2026-12-07; workspace#365): the
  service user `cauce-login` holds `IAM_LOGIN_CLIENT`, the role Cauce's server
  needs to sign a person in, and that role can write users and their
  credentials and add members of the instance and of organizations. On
  staging its key added a key to the bootstrap machine user, an owner of the
  instance (cauce#244), and it can probably name an owner. The identity broker
  holds the key alone (decided by the operator, 2026-12-06): it offers the API
  one narrow route per method and acts only on a human of an organization other
  than the instance's own who holds no role of the instance, which it reads
  from the provider at each call; the API's pod holds no login key and refuses
  to start with one. What remains is whoever takes the broker's pod: they hold
  the key and its reach, an instance owner's included. What limits it is that
  the broker has no route and no public name, and that the NetworkPolicy and
  Linkerd's authorization admit the API alone (gitops#1001). Narrowing the role
  in the provider is discarded: it would carry the table of every role in
  `gitops`, compared with each upgrade. The detail is in Cauce's
  [`docs/design/identity.md`](https://github.com/0xc0-labs/cauce/blob/main/docs/design/identity.md#46-the-login-clients-credential),
  section 4.6, "The login client's credential".
- A library with a known timing side channel signs in Cauce's identity setup
  (accepted on 2026-12-04; workspace#332): the advisory
  [RUSTSEC-2023-0071](https://rustsec.org/advisories/RUSTSEC-2023-0071.html),
  a timing side channel in the `rsa` crate's private-key operations with no
  fixed release, reaches Cauce's API through the library it reads and writes
  tokens with. Until now the API only verified signatures, which the advisory
  does not concern; its identity setup step now signs one assertion per run
  with the provider's bootstrap key. An observer able to make that step sign
  many inputs and time each could learn the key. What limits it is that the
  step is a Job that runs for seconds, listens on nothing, and signs a single
  assertion per run with a key it already holds, so nobody can ask it to sign
  or time it from outside. What ends it is a release of the library that fixes
  the advisory, or a signer of constant time in its place. The key and the Job
  that mounts it are in `gitops`'
  [`apps/cauce/README.md`](https://github.com/0xc0-labs/gitops/blob/main/apps/cauce/README.md#the-first-instance),
  section "The first instance".
- A streak at four keeps a person out of Cauce even with the right password
  (recorded on 2026-12-07; cauce#307): the fifth attempt is refused
  `429 too_many_attempts` for up to a day, with no lock at the provider to tell
  why. The person's own wrong passwords cost it, or whoever knows their email:
  a denial of sign-in for up to a day, as the lock was, that never reaches the
  provider. What ends it is a completed reset, an unlock from Cauce's users
  screen (cauce#412, cauce#416), which shows the person as «Bloqueado», or the
  end of the window. The detail is in Cauce's
  [`docs/design/identity.md`](https://github.com/0xc0-labs/cauce/blob/main/docs/design/identity.md#44-the-throttle),
  section 4.4, "What the streak leaves".
- A password sent to Cauce's identity provider by anything but Cauce is not in
  the streak (recorded on 2026-12-07; cauce#307): the provider's own login
  page, its console or its API feed the provider's count and not Cauce's. The
  design names no end for it. The detail is in Cauce's
  [`docs/design/identity.md`](https://github.com/0xc0-labs/cauce/blob/main/docs/design/identity.md#44-the-throttle),
  section 4.4, "What the streak leaves".
- A right password clears the whole streak, the strikes of requests still in
  flight included (recorded on 2026-12-07; cauce#307): someone who fires wrong
  passwords at the very moment of the person's own sign-in can leave the
  provider's count up to three above Cauce's, for the milliseconds between the
  provider's answer and the clear. What limits it is that it is narrow: it needs
  the person's own sign-in at that moment. The design names no end for it. The
  detail is in Cauce's
  [`docs/design/identity.md`](https://github.com/0xc0-labs/cauce/blob/main/docs/design/identity.md#44-the-throttle),
  section 4.4, "What the streak leaves".
- Cauce's streak starts at zero at its release (recorded on 2026-12-07;
  cauce#307): a person whose wrong passwords the provider counted before it
  keeps them there. What ends it, for each person, is a right password, a reset
  or a password changed in «Mi cuenta», which zero both counts. The detail is in
  Cauce's
  [`docs/design/identity.md`](https://github.com/0xc0-labs/cauce/blob/main/docs/design/identity.md#44-the-throttle),
  section 4.4, "What the streak leaves".
- Two users of Cauce's staging have no second factor, and their passwords sit
  in Vault where the orchestrator's session reads them (accepted by the
  operator, 2026-12-07; workspace#360): an administrator of the staff
  organization and a person of the test organization «Pruebas del
  orquestador» sign in with a password alone, because `CAUCE_FORCE_MFA` is off
  in staging, so the orchestrator can look at the screens itself. The
  passwords are at `apps/cauce-staging/orchestrator`, generated straight into
  Vault by the orchestrator and never shown, an exception to the operator
  writing every secret (the operator's words: «tú mismo la escribes en
  vault, tienes acceso»), and readable from `vm-dev-01` with the token of the
  orchestrator's Vault session. Whoever holds that token, or the `ops` user of
  the VM, signs in to staging as the administrator, who runs its
  organizations, settings and demo, or reads the 12-hour session of either
  user that the [capture tool](../tools/cauce-staging-look/README.md) keeps in
  a profile directory. What limits it is that it is staging alone: `identity-setup`
  refuses the two users where the demo is off, so production never has them
  (cauce#372), and forced MFA stays on there (cauce#376); that staging holds
  the demo's data and nothing real; that the token is bound to `127.0.0.1`;
  and that the tool prints no password and keeps it in no file, argument or
  environment variable. What ends it is Cauce gaining a way to sign the
  orchestrator in without a password, after which the two users and the
  secret are removed.
- An organization's manager can tell that an email has an account elsewhere in
  Cauce (recorded on 2026-12-07; cauce#399): inviting such an email answers
  `409 invite_refused` instead of `201`, with a neutral text that does not say
  where, and its timing differs. A uniform answer would mean pretending to
  invite. The provider's login names are unique across the instance, so the
  check is instance-wide. What limits it is that only an authenticated person
  who holds `manage_users` reaches it, and that each refusal is logged with the
  organization and the person, never the email, and counted in
  `cauce.organization.invitations.refused`. Invitations have no rate limit. The
  detail is in Cauce's
  [`docs/design/identity.md`](https://github.com/0xc0-labs/cauce/blob/main/docs/design/identity.md#72-the-administrations-screens),
  section 7.2, "The administration's screens".
- A permission changed in the identity provider's console reaches an open
  session only when the session ends (recorded on 2026-12-07; cauce#387): a
  session keeps the permissions it was given at sign-in, and no request asks the
  provider. A change made through Cauce's administration deletes the person's
  sessions in the same request; a change made in the console, which is the
  operator's alone, does not. The detail is in Cauce's
  [`docs/design/identity.md`](https://github.com/0xc0-labs/cauce/blob/main/docs/design/identity.md#45-sessions-and-signing-out),
  section 4.5, "Sessions and signing out", and in
  [section 6.2](https://github.com/0xc0-labs/cauce/blob/main/docs/design/identity.md#62-how-they-reach-cauce),
  "How they reach Cauce", where it says a permission lives until the session
  ends.
- Staging's identity provider holds about a hundred seeded people nobody can
  sign in as (recorded on 2026-12-08; cauce#431): the identity setup's step
  `demo_users` keeps three to six of them in each seeded organization, only
  where `CAUCE_DEMO=true`, so production never makes them. Their usernames
  follow one pattern, `<given>.<family>.<organization slug>`, so they can be
  guessed; their addresses are verified ones at the reserved `.invalid` domain;
  and their passwords are random, 128 bits and kept nowhere, so nobody can sign
  in as one. The sign-in throttle applies to them as to anyone. What remains is
  that the users screen's password reset and invitation can still be sent to
  one of them: the provider then tries to mail a `.invalid` address, which
  reaches nobody. The seed run itself sends no mail. What ends it is nothing
  planned: a reset of staging's provider makes them again. The detail is in
  Cauce's
  [`docs/design/identity.md`](https://github.com/0xc0-labs/cauce/blob/main/docs/design/identity.md#10-the-demo-beside-it),
  section 10, "The demo beside it".
