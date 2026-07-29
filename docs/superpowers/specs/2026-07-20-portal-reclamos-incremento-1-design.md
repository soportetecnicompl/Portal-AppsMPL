# Portal de Reclamos — Incremento 1: Cimientos + Tablero + Alta de Gastos Médicos (captura local)

**Fecha**: 2026-07-20
**Estado**: aprobado por el usuario en sesión de brainstorming
**Módulo**: `/portales/reclamos` del Hub interno Portal-AppsMPL
**Spec maestro**: [`2026-07-08-portal-reclamos-design.md`](./2026-07-08-portal-reclamos-design.md) — este documento es su **primer corte vertical**. Todo lo no dicho aquí se rige por el spec maestro.

## 1. Objetivo del incremento

Dejar operativo el esqueleto del portal de Reclamos y el alta del tipo **Gastos Médicos** con **captura local** (el reclamo se guarda en el Hub; la sincronización real a Salesforce se deja para el siguiente incremento). Al terminar, un agente puede: ver el tablero con filtros por tipo/estado, crear un reclamo de Gastos Médicos buscando la póliza por identidad, y hacerle seguimiento (estados + bitácora) dentro del Hub.

**Criterio de éxito del incremento**: crear un reclamo GM de prueba de punta a punta dentro del Hub (búsqueda de póliza real vía webhook existente → captura → aparece en el tablero → detalle con bitácora y cambio de estado), con las pruebas unitarias en verde.

## 2. Alcance

### Dentro
1. **Migración SQL** idempotente (mismo estilo que Fase 0), en `supabase/migrations/`:
   - `reclamo_tipos` (catálogo) con **seed de los 7 tipos** del spec maestro §2. El campo `sf_record_type` se siembra **NULL** (se llena en el relevamiento del próximo incremento; en este no se usa porque no hay sync).
   - `reclamos` (§4 del maestro).
   - `reclamo_notas` (bitácora, §4 del maestro).
   - `numero` autogenerado en la base con secuencia por año: formato `REC-2026-00042`.
   - **No** se tocan aún las columnas de `adjuntos_temporales` (los adjuntos son del próximo incremento).
2. **`lib/reclamos/`** (patrón IT Manager, acceso por service role desde el servidor):
   - `types.ts` — tipos TS de reclamo, tipo-catálogo, nota, y los enums de estado.
   - `estados.ts` — máquina de estados **pura**: `transicionesValidas(estadoActual, rol)` y `puedeTransicionar(...)`. Con tests.
   - `schemas.ts` — Zod: schema de **núcleo común** + schema de **Gastos Médicos** (campos tomados del legado). Mensajes en español.
   - `queries.ts` — lecturas: listar reclamos (con filtros tipo/estado/texto), obtener por id, conteos por tipo y estado, listar tipos activos, notas de un reclamo.
   - `actions.ts` — server actions: `crearReclamoGM(...)`, `cambiarEstado(...)`, `agregarNota(...)`. **Cada una re-valida el permiso en el servidor** (misma resolución de rol del layout) y escribe en `audit_log` (`modulo='reclamos'`).
3. **Tablero** (`/portales/reclamos`, server component + vista cliente en `components/reclamos/`):
   - Fila 1: chips por tipo (emoji + color + conteo) + "Todos".
   - Fila 2: chips por estado (7) + buscador libre (número, asegurado, identidad, póliza, afectado).
   - Contadores resumen arriba (patrón IT Manager).
   - Tabla: número, tipo (badge con color), asegurado, póliza, estado (badge), agente, días desde creación. Columna de sync muestra indicador **"pendiente"** (aún no hay integración).
   - Filtros combinables; estado de filtros en la URL (query params) para compartir enlaces.
4. **Asistente de alta GM** (`/portales/reclamos/nuevo`, 3 pasos; solo rol con `canCreate`):
   - **Paso 1 — Póliza**: input de identidad → llamada **desde el servidor del Hub** al webhook **existente** `consultar-polizas` (n8n) → tarjetas de pólizas → se elige una. Para GM se elige el **afectado** entre titular y dependientes devueltos por la búsqueda. Manejo de "sin resultados" / error con reintento.
   - **Paso 2 — Datos GM**: formulario específico de Gastos Médicos (schema Zod), validación en línea por campo.
   - **Paso 3 — Resumen + crear**: revisión de todo → crear. Nace en `estado='nuevo'`, `sf_sync_estado='pendiente'`. **Sin dropzone de adjuntos** en este incremento. Submit deshabilitado tras el primer click (anti doble-envío).
5. **Detalle** (`/portales/reclamos/[id]`, mínimo):
   - Cabecera: número, badge de tipo, estado + botón **Cambiar estado** (solo transiciones válidas según permiso).
   - Secciones: datos de póliza y afectado; campos GM (`datos_tipo` con etiquetas legibles); **bitácora** (timeline de `reclamo_notas`: notas, cambios de estado, con autor y fecha; campo para agregar nota).
   - **Sin** "Ver en Salesforce" ni indicador de sync accionable (no hay sync aún).

