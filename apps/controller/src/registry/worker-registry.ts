import * as k8s from "@kubernetes/client-node";
import { env } from "../env.js";
import { checkWorkerHealth } from "../grpc/client/health.js";

// Interface to represent a tracked worker
interface TrackedWorker {
  pod: k8s.V1Pod; // Changed from deployment to pod
  service: k8s.V1Service;
  guildId: string;
  channelId: string;
  healthy: boolean;
  lastChecked: Date;
}

export class WorkerRegistry {
  private workers: Map<string, TrackedWorker> = new Map();
  private k8sApi: k8s.CoreV1Api;

  constructor() {
    const kc = new k8s.KubeConfig();
    kc.loadFromDefault();
    this.k8sApi = kc.makeApiClient(k8s.CoreV1Api);

    // Load existing workers on startup
    this.loadExistingWorkers()
      .then(() => {
        console.log("Loaded existing workers");
        // Start periodic health checks
        this.startHealthChecks();
      })
      .catch((error) => {
        console.error("Failed to load existing workers:", error);
        // Start periodic health checks anyway
        this.startHealthChecks();
      });
  }

  /**
   * Register a new worker
   */
  async registerWorker(pod: k8s.V1Pod, guildId: string, channelId: string): Promise<void> {
    const podName = pod.metadata?.name || "unknown";

    // Find the associated service
    const services = await this.k8sApi.listNamespacedService({
      namespace: env.K8S_NAMESPACE,
      labelSelector: `app=worker,discord-guild-id=${guildId}`,
    });

    const service = services.items[0];
    if (!service) {
      throw new Error(`No service found for worker ${podName} (guild: ${guildId})`);
    }

    this.workers.set(podName, {
      pod,
      service,
      guildId,
      channelId,
      healthy: false,
      lastChecked: new Date(),
    });

    console.log(
      `Registered worker pod ${podName} and service ${service.metadata?.name} for guild ${guildId}, channel ${channelId}`,
    );
  }

  /**
   * Get information about a worker
   */
  getWorker(podName: string): TrackedWorker | undefined {
    return this.workers.get(podName);
  }

  /**
   * Get all workers for a guild
   */
  getWorkersByGuild(guildId: string): TrackedWorker[] {
    return Array.from(this.workers.values()).filter((worker) => worker.guildId === guildId);
  }

  /**
   * Remove a worker from tracking
   */
  unregisterWorker(podName: string): void {
    this.workers.delete(podName);
    console.log(`Unregistered worker pod ${podName}`);
  }

  /**
   * Get the service DNS name for a worker
   */
  private getWorkerServiceDns(guildId: string): string {
    return `auxbot-worker-${guildId}.${env.K8S_NAMESPACE}.svc.cluster.local:50051`;
  }

  /**
   * Start periodic health checks for all workers
   */
  private startHealthChecks(): void {
    void this.cleanupTerminatedWorkers();

    // Check all workers every 30 seconds
    setInterval(async () => {
      await this.cleanupTerminatedWorkers();

      for (const [podName] of this.workers.entries()) {
        await this.checkWorkerHealth(podName);
      }
    }, 30000);
  }

  /**
   * Check the health of a specific worker
   */
  async checkWorkerHealth(podName: string): Promise<boolean> {
    const worker = this.workers.get(podName);
    if (!worker) {
      console.log(`Worker ${podName} not found for health check`);
      return false;
    }

    try {
      // Use the worker's service DNS name to check health via gRPC
      const address = this.getWorkerServiceDns(worker.guildId);
      const isHealthy = await checkWorkerHealth(address);

      worker.healthy = isHealthy;
      worker.lastChecked = new Date();

      console.log(`Health check for worker ${podName}: ${isHealthy ? "HEALTHY" : "UNHEALTHY"}`);
      return isHealthy;
    } catch (error) {
      console.error(`Error checking health for worker ${podName}:`, error);
      worker.healthy = false;
      worker.lastChecked = new Date();
      return false;
    }
  }

  /**
   * Get all currently tracked workers
   */
  getAllWorkers(): TrackedWorker[] {
    return Array.from(this.workers.values());
  }

