# Portal de Reclamos — Diseño (Fase 1, módulo 1)

**Fecha**: 2026-07-08
**Estado**: aprobado por el usuario en sesión de brainstorming
**Módulo**: `/portales/reclamos` del Hub interno Portal-AppsMPL

## 1. Objetivo y criterio de éxito

Fusionar el MiniPortal de reclamos (sitio estático en `localizadoc.com`, archivado en `legado-miniportal/sitio-original/`) con el Hub interno, ampliado a **todos los tipos de reclamo** que MPL maneja en Salesforce, con seguimiento de estados, roles y auditoría.

**Criterio de éxito**: cuando este módulo esté en producción, el equipo deja de usar el miniportal viejo y ese sitio se apaga. El Hub queda como única herramienta de captura y seguimiento de reclamos.

**Usuarios**: solo personal interno de MPL (el Portal Cliente para asegurados es otro módulo de la Fase 1, fuera de este alcance).

## 2. Alcance

### Tipos de reclamo (los 7 tipos de registro de Salesforce)

El objeto Reclamo en Salesforce (`mpl.my.salesforce.com`) se crea por **tipo de registro**, y cada tipo trae sus campos y búsquedas propias. El Hub refleja los 7:

| Tipo de registro (SF) | Descripción | Emoji | Color |
|---|---|---|---|
| Gastos Medicos | Personas | 🏥 | teal |
| Gastos Medicos x Accidente | Subdivisión de Personas | 🚑 | cyan |
| Automovil | Seguro de automóvil | 🚗 | blue |
| Property & Casualty | Daños | 🔥 | orange |
| Vida / Muerte x Cualquier Causa | — | 🕊️ | purple |
| Precertificaciones | Promotoría | 📝 | indigo |
| SAC | Servicio al Cliente | 🎧 | rose |

Los *developer names* exactos de los record types y los campos de cada tipo **se relevan directamente de Salesforce como primer paso de la implementación** (por API o por navegador, con acceso ya disponible) y se validan con el usuario antes de construir los formularios.

### Fuera de alcance

- Portales de Pólizas, Órdenes de Trabajo y Portal Cliente (módulos siguientes de la Fase 1).
- Modificar objetos, campos o procesos en Salesforce.
- Migrar reclamos históricos de Salesforce al Hub (el Hub arranca vacío; lo histórico se consulta en SF).

## 3. Decisiones de arquitectura

1. **Enfoque "núcleo común + detalle por tipo"**: una sola tabla `reclamos` con campos comunes y una columna JSONB para lo específico de cada tipo, validado con Zod. Un solo tablero, formulario por pasos, y un webhook n8n que enruta por tipo de registro.
2. **Hub + Salesforce**: el Hub manda en el *seguimiento* (estado, notas, asignación); Salesforce guarda el *registro oficial*. Referencia cruzada vía `sf_reclamo_id`.
3. **El Hub nunca se bloquea por Salesforce**: el reclamo se guarda primero localmente y la sincronización a SF es asíncrona con reintentos.
4. **Catálogo de tipos en base de datos** (`reclamo_tipos`), no enum en código: agregar/desactivar un tipo no requiere migración ni deploy.
5. **Supabase Storage como staging de adjuntos**: el destino final de los archivos es Salesforce; el binario local se limpia a los 30 días de confirmada la subida.

## 4. Modelo de datos (Supabase)

### Tabla `reclamo_tipos` (catálogo, sembrado con los 7 tipos)

| Campo | Tipo | Notas |
|---|---|---|
| `id` | text PK | slug: `gastos_medicos`, `gm_accidente`, `automovil`, `property_casualty`, `vida`, `precertificaciones`, `sac` |
| `nombre` | text | etiqueta visible ("Gastos Médicos") |
| `descripcion` | text | ("Personas", "Daños", …) |
| `sf_record_type` | text | developer name del record type en SF (se llena en el relevamiento) |
| `emoji`, `color` | text | identidad visual del chip/badge |
| `orden` | int | orden de los chips en el tablero |
| `activo` | boolean | desactivar un tipo lo oculta para creación (los existentes se siguen viendo) |

