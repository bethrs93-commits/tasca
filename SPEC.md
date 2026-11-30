# SPEC — TASCA (gestión de restauración)

Versión 1.0 · Documento vivo. Origen funcional: prototipo HTML **TASCA v0.9.4** (`docs/demo/`), convertido en aplicación real con TanStack Start + SQLite.

Las reglas tienen un identificador **estable** `Rnn`: nunca se renumeran; si se eliminan quedan como _(retirada)_. El código del dominio cita la regla que implementa (`// SPEC R37`) y los tests llevan el identificador en su nombre o comentario.

---

## 1. Alcance

**Qué es:** una aplicación de gestión interna para un restaurante en Canarias (IGIC, zona horaria `Atlantic/Canary`): costes y escandallos, carta, ventas en mesa (control interno), importación de cierres del TPV, sala y reservas, solicitudes de reserva web, gastos, informes y copias.

**Qué NO es (decisión de producto, ADR 0001):** no es un TPV ni un software de facturación. **No cobra, no comunica con datáfonos, no emite tickets ni facturas y no envía nada a Hacienda.** La factura simplificada o completa se emite en el TPV conforme. TASCA solo registra un medio de pago declarado, prepara datos para trasladar al TPV y lee los cierres que el TPV ya emitió.

| Módulo (pantalla)        | Contenido                                                                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Resumen                  | Avisos del día, reservas de hoy, métricas, costes por ración                                                        |
| Productos y compras      | Catálogo (g/ml/ud, merma, estimación, stock mínimo), compras con IGIC, gastos compartidos (ciclos y conciliaciones) |
| Recetas y escandallos    | Ingredientes bruto/neto, gastos compartidos, coste por ración                                                       |
| Ventas y elaboraciones   | Ventas manuales y elaboraciones no vendidas con coste congelado                                                     |
| Carta y precios          | Platos, código TPV, 14 alérgenos, visibilidad web, margen, stock teórico, recuento físico                           |
| Ventas                   | **Ventas en mesa (v0.9.4)**, importación de cierres y ventas por producto, códigos sin enlazar, historial           |
| Sala y reservas          | Agenda, edición, plano editable, horarios, mesas, anonimización, bandeja de solicitudes web                         |
| Gastos y facturas        | Gastos generales con adjunto, vencimientos                                                                          |
| Informes                 | Resultado mensual informativo, indicadores, CSV para gestoría                                                       |
| Web pública              | Carta pública, formulario de solicitud de reserva, enlace de propuesta, privacidad                                  |
| Notificaciones y ajustes | Propuestas de coste estándar, avisos, solicitudes web, usuarios                                                     |
| Copias y datos           | Exportar/importar JSON (compatible con el prototipo), auditoría                                                     |

---

## 2. Arquitectura (resumen; ver ADR 0002)

```
Navegador ──HTTP──► TanStack Start (SSR + server functions)
                     ├─ src/routes/*          pantallas (React)
                     ├─ src/server/fns.ts     RPC con middleware de sesión
                     ├─ src/server/commands.ts  comando → esquema Zod → función de dominio
                     ├─ src/domain/*          reglas de negocio PURAS (sin IO), probadas con Vitest
                     └─ src/server/repo.ts    Snapshot ⇄ SQLite (Drizzle), cambios + auditoría en una transacción
SQLite (data/tasca.db, WAL) · adjuntos por SHA-256 (data/files)
```

- Cada comando de dominio recibe `(snapshot, input, ctx)` y devuelve `Changes` (filas a insertar/actualizar/borrar + textos de auditoría). El servidor los aplica en **una sola transacción**.
- El navegador nunca decide importes: el servidor vuelve a calcular todo (p. ej., la importación del TPV relee el archivo guardado).

## 3. Convenciones de datos

