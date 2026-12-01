import { spawnSync } from "node:child_process";

/** A service of `docker compose config --format json`, with the keys muxa reads */
export interface ComposeFileService {
  depends_on?: Record<string, { condition?: string; required?: boolean }> | null;
  container_name?: string | null;
}

/** A Compose service that muxa runs as a process */
export interface ComposeProcess {
  service: string;
  /** No `-d` names it: a service that muxa runs needs it */
  added: boolean;
  /** The services it waits for, each a process too */
  deps: string[];
  /** The log line after which the services that need it start */
  ready?: string;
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
 */
export function composeCommand(service: string): string {
  return `docker compose --ansi never up --menu=false --no-log-prefix --exit-code-from ${service} ${service}`;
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
 * Compose waits for a dependency's healthcheck itself; muxa starts a dependent only once its
 * dependency attached, because two `up` that both start one container clash on its name.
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
    const needed = conditions.filter(({ dependency }) => dependency === service);
    const job = needed.some(({ condition }) => condition === "service_completed_successfully");
    const container = services[service]?.container_name ?? `${service}-1`;
    return {
      service,
      added: i >= named.length,
      deps: dependenciesOf(services[service]),
      ...(needed.length > 0 && !job && { ready: `Attaching to ${container}` }),
      job,
    };
  });
}

function dependenciesOf(service: ComposeFileService | undefined): string[] {
  return Object.keys(service?.depends_on ?? {});
}
