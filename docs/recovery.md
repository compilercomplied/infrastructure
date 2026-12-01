# Recovery limitations

**The legacy [restore script](../scripts/restore-cluster.sh) is not a current
cluster recovery procedure.** It still targets the former all-in-`selfhosted`
layout and old database names, while workloads now span multiple namespaces.
It also restores a fixed subset of applications. Update and review its targets,
coverage, and snapshot selection before an authorized restore; do not run it
against the current cluster on the strength of the old migration instructions.

The script drops databases, replaces volume contents, and changes workload
replicas. Repeating it can destroy writes made since the previous restore.
Quiesce writers before restoring so live connections or in-memory state cannot
overwrite the recovered data. Verify the target context, available snapshots,
and required encryption keys before any mutation.

A successful backup job proves a snapshot was written, not that the current
cluster can be reconstructed from it. Database dumps, file volumes, and
application encryption keys may be separate recovery dependencies. Workloads
that opt out of backups have no recovery guarantee from this repository.

For manual snapshot inspection, select a concrete snapshot before restoration.
Restic's [tag filters](https://restic.readthedocs.io/en/stable/060_forget.html)
require all tags within a comma-separated list; separate filters can match
alternatives and select another application's snapshot. The historical
script also uses interactive pod attachment, so its attach messages are not a
reliable completion signal.

Routine identity, database, and network changes belong in IaC. The retired
manual override recipes could conflict with reconciliation or target resources
that no longer exist. Emergency repairs still need the explicit authorization
required by [AGENTS.md](../AGENTS.md), followed by reconciliation into code.

## Verify or roll back the Forgejo review webhook

Wait for the Signal Router production delivery check before changing the
managed `home/1` webhook. That check uses a Kubernetes port-forward. A
successful result verifies the router and its downstream handoff. The
organization webhook still needs a delivery from Forgejo itself.

After the infrastructure rollout, use a harmless PR on a managed repository.
Choose a ready PR with passing required CI. Open it after the rollout or have
an authorized requester post `/review` on an eligible PR. Record the repository,
PR number, and event time. In Grafana Explore with Loki, confirm all three
observations for that event.

1. Find the router's `forgejo_signal_routed` log. Check that the repository and
   PR match and that `accepted` is true. Record its Forgejo `delivery_id`.

   ```logql
   {namespace="signal-router"} |= "forgejo_signal_routed"
   | json | repository="home/<repository>" | pull_number="<PR number>" | accepted="true"
   ```

2. Match that event to `webhook_persisted` in the orchestrator. It logs the
   first 24 hex characters of SHA-256 over `repository/delivery_id`. Compute
   the value with `printf '%s/%s' "$repository" "$delivery_id" | sha256sum | cut -c1-24`.

   ```logql
   {namespace="agent-dev-environment", app="orchestrator"} |= "webhook_persisted"
   | json | delivery_id="<orchestrator delivery ID>"
   ```

3. Confirm the same PR enters `queued` or `reviewing`, or receives a new native
   review for the canary head. An accepted webhook alone does not establish
   that review started.

   ```logql
   {namespace="agent-dev-environment", app="orchestrator"} |= "review_state_changed"
   | json | repo="home/<repository>" | pr="<PR number>"
   ```

If delivery or forwarding fails, restore the direct route by setting
`forgejo:reviewWebhookDirect: true` in [the stack configuration](../iac/Pulumi.local.yaml)
and deploying through the infrastructure PR workflow. This updates the same
hook and preserves its signing key. Trigger a fresh eligible review and confirm
that the orchestrator records the delivery and starts review.
