#!/usr/bin/env bash
# Publica la versión nueva de la app del taller (TALLERES MALU).
#
# Uso (en el servidor, como root):
#   bash /root/apps/taller-app-nueva/deploy/publicar.sh            → solo comprueba (no cambia nada)
#   bash /root/apps/taller-app-nueva/deploy/publicar.sh --de-verdad → copia de seguridad + publicar + comprobar
#
# Antes hay que haber construido las imágenes «:nueva» (ver deploy/PUBLICAR.md).
# Si algo va mal: bash /root/apps/taller-app-nueva/deploy/volver-atras.sh
set -euo pipefail

APP_DIR=/root/apps/taller-app
NEW_DIR=/root/apps/taller-app-nueva
BACKUP_ROOT=/root/backups/taller-app/publicaciones
MODE="${1:-}"

log() { echo "$(date '+%H:%M:%S') $*"; }
die() { echo "PARADO: $*" >&2; exit 1; }

# ── 1. Comprobaciones (no cambian nada) ─────────────────────
log "Comprobando…"
[ -d "$NEW_DIR/apps/api" ] && [ -d "$NEW_DIR/apps/web" ] || die "no está la versión nueva en $NEW_DIR"
docker image inspect taller-app-api:nueva >/dev/null 2>&1 || die "falta la imagen taller-app-api:nueva"
docker image inspect taller-app-web:nueva >/dev/null 2>&1 || die "falta la imagen taller-app-web:nueva"
for c in taller_db taller_api taller_web; do
  [ "$(docker inspect -f '{{.State.Running}}' "$c" 2>/dev/null)" = "true" ] || die "$c no está en marcha"
done
[ -f "$APP_DIR/.env" ] || die "falta $APP_DIR/.env"
[ -f "$APP_DIR/apps/api/keys/google-service-account.json" ] || log "aviso: no hay clave de Google en keys/ (la sincronización con Google no funcionará)"
FREE_GB=$(df -BG --output=avail / | tail -1 | tr -dc '0-9')
[ "$FREE_GB" -ge 5 ] || die "poco disco libre (${FREE_GB} GB)"
log "Todo listo: imágenes nuevas, app real en marcha, ${FREE_GB} GB libres."

if [ "$MODE" != "--de-verdad" ]; then
  log "Modo comprobación: no se ha cambiado nada. Para publicar: $0 --de-verdad"
  exit 0
fi

TS=$(date +%Y%m%d-%H%M%S)
B="$BACKUP_ROOT/$TS"
umask 077
mkdir -p "$B"
chmod 700 "$BACKUP_ROOT" "$B"
set -a; . "$APP_DIR/.env"; set +a

# ── 2. Copia de seguridad (base de datos, código e imágenes) ─
log "Copia de la base de datos…"
docker exec taller_db pg_dump -U "$DB_USER" -d "$DB_NAME" -Fc > "$B/db.dump"
docker exec -i taller_db pg_restore --list < "$B/db.dump" > /dev/null || die "la copia de la base de datos no se puede leer"
[ "$(stat -c %s "$B/db.dump")" -ge 50000 ] || die "la copia de la base de datos es demasiado pequeña"
log "Copia del código…"
tar -czf "$B/codigo.tgz" -C "$APP_DIR" --exclude=./.env --exclude=./apps/api/keys --exclude=node_modules --exclude=./.claude .
log "Guardando las imágenes actuales para volver atrás…"
docker tag taller-app-api:latest "taller-app-api:antes-$TS"
docker tag taller-app-web:latest "taller-app-web:antes-$TS"
echo "$TS" > "$BACKUP_ROOT/ultima"
log "Copia hecha en $B"

# ── 3. Publicar ─────────────────────────────────────────────
log "Pasando el código nuevo a $APP_DIR (sin tocar .env ni la clave de Google)…"
rsync -a --delete \
  --exclude=/.env --exclude=/apps/api/keys/ --exclude=/.git/ --exclude=node_modules/ --exclude=/.claude/ --exclude=.next/ \
  "$NEW_DIR/" "$APP_DIR/"
docker tag taller-app-api:nueva taller-app-api:latest
docker tag taller-app-web:nueva taller-app-web:latest
log "Arrancando la versión nueva (la base de datos no se reinicia)…"
cd "$APP_DIR"
docker compose up -d --no-build api web

# ── 4. Comprobar ────────────────────────────────────────────
log "Esperando a que arranque…"
OK=""
# Si la API no ha cambiado, docker no la reinicia: por eso se mira que responda, no su mensaje de arranque.
for i in $(seq 1 90); do
  if [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 https://taller-app.duckdns.org/api/users/login-options || true)" = "200" ]; then OK=1; break; fi
  sleep 1
done
[ -n "$OK" ] || die "la app nueva no ha arrancado en 90 s. Vuelve atrás: bash $NEW_DIR/deploy/volver-atras.sh"
docker logs --since 5m taller_api 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E "\[Usuarios\]|\[Datos\]" | sed -E 's/^\[Nest\] [0-9]+  - [^ ]+ [^ ]+ [AP]M +//' || true
sleep 5
WEB=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 https://taller-app.duckdns.org/login || true)
LOGIN=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X POST -H 'Content-Type: application/json' -d '{"login":"__prueba__","pin":"000000"}' https://taller-app.duckdns.org/api/auth/login || true)
LISTA=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 https://taller-app.duckdns.org/api/users/login-options || true)
ERR=$(docker logs --since 5m taller_api 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -cE " ERROR |Unhandled" || true)
log "Web: $WEB (debe ser 200) · entrar con datos falsos: $LOGIN (debe ser 401) · lista de usuarios para entrar: $LISTA (debe ser 200) · errores: $ERR"
if [ "$WEB" = "200" ] && [ "$LOGIN" = "401" ] && [ "$LISTA" = "200" ]; then
  log "PUBLICADA. Copia para volver atrás: $B"
else
  die "algo no responde como debe. Mira los registros (docker logs taller_api) o vuelve atrás: bash $NEW_DIR/deploy/volver-atras.sh"
fi
