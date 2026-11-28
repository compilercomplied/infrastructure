import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { agentApiServiceNames } from "../library/app-access";

export function configureCertManager() {
    const config = new pulumi.Config("selfhosted");
    const acmeEmail = config.require("acmeEmail");
    const cloudflareToken = config.requireSecret("cloudflareApiToken");

    // Define the cert-manager namespace
    const namespace = new k8s.core.v1.Namespace("cert-manager", {
        metadata: { name: "cert-manager" }
    });

    // Deploy cert-manager via the official Jetstack Helm chart
    const certManagerChart = new k8s.helm.v3.Chart("cert-manager", {
        namespace: namespace.metadata.name,
        chart: "cert-manager",
        // renovate: datasource=helm depName=cert-manager registryUrl=https://charts.jetstack.io
        version: "v1.21.3",
        fetchOpts: {
            repo: "https://charts.jetstack.io",
        },
        values: {
            installCRDs: true, // Crucial to register ClusterIssuer and Certificate CRDs
            extraArgs: [
                "--dns01-recursive-nameservers-only",
                // Plain DNS on this network can return stale negative answers even for explicit public resolvers.
                "--dns01-recursive-nameservers=https://1.1.1.1/dns-query,https://dns.google/dns-query"
            ]
        },
    }, { dependsOn: namespace });

    const dns01 = {
        cloudflare: {
            apiTokenSecretRef: { name: "cloudflare-api-token-secret", key: "api-token" },
        },
    };

    // Get the cert-manager-webhook deployment resource to wait for its physical readiness
    const webhookDeployment = certManagerChart.getResource("apps/v1/Deployment", "cert-manager/cert-manager-webhook");

    // Create the Cloudflare API token Kubernetes secret in the cert-manager namespace
    const cloudflareSecret = new k8s.core.v1.Secret("cloudflare-api-token-secret", {
        metadata: {
            name: "cloudflare-api-token-secret",
            namespace: namespace.metadata.name,
        },
        stringData: {
            "api-token": cloudflareToken,
        },
    }, { dependsOn: namespace });

    // Configure Let's Encrypt Production ClusterIssuer using CustomResource
    const letsEncryptProd = new k8s.apiextensions.CustomResource("letsencrypt-prod", {
        apiVersion: "cert-manager.io/v1",
        kind: "ClusterIssuer",
        metadata: {
            name: "letsencrypt-prod",
        },
        spec: {
            acme: {
                server: "https://acme-v02.api.letsencrypt.org/directory",
                email: acmeEmail,
                privateKeySecretRef: {
                    name: "letsencrypt-prod-account-key",
                },
                solvers: [
                    {
                        selector: { dnsNames: agentApiServiceNames.map(service => `${service}.gdario.dev`) },
                        // The controller's DNS view misses TXT records visible to public resolvers.
                        // Give the records time to propagate before Let's Encrypt checks them.
                        waitInsteadOfSelfCheck: "2m",
                        dns01,
                    },
                    { dns01 },
                ],
            },
        },
    }, { dependsOn: [certManagerChart, webhookDeployment, cloudflareSecret] });

    return {
        namespace: namespace.metadata.name,
        certManagerChart,
        letsEncryptProd,
    };
}
