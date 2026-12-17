import { defineOidcApp } from "../../../library/oidc-app";

export const healthlogIdentity = defineOidcApp("healthlog", {
  name: "HealthLog",
  host: "healthlog.gdario.dev",
  callbackPath: "/api/auth/oidc/callback",
  scopes: ["openid", "profile", "email"],
  secretKey: "healthlogOidcClientSecret",
  generateSecret: true,
});
