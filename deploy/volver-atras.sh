#!/usr/bin/env bash
# Vuelve a la versión anterior de la app del taller, tal como estaba justo antes de publicar.
#
# Uso (en el servidor, como root):
#   bash /root/apps/taller-app-nueva/deploy/volver-atras.sh            → explica qué haría (no cambia nada)
#   bash /root/apps/taller-app-nueva/deploy/volver-atras.sh --de-verdad → vuelve atrás
#
# OJO: la versión nueva cambia datos al arrancar (PIN cifrados, matrículas…), así que volver atrás
# también devuelve la base de datos a la copia de antes de publicar. Lo que se haya apuntado
# después NO se pierde del todo: antes se guarda una copia del estado actual en la misma carpeta.
set -euo pipefail

APP_DIR=/root/apps/taller-app
BACKUP_ROOT=/root/backups/taller-app/publicaciones
MODE="${1:-}"
log() { echo "$(date '+%H:%M:%S') $*"; }
die() { echo "PARADO: $*" >&2; exit 1; }

TS=$(cat "$BACKUP_ROOT/ultima" 2>/dev/null || true)
[ -n "$TS" ] || die "no hay ninguna publicación guardada"
B="$BACKUP_ROOT/$TS"
[ -s "$B/db.dump" ] && [ -s "$B/codigo.tgz" ] || die "falta la copia en $B"
docker image inspect "taller-app-api:antes-$TS" >/dev/null 2>&1 || die "falta la imagen taller-app-api:antes-$TS"
docker image inspect "taller-app-web:antes-$TS" >/dev/null 2>&1 || die "falta la imagen taller-app-web:antes-$TS"

log "Volvería a la versión de antes de la publicación $TS:"
log "  1) copia del estado actual en $B/despues-*.dump (por si hay que recuperar algo)"
log "  2) base de datos ← $B/db.dump"
log "  3) código ← $B/codigo.tgz, imágenes ← :antes-$TS"
if [ "$MODE" != "--de-verdad" ]; then
  log "Modo explicación: no se ha cambiado nada. Para hacerlo: $0 --de-verdad"
  exit 0
fi

set -a; . "$APP_DIR/.env"; set +a
umask 077
NOW=$(date +%Y%m%d-%H%M%S)
log "Guardando el estado actual…"
docker exec taller_db pg_dump -U "$DB_USER" -d "$DB_NAME" -Fc > "$B/despues-$NOW.dump"

log "Parando la app (la base de datos sigue)…"
cd "$APP_DIR"
docker compose stop api web

log "Devolviendo la base de datos a la copia de antes…"
docker exec taller_db psql -U "$DB_USER" -d "$DB_NAME" -q -v ON_ERROR_STOP=1 -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
docker exec -i taller_db pg_restore -U "$DB_USER" -d "$DB_NAME" --no-owner --exit-on-error < "$B/db.dump"

log "Devolviendo el código y las imágenes…"
TMP=$(mktemp -d)
tar -xzf "$B/codigo.tgz" -C "$TMP"
rsync -a --delete --exclude=/.env --exclude=/apps/api/keys/ --exclude=/.git/ --exclude=node_modules/ --exclude=/.claude/ "$TMP/" "$APP_DIR/"
rm -rf "$TMP"
docker tag "taller-app-api:antes-$TS" taller-app-api:latest
docker tag "taller-app-web:antes-$TS" taller-app-web:latest
docker compose up -d --no-build api web

sleep 15
WEB=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 https://taller-app.duckdns.org/login || true)
log "Web: $WEB. Vuelta atrás hecha. Lo apuntado tras publicar está en $B/despues-$NOW.dump"
