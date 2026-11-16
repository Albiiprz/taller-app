# Copias de seguridad — TALLERES MALU

## Qué se copia, cada cuánto y dónde

- **Qué:** la base de datos PostgreSQL de la app (contenedor `taller_db`, todas las tablas). No se copia el `.env`.
- **Cada cuánto:** cada 6 horas (00, 06, 12, 18 UTC), por cron de root en el servidor `213.32.25.188`.
- **Dónde:**
  - Servidor: `/root/backups/taller-app/taller_<fecha>.dump` (14 días) y `/root/backups/taller-app/weekly/` (una por semana, 8 semanas). Carpeta 700, ficheros 600.
  - Mac de Alba (copia fuera del servidor): `~/Backups/taller-app/`, se traen una vez al día los dumps de los últimos 2 días, se guardan 30 días.
- **Log:** `/root/backups/taller-app/backup.log` en el servidor (`Backup OK` o `ERROR backup: ...`) y `~/Backups/taller-app/pull.log` en el Mac.

Formato: `pg_dump -Fc` (custom). Va ya comprimido, `pg_restore --list` permite comprobar que el fichero se lee entero, y deja restaurar una sola tabla si hace falta. Al ser binario, obliga a no usar `docker exec -t` (el TTY lo rompería).

## Cómo restaurar

Siempre primero en un contenedor de prueba; solo después, y con permiso, sobre producción.

```bash
# 1. Prueba en un contenedor desechable (no toca producción)
ssh root@213.32.25.188
cd /root/apps/taller-app && set -a && . ./.env && set +a
F=$(ls -1t /root/backups/taller-app/taller_*.dump | head -1)
docker run -d --name taller-restore-test --network none \
  -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_USER="$DB_USER" -e POSTGRES_DB=prueba postgres:16
sleep 5
docker exec -i taller-restore-test pg_restore -U "$DB_USER" -d prueba --no-owner --exit-on-error < "$F"
docker exec taller-restore-test psql -U "$DB_USER" -d prueba -c "select count(*) from work_orders"
docker rm -f taller-restore-test

# 2. Restauración real sobre taller_db (BORRA lo que haya; parar la API antes)
cd /root/apps/taller-app && docker compose stop api
docker exec -i taller_db pg_restore -U "$DB_USER" -d "$DB_NAME" --clean --if-exists --no-owner --exit-on-error < "$F"
docker compose start api
```

Dumps antiguos `.sql.gz` (del script anterior, hasta que caduquen):

```bash
zcat taller_<fecha>.sql.gz | sed 's/\r$//' | docker exec -i <contenedor> psql -U "$DB_USER" -d <base> -v ON_ERROR_STOP=1
```

(El `sed` quita los `\r` que metía `docker exec -t`; en la prueba restauró bien también sin él.)

## Instalar el script nuevo en el servidor (pendiente, necesita permiso de Alba)

La línea del cron no cambia.

```bash
scp deploy/backup/backup_taller.sh root@213.32.25.188:/root/backups/taller-app/backup_taller.sh.new
ssh root@213.32.25.188
cd /root/backups/taller-app
cp backup_taller.sh backup_taller.sh.old && mv backup_taller.sh.new backup_taller.sh
chmod 700 backup_taller.sh
bash backup_taller.sh && tail -2 backup.log       # prueba manual: debe decir "Backup OK"
```

Al instalarlo, los `.sql.gz` y las copias `.env_*.bak` viejas se borran solas a los 14 días. Si se quieren quitar antes las `.env_*.bak` (hay ~60 copias del `.env` en claro): `rm /root/backups/taller-app/.env_*.bak` (con permiso).

## Instalar la copia en el Mac (pendiente, necesita permiso de Alba)

```bash
mkdir -p ~/bin ~/Backups/taller-app && chmod 700 ~/Backups/taller-app
cp deploy/backup/pull_taller_backups_mac.sh ~/bin/ && chmod 700 ~/bin/pull_taller_backups_mac.sh
bash ~/bin/pull_taller_backups_mac.sh                 # prueba manual: "Pull OK"
cp deploy/backup/com.tolai.taller-backup-pull.plist ~/Library/LaunchAgents/
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.tolai.taller-backup-pull.plist
launchctl kickstart gui/$(id -u)/com.tolai.taller-backup-pull && tail ~/Backups/taller-app/pull.log
```

La clave ssh tiene que funcionar sin preguntar (sin passphrase o guardada en el llavero), porque launchd no tiene terminal.

## Copia del `.env` fuera del servidor (una sola vez, la hace Alba)

El `.env` ya no se copia en cada backup. Para tener una copia segura, una vez y a mano:

```bash
scp root@213.32.25.188:/root/apps/taller-app/.env ~/Backups/taller-app/env_taller_$(date +%F).secret
chmod 600 ~/Backups/taller-app/env_taller_*.secret
```

No enviarlo por correo/chat ni subirlo a git. Repetir solo si cambian las claves. (El pull diario no lo toca ni lo borra: solo gestiona `taller_*`.)

## Última prueba de restauración

**2026-11-16 12:03 UTC**, con `taller_2026-11-16_12-00-01.sql.gz` (script antiguo) en un contenedor `postgres:16` desechable (`--network none`), y con un dump `-Fc` del script nuevo.

- El dump antiguo tiene **CRLF en las 13.998 líneas** (efecto de `docker exec -t`). Aun así restauró **sin errores** (también con `ON_ERROR_STOP=1`) y no quedó ningún `\r` en los datos de las 19 tablas; 21 claves foráneas igual que en vivo.
- El script nuevo (`-Fc`, sin `-t`) restauró con `pg_restore --exit-on-error` sin errores.

| Tabla | En vivo | Restaurado (.sql.gz) | Restaurado (.dump nuevo) |
|---|---|---|---|
| users | 14 | 14 | 14 |
| clients | 708 | 708 | 708 |
| vehicles | 862 | 862 | 862 |
| work_orders | 1034 | 1034 | 1034 |
| appointments | 1089 | 1089 | 1089 |
| audit_events | 866 | 866 | 866 |
| stock_moves | 0 | 0 | 0 |