  /**
   * Load existing worker deployments from Kubernetes
   */
  private async loadExistingWorkers(): Promise<void> {
    try {
      // Get all pods with the app=worker label in our namespace
      const pods = await this.k8sApi.listNamespacedPod({
        namespace: env.K8S_NAMESPACE,
        labelSelector: "app=worker",
      });

      console.log(`Found ${pods.items.length} worker pods in the cluster`);

      // Process each pod
      for (const pod of pods.items) {
        const podName = pod.metadata?.name;
        if (!podName) continue;

        const phase = pod.status?.phase;
        if (phase === "Succeeded" || phase === "Failed") {
          console.log(`Skipping terminated worker pod ${podName} (phase: ${phase})`);
          continue;
        }

        // Extract guild ID and channel ID from pod labels
        const guildId = pod.metadata?.labels?.["discord-guild-id"];
        const channelId = pod.metadata?.labels?.["discord-channel-id"];

        if (guildId && channelId) {
          // Find the associated service
          const services = await this.k8sApi.listNamespacedService({
            namespace: env.K8S_NAMESPACE,
            labelSelector: `app=worker,discord-guild-id=${guildId}`,
          });

          const service = services.items[0];
          if (!service) {
            console.warn(`No service found for worker ${podName} (guild: ${guildId})`);
            continue;
          }

          // Register this worker with both pod and service
          this.workers.set(podName, {
            pod,
            service,
            guildId,
            channelId,
            healthy: false,
            lastChecked: new Date(),
          });

          console.log(
            `Loaded existing worker pod ${podName} and service ${service.metadata?.name} for guild ${guildId}, channel ${channelId}`,
          );
        } else {
          console.warn(`Found worker pod ${podName} without guild ID or channel ID labels`);
        }
      }
    } catch (error) {
      console.error("Error loading existing workers:", error);
      throw error;
    }
  }

  /**
   * Delete a worker pod and its service, tolerating already-removed resources
   */
  private async deletePodAndService(podName: string): Promise<void> {
    try {
      await this.k8sApi.deleteNamespacedPod({
        name: podName,
        namespace: env.K8S_NAMESPACE,
      });
    } catch (error) {
      if (!this.isNotFoundError(error)) throw error;
    }

    try {
      await this.k8sApi.deleteNamespacedService({
        name: podName,
        namespace: env.K8S_NAMESPACE,
      });
    } catch (error) {
      if (!this.isNotFoundError(error)) throw error;
    }
  }

  private isNotFoundError(error: unknown): boolean {
    return error instanceof k8s.ApiException && error.code === 404;
  }

  /**
   * Remove worker resources for pods that have terminated
   */
  private async cleanupTerminatedWorkers(): Promise<void> {
    try {
      const pods = await this.k8sApi.listNamespacedPod({
        namespace: env.K8S_NAMESPACE,
        labelSelector: "app=worker",
      });

      for (const pod of pods.items) {
        const podName = pod.metadata?.name;
        const phase = pod.status?.phase;

        if (!podName || (phase !== "Succeeded" && phase !== "Failed")) continue;

        try {
          await this.deletePodAndService(podName);

          if (this.workers.has(podName)) {
            this.unregisterWorker(podName);
          }

          console.log(`Cleaned up terminated worker pod ${podName} (phase: ${phase})`);
        } catch (error) {
          console.error(
            `Error cleaning up terminated worker pod ${podName} (phase: ${phase}):`,
            error,
          );
        }
      }
    } catch (error) {
      console.error("Error listing worker pods for cleanup:", error);
    }
  }

  /**
   * Clean up a worker's resources and unregister it
   */
  async cleanupWorker(podName: string): Promise<void> {
    const worker = this.workers.get(podName);
    if (!worker) {
      throw new Error(`Worker ${podName} not found for cleanup`);
    }

    try {
      // Clean up the pod and service
      await this.k8sApi.deleteNamespacedPod({
        name: podName,
        namespace: env.K8S_NAMESPACE,
      });
      await this.k8sApi.deleteNamespacedService({
        name: podName,
        namespace: env.K8S_NAMESPACE,
      });

      // Unregister the worker
      this.unregisterWorker(podName);
      console.log(`Cleaned up resources for worker ${podName}`);
    } catch (error) {
      console.error(`Error cleaning up worker ${podName}:`, error);
      throw error;
    }
  }
}
