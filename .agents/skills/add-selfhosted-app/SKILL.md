---
name: add-selfhosted-app
description: Add a self-hosted application to this homelab with Keycloak OpenID Connect, restricted registration and local login, and the shared Pulumi workload conventions.
---

# Add a self-hosted app

Require OpenID Connect (OIDC) through the current homelab provider, Keycloak. Disable local self-registration and local sign-in wherever the app supports them.

## Check the release before deploying

- Verify the tagged image in its registry. Check that release's documentation or source for the exact callback, client type, scopes, required claims and server-side authentication controls.
- Check registration and login independently. Cover password, passkey and other local sign-in paths. Hiding buttons alone leaves the API reachable. Check whether a registration switch also prevents approved identities from getting an account on first OIDC sign-in.
- Establish who can claim the first administrator account. Preserve a safe owner setup path and keep setup credentials out of logs. Never claim ownership with an agent account to test login.
- If OIDC cannot be provided, explain the blocker and propose a compatible integration before exposing the app. For each unsupported local restriction, report the remaining access and the upstream constraint.

## Wire the workload

- Define the app identity with [defineOidcApp](../../../iac/library/oidc-app.ts) and register it in [oidcApps](../../../iac/platform/core/oidc-apps.ts). Reuse its URL, client ID, scopes and shared issuer in the app. For confidential clients use `oidcClientSecret` on both sides. Prefer `generateSecret` for new credentials.
- Use [SelfhostedApp](../../../iac/library/selfhosted-component.ts) and register the deployment in [configureSelfhosted](../../../iac/workloads/selfhosted/index.ts). Use managed settings, stable secrets, health checks and backups for persistent data. Follow the [architecture decisions](../../../docs/architecture.md) for shared databases and network policy.
- Declare the host in `privateAccess:apps` in [the stack](../../../iac/Pulumi.local.yaml). Omitted hosts default to public ingress. Keep the route private unless public access is intended.

## Verify access

Run `mise exec -- npm --prefix iac run check` and inspect the PR preview for the client, workload, access policy and stateful resources. The registry check alone cannot prove the app uses OIDC.

Verify the deployed sign-in redirect targets the configured issuer with the registered callback. Check server responses for blocked registration and local login. Exercise the callback with an authorized account when safe. Report any unverified step, required owner action and remaining access exceptions.
