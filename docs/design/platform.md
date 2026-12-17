# Platform

Part of the closed design ([the index](../design.md)): not reopened without
an explicit decision from the operator.

## Stack

Proxmox VE 9 on two Hetzner dedicated servers in one cluster, each with 2×
NVMe in mdadm RAID 1 · PBS to a Hetzner Storage Box · RustFS for the OpenTofu
state, in an LXC · Cloudflare R2 for the applications' files · Resend for their
email · Cloudflare Free (Tunnel, Access, WARP) · Packer + OpenTofu + Ansible ·
GitHub Actions with self-hosted runners · RKE2 on Rocky Linux · HAProxy +
keepalived · ArgoCD · Traefik with the Gateway API · CrowdSec · Linkerd ·
cert-manager with Let's Encrypt · external-dns · Longhorn · Headlamp · Vault ·
Prometheus, Loki, Tempo and Grafana behind the OpenTelemetry Operator's
collectors · Hetzner Rescue as the emergency path.

**Two Proxmox nodes in one cluster, `pve-2` the main one** (operator
decisions, 2026-11-23 to 2026-11-25; workspace#285). The cluster is named
`cluster`: two nodes, no QDevice, no HA, `pve-2` with 2 votes and `pve-1` with
1, so `pve-2` keeps quorum alone and `pve-1` alone has none. Corosync runs on
a vSwitch of its own, VLAN 4000, `10.20.0.0/24`. On the votes, the operator
(2026-11-23): «meteremos el nuevo nodo al cluster de proxmox y no añadiremos
qdevice, luego a uno de ellos (ya elegirimos cual) le daremos voto de 2».
- **`pve-2`**, the main node: i9-9900K, 16 threads, 125 GB. Two NVMe in mdadm
  RAID 1 (storage `local`) hold the system and the VM disks, and two SATA SSDs
  in RAID 1 (storage `sata`) hold Longhorn's data disks. It runs every guest
  but one, the sandbox node, and holds every zone's gateway, forwarding, the
  SNAT to its public address and the MSS clamp, and PBS, which backs up to the
  Storage Box. The operator kept it as the main node on 2026-11-25, when
  `pve-1` was back and empty:
  «vamos a dejar al principal que sea el tocho, movamos las VMs solo que sean
  necesarias al otro y listo». That replaced the choice of the day before that
  `pve-1` would take the role back.
- **`pve-1`**: 12 threads, 62.6 GB. Reinstalled on 2026-11-24/25 with its two
  NVMe in RAID 1 and rejoined. It runs one guest, the sandbox node
  `vm-rke2-06` (below), and carries the zones' bridges with no address on
  them; when `pve-2` is down it is reached on its public SSH.

RAID 1 on the NVMe replaces the RAID 0 of 2026-09-23 on both nodes. `pve-2`'s
have used 73 % of their rated life and one has logged 23 media errors, and at
level 1 the array survives one drive failing: replacing it needs no reinstall
and no restore, as the array rebuilds onto the new drive. The operator chose
it on 2026-11-23: «RAID1 si». `pve-1` was reinstalled for it. **The guests are
not spread over the two nodes**, but for the sandbox node: etcd and Vault have
three members each and need two, so neither survives the loss of either node,
and spreading them or the VM pairs only changes which node is critical; the
runners, the load balancers and the WARP connectors do nothing on `pve-1`
without what `pve-2` holds ([discarded](../discarded.md)). How a node is
installed, joined and rejoined, and where each thing runs, is `infrastructure`'s:
[`docs/architecture.md`](https://github.com/0xc0-labs/infrastructure/blob/main/docs/architecture.md),
[`docs/zones.md`](https://github.com/0xc0-labs/infrastructure/blob/main/docs/zones.md) and its README, in
[Adding a node](https://github.com/0xc0-labs/infrastructure/blob/main/README.md#adding-a-node) and
[A node that rejoins](https://github.com/0xc0-labs/infrastructure/blob/main/README.md#a-node-that-rejoins).

**ArgoCD is installed with the cluster, and everything else in the cluster by
ArgoCD** (operator decision, 2026-09-29, replacing the OpenTofu root of
2026-09-27). The Ansible playbook that brings RKE2 up also writes ArgoCD's
`HelmChart` and its root `Application` into RKE2's manifests directory, and
RKE2's own helm-controller installs it. An OpenTofu root would have needed
Ansible to have run first, and the admin kubeconfig outside the servers;
this needs neither. RKE2's helm-controller keeps managing ArgoCD itself, so
two controllers never fight over it. From there ArgoCD deploys every other
component (Longhorn, Traefik, CrowdSec, Vault, monitoring, applications) from
the `gitops` repo, which is public: no repo credentials. A private repo would
get a read-only GitHub App, its key from Vault through Ansible the same way.

**The cluster runs on three node pools, the infrastructure, the applications
and the sandboxes each apart** (operator decisions, 2026-11-25; workspace#288).
A node's pool is its label `0xc0.cc/pool`:

| Pool | Nodes | Host | Size | Taint | Runs |
|---|---|---|---|---|---|
| `infra` | `vm-rke2-01`, `-02`, `-03`, the servers | `pve-2` | 6 vCPU / 16 GiB | none | the control plane, etcd, Vault, Longhorn, Prometheus, Loki, Tempo, Grafana, PostgreSQL, MariaDB, Argo CD, CrowdSec and everything else under `gitops`' `platform/` |
| `apps` | `vm-rke2-04`, `-05` | `pve-2` | 4 vCPU / 12 GiB | `0xc0.cc/pool=apps:NoSchedule` | everything under `gitops`' `apps/` |
| `sandbox` | `vm-rke2-06` | `pve-1` | 10 vCPU / 32 GiB, a 150 GiB root, no Longhorn | `0xc0.cc/pool=sandbox:NoSchedule` | Matchmark's sandboxes under gVisor, and nothing else |

What the operator decided, on 2026-11-25:
- **The infrastructure apart from the applications, and a big sandbox node
  among the workers**: «hay que hacer 2 cosas, revisar el cluster y
  diferenciar entre apps e infrastructura para redimensionar los nodos y luego
  a parte los nodos worker (apps) dentro de estos estará el nodo de sandbox
  (gordo)».
- **Shared databases go with the infrastructure**, and what belongs to one
  application goes with it (Plane's Valkey, RabbitMQ and object store,
  Matchmark's RustFS). Put to him as the rule, he answered «ok vale me
  convences».
- **A second application node and a hard taint**: «pues creamos otro nodo de
  apps y hacemos taint fuerte y listo no?». The cost put to him was one
  maintenance window: Longhorn's system components take a new toleration only
  with every volume detached, so the taint needs the cluster's workloads
  stopped once, and the window joined the servers' resize, which restarts them
  and needs Vault unsealed anyway. His answer: «sin problema, vale». The window
  ran on 2026-11-25. A soft taint is [discarded](../discarded.md).
- **The names**: «mejor 04 y 05 apps y 06 sandbox».
- **No PVC for the sandboxes** ([discarded](../discarded.md)): by Matchmark's
  design a sandbox is disposable, with `emptyDir` only, deleted at the end of
  each attempt. What survives is in Temporal, in Matchmark's RustFS and in git.

**Why** (the inventory of 2026-11-25): the infrastructure was 85 % of the
memory and 96 % of the CPU the cluster used, and the applications about 0.1 CPU
and 4 GiB. The sandboxes shared `vm-rke2-04` with a Vault pod, PostgreSQL,
MariaDB and OpenObserve, and gVisor made that whole node run without SELinux
labels. Taking the infrastructure off that node adds about 5 GiB to the
servers, hence 16 GiB each. After the change `pve-2` keeps about 40 GB free and
`pve-1` about 30 GB.

**Placement is one rule**: shared services, databases included, go with the
infrastructure, and what belongs to one application goes with that
application. It comes to this:
- A pod in an application namespace, one that carries the label
  `0xc0.cc/pool: apps`, is pinned to `pool=apps` and tolerates its taint by
  Kubernetes admission, and nothing under `gitops`' `apps/` patches it in.
  `pool-apps-placement`, a MutatingAdmissionPolicy, adds the node selector and
  the toleration to a pod that lacks them; `pool-apps-guard`, a
  ValidatingAdmissionPolicy, rejects a pod there that selects another pool, and
  one that selects `apps` from a namespace without the label. A new application
  namespace takes the label and nothing else.
- The infrastructure needs no placement: it has none of its own, both other
  pools reject it, and it lands on the servers.
- The sandboxes reach `pool=sandbox` through the RuntimeClass `gvisor`, which
  selects the pool and tolerates its taint, so a workload sets
  `runtimeClassName` and nothing else; both policies skip a pod that sets it.
- The per-node agents tolerate the taints they must. Longhorn, CrowdSec's
  agent, Traefik and the log collector's agent tolerate the `apps` taint; the
  log collector's agent alone tolerates the `sandbox` one, as that node has no
  Longhorn disk.

What the operator decided, on 2026-11-26 (workspace#301):
- **Admission places the applications, not a patch in each workload and not a
  taint on the servers**: «hazlo con la política». The patch every workload took
  from one shared component, `apps/_components/pool-apps`, left a workload that
  forgot it free to land on the servers, and is gone. A taint on the servers
  would have closed that, but it needs a toleration in every platform chart and
  a Longhorn maintenance window, as its system components take a new toleration
  only with every volume detached ([discarded](../discarded.md)). The policies
  need neither.
- **The taints on `apps` and `sandbox` stay**: they keep everything else off
  those nodes, which admission cannot do, since the scheduler places a pod after
  admission and only a taint stops it from placing one there.

The guard fails open, `failurePolicy: Ignore`, because it covers every
namespace and a fault in it must never stop a system pod; the placement is
scoped to the labelled namespaces and fails closed.

How each is set is `gitops`': the
[admission policies README](https://github.com/0xc0-labs/gitops/blob/main/platform/admission-policies/README.md)
for the policies and the label, the
[Longhorn README](https://github.com/0xc0-labs/gitops/blob/main/platform/longhorn/README.md#the-apps-taint)
for its toleration, and the
[gVisor README](https://github.com/0xc0-labs/gitops/blob/main/platform/gvisor/README.md)
for the RuntimeClass. The pools, their labels and taints, and the window's
steps are `infrastructure`'s: its README,
[Node pools](https://github.com/0xc0-labs/infrastructure/blob/main/README.md#node-pools)
and
[the window](https://github.com/0xc0-labs/infrastructure/blob/main/README.md#the-apps-taint-and-the-servers-size-a-maintenance-window),
and
[`docs/zones.md`](https://github.com/0xc0-labs/infrastructure/blob/main/docs/zones.md#machines),
for the nodes.

**The sandbox node, `vm-rke2-06`, is the one node that runs gVisor**, as a
second container runtime, for Matchmark's sandboxes (operator decision,
2026-11-20; workspace#270, from the test in workspace#266; moved to a node of
its own on 2026-11-25; workspace#288). `runsc` refuses a container that
carries an SELinux label, and containerd labels all of a node's containers or
none, so that node labels none: an [accepted risk](../accepted-risks.md), as
small as the node, since nothing but the sandboxes runs there. `vm-rke2-04`,
which ran gVisor as the shared worker from 2026-11-20, has its labels back; the
operator let it leave before the window, 2026-11-25: «no pasa nada, si
matchmark no esta en produccion, dale». A small file- and process-heavy
workload took 2.8 times as long under gVisor as under the default runtime. The
node has no Longhorn volume and is left out of the daily PBS backup, as a
sandbox is disposable; its egress leaves through `pve-2`, like every guest on
`pve-1`. With the node down the sandboxes wait in Temporal and resume when it
returns. What Matchmark's design asks of the node is in its
[`docs/architecture/deployment.md`](https://github.com/0xc0-labs/matchmark/blob/main/docs/architecture/deployment.md);
what the cluster runs for it, in `gitops`'
[`platform/gvisor/README.md`](https://github.com/0xc0-labs/gitops/blob/main/platform/gvisor/README.md);
how the node is built, with the way back from gVisor, in `infrastructure`'s
[README](https://github.com/0xc0-labs/infrastructure/blob/main/README.md#gvisor-on-the-sandbox-node).

**Vault runs in the cluster** (operator decision, 2026-09-24). A running
cluster never needs Vault to start: the RKE2 token and ArgoCD's admin password
are already in files only root reads on the servers, written there by Ansible,
which reads them from Vault (`ci/infrastructure/*`). ArgoCD deploys Vault, and
the components take their secrets from it through Vault Secrets Operator. No
secret lives in `gitops`, not even encrypted. Vault is unsealed by hand after a
restart. A cluster built from nothing needs Vault restored first, from PBS:
an accepted risk ([accepted risks](../accepted-risks.md)).

**Vault's shape** (at the operator's request, 2026-09-30; gitops#33): three
servers in HA over integrated storage (Raft), one per RKE2 server, each on a
Longhorn volume. Shamir seal: the keys
live in the operator's password manager and offline, never in the cluster or
any repo. It is on the WARP-only path, `https://vault.int.0xc0.cc`; Traefik ends
TLS, and inside the cluster the API is plain HTTP behind NetworkPolicies
(Raft's port is TLS with Vault's own certificates; there is no TLS between
pods on the API). No agent injector: Vault Secrets Operator reads it. The
init and unseal runbook is `gitops/platform/vault/README.md`.

**Observability is Prometheus, Loki, Tempo and Grafana, behind one
OpenTelemetry gateway** (operator decision, 2026-11-25; workspace#290). It
replaces OpenObserve (operator decision, 2026-10-01; gitops#44), which was the
lightest way to have the three signals while the cluster was one node with
little memory left. With two nodes and servers of 16 GiB that reason no longer
held, and OpenObserve's cost showed on 2026-11-25: its volume reached 3.3
million files, and containerd relabels a volume recursively when a container
starts on a node that labels its containers, for longer than kubelet allows,
so the start looped (workspace#288). What the move brings is community
dashboards for nearly everything that runs (Kubernetes, Longhorn, Traefik, Argo
CD, Vault, CrowdSec) in place of hand-written ones, the standard query
languages (PromQL, LogQL, TraceQL), and Grafana's correlation between the
signals. The comparison was put to the operator, who answered «ok pues
seguramente cambiemos a ese stack, lo veremos después de lo que estamos ya»
and, leaving the choices to the orchestrator, «recuerda que eres full
autónomo, incluso si quieres ir desplegando el stack de grafana eres libre,
prioriza tú mismo». The plan was a week of both before the cut-over, and it
took none: since OpenObserve's volume was recreated on 2026-11-25 its
collectors' exports failed with `Unauthenticated`, so Prometheus, Loki and
Tempo alone held the data, and OpenObserve was removed that day.
- **Metrics: kube-prometheus-stack.** Prometheus, one replica, keeps 30 days on
  a 20 Gi Longhorn volume. It scrapes every ServiceMonitor and PodMonitor
  itself, and takes the applications' OTLP metrics through the gateway;
  node-exporter and kube-state-metrics report the nodes and the objects, and
  the control plane's metrics are exposed on the RKE2 servers for it. Not
  Mimir, which is built to scale out on object storage: at about 39,000 series
  Prometheus is one process. A block is a handful of files every two hours, so
  its volume does not bring the relabel loop back.
- **Logs and traces: Loki (30 days) and Tempo (14 days), monolithic, on two
  private R2 buckets**, their keys in Vault. Tempo's metrics generator answers
  the TraceQL metrics the trace dashboards read. R2 is the operator's choice,
  made on 2026-11-25 after the orchestrator put it against two others: an
  object store in the cluster, which needs no token but would bring the
  relabel loop back, with the Storage Box already at 70 %; and Hetzner Object
  Storage, 6.49 € a month fixed with 1 TB, which costs less only past about
  450 GB, where R2 is about 1.35 $ a month at 100 GB and has no egress fee. A
  Longhorn volume was out as well: Loki writes a file per chunk and the relabel
  loop would be back. The operator asked «100gb en r2 cuánto sería? porque yo
  creo que loki va a ocupar bastante más» and «y el bucket de hetzner?», and
  decided: «ah ok pues bueno, dale entonces» ([discarded](../discarded.md)).
- **Alerts are Grafana's, with no Alertmanager** (operator, 2026-11-25: «no se
  podría usar mejor grafana alerts? me gustan más»): one place for rules,
  silences and destinations, with rules over Loki as well as Prometheus. Sixteen
  Grafana-managed rules, provisioned from git, cover volumes filling, nodes not
  ready, pods restarting, Vault sealed, certificates expiring, etcd, Deployments
  short of replicas, targets down and the collectors failing to export, and one
  over Loki's error lines; the chart's default Kubernetes rules stay in
  Prometheus, and Grafana lists them read only. There is no contact point yet,
  so an alert shows in Grafana and reaches nobody ([accepted
  risks](../accepted-risks.md)).
- **One neutral collector is the entry point.** The applications and Traefik
  send OTLP to `otel-gateway.opentelemetry.svc.cluster.local` and never know
  the backends (operator, 2026-11-25: «las apps iban a apuntar al collector
  (endpoint centralizado) y estos reparten a loki prometheus y tempo», and of
  the name, «Sí me parece genial»). The OpenTelemetry Operator runs two
  collectors, named after no backend: a gateway on the `infra` pool, which
  sends traces to Tempo, metrics to Prometheus, and logs and Kubernetes events
  to Loki, and makes the service graph; and an agent on every node, tainted
  pools included, which reads the containers' logs from `/var/log/pods`, keeps
  its offsets on the node and sends them to Loki. No collector scrapes. Alloy
  stays out ([discarded](../discarded.md)).
- **Grafana** is at `grafana.int.0xc0.cc`, over WARP only like every portal.
  People sign in through Cloudflare Access ([access for
  operators](#access-for-operators)), and its admin login, read from Vault
  (`platform/grafana/admin`), is the fallback. Its data sources and dashboards
  come from git and are read only in the UI: the chart's Kubernetes ones,
  imported ones for Argo CD, Longhorn, Traefik, Vault and CrowdSec, and rebuilt
  ones for the applications, Matchmark, the traces and Kubernetes events, which
  replace every dashboard OpenObserve had.

What runs, how it is checked and what the operator writes are `gitops`'
[`kube-prometheus-stack`](https://github.com/0xc0-labs/gitops/blob/main/platform/kube-prometheus-stack/README.md),
[`loki`](https://github.com/0xc0-labs/gitops/blob/main/platform/loki/README.md),
[`tempo`](https://github.com/0xc0-labs/gitops/blob/main/platform/tempo/README.md)
and
[`opentelemetry-collector`](https://github.com/0xc0-labs/gitops/blob/main/platform/opentelemetry-collector/README.md)
READMEs; the keys at each secret's path, `vault`'s README.

**Every application is observable from the day it is deployed** (operator
decision, 2026-10-03; workspace#52). The change that deploys it ships all of
this, never a follow-up:
- **logs:** to stdout or stderr, with a level the node agent can parse; an
  application of ours writes the org's JSON line, with the trace and span IDs,
  that `@0xc0-labs/observability` provides. A log the application writes to a
  file is followed onto stdout by a sidecar (Mautic's).
- **metrics:** at least Traefik's per-route traffic and the kubelet's per-pod
  resources, on Grafana's `Apps` dashboard; its own endpoint, with a
  ServiceMonitor, when it has one.
- **traces:** OTLP to `otel-gateway`, joined to Traefik's trace through
  `traceparent`. That means egress to the gateway, and the namespace admitted
  in the collector's `otlp-from-senders`.
- **RUM, when it has a frontend: Faro** (workspace#290, phase 3, done on
  2026-11-25). Both sites send it: `offby1.cc` and `artistlabco.com` since
  their v0.4.0, and `artistlabco.com`'s CMS admin (`artistlabco-com-cms`)
  through `@0xc0-labs/strapi-plugin-admin-setup`. The client is `initRum` in
  `@0xc0-labs/observability`, on the Faro web SDK, and `RUM_ENABLED=true` on a
  Deployment turns it on. Each site posts to its own origin, at
  `/rum/faro/collect`, which Traefik routes, rate-limited and with `Cookie` and
  `Authorization` removed, to the Faro receiver of the OpenTelemetry gateway;
  the gateway keeps only the allowed apps (`offby1-cc`, `artistlabco-com`,
  `artistlabco-com-cms`, and Cauce's front, which reports `cauce-web` from its
  own piece and `cauce` from the single image) and writes to Loki. The browser
  stores nothing, no cookie and no storage, so no consent banner is needed: the
  client turns off the parts of Faro that would store, and what it collects is
  in the package's
  [README](https://github.com/0xc0-labs/packages/blob/main/packages/observability/README.md).
  Grafana's Frontend Observability app and Session Replay are Grafana Cloud's,
  so OpenObserve's RUM screen and session replay went with it.

**Plane is the exception to the rule above** (operator decision, 2026-11-19;
workspace#250): it has only what the cluster takes of every pod and route,
its logs through the collector and the metrics of its route and pods. It
sends no traces and no RUM, and nothing is built for it. It is a third-party
tool the org uses to track Matchmark's projects, an external piece that could
be any other tracker.

**Vault Secrets Operator, not External Secrets Operator** (operator decision,
2026-09-30). Vault is the only backend, so ESO's reach across backends buys
nothing, while VSO renews dynamic secrets' leases (the data services'
short-lived credentials) and restarts what uses a secret when it changes,
with no Reloader beside it. No global access: each namespace brings its own
`VaultAuth`, bound to a Kubernetes auth role named after it, which reads only
its own paths.

**Secrets are laid out by trust boundary** (operator decision, 2026-09-30):
one KV v2 engine each, `platform/` (the shared services), `apps/` (the
applications) and `ci/` (the pipelines), with paths `<engine>/<owner>/<name>`,
the owner being the namespace or the repo. A fourth, `ops/`, holds what only
people use, UI logins and passwords in clear, and no machine has a policy on
it (operator decision, 2026-10-02). A credential both need gets a form for
each: the machine the bcrypt or the htpasswd line, the person the password. A
secret belongs to the service it is for, not to its reader: ArgoCD's is
`platform/argocd/admin`, granted by name to infrastructure's CI, which writes
it into the cluster. Keys inside are `snake_case`, and
every secret carries `owner` and `rotated_at` metadata. A policy scopes to one
owner; the `vault` repo defines engines, roles and policies, never values. A
secret more than one consumer uses is not copied: it lives once, at
`<engine>/shared/<name>`, and each consumer's policy grants it by name
(operator decision, 2026-09-30).
There are no dynamic engines (`pki/`, `database/`); one is added when
something needs it. `apps/` has one Kubernetes auth role, `apps`, for every
namespace labelled `vault.0xc0.cc/apps`, and one templated policy, which
reads the path of the namespace the login comes from instead of one policy
each (noted 2026-10-01). The full standard is in the `vault` repo's README.

**Vault is configured with OpenTofu from its own repo, `vault`** (operator
decision, 2026-09-30; .github#6): auth methods and roles, policies, secret
engines. It is downstream of `gitops`, which deploys Vault, so the order stays
linear: `.github → infrastructure → gitops → vault →` the applications
(`offby1.cc` and `artistlabco.com`).
Its CI logs in with the job's GitHub OIDC token (JWT auth,
`hashicorp/vault-action`): no Vault credential is stored. A PR plans
read-only from any ref (role `terraform-plan`); only `main`, inside the
`production` environment that waits for the operator, writes (role
`terraform`). Neither policy touches a stored secret. The CI VMs
reach Vault on the internal VIP (`ci → platform: 443`).
The CI can only log in once its auth method and roles exist, so **the first
apply of `vault` is local**: the operator runs it once, over WARP, with the
root token (operator decision, 2026-09-30). With `.github`'s bootstrap (its
README, Bootstrap), it is one of the two exceptions to nothing being applied
from the laptop; every change after them goes through the pipeline. The root
token is kept, outside Vault, with the unseal keys (operator decision,
2026-10-04).

**The ingress is Traefik, with the Gateway API, and the WAF is CrowdSec**
(operator decision, 2026-09-29). open-appsec was the plan, and it was set aside:
every Kubernetes integration it has runs on something retired or unmaintained
(ingress-nginx, retired in March 2026; Kong, with no free images since 3.10;
Istio 1.23-1.26 and Envoy 1.32-1.34, all end of life; APISIX on unmaintained
etcd images). Cloudflare Free covers DDoS and the most exploited CVEs; what it
leaves, application attacks on public apps without Access, is CrowdSec's:
Traefik's bouncer checks every request against CrowdSec's AppSec component
(virtual-patching rules, no CRS to tune) and its community blocklist, shared in
return for the attacking IPs, never request contents. The load balancers stay
layer 4, with no WAF of their own. open-appsec can be reconsidered for the
public applications.

**Longhorn is the cluster's storage** (operator decision, 2026-09-29): the
default `StorageClass`, on the data disks of the servers and the application
nodes, never the sandbox node's.
**It keeps two replicas, not three** (operator decision, 2026-11-25;
workspace#285, answering «si»). Every node with a Longhorn disk runs on
`pve-2`, so all the copies are on one host, on its RAID 1, and each protects
against something different: a failing disk, the RAID; `pve-2` failing, PBS's
daily backups,
since every copy is on that host; an RKE2 VM rebooting or breaking, which is
what happens in practice, Longhorn's replicas, as the volume's pod starts on
another node from the other copy and Longhorn rebuilds the second. A third
copy only covers two VMs failing at once, which in practice is the host
failing, where it does not help. Two replicas give 50 % more room for volumes
and a third fewer writes to the drives that hold them. What they do not cover:
while a node reboots, the volumes with a copy on it run on one copy until it is
rebuilt ([accepted risk](../accepted-risks.md)). The data disks live on
`pve-2`'s SATA RAID 1 (storage `sata`), 300 GiB a node, moved there on
2026-11-25 when the cluster's inventory found Longhorn short of room
(0xc0-labs/infrastructure#310); about 480 GiB of volumes fit. How it is set up
is `gitops`'
[`platform/longhorn/README.md`](https://github.com/0xc0-labs/gitops/blob/main/platform/longhorn/README.md).
Longhorn has no backup target of its own: **PBS backs the VMs up whole**,
data disks included, and that is what the timed restore tests.

**The applications' files live in Cloudflare R2** (operator decision,
2026-10-11; workspace#88), the one object store for them: uploads and
anything else an application keeps as objects. Longhorn keeps the databases
and what needs a filesystem; RustFS keeps only the OpenTofu state. Plane's
attachments and Matchmark's artifacts are the two exceptions, each in an
object store of its own in the cluster (Plane and Matchmark, below). One
bucket per application and environment, named `<namespace>-<purpose>`
(`artistlabco-com-media`, `artistlabco-com-staging-media`), created by
`infrastructure`'s Cloudflare root with a western Europe location hint, its
`r2.dev` URL off. A bucket whose files are public is attached to a hostname
of ours (`media.artistlabco.com`) and served through Cloudflare's cache,
with `nosniff` and a `default-src 'none'` CSP, so the application behind it
need not be public. Staging's buckets have no hostname: the application
serves their files, over WARP. Each application reads its bucket with an R2
token scoped to that bucket, created by the operator in Cloudflare and kept
in `apps/<namespace>/`, or, for a site's Strapi, entered in its admin and
kept where its integrations' keys are (below). With no files on disk, a
volume no longer ties an application to one replica or to stopping before
each rollout. R2 is free up to 10 GB, with no egress fees, and about 15 USD
per TB beyond. It keeps no copies of its own, and nothing copies it elsewhere
([accepted risks](../accepted-risks.md)).

**The applications send email through Resend, over SMTP** (operator
decision, 2026-10-12; workspace#92): `smtp.resend.com:587` with STARTTLS,
region `eu-west-1`, never a provider's own API or DSN scheme, so moving to
Amazon SES once the volume asks for it (Mautic's campaigns, or more than the
free plan's 100 a day) changes credentials and DNS, never code. The
platform's own mail (a CMS admin's invitations and password resets, internal
tools) goes out from `0xc0.cc`; a site's mail to its public, from that
site's domain, verified on its own: a site never sends as `0xc0.cc`, nor the
platform as a site. Each sending domain's DKIM, its MAIL FROM subdomain
(`send.`, so the apex keeps Cloudflare Email Routing's MX and SPF) and its
DMARC record are OpenTofu's, in `infrastructure`. Each application and
environment sends with its own key, sending access only and limited to its
domain, created by the operator in Resend and kept at
`apps/<namespace>/email`. Staging sends real
mail, all of it to the operator's inbox (`EMAIL_REDIRECT_TO`, from Vault),
marked as staging's: nothing reaches a test address or a real user.

**Non-negotiable: a tested restore.** If the RTO is not measured in writing,
it is not tested.

**One shared MariaDB for the applications that need MySQL** (operator
decision, 2026-10-02; gitops#71): one server in `platform/mariadb`, one
database and one user per application, never a server per application.
MariaDB over MySQL: fully GPL, lighter at rest, and both Mautic and WordPress
support it. A plain StatefulSet from the official image, **no operator**: it
costs memory the cluster does not have to spare. PBS's backup restores the
server whole, every database at once, so a nightly logical dump per database
lets one application be restored alone. An application that needs another
engine version gets its own server, as the exception.

**One Mautic per site that turns on marketing automation** (operator
decision, 2026-10-13; workspace#171), not one shared instance as decided on
2026-10-02 (gitops#73): a contact can belong to several sites, and one
Mautic cannot keep each site's contacts, consent and unsubscribes apart;
each site's contacts belong to that site's business; and Mautic has one
mailer per instance, so a shared one cannot send with each domain's own
key. The shared instance at `mautic.0xc0.cc` is retired. Every instance is
deployed from one common base in `gitops`, with its own database in the
shared MariaDB and its own sending key on its site's domain (email,
above). In each, the official image's three roles (web, cron, worker) run
as containers of one pod, sharing one Longhorn RWO volume, so there is no
RWX volume and no NFS share-manager. What contacts reach is public on the
site's domain, at `mautic.<site domain>`. Every admin path (`/s`, the
installer, the API) answers 403 there, with no hint of the internal name
(operator decision, 2026-10-02; gitops#78), and is reached only at the
instance's own name under `int.0xc0.cc`, WARP only, so its login is never
on the internet. Each runs from `apps/`, under the applications' narrower
`AppProject`.

**Each site runs its own Strapi, in its own repo** (operator decision,
2026-10-20; workspace#203): Strapi 5, in `cms/` beside the site's front,
deployed in the site's namespaces with its own database, buckets, keys and
admin. It replaces the one multi-tenant Payload instance (operator decision,
2026-10-09; workspace#64), the backend of several fronts through Payload's
multi-tenant plugin: a client who buys a site cannot manage Payload's admin,
and Strapi's is friendlier and can be branded. The multi-tenant Payload is
[discarded](../discarded.md). `artistlabco.com`'s is the first Strapi
(0xc0-labs/workspace#202). A site's front calls its Strapi inside the
cluster, as its BFF ([delivery](delivery.md)), with an API token: Strapi's
public role grants nothing, and the API is never public.
Only the uploaded files are public, from R2, and the admin: the public
hostname serves the admin alone, at `cms.<site domain>` in prod and
`cms-staging.<site domain>` in staging, behind a Cloudflare Access
application, so the editors need no WARP, unlike Mautic's admin (operator
decision, 2026-10-21; workspace#203). The application and its policy are
OpenTofu's, in `infrastructure`, and its viewers are managed in Cloudflare's
dashboard, as a front's staging's are ([network](network.md)). Strapi's
telemetry is off.

**A site's Strapi is the whole backend of its site** (operator decision,
2026-10-13; workspace#168, carried to Strapi 2026-10-20; workspace#203), not
only its content: members, subscriptions, forms and leads, and gated
resources too. **Every capability is generic**: a site's Strapi takes each one
from a plugin with nothing of the site in its code, either reused from Strapi
or its community, pinned and wrapped if needed, or one of ours in
`0xc0-labs/packages`, `@0xc0-labs/strapi-plugin-<capability>`
([delivery](delivery.md)) (operator decision, 2026-10-21; workspace#202). The
site's `cms/` holds only its configuration, its own content types and blocks,
and the files of its admin views and roles. What is the site's, its copy,
plans, roles and IDs, is set in the admin or is content, so a new site that
uses what exists needs no new code. **A site's Strapi carries the capabilities
it uses and no others**: with one Strapi per site there is no tenant to switch
a capability on for, which replaces the per-tenant switch of 2026-10-13
(workspace#171), and some sites will not need one (marketing automation and
its Mautic, for one). **A capability requires only what it cannot work
without** (operator decision, 2026-10-16; workspace#184): anything gated by
identity (resources, videos, community roles) requires `members`, and nothing
more. **A membership says who belongs to a site, never who pays** (operator
decision, 2026-10-18; workspace#197): payments are read from the subscriptions
when access is decided. Where the site uses `subscriptions`, a gated record
names its audience: every member, every subscriber, or some plans, as Ghost's
visibility levels do (members, paid members, specific tiers), and community
roles follow the same levels. Without `subscriptions`, every `active` member
gets in. Who gets in is decided in one place in the site's Strapi, which every
gated capability uses.

**Leads reach Mautic through the site's Strapi** (operator decision,
2026-10-13; workspace#168, carried to Strapi 2026-10-20; workspace#203). A
site's forms and their submissions are content in its Strapi. A job in it
upserts each submission's contact in the site's own Mautic, through the API
on that Mautic's internal Service, then adds it to the segment and tags its
form names. Strapi reads that Mautic's URL and credentials from what the
site entered in its admin (below), not from one platform-wide setting
(workspace#171). So a frontend talks to its Strapi alone, and a submission
is stored before Mautic sees it. It is one way: nothing comes back from
Mautic, and unsubscribes stay Mautic's.

**A site's integrations are set in its Strapi's admin, with nothing per
site in gitops or Vault** (operator decision, 2026-10-17; workspace#187, for
Payload; carried to Strapi 2026-10-21; workspace#203). The platform keeps
what Strapi needs to start and what is the operator's: the database
(`apps/<namespace>/database`), Strapi's own secrets and the admin's own
mail key (`apps/<namespace>/cms`), the front's API token
(`apps/<namespace>/cms-client`), `ghcr-pull`, each site's Mautic as a
deployment, and the network. Everything else a site needs from an outside
service, it sets in the admin, choosing the integration of each capability
and entering its keys: payments (Stripe), video (Bunny), community
(Discord), marketing automation (Mautic's URL and credentials), the site's
own email (Resend), and the storage of its media and of its resources.
Another integration is added in its plugin, without a change to the
capability that picks it. What holds no secret (library IDs, plans,
content) is set in the admin too.

**Each site brings its own accounts** (operator decision, 2026-10-17;
workspace#187, without tenants since 2026-10-20; workspace#203). Its
Stripe, Bunny, Discord, Resend and storage are the site's, billed to it,
and the platform lends none of its own; each site's Mautic, deployed by the
platform, stays as it is. Integrations the platform provides, such as
Stripe Connect, one platform bot, or the platform's own video, storage or
mail with a quota per site, are not built until there are sites that pay
for them. Each would be one more integration of the same port, beside the
site's own.

**A key entered in the admin lives in Vault, written and read by Strapi.**
Strapi logs in with its own Kubernetes identity and a role of its own in the
`vault` repo, `cms`, for the namespaces labelled `vault.0xc0.cc/cms`, which
reaches only `integrations/` under its own namespace. It keeps a key at
`apps/<namespace>/integrations/<name>` (`apps/artistlabco-com/` in prod,
`apps/artistlabco-com-staging/` in staging) and resolves it by the
integration's name; Vault Secrets Operator does not sync them. The database
never holds a value, only who set it and when, and the admin never shows
one back. A new integration needs no change in gitops or Vault. The mail a
site sends to its public, magic links and confirmations, goes out from that
site's domain with the key the site entered, not the admin's, so the
platform still never sends as a site (email, above).

**A site's storage is its own, in any S3-compatible provider**: one bucket
for its media and one for its resources, each per environment. Media may
have a public URL, and without one Strapi serves the files. Its buckets are
R2's, named by the rule above and created by `infrastructure`.

**Strapi's egress is HTTPS on 443 to the public internet**, except private,
reserved and cluster ranges (operator decision, 2026-10-17; workspace#187,
for Payload; carried to Strapi 2026-10-21; workspace#203): the services a
site picks are outside, and the cluster needs no rule per provider.
Internal services stay closed at the network layer, and Strapi refuses an
endpoint that is not HTTPS or that resolves to a private address, with
timeouts and size limits. An in-cluster integration (a site's Mautic) or
one on another port keeps its own rule. The risk is taken knowingly
([accepted risks](../accepted-risks.md)).

**One shared PostgreSQL for the applications that need it** (operator
decision, 2026-10-09; workspace#64): one server in `platform/postgres`, with
the same rules as the shared MariaDB: one database and one role per
application, named after its namespace, a plain StatefulSet from the
official image with no operator, and a nightly logical dump per database.
It was added because Payload does not support MySQL or MariaDB. It stays
for Strapi, which supports it: the server, its network policy and its dumps
already exist, so each site's Strapi is one more database and role on it,
and no second engine or server runs for it.

**Plane is Matchmark's tracker, not the org's** (operator decisions,
2026-11-18; workspace#247): Matchmark's software factory will read and write
its work there, and the org's board stays the source of truth for the org's
work. It is on the WARP-only path, `https://plane.int.0xc0.cc`, and never
public: no public name and no Cloudflare Access application. Its database is
one more on the shared PostgreSQL, as every application's. Its Valkey,
RabbitMQ and object store are its chart's own, in its namespace, `plane`.
The object store is for Plane's attachments alone, the first of the two
exceptions to the [discarded](../discarded.md) object store in the cluster:
Plane signs every upload with a presigned POST, and R2 signs only GET, HEAD,
PUT and DELETE. Its namespace enforces `baseline`, not `restricted`, because
its images declare no user and run as root and its chart sets no security
context; tightening it is a later change, 0xc0-labs/gitops#418. How it is
deployed and operated is `gitops`' own, in its
[`apps/plane/README.md`](https://github.com/0xc0-labs/gitops/blob/main/apps/plane/README.md).

**Matchmark is one application in `gitops`, with a gateway of its own**
(operator decisions, 2026-11-19; workspace#252): `apps/matchmark/prod`, in
the namespace `matchmark`, reached over WARP only. `api.matchmark.int.0xc0.cc`
is its API, `app.matchmark.int.0xc0.cc` will be its console, and
`matchmark.int.0xc0.cc` is kept for the product's future front;
`matchmark.dev` is not used yet. The wildcard for `*.int.0xc0.cc` covers one
label, so those names have a certificate and a listener of their own on
Traefik's Gateway, `internal-matchmark` (0xc0-labs/gitops#425).
agentgateway 1.7.0 is part of the application, not a shared service: its
controller, its CRDs and its Gateway are deployed from the application's
folder. That is an exception to the rule that a cluster-scoped kind an
application needs goes through `platform/`: Matchmark's Application alone
has an Argo CD project, `matchmark`, that admits `CustomResourceDefinition`,
`ClusterRole` and `ClusterRoleBinding` besides `Namespace`
(0xc0-labs/gitops#427). The cost is that a change under
`apps/matchmark/prod` can create cluster-wide permissions, so every PR there
is reviewed with that in mind; what the controller reads is an
[accepted risk](../accepted-risks.md). Its database is one more on the
shared PostgreSQL, as every application's, with no server of its own
(0xc0-labs/gitops#423). Its artifacts are in a RustFS, one server in its
namespace with a 10Gi Longhorn volume, the second exception to the
[discarded](../discarded.md) object store in the cluster: its design asks
for it, and the operator decided for it "for this application, for now", not
R2 (0xc0-labs/gitops#429). Its API signs its agent tokens with a Transit key
generated inside Vault, `matchmark-agent-tokens`; the pipeline's roles have
nothing on Transit's keys, so a key is created by hand, imported or
generated (0xc0-labs/vault#91), as the
[`vault` README](https://github.com/0xc0-labs/vault/blob/main/README.md#transit-keys-that-never-leave-vault)
says. Its agents run in that namespace too, since its phase 1
(workspace#255). **Temporal** is a second Argo CD Application,
`matchmark-temporal`, from `apps/matchmark-temporal/prod`, a folder that
follows `apps/<application>/<environment>/` as every application's does
(operator decision, 2026-11-20; workspace#262), in the namespace
`matchmark` (operator decision, 2026-11-19: the same namespace, because the
API talks to that Temporal as it does to the gateway; 0xc0-labs/gitops#451).
Its two databases are two more on the shared PostgreSQL, with no pooler in
front until one is needed (operator decision, 2026-11-19;
0xc0-labs/gitops#450, 0xc0-labs/vault#93). Temporal's own connection pools
are bounded in its chart's values, so that it cannot take every connection of
the shared server, and the operator kept that bound on 2026-11-20
(workspace#260); the figures stay in `gitops`'
[README](https://github.com/0xc0-labs/gitops/blob/main/apps/matchmark/README.md#temporal).
Its panel is `temporal.matchmark.int.0xc0.cc`, reached over WARP only, with
no login of its own, as the
[`gitops` README](https://github.com/0xc0-labs/gitops/blob/main/apps/matchmark/README.md#temporal)
says: an [accepted risk](../accepted-risks.md) until Zitadel (operator
decision, 2026-11-20; workspace#260). **The factory worker** is one
Deployment of the application, `factory-worker`, that takes runs from that
Temporal and runs each agent through the namespace's gateway
(0xc0-labs/gitops#468).

**Matchmark will use Pydantic AI as its only agent runtime** (operator
decision, 2026-12-17, workspace#387). Coding tasks will move from the
Claude Agent SDK to Coder, which already uses Pydantic AI. Every model
request must pass through Matchmark's gateway, including requests from
Coder in its sandbox. This supersedes the 2026-11-19 choice to run the
operator's workspace on the SDK using a Claude subscription.

**OpenAI is the first provider for the operator's workspace.** Matchmark
remains independent of the model provider. The first integration will use
a personal OpenAI connection via OAuth
([matchmark#413](https://github.com/0xc0-labs/matchmark/issues/413)).
Each user must consent separately and keep personal credentials private.
No OpenAI API keys need to be provisioned at this stage. This decision
does not initiate hosted model calls or trigger a deployment.

Matchmark's [agent standard](https://github.com/0xc0-labs/matchmark/blob/main/docs/platform/agent-standard.md)
and [workspace design](https://github.com/0xc0-labs/matchmark/blob/main/docs/platform/workspaces.md)
describe the product rules. The [subscription token risks](../accepted-risks.md)
remain open until the deployed worker and sandboxes have switched over and
the operator has retired the token.

**The gateway answers over WARP under the API's name**,
`api.matchmark.int.0xc0.cc`, for the model routes alone, so that `mm`,
Matchmark's command, runs an agent from the operator's machine through the
same gateway as the worker (0xc0-labs/gitops#456;
[the route](https://github.com/0xc0-labs/gitops/blob/main/apps/matchmark/README.md#the-gateway-over-warp)).
What phase 1 showed and measured is in Matchmark's own
[`docs/roadmap.md`](https://github.com/0xc0-labs/matchmark/blob/main/docs/roadmap.md)
and
[`docs/open-decisions.md`](https://github.com/0xc0-labs/matchmark/blob/main/docs/open-decisions.md).
How it is deployed and operated is `gitops`' own, in its
[`apps/matchmark/README.md`](https://github.com/0xc0-labs/gitops/blob/main/apps/matchmark/README.md).

**Cauce is a proof of concept, one application in `gitops`** (2026-11-30;
workspace#321), from `apps/cauce/prod`, in the namespace `cauce`. The operator
decided that it is hosted provisionally at `cauce.0xc0.cc`; that its repo is
`0xc0-labs/cauce`, private, where what Cauce is lives; that its stack is a Rust
API (Axum, Tokio, SQLx), a Vite, React and TypeScript front with no Next.js,
and PostgreSQL; and that it is public, behind its own login, with no
Cloudflare Access application in front, and asks not to be indexed. **It is
two pieces behind one origin** (operator decision, 2026-12-04; workspace#337):
`cauce-api`, the API and nothing else, and `cauce-web`, the front's build
served by Caddy, from two images of one repo under one version,
`ghcr.io/0xc0-labs/cauce-api` and `ghcr.io/0xc0-labs/cauce-web`, private, each
with its own Deployment and Service. They answer on one host, routed by path:
`/api` and `/ws` go to the API, the two probes too, and everything else to the
front, while the browsers' RUM keeps going to the collector. The origin is one,
so the session's cookie and the API's same-origin checks do not change, and
there is no CORS. It replaces what the operator decided on 2026-11-30
(workspace#321): one image, `ghcr.io/0xc0-labs/cauce`, in which the API served
the front's static files, with one Deployment and one route, taken to keep one
process and one origin; the origin stays one. His reason is the architecture's:
«no tiene mucho sentido que ambas piezas estén juntas». Caddy for the front is
his choice too, over one executable with two roles («venga, pues Caddy si
encaja mejor»): a standard web server, with nothing of the API in the front's
image. The API runs one replica by design, since it keeps live state in memory
and a second replica would be a second state; a restart drops what is in
flight, which a proof of concept accepts. The front is stateless and rolls
with no downtime, its new pod ready before the old one stops. **Staging runs
the two pieces, and production runs the single image until the operator's next
release**, which moves it; the image named after the repo goes after that
([delivery](delivery.md)), and until then the repo keeps building and
releasing all three under one version.
`cauce.0xc0.cc` is the first public name under `0xc0.cc`, on the listener and
certificate that domain already has, so `infrastructure` changes nothing for
it. Its database is one more on the shared PostgreSQL, with no server of its
own. It is observable as every application is, each piece under its own
service name, `cauce-api` and `cauce-web` (`cauce` in the single image): the
API sends traces and metrics over OTLP to the gateway and writes its logs on
stdout in the OpenTelemetry JSON line that `@0xc0-labs/observability` writes,
written from Rust in the repo itself since that package is npm's; the front
sends traces the same way and RUM through Faro, has no metrics endpoint of its
own, so its metrics are the route's and the pod's, and its server is Caddy,
whose JSON log line is its own and not the org's, as a third-party server's is.
Its secrets are at `apps/cauce/` in Vault, `database` and `demo-users`. A
second instance, its staging, runs from `apps/cauce/staging`, in the namespace
`cauce-staging`, at `cauce-staging.0xc0.cc`, on its own database,
`cauce-staging`, with its secrets at `apps/cauce-staging/` (2026-12-03;
workspace#329; [delivery](delivery.md), [network](network.md)); it is the one
that runs the two pieces. The identity provider of its people is Zitadel, one
instance per environment, which staging already runs
([below](#cauces-identity-provider); 2026-12-04; workspace#332). How the pieces
are built is the repo's; how they are routed, rolled out and operated is
`gitops`' own, in its
[`apps/cauce/README.md`](https://github.com/0xc0-labs/gitops/blob/main/apps/cauce/README.md#two-pieces).

**Application repos carry the `app` topic** (operator decision,
2026-10-09), set in `.github`'s `terraform.tfvars` with the others.

Zones are plain Linux bridges over Hetzner vSwitches, with no SDN (operator
decision, 2026-11-23; 0xc0-labs/infrastructure#271): one vSwitch per zone
(`mgmt` 4001, `ci` 4002, `platform` 4003), and on each node a VLAN interface
on the public NIC and a bridge named after the zone, both at MTU 1400, which a
vSwitch carries at most. Every guest is at 1400 and the pod network at 1350.
`pve-2` holds each zone's `.1` and does the SNAT for egress; `pve-1`'s bridges
are layer 2 only. EVPN, and an SDN zone per node, were put to the operator
first, and bridges over vSwitches do the same with less: «si vamos a ahcerlo
asi mas sencillo, adelante, vamos co ello» ([discarded](../discarded.md)). The
bridges and the native Proxmox firewall are OpenTofu's through `bpg/proxmox`;
the gateway's SNAT, forwarding and MSS clamp are lines written by hand on
`pve-2`, explained in `infrastructure`'s
[`docs/zones.md`](https://github.com/0xc0-labs/infrastructure/blob/main/docs/zones.md).

## The service mesh

How traffic between services inside the cluster is encrypted and
authenticated, as it is since 2026-12-06 (operator decision; workspace#349).
The control plane runs, and the application namespaces and Traefik are
meshed, Cauce's staging first (0xc0-labs/gitops#1001 to #1004). What stays
out, the sandbox node and `matchmark-sandboxes` among it, is below. How it is
deployed and operated is `gitops`'
[`platform/linkerd/README.md`](https://github.com/0xc0-labs/gitops/blob/main/platform/linkerd/README.md).

**Linkerd is the platform's service mesh, and the standard for traffic between
services inside the cluster** (operator decision, 2026-12-06; workspace#349:
«lo implementamos y lo utilizamos para todo, como estándar»). It gives mutual
TLS between meshed pods by the identity of each one's ServiceAccount, with
certificates that rotate by themselves, and an authorization policy keyed by
that identity on top of the NetworkPolicies. An application writes no TLS code
of its own for traffic inside the cluster. **Why:** Cauce's API sent every
password and code to its identity provider over plain HTTP inside the cluster
(an accepted risk, workspace#332, until the mesh ended it; decision 12 of
Cauce's `docs/design/identity.md`), and was about to send them to its broker the same
way (workspace#356). The operator first chose TLS for that hop, but a
certificate per service means TLS code in each application and does not scale
to every one of them; a mesh gives all of them the same with none. The route
put to the operator the same day, certificates from Vault's PKI engine, is
[discarded](../discarded.md): «ya que estamos, utilizamos Linkerd».

**It runs the open-source edge releases, pinned by tag and digest, and a bump
is an issue** (operator decision, 2026-12-06; 0xc0-labs/gitops#1000). The
open-source project publishes only edge releases, with no promise of semantic
stability; stable builds are a vendor's, Buoyant Enterprise for Linkerd, which
needs a licence key to run, free under 50 employees and without support. The
operator chose edge, with no Buoyant account and no key. The charts are pinned
by version and every image by tag and digest, and they move together, by hand:
someone opens an issue, reads the release's notes, tries it on staging and
merges the PR. The org runs no Renovate yet ([delivery](delivery.md)), so
nothing proposes a new tag.

**Its CNI plugin is chained into RKE2's Canal, and runs on every node but the
sandbox node** (0xc0-labs/gitops#1000). The application namespaces enforce Pod
Security `restricted`, which refuses the proxy's init container (`NET_ADMIN`),
so Linkerd's CNI plugin sets the redirect rules when the node's CNI creates a
pod's network, after Canal's own entries, and the injector adds no init
container. The plugin takes part in the creation of every pod on its nodes, the
riskiest piece of the set: its rollback is in the README, and its inotify
watches needed the nodes' limits raised (0xc0-labs/infrastructure#360). A node
affinity keeps its DaemonSet off the `sandbox` pool, so that node keeps a plain
Canal chain: **no meshed pod runs there, and `matchmark-sandboxes`, under
gVisor, stays out of the mesh.**

**cert-manager holds the trust anchor and the identity issuer, and
trust-manager distributes the bundle** (0xc0-labs/gitops#1000), after Linkerd's
own guides for cert-manager. The anchor, the issuer and the webhooks'
certificates renew by themselves; the anchor lasts ten years and keeps its key
when it renews, and a new key is a rotation by hand. trust-manager, a new
platform component beside cert-manager, publishes the anchor's certificate as a
ConfigMap that the control plane and the proxies read. The lifetimes and the
rotation, step by step, are in the README.

**The control plane runs in high availability on the `infra` pool** (the
orchestrator's review of 0xc0-labs/gitops#1000, 2026-12-06): three replicas of
identity, destination and the injector, one on each server, with a
PodDisruptionBudget each. A meshed pod cannot start while identity or
destination is down, so a single replica would stop the applications' rollouts
once they are meshed.

**The injector's webhook fails open**, `webhookFailurePolicy: Ignore`, and not
the chart's HA default, `Fail` (the orchestrator's review of
0xc0-labs/gitops#1000, 2026-12-06). It covers every namespace but `kube-system`,
`cert-manager` and those labelled to skip it, so with `Fail` an injector that is
down would stop pod creation across the cluster. The cost is that, while it is
down, a pod can start without its proxy.

**An injected proxy requests 10m of CPU and 20Mi of memory, with a 250Mi limit
and no CPU limit** (the orchestrator's review of 0xc0-labs/gitops#1000,
2026-12-06; 0xc0-labs/gitops#1011). The chart's HA default is 100m of CPU:
about 35 meshed pods, most of them on the two `apps` nodes (4 CPU each, 53 to
55 % requested on 2026-12-06), would reserve about 3.5 CPU for proxies that use
1 to 2m. A namespace or a workload that needs more asks for it with the chart's
annotations, as the README says.

**What it costs**, measured on 2026-12-07, after the sync
(0xc0-labs/gitops#1000): the control plane uses about 470 MiB of memory and 30m
of CPU in all, against the 2.1 CPU and 660Mi its replicas request; the CNI
plugin, 3 to 18 MiB and 1m a node. A meshed client on one node called a meshed
server on another through its Service, and each proxy counted the requests as
mutual TLS, with the other's identity. The added latency is measured per
workload as it is meshed: the proxies report a request's whole time, the
application's included, so the `Linkerd` dashboard in Grafana's `Platform`
folder gives an upper bound, and the comparison is the workload's own, before
and after.

**Every application ships meshed**, in the change that deploys it, as every
application is observable: its Namespace carries `linkerd.io/inject: enabled`,
and its NetworkPolicies admit what the README asks of a meshed namespace. The
ingress, Traefik, is meshed too, so that its hop to the applications is
encrypted. What stays as it is until a later issue decides otherwise: the
platform components that bring their own TLS, Vault, and those that only
collect telemetry. The sandbox node and `matchmark-sandboxes` stay out.

## Access for operators

How people get in to what runs the estate, as it is since 2026-11-26
(operator decisions; workspace#308, #310, #313). **An operator is a member of
one GitHub team, `0xc0-labs/admins`**, and **Cloudflare Access is the one
identity provider in front of the tools**. The operator, who owns the
organization and the Cloudflare account, is one of them; a second person is a
full operator, short of what stays the operator's alone (below).

**Who is an operator.** A member of the team, and the operator's own emails
beside it, which `infrastructure` reads from Vault and which get in with the
one-time PIN when GitHub fails. The members are `.github`'s OpenTofu's, one
line each in its `admins` map
([README](https://github.com/0xc0-labs/.github/blob/main/README.md#the-admins-team)).
The team is also a reviewer of every `production` environment, so a member can
approve a run from `main`; the apply is still a human's.

**The network is WARP**, which reaches the private network and every tool
behind it ([network](network.md)). A device is enrolled through Cloudflare
Access with either login: GitHub, which lets in a member of the team once
Cloudflare confirms it, or the one-time PIN sent to one of the operator's
emails. The Access applications in front of the sites, a front's staging and
each CMS admin, keep the one-time PIN alone, since the sites' viewers log in
there; an admin who needs one is a viewer like anyone else
([discarded](../discarded.md)). How an admin enrolls and who views what are
`infrastructure`'s README:
[How an admin gets in](https://github.com/0xc0-labs/infrastructure/blob/main/README.md#how-an-admin-gets-in)
and
[Hostnames behind Access](https://github.com/0xc0-labs/infrastructure/blob/main/README.md#hostnames-behind-access).

**Vault, Grafana and Argo CD sign people in through Cloudflare Access, as an
OIDC provider**, one Access application each. **Admission is Cloudflare's**:
each application admits who WARP enrollment admits, through the same reusable
policy, and each tool makes an administrator of whoever arrives. Vault's
`oidc` method gives the policy `admin`, for 8 h renewable to 24 h; Grafana
gives the role `Admin` through `auth.generic_oauth`; Argo CD's default policy
is `role:admin`, with Dex off. **The tools do not check the team** because they
cannot: the token Cloudflare issues carries `email`, `name`, `sub`, `aud` and
`iss`, and no team (measured on 2026-11-26). And deciding once, in one place,
is the point: adding or removing a person touches none of the tools. Each
client's ID and secret are a secret in Vault, which the operator carries from
`infrastructure`'s OpenTofu state
([Carrying the OIDC clients into Vault](https://github.com/0xc0-labs/infrastructure/blob/main/README.md#carrying-the-oidc-clients-into-vault)).
The tools' side is in each repo's README: `vault`'s
[Admins log in through Cloudflare Access](https://github.com/0xc0-labs/vault/blob/main/README.md#admins-log-in-through-cloudflare-access),
the [`argocd` role](https://github.com/0xc0-labs/infrastructure/blob/main/ansible/roles/argocd/README.md)
of `infrastructure`, and `gitops`'
[`kube-prometheus-stack`](https://github.com/0xc0-labs/gitops/blob/main/platform/kube-prometheus-stack/README.md#grafana).

**The cluster signs people in through Cloudflare Access too**, in Headlamp and
with `kubectl`. Headlamp has a sign-in with Cloudflare; `kubectl` opens the
browser through the plugin `kubectl oidc-login`; and both use one Access
application, a fourth, for the cluster. The API server trusts that
application's tokens through a structured authentication configuration, which
`infrastructure`'s `rke2_server` role writes: the username is the token's
email, and every login is in the group `admins`, which `gitops`'
`platform/cluster-access` binds to `cluster-admin`. **The group is a constant**
for the reason the other three tools do not check the team: Cloudflare's token
carries no team, and admission is Cloudflare's. **PKCE is on everywhere.** The
application is a public client, so `kubectl` holds no secret, and Cloudflare
then requires a code challenge of every request to it, Headlamp's included
(it refused Headlamp's first, on 2026-11-26: "code_challenge is required for
this client"). Headlamp does hold the client's secret, in Vault at
`platform/headlamp/oidc`, which the operator carries as the other tools'
([Carrying the OIDC clients into Vault](https://github.com/0xc0-labs/infrastructure/blob/main/README.md#carrying-the-oidc-clients-into-vault)).
The sign-in is `gitops`'
[`platform/cluster-access`](https://github.com/0xc0-labs/gitops/blob/main/platform/cluster-access/README.md#signing-in-with-kubectl),
and the API server's side is `infrastructure`'s
[`rke2_server` role](https://github.com/0xc0-labs/infrastructure/blob/main/ansible/roles/rke2_server/README.md#the-api-servers-authentication-configuration).

**The fallbacks are a personal client certificate and Headlamp's tokens**, for
when Cloudflare is not reachable. The certificate is in the group `admins`,
valid 30 days and approved by an existing admin
([procedure](https://github.com/0xc0-labs/gitops/blob/main/platform/cluster-access/README.md#a-personal-client-certificate)).
Headlamp's tokens are those of two ServiceAccounts, an administrator and a
viewer, which an admin makes with `kubectl`
([`admin.yaml`](https://github.com/0xc0-labs/gitops/blob/main/platform/headlamp/admin.yaml)).
Kubernetes cannot revoke a client certificate, so access with one ends when it
expires, not when the person leaves the team. For a Cloudflare login it ends
when its token expires: a person removed from the team signs in no more, and a
token already issued works until then.

**When Cloudflare fails**, Vault takes a login with GitHub: a member of the
team, with a personal token and the same policy `admin`. It is a token, not a
button, which is why it is the fallback and not the way in. Grafana and Argo CD
keep their local `admin` accounts, with their passwords in Vault
(`platform/grafana/admin`, `platform/argocd/admin`). The login is `vault`'s
[Admins log in with GitHub: the fallback](https://github.com/0xc0-labs/vault/blob/main/README.md#admins-log-in-with-github-the-fallback).
The cluster's fallbacks are the ones above.

**What stays the operator's alone**: Vault's unseal keys and root token, and
the `ops/` engine, which the `admin` policy does not reach; changing a Vault
policy or role other than by a reviewed pull request, since the `admin` policy
reads policies and roles and writes neither (whoever can write either can grant
themselves anything); the organization's ownership; the Cloudflare account; and
writing and rotating secrets, by hand ([secrets](secrets.md)). The `admin`
policy does let a login write the KV engines `platform/`, `apps/` and `ci/`, so
the last is kept by this rule, not by the policy.

**Adding or removing a person** is one line of `admins` in `.github`'s
`environments/prod/terraform.tfvars` and its run from `main`, behind approval.
The tools follow, as none keeps a list. What does not follow at once is a
client certificate, until it expires, and a session already open, until it ends
(Vault's token lasts 8 h and renews up to 24 h; a login to the cluster, until
its token expires).

What the operator decided, on 2026-11-26:
- **A full operator** (workspace#308): the second person operates with full
  access, with the exceptions above: «Operador completo».
- **The team's name** (workspace#308): «pondría admins».
- **Plane and Proxmox are left out for now** (workspace#308): «plane ni
  proxmox de momento no».
- **Cloudflare Access as the provider of the three tools** (workspace#310):
  «hacemos los 3 de una». Vault's GitHub method had turned out to need a
  personal token: Vault signs in with a button only through OIDC, and GitHub is
  not an OIDC provider for people. GitHub sign-in direct from Grafana and from
  Argo CD's Dex, which was tried first, and on the sites' Access applications,
  is [discarded](../discarded.md).
- **The client certificates' own component** (workspace#308): the binding of
  the group `admins` is `cluster-access`, a component of its own, so that
  removing another one, Headlamp for one, does not take the admins' access with
  it. He left the choice to the orchestrator: «cámbialo si ves que es mejor».
- **The cluster through Cloudflare Access, in Headlamp and with `kubectl`**
  (workspace#313): Headlamp had answered 401 to 10,028 requests in the 24
  hours before, from tabs left open with an expired 8-hour token (measured on
  2026-11-26), and the operator asked how to stop making tokens for it: «yo
  genero muchos tokens para entrar a headlamp». He decided for Headlamp and
  `kubectl` together: «si venga montalo». The servers' change went in two
  steps (0xc0-labs/infrastructure#341 and #342): the restart, the only one,
  took a configuration that trusts nobody, and the issuer was added
  afterwards, which the API server reloads by itself and ignores if it is
  wrong, so a mistake in it is no outage.

## Cauce's identity provider

How the people of an application sign in to it, as it is since 2026-12-04
(operator decisions; workspace#332), and since 2026-12-05 on the application's
own pages. It is not how an operator gets in, which stays Cloudflare Access
([above](#access-for-operators)). Cauce's staging runs its own Zitadel, with no
public name; production has no instance yet.

**The provider has no public name, and nothing of it is routed from the
Internet** (operator decision, 2026-12-05; 0xc0-labs/cauce#273; applied on
2026-12-06, 0xc0-labs/gitops#971). Inside its namespace it is reached only by
Cauce's own pieces, by the identity of each one's ServiceAccount: the API, the
identity broker and the setup Job. The operator reaches its console over WARP,
at `cauce-id-staging.int.0xc0.cc` ([network](network.md)). A machine's token,
when machines are built, goes through Cauce's own route and not the
provider's (decision 14 of Cauce's identity design, 2026-12-07;
0xc0-labs/cauce#400), so no path of the provider's is public for machines.
Single sign-on with a company's own identity provider, not built, would route
that provider's return paths, exact ones, on Cauce's own origin
([section 3.3](https://github.com/0xc0-labs/cauce/blob/main/docs/design/identity.md#33-what-must-be-reachable-from-outside-and-whether-idp-is-possible)
of the same design). **There is no Login V2 deployed for Cauce**: no person
meets a page of the provider, and the console, which is the operator's alone,
signs in on the login built into Zitadel's binary.

**The provider is Zitadel, self-hosted in the cluster, and not Ory** (operator
decision, 2026-12-04; workspace#332, on the reasons put to him on 2026-12-03).
It runs in the cluster like the rest of the platform, its data in the org's own
PostgreSQL and its secrets in the org's own Vault. Zitadel brings, in one
service with one database, what an application with companies and their people
needs: organizations, roles per project assigned to the users of each
organization, its own sign-in pages with invitations and a second factor,
clients and scopes, and one API for all of it, with a console besides. Ory gives
the same only as three or four services to run, each with its own database,
with no sign-in pages of its own, and with organizations and single sign-on per
company in its paid version ([discarded](../discarded.md)). Matchmark's design
had already planned on Zitadel
([Identity and administration](https://github.com/0xc0-labs/matchmark/blob/main/docs/platform/workspaces.md#identity-and-administration)).

**One instance per product and per environment, shared with nothing**
(operator decision, 2026-12-04; workspace#332). Each has its own people, its
own master key and its own database, so that an upgrade, a restore or a rotated
key on one touches no other product and no other environment, and an upgrade
is tried on staging's before production has an instance at all. One Zitadel
for several products is [discarded](../discarded.md).

**It lives in the application's own namespace and Argo CD Application,
`cauce-staging`, and not in one of its own** (operator decision, 2026-12-04;
workspace#332). The application's setup Job mounts a Secret that the instance
writes at its first start, and a Secret does not cross namespaces. Its recipe
is in `gitops`, `apps/cauce/base/zitadel`, which every instance shares, with
one directory per environment, `apps/cauce/staging/zitadel` for staging: an
environment gets an instance by including its own, and production includes
none.

**Its database is one more on the shared PostgreSQL**, with a role of its own,
and the nightly dumps cover it like every application's. **The master key is
the one thing a dump cannot restore**: Zitadel encrypts what it stores with it,
the dump holds the data and not the key, and a restore with another key leaves
an instance that cannot decrypt its own keys. The key is the operator's to
write: the instance reads it from Vault, and a second copy is kept outside the
cluster, as `vault`'s
[README](https://github.com/0xc0-labs/vault/blob/main/README.md#secrets-the-standard)
asks ([secrets](secrets.md)).

**There is no Terraform for its configuration** (operator decision,
2026-12-04; workspace#332): «nada de Terraform para esto». The application
configures what is its own in Zitadel through Zitadel's API, in a setup step
that can run again and again, and the application's own administration manages
organizations, users and roles. What the product's people change while it runs
is the application's to manage, not an OpenTofu root's. Terraform for it is
[discarded](../discarded.md). The two credentials Zitadel generates for that
step are written to Vault by the Job itself, an exception to the operator
writing every value ([secrets](secrets.md)).

**An instance has one path of configuration: a seed that holds the minimum to
start safely, and the setup step that keeps everything else** (operator
decision, 2026-12-04; workspace#332). The seed is the provider's first-instance
settings, which it reads once, when the instance is first made, and never
again. It holds what the setup step needs to get in and what must hold from the
first second: the instance and its first organization, the break-glass owner,
the bootstrap machine user with its key, and the two closures of registration,
no self-registration and no public organizations. The setup step is the
application's own Job, run on every deploy, and it keeps everything else of the
instance: the project, its roles and its application, the staff organization
and its first administrator, the sign-in rules, the words and look of the mails
it sends, and the mail provider with its credentials. It finds what exists,
makes what is missing, changes only what differs and writes nothing when the
instance is already as its configuration says; it also checks what the seed set
and puts it back if it was changed. **A live change goes through a deploy**: a
new key for the mail is a new value in Vault and a deploy. **An instance is
never made again to change it**, and the console is for looking and for
emergencies.

The reason is what staging showed: its instance was made with a mail provider
that had no credentials, because the provider's release reads them from a
place its own example configuration does not show, and what the seed sets is
read once, so the only repairs were the console, by hand, or making the
instance again. The operator would not take the second as a way of working,
because it «puede ser un precedente para el futuro… y es peligroso». Asked what
should be done instead, he took up the orchestrator's proposal in its own
words, «lo coherente sería que la semilla creara solo lo mínimo para arrancar y
que todo lo demás, SMTP incluido, lo mantuviera el Job. Así habría una sola
vía, que además sirve para cambios en vivo», and added his own: «habría que ver
esto, sí, para que sea escalable y mantenible». It replaces the mail provider
and the rule on its sender's domain being part of the first-instance settings.
The seed's recipe is `gitops`' own, in its
[`apps/cauce/README.md`](https://github.com/0xc0-labs/gitops/blob/main/apps/cauce/README.md#the-first-instance).

**Where an environment has its instance, the provider is a required dependency
of the application** (operator decision, 2026-12-05; 0xc0-labs/gitops#945):
«no entiendo, Zitadel es una dependencia necesaria, si no funciona, Cauce
tampoco». Three things follow. **The application's pieces cannot start without
the provider's settings**: each reads them from references that are not
optional, so a pod without them does not start and Kubernetes says which one is
missing, and no piece runs there with the provider quietly off. **A deploy
follows the dependency**: the application's migration first, since the setup
step writes the first administrator into the application's tables, then the
instance, then the identity setup step, and only then the application's pieces.
A deploy whose instance or setup fails does not roll the application's new
version, and the version before keeps serving. **A running application does not
fall with the instance**: the sessions are the application's own, so no piece's
readiness waits on the instance, whoever is signed in keeps working, and only a
new sign-in fails, with a message that says so. An environment that includes no
instance, production for now, has none of this and renders as it did.

The orchestrator had asked for the settings to be optional, so that the pieces
would start with the provider off while the credentials did not yet exist. The
operator refused it: a piece that runs where nobody can sign in, with nothing
saying so, is worse than one that does not start, and the first deploy of an
environment is solved by the order of the deploy, not by leniency. It reverses
the rule of 0xc0-labs/gitops#898, that a failure of the instance never held the
application's delivery, which held while the instance was an addition under
trial and the application had to keep taking its release candidates. The
decision keeps a distinction: a missing setting stops a piece before it
serves, and an instance that goes down while the application runs takes
nobody out of a session they already hold.

**People sign in on Cauce's own pages, and the provider only validates**
(operator decision, 2026-12-05; 0xc0-labs/cauce#273, which reverses the one of
2026-12-04 that sent them to Zitadel's own pages, branded). The form, the
second factor, accepting an invitation and a forgotten password are the
application's pages, on its own origin: its server asks the provider to check
what a person types, and the provider keeps the people, their credentials, their
second factors, the organizations and the roles, and goes on issuing the
tokens. The operator's words: «el formulario tiene que estar en Cauce y
Zitadel únicamente valida». A second factor is mandatory (operator decision,
2026-12-04), except where an instance that runs the demo turns it off
([accepted risks](../accepted-risks.md)). The password crosses Cauce's server
for the length of one call, over [the mesh](#the-service-mesh), and the key that
signs a person in is held by the identity broker, a second Deployment of the
API's image, and not by the Internet-facing API (operator decision, 2026-12-06;
0xc0-labs/cauce#244): what the broker's own pod can do is an
[accepted risk](../accepted-risks.md).

**The application's administration manages the organizations and their people**
(0xc0-labs/cauce#386, 0xc0-labs/cauce#388), through the provider's API with a
credential narrower than the owner's: an administrator creates an organization
with its first person and manages the people of each, and whoever manages users
in an organization manages that organization's alone. The provider's console is
for looking and for emergencies.

**Its pin is the instance's own, and a rollback is a restore** (operator
decision, 2026-12-04; workspace#332). The images, each by tag and digest, and
the chart's version live in the instance's own recipe, outside the pin of the
application's images and its `release` that the promoter reads: nothing
promotes it, and the operator moves it by a pull request of its own. An
upgrade is tried on staging first. Zitadel migrates its schema forward at each
start and does not undo it, so an older version cannot run on a database a
newer one has touched: **a rollback is a restore of the dump, with the version
it was made with, never a downgrade**.

**Its mail goes through Resend, from an address on `0xc0.cc`** (operator
decision, 2026-12-04; workspace#332). Resend is already the org's mail
provider and `0xc0.cc` is already verified there, and a person's sign-in mail
is the platform's own, which leaves from `0xc0.cc` (email, above), not a
site's.

**Before production, the operator reviews Zitadel's licence, AGPL, with a
lawyer** (2026-12-04; workspace#332). The review is his, and it is open: until
it is done, production gets no instance.

How the instance is built and operated, its secrets and its first start are
`gitops`' own, in its
[`apps/cauce/README.md`](https://github.com/0xc0-labs/gitops/blob/main/apps/cauce/README.md#identity);
the Vault side is `vault`'s
[README](https://github.com/0xc0-labs/vault/blob/main/README.md#secrets-the-standard).

## The admin, for the people who edit

The reason for the switch from Payload binds every capability of a site's
Strapi (operator decision, 2026-10-21; workspace#203): the editors, a site's
founders today and a client later, run the whole site from the admin
without help, in the language each picks in their profile, Spanish by
default and English complete (operator decision, 2026-10-22;
workspace#209). Strapi still stores content as content types; what
makes its admin friendly is configured, and part of it is written as the
site's own admin pages. Every capability brings its admin part, in the same
change:

- **Their words, in their language**: every content type, field and block
  has a display name and a help text that says what it does on the site, in
  Spanish and in English; errors read in plain words in the user's
  language. A list field's options are shown as stored, since Strapi does
  not translate them. Spanish lives in the site's views, English beside it
  in the site's translations, and each shared plugin carries both; the
  translation ids are in the
  [`strapi-plugin-admin-setup` README](https://github.com/0xc0-labs/packages/tree/main/packages/strapi-plugin-admin-setup#readme).
- **Only what they use**: internal types (magic links, Stripe events,
  plumbing) are hidden from the Content Manager. An Editor role sees
  content, members and forms, never settings or a key's value; the operator
  is the super admin.
- **Views laid out for the task**: field order, widths, groups and list
  columns chosen per type. The layout lives in the repo and is applied at
  startup, so every environment matches; nothing is configured by hand in
  one environment only.
- **A page builder that reads like the page**: blocks with names, icons and
  a one-line description in the user's language, and Strapi's Preview
  beside the form showing the real front.
- **Actions where the thing is**: buttons in the edit view, through Strapi's
  injection zones, such as resending a member's sign-in link.
- **Integraciones**: a settings page of the site's own, one card per
  capability (payments, video, community, mail, marketing, storage), with
  its state (configured, missing, failing), a button to test the connection,
  help on where each key is found at the provider, and who set it and when,
  never the value.
- **Inicio as a dashboard**: widgets on Strapi's home with new members,
  active subscriptions, the latest form submissions, the next event, and any
  integration missing or failing.

## Templates

Every VM clones a template baked by Packer (operator decision, 2026-09-24).
Each chain starts from an official cloud image, which OpenTofu imports through
the Proxmox API as a raw template that no VM clones:

- **Debian**: `debian-13-cloud` → `debian-13-base` (the `base` role: guest
  agent, SSH hardening) → `debian-13-runner`.
- **Rocky**, for the RKE2 nodes: the Rocky cloud image → its base template,
  with the same `base` role, which then supports both families.

What is per VM or secret, the VM's role included, stays with cloud-init and
Ansible.

Templates carry no version. Each takes a fixed VMID from its range (operator
decision, 2026-09-29): 9000-9099 for the raw images, 9100-9149 for Packer's,
and that ID plus 50 for a template's next build. VMs keep the VMIDs Proxmox
assigns. Everything still finds a template by name. A rebuild builds
`<name>-next` beside the template and swaps it in only once it succeeds,
keeping its VMID (infrastructure#207); VMs are full clones and ignore later
changes to their template, so moving one onto a rebuilt template is a
deliberate `rebuild`.
