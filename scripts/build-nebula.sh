#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="${NEBULA_VERSION:-v0.2.17}"
ARCHIVE="/tmp/nebula-${VERSION}.tar.gz"
CHECKSUMS="/tmp/nebula-${VERSION}.sha256"
DIST="/tmp/nebula-${VERSION}"
COMPILER="${DIST}/nebula/nebula"
GENERATED="/tmp/drosophila-nebula-backend.c"

if [[ "${SKIP_NEBULA_BUILD:-0}" == "1" ]]; then
  echo "Nebula build skipped by SKIP_NEBULA_BUILD=1"
  exit 0
fi

command -v curl >/dev/null
command -v tar >/dev/null
command -v cc >/dev/null
command -v sha256sum >/dev/null

curl --fail --location --retry 3 \
  "https://github.com/korczaktech/Nebula/releases/download/${VERSION}/nebula-linux-x86_64.tar.gz" \
  --output "$ARCHIVE"
curl --fail --location --retry 3 \
  "https://github.com/korczaktech/Nebula/releases/download/${VERSION}/SHA256SUMS" \
  --output "$CHECKSUMS"

EXPECTED="$(awk '$2 == "nebula-linux-x86_64.tar.gz" { print $1 }' "$CHECKSUMS")"
test -n "$EXPECTED"
printf '%s  %s\n' "$EXPECTED" "$ARCHIVE" | sha256sum --check -

rm -rf "$DIST"
mkdir -p "$DIST"
tar -xzf "$ARCHIVE" -C "$DIST"
test -x "$COMPILER"

cd "$ROOT"
"$COMPILER" check backend/servidor.nbx
"$COMPILER" emit-c backend/servidor.nbx -o "$GENERATED"
test -s "$GENERATED"

mkdir -p "$ROOT/bin"
cc -std=c11 -O2 -march=x86-64 -mtune=generic -mno-avx -mno-avx2 -mno-fma -mno-bmi -mno-bmi2 \
  "$GENERATED" -o "$ROOT/bin/nebula-backend" -lm
chmod 0755 "$ROOT/bin/nebula-backend"

timeout 120s "$ROOT/bin/nebula-backend" </dev/null >/tmp/drosophila-nebula-startup.out 2>/tmp/drosophila-nebula-startup.err || status=$?
if [[ "${status:-0}" -ne 0 ]]; then
  cat /tmp/drosophila-nebula-startup.err >&2
  exit "${status}"
fi
grep -q '^READY$' /tmp/drosophila-nebula-startup.out
echo "Nebula backend compiled and startup handshake verified."
