# CLAUDE.md — TASCA

Lee `docs/SPEC.md` y `docs/adr/` antes de cambiar comportamiento. El prototipo original está en `docs/demo/`.

## Qué es

Gestión interna de un restaurante en Canarias (IGIC, `Atlantic/Canary`). **No es un TPV**: nunca cobres, emitas tickets/facturas ni hables con la AEAT (ADR 0001). Si una tarea lo pide, para y avisa.

## Stack

TanStack Start (React 19, SSR, server functions) · TypeScript estricto · SQLite (better-sqlite3) + Drizzle · Zod · Vitest · Playwright.

## Estructura

- `src/domain/` — reglas de negocio **puras** (sin IO, sin React, sin Drizzle). Cada comando: `(snapshot, input, ctx) => Changes`.
- `src/server/commands.ts` — registro comando → esquema Zod → función de dominio.
- `src/server/fns.ts` — server functions; todo lo interno pasa por el middleware `authed`.
- `src/server/repo.ts` — carga del `Snapshot` y aplicación de `Changes` + auditoría en una transacción.
- `src/server/db/schema.ts` — esquema; tras cambiarlo: `npm run db:generate` (nunca edites una migración publicada).
- `src/routes/` — pantallas. `src/client/` — componentes y hooks de UI.

## Reglas

1. Dinero en **céntimos enteros**; IGIC en **puntos básicos**; costes estimados en euros `REAL`. Nunca floats para importes reales.
2. La lógica va en `src/domain/` con su regla `// SPEC Rnn` y un test en `tests/unit/`. La UI solo muestra y envía.
3. Un cambio de comportamiento empieza actualizando `docs/SPEC.md` (regla nueva o modificada, sin renumerar).
4. El servidor recalcula; no confíes en importes ni filas que envía el navegador.
5. No borres historial: sustituciones, revisiones y correcciones dejan rastro y auditoría.
6. Nada de importar módulos de servidor (`#/server/db`, `node:*`) en código que se ejecuta en el navegador fuera de handlers de server functions.
7. Textos de UI en español de España; código y commits en inglés (Conventional Commits).

## Antes de terminar

`npm run typecheck` · `npm test` · `npm run lint` · `npm run test:e2e` (usa `PW_CHANNEL=chrome` si no has instalado los navegadores de Playwright).