- Dinero real (precios, compras, ventas, gastos, cobros): **céntimos enteros**.
- IGIC: **puntos básicos** (700 = 7 %).
- Costes estimados (coste por ración, coste de una carga): `REAL` en euros con 4 decimales; son estimaciones, no movimientos de dinero.
- Cantidades de producto en unidad base (g, ml, ud).
- Fechas de negocio `YYYY-MM-DD` en `Atlantic/Canary`; marcas de tiempo ISO-8601 UTC.

---

## 4. Reglas de negocio

### Costes (productos, compras, recetas)

- **R01** · Un producto se registra una vez con su unidad base (g, ml, ud), merma (< 100 %), estimación por ración y stock mínimo opcional.
- **R02** · Una compra guarda cantidad, unidad de compra compatible (g/kg, ml/L, ud), importe total, IGIC y si el importe lo incluye. La base imponible es el coste.
- **R03** · El coste de referencia por unidad base es el de la **compra más reciente** (fecha y, a igualdad, registro más reciente).
- **R04** · En cantidades **netas** se aplica la merma: bruto = neto / (1 − merma). No se puede cambiar la unidad de un producto ya usado.
- **R05** · Escandallo = Σ ingredientes + Σ (coste estándar de gasto compartido × raciones). Coste por ración = total / raciones. Se avisa si falta algún precio.
- **R06** · Un mismo producto no puede figurar a la vez como ingrediente directo y como gasto compartido de una receta.
- **R07** · Cada movimiento de venta/elaboración guarda el coste por ración y los gastos asociados vigentes en ese momento. Una receta con movimientos no se elimina.
- **R08** · Coste estándar de un gasto compartido: si hay rendimiento aprobado, uso por ración × precio actual; si no, previsión (carga × precio / raciones).

### Actividad y stock

- **R09** · Las ventas por producto importadas del TPV sustituyen, para el mismo día y receta, a las ventas manuales al calcular actividad.
- **R10** · Stock teórico = compras − consumo teórico (actividad × escandallo, con merma) + ajustes de recuento. Avisa por debajo del mínimo. No sustituye al inventario físico.

### Gastos compartidos (seguridad alimentaria: registro económico, nunca autorización de reutilización)

- **R11** · Un gasto compartido es por ciclo (aceite) o por conciliación mensual (harina, panko). No se puede cambiar el tipo ni eliminarlo si tiene registros.
- **R12** · Un ciclo se abre al cargar el producto y se cierra al sustituirlo realmente. Si hay solapes, las raciones reales se indican a mano. Cerrar no cambia el estándar.
- **R13** · Aviso económico si un ciclo abierto supera las raciones previstas.
- **R14** · Cada ciclo cerrado o conciliación sin decisión genera una propuesta pendiente.
- **R15** · Conciliación mensual: existencias iniciales + compras del mes − finales − usos ajenos = consumo, valorado a media ponderada. Un mes por gasto.
- **R16** · Aviso de desviación (raciones del mes > previsión) y de conciliación pendiente del mes anterior con actividad.
- **R17** · Aprobar guarda el **rendimiento** (uso por ración); rechazar mantiene el estándar. Ambas quedan en el historial; no es retroactivo y un cierre con decisión no se reabre.

### Carta

- **R18** · Plato con precio (IGIC incluido), IGIC, categoría, descripción, receta, código TPV **único**, alérgenos (14 oficiales), activo y visible en web.
- **R19** · Margen bruto orientativo = (precio sin IGIC − coste por ración) / precio sin IGIC.
- **R20** · La carta pública muestra solo platos **activos y visibles en web**, ordenados por categoría.

### Importación del TPV

- **R21** · Un cierre diario exige archivo, **foto del cierre Z** y total declarado de la foto.
- **R22** · CSV (UTF-8 / Windows-1252; `;` `,` o tabulador) o Excel .xlsx; columnas detectadas o asignadas a mano (se recuerdan); errores por fila; las fechas deben coincidir con el día.
- **R23** · Un archivo con el mismo SHA-256 no se importa dos veces.
- **R24** · Reimportar un día sustituye la versión vigente sin borrar la anterior (queda «sustituida»).
- **R25** · Si el total leído ≠ total declarado, la importación queda «descuadrada» y avisa hasta revisarla con una explicación obligatoria.
- **R26** · Los códigos TPV sin plato se listan; vincularlos recalcula el consumo teórico sin reimportar.
- **R27** · El archivo original y la foto se guardan por huella SHA-256; la miniatura de la foto se genera sin EXIF (ubicación).

