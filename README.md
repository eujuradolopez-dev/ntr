# Nunca Te Rindas

Web independiente de la afición del Sevilla FC. Incluye Modo Partido, Calendario, Plantilla, Porra de Nervión, Archivo y Mi Sevilla.

En **Modo Carrera** puedes crear un futbolista, entrenarlo y jugar o simular una Liga de 14 jornadas y una Copa de 8 equipos. El progreso se guarda por navegador y funciona también en alojamiento estático.

## Ejecutar la web completa

Requiere Node.js 24 o superior. Desde la raíz del repositorio:

```sh
npm start
```

Abre [http://127.0.0.1:3000](http://127.0.0.1:3000). El servidor crea y usa `storage/ntr.sqlite` para cuentas, sesiones, votos, pronósticos y caché. Los avisos de alineación, inicio y resultado aparecen dentro de la web cuando permanece abierta. El sonido de los goles se puede activar desde el botón de la cabecera.

Para alojar el servidor, usa un proceso Node con disco persistente y HTTPS. Configura `HOST=0.0.0.0`, `PORT` según el alojamiento, `COOKIE_SECURE=1`, `PUBLIC_ORIGIN` con el origen público HTTPS exacto y `NTR_DB` con la ruta del fichero SQLite en el disco persistente. Haz copias de seguridad de la base con las herramientas de SQLite. La aplicación sirve frontend y API desde el mismo origen.

## GitHub Pages o alojamiento estático

La publicación estática usa `index.html` y la carpeta `assets`. Ofrece marcador, calendario, clasificación, celebración, archivo, plantilla y preferencias del navegador. La votación, las cuentas y la clasificación compartida de la porra requieren el servidor del apartado anterior. Para probar únicamente el frontend en local, sirve la raíz con un servidor HTTP estático.

## Datos

- La plantilla toma nombres, retratos, dorsales, orden y enlaces de la [web oficial del club](https://sevillafc.es/equipos/primer-equipo). La tarea `Actualizar datos del Sevilla` actualiza la copia estática diariamente cuando GitHub Actions está habilitado. El servidor comprueba la plantilla de forma independiente al menos una vez al día mientras permanece activo.
- Los partidos y la clasificación proceden de los datos públicos de ESPN. Los horarios se muestran en la zona Europe/Madrid. Incidencias, alineaciones y emisoras se muestran según disponibilidad de la fuente. La ficha enlaza la sección de crónicas y vídeos oficiales.
- `npm run snapshot` actualiza la copia inicial. Si una fuente falla, se conservan los datos válidos disponibles.
- El archivo enlaza la historia del club. Los retratos y las marcas identifican a sus titulares.
