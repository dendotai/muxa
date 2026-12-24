import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { imageCommand, volumePrefix } from "@/image";
import { imageTabName } from "@/image-name";

describe("imageTabName", () => {
  it("takes the last part of the image name, with no tag or digest", () => {
    expect(imageTabName("postgres:16")).toBe("postgres");
    expect(imageTabName("ghcr.io/acme/api:1.2")).toBe("api");
    expect(imageTabName("localhost:5000/cache")).toBe("cache");
    expect(imageTabName(`redis@sha256:${"a".repeat(64)}`)).toBe("redis");
    expect(imageTabName("redis")).toBe("redis");
  });

  it("takes an image that has no name at its end as typed", () => {
    expect(imageTabName("acme/")).toBe("acme/");
  });
});

describe("volumePrefix", () => {
  it("names the directory, a hash of its path, the tab, and the tag, in the characters Docker takes", () => {
    expect(volumePrefix("/work/shop", "postgres", "postgres:16")).toMatch(
      /^muxa-shop-[0-9a-f]{4}-postgres-16$/,
    );
    expect(volumePrefix("/work/my shop", "db 2", "redis:7.2")).toMatch(
      /^muxa-my-shop-[0-9a-f]{4}-db-2-7\.2$/,
    );
  });

  it("keeps two clones of one repo apart", () => {
    expect(volumePrefix("/a/shop", "postgres", "postgres")).not.toBe(
      volumePrefix("/b/shop", "postgres", "postgres"),
    );
  });

  it("keeps two versions of one image apart", () => {
    expect(volumePrefix("/work/shop", "postgres", "postgres:15")).not.toBe(
      volumePrefix("/work/shop", "postgres", "postgres:16"),
    );
  });

  it("gives an image with no tag the volumes of its latest tag", () => {
    expect(volumePrefix("/work/shop", "cache", "localhost:5000/cache")).toBe(
      volumePrefix("/work/shop", "cache", "localhost:5000/cache:latest"),
    );
  });

  it("names a pinned image by its digest", () => {
    const a = `redis:7@sha256:${"a".repeat(64)}`;
    const b = `redis:7@sha256:${"b".repeat(64)}`;

    expect(volumePrefix("/work/shop", "redis", a)).toMatch(
      /^muxa-shop-[0-9a-f]{4}-redis-sha256-a{12}$/,
    );
    expect(volumePrefix("/work/shop", "redis", a)).not.toBe(volumePrefix("/work/shop", "redis", b));
  });
});

describe("imageCommand", () => {
  // A docker that logs each call; `image inspect -f` prints what the real template gives for an
  // image with `EXPOSE 5432 7000/udp` and `VOLUME /data "/my data"`
  let binDir: string;
  const INSPECTED = "port 5432/tcp\nport 7000/udp\nvolume /data\nvolume /my data\n";

  beforeEach(() => {
    binDir = fs.mkdtempSync(path.join(os.tmpdir(), "muxa-fake-docker-"));
    fs.writeFileSync(
      path.join(binDir, "docker"),
      `#!/bin/sh
for arg in "$@"; do printf '[%s]' "$arg" >> "${binDir}/calls"; done; echo >> "${binDir}/calls"
case "$1 $2 $3" in
  "image inspect -f") printf '${INSPECTED}' ;;
  "image inspect "*) [ -f "${binDir}/pulled" ] ;;
  "pull "*) [ -f "${binDir}/no-pull" ] && exit 18; touch "${binDir}/pulled" ;;
  "run "*) exit 7 ;;
esac
`,
      { mode: 0o755 },
    );
  });

  afterEach(() => {
    fs.rmSync(binDir, { recursive: true, force: true });
  });

  const run = (command: string) => {
    const result = spawnSync("sh", ["-c", command], {
      env: { ...process.env, PATH: `${binDir}${path.delimiter}${process.env.PATH}` },
    });
    const calls = fs.existsSync(path.join(binDir, "calls"))
      ? fs.readFileSync(path.join(binDir, "calls"), "utf8").trim().split("\n")
      : [];
    return { status: result.status, calls };
  };

  it("pulls a missing image, then runs it with its ports, volumes, and env, with the container's exit code", () => {
    const result = run(
      imageCommand("postgres:16", ["POSTGRES_PASSWORD=it's"], "muxa-shop-3f2a-db"),
    );

    expect(result.calls).toEqual([
      "[image][inspect][postgres:16]",
      "[pull][postgres:16]",
      expect.stringMatching(/^\[image\]\[inspect\]\[-f\]\[.*\]\[postgres:16\]$/),
      "[run][--rm][--init]" +
        "[-p][127.0.0.1:5432:5432/tcp][-p][127.0.0.1:7000:7000/udp]" +
        "[-v][muxa-shop-3f2a-db-data:/data][-v][muxa-shop-3f2a-db-my-data:/my data]" +
        "[-e][POSTGRES_PASSWORD=it's][postgres:16]",
    ]);
    expect(result.status).toBe(7);
  });

  it("does not pull an image that is there", () => {
    fs.writeFileSync(path.join(binDir, "pulled"), "");

    expect(run(imageCommand("redis", [], "muxa-shop-3f2a-redis")).calls).not.toContainEqual(
      "[pull][redis]",
    );
  });

  it("exits with the pull's code when the pull fails, and runs nothing", () => {
    fs.writeFileSync(path.join(binDir, "no-pull"), "");

    const result = run(imageCommand("nope", [], "muxa-shop-3f2a-nope"));

    expect(result.status).toBe(18);
    expect(result.calls).toHaveLength(2);
  });
});