### Sala y reservas

- **R28** · Mesas sin plazas fijas, con zona, forma, combinable y posición/tamaño en el plano.
- **R29** · Una mesa está libre si no hay reserva activa (no cancelada ni no-show) solapada en `[inicio, inicio + duración)`.
- **R30** · Opciones de mesa: individuales libres y combinaciones de dos mesas combinables de la misma zona.
- **R31** · Reserva interna (teléfono, en persona o web registrada a mano): teléfono opcional; fuera de horario o día de cierre exige confirmación expresa.
- **R32** · Editar una reserva no choca consigo misma; el cambio queda auditado con antes y después.
- **R33** · Una cuenta de mesa abierta bloquea la mesa para nuevas reservas del mismo día.
- **R34** · Estados: Pendiente → Confirmada → Comensales sentados → Finalizada; además No se presentó y Cancelada. Los no-shows se cuentan por teléfono.
- **R35** · Anonimización: los clientes sin reservas en el plazo configurado (12 meses por defecto) pierden nombre, teléfono, correo y notas; se conservan fecha, personas y estado.

### Ventas en mesa (v0.9.4) — control interno, no fiscal

- **R36** · Filtros de zona: Sala y Terraza siempre, después las demás zonas creadas. Cada mesa muestra si está libre o con cuenta abierta.
- **R37** · Pulsar una mesa libre pide comensales (obligatorio). Al abrir la cuenta se **copian** nombre, precio, categoría e IGIC de la carta: editar después la carta no cambia cuentas abiertas ni cerradas.
- **R38** · Total de cuenta = Σ precio × (cantidad − invitadas). Se muestran importe original e invitaciones.
- **R39** · Cada línea permite editar cantidad, unidades invitadas (0 ≤ invitadas ≤ cantidad), invitar todo / quitar invitación y quitar el plato. Una mesa solo tiene una cuenta abierta.
- **R40** · Las cuentas de mesa **no** suman a las ventas del TPV ni al consumo teórico (evita duplicidades). Los comensales de mesas se informan aparte.
- **R41** · Cierre con medio de pago declarado: efectivo, tarjeta o mixto; en el mixto ambos importes deben sumar exactamente el total. No se cierra una cuenta vacía.
- **R42** · Proforma imprimible marcada claramente como **NO FISCAL**; no es justificante de cobro.
- **R43** · Solicitud de factura simplificada o completa: datos preparados para emitirla en el TPV; la completa exige razón social, NIF y domicilio. No es una factura emitida por TASCA.
- **R44** · Historial de cuentas cerradas con desglose; se puede registrar la referencia del ticket/factura emitido por el TPV.
- **R45** · Cuentas abiertas antes de v0.9.4 (sin copia de carta) conservan sus platos y precios y se marcan como «carta recuperada sin fecha histórica verificable».

### Solicitudes de reserva web

- **R46** · El formulario público exige nombre, apellidos, teléfono, correo válidos, fecha no pasada, hora, comensales (≤ máximo online) y aceptación de privacidad. Tiene campo trampa y límite por IP. No asigna mesa.
- **R47** · Objetivo de respuesta configurable (10 min): se muestra el tiempo restante y se avisa al superarlo.
- **R48** · Aceptar crea la reserva confirmada con una mesa libre elegida por el restaurante.
- **R49** · Proponer otra fecha/hora con mensaje genera un **enlace con token** que caduca (120 min por defecto); el restaurante lo copia y lo envía. Se puede retirar.
- **R50** · Una propuesta caducada pasa a «caducada» y no se puede aceptar.
- **R51** · Al aceptar el cliente, si la mesa ofrecida ya no está libre no se sustituye por otra sin consultarle; si no se ofreció mesa se asigna la primera libre. El cliente también puede rechazarla.
- **R52** · Toda solicitud guarda su historial de acciones; las reservas creadas enlazan con su solicitud.

