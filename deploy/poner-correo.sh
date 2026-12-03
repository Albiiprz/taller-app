#!/usr/bin/env bash
# Pone (o cambia) el correo desde el que la app manda las hojas. Se ejecuta en el servidor:
#   bash /root/apps/taller-app/deploy/poner-correo.sh
# La contraseña se escribe aquí, no se ve y no pasa por ningún otro sitio. Antes de guardar, comprueba que entra.
set -euo pipefail
umask 077
APP_DIR=${APP_DIR:-/root/apps/taller-app}
ENV="$APP_DIR/.env"
API=${API:-taller_api}
HOST=${SMTP_HOST_NUEVO:-authsmtp.securemail.pro}
PUERTO=${SMTP_PORT_NUEVO:-465}
[ -f "$ENV" ] || { echo "No encuentro $ENV"; exit 1; }

read -rp "Correo del taller [contacto@talleresmalu.es]: " CORREO
CORREO=${CORREO:-contacto@talleresmalu.es}
[[ "$CORREO" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || { echo "Ese correo no es válido."; exit 1; }
read -rsp "Contraseña de ese correo (no se ve al escribir): " CLAVE; echo
[ -n "$CLAVE" ] || { echo "Sin contraseña no se puede."; exit 1; }
case "$CLAVE" in *"'"*|*$'\n'*) echo "La contraseña lleva una comilla simple ('): cámbiala por otra sin comilla."; exit 1;; esac

echo "Comprobando que entra en $HOST…"
if ! printf '%s\n%s' "$CORREO" "$CLAVE" | docker exec -i -e H="$HOST" -e P="$PUERTO" "$API" node -e '
let t="";process.stdin.on("data",d=>t+=d).on("end",()=>{const i=t.indexOf("\n");const user=t.slice(0,i),pass=t.slice(i+1);
require("/app/node_modules/nodemailer").createTransport({host:process.env.H,port:+process.env.P,secure:+process.env.P===465,auth:{user,pass},connectionTimeout:15000}).verify().then(()=>process.exit(0),e=>{console.error(/EAUTH/.test(e.code)?"El servidor de correo no acepta ese correo o esa contraseña.":"No se pudo conectar: "+e.code);process.exit(1)})});'; then
  echo "No se ha cambiado nada."; exit 1
fi

T=$(mktemp "$APP_DIR/.env.XXXXXX")
trap 'rm -f "$T"' EXIT
grep -vE '^SMTP_(HOST|PORT|USER|PASS|FROM|REPLY_TO)=' "$ENV" > "$T" || true
[ -z "$(tail -c1 "$T")" ] || echo >> "$T"
{
  echo "SMTP_HOST=$HOST"
  echo "SMTP_PORT=$PUERTO"
  echo "SMTP_USER=$CORREO"
  echo "SMTP_PASS='$CLAVE'"
  echo "SMTP_FROM='Talleres MALU <$CORREO>'"
} >> "$T"
unset CLAVE
chown --reference="$ENV" "$T"; chmod 600 "$T"
mv "$T" "$ENV"; trap - EXIT
[ "${SIN_REINICIAR:-}" = 1 ] || (cd "$APP_DIR" && docker compose up -d --no-build api >/dev/null 2>&1)
echo "Listo: la app ya puede enviar desde $CORREO. Prueba a mandarte una hoja a ti."
