import { spawnSync } from "node:child_process";
import type { ReadyCheck } from "./parser";

/** A service of `docker compose config --format json`, with the keys muxa reads */
export interface ComposeFileService {
  depends_on?: Record<string, { condition?: string; required?: boolean }> | null;
  container_name?: string | null;
  healthcheck?: { disable?: boolean } | null;
}

/** A Compose service that muxa runs as a process */
export interface ComposeProcess {
  service: string;
  /** No `-d` names it: a service that muxa runs needs it */
  added: boolean;
  /** The services it waits for, each a process too */
  deps: string[];
  /** The check that tells it is ready, written only when a process waits on it; none for a job */
  ready?: ReadyCheck;
  /** A service that must complete successfully: its dependents wait for it to end */
  job: boolean;
}

/** The tag of an added dependency's task, so muxa names it without the ` *` of its tab */
export const ADDED_DEPENDENCY_TAG = "added-dependency";

/** The tab name of an added dependency ends with it */
export const ADDED_SUFFIX = " *";

/**
 * `--ansi never` keeps the log file plain, and `--menu=false` keeps Compose's key menu out of it.
 * `--exit-code-from` exits with the container's code, which `up` alone does not.
 * `--no-deps`: each dependency runs as its own process, and a second `up` of it can re-create
 * the container that process started, or run a completed job again (#126).
 */
export function composeCommand(service: string): string {
  return `docker compose --ansi never up --menu=false --no-log-prefix --no-deps --exit-code-from ${service} ${service}`;
}

/** The services of the Compose file in `cwd`; read from Compose's own output, so muxa needs no YAML package */
export function readComposeServices(cwd: string): Record<string, ComposeFileService> {
  const result = spawnSync("docker", ["compose", "config", "--format", "json"], {
    cwd,
    encoding: "utf8",
  });
  if (result.error) {
    throw new Error(
      (result.error as NodeJS.ErrnoException).code === "ENOENT"
        ? "muxa -d runs Docker Compose, and docker is not in PATH"
        : `muxa cannot start docker: ${result.error.message}`,
    );
  }
  if (result.status !== 0) {
    throw new Error(
      `muxa cannot read the Docker Compose file in ${cwd}: ${(result.stderr || result.stdout).trim()}`,
    );
  }
  return (
    (JSON.parse(result.stdout) as { services?: Record<string, ComposeFileService> }).services ?? {}
  );
}

/**
 * The processes of the services that `-d` names, then of each service they need that no `-d` names.
 * A dependent starts only once its dependency is ready, at least attached, because its
 * `up --no-deps` neither starts the dependency nor waits for it.
 */
export function composeProcesses(
  named: string[],
  services: Record<string, ComposeFileService>,
): ComposeProcess[] {
  const order = [...named];
  for (let i = 0; i < order.length; i++) {
    const service = order[i] ?? "";
    if (!services[service]) {
      throw new Error(
        `No service '${service}' in the Docker Compose file. Its services: ${Object.keys(services).join(", ")}`,
      );
    }
    for (const dependency of dependenciesOf(services[service])) {
      if (!order.includes(dependency)) order.push(dependency);
    }
  }

  const conditions = order.flatMap((service) =>
    Object.entries(services[service]?.depends_on ?? {}).map(([dependency, { condition }]) => ({
      dependency,
      condition,
    })),
  );
  return order.map((service, i): ComposeProcess => {
    const job = conditions.some(
      ({ dependency, condition }) =>
        dependency === service && condition === "service_completed_successfully",
    );
    return {
      service,
      added: i >= named.length,
      deps: dependenciesOf(services[service]),
      ...(!job && { ready: readyCheckOf(service, services[service]) }),
      job,
    };
  });
}

function readyCheckOf(service: string, config: ComposeFileService | undefined): ReadyCheck {
  if (config?.healthcheck && !config.healthcheck.disable) {
    return {
      cmd: ["sh", "-c", `[ "$(docker compose ps --format '{{.Health}}' ${service})" = healthy ]`],
    };
  }
  return { log: `Attaching to ${config?.container_name ?? `${service}-1`}` };
}

function dependenciesOf(service: ComposeFileService | undefined): string[] {
  return Object.keys(service?.depends_on ?? {});
}
