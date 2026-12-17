import * as fs from "fs";
import * as path from "path";
import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { createPVC } from "../../../library/k8s-pvc";
import { forgejoIdentity } from "../app/identity";

const bootstrapScriptContent = fs.readFileSync(path.join(__dirname, "../scripts/bootstrap-runner.sh"), "utf8");

export function configureForgejoRunner(
  namespace: pulumi.Input<string>,
  runnerSecret: pulumi.Input<string>,
  dependencies: pulumi.Resource[] = []
) {
  const name = "forgejo-runner";
  // Keep the request-key race fix until it is available in an upstream release.
  const runnerImage = "git.gdario.dev/home/forgejo-runner:13.3.0-homelab.1";
  const dindImage = "docker:29.10.2-dind";

  // 1. ConfigMaps for Bootstrap script and configuration file
  const bootstrapConfigMap = new k8s.core.v1.ConfigMap(`${name}-bootstrap-scripts`, {
    metadata: {
      name: `${name}-bootstrap-scripts`,
      namespace,
    },
    data: {
      "bootstrap-forgejo-runner.sh": bootstrapScriptContent,
    },
  }, { dependsOn: dependencies });

  // Auto-naming lets Pulumi create new config before rolling the Deployment.
  const runnerConfigMap = new k8s.core.v1.ConfigMap(`${name}-config`, {
    metadata: {
      namespace,
    },
    data: {
      "config.yaml": `log:
  level: info

runner:
  file: /data/.runner
  shutdown_timeout: 150s
  capacity: 2
  envs:
    DOCKER_HOST: DOCKER_HOST_REPLACE_ME
  labels:
    - "custom-runner:docker://catthehacker/ubuntu:act-latest"
    - "docker:docker://catthehacker/ubuntu:act-latest"
    - "ubuntu-latest:docker://catthehacker/ubuntu:act-latest"
    - "ubuntu-22.04:docker://catthehacker/ubuntu:act-latest"
    - "ubuntu-20.04:docker://catthehacker/ubuntu:act-latest"

container:
  docker_host: DOCKER_HOST_REPLACE_ME
`,
    },
  }, { dependsOn: dependencies });
  
  // 2. Secret containing the pre-shared registration secret
  const secrets = new k8s.core.v1.Secret(`${name}-secrets`, {
    metadata: {
      name: `${name}-secrets`,
      namespace,
    },
    stringData: {
      "RUNNER_SECRET": runnerSecret,
    },
  }, { dependsOn: dependencies });

  // 3. Persistent Volume Claim for the runner state
  // Storing the runner state (.runner credentials) in a PVC guarantees that the runner
  // maintains its registered UUID/identity across pod restarts and deployments.
  const pvc = createPVC({
    name: `${name}-pvc`,
    namespace,
    size: "2Gi",
    dependencies,
  });

  // 4. Deployment containing both the runner daemon and the docker:dind sidecar
  const deployment = new k8s.apps.v1.Deployment(name, {
    metadata: {
      name,
      namespace,
      annotations: { "pulumi.com/patchForce": "true" },
    },
    spec: {
      replicas: 1,
      selector: {
        matchLabels: { app: name },
      },
      template: {
        metadata: {
          labels: { app: name },
        },
        spec: {
          automountServiceAccountToken: false,
          hostNetwork: true,
          dnsPolicy: "ClusterFirstWithHostNet",
          terminationGracePeriodSeconds: 180,
          containers: [
            {
              name: "runner",
              image: runnerImage,
              securityContext: {
                runAsUser: 0,
              },
              command: ["/bin/bash", "/scripts/bootstrap-forgejo-runner.sh"],
              env: [
                {
                  name: "RUNNER_SECRET",
                  valueFrom: {
                    secretKeyRef: {
                      name: secrets.metadata.name,
                      key: "RUNNER_SECRET",
                    },
                  },
                },
                {
                  name: "DOCKER_HOST",
                  value: "unix:///var/run/docker.sock",
                },
                {
                  name: "FORGEJO_INTERNAL_URL",
                  value: "http://forgejo.forgejo.svc.cluster.local:80/",
                },
                {
                  name: "FORGEJO_PUBLIC_URL",
                  value: forgejoIdentity.url,
                },
              ],
              volumeMounts: [
                {
                  name: "data",
                  mountPath: "/data",
                },
                // During a rolling update the draining runner still holds the cache database lock.
                {
                  name: "actions-cache",
                  mountPath: "/data/.cache/actcache",
                },
                {
                  name: "config",
                  mountPath: "/config",
                },
                {
                  name: "bootstrap-scripts",
                  mountPath: "/scripts",
                },
                {
                  name: "dind-socket",
                  mountPath: "/var/run",
                },
              ],
            },
            {
              name: "dind",
              // Jobs need Docker until the runner's 150-second shutdown wait ends.
              lifecycle: { preStop: { exec: { command: ["sh", "-c", "sleep 160"] } } },
              image: dindImage,
              args: ["dockerd", "--host=unix:///var/run/docker.sock"],
              securityContext: {
                privileged: true,
              },
              env: [
                {
                  name: "DOCKER_TLS_CERTDIR",
                  value: "",
                },
              ],
              volumeMounts: [
                {
                  name: "docker-storage",
                  mountPath: "/var/lib/docker",
                },
                {
                  name: "dind-socket",
                  mountPath: "/var/run",
                },
              ],
            },
          ],
          volumes: [
            {
              name: "data",
              persistentVolumeClaim: {
                claimName: pvc.metadata.name,
              },
            },
            {
              name: "actions-cache",
              emptyDir: { sizeLimit: "2Gi" },
            },
            {
              name: "config",
              configMap: {
                name: runnerConfigMap.metadata.name,
              },
            },
            {
              name: "bootstrap-scripts",
              configMap: {
                name: bootstrapConfigMap.metadata.name,
                defaultMode: 0o755,
              },
            },
            {
              name: "docker-storage",
              emptyDir: {},
            },
            {
              name: "dind-socket",
              emptyDir: {},
            },
          ],
        },
      },
    },
  }, { dependsOn: [bootstrapConfigMap, runnerConfigMap, secrets, pvc, ...dependencies] });

  return {
    deployment,
    pvc,
    secrets,
    bootstrapConfigMap,
    runnerConfigMap,
  };
}
