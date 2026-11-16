#!/usr/bin/env bash
# Copia de la base de datos de TALLERES MALU (contenedor taller_db).
# Cron (root): 0 */6 * * * /bin/bash /root/backups/taller-app/backup_taller.sh >> /root/backups/taller-app/backup.log 2>&1
set -euo pipefail
umask 077

APP_DIR="/root/apps/taller-app"
BACKUP_DIR="/root/backups/taller-app"
WEEKLY_DIR="$BACKUP_DIR/weekly"
CONTAINER="taller_db"
MIN_BYTES=50000            # hoy un dump ronda 400 KB; menos de 50 KB es sospechoso
KEEP_MIN=$((14 * 24 * 60)) # 14 días de copias cada 6 h
KEEP_WEEKLY_MIN=$((56 * 24 * 60)) # 8 semanas de copias semanales

TS="$(date +%F_%H-%M-%S)"
OUT="$BACKUP_DIR/taller_${TS}.dump"
TMP="$OUT.partial"

log() { echo "$(date '+%F %T') $*"; }
fail() { log "ERROR backup: $*"; rm -f "$TMP"; exit 1; }
trap 'fail "falló el comando de la línea $LINENO"' ERR

mkdir -p "$BACKUP_DIR" "$WEEKLY_DIR"
chmod 700 "$BACKUP_DIR" "$WEEKLY_DIR"

# Solo necesitamos DB_USER y DB_NAME del .env (no se copia el .env)
cd "$APP_DIR"
set -a
# shellcheck disable=SC1091
source ./.env
set +a
[ -n "${DB_USER:-}" ] && [ -n "${DB_NAME:-}" ] || fail "faltan DB_USER/DB_NAME en $APP_DIR/.env"

# Sin -t: con TTY la salida pasa por un terminal (CRLF, stderr mezclado) y un dump binario se rompe
docker exec "$CONTAINER" pg_dump -U "$DB_USER" -d "$DB_NAME" -Fc --no-owner > "$TMP" \
  || fail "pg_dump terminó con error"

# Verificación: tamaño mínimo y que pg_restore pueda leer el índice del dump
SIZE=$(stat -c %s "$TMP")
[ "$SIZE" -ge "$MIN_BYTES" ] || fail "dump demasiado pequeño ($SIZE bytes)"
LIST=$(docker exec -i "$CONTAINER" pg_restore --list < "$TMP") || fail "pg_restore --list no puede leer el dump"
grep -q "TABLE DATA public work_orders" <<<"$LIST" || fail "el dump no contiene datos de work_orders"

mv "$TMP" "$OUT"
chmod 600 "$OUT"

# Una copia por semana (enlace duro, no ocupa espacio extra) si no hay ninguna de los últimos 6 días
if [ -z "$(find "$WEEKLY_DIR" -maxdepth 1 -name 'taller_*.dump' -mmin -$((6 * 24 * 60)) -print -quit)" ]; then
  ln "$OUT" "$WEEKLY_DIR/"
  log "Copia semanal: $WEEKLY_DIR/$(basename "$OUT")"
fi

# Retención (incluye los .sql.gz y .env_*.bak del script antiguo, que se irán borrando solos)
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'taller_*.dump' -o -name 'taller_*.sql.gz' -o -name '.env_*.bak' \) -mmin +"$KEEP_MIN" -delete
find "$WEEKLY_DIR" -maxdepth 1 -type f -name 'taller_*.dump' -mmin +"$KEEP_WEEKLY_MIN" -delete
find "$BACKUP_DIR" -type f ! -perm 600 -exec chmod 600 {} +

log "Backup OK: $OUT ($SIZE bytes)"
