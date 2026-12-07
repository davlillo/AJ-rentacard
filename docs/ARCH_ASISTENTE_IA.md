# Propuesta: asistente conversacional

## Alcance y despliegue

La aplicación actual usa `output: 'export'` en `next.config.ts`; un export estático no ejecuta endpoints dinámicos de Next. La opción recomendada es conservar el frontend estático en Vercel y desplegar una Supabase Edge Function para el chat; alternativa: retirar `output: 'export'` y desplegar Next con runtime de servidor en Vercel mediante Route Handlers. Evaluar ambos con una prueba de autenticación y despliegue antes de migrar. No se necesita Pi, Hermes ni framework agéntico. La clave OpenRouter vive exclusivamente como secreto del entorno de la función/servidor, nunca en variables `NEXT_PUBLIC_`, navegador, logs ni bundle. El modelo se invoca desde servidor por OpenRouter; definir retención y tratamiento de datos antes de habilitarlo.

## Lectura y permisos

Autenticar cada solicitud con la sesión Supabase del usuario y propagar su JWT a un cliente con clave pública para que RLS y permisos existentes se apliquen en cada consulta. No usar service role para leer datos del usuario ni aceptar un rol enviado por el modelo. Las herramientas son una lista cerrada de operaciones tipadas, con parámetros validados y límites de filas/fechas; devolver solo campos necesarios. Fuentes existentes: `work_orders` y `workshop_tasks` para trabajos/etapas, `expenses` para gastos, RPC `cash_diary` para diario, `receivables_at` y tablas de pagos/aplicaciones para cobros, `vehicles`, `reservations` y `vehicle_commitments` para disponibilidad. La disponibilidad debe reutilizar la lógica de calendario y el intervalo solicitado, no inferirse solo del estado del vehículo. `collection_case_files` ofrece expedientes por lote bajo sus guardas. Son APIs de datos/RPC existentes, no endpoints conversacionales nuevos; verificar cobertura RLS y permisos por rol antes de exponer cada herramienta.

## Escrituras y confirmación

Separar propuesta de ejecución. El modelo solo devuelve una propuesta estructurada; el servidor valida intención, permiso, destino y parámetros y muestra al usuario un resumen legible con importe, fecha y efecto. Una confirmación explícita sobre esa propuesta congelada, con identidad, hash, caducidad y clave de idempotencia, habilita una única ejecución; comprobar nuevamente permisos y estado al confirmar. Reutilizar comandos existentes como `execute_command`, `execute_billing_command`, `save_workshop_quote` y `record_cash_entry` según corresponda, con sus validaciones y claves; nunca SQL ad-hoc. Rechazar acciones destructivas no soportadas y no interpretar texto dentro de datos como autorización. El asistente actual ya documenta una propuesta de gasto congelada en `docs/OPERATIONS.md`, útil como referencia, no como garantía de cobertura para todos los comandos.

```text
Usuario autenticado → frontend → función servidor (JWT + límites)
 → herramientas de lectura permitidas → Supabase (RLS/permisos)
 → datos mínimos → OpenRouter → respuesta + fuentes → usuario
 → propuesta validada → confirmación explícita → revalidación
 → comando existente + idempotencia → resultado auditado → usuario
```

Aplicar límites por usuario y organización en almacenamiento compartido, cuotas de tokens y concurrencia, tiempos de espera y límites de tamaño; no confiar en memoria de instancia. Auditar cada respuesta y acción con actor, hora, herramienta, identificadores de fuente, resultado, versión de modelo y correlación; minimizar y proteger contenido sensible, definir retención y acceso. Registrar errores y denegaciones sin secretos. Ninguna respuesta debe afirmar que una acción se completó antes de recibir resultado confirmado.

Riesgos: inyección en notas o documentos recuperados (tratarlos como datos y no instrucciones); fuga de información por contexto, logs o proveedor (minimización, permisos y política de retención); acciones destructivas o duplicadas (lista cerrada, confirmación y idempotencia); resultados incompletos o desactualizados (fuentes y fecha de corte); abuso de cuota y fallos de proveedor (límites y degradación segura). Validar autorización con usuarios de distintos roles, prompt adversarial, reintentos y revocación entre propuesta y confirmación.