### Fuera (próximos incrementos)
- Workflow n8n **nuevo** `crear-reclamo` y la sincronización real a Salesforce + reintentos (spec maestro §7).
- **Adjuntos**: bucket `reclamos` en Supabase Storage, dropzone, subida y confirmación por archivo (spec maestro §8). Por eso el Paso 3 no tiene dropzone.
- Formularios de los **otros 6 tipos** (dependen del relevamiento en Salesforce).
- Workflow n8n de **limpieza de adjuntos** (30 días).
- Acción **Eliminar** reclamo (solo admin) — puede entrar aquí si es trivial, pero no es requisito del incremento.

## 3. Ciclo de vida (del spec maestro §5, sin cambios)

`nuevo → documentacion_incompleta ⇄ en_proceso → enviado_aseguradora → aprobado | rechazado → pagado_cerrado`

Las transiciones viven en `lib/reclamos/estados.ts` (función pura con tests). `pagado_cerrado` es terminal; reabrir requiere rol admin. Cada cambio escribe fila `cambio_estado` en `reclamo_notas` y una entrada en `audit_log`. El estado es **del seguimiento en el Hub**; no se sincroniza a Salesforce.

## 4. Integración en este incremento

- **`consultar-polizas`** (webhook n8n **existente**): único punto de integración. Se llama **desde el servidor** (no desde el navegador). Su URL y contrato (request/response) se **relevan del legado** como primer paso del plan (ver §5) y se guardan en `.env.local` / variable de entorno del Hub, no hardcodeados.
- **No** se llama a Salesforce ni se crea el workflow `crear-reclamo` en este incremento.

## 5. Relevamiento del legado (primer paso del plan, se valida con el usuario)

Antes de construir el Paso 1 y el Paso 2, se extraen del código archivado y se validan con el usuario:
- **Campos de Gastos Médicos**: del formulario del miniportal en `legado-miniportal/sitio-original/` (js/app.js, index.html) y del JSON del workflow `legado-miniportal/referencias/MPL-Flujo-Reclamo-Gastos-Medicos.json`; referencia de campos en `legado-miniportal/referencias/camposreclamospolizaypolizadetalledelimitado.csv`.
- **Contrato del webhook `consultar-polizas`**: request (identidad) y forma de la respuesta (pólizas, titular, dependientes) tal como los consume el miniportal.

El resultado del relevamiento define el `schemas.ts` de GM y el parseo de la respuesta de pólizas. Se valida con el usuario antes de escribir esos dos.

## 6. Permisos y auditoría (del spec maestro §9)

Roles ya sembrados en `portal_roles` para `portal_id='reclamos'`; el `layout.tsx` ya los resuelve y pasa `Perms`. En este incremento:

| Acción | viewer | agente | admin |
|---|:-:|:-:|:-:|
| Ver tablero y detalle | ✅ | ✅ | ✅ |
| Crear reclamo GM | ❌ | ✅ | ✅ |
| Cambiar estado / agregar nota | ❌ | ✅ | ✅ |
| Reabrir `pagado_cerrado` | ❌ | ❌ | ✅ |

Toda server action re-valida el permiso en el servidor; la UI solo esconde botones. Toda acción sensible escribe en `audit_log`.

## 7. Manejo de errores (subconjunto del maestro §10)

- **Búsqueda de póliza falla / sin resultados**: mensaje claro con botón reintentar; permitir reportar identidad no encontrada (como el miniportal).
- **Validación**: Zod con mensajes en español, en línea por campo. El Paso 3 no permite enviar si el schema no pasa.
- **Doble envío**: deshabilitar submit tras el primer click.
- **n8n caído en la búsqueda de póliza**: mensaje de error con reintento; no bloquea el resto del Hub.

## 8. Pruebas

- **Unitarias (Vitest)** — Vitest no está instalado; el plan incluye configurarlo (`vitest` + script `test`):
  - `estados.ts`: transiciones válidas e inválidas por rol, terminalidad de `pagado_cerrado`, reapertura solo admin.
  - `schemas.ts`: Gastos Médicos con casos válidos e inválidos.
- **Verificación manual guiada**: crear un reclamo GM de prueba (búsqueda de póliza real → captura → aparece en tablero → detalle → cambio de estado + nota), y luego eliminarlo/limpiarlo del Hub.

## 9. Orden de construcción sugerido (para el plan)

1. Relevamiento del legado (§5) → validar campos GM y contrato de `consultar-polizas` con el usuario.
2. Migración SQL (tablas + seed de `reclamo_tipos`) → correrla en Supabase local y anotar que hay que correrla también en la nube.
3. `lib/reclamos/`: `types` → `estados` (+ tests) → `schemas` (+ tests) → `queries` → `actions`.
4. Configurar Vitest y dejar los tests en verde.
5. Tablero con filtros por tipo/estado + buscador (query params).
6. Integración servidor→`consultar-polizas` (lectura de pólizas).
7. Asistente de alta GM (3 pasos) con captura local.
8. Detalle: datos, campos GM, bitácora, cambio de estado.
9. Verificación manual guiada.

## 10. Notas de despliegue

- La migración nueva se corre en la Supabase **local** durante el desarrollo y debe correrse también en la Supabase de la **nube** (`mssdtyludtbjdijexunr`) antes/junto al deploy del incremento. El portal ya está en producción en Vercel con auto-deploy desde `main`.
- Si el webhook `consultar-polizas` requiere un secreto/URL nuevo, se agrega como variable de entorno en Vercel (Production + Preview), no en el repo.
