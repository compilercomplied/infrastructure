# Home Assistant configuration

Home Assistant owns its Google Assistant settings on the persistent `/config`
volume. The [deployment](../iac/workloads/selfhosted/home-assistant/index.ts)
provides storage and ingress for Google’s fulfillment requests.

For the [manual Google Assistant integration](https://www.home-assistant.io/integrations/google_assistant/#yaml-configuration),
edit the `google_assistant` section of `/config/configuration.yaml`. In Home
Assistant, use **Settings → Tools → YAML → Check configuration**, then reload
**Google Assistant** from the same page.

## Legacy package cutover

The deployed `/config/configuration.yaml` already has a top-level
`google_assistant` mapping. Before removing the package mount on December 2,
2026, we checked the live volume and found zero YAML references and zero
symlinks to `/config-packages`. Home Assistant 2026.11.3's configuration check
passed against the same volume with reads and directory listings under
`/config-packages` blocked. It recorded zero attempted accesses. The live
installation needs no configuration migration for this cutover.

When restoring a backup from before the cutover, check for references to
`/config-packages` before starting Home Assistant. If present, restore the
Google Assistant settings under the top-level `google_assistant` key or a
package under `/config`, remove the old include or symlink, and validate the
restored YAML with `python3 -m homeassistant --script check_config --config /config`.
