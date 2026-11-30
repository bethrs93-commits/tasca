# TASCA — gestión de restauración

Aplicación de gestión interna para un restaurante en Canarias, construida con **TanStack Start** y **SQLite**. Es la versión real del prototipo HTML **TASCA v0.9.4** (en [`docs/demo/`](docs/demo/)): mismas pantallas y reglas, ahora con base de datos, inicio de sesión, servidor y web pública.

> **TASCA no es un TPV.** No cobra, no conecta con datáfonos, no emite tickets ni facturas y no envía nada a Hacienda. Las facturas se emiten en el TPV conforme; TASCA registra el medio de pago declarado, prepara los datos para el TPV e importa sus cierres. Ver [ADR 0001](docs/adr/0001-no-es-un-tpv.md).

## Qué incluye

| Pantalla                 | Funciones                                                                                                                                                                                                                                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Resumen                  | Avisos del día (cierre pendiente, descuadres, vencimientos, stock bajo, solicitudes web), reservas de hoy                                                                                                                                                                                              |
| Productos y compras      | Catálogo con merma y stock mínimo, compras con IGIC, gastos compartidos (ciclos de aceite, conciliación mensual de harina/panko)                                                                                                                                                                       |
| Recetas y escandallos    | Ingredientes bruto/neto, gastos compartidos, coste por ración                                                                                                                                                                                                                                          |
| Ventas y elaboraciones   | Ventas manuales y elaboraciones no vendidas con coste congelado                                                                                                                                                                                                                                        |
| Carta y precios          | Platos con código TPV, 14 alérgenos, visibilidad web, margen, stock teórico y recuento físico                                                                                                                                                                                                          |
| **Ventas**               | **Ventas en mesa** (zonas, mapa de mesas, comensales, carta con precios congelados, invitaciones, cobro interno efectivo/tarjeta/mixto, proforma NO FISCAL, solicitud de factura para el TPV, referencia del TPV), importación de cierres y ventas por producto (CSV/XLSX + foto), códigos sin enlazar |
| Sala y reservas          | Agenda, edición, plano arrastrable, horarios, mesas combinables, anonimización, bandeja de solicitudes web con propuestas por enlace                                                                                                                                                                   |
| Gastos y facturas        | Gastos con adjunto (PDF/foto), vencimientos                                                                                                                                                                                                                                                            |
| Informes                 | Resultado mensual informativo, ticket medio, CSV para gestoría                                                                                                                                                                                                                                         |
| Web pública              | Carta (`/`), solicitud de reserva (`/reservar`), aceptación de propuestas (`/propuesta/:token`), privacidad                                                                                                                                                                                            |
| Notificaciones y ajustes | Propuestas de coste estándar, avisos, usuarios                                                                                                                                                                                                                                                         |
| Copias y datos           | Exportar/importar JSON **compatible con el prototipo**, registro de auditoría                                                                                                                                                                                                                          |

## Puesta en marcha

Requisitos: Node 22.

```bash
npm ci
npm run dev            # http://localhost:3000 — la primera visita abre /setup para crear el administrador
```

Producción en un equipo local o servidor:

```bash
npm ci
npm run build
TASCA_DATA_DIR=/ruta/a/datos PORT=3000 npm start
```

Los datos viven en `TASCA_DATA_DIR` (por defecto `./data`): `tasca.db` (SQLite) y `files/` (fotos de cierres y facturas). **Haz copia de esa carpeta** y descarga copias JSON desde «Copias y datos». Las migraciones se aplican solas al arrancar.

### Traer los datos del prototipo HTML

En el HTML v0.9.4, exporta la copia JSON. En TASCA, ve a **Copias y datos → Importar una copia**, revisa el resumen y confirma.

## Desarrollo

```bash
npm run typecheck      # TypeScript
npm run lint           # ESLint
npm test               # tests de dominio (Vitest)
npm run test:e2e       # compila y ejecuta Playwright contra el build (BD nueva en .e2e-data)
PW_CHANNEL=chrome npm run test:e2e   # usando el Chrome instalado en vez de los navegadores de Playwright
npm run db:generate    # tras cambiar src/server/db/schema.ts
```

Arquitectura, reglas y decisiones: [`docs/SPEC.md`](docs/SPEC.md) y [`docs/adr/`](docs/adr/). Guía para agentes: [`CLAUDE.md`](CLAUDE.md).

```
src/domain/     reglas de negocio puras (portadas del prototipo) — probadas con Vitest
src/server/     esquema Drizzle, repositorio, autenticación, adjuntos, comandos y server functions
src/routes/     pantallas (TanStack Router, archivos)
src/client/     componentes y hooks de interfaz
tests/unit      dominio · tests/e2e  flujos completos en el navegador
```

## Limitaciones conocidas

- Sin envío de correos: las propuestas de reserva generan un enlace que el restaurante copia y envía.
- Sin 2FA ni recuperación de contraseña (necesarios antes de publicar en internet).
- El texto de privacidad es una plantilla que debe completar el responsable del tratamiento.
- No usar datos reales de clientes (NIF, domicilios) hasta desplegar con HTTPS y copias cifradas.
