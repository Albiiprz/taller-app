# Publicar la versión nueva (TALLERES MALU)

Servidor: `root@213.32.25.188`. App real: `/root/apps/taller-app`. Versión nueva preparada en `/root/apps/taller-app-nueva`.

## Preparación (ya hecha, no cambia nada)
1. Código nuevo en `/root/apps/taller-app-nueva` (sin `.env` ni claves).
2. Imágenes construidas: `taller-app-api:nueva` y `taller-app-web:nueva`.
3. Comprobación: `bash /root/apps/taller-app-nueva/deploy/publicar.sh` (sin `--de-verdad` no cambia nada).

## Publicar (solo con el permiso de Alba)
```
bash /root/apps/taller-app-nueva/deploy/publicar.sh --de-verdad
```
Hace, en este orden: copia de la base de datos y del código en `/root/backups/taller-app/publicaciones/<fecha>/`, guarda las imágenes actuales como `:antes-<fecha>`, pasa el código nuevo (sin tocar `.env` ni la clave de Google), arranca la API y la web nuevas (la base de datos no se reinicia) y comprueba que responden. La app está parada unos segundos.

Al arrancar la primera vez, la versión nueva: cifra los PIN (todos tendrán que elegir uno nuevo), unifica matrículas, archiva las citas viejas sin mover y pasa los perfiles a Oficina / Taller / Administración.

## Volver atrás
```
bash /root/apps/taller-app-nueva/deploy/volver-atras.sh --de-verdad
```
Devuelve código, imágenes y base de datos a como estaban justo antes de publicar. Antes guarda una copia del estado de ese momento (`despues-<hora>.dump`), para poder recuperar lo apuntado entre medias.

## Justo después de publicar
- Entrar con un usuario de oficina y elegir el PIN nuevo.
- Mirar que llegan las citas de Google Calendar (en la prueba no se pudo comprobar).
- Mirar `docker logs taller_api` por si hay errores.
