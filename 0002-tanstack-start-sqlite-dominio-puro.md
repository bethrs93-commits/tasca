# 0002 — TanStack Start + SQLite con dominio puro

- **Estado:** aceptada · 2026-11-30 · **Sustituye** a la especificación anterior basada en Rust/Leptos (proyecto «gestion-restaurante»).

## Contexto

El punto de partida real es el prototipo HTML v0.9.4 (JavaScript). Se pidió convertirlo en aplicación con **TanStack Start** y base de datos **SQLite local** por ahora.

## Decisión

- **TanStack Start** (React, SSR, server functions, rutas por archivos) con **TypeScript estricto**.
- **SQLite** (better-sqlite3, WAL) con **Drizzle ORM** y migraciones SQL versionadas en `drizzle/`.
- **Dominio puro** en `src/domain/`: funciones `(snapshot, input, ctx) → Changes`, sin IO. Es la traducción directa de la lógica del prototipo y se prueba con Vitest sin base de datos.
- Un **registro de comandos** (`src/server/commands.ts`) valida cada entrada con Zod antes de llamar al dominio; el servidor aplica los cambios y la auditoría en una transacción.
- El estado de trabajo se carga entero (`loadSnapshot`): el volumen de un restaurante lo permite y simplifica mucho; si creciera, se cambiaría la carga por consultas sin tocar el dominio.

## Alternativas descartadas

- Rust/Leptos (especificación anterior): reescritura completa, sin aprovechar el prototipo.
- PostgreSQL gestionado: innecesario por ahora; Drizzle permite migrar más adelante.

## Consecuencias

- Un solo binario Node (`.output/server`) y una carpeta `data/` (BD + adjuntos) que hay que copiar.
- Los módulos nativos (better-sqlite3, sharp) se instalan con `npm ci` en la máquina de despliegue.