### Gastos

- **R53** · Gasto con fecha, proveedor, categoría, base, IGIC, vencimiento, número de factura y adjunto opcional (PDF/imagen ≤ 15 MB, guardado por SHA-256).
- **R54** _(retirada; en el prototipo solo se guardaba la huella del adjunto, ahora se guarda el archivo — ver R53)_
- **R55** · Se puede marcar como pagado/pendiente; avisa de facturas que vencen en 7 días o vencidas.

### Avisos e informes

- **R56** · Avisos del día: falta el cierre de ayer, descuadres sin revisar, vencimientos, stock bajo y solicitudes web pendientes.
- **R57** · Ventas del mes = cierres vigentes del TPV (no las cuentas de mesa). Ticket medio = total / tickets.
- **R58** · Los comensales de cuentas de mesa se muestran separados de los del TPV; no se suman.
- **R59** · CSV para gestoría: UTF-8 con BOM, `;`, coma decimal sin separador de miles, huella del adjunto y protección contra inyección de fórmulas.
- **R60** · El saldo mensual (ventas netas − gastos base) es informativo, no un resultado contable.

### Copias y datos

- **R61** · Importar una copia JSON del prototipo (v0.8–v0.9.4) convierte euros a céntimos y % a puntos básicos sin perder registros; antes muestra un resumen y solo sustituye tras confirmar (solo administración).
- **R62** · Copias de versiones anteriores se convierten de forma conservadora: si algo no se reconoce, no se importa nada.
- **R63** · Exportar produce un JSON con la forma del prototipo v0.9.4, de modo que vuelve a importarse igual.

### Acceso

- **R64** · Acceso con correo y contraseña (≥ 10 caracteres, scrypt). El primer arranque crea el administrador; después `/setup` deja de estar disponible. Límite de intentos de login por IP.
- **R65** · Todo dato interno y todo adjunto requiere sesión. Solo administración crea usuarios e importa copias. La web pública solo expone carta, horario, formulario y la propuesta del propio token.

---

## 5. Trazabilidad con `PRUEBAS_Y_COBERTURA.md` (prototipo)

| Caso del prototipo                                       | Regla    | Test                                              |
| -------------------------------------------------------- | -------- | ------------------------------------------------- |
| «Ventas» y «Ventas en mesa»                              | R36      | e2e `01-ventas-mesa` · zonas                      |
| Sala / Terraza y zonas adicionales                       | R36      | unit `tableService` · e2e zonas                   |
| Abrir mesa con número de comensales                      | R37      | unit + e2e                                        |
| Carta por categorías vinculada a Carta y precios         | R37      | e2e «añadir por categorías»                       |
| Cambios de carta no alteran cuentas abiertas ni cerradas | R37      | unit + e2e                                        |
| Editar cantidad, invitar parte o todos, quitar plato     | R38, R39 | unit + e2e                                        |
| Efectivo, tarjeta y pago mixto                           | R41      | unit + e2e                                        |
| Pago mixto no cuadrado se rechaza                        | R41      | unit + e2e                                        |
| Proforma no fiscal imprimible                            | R42      | e2e                                               |
| Solicitud interna de factura simplificada / completa     | R43      | unit + e2e                                        |
| Registrar referencia de factura externa                  | R44      | unit + e2e                                        |
| Emisión fiscal real / cobro bancario                     | —        | **No incluido: requiere TPV conforme** (ADR 0001) |
| Historial y referencias del TPV                          | R44      | e2e                                               |
| Compatibilidad con reservas existentes                   | R29–R34  | unit `reservations` · e2e regresión de agenda     |
| Persistencia real                                        | R61–R63  | SQLite + unit `tpv-backup` · e2e importación JSON |
