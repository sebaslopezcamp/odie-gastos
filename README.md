# Odie Gastos

Versión personal de Odie para llevar tus finanzas, hecha como **PWA** para iPhone: cuentas (efectivo, débito, vales,
cuentas con rendimiento), movimientos (gastos, ingresos, transferencias, rendimientos), etiquetas, ajuste de saldos y
tarjetas de crédito (cortes, fechas límite y meses sin intereses).

## Instalar en el iPhone

1. Abre la dirección de la página en **Safari**.
2. Toca Compartir → **Agregar a pantalla de inicio**.
3. Ábrela siempre desde ese ícono (así iOS la trata como app y no borra sus datos).

## Datos

Todo se guarda en el teléfono (IndexedDB + localStorage). No hay nube. Haz un **respaldo** desde Ajustes de vez en cuando
y guárdalo en Archivos / iCloud Drive. También sirve un respaldo de Odie para Android: trae tarjetas, gastos y categorías.

## Importar de Wallet

Ajustes → **Importar historial de Wallet**. Se elige el CSV exportado desde Wallet; el archivo se procesa dentro del teléfono y no se sube a ningún lado.
Las transferencias se unen solas, las entradas sueltas en cuentas con rendimiento quedan como rendimientos, y al volver a importar solo se agrega lo nuevo.

## Reportes y búsqueda

Desde Inicio o Movimientos: gasto por mes, año o todo el historial, por categoría y comercio, comparado con el periodo anterior, gráfica de 12 meses y
evolución de rendimientos. En Movimientos se puede buscar y filtrar por tipo, cuenta, categoría, etiqueta y fechas.

## Movimientos fijos

Ajustes → **Movimientos fijos**: renta, suscripciones, nómina… (cada mes, dos veces al mes, cada 2 semanas, cada semana o cada año). Cuando llega la fecha aparecen
en Inicio como **Por confirmar**: los confirmas, cambias el monto de ese mes u omites esa vez. Se muestran hasta 45 días atrás si no los confirmaste.

## Avisos

No hay avisos: iOS no deja que las apps web programen notificaciones sin un servidor. La pantalla principal muestra qué tarjeta
toca pagar y para cuándo.

## Actualizaciones

Al subir cambios a `main`, GitHub Pages publica la versión nueva. En el iPhone: abre la app, ciérrala por completo y vuelve a abrirla
(a veces dos veces). **No borres el ícono**: iOS borra también los datos de la app (haz un respaldo antes si lo haces).

## Desarrollo

```
npm test        # pruebas de cálculos y categorías
npm run serve   # servidor local en http://localhost:8080
```

Cuando publiques cambios, sube el número de `VERSION` en `www/sw.js` para que el teléfono baje la versión nueva.


## Íconos

Los íconos son de [Tabler Icons](https://tabler.io/icons) (licencia MIT, © Paweł Kuna). `www/js/icons.js` trae los de la interfaz y los sugeridos; `www/js/icons-catalog.js` trae el catálogo completo y solo se descarga al buscar un ícono.
