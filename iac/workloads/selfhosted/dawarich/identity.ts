import { defineOidcApp } from "../../../library/oidc-app";

export const dawarichIdentity = defineOidcApp("dawarich", {
  name: "Dawarich",
  host: "dawarich.gdario.dev",
  callbackPath: "/users/auth/openid_connect/callback",
  scopes: ["openid", "email", "profile"],
  secretKey: "dawarichOidcClientSecret",
  generateSecret: true,
});
