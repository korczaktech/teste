#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NEBULA_COMPILER_COMMIT="${NEBULA_COMPILER_COMMIT:-861536a30e1a0a45e4c78abb87778406a735db27}"
NEBULA_VERSION="${NEBULA_VERSION:-0.2.23}"
COMPILER="/tmp/nebula-stage2-${NEBULA_COMPILER_COMMIT}"
COMPILER_URL="https://raw.githubusercontent.com/korczaktech/Nebula/${NEBULA_COMPILER_COMMIT}/build/nebula-stage2"
GENERATED="/tmp/drosophila-nebula-backend.c"

if [[ "${SKIP_NEBULA_BUILD:-0}" == "1" ]]; then
  echo "Nebula build skipped by SKIP_NEBULA_BUILD=1"
  exit 0
fi

command -v curl >/dev/null
command -v cc >/dev/null

curl --fail --location --retry 3 "$COMPILER_URL" --output "$COMPILER"
chmod 0755 "$COMPILER"
test "$("$COMPILER" --version)" = "Nebula Compiler $NEBULA_VERSION"

cd "$ROOT"
"$COMPILER" check backend/servidor.nbx
"$COMPILER" emit-c backend/servidor.nbx -o "$GENERATED"
echo "Nebula stdin/stdout lowering:"
grep -n "ler_linha_entrada" "$GENERATED" | head -10 || true
grep -n "escrever_linha_saida" "$GENERATED" | head -10 || true
bash scripts/optimize-nebula-c.sh "$GENERATED"
test -s "$GENERATED"

mkdir -p "$ROOT/runtime"
cc -std=c11 -O3 -flto -march=x86-64 -mtune=generic -mno-avx -mno-avx2 -mno-fma -mno-bmi -mno-bmi2 \
  "$GENERATED" -o "$ROOT/runtime/nebula-backend" -lm
chmod 0755 "$ROOT/runtime/nebula-backend"

test -x "$ROOT/runtime/nebula-backend"
echo "Nebula backend compiled successfully with Stage2 $NEBULA_VERSION."
