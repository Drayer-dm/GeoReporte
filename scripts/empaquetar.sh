#!/usr/bin/env bash
# Arma el .zip de entrega con la regla de empaquetado limpio del examen:
#  - solo entran los archivos que git no ignora, así que quedan fuera node_modules/, .angular/,
#    www/, dist/, .gradle/, android/app/build/ y demás compilados;
#  - se añade .env (claves públicas de cliente), que no está en git, para que el proyecto
#    se ejecute sin configurar nada.
# Uso: npm run empaquetar            → ../EX_PROYECTO_DURAN_DRAYER.zip
#      bash scripts/empaquetar.sh OTRO_NOMBRE
set -euo pipefail

cd "$(dirname "$0")/.."
nombre="${1:-EX_PROYECTO_DURAN_DRAYER}"
carpeta="$(basename "$PWD")"
destino="$(cd .. && pwd)/${nombre}.zip"

if [ ! -f .env ]; then
  echo "Falta .env: cópialo desde .env.example y complétalo antes de empaquetar." >&2
  exit 1
fi

lista="$(mktemp)"
trap 'rm -f "$lista"' EXIT

rm -f "$destino"
git ls-files --cached --others --exclude-standard | while IFS= read -r f; do
  if [ -f "$f" ]; then printf '%s/%s\n' "$carpeta" "$f"; fi
done > "$lista"
printf '%s/.env\n' "$carpeta" >> "$lista"

(cd .. && zip -q -X "$destino" -@ < "$lista")

if unzip -Z1 "$destino" | grep -qE "^${carpeta}/(node_modules|\.angular|www|dist|android/\.gradle|android/app/build)/"; then
  echo "Error: el .zip contiene carpetas prohibidas (node_modules, www, compilados…)." >&2
  exit 1
fi

echo "Listo: $destino ($(du -h "$destino" | cut -f1), $(unzip -Z1 "$destino" | wc -l) archivos)"