### Tabla `reclamos`

| Campo | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | |
| `numero` | text unique | `REC-2026-00042` — secuencia por año, generada en la base |
| `tipo_id` | text FK → reclamo_tipos | |
| `estado` | text + check | ver ciclo de vida (§5) |
| `poliza_numero` | text | de la búsqueda vía n8n |
| `aseguradora` | text | |
| `asegurado_nombre` | text | titular de la póliza |
| `asegurado_identidad` | text | |
| `afectado_nombre` | text | paciente / conductor / beneficiario según tipo |
| `datos_tipo` | jsonb | campos específicos del tipo, validados con Zod |
| `sf_reclamo_id` | text nullable | Id del registro en Salesforce; null = no sincronizado |
| `sf_sync_estado` | text + check | `pendiente` \| `sincronizado` \| `error` |
| `sf_sync_error` | text nullable | último mensaje de error de n8n, para diagnóstico |
| `agente_email` | text nullable | asignado |
| `creado_por_email` | text | autoría |
| `created_at`, `updated_at` | timestamptz | |

### Tabla `reclamo_notas` (bitácora)

| Campo | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | |
| `reclamo_id` | uuid FK → reclamos | on delete cascade |
| `autor_email` | text | |
| `tipo` | text + check | `nota` \| `cambio_estado` \| `sistema` (p. ej. resultado de sincronización) |
| `contenido` | text | |
| `estado_anterior`, `estado_nuevo` | text nullable | solo para `cambio_estado` |
| `created_at` | timestamptz | |

### Tablas reutilizadas (ya existen desde la Fase 0)

- **`adjuntos_temporales`** con `modulo='reclamo'` y `registro_ref` = id del reclamo. Se agregan columnas: `nombre_archivo`, `subido_por_email`, `sf_file_id` (nullable), `borrado_storage_at` (nullable, cuándo se limpió el binario).
- **`audit_log`** con `modulo='reclamos'`: crear, cambiar estado, asignar, eliminar, reintentar sync.

Todo va en una migración idempotente nueva en `supabase/migrations/` (mismo estilo que la de Fase 0). Acceso a datos desde el servidor Next.js (service role), igual que el resto del Hub; no se exponen estas tablas a clientes anónimos.

## 5. Ciclo de vida del reclamo

```
nuevo → documentacion_incompleta ⇄ en_proceso → enviado_aseguradora → aprobado | rechazado → pagado_cerrado
```

- 7 estados: `nuevo`, `documentacion_incompleta`, `en_proceso`, `enviado_aseguradora`, `aprobado`, `rechazado`, `pagado_cerrado`.
- Las transiciones permitidas se definen en `lib/reclamos/estados.ts` (función pura, con tests). Regla general: se avanza en orden; `documentacion_incompleta` ⇄ `en_proceso` es bidireccional; `aprobado`/`rechazado` solo desde `enviado_aseguradora`; `pagado_cerrado` es terminal (reabrir requiere rol admin).
- Cada cambio de estado escribe una fila `cambio_estado` en `reclamo_notas` y una entrada en `audit_log`.
- El estado es **del seguimiento en el Hub**; no se sincroniza hacia Salesforce en esta versión.

## 6. Rutas y UI

Sigue el patrón de IT Manager: páginas server component en `app/portales/reclamos/`, data access en `lib/reclamos/{types,queries,actions,estados,schemas}.ts`, vistas cliente en `components/reclamos/`. El layout existente (`app/portales/reclamos/layout.tsx`) ya resuelve roles y no se toca salvo para pasar permisos.

```
/portales/reclamos            → Tablero
/portales/reclamos/nuevo      → Crear reclamo (asistente 3 pasos)
/portales/reclamos/[id]       → Detalle
```

### Tablero

