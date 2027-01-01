#!/usr/bin/env bash
set -euo pipefail

arquivo="${1:?Uso: optimize-nebula-c.sh arquivo.c}"
test -s "$arquivo"

padrao='void *dados=realloc(a.dados,capacidade*e);'
quantidade="$(grep -oF "$padrao" "$arquivo" | wc -l | tr -d ' ')"
if [[ "$quantidade" -eq 0 ]]; then
  echo "Nenhum append de lista compatível encontrado em $arquivo" >&2
  exit 1
fi

sed -i 's/void \*dados=realloc(a\.dados,capacidade\*e);/void *dados=a.dados; if(capacidade!=a.capacidade) dados=realloc(a.dados,capacidade*e);/g' "$arquivo"

if grep -qF "$padrao" "$arquivo"; then
  echo "A otimização de realloc não foi aplicada integralmente." >&2
  exit 1
fi

echo "Otimização aplicada: $quantidade chamadas de realloc redundantes removidas."
