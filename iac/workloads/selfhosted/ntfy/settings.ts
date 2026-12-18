import * as pulumi from "@pulumi/pulumi";
import * as random from "@pulumi/random";
import { AppConfig, AppSecrets, AppSettings } from "../../../library/app-settings";

export const ntfyBaseUrl = "https://notifications.gdario.dev";

export class NtfySettings implements AppSettings {
  public readonly config: AppConfig = {
    "NTFY_BASE_URL": ntfyBaseUrl,
    "NTFY_CACHE_FILE": "/var/lib/ntfy/cache.db",
    "NTFY_AUTH_FILE": "/var/lib/ntfy/auth.db",
    "NTFY_AUTH_DEFAULT_ACCESS": "deny-all",
    "NTFY_AUTH_ACCESS": "healthlog:health:write-only",
    "NTFY_ENABLE_LOGIN": "true",
    "NTFY_REQUIRE_LOGIN": "true",
    "NTFY_BEHIND_PROXY": "true",
    // iOS wakeups transit ntfy.sh, but clients retrieve messages from this instance.
    "NTFY_UPSTREAM_BASE_URL": "https://ntfy.sh",
  };
  public readonly secrets: AppSecrets;

  constructor(config = new pulumi.Config("selfhosted")) {
    // Tokens inherit all account permissions. ntfy requires a bcrypt hash even for a token-only client.
    const publisher = new random.RandomPassword("ntfy-healthlog-password", { length: 48 });
    const token = new random.RandomPassword("ntfy-healthlog-token", {
      length: 29, upper: false, special: false,
    });
    this.secrets = {
      "NTFY_AUTH_USERS": pulumi.interpolate`gdario:${config.requireSecret("ntfyAdminPasswordHash")}:admin,healthlog:${publisher.bcryptHash}:user`,
      "NTFY_AUTH_TOKENS": pulumi.interpolate`healthlog:tk_${token.result}:HealthLog`,
    };
  }
}

export const ntfySettings = new NtfySettings();
