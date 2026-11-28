import { createAgentIdentities } from "../../library/agent-identity";
import { agentApiServiceNames } from "../../library/app-access";
import * as k8s from "@pulumi/kubernetes";
import { configureNamespaceSecurity } from "../selfhosted/security";
import { configureTandoorMcp } from "./tandoor-mcp";
import { configureOutlineMcp } from "./outline-mcp";
import { configureHermesAgent } from "./hermes-agent";
import { configureNodeDiagnostics } from "./node-diagnostics";
import { configureOpenClaw } from "./openclaw";

export function configureAgentSidekicks(selfhosted: any, kvmDevicePlugin: k8s.apps.v1.DaemonSet, identities: Pick<ReturnType<typeof createAgentIdentities>, "hermes" | "openclaw">, issuer: k8s.apiextensions.CustomResource) {
  const namespace = new k8s.core.v1.Namespace("agent-sidekicks", {
    metadata: { name: "agent-sidekicks" },
  });
  const namespaceName = namespace.metadata.name;
  for (const service of agentApiServiceNames) {
    const name = `${service}-tls`;
    new k8s.apiextensions.CustomResource(name, {
      apiVersion: "cert-manager.io/v1",
      kind: "Certificate",
      metadata: { name, namespace: namespaceName, annotations: { "pulumi.com/waitFor": "condition=Ready" } },
      spec: {
        secretName: name,
        dnsNames: [`${service}.gdario.dev`],
        issuerRef: { name: issuer.metadata.name, kind: "ClusterIssuer" },
        usages: ["digital signature", "key encipherment", "server auth"],
        privateKey: { rotationPolicy: "Always" },
      },
    }, { dependsOn: [namespace, issuer] });
  }
  const security = configureNamespaceSecurity({
    namespace: namespaceName,
    dependencies: [namespace],
    namePrefix: "agent-sidekicks-",
  });

  const openclaw = configureOpenClaw(namespaceName, identities.openclaw, [security.defaultDeny]);

  const tandoorMcp = configureTandoorMcp(namespaceName, [selfhosted.postgres, selfhosted.tandoor.deployment]);
  const outlineMcp = configureOutlineMcp(namespaceName, [selfhosted.outline.outline.deployment]);
  const nodeDiagnostics = configureNodeDiagnostics(namespaceName, [kvmDevicePlugin]);
  
  const hermes = configureHermesAgent(namespaceName, identities.hermes, [
    selfhosted.postgres,
    tandoorMcp.service,
    outlineMcp.service,
    nodeDiagnostics.service,
    kvmDevicePlugin,
  ]);

  return {
    namespace,
    security,
    tandoorMcp,
    outlineMcp,
    nodeDiagnostics,
    hermes,
    openclaw,
  };
}