- **Fila 1 — chips por tipo** (lo pedido explícitamente: filtros fáciles de distinguir por tipo): un chip por cada tipo activo del catálogo con su emoji + color + conteo, más "Todos". El color del tipo acompaña al reclamo en toda la UI (borde de fila, badges).
- **Fila 2 — filtros por estado** (7 chips con colores) + buscador libre (número, asegurado, identidad, póliza, afectado).
- Contadores resumen arriba (patrón IT Manager): total, por estado relevante.
- Tabla: número, tipo (badge), asegurado, póliza, estado, agente, días desde creación, e icono ☁️ **"Ver en Salesforce"** (abre `https://mpl.lightning.force.com/lightning/r/{sf_reclamo_id}/view` en pestaña nueva; visible solo si `sf_sync_estado='sincronizado'`). Si `sf_sync_estado='error'`, icono ⚠️ con tooltip.
- Filtros combinables (tipo + estado + texto); estado de filtros en la URL (query params) para poder compartir enlaces.

### Crear reclamo (asistente 3 pasos)

1. **Póliza**: búsqueda por identidad (webhook existente `consultar-polizas`) → tarjetas de pólizas → se elige una. Para tipos de personas (GM, GM x Accidente, Vida) se elige el afectado entre titular y dependientes devueltos por la búsqueda; para los demás se captura el dato del afectado según el tipo.
2. **Tipo y datos**: chips de tipo (mismos colores del tablero) → formulario específico del tipo (schema Zod por tipo). Los campos de Gastos Médicos replican el formulario del miniportal actual; los demás salen del relevamiento de Salesforce (§2).
3. **Adjuntos y envío**: dropzone (drag & drop, multi-archivo) → resumen de todo → crear. Nace en `estado='nuevo'` y dispara la sincronización (§7).

### Detalle

- Cabecera: número, badge de tipo, estado con botón **Cambiar estado** (muestra solo transiciones válidas; según permisos), botón **"Ver en Salesforce ↗"** o, si no ha sincronizado, indicador de `sf_sync_estado` con botón **Reintentar** (y el mensaje de error si lo hay).
- Secciones: datos de póliza y afectado; campos del tipo (`datos_tipo` renderizado con etiquetas legibles); **bitácora** (timeline de `reclamo_notas`: notas manuales, cambios de estado y eventos de sistema, con autor y fecha; campo para agregar nota); **adjuntos** (lista con estado por archivo, subir más, reintentar fallidos; los ya limpiados de Storage se listan con enlace a SF).
- Acción **Eliminar** (solo admin): diálogo de confirmación que aclara explícitamente que *solo borra el registro del Hub; el reclamo en Salesforce no se toca*.

## 7. Integración n8n / Salesforce

### Webhook nuevo: `POST /webhook/crear-reclamo` (workflow n8n nuevo)

- **Request**: `{ hub_reclamo_id, numero, sf_record_type, poliza_numero, asegurado_identidad, afectado_nombre, datos_tipo, adjuntos: [{id, nombre, url_firmada}] }`.
- **Auth**: header `X-Hub-Secret` con secreto compartido (en `.env.local` del Hub y en el workflow). Sin el header correcto, n8n responde 401 y no hace nada.
- **Idempotencia**: n8n busca primero en SF un reclamo con referencia externa = `hub_reclamo_id` (o `numero`); si ya existe, no duplica y devuelve el existente.
- n8n crea el Reclamo con el **record type** indicado (credencial "Salesforce JWT account" ya configurada), descarga cada adjunto por su URL firmada y lo sube como File al reclamo.
- **Response**: `{ ok, sf_reclamo_id, adjuntos: [{id, ok, sf_file_id?, error?}] }` o `{ ok: false, error }`.

### Flujo de sincronización en el Hub

1. Server action crea el reclamo local (`sf_sync_estado='pendiente'`) + adjuntos en Storage.
2. Llama al webhook. Éxito → guarda `sf_reclamo_id`, marca `sincronizado`, actualiza estados de adjuntos, nota de sistema en bitácora. Fallo → `error` + `sf_sync_error`, nota de sistema.
3. **Reintentar** (botón en el detalle) repite el paso 2. Por idempotencia nunca duplica.

### Webhook reutilizado

- `POST /webhook/consultar-polizas` (existente) para el paso 1 del asistente, llamado desde el servidor del Hub (no desde el navegador). Sin cambios en n8n.

