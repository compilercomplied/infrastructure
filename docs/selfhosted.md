# Application constraints

Configuration lives in the [workloads](../iac/workloads/selfhosted/).

## Recovery and credentials

The first [HealthLog](../iac/workloads/selfhosted/healthlog/index.ts) account
owns the instance. Its owner must enter the setup token before signing in with
a verified Keycloak identity. Closing registration in HealthLog also prevents
new Keycloak users from getting accounts. Preserve the original encryption key
in Pulumi state alongside database backups. A replacement key cannot decrypt
existing records.

Memos retains administrator password access for SSO outages. Regular users need
an explicitly provisioned identity: registration is disabled to prevent duplicate
accounts with separate notes and API tokens. Preserve both the provider UID and
subject when restoring identity records; email alone does not identify the account.
Memos treats mounted configuration as authoritative, so console edits cannot
replace changes to the [deployment configuration](../iac/workloads/selfhosted/memos/index.ts).

ntfy publisher tokens should be separate from administrator credentials and
restricted to their topics. Preserve tokens and ACLs with its auth database.
The iOS wakeup relay is a delivery dependency; clients fetch notification content
from the homelab.

See [identity constraints](keycloak.md), [Doop](doop.md), [Pulp](pulp.md), and
[Codex desktop recovery](codex-desktop.md) for application-specific limitations.

On a fresh Home Assistant volume, complete owner setup with the Keycloak username
`gdario`. The [OIDC configuration](../iac/workloads/selfhosted/home-assistant/index.ts)
links by exact username and requires an existing Home Assistant account. Create
additional local accounts only for approved Keycloak users before they sign in.
If you restore a configuration from outside this deployment, merge in its
`auth_oidc` settings before serving traffic. Readiness depends on the integration
loading so a restore cannot silently fall back to local login.

## Container compatibility

Changing shared users, capabilities or filesystem permissions can break startup
and access to existing PVCs. Keep exceptions beside the affected workload.
Tandoor's upstream entrypoint owns migrations, static collection and bundled
server startup; replacing it would duplicate that lifecycle.

Desktop and agent workloads retain nested-runtime exceptions. Privileged Docker
sidecars are not confined by pod-level seccomp.
