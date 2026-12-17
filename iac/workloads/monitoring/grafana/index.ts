import { monitoringCharts } from "../charts";
import { grafanaIdentity } from "./identity";
import * as k8s from "@pulumi/kubernetes";
import { cachedHelmChart } from "../../../library/cached-helm-chart";
import * as pulumi from "@pulumi/pulumi";
import { createLetsEncryptIngress } from "../../../library/ingress";
import { createBackupJob } from "../../../operations/maintenance/backup";
import { keycloakAuthorizeUrl, keycloakTokenUrl, keycloakUserInfoUrl, oidcClientSecret } from "../../../library/oidc-app";

/**
 * Standalone Grafana Visualization Layer
 */
export function configureGrafana(
  namespace: pulumi.Input<string>,
  dependencies: pulumi.Resource[] = []
) {
  const config = new pulumi.Config();
  const adminPassword = config.requireSecret("grafanaAdminPassword");

  const selfhostedConfig = new pulumi.Config("selfhosted");
  const grafanaSecret = oidcClientSecret(grafanaIdentity, selfhostedConfig);

  const grafana = new k8s.helm.v3.Chart("grafana", {
    namespace: namespace,
    ...cachedHelmChart(monitoringCharts["grafana"]),
    values: {
      assertNoLeakedSecrets: false,
      resources: { requests: { cpu: "25m", memory: "256Mi" }, limits: { memory: "512Mi" } },
      adminPassword: adminPassword,
      // Overlapping pods contend for the same SQLite database during rollouts.
      deploymentStrategy: { type: "Recreate" },
      persistence: {
        enabled: true,
        size: "10Gi",
        storageClassName: "local-path",
        // Pulumi 4.24.1 waits for Pending on WaitForFirstConsumer claims, even when already Bound.
        // Grafana's Deployment still waits for the pod to become ready with the volume mounted.
        annotations: { "pulumi.com/skipAwait": "true" },
      },

      plugins: [
        "grafana-lokiexplore-app"
      ],

      "grafana.ini": {
        // The daily anonymous report queries unavailable Advisor and Amazon Prometheus APIs.
        analytics: { reporting_enabled: false },
        server: {
          root_url: grafanaIdentity.url,
        },
        users: {
          auto_assign_org_role: "Editor",
        },
        plugins: {
          enable_alpha: true,
          allow_loading_unsigned_plugins: "grafana-lokiexplore-app"
        },
        auth: {
          disable_login_form: true,
        },
        "auth.generic_oauth": {
          enabled: true,
          auto_login: true,
          name: "Keycloak",
          allow_sign_up: true,
          client_id: grafanaIdentity.clientId,
          client_secret: grafanaSecret,
          scopes: grafanaIdentity.scopes.join(" "),
          auth_url: keycloakAuthorizeUrl,
          token_url: keycloakTokenUrl,
          api_url: keycloakUserInfoUrl,
          role_attribute_path: "contains(groups[*], 'grafana-admins') && 'Admin'",
        }
      },

      service: {
        annotations: {},
      },
      datasources: {
        "datasources.yaml": {
          apiVersion: 1,
          datasources: [
            {
              name: "Prometheus",
              type: "prometheus",
              uid: "prometheus",
              url: "http://kube-prometheus-stack-prometheus:9090",
              access: "proxy",
              isDefault: true,
              jsonData: { httpMethod: "POST", timeInterval: "30s" },
            },
            {
              name: "Loki",
              type: "loki",
              uid: "loki",
              url: "http://loki:3100",
              access: "proxy",
              jsonData: {
                maxLines: 1000,
              },
            },],
        },
      },
      sidecar: {
        dashboards: { enabled: true, label: "grafana_dashboard", labelValue: "1", searchNamespace: "ALL" },
        datasources: { enabled: true, label: "grafana_datasource", labelValue: "1", searchNamespace: "ALL" },
      },
    },
  }, {
    dependsOn: dependencies,
    transformations: [(args: pulumi.ResourceTransformationArgs) => {
      // Kubernetes normalizes rules:[] to null; strip empty arrays to avoid perpetual diff.
      const props = args.props as any;
      if (Array.isArray(props?.rules) && props.rules.length === 0) {
        delete props.rules;
      }
      if (args.type === "kubernetes:apps/v1:Deployment") {
        // A new name avoids SSA retaining rollingUpdate defaults, including during preview.
        props.metadata.name = "grafana-server";
        return { props, opts: { ...args.opts, deleteBeforeReplace: true } };
      }
      return { props, opts: args.opts };
    }],
  });

  createLetsEncryptIngress({
    name: "grafana",
    namespace: namespace,
    host: grafanaIdentity.host,
    serviceName: "grafana",
    servicePort: 80,
    dependencies: [grafana],
  });

  // Back up the Grafana SQLite database and dashboard configuration files
  createBackupJob({
    appName: "grafana",
    namespace: namespace,
    source: {
      type: "pvc",
      pvcName: "grafana",
      mountPath: "/var/lib/grafana",
    },
    dependencies: [grafana],
  });

  return grafana;
}
