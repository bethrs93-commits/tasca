# 0004 — Compatibilidad con las copias JSON del prototipo

- **Estado:** aceptada · 2026-11-30

## Decisión

La importación acepta las copias JSON del HTML v0.8–v0.9.4 (euros → céntimos, % → puntos básicos, miniaturas de cierres → archivos) y la exportación genera la misma forma, de modo que se puede ir y volver entre el prototipo y la aplicación. Si una copia antigua no se puede convertir con seguridad, no se importa nada (R61–R63).
