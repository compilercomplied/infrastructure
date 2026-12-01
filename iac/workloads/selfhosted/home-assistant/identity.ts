import { defineOidcApp } from "../../../library/oidc-app";

export const homeAssistantIdentity = defineOidcApp("home-assistant", {
  name: "Home Assistant",
  host: "home-assistant.gdario.dev",
  callbackPath: "/auth/oidc/callback",
  publicClient: true,
  scopes: ["openid", "profile"],
});

export const homeAssistantGroups = {
  users: "home-assistant-users",
  admins: "home-assistant-admins",
};
