#!/bin/bash
# Download every tool in tools.toml, or the one named, into .tools/ and link its executable into .tools/bin/. A tool whose version is already in .tools/ is not downloaded again.
#
#   maintenance/tools/install-tools.sh
#   maintenance/tools/install-tools.sh zizmor
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
tools="$root/.tools"
only="${1:-}"
mkdir -p "$tools/bin"

# This machine's name in a Rust release (`{target}` in `file`) and in one that GoReleaser made (`{os_arch}`), whose file for macOS holds both architectures.
case "$(uname -m)" in
    arm64 | aarch64) rust_arch=aarch64 go_arch=arm64 ;;
    *) rust_arch=x86_64 go_arch=amd64 ;;
esac
case "$(uname -s)" in
    Darwin) target="$rust_arch-apple-darwin" os_arch=darwin_all ;;
    *) target="$rust_arch-unknown-linux-gnu" os_arch="linux_$go_arch" ;;
esac

# tools.toml holds only flat tables of quoted strings, so awk reads it and the script needs no TOML library. Each output line: name repo version file.
entries="$(awk '
    /^[[:space:]]*(#|$)/ { next }
    /^\[.+\]$/ { if (name != "") print name, repo, version, file; name = substr($0, 2, length($0) - 2); repo = version = file = ""; next }
    match($0, /^[[:space:]]*(repo|version|file)[[:space:]]*=[[:space:]]*"[^"]*"/) {
        key = $1; sub(/=.*/, "", key)
        value = $0; sub(/^[^"]*"/, "", value); sub(/".*/, "", value)
        if (key == "repo") repo = value; else if (key == "version") version = value; else file = value
        next
    }
    { print "tools.toml: cannot read line " NR ": " $0 > "/dev/stderr"; exit 1 }
    END { if (name != "") print name, repo, version, file }
' "$root/tools.toml")"

found=
while read -r name repo version file; do
    [ -z "$only" ] || [ "$name" = "$only" ] || continue
    found=1
    if [ -z "$repo" ] || [ -z "$version" ] || [ -z "$file" ]; then
        echo "tools.toml: [$name] needs repo, version and file" >&2
        exit 1
    fi
    file="${file//\{target\}/$target}"
    file="${file//\{os_arch\}/$os_arch}"
    file="${file//\{version\}/${version#v}}"
    dir="$tools/$name/$version"
    if [ ! -x "$dir/$name" ]; then
        echo "Installing $name $version from $repo"
        # Unpacked beside its place and moved there whole, so an install that stops halfway never passes for a finished one.
        part="$dir.part"
        rm -rf "${dir:?}" "${part:?}"
        mkdir -p "$part"
        url="https://github.com/$repo/releases/download/$version/$file"
        # The authors publish no checksum for every file (SwiftFormat has none), so a download is trusted by its version tag over HTTPS.
        if ! curl --fail --silent --show-error --location --retry 3 --connect-timeout 10 --output "$part/$file" "$url"; then
            echo "$name $version is not installed, because the download of $url failed. Check the network connection and this tool's lines in tools.toml, then run the command again. The tool then stays in .tools/, and runs with no network." >&2
            exit 1
        fi
        case "$file" in
            *.zip) unzip -q -o "$part/$file" -d "$part" ;;
            *.tar.gz) tar -xzf "$part/$file" -C "$part" ;;
            *)
                echo "tools.toml: [$name] has the file $file, and only a .zip or a .tar.gz can be unpacked" >&2
                exit 1
                ;;
        esac
        rm "${part:?}/${file:?}"
        if [ ! -x "$part/$name" ]; then
            echo "$repo $version: $file holds no executable named $name at its top level" >&2
            exit 1
        fi
        mv "$part" "$dir"
    fi
    ln -sfn "../$name/$version/$name" "$tools/bin/$name"
    # A command that runs the tool compares this copy with tools.toml to see that a pin moved since the tool's last install.
    cp "$root/tools.toml" "$tools/$name/tools.toml"
done <<<"$entries"

if [ -n "$only" ] && [ -z "$found" ]; then
    echo "tools.toml has no tool named $only" >&2
    exit 1
fi
