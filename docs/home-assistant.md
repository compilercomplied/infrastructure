# Home Assistant package recovery

Home Assistant keeps its configuration on a persistent volume. The
[deployment](../iac/workloads/selfhosted/home-assistant/index.ts) preserves
existing `homeassistant:` settings when it finds them. If the init container
reports that those settings need a manual merge, back up `configuration.yaml`
and add the Google Assistant package under the existing `homeassistant:` key.

If the file already declares `google_assistant:`, reconcile that configuration
with the managed package before enabling the package. If the core settings have
no `packages` entry, add
`packages: !include_dir_named /config-packages` there. For an existing inline
package mapping, add `google-assistant: !include /config-packages/google-assistant.yaml`
to that mapping. For an existing `!include_dir_named` package directory, add a
symlink in that directory named `google-assistant.yaml` pointing to
`/config-packages/google-assistant.yaml`. Preserve the existing package entries.
Validate the resulting configuration with Home Assistant's configuration check
before restarting. Remove any manual file include or symlink before rolling back
the package mount.
