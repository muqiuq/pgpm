#!/usr/bin/env bash
# The apps sandbox (docs/25-apps.md §5.1): QuickJS-NG's qjs-wasi.wasm as published (PLM's pin), vendored in
# PGPM.WebUI/src/apps/sandbox/engine/ with its licence, LICENSE.txt, and a VERSION file that pins the
# release and the file's SHA-256 (PLM's tools/quickjs.sh, PLM docs/22-spreadsheet1d.md).
#
#   tools/quickjs.sh check            the vendored file against VERSION
#   tools/quickjs.sh fetch            VERSION's release, downloaded again and checked against it
#   tools/quickjs.sh update 0.18.0    another release: the one deliberate way to move
#
# update checks the download against the SHA-256 GitHub publishes for the release's asset
# before anything is replaced, then writes VERSION. The Vitest engine tests check the vendored file
# against VERSION (src/apps/sandbox/engine.test.ts), so a file changed any other way is a failing test.
#
# On the host: curl and a SHA-256 tool are all it needs.
set -euo pipefail
cd "$(dirname "$0")/.."

REPO=quickjs-ng/quickjs
ASSET=qjs-wasi.wasm
DIR=PGPM.WebUI/src/apps/sandbox/engine

usage() {
  awk 'NR>1 && /^#/ {sub(/^# ?/, ""); print; next} NR>1 {exit}' "$0" >&2
}

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d' ' -f1
  else
    shasum -a 256 "$1" | cut -d' ' -f1
  fi
}

# One line of VERSION: `version=0.17.0`, `sha256=…`.
pinned() {
  sed -n "s/^$1=//p" "$DIR/VERSION"
}

check() {
  local want got
  want=$(pinned sha256)
  [[ -n "$want" ]] || { echo "$DIR/VERSION names no sha256" >&2; return 1; }
  got=$(sha256 "$DIR/$ASSET")
  if [[ "$got" != "$want" ]]; then
    echo "$DIR/$ASSET is not the pinned file: its SHA-256 is $got, VERSION says $want" >&2
    return 1
  fi
  [[ -s "$DIR/LICENSE.txt" ]] || { echo "$DIR/LICENSE.txt is missing" >&2; return 1; }
  echo "quickjs-ng $(pinned version): $ASSET matches VERSION"
}

# Downloads go to a directory of their own, and replace nothing until they are checked.
work=""
scratch() {
  mkdir -p .tmpcheck
  work=$(mktemp -d .tmpcheck/quickjs.XXXXXX)
  trap 'rm -rf "$work"' EXIT
}

download() {
  curl -fsSL -o "$work/$ASSET" "https://github.com/$REPO/releases/download/v$1/$ASSET"
  curl -fsSL -o "$work/LICENSE.txt" "https://raw.githubusercontent.com/$REPO/v$1/LICENSE"
}

# The SHA-256 GitHub publishes for the asset, or nothing. Read from the release's JSON with
# the whitespace taken out, so its formatting does not matter: the first digest after the
# asset's name is its own.
published() {
  curl -fsSL "https://api.github.com/repos/$REPO/releases/tags/v$1" | tr -d ' \n' |
    grep -o "\"name\":\"$ASSET\",.*" | grep -o '"digest":"sha256:[0-9a-f]*"' | head -1 |
    sed 's/^"digest":"sha256://; s/"$//' || true
}

put_in_place() {
  cp "$work/$ASSET" "$DIR/$ASSET"
  cp "$work/LICENSE.txt" "$DIR/LICENSE.txt"
  printf 'version=%s\nsha256=%s\n' "$1" "$2" > "$DIR/VERSION"
}

case "${1:-}" in
  check)
    check
    ;;
  fetch)
    version=$(pinned version)
    want=$(pinned sha256)
    scratch
    download "$version"
    got=$(sha256 "$work/$ASSET")
    if [[ "$got" != "$want" ]]; then
      echo "The download of $version is not the pinned file: its SHA-256 is $got, VERSION says $want" >&2
      exit 1
    fi
    put_in_place "$version" "$want"
    check
    ;;
  update)
    version="${2:-}"
    version="${version#v}"
    [[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "update needs a release, such as 0.18.0" >&2; exit 2; }
    scratch
    download "$version"
    got=$(sha256 "$work/$ASSET")
    want=$(published "$version")
    if [[ -z "$want" ]]; then
      echo "GitHub publishes no SHA-256 for $ASSET of v$version; nothing was replaced" >&2
      exit 1
    fi
    if [[ "$got" != "$want" ]]; then
      echo "The download is not what GitHub publishes: its SHA-256 is $got, published $want; nothing was replaced" >&2
      exit 1
    fi
    put_in_place "$version" "$got"
    check
    echo "Next: ENGINE in PGPM.WebUI/src/apps/sandbox/run.ts to 'quickjs-ng $version',"
    echo "and tools/npm.sh test -- src/apps, which runs the engine tests on the new engine."
    ;;
  *)
    usage
    exit 2
    ;;
esac
