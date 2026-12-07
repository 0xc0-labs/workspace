# Secrets

Part of the closed design ([the index](../design.md)): not reopened without
an explicit decision from the operator.

**Every secret lives in Vault, and none in a repo** (operator decision,
2026-10-01, .github#6), not even encrypted. SOPS, which held them until then,
is gone.

- **Layout:** the engines by trust boundary (`ci/`, `platform/`, `apps/`) and
  `ops/` for people; the paths, the shared rule and one service per path are
  under Vault in [platform](platform.md).
- **CI:** each job logs in with GitHub's OIDC token. There is one JWT role per
  repo, bound to its repository and to `.github`'s reusable workflows on
  `main`, and a policy that names what it reads. No Vault credential and no
  Actions secret is stored anywhere.
- **The cluster:** each component reads through Vault Secrets Operator, with a
  Kubernetes auth role per namespace, except a site's Strapi, which reads and
  writes its integrations' keys itself ([platform](platform.md)). What RKE2
  and ArgoCD boot with, Ansible reads from Vault in CI.
- **Locally:** the scripts read Vault with the operator's token (`vault login
  -no-print`, over WARP), into the environment only.
- **Writing and rotating:** the operator does it by hand, in Vault (`vault`
  repo, README), except a site's integration keys, which its admin enters in
  its Strapi, and the two credentials of Cauce's staging Zitadel, which its
  setup Job writes (below). The Cloudflare token is the one credential that
  crosses engines: one copy in `ci/shared/cloudflare` and one in
  `platform/shared/cloudflare`, rotated together.
- **The exception to the operator writing every value: the two credentials
  Zitadel itself generates for Cauce's staging** (operator decision,
  2026-12-04; workspace#332). The application's setup Job writes them to Vault,
  so that no person handles them. It does so through a Vault role that can
  create and update one path and read nothing, bound to one ServiceAccount: its
  policy is
  [`policies/cauce-staging-identity-setup.hcl`](https://github.com/0xc0-labs/vault/blob/main/policies/cauce-staging-identity-setup.hcl)
  in `vault`, and it cannot read the value back, list, or touch another path.
  Every other secret of that instance, the master key included, is still the
  operator's to write
  ([platform](platform.md#cauces-identity-provider)). The role and the paths
  are `vault`'s README,
  [Secrets: the standard](https://github.com/0xc0-labs/vault/blob/main/README.md#secrets-the-standard).
- **The second exception: the two passwords of the orchestrator's users in
  Cauce's staging** (operator decision, 2026-12-07; workspace#360). The
  orchestrator generates each straight into Vault, at
  `apps/cauce-staging/orchestrator`, and never shows it, and its capture tool
  reads them back to sign in
  ([`tools/cauce-staging-look`](../../tools/cauce-staging-look/README.md)).
  The risk, what limits it and what ends it are in
  [accepted risks](../accepted-risks.md).
- **Outside Vault:** what restoring Vault takes cannot live in it. The unseal
  keys and root token, PBS and its Storage Box, Hetzner Robot and Rescue,
  Proxmox `root@pam`, RustFS admin, and the Cloudflare, GitHub and Resend
  accounts with their 2FA are kept in the operator's password manager and an
  offline copy (`vault` README, "Recovery credentials: outside Vault").
  Outside Vault for another reason, the bootstrap machine key of Cauce's
  staging Zitadel: Zitadel writes it to a Kubernetes Secret at its first start,
  so it never passes through a person or through Vault, and it is an
  [accepted risk](../accepted-risks.md).
