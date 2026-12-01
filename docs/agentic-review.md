# Agentic review guidance

Treat fixes confined to a recently added application as low risk unless a
condition below applies.

Agents may approve PRs that only add [Forgejo repository declarations](../iac/workloads/forgejo/repositories.ts)
using the existing factory and its standard policies. Required CI must pass,
and the Pulumi preview must show only the new repositories and their standard
branch protections.

Agents may approve idempotent first-start scripts that initialize missing files
on the application's own volume from configuration owned by that app and
preserve existing data. Evaluate the remaining changes under the normal review
rules.

Request human review for:

- Pulumi diffs that delete or replace PVCs, databases, or stateful services.
- Forgejo changes to existing repositories, shared repository policies,
  webhooks, or application settings.
- `.forgejo/workflows/` changes beyond dependency version updates.
- Other new bootstrap scripts, one-off scripts, or reconciliation patterns,
  because they introduce architectural risk.
- Changes that diverge from the [architecture decisions](architecture.md).
