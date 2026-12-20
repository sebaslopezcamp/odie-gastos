# Odie Gastos

Versión personal de Odie enfocada solo en **Gastos**
(tarjetas de crédito, cortes, fechas límite, gastos y meses sin intereses), hecha como **PWA** para iPhone.

## Instalar en el iPhone

1. Abre la dirección de la página en **Safari**.
2. Toca Compartir → **Agregar a pantalla de inicio**.
3. Ábrela siempre desde ese ícono (así iOS la trata como app y no borra sus datos).

## Datos

Todo se guarda en el teléfono (IndexedDB + localStorage). No hay nube. Haz un **respaldo** desde Ajustes de vez en cuando
y guárdalo en Archivos / iCloud Drive. También sirve un respaldo de Odie para Android: trae tarjetas, gastos y categorías.

## Avisos

iOS no deja que las apps web programen notificaciones, así que Ajustes → "Agregar al calendario" genera un archivo `.ics`
con el corte y la fecha límite de cada tarjeta (12 meses) y un aviso incluido. Los eventos tienen un identificador fijo:
si lo vuelves a abrir, se actualizan en vez de duplicarse.

## Desarrollo

```
npm test        # pruebas de cálculos y calendario
npm run serve   # servidor local en http://localhost:8080
```

Cuando publiques cambios, sube el número de `VERSION` en `www/sw.js` para que el teléfono baje la versión nueva.
