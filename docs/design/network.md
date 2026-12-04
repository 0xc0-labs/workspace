# Network

Part of the closed design ([the index](../design.md)): not reopened without
an explicit decision from the operator.

## Addressing

| Group    | Supernet     | Zones          |
|----------|--------------|----------------|
| control  | 10.10.0.0/22 | mgmt .0, ci .1 |
| platform | 10.10.4.0/24 | platform       |

Three zones (operator decision, 2026-09-24): `mgmt` and `ci`, which build and
reach everything else and never depend on it, and `platform`, which holds the
Kubernetes cluster and its load balancer. Separation inside the cluster is by
namespace and NetworkPolicy, not by zone.

Reserved so they never overlap:
`10.11.0.0/16` a second node's own zones, unused: the second node carries the
same zones over the vSwitches · `10.20.0.0/16` Hetzner Cloud and vSwitch, of
which `10.20.0.0/24` is the nodes' link · `10.42.0.0/16` RKE2 pods ·
`10.43.0.0/16` RKE2 services · `10.66.66.0/24` future lab.

## Machines

The VMs and the container, their roles, sizes, addresses and the node each
runs on:
[`infrastructure/docs/zones.md`](https://github.com/0xc0-labs/infrastructure/blob/main/docs/zones.md). What follows is why
they are so.

**The three RKE2 servers are identical** (operator decision, 2026-09-27): each
runs the control plane and etcd, and takes workloads. In Kubernetes the role is
configuration, not a different machine; three servers keep etcd's quorum
through the loss of one VM.

**Capacity grows with agents; etcd stays at three servers** (operator
decision, 2026-09-30). An agent runs workloads only, with no control plane or
etcd: a fourth server would tolerate no more failures than three, and two
would tolerate none. The agents are `vm-rke2-04` to `-06`, in the `apps` and
`sandbox` pools, which [platform](platform.md) sizes and places. On `pve-2`
they add capacity, not availability.

**Outside the cluster, deliberately:** the vm-access pair is the admin way in,
and the vm-ci pair builds and changes the infrastructure, the cluster included.
Neither may depend on what it has to fix.

**Two CI VMs, identical** (operator decision, 2026-09-29): CI keeps running
while one is down, and a job on one can rebuild the other, so no rebuild of a
CI VM has to run from the laptop.

**The RKE2 nodes run Rocky Linux 10**, the latest release RKE2 supports
(RHEL 10 and its derivatives, with the package that allows `nf_conntrack`;
operator decision, 2026-09-24). They clone their own template chain, from the official
Rocky cloud image, as the Debian VMs do from theirs.

**The load balancer is deployed with the cluster**: the same OpenTofu module
creates the nodes and the two LB VMs, and Ansible writes HAProxy's backends from
the node list. HAProxy fronts the Kubernetes API (6443, 9345) and the ingress
NodePorts; keepalived moves its VIP between the two VMs.

**Two Proxmox nodes, and one of them routes** (operator decisions, 2026-11-23
to 2026-11-25; workspace#285). `pve-2` holds `.1` in every zone and, with it,
forwarding, the SNAT and the MSS clamp: it is the router and the firewall.
`pve-1` carries the same bridges with no address on them. Each zone is a Hetzner
vSwitch, and on each node a VLAN interface of `eno1` and a plain bridge named
after the zone, both at MTU 1400, which a vSwitch carries at most; every guest
is at 1400 and the pod network at 1350. There is no SDN (operator decision,
2026-11-23). `eno1` keeps the public IP, and egress is SNAT through `pve-2`'s
`eno1`, to its public address, `142.132.139.52`. Hetzner drops unknown MACs on
the public interface, so guests are never bridged onto it, only onto their
zone's VLAN interface. How each piece is laid out is `infrastructure`'s:
[`docs/zones.md`](https://github.com/0xc0-labs/infrastructure/blob/main/docs/zones.md)
and
[`docs/architecture.md`](https://github.com/0xc0-labs/infrastructure/blob/main/docs/architecture.md).

**Egress is `pve-2`'s alone, with none per node** (operator decision,
2026-11-25; workspace#285): «ok si es mejor así». A guest on `pve-1` leaves
through `pve-2` as well, so it loses its egress while `pve-2` is down
([accepted risks](../accepted-risks.md), [discarded](../discarded.md)).

**The base services run in `ct-base-01`**, an unprivileged LXC on `pve-2`, in
zone `ci`, at `10.10.1.30`, with no Docker anywhere (operator decision,
2026-11-24; workspace#285): «mejor lxc, puedes montarlo en el pve-2?».
OpenTofu makes it and Ansible configures what runs in it, from the pipeline:

- **Traefik** — reverse proxy for the Proxmox UI, PBS and RustFS (`pve`,
  `pbs`, `s3` and `s3-console`, under `0xc0.cc`).
- **RustFS** — S3-compatible store holding the OpenTofu state (`s3.0xc0.cc`).

It is in `ci`, not `mgmt`: the runners reach RustFS, and nothing enters `mgmt`
from another zone but SSH from the CI VMs. After a disaster it is restored from
PBS first, since it holds the state. Its operation is in `infrastructure`'s
[README](https://github.com/0xc0-labs/infrastructure/blob/main/README.md#ct-base-01-traefik-and-rustfs).

**PBS** stays on `pve-2`'s host, outside IaC: backups, with the datastore on a
Hetzner Storage Box.

## Transit

The matrix that decides is the `transit` variable in
`infrastructure/environments/prod/terraform.tfvars`: the `zone-firewall` module
computes every rule from it, and
[`infrastructure/docs/zones.md`](https://github.com/0xc0-labs/infrastructure/blob/main/docs/zones.md) explains it, port by
port.

Inside `platform`, the cluster needs more than TCP (VXLAN for the pod network,
VRRP for keepalived), so each entry in the matrix can name its protocol.

Each node is on a DROP policy, with the same rules: 22 and 8006 from `mgmt`,
8006 from `ci`, the metrics port from `platform`, and 8007, PBS on the host
that routes, from `ct-base-01` alone among the guests (Traefik towards PBS) and
from the other node, for its guests. From the internet only SSH, as
break-glass (operator decision, 2026-09-26): the Hetzner firewall keeps it
closed until the operator opens it, and sshd is key-only. No zone reaches 443
on a node: Traefik (Proxmox UI, PBS, RustFS) is in `ct-base-01`, reached over
WARP, where Gateway resolves its hostnames to the container's address,
`10.10.1.30`. If WARP breaks, the way back is that SSH on either node, then the
Hetzner Rescue system.

No other zone initiates towards mgmt, with two exceptions: SSH from the CI VMs'
addresses, not the whole `ci` zone, so the pipeline can run the vm-access
playbook (operator decision, 2026-09-29); and TCP 20241 from `platform` to
`vm-access-01` and `vm-access-02` alone, for Prometheus to read the admin
tunnel's connector metrics (operator decision, 2026-11-26). The rule in code is
[invariant 5](https://github.com/0xc0-labs/infrastructure/blob/main/docs/zones.md#invariants)
of `infrastructure`'s `docs/zones.md`.

## Flows

- **Web**: Cloudflare → public tunnel → cloudflared on the LB VMs → HAProxy
  (layer 4) on 443 → NodePort → Traefik, with CrowdSec's bouncer → service.
  cloudflared talks HTTPS to Traefik and checks its certificate, with the
  request's host as SNI. The client's address reaches Traefik as
  `CF-Connecting-IP`, trusted only from `platform`.
- **TLS** (operator decision, 2026-09-29): it ends at Traefik, on both paths,
  with a Let's Encrypt wildcard per domain (`*.d` and `d`) from cert-manager,
  through DNS-01 challenges in Cloudflare. Port 80 only redirects to HTTPS.
  Domains: those in `public_domains` (`infrastructure`'s
  `terraform.tfvars`).
- **Public names**: the tunnel serves every name of the domains in
  `public_domains`, but a name is public only once external-dns gives it a
  record (a proxied CNAME to the tunnel), which it does only for an HTTPRoute
  annotated `gateway.0xc0.cc/public: "true"`. Only zones in the tunnel's own
  Cloudflare account can be public: a CNAME to it from another account's zone
  fails at the edge (1014), so every public zone lives in that account
  (`offby1.cc` was moved into it). external-dns is part of the platform
  on purpose (operator decision, 2026-09-29).
- **Portals** (Grafana, ArgoCD, Headlamp): internal, reached only over WARP.
  None has a public record, and none is published behind Cloudflare Access
  (operator decision, 2026-09-29). Who signs in is another matter: Cloudflare
  Access is the OIDC provider of Grafana, Argo CD and Vault, and of the
  cluster, in Headlamp and with `kubectl`
  ([platform](platform.md#access-for-operators)).
- **A front's staging behind Access** (operator decision, 2026-10-13;
  workspace#176): a front's staging can be published on a
  public name of its own domain, `staging.<domain>`, behind a Cloudflare
  Access application, for people without WARP. The first is
  `staging.artistlabco.com`, for ARTIST LAB's founders. Its viewers log in
  with a one-time PIN sent to their email, and the session lasts 24 hours.
  The application and its policy are OpenTofu's, in `infrastructure`. The
  viewers are an Access group that the operator manages in Cloudflare's
  dashboard: OpenTofu creates the group and ignores its membership, so
  adding a person needs no change in any repo. The Access application exists
  before the name has a public record: `infrastructure` is applied before
  `gitops` routes the name. The internal name ([delivery](delivery.md))
  stays. Nothing else is published this way but a site's CMS admin
  ([platform](platform.md)).
- **Cauce's staging, public with no Access** (operator decision, 2026-12-03;
  workspace#329): the one exception to the rule above. Cauce's staging is
  published at `cauce-staging.0xc0.cc`, a public name like `cauce.0xc0.cc`,
  with no Cloudflare Access application in front: it is behind the
  application's own sign-in and asks not to be indexed. The reason is that it
  runs the demo, whose guests enter by a link, not through an Access login.
  It is an exception, and nothing else is published this way but its identity
  provider's sign-in name, below: any other staging stays internal or goes
  behind Access.
- **Cauce's identity provider, on two names** (operator decisions, 2026-12-04;
  workspace#332): the staging instance of Zitadel
  ([platform](platform.md#cauces-identity-provider)) answers on
  `cauce-id-staging.0xc0.cc` and on `cauce-id-staging.int.0xc0.cc`, and they
  are two because the people who sign in and the operator who runs it are not
  on the same path.
  - **`cauce-id-staging.0xc0.cc` is public, with no Cloudflare Access
    application**, and serves the sign-in pages and OpenID Connect and nothing
    else: Traefik's route forwards the Login UI, the discovery document, the
    OAuth and OIDC endpoints and the branding assets, and answers `404` on the
    console and the management API. The people it serves sign in there, on
    Zitadel's own pages, and need no WARP, so Access in front would put a second
    login before the first. It is rate-limited and sends `X-Robots-Tag:
    noindex, nofollow`.
  - **`cauce-id-staging.int.0xc0.cc` is the console, over WARP only**, on the
    internal path like every portal, where the operator signs in as the
    instance's owner. The console and the management API are not on the public
    name.
  - **Production's will be `cauce-id.0xc0.cc`.** The names sit one level under
    `0xc0.cc` and not at `id.cauce.0xc0.cc`, which the operator chose first and
    changed on learning its cost (operator decision, 2026-12-04): a second
    level under `0xc0.cc` needs Cloudflare's paid certificate add-on, where the
    first level is covered by the certificate Cloudflare already presents.
  - How the routes are written, and which paths each serves, is `gitops`':
    [`apps/cauce/README.md`](https://github.com/0xc0-labs/gitops/blob/main/apps/cauce/README.md#identity).
- **Internal services** (operator decision, 2026-09-30): a path of their own,
  separated by network. A second VIP on the LBs, `10.10.4.9`, sends its 443
  to Traefik's `internal` entrypoint; Cloudflare Gateway resolves every
  `*.int.0xc0.cc` name to it for WARP devices, and those names have no public
  record. The public tunnel only ever targets the public VIP, so nothing from
  the internet reaches the internal path. Headlamp, the Kubernetes UI, is
  one, at `headlamp.int.0xc0.cc`, where people sign in through Cloudflare
  Access and a token is the fallback
  ([platform](platform.md#access-for-operators)). The internal path has no
  WAF: CrowdSec's bouncer is on the public entrypoint only.
- **Admin**: WARP → admin tunnel → either vm-access connector → any zone. The
  Kubernetes API, SSH, Vault, Proxmox, PBS and RustFS are reached **only** this
  way, never through the public tunnel.
- **Deploy**: infrastructure through the runners on the CI VMs (Proxmox API,
  SSH), OpenTofu, Packer and every Ansible playbook alike (operator decision,
  2026-09-29): `--check`/plan on the PR, the real run on merge behind manual
  approval. Nothing is applied from the laptop but the two bootstraps that
  create CI's own access (`.github`'s and `vault`'s first applies;
  [platform](platform.md)). What runs in the cluster goes
  through ArgoCD, from the `gitops` repo.
- **Egress**: guest → `.1` of its zone, on `pve-2` → SNAT behind `pve-2`'s
  public address, `142.132.139.52`, whichever node the guest runs on.
