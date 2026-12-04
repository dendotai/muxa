import { createHash } from "node:crypto";
import * as path from "node:path";
import { escapeShellCommand } from "./command-builder";

/** The characters Docker takes in a volume name are `[a-zA-Z0-9_.-]` */
const NOT_IN_VOLUME_NAME = /[^a-zA-Z0-9_.-]/g;

/** The tab name of an image: the last part of its name, with no tag or digest */
export function imageTabName(image: string): string {
  const name = image.split("@")[0] ?? image;
  return (name.slice(name.lastIndexOf("/") + 1).split(":")[0] ?? name) || image;
}

/** The hash of the folder path keeps two clones of one repo apart */
export function volumePrefix(folder: string, tabName: string): string {
  const hash = createHash("sha256").update(folder).digest("hex").slice(0, 4);
  return `muxa-${path.basename(folder)}-${hash}-${tabName}`.replace(NOT_IN_VOLUME_NAME, "-");
}

/**
 * The shell script of an image process. The image is inspected inside the process, after the
 * pull, because a missing image has no ports or data folders to read before then. Each value is
 * read as one line and passed as one argument, so a data folder with a space or a `*` works.
 * - `--init`: an image whose main program ignores SIGTERM stops on `muxa stop` too.
 * - A named volume per data folder, which `--rm` keeps, so the data stays between runs.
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
