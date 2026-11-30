# 0003 — Autenticación con correo y contraseña propia

- **Estado:** aceptada · 2026-11-30

## Decisión

Correo + contraseña (scrypt con sal), sesión con token aleatorio en cookie `HttpOnly; SameSite=Lax` (y `Secure` en producción); en la base de datos solo se guarda el SHA-256 del token. Primer arranque en `/setup` para crear el administrador. Roles `admin` y `staff`. Límite de intentos por IP. Sin 2FA en esta versión (decisión del usuario).

## Consecuencias

- Sin dependencias externas de identidad.
- Pendiente: 2FA y recuperación de contraseña antes de exponer la app en internet.
