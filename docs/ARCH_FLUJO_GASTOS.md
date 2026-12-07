# Flujo propuesto: trabajo, gastos y cobros

## Situación actual

Una orden de taller tiene versiones inmutables de presupuesto (`estimate_versions`): las líneas guardan costo previsto y precio, y la aprobación no emite ni cobra. El expediente también contiene costos reales, su clasificación y asignaciones; un gasto de caja existente puede vincularse al costo, mientras una compra directa crea costo y obligación sin convertirse automáticamente en pago. Los pagos parciales de compra directa generan sus propios egresos vinculados sin volver a crear el costo. El despacho de inventario crea costo; la recepción genera existencias y obligación, no salida de caja. Ver `docs/WORKSHOP.md` y `docs/OPERATIONS.md`.

El diario `cash_diary` reúne gastos, cobros, reembolsos y transferencias; emitir documento y aplicar un cobro no son movimientos de caja adicionales. Cobros obtiene documentos con `receivables_at` y pagos/aplicaciones por separado. La trazabilidad se vuelve difícil de seguir cuando un costo está pendiente de clasificación, una salida está por asociar, una obligación aún no está pagada o un costo no se incorpora a una versión del presupuesto. Un presupuesto estimado tampoco refleja automáticamente costos reales: son hechos distintos. La mano de obra aún no genera costo automáticamente, según WORKSHOP.md. No se debe interpretar cada diferencia como pérdida ni asumir que todo gasto histórico está clasificado.

## Decisión de interfaz y reglas

En el expediente mostrar pestañas **Trabajo | Gastos | Cobros**, con resumen compartido del folio y acceso de lectura según permisos. Trabajo reúne etapas, tareas y versiones; Gastos presenta costo previsto frente a real, clasificación, obligación, pagos y vínculos pendientes; Cobros solo presenta emisión, aplicaciones y saldo, sin crear costos. Los estados son independientes: alcance borrador/aprobado/rechazado; costo pendiente/clasificado; obligación pendiente/parcial/pagada; documento emitido y saldo. Una revisión posterior no altera hechos históricos.

Compromiso es una obligación autorizada o compra pendiente, no salida de caja. Salida de caja ocurre únicamente al registrar pago de gasto o liquidación, con fecha y cuenta. Cobro es ingreso de dinero del cliente; emisión crea cuenta por cobrar y aplicación asigna el ingreso, sin segundo ingreso. Mostrar adicionales fuera del alcance y requerir decisión explícita sobre precio y aprobación; no copiar automáticamente el costo al precio.

## Integridad y enlace

Reutilizar comandos transaccionales existentes y sus claves de idempotencia. La salida debe tener identidad de origen estable y vínculo explícito a pago/compra o gasto, orden y, cuando corresponda, versión o línea de presupuesto; una restricción única por fuente de movimiento y transacción atómica impiden duplicados. Un pago parcial conserva su propia identidad: varios pagos válidos no se colapsan por importe. El diario proyecta la misma salida, nunca una segunda por asignación. No inferir vínculos por importes iguales; ofrecer conciliación de registros históricos con revisión humana. Auditoría debe guardar actor, fecha, origen y corrección/reverso, sin sobrescribir historia.

## Migración incremental y riesgos

1. Medir y mostrar costos sin clasificación, pagos sin vínculo y diferencias con fuentes identificables; validar permisos y datos históricos.
2. Unificar navegación y resúmenes de solo lectura en el expediente, sin cambiar escrituras.
3. Diseñar y probar enlaces explícitos, unicidad transaccional, idempotencia y conciliación; migrar solo relaciones verificadas, con reversión y revisión de duplicados.
4. Conectar acciones existentes, probar pagos parciales, inventario, presupuestos revisados y concurrencia antes de habilitar gradualmente.

No modificar retrospectivamente montos, aprobaciones, documentos, pagos ni saldos; no crear salidas desde presupuestos, recepciones o aplicaciones. Riesgos: duplicación en datos históricos, pagos parciales, permisos de costos internos, períodos cerrados y diferencias entre costo y caja; resolver con pruebas de integración y conciliación, no con emparejamiento heurístico.
