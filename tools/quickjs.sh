#!/usr/bin/env bash
# The apps sandbox (docs/25-apps.md §5.1): QuickJS-NG's qjs-wasi.wasm as published (PLM's pin), vendored in
# PGPM.WebUI/src/apps/sandbox/engine/ with its licence, LICENSE.txt, and a VERSION file that pins the
# release and the file's SHA-256 (PLM's tools/quickjs.sh, PLM docs/22-spreadsheet1d.md).
#
#   tools/quickjs.sh check            the vendored files against VERSION
#   tools/quickjs.sh fetch            VERSION's release, downloaded again and checked against it
#   tools/quickjs.sh update 0.18.0    another release: the one deliberate way to move
#   tools/quickjs.sh derive           the Asyncify file again, from the pinned one (docs/30-live-apps.md §5.1–§5.2)
#
# Live apps wait for events inside the engine. Browsers with JSPI do that with the pinned file as it is; for the others
# qjs-wasi.asyncify.wasm is derived from it by Binaryen's wasm-opt (--asyncify, only fd_read may unwind), at the
# Binaryen release VERSION names, in a node container (node never runs on the host). The derivation is reproducible:
# VERSION pins its SHA-256 too, and derive refuses a result that differs from it unless asked to re-pin (--pin).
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
DERIVED=qjs-wasi.asyncify.wasm
DIR=PGPM.WebUI/src/apps/sandbox/engine
ENGINE="${ENGINE:-podman}"
NODE_IMAGE="${NODE_IMAGE:-docker.io/library/node:24-slim}"
NPM_CACHE="${NPM_CACHE:-pgpm-npm-cache}"
DEFAULT_BINARYEN=132.0.0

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
  want=$(pinned sha256_asyncify)
  [[ -n "$want" ]] || { echo "$DIR/VERSION names no sha256_asyncify: tools/quickjs.sh derive --pin" >&2; return 1; }
  got=$(sha256 "$DIR/$DERIVED")
  if [[ "$got" != "$want" ]]; then
    echo "$DIR/$DERIVED is not the derived file: its SHA-256 is $got, VERSION says $want" >&2
    return 1
  fi
  echo "binaryen $(pinned binaryen): $DERIVED matches VERSION"
}

# The Asyncify file, made from the pinned one in $1 (a directory with $ASSET) into the same directory.
asyncify() {
  local binaryen
  binaryen=$(pinned binaryen)
  binaryen="${binaryen:-$DEFAULT_BINARYEN}"
  # shellcheck disable=SC2016
  "$ENGINE" run --rm -v "$PWD/$1:/work" -v "${NPM_CACHE}:/root/.npm" -w /work \
    -e NPM_CONFIG_UPDATE_NOTIFIER=false -e NPM_CONFIG_FUND=false -e NPM_CONFIG_AUDIT=false "$NODE_IMAGE" sh -c '
      npm install --prefix /tmp/binaryen --no-save --loglevel=error "binaryen@$1" >/dev/null &&
      /tmp/binaryen/node_modules/.bin/wasm-opt '"$ASSET"' -O1 --asyncify \
        --pass-arg=asyncify-imports@wasi_snapshot_preview1.fd_read -o '"$DERIVED"'
    ' sh "$binaryen"
  echo "$binaryen"
}

# VERSION's lines, with `key` set to `value` (added when missing).
set_pin() {
  local file="$DIR/VERSION"
  if grep -q "^$1=" "$file"; then
    sed -i.bak "s/^$1=.*/$1=$2/" "$file" && rm -f "$file.bak"
  else
    printf '%s=%s\n' "$1" "$2" >> "$file"
  fi
}

derive() {
  local pin="${1:-}" binaryen got want
  scratch
  cp "$DIR/$ASSET" "$work/$ASSET"
  binaryen=$(asyncify "$work" | tail -1)
  got=$(sha256 "$work/$DERIVED")
  want=$(pinned sha256_asyncify)
  if [[ "$pin" != "--pin" && -n "$want" && "$got" != "$want" ]]; then
    echo "The derived file's SHA-256 is $got, VERSION says $want; nothing was replaced (--pin to re-pin)" >&2
    return 1
  fi
  cp "$work/$DERIVED" "$DIR/$DERIVED"
  set_pin binaryen "$binaryen"
  set_pin sha256_asyncify "$got"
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
  local binaryen
  binaryen=$(pinned binaryen)
  printf 'version=%s\nsha256=%s\nbinaryen=%s\n' "$1" "$2" "${binaryen:-$DEFAULT_BINARYEN}" > "$DIR/VERSION"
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
    trap - EXIT
    rm -rf "$work"
    derive
    check
    ;;
  derive)
    derive "${2:-}"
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
    trap - EXIT
    rm -rf "$work"
    derive --pin
    check
    echo "Next: ENGINE in PGPM.WebUI/src/apps/sandbox/run.ts to 'quickjs-ng $version',"
    echo "and tools/npm.sh test -- src/apps, which runs the engine tests on the new engine."
    ;;
  *)
    usage
    exit 2
    ;;
esac
