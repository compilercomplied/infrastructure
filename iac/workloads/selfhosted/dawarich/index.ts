import * as fs from "fs";
import * as path from "path";
import * as pulumi from "@pulumi/pulumi";
import * as random from "@pulumi/random";
import { keycloakIssuer, oidcClientSecret } from "../../../library/oidc-app";
import { createPostgresBootstrap } from "../../../library/postgres-bootstrap";
import { SelfhostedApp } from "../../../library/selfhosted-component";
import { Labels } from "../labels";
import { dawarichIdentity } from "./identity";

export function configureDawarich(
  namespace: pulumi.Input<string>,
  ownerSubject: pulumi.Input<string>,
  dependencies: pulumi.Resource[],
) {
  const name = "dawarich";
  const config = new pulumi.Config("selfhosted");
  const host = "shared-postgres.shared-resources.svc.cluster.local";
  const databasePassword = new random.RandomBytes("dawarich-db-password", { length: 32 }).hex;
  const dbInit = createPostgresBootstrap({
    name, namespace, databasePassword,
    adminPassword: config.requireSecret("postgresPassword"),
    automountServiceAccountToken: false,
    scriptPaths: [
      path.join(__dirname, "../../../library/scripts/postgres_bootstrap.sql"),
      path.join(__dirname, "postgis.sql"),
    ],
    dependencies,
  });

  const redisPassword = new random.RandomBytes("dawarich-redis-password", { length: 32 }).hex;
  const redis = new SelfhostedApp("dawarich-redis", {
    namespace,
    image: "redis:8.2.13-alpine",
    strategy: { type: "Recreate" },
    podSecurityContext: { runAsNonRoot: true, runAsUser: 999, runAsGroup: 1000, fsGroup: 1000 },
    settings: { config: {}, secrets: { REDIS_PASSWORD: redisPassword } },
    args: ["redis-server", "--appendonly", "yes", "--requirepass", "$(REDIS_PASSWORD)"],
    endpoints: [{
      name: "redis", containerPort: 6379, servicePort: 6379,
      allowIngressFrom: [{ podSelector: { app: name } }],
    }],
    readinessProbe: { tcpSocket: { port: 6379 } },
    volumes: [{ name: "data", mountPath: "/data", size: "1Gi" }],
    resources: { requests: { cpu: "25m", memory: "64Mi" }, limits: { memory: "512Mi" } },
  });

  return new SelfhostedApp(name, {
    namespace,
    image: "freikin/dawarich:1.25.0",
    command: ["/bin/sh", "-ec", fs.readFileSync(path.join(__dirname, "start.sh"), "utf8")],
    strategy: { type: "Recreate" },
    terminationGracePeriodSeconds: 90,
    podSecurityContext: { runAsNonRoot: true, runAsUser: 1000, runAsGroup: 1000, fsGroup: 1000 },
    ipFamilyPolicy: "SingleStack",
    ipFamilies: ["IPv4"],
    labels: { [Labels.Network.AllowPostgres]: "true" },
    settings: {
      config: {
        HOME: "/tmp",
        RAILS_ENV: "production",
        SELF_HOSTED: "true",
        APPLICATION_HOSTS: dawarichIdentity.host,
        APPLICATION_PROTOCOL: "https",
        TIME_ZONE: "Europe/Madrid",
        DATABASE_HOST: host,
        DATABASE_NAME: name,
        DATABASE_USERNAME: name,
        SIDEKIQ_EMBEDDED: "true",
        WEB_CONCURRENCY: "0",
        BACKGROUND_PROCESSING_CONCURRENCY: "2",
        OIDC_CLIENT_ID: dawarichIdentity.clientId,
        OIDC_ISSUER: keycloakIssuer,
        OIDC_REDIRECT_URI: dawarichIdentity.url + dawarichIdentity.callbackPath,
        OIDC_PROVIDER_NAME: "Keycloak",
        OIDC_AUTO_REGISTER: "true",
        ALLOW_EMAIL_PASSWORD_LOGIN: "false",
        ALLOW_EMAIL_PASSWORD_REGISTRATION: "false",
      },
      secrets: {
        DATABASE_PASSWORD: databasePassword,
        REDIS_URL: pulumi.interpolate`redis://:${redisPassword}@dawarich-redis:6379`,
        SECRET_KEY_BASE: new random.RandomBytes("dawarich-secret-key-base", { length: 64 }, { protect: true }).hex,
        OIDC_CLIENT_SECRET: oidcClientSecret(dawarichIdentity),
        OWNER_SUBJECT: ownerSubject,
        OWNER_EMAIL: config.requireSecret("user-gdario-email"),
      },
    },
    volumes: [{ name: "storage", mountPath: "/var/app/storage", size: "10Gi" }],
    databases: [{
      type: "postgres", host, databaseName: name, username: name, passwordSecret: databasePassword,
    }],
    endpoints: [{
      name: "http", containerPort: 3000, servicePort: 80,
      ingress: { host: dawarichIdentity.host },
      // Rails redirects plain HTTP to HTTPS, including internal monitoring requests.
      healthCheck: { protocol: "tcp" },
    }],
    readinessProbe: {
      httpGet: {
        path: "/api/v1/ready", port: 3000,
        httpHeaders: [
          { name: "Host", value: dawarichIdentity.host },
          { name: "X-Forwarded-Proto", value: "https" },
        ],
      },
      periodSeconds: 10, timeoutSeconds: 5,
    },
    resources: { requests: { cpu: "100m", memory: "512Mi" }, limits: { memory: "4Gi" } },
    dependencies: [dbInit, redis.service, ...redis.internalPolicies],
  });
}
