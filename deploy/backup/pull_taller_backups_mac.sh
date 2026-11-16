#!/bin/bash
# Trae al Mac las copias recientes de TALLERES MALU (copia fuera del servidor).
# Lo lanza launchd una vez al día (com.tolai.taller-backup-pull.plist).
set -euo pipefail
umask 077

SERVER="root@213.32.25.188"
REMOTE_DIR="/root/backups/taller-app"
LOCAL_DIR="$HOME/Backups/taller-app"
KEEP_DAYS=30

log() { echo "$(date '+%F %T') $*"; }
trap 'log "ERROR pull: falló la línea $LINENO"' ERR

mkdir -p "$LOCAL_DIR"
chmod 700 "$LOCAL_DIR"

# Solo los dumps de los últimos 2 días (nunca .env ni logs)
FILES=$(ssh -o BatchMode=yes -o ConnectTimeout=20 "$SERVER" \
  "cd $REMOTE_DIR && find . -maxdepth 2 -type f \( -name 'taller_*.dump' -o -name 'taller_*.sql.gz' \) -mmin -2880 | sed 's|^\./||'")
[ -n "$FILES" ] || { log "ERROR pull: no hay dumps recientes en el servidor"; exit 1; }

printf '%s\n' "$FILES" | rsync -a --chmod=D700,F600 --files-from=- \
  -e "ssh -o BatchMode=yes -o ConnectTimeout=20" "$SERVER:$REMOTE_DIR/" "$LOCAL_DIR/"

# Comprobación ligera: los .dump empiezan por PGDMP y los .gz pasan gzip -t
BAD=0
while IFS= read -r f; do
  p="$LOCAL_DIR/$f"
  case "$f" in
    *.dump) [ "$(head -c 5 "$p")" = "PGDMP" ] || { log "ERROR pull: $f no parece un dump"; BAD=1; } ;;
    *.gz) gzip -t "$p" || { log "ERROR pull: $f gzip dañado"; BAD=1; } ;;
  esac
done <<<"$FILES"

find "$LOCAL_DIR" -type f -name 'taller_*' -mtime +"$KEEP_DAYS" -delete

[ "$BAD" -eq 0 ] || exit 1
log "Pull OK: $(printf '%s\n' "$FILES" | wc -l | tr -d ' ') ficheros en $LOCAL_DIR"