### Retiro del legado

Al pasar a producción y validar: se desactiva el workflow `reclamo-gastos-medicos` viejo y se apaga el miniportal de `localizadoc.com` (comunicándolo al equipo).

## 8. Adjuntos

- Suben a bucket privado `reclamos` de Supabase Storage (`{reclamo_id}/{uuid}-{nombre}`), máx. 10 MB por archivo; tipos permitidos: pdf, jpg/jpeg, png, heic, docx, xlsx.
- Cada archivo registra fila en `adjuntos_temporales` (`estado='pendiente'`).
- n8n los toma por URL firmada (válida 1 hora) y confirma por archivo: `subido` (+`sf_file_id`) o `fallido` (+razón). Reintento individual disponible.
- **Retención**: un workflow n8n programado (diario) borra de Storage los binarios con `estado='subido'` y más de **30 días** desde la subida, marcando `borrado_storage_at`. La fila de metadatos nunca se borra: el detalle siempre lista todos los adjuntos, y los ya limpiados enlazan a Salesforce.

## 9. Permisos y auditoría

Roles ya sembrados en `portal_roles` para `portal_id='reclamos'`; el layout ya los resuelve.

| Acción | viewer | agente | admin |
|---|:-:|:-:|:-:|
| Ver tablero y detalle | ✅ | ✅ | ✅ |
| Crear reclamo | ❌ | ✅ | ✅ |
| Cambiar estado / notas / adjuntos / reintentar sync / asignar agente | ❌ | ✅ | ✅ |
| Reabrir un reclamo `pagado_cerrado` | ❌ | ❌ | ✅ |
| Eliminar reclamo (solo Hub) | ❌ | ❌ | ✅ |

- **Toda server action re-valida el permiso en el servidor** (con la misma resolución de rol del layout); la UI solo esconde botones.
- Toda acción sensible escribe en `audit_log` (`modulo='reclamos'`, `registro_ref` = id, `metadata` con el detalle).

## 10. Manejo de errores

- **Salesforce/n8n caído al crear**: el reclamo queda local con sync `pendiente`/`error`; banner en el detalle; reintento manual. Nunca se pierde la captura.
- **Búsqueda de póliza falla o sin resultados**: mensaje claro con botón reintentar; se puede reportar identidad no encontrada (mismo caso que el miniportal).
- **Validación**: Zod por tipo con mensajes en español, en línea por campo. El paso 3 no permite enviar si el schema no pasa.
- **Adjunto muy grande / tipo no permitido**: rechazo en cliente y servidor con mensaje específico.
- **Doble envío**: deshabilitar submit + idempotencia en n8n.

## 11. Pruebas

- **Unitarias (Vitest)**: schemas Zod por tipo (casos válidos/ inválidos), transiciones de estado (`estados.ts`), armado del payload del webhook, lógica de retención de adjuntos (qué filas califican para limpieza).
- **Verificación E2E manual guiada** (con el usuario, antes de dar por terminado): crear un reclamo de prueba **de cada uno de los 7 tipos** → verificar en Salesforce record type y campos correctos → adjuntos visibles en SF → cambios de estado y bitácora → "Ver en Salesforce" → reintento tras un fallo simulado → eliminar los de prueba en ambos lados.

## 12. Orden de construcción sugerido (para el plan de implementación)

1. Relevamiento en Salesforce: developer names de record types y campos por tipo → validar formularios con el usuario.
2. Migración SQL (tablas nuevas + seed de `reclamo_tipos` + columnas de adjuntos).
3. `lib/reclamos/`: types, schemas Zod, estados, queries, actions.
4. Tablero con filtros por tipo/estado.
5. Asistente de creación (3 pasos) + subida de adjuntos.
6. Workflow n8n `crear-reclamo` + sincronización + reintentos.
7. Detalle: bitácora, cambio de estado, adjuntos, Ver en Salesforce.
8. Workflow n8n de limpieza de adjuntos (30 días).
9. Auditoría end-to-end + pruebas unitarias + verificación E2E guiada.
10. Producción y retiro del miniportal.
