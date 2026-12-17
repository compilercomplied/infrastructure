import * as pulumi from "@pulumi/pulumi";

type AppAccessMode = "public" | "private" | "both";

export const tailnetEntryPoint = "tailnet";
export const tailnetTargetPort = 9443;
export const agentApiServiceNames = ["hitl-auth-server", "kubernetes-executor", "phone-executor", "phone-bridge"] as const;
const publicIngressService = "traefik.kube-system.svc.cluster.local";
const privateIngressService = "traefik-tailnet.kube-system.svc.cluster.local";
const listeners = { public: "websecure", private: tailnetEntryPoint, both: `websecure,${tailnetEntryPoint}` };

export function loadAppAccess() {
  const config = new pulumi.Config("privateAccess");
  const enabled = config.getBoolean("enabled") ?? false;
  // Old stack settings must fail closed rather than silently changing app exposure or route approval.
  for (const key of ["grafanaPrivate", "dualHosts", "publishDualDns", "approveRoutes", "publishDns"]) {
    if (config.get(key) !== undefined) {
      throw new Error(`Replace privateAccess:${key} with privateAccess:enabled and privateAccess:apps`);
    }
  }
  const configured = config.getObject<unknown>("apps");
  const apps = configured === undefined ? {} : configured;
  if (apps === null || typeof apps !== "object" || Array.isArray(apps)) {
    throw new Error("privateAccess:apps must map hostnames to public, private, or both");
  }
  const modes: Record<string, AppAccessMode> = {};
  const publicPosts: Record<string, readonly string[]> = {};
  for (const [host, entry] of Object.entries(apps)) {
    if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(host) || host.length > 253) {
      throw new Error(`Invalid hostname in privateAccess:apps: ${host}`);
    }
    let mode: unknown = entry;
    if (entry !== null && typeof entry === "object" && !Array.isArray(entry)) {
      const { mode: scopedMode, publicPostPaths, ...unknownSettings } = entry as Record<string, unknown>;
      if (scopedMode !== "private" || Object.keys(unknownSettings).length ||
        !Array.isArray(publicPostPaths) || publicPostPaths.length === 0 ||
        publicPostPaths.some(path => typeof path !== "string" || !/^\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/.test(path)) ||
        new Set(publicPostPaths).size !== publicPostPaths.length) {
        throw new Error(`Invalid scoped public POST configuration for ${host}`);
      }
      mode = scopedMode;
      publicPosts[host] = publicPostPaths;
    }
    if (mode !== "public" && mode !== "private" && mode !== "both") {
      throw new Error(`Invalid access mode for ${host}: expected public, private, or both`);
    }
    if (mode !== "public" && !enabled) {
      throw new Error(`${host} requires privateAccess:enabled`);
    }
    modes[host] = mode;
  }
  const hosts = Object.keys(modes).sort();
  return {
    enabled,
    hosts,
    privateHosts: hosts.filter(host => modes[host] !== "public"),
    clusterDnsRewrites: hosts.map(host =>
      `rewrite stop name ${host} ${modes[host] === "public" ? publicIngressService : privateIngressService}`
    ),
    entryPoints: (host: string) => listeners[modes[host] ?? "public"],
    publicPostPaths: (host: string): readonly string[] => publicPosts[host] ?? [],
  };
}

export const appAccess = loadAppAccess();
