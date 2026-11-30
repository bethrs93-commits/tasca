# 0001 — TASCA no es un TPV ni un software de facturación

- **Estado:** aceptada · 2026-11-30

## Contexto

En España, el software que emite tickets o facturas debe cumplir el reglamento de sistemas de facturación (VeriFactu, RD 1007/2023) y su productor responde con sanciones elevadas. El prototipo v0.9.4 ya separaba el control interno de mesas de la facturación.

## Decisión

TASCA no cobra, no conecta con datáfonos, no emite tickets ni facturas y no envía datos a la AEAT. La cuenta de mesa registra un **medio de pago declarado** y, si se pide, prepara los datos para emitir la factura **en el TPV conforme**. Las ventas reales entran importando los cierres del TPV (CSV/Excel + foto).

## Consecuencias

- Sin responsabilidad fiscal sobre el software.
- La proforma y la «solicitud de factura» llevan siempre el aviso **NO FISCAL**.
- Las cuentas de mesa no suman a las ventas del TPV (R40) para no duplicar ingresos.
