# Cobertura funcional de TASCA v0.9.4

| Caso | Resultado |
|---|---|
| «Ventas» y «Ventas en mesa» | Probado |
| Sala / Terraza y zonas adicionales | Probado |
| Abrir mesa con número de comensales | Probado |
| Carta por categorías vinculada a Carta y precios | Probado |
| Cambios de carta no alteran cuentas abiertas ni cerradas | Probado |
| Editar cantidad, invitar parte o todos, quitar plato | Probado |
| Efectivo, tarjeta y pago mixto | Probado |
| Pago mixto no cuadrado se rechaza | Probado |
| Proforma no fiscal imprimible | Probado |
| Solicitud interna de factura simplificada / completa | Probado |
| Registrar referencia de factura externa y consultar datos | Probado |
| Emisión fiscal real / cobro bancario | **No incluido: requiere TPV/servicio conforme** |
| Historial y referencias del TPV | Probado |
| Compatibilidad con reservas existentes | Regresión comprobada |
| Persistencia real de navegador en instalación local | Requiere prueba en equipo del usuario |

Las ventas reales siguen proviniendo de las importaciones del TPV; las cuentas de mesa no incrementan ventas fiscales ni consumos teóricos, para evitar duplicidades.
