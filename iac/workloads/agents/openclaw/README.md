# OpenClaw deployment decisions

The [workload](index.ts) reserves the upstream
[minimum resources](https://docs.openclaw.ai/help/faq-first-run/providers-and-hosting#what-are-the-minimum-vps-requirements-and-recommended-os)
and permits bursts into the recommended range. A personal assistant using hosted
inference does not need local model or browser capacity. The requested small data
volume is separate from the node's container image storage. Session cleanup has a
smaller budget to leave room for credentials and workspace files; upstream does
not guarantee that cleanup can reclaim all protected history.

Configuration is seeded only when missing, following the upstream
[Kubernetes pattern](https://docs.openclaw.ai/install/kubernetes#gateway-config).
OpenClaw's subscription login writes configuration as well as credentials, so a
read-only ConfigMap cannot serve as its live configuration. The persisted copy
owns subsequent user settings. Proxy trust and the [phone plugin](phone/index.mjs)
must match the infrastructure-managed ingress and authorization boundaries.
Other edits to the seed affect new installations only. The whole home is backed
up because Codex state and recovery captures can live outside `.openclaw`.

[Codex subscription authentication](https://docs.openclaw.ai/providers/openai/authentication)
requires the owner's interactive sign-in after deployment. Credentials belong in
the persistent application state, outside Git. No API-key fallback is configured:
subscription access does not cover separate OpenAI Platform services, including
embedding APIs. Semantic memory search is disabled to avoid an API key requirement
or local embedding model downloads; workspace memory files remain available.

Private routing complements gateway token authentication and device pairing.
The pod receives no Kubernetes API credentials or host runtime socket because
neither is needed for this personal assistant.

The phone service account is separate from Kubernetes access. The carrier key
belongs only to [Phone Bridge](https://git.gdario.dev/home/phone-bridge) so an
agent cannot bypass Telegram approval by calling the carrier directly.
Caller speech is untrusted even for familiar numbers. Isolated completions
keep it out of the owner's normal conversation, and the tool returns only
call status and turn counts to that conversation.

A healthy bridge can still reject the agent's identity. Check the
[OpenClaw service account](https://git.gdario.dev/home/phone-bridge/src/branch/master/tests/PhoneBridge.IntegrationTests/OpenClawTests.cs)
and [approval gates](https://git.gdario.dev/home/phone-bridge/src/branch/master/tests/PhoneBridge.IntegrationTests/PhoneIngressTests.cs)
against the target release before switching clients. Only the live standby
check can confirm the cluster's DNS, certificate and production subject together.
