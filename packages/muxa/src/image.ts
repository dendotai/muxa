import { createHash } from "node:crypto";
import * as path from "node:path";
import { escapeShellCommand } from "./shell";

/** The characters Docker takes in a volume name are `[a-zA-Z0-9_.-]` */
const NOT_IN_VOLUME_NAME = /[^a-zA-Z0-9_.-]/g;

/** Docker's short IDs are 12 hex digits long, so a digest's first 12 tell two images apart */
const DIGEST_LENGTH = 12;

/** The last part of an image's name, after a registry host that can hold a `:port` */
function imageParts(image: string): { name: string; tag?: string; digest?: string } {
  const [fullName = image, digest] = image.split("@");
  const [name = fullName, tag] = fullName.slice(fullName.lastIndexOf("/") + 1).split(":");
  return { name, tag, digest };
}

/** The tab name of an image: the last part of its name, with no tag or digest */
export function imageTabName(image: string): string {
  return imageParts(image).name || image;
}

/** Docker runs the digest when an image has both, and `latest` when it has neither */
function imageTagOrDigest(image: string): string {
  const { tag, digest } = imageParts(image);
  if (digest) return digest.slice(0, digest.indexOf(":") + 1 + DIGEST_LENGTH);
  return tag ?? "latest";
}

/**
 * The hash of the directory path keeps two clones of one repo apart, and the tag or digest keeps
 * two versions of one image apart: Postgres 16 fails on the data directory of Postgres 15.
 */
export function volumePrefix(dir: string, tabName: string, image: string): string {
  const hash = createHash("sha256").update(dir).digest("hex").slice(0, 4);
  return `muxa-${path.basename(dir)}-${hash}-${tabName}-${imageTagOrDigest(image)}`.replace(
    NOT_IN_VOLUME_NAME,
    "-",
  );
}

/**
 * The shell script of an image process. The image is inspected inside the process, after the
 * pull, because a missing image has no ports or data directories to read before then. Each value is
 * read as one line and passed as one argument, so a data directory with a space or a `*` works.
 * - `--init`: an image whose main program ignores SIGTERM stops on `muxa stop` too.
 * - A named volume per data directory, which `--rm` keeps, so the data stays between runs.
 * - `exec`: the process exits with the container's exit code.
 */
export function imageCommand(image: string, env: string[], prefix: string): string {
  const quote = (text: string) => `'${escapeShellCommand(text)}'`;
  const quotedImage = quote(image);
  const template =
    "{{range $p, $_ := .Config.ExposedPorts}}port {{$p}}{{println}}{{end}}" +
    "{{range $v, $_ := .Config.Volumes}}volume {{$v}}{{println}}{{end}}";
  const envFlags = env.map((value) => ` -e ${quote(value)}`).join("");
  return `docker image inspect ${quotedImage} >/dev/null 2>&1 || docker pull ${quotedImage} || exit
info=$(docker image inspect -f ${quote(template)} ${quotedImage}) || exit
set --
while read -r kind value; do
  case $kind in
    port) set -- "$@" -p "127.0.0.1:\${value%/*}:$value" ;;
    volume) set -- "$@" -v "${prefix}$(printf %s "$value" | tr -c 'a-zA-Z0-9_.-' -):$value" ;;
  esac
done <<MUXA_IMAGE
$info
MUXA_IMAGE
exec docker run --rm --init "$@"${envFlags} ${quotedImage}`;
}
