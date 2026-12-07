# Rediseño del calendario y la agenda (solo UI/estructura)

Rama `feature/pruebas`. Sin commit, sin migraciones, sin comandos nuevos: la vista sigue siendo de
consulta y navegación. `npm run typecheck` limpio.

## 1 · Qué estaba desordenado

- **Dos calendarios apilados sin un marco común.** El mensual y el Gantt se explicaban cada uno por
  su lado: dos leyendas distintas, dos vocabularios ("Taller / bloqueo" arriba, "Alquilado /
  Reservado" abajo) y ninguna frase que dijera qué es el calendario.
- **La agenda existía en los datos pero no en la pantalla.** Los compromisos (taller, limpieza,
  préstamo, uso interno) ya se leían de `vehicle_commitments`, pero en el mensual aparecían todos
  del mismo color rosado, sin decir de qué tipo eran, y en el Gantt como una barra más.
- **Ruido en el carril derecho.** La lista "Reservas y alquileres" era una rejilla de **3 tarjetas
  por fila a todo el ancho**: mucha superficie para poca información, y el mensual quedaba estrecho.
- **Sin respuesta a "¿qué viene?".** Para saber qué empieza mañana había que leer celda por celda.
- **Sin estados vacíos útiles** por día, y el color era el único portador de significado.

## 2 · Qué se hizo

### Jerarquía: un encabezado y una sola leyenda
`src/components/templates/operational-calendar.tsx` + `.module.css`

- Bloque nuevo `Calendario y agenda · Qué está ocupado y qué viene`, con una línea que dice qué
  contiene y que la vista no modifica nada.
- **Contadores**: `En curso`, `Reservados`, `Agenda activa`, calculados sobre la flota ya filtrada.
- **Una sola leyenda** para toda la pantalla, con las 6 familias + Hoy. Cada entrada lleva
  color, etiqueta ("Taller"), significado ("Compromiso de taller") y un **código de 3 letras**
  (ALQ, RES, TAL, LIM, USO, PRE). Se quitó la leyenda de 3 ítems del mensual.
- La leyenda del pie del Gantt pasó a ser `Resumen del período` (conteos de lo visible, ahora
  incluye `Agenda y bloqueos`), así el significado vive en un sitio y los números en otro.

### Un vocabulario compartido
`src/components/organisms/calendar-events.ts` (nuevo, 68 líneas)

`CALENDAR_KINDS` define kind → código → familia → etiqueta → significado, y `calendarEntries()`
convierte reservas y compromisos en una misma forma. El mensual, la agenda y el Gantt leen de ahí,
así que un bloqueo de taller se describe igual en las tres superficies. Reproduce exactamente la
selección que el mensual ya hacía (reserva `Confirmada` en `Preparado`/`Entregado`; compromiso
`active` que no sea `Reserva`), por lo que no cambia qué eventos existen.

### Filtros visibles, uno por dimensión
- `Tipo de evento` en la barra de filtros compartida (solo en la pestaña Calendario): *Todo el
  calendario / Solo reservas y alquileres / Solo agenda y bloqueos*. Gobierna el mensual, la lista
  "Qué viene" y el Gantt.
- Se mantienen `Buscar placa o modelo`, `Categoría` y `Línea comercial` como único filtro de
  vehículo, y `Estado en el Gantt` (ahora con la opción `Agenda y bloqueos`) como refinamiento del
  Gantt. No se duplicó ningún filtro de vehículo.
- La navegación mes/quincena **ya estaba sincronizada** (el mensual escribe `calendarDay`, el Gantt
  lo lee y viceversa); no se pudo unificar en un solo control porque los tests de aceptación del
  navegador exigen los botones `Hoy` / `Mes anterior` / `Mes siguiente` dentro de la región
  "Calendario mensual de vehículos" y `Período anterior/siguiente del Gantt` dentro de la del Gantt.
  Esto queda como deuda señalada, no resuelta.

### "Qué viene": la agenda que faltaba
`src/components/organisms/calendar-agenda.tsx` + `.module.css` (nuevos)

- `En curso ahora` + los eventos que **empiezan** en los 14 días siguientes al día en vista,
  agrupados por día, mezclando reservas y compromisos de agenda.
- Cada fila: código, placa, tipo, cliente o motivo del bloqueo, y el período completo. Al pulsarla
  abre el folio (reserva) o el diálogo del bloqueo.
- Estado vacío: *"No hay reservas ni bloqueos en los N días desde el …"* + qué hacer + botón
  **Programar en la agenda** (solo con `orders.write`), que lleva a la pestaña Bloqueos.

### Densidad
- Rejilla mensual: celda `min-height` **102 → 94 px** (≤600 px: **79 → 74 px**), padding
  `8px 5px → 7px 5px` (≤600 px `5px 3px`). Las 6 semanas entran con menos recorrido.
- Carril derecho: de **3 tarjetas por fila a todo el ancho** a **1 por fila dentro de una columna
  lateral** (`minmax(300px,345px)`), 2 por fila ≤1180 px, 1 por fila ≤600 px. Paginación 8/página
  sin cambios.
- Layout del mensual: `minmax(0,1fr) minmax(300px,345px)` ≥1181 px; una columna ≤1180 px.
- Gantt: alto de carril de evento **94 → 80 px** y detalle del evento `top 53 → 48 px`. Tres
  compromisos en una fila ya no la hacen más alta que la pantalla. En ≤640 px se conservan los
  valores anteriores (carril 101 px, barra y detalle 44 px) para no bajar del objetivo táctil.
- "Qué viene": los días se reparten en `repeat(auto-fill,minmax(252px,1fr))`, así caben varios días
  a la vez; una columna ≤640 px. Leyenda `repeat(auto-fill,minmax(188px,1fr))`, una columna ≤600 px.
  Encabezado 2 columnas (1.4fr/1fr) ≥901 px, una columna ≤900 px. Contadores 3 → 1 columna ≤600 px.
- Nada añade scroll horizontal: todo con `minmax(0,…)`, `min-width:0` y `overflow-wrap:anywhere`.

### Móvil
La rejilla de 42 celdas se conserva en todos los anchos (contrato de los tests) y funciona como
**selector**: el número del día es un botón y el detalle completo del día se lee en la lista
`Agenda del <día>` que abre el carril, con filas de 56 px y sin texto recortado. La lista
"Qué viene" pasa a una columna y oculta la hora suelta (ya va en el período). En ≤600 px la celda
baja a 74 px y el carril es de una tarjeta por fila.

### Accesibilidad
- Cada celda `role="gridcell"` lleva `aria-label` completo: *"jueves, 12 de noviembre · 2 eventos:
  Alquilado P-101, Taller P-204"* o *"… sin reservas ni bloqueos"*.
- El número del día es un `button` (`aria-pressed`, `aria-label` "Ver la agenda del …") con
  **foco móvil**: `tabIndex` 0 solo en el día enfocado, −1 en el resto.
- **Teclado** en la rejilla: ←/→ día, ↑/↓ semana, Inicio/Fin extremos de la semana,
  PageUp/PageDown mes. Las flechas solo actúan cuando el foco está en el día, nunca le roban el
  foco a un evento. El foco se mueve después de pintar el mes (efecto sobre el día enfocado), no en
  un `requestAnimationFrame` que podía apuntar a una celda ya reemplazada.
- Significado nunca solo por color: código de 3 letras dentro de cada evento del mensual, de cada
  barra del Gantt (incluso en barras estrechas) y de cada fila de agenda, más la etiqueta de texto.
- `:focus-visible` con contorno de 2 px (#335f91) en todos los botones y enlaces del mensual, la
  agenda y el Gantt; alturas mínimas de 50-56 px en las filas táctiles.
- `prefers-reduced-motion` respetado en las filas nuevas.
- Tonos de las 6 familias elegidos sobre fondo claro con texto oscuro de la misma familia
  (#244b80, #72500b, #8a2c3f, #155b40, #3c4379, #1d5a66) para mantener el contraste de texto AA.
  **Pendiente de medición real** con un verificador de contraste: no tengo navegador en este entorno.

## 3 · Agenda: qué se puede hoy y qué no

**Sí, sin migración, y ya está en la UI.** `public.vehicle_commitments` es una agenda por vehículo:
`kind in ('Reserva','Taller','Limpieza','Uso interno','Préstamo')` (ampliado en
`20261030000200_fleet_rental_periods.sql`), `reason text not null` (hace de título/motivo),
`starts_at`/`ends_at` (`infinity` permitido para Taller/Reserva/Uso interno/Préstamo), `active`, y
enlaces opcionales a `order_id` / `reservation_id`. El comando `block` ya los crea y `finish_block`
los cierra. Lo que faltaba era UI: ahora se distinguen por tipo, llevan su motivo y aparecen en la
lista "Qué viene".

**No, sin migración:** un evento de agenda **que no sea de un vehículo**. `vehicle_id` es
`not null` y el comando `block` exige `vehicleId`; además la tabla tiene un
`exclude using gist(vehicle_id, tstzrange(starts_at,ends_at)) where(active)`, así que todo lo que
se guarde ahí **bloquea la disponibilidad** del vehículo. Una cita con el mecánico, un pago de
seguro, una llamada a un cliente o un trámite no deben bloquear nada. Tampoco hay título separado
del motivo, ni evento de día completo, ni responsable, ni recordatorio, ni estado hecho/pendiente.

### Propuesta (NO implementada)

```sql
-- Agenda que no compromete la disponibilidad de un vehículo.
create table public.agenda_events (
  id uuid primary key default gen_random_uuid(),
  kind text not null check(kind in ('Cita','Recordatorio','Pago','Trámite','Entrega','Otro')),
  title text not null check(length(btrim(title)) between 1 and 200),
  detail text check(detail is null or length(detail) <= 4000),
  vehicle_id uuid references public.vehicles,         -- opcional: solo contexto, no bloquea
  customer_id uuid references public.customers,       -- opcional
  order_id text references public.work_orders,        -- opcional
  reservation_id uuid references public.reservations, -- opcional
  starts_at timestamptz not null,
  ends_at timestamptz,                                -- null = sin fin / día completo
  all_day boolean not null default false,
  assignee uuid references auth.users,
  status text not null default 'Pendiente' check(status in ('Pendiente','Hecho','Cancelado')),
  remind_at timestamptz,
  reason text not null,                               -- motivo de creación o cierre (estilo del resto del esquema)
  created_by uuid not null references auth.users,
  created_at timestamptz not null default now(),
  check(isfinite(starts_at)),
  check(ends_at is null or ends_at > starts_at)
);
create index agenda_events_when on public.agenda_events(starts_at);
create index agenda_events_vehicle on public.agenda_events(vehicle_id,starts_at) where vehicle_id is not null;
```

Condiciones que la propuesta debe cumplir para encajar con el resto del sistema:

1. **Sin `exclude using gist`.** Un evento de agenda no es un compromiso de flota; la
   disponibilidad sigue siendo exclusivamente de `vehicle_commitments`.
2. **RLS** igual que el resto: `enable row level security`, `revoke all … from anon,authenticated`,
   `grant select … to authenticated`, lectura con `public.has_permission('orders.read')` y
   escritura únicamente por RPC.
3. **Escritura por comando**: `execute_agenda_command(command, payload, idempotency_key)` con
   `create|update|complete|cancel`, idéntico en forma a `execute_reservation_command`, y
   `create trigger … execute function private.audit_change()`.
4. **Rollback** correspondiente en `supabase/rollback/`.
5. **UI**: añadir las familias nuevas a `CALENDAR_KINDS` en `calendar-events.ts` (código p. ej.
   `CIT`, `REC`, `PAG`) y un valor de `scope` *"Solo agenda libre"*. El resto de la pantalla no
   necesita cambios: la rejilla, "Qué viene" y el Gantt ya consumen `CalendarEntry`.

## 4 · Archivos

Nuevos: `src/components/organisms/calendar-events.ts`,
`src/components/organisms/calendar-agenda.tsx`, `…/calendar-agenda.module.css`,
este informe.

Modificados: `src/components/templates/operational-calendar.tsx` (+ `.module.css`),
`src/components/organisms/rental-month-calendar.tsx` (+ `.module.css`),
`src/components/organisms/rental-gantt.tsx` (+ `.module.css`).

No se tocó: `workshop-*`, `rental-case-screen`, `operational-workshop`, `linked-expense`,
`operational-dialog`, `client-extras`, `stage-advance`, migraciones, `src/app/alquileres/page.tsx`
(no hacía falta: la pestaña Calendario vive en `operational-calendar.tsx`).

## 5 · Verificación

- `npm run typecheck`: **limpio**.
- `tests/rental-workspace`, `rental-ui-friction`, `plain-language`, `rental-create`,
  `rental-billing-order`, `month-calendar`, `rental-timeline`: **45/45 pasan**.
- `npm test` completo: 2 fallos en `tests/reconciliation-alarm.test.ts` (texto de la alarma de
  conciliación de taller). **Ajenos a este trabajo**: el árbol de trabajo tiene cambios en curso de
  otros archivos (`workshop-extras`, `stage-advance`, `rental-lifecycle`, …) que esta tarea no debía
  tocar y no tocó.
- `GET http://127.0.0.1:3030/calendario/` → 200, sin error de compilación en la respuesta.
- **Sin capturas**: no tengo navegador en este entorno. Quedan sin verificar visualmente el
  contraste medido, el recorrido real con lector de pantalla y los contratos DOM de
  `tests/browser/redesign_acceptance.py`, `local_workspace_acceptance.py` y `showcase_*.py`, que
  se respetaron por lectura: 42 `gridcell`, `data-date`, `aria-selected` solo para el rango
  seleccionado (el día enfocado usa `data-focused`, no `aria-selected`), colapso a 2 eventos por
  celda con `aria-label` "Ver todos los eventos del …", clases `.calendar-event`,
  `.calendar-event-blocked`, `.calendar-booking`, `.calendar-booking-select`, los botones
  `Hoy`/`Mes anterior`/`Mes siguiente`, `role="grid"` con `aria-label` igual al mes, y en el Gantt
  la región "Planificación Gantt de vehículos", `Solo con compromisos`, `Estado en el Gantt` y el
  nombre accesible `"<placa> · <estado> · …"` de cada barra.
