import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { appAccess } from "../../../library/app-access";
import { keycloakDiscoveryUrl } from "../../../library/oidc-app";
import { SelfhostedApp } from "../../../library/selfhosted-component";
import { homeAssistantGroups, homeAssistantIdentity } from "./identity";

const name = "home-assistant";
const image = "homeassistant/home-assistant:2026.12.2";
const port = 8123;
const oidcRelease = "https://github.com/christiaangoossens/hass-oidc-auth/releases/download/v1.3.0/hass-oidc-auth.zip";
const oidcChecksum = "ff987029cf5888bb922ba3374e758aa44824d28944a5b4e5a1515965e7dddccb";

export function configureHomeAssistant(namespace: pulumi.Input<string>) {
  const config = new k8s.core.v1.ConfigMap(`${name}-config-template`, {
    metadata: { name: `${name}-config-template`, namespace },
    data: {
      // Traefik connects from the k3s pod network and forwards the client address.
      "configuration.yaml": `
default_config:

frontend:
  themes: !include_dir_merge_named themes

automation: !include automations.yaml
script: !include scripts.yaml
scene: !include scenes.yaml

http:
  use_x_forwarded_for: true
  trusted_proxies:
    - 10.42.0.0/16
    - fd00:42::/56

auth_oidc:
  client_id: ${homeAssistantIdentity.clientId}
  discovery_url: ${keycloakDiscoveryUrl}
  display_name: Keycloak
  roles:
    user: ${homeAssistantGroups.users}
    admin: ${homeAssistantGroups.admins}
  features:
    default_redirect: true
    force_https: true
    include_groups_scope: false
    require_existing_user: true
    automatic_user_linking: true
`,
    },
  });

  const app = new SelfhostedApp(name, {
    namespace,
    image,
    imagePullPolicy: "Always",
    strategy: { type: "Recreate" },
    endpoints: [{
      name: "http",
      servicePort: 80,
      containerPort: port,
      ingress: { name, host: homeAssistantIdentity.host },
      healthCheck: { protocol: "http", path: "/" },
    }],
    volumes: [
      { name: "config", mountPath: "/config", size: "10Gi" },
      { name: "config-template", configMap: { name: config.metadata.name } },
      { name: "oidc-integration", mountPath: "/config/custom_components/auth_oidc", isEphemeral: true },
    ],
    initContainers: [{
      name: "initialize-config",
      image,
      imagePullPolicy: "Always",
      command: ["/bin/sh", "-ec"],
      // Cache the verified release so a GitHub outage cannot block restarts.
      args: [`
archive=/config/.hass-oidc-auth.zip
verify_archive() {
  printf '%s  %s\\n' "$OIDC_CHECKSUM" "$1" | sha256sum -c
}
if ! verify_archive "$archive" >/dev/null 2>&1; then
  curl -fsSL --retry 3 --connect-timeout 10 --max-time 60 "$OIDC_RELEASE" -o "$archive.tmp"
  verify_archive "$archive.tmp"
  mv "$archive.tmp" "$archive"
fi
unzip -oq "$archive" -d /oidc-integration

if [ ! -e /config/configuration.yaml ]; then
  if [ ! -e /config/automations.yaml ]; then
    printf '[]\\n' > /config/automations.yaml
  fi
  touch /config/scripts.yaml /config/scenes.yaml
  cp /config-template/configuration.yaml /config/configuration.yaml.tmp
  mv /config/configuration.yaml.tmp /config/configuration.yaml
fi
`],
      env: [
        { name: "OIDC_RELEASE", value: oidcRelease },
        { name: "OIDC_CHECKSUM", value: oidcChecksum },
      ],
      volumeMounts: [
        { name: "config", mountPath: "/config" },
        { name: "config-template", mountPath: "/config-template", readOnly: true },
        { name: "oidc-integration", mountPath: "/oidc-integration" },
      ],
    }],
    // The upstream s6 entrypoint sets ownership on its runtime files.
    containerSecurityContext: { capabilities: { add: ["CHOWN"] } },
    readinessProbe: {
      // This route is installed by the OIDC integration and does not create login state.
      httpGet: { path: "/static/auth_oidc/style.css", port },
      periodSeconds: 10,
    },
    resources: {
      requests: { cpu: "100m", memory: "512Mi" },
      limits: { memory: "2Gi" },
    },
  });

  // The linking browser uses the tailnet for sign-in. Only Google's back-channel
  // calls need the public listener, and the dashboard stays behind private ingress.
  const publicPostPaths = appAccess.publicPostPaths(homeAssistantIdentity.host);
  if (publicPostPaths.length > 0) {
    const publicPaths = publicPostPaths.map(path => `Path(\`${path}\`)`).join(" || ");
    new k8s.apiextensions.CustomResource(`${name}-google-home`, {
      apiVersion: "traefik.io/v1alpha1",
      kind: "IngressRoute",
      metadata: { name: `${name}-google-home`, namespace },
      spec: {
        entryPoints: ["websecure"],
        routes: [{
          kind: "Rule",
          match: `Host(\`${homeAssistantIdentity.host}\`) && Method(\`POST\`) && (${publicPaths})`,
          middlewares: [{ name: `${name}-rate-limit` }],
          services: [{ name: app.service.metadata.name, port: 80 }],
        }],
        tls: { secretName: `${name}-tls-cert` },
      },
    }, { dependsOn: app.ingresses });
  }

  return { deployment: app.deployment };
}
