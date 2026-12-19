import * as pulumi from "@pulumi/pulumi";
import * as random from "@pulumi/random";
import { keycloakIssuer, oidcClientSecret } from "../../../library/oidc-app";
import { createPostgresBootstrap } from "../../../library/postgres-bootstrap";
import { SelfhostedApp } from "../../../library/selfhosted-component";
import { Labels } from "../labels";
import { ntfyBaseUrl } from "../ntfy/settings";
import { healthlogIdentity } from "./identity";

export function configureHealthLog(namespace: pulumi.Input<string>, dependencies: pulumi.Resource[]) {
  const name = "healthlog";
  const host = "shared-postgres.shared-resources.svc.cluster.local";
  const databasePassword = new random.RandomBytes("healthlog-db-password", { length: 32 }).hex;
  const dbInit = createPostgresBootstrap({
    name, namespace, databasePassword,
    adminPassword: new pulumi.Config("selfhosted").requireSecret("postgresPassword"),
    automountServiceAccountToken: false,
    dependencies,
  });

  const app = new SelfhostedApp(name, {
    namespace,
    image: "ghcr.io/mbombeck/healthlog:v1.50.2",
    // The entrypoint runs migrations before starting the combined web and worker process.
    strategy: { type: "Recreate" },
    terminationGracePeriodSeconds: 120,
    ipFamilyPolicy: "SingleStack",
    ipFamilies: ["IPv4"],
    labels: { [Labels.Network.AllowPostgres]: "true" },
    settings: {
      config: {
        HOSTNAME: "0.0.0.0",
        APP_URL: healthlogIdentity.url,
        NEXT_PUBLIC_APP_URL: healthlogIdentity.url,
        SESSION_COOKIE_SECURE: "true",
        IP_GEO_LOOKUP_DISABLED: "1",
        // Cluster DNS resolves the HTTPS ingress to a private address.
        NOTIFICATION_PRIVATE_ORIGINS: ntfyBaseUrl,
        OIDC_ISSUER_URL: keycloakIssuer,
        OIDC_CLIENT_ID: healthlogIdentity.clientId,
        OIDC_SCOPES: healthlogIdentity.scopes.join(" "),
        OIDC_BUTTON_LABEL: "Keycloak",
        // Blocks local signup and login. The global registration switch also blocks new Keycloak users.
        OIDC_ONLY: "true",
        // The shared cluster gives the database owner no cluster-wide role management privileges.
        DB_APP_ROLE: "off",
        // SelfhostedApp backs up Postgres. Local dumps would live on the ephemeral container filesystem.
        DB_BACKUP_ENABLED: "false",
        DB_BACKUP_BEFORE_MIGRATE: "false",
      },
      secrets: {
        DATABASE_URL: pulumi.interpolate`postgresql://${name}:${databasePassword}@${host}:5432/${name}?schema=public&connection_limit=20&pool_timeout=20`,
        ENCRYPTION_KEY: new random.RandomBytes("healthlog-encryption-key", { length: 32 }, { protect: true }).hex,
        API_TOKEN_HMAC_KEY: new random.RandomBytes("healthlog-token-hmac-key", { length: 32 }).hex,
        // Without an explicit token HealthLog prints the owner setup credential to the logs.
        SETUP_TOKEN: new random.RandomBytes("healthlog-setup-token", { length: 32 }).hex,
        OIDC_CLIENT_SECRET: oidcClientSecret(healthlogIdentity),
      },
    },
    databases: [{
      type: "postgres", host, databaseName: name, username: name, passwordSecret: databasePassword,
    }],
    endpoints: [{
      name: "http", servicePort: 80, containerPort: 3000,
      ingress: { host: healthlogIdentity.host },
      healthCheck: { protocol: "http", path: "/api/health" },
    }],
    readinessProbe: {
      httpGet: { path: "/api/health", port: 3000 },
      periodSeconds: 10, timeoutSeconds: 5,
    },
    resources: {
      requests: { cpu: "100m", memory: "512Mi" },
      limits: { memory: "2Gi" },
    },
    dependencies: [...dependencies, dbInit],
  });
  return { deployment: app.deployment };
}
