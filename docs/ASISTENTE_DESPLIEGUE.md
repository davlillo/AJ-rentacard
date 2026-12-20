# Despliegue del asistente

La función usa el JWT del usuario para consultar y ejecutar comandos, nunca una clave de servicio. Antes de habilitar OpenRouter, acuerden la política de tratamiento y retención de los datos enviados al proveedor. No se ha verificado esta implementación en un entorno desplegado.

En un proyecto enlazado con la CLI de Supabase, configure una clave de firma aleatoria de al menos 32 caracteres, distinta de las demás claves, y despliegue:

```sh
supabase secrets set OPENROUTER_API_KEY='CLAVE_DE_OPENROUTER' OPENROUTER_MODEL='openai/gpt-4o-mini' ASSISTANT_PROPOSAL_SECRET='SECRETO_ALEATORIO_DE_AL_MENOS_32_CARACTERES'
supabase functions deploy assistant
```

Para probar sin clave en un proyecto de pruebas, use `supabase secrets unset OPENROUTER_API_KEY`; no retire secretos de producción para pruebas. Obtenga un JWT de usuario válido y pruebe:

```sh
curl -sS "$SUPABASE_URL/functions/v1/assistant" \
  -H "Authorization: Bearer $USER_JWT" -H "apikey: $SUPABASE_ANON_KEY" \
  -H 'Content-Type: application/json' \
  --data '{"messages":[{"role":"user","content":"¿Qué trabajos de taller están abiertos?"}]}'
```

Sin clave responde `configured: false`. Con clave, la propuesta requiere un documento y recibo existente con saldo suficiente del mismo cliente. Por ejemplo, solicite al chat identificar el documento y recibo y proponer aplicar $200; si no hay recibo suficiente se debe registrar primero en Cobros. La respuesta incluye el importe, fecha y cuenta del recibo y un `proposal.id` y `proposal.token`; aún no se ha aplicado el cobro. No copie ni registre el token en sitios públicos.

La confirmación explícita se envía dentro de los cinco minutos usando exactamente esos valores:

```sh
curl -sS "$SUPABASE_URL/functions/v1/assistant" \
  -H "Authorization: Bearer $USER_JWT" -H "apikey: $SUPABASE_ANON_KEY" \
  -H 'Content-Type: application/json' \
  --data "{\"messages\":[{\"role\":\"user\",\"content\":\"Confirmar aplicación\"}],\"confirm\":{\"proposalId\":\"$PROPOSAL_ID\",\"token\":\"$PROPOSAL_TOKEN\"}}"
```

Repita la confirmación para comprobar que no duplica la aplicación; el comando `execute_billing_command('apply', ...)` comprueba el permiso y, bajo bloqueo, revalida saldo, cliente y fechas para la primera ejecución. Los reintentos devuelven el resultado guardado por la RPC, después de comprobar de nuevo el permiso. Una propuesta vencida, alterada o de otro usuario se rechaza. Con confirmación, el asistente puede aplicar un recibo existente, registrar un cobro o anticipo y registrar un gasto relacionado con el presupuesto. No puede emitir importes, aprobar presupuestos, devolver dinero ni borrar movimientos.

El límite en memoria es por instancia y usuario, no distribuido: hasta 15 solicitudes por minuto por usuario y 120 por instancia. Las instancias, reinicios y concurrencia distribuida no comparten cuotas; falta implementar cuota compartida con tabla o Redis antes de uso general. Los eventos estructurados registran actor, hora, herramienta, identificadores de fuentes, resultado y modelo sin mensajes ni secretos; falta una tabla de auditoría persistente, políticas de acceso y retención. Las RPC de lectura pueden construir resultados grandes antes de aplicar el límite de respuesta; probar permisos y límites con usuarios de distintos roles antes de desplegar.


## Consultas del asistente

`consultar_datos` responde preguntas libres sobre un catálogo cerrado de listas y campos (`data-tools.ts`): filtra, cuenta, suma y agrupa leyendo todas las páginas con la sesión del usuario, y avisa si una lectura queda incompleta. `saldo_cuentas` usa el mismo saldo del libro diario; `calcular` hace las cuentas del modelo. Las instrucciones de uso del sistema están en `guide.ts`: cámbielas junto con el manual. El acceso SQL libre y `consultar_sql` no están habilitados: una prueba PostgreSQL local ejecutó `pg_sleep(6)` aunque la función estableció `statement_timeout = '5s'` internamente, porque el límite no interrumpe la sentencia ya iniciada. No se debe habilitar una RPC SQL hasta imponer un límite efectivo antes de la sentencia y restringir las funciones invocables. Las herramientas usan el JWT del usuario y sus permisos de lectura.

Las consultas de alquileres activos usan reservas confirmadas con vehículo entregado y no devuelto. Para probarlo, pregunte «¿Qué vehículos tengo alquilados?» y compruebe folio, cliente, placa y fechas contra Alquileres. Las listas largas se recortan al mostrarse y lo indican; los totales incluyen todo.

## Gastos confirmados

El asistente propone un gasto con su trabajo, importe, medio de pago, cuenta y partida del presupuesto; pregunta lo que falte y nada se guarda hasta que la persona pulsa «Confirmar y registrar». Un gasto imprevisto debe quedar como adicional para el cliente, asumido por el negocio o por decidir. Requiere las migraciones `20261219000100` a `20261219000400` aplicadas antes de desplegar la función (incluidas en `supabase/deploy/aj-actualizacion.sql`).

## Cobros confirmados y documentos

La migración `20261208000200_assistant_collection.sql` incorpora `assistant_apply_collection`: el registro del recibo y su aplicación se ejecutan en una sola transacción, con verificación de permiso y una clave idempotente; si falla la aplicación se revierte el recibo. Aplique la migración antes de desplegar la función. El asistente solicita una cuenta explícita y puede listar cuentas ya usadas; muestra método, importe, fecha y saldo para confirmar. Pruebe primero en un entorno de pruebas con un documento con saldo y confirme la propuesta una sola vez; repita la confirmación para comprobar que no se duplican los movimientos.

Cuando el usuario solicita un reporte, recibo, presupuesto o estado de cuenta, el asistente puede devolver `document` con título, referencia, fecha y secciones para la descarga AJ. Los contratos existentes deben abrirse desde su folio de alquiler. El contenido generado depende de los datos y de la respuesta del modelo y debe revisarse antes de compartirlo.
