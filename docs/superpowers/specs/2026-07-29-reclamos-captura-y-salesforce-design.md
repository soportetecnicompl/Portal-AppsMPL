# Reclamos: captura, navegación y conexión con Salesforce — Diseño

**Fecha:** 2026-07-29
**Rama:** `feature/reclamos-captura-y-salesforce`
**Antecedente:** `docs/superpowers/specs/2026-07-29-agrupar-seguros-design.md` (los tres módulos ya viven bajo `/portales/seguros/`)

## Problema

Tras agrupar los módulos bajo Seguros aparecieron cinco carencias, todas en el camino que recorre un empleado para registrar un reclamo:

1. **Se pierde la salida.** Al entrar a Reclamos, Pólizas u Órdenes no hay forma de volver: el módulo quedó un nivel más profundo y ninguna de esas pantallas tiene enlace de regreso.
2. **El filtro del tablero es pobre**: chips que ocupan dos filas, sin rango de fechas, sin filtrar por agente, sin ordenar ni limpiar.
3. **No se ven los reclamos que ya existen en Salesforce**, así que se registran duplicados.
4. **Falta la fecha del gasto.** Solo se guarda la fecha del reclamo, que es la de hoy.
5. **No se pueden adjuntar documentos**, que es justo lo que la aseguradora exige.

## Hallazgo que reorienta el diseño

Al inspeccionar la instancia n8n (`https://n8n.mplasesores.com`) resultó que **el backend ya resuelve dos de estos puntos** y el portal los está desperdiciando:

- **`POST /webhook/consultar-polizas`** — el `CONSULTAR_POLIZAS_URL` que el portal ya llama — devuelve, por cada póliza, un array `reclamos` con `CaseNumber`, estado, diagnóstico, `total_reclamado`, `valor_reclamado`, `importe_pago`, deducible, coaseguro, fecha y asegurado. El portal lo descarta porque la interfaz `Poliza` de `lib/reclamos/polizas.ts` no declara el campo. **Ver los reclamos de Salesforce no requiere ningún webhook nuevo.**
- **`POST /webhook/reclamo-gastos-medicos`** — flujo `MPL-Flujo-Reclamo-Gastos-Medicos`, activo — ya crea el `Case` en Salesforce y sube los adjuntos. Hoy lo consume el mini-portal legado; el portal Next no lo llama: `crearReclamoGM` solo inserta en Supabase y deja `sf_sync_estado='pendiente'`.

Correcciones a suposiciones previas, para que nadie las repita:

- **Los adjuntos no van a Salesforce, van a Google Drive.** No hay `ContentVersion`. El webhook recibe `multipart/form-data` con binarios múltiples y los sube a Drive.
- **La carpeta de Drive se resuelve por nombre**, no por dirección: el flujo busca en "My Drive" una carpeta cuyo nombre sea igual al `Name` de la `Poliza__c`. Espera 10, reintenta una vez y avisa a Slack si falla.
- **`Fecha_Reclamacion__c` se llena con la fecha de hoy** en el propio flujo, y no existe campo para la fecha del gasto.

## Alcance

1. Navegación de regreso en toda la plataforma.
2. Reclamos de Salesforce visibles en el wizard y en el tablero.
3. Fecha del gasto, obligatoria y validada contra la vigencia.
4. Adjuntos: bucket privado, drag & drop, hasta 10 archivos de 10 MB, filas con eliminar.
5. Creación conectada al webhook: el reclamo se crea en Salesforce y los archivos llegan a Drive.
6. Filtro del tablero con listas desplegables, rango de fechas, agente, orden y limpiar.
7. Historial de últimas búsquedas por usuario.

## Fuera de alcance

- **Buscar por nombre o número de póliza.** `consultar-polizas` solo acepta identidad; ampliarlo exige rediseñar ese flujo. Queda para el módulo de búsqueda de cliente.
- **Cobros y endosos.** No hay de dónde leerlos: no existe flujo que los consulte por cliente.
- **El módulo de búsqueda de cliente 360°**, que es un spec propio.
- **Autenticar el webhook.** Hoy es público y acepta cualquier origen (`allowedOrigins: "*"`). Se mitiga llamándolo solo desde el servidor, nunca desde el navegador; cerrarlo de raíz es un cambio en n8n que se documenta como recomendación.
- **Los permisos.** No se toca `user_portal_access`, `portal_roles` ni ningún `PORTAL_ID`.
- **El admin.** `app/portales/admin/**` y `components/portal-admin/**` quedan intactos.

## Arquitectura

La regla que ordena todo: **la lógica que decide vive en funciones puras dentro de `lib/`, y los componentes solo pintan.** No es preferencia estética — `vitest.config.ts` tiene como único `include` a `lib/**/*.test.ts`, así que lo que no esté en `lib/` no se puede probar.

| Unidad | Responsabilidad | Se prueba |
|---|---|---|
| `lib/navegacion.ts` | Traduce una ruta a migaja | sí |
| `lib/reclamos/filtros.ts` | Filtra y ordena la lista de reclamos | sí |
| `lib/reclamos/fecha-gasto.ts` | Valida la fecha contra la vigencia | sí |
| `lib/reclamos/adjuntos.ts` | Valida cantidad, tamaño y tipo | sí |
| `lib/reclamos/sync-sf.ts` | Arma el multipart y llama al webhook | parcial |
| `components/migaja.tsx`, `volver-a.tsx`, `adjuntos-drop.tsx` | Interfaz | no |

### Navegación

`Migaja` es un componente cliente que lee `usePathname()` y lo traduce con `rutaAMigaja()` de `lib/navegacion.ts`, resolviendo los nombres desde el catálogo de `lib/portales.ts`. Se coloca una vez en el `Header` y las rutas futuras la heredan sin tocar nada. El logo "Portal MPL" pasa a ser enlace a `/portales`. Los segmentos que no se reconocen (un uuid, por ejemplo) se omiten.

`<VolverA href label>` concentra el markup del enlace de regreso. Regla: **cada pantalla vuelve a su padre.**

| Pantalla | Vuelve a | Hoy |
|---|---|---|
| `/portales/seguros` | Portales | existe |
| `/portales/seguros/reclamos` | Seguros | **falta** |
| `/portales/seguros/reclamos/[id]` | Reclamos | existe, se migra al componente |
| `/portales/seguros/reclamos/nuevo` | Reclamos | existe, se migra al componente |
| `/portales/seguros/polizas` | Seguros | **falta** |
| `/portales/seguros/ordenes-trabajo` | Seguros | **falta** |

### Datos

Una migración idempotente, en el estilo de las existentes: RLS activado sin políticas, acceso solo por service role.

**`reclamos.fecha_gasto date`** — columna propia, no dentro de `datos_tipo`. La fecha del hecho es común a todos los tipos de reclamo; `datos_tipo` guarda lo específico de Gastos Médicos. Va **nullable** para no invalidar los reclamos ya creados, y la obligatoriedad se impone en Zod, donde se puede dar un mensaje en español.

Dos reglas distintas, que no deben confundirse:

| Caso | Comportamiento | Por qué |
|---|---|---|
| Vacía | **Bloquea** | es obligatoria |
| Futura | **Bloquea** | es un error de dedo, no un caso de negocio |
| Fuera de `vigencia_desde`–`vencimiento` | **Avisa, permite continuar** | el gasto puede ser legítimo y la vigencia que devuelve el flujo no siempre está al día; se registra la advertencia en la bitácora |

**`reclamo_adjuntos`** — metadatos; los archivos viven en el bucket.

```sql
create table if not exists reclamo_adjuntos (
  id               uuid primary key default gen_random_uuid(),
  reclamo_id       uuid not null references reclamos(id) on delete cascade,
  storage_path     text not null unique,
  nombre_original  text not null,
  tipo_mime        text not null default '',
  tamano_bytes     bigint not null default 0,
  subido_por_email text not null default '',
  sf_sync_estado   text not null default 'pendiente'
    check (sf_sync_estado in ('pendiente','sincronizado','error')),
  created_at       timestamptz not null default now()
);
```

`sf_sync_estado` por adjunto permite reintentar solo los que fallaron al llegar a Drive, sin reenviar los que sí llegaron.

**`reclamo_busquedas`** — historial por usuario.

```sql
create table if not exists reclamo_busquedas (
  id             uuid primary key default gen_random_uuid(),
  usuario_email  text not null,
  identidad      text not null,
  nombre_titular text not null default '',
  polizas        int  not null default 0,
  created_at     timestamptz not null default now(),
  unique (usuario_email, identidad)
);
```

El `unique` con upsert es lo que evita que el historial se llene de repetidos: buscar diez veces al mismo cliente deja una fila, con la fecha actualizada.

**Bucket `reclamos-adjuntos`**, privado. Son datos médicos: nada público, y para verlos se firma una URL de vida corta. Ruta: `{reclamo_id}/{uuid}-{nombre}`.

### Por qué la subida va directa al bucket

Las server actions de Next tienen un límite de cuerpo de **1 MB por defecto**. Una factura escaneada lo supera, así que el camino obvio —mandar el archivo a una server action— falla con el primer adjunto real y con un error opaco. Subir ese tope no arregla el fondo: obligaría a que los 100 MB del peor caso pasen por el servidor y se acumulen en memoria.

Por eso: el servidor entrega una **URL firmada de subida** (`createSignedUploadUrl`, unos pocos bytes) y el navegador escribe **directo al bucket**. El tope no aplica porque por el servidor solo pasó el permiso.

El envío a n8n sí es del servidor: lee del bucket y hace `POST multipart` al webhook. Es una llamada de salida, sin ese límite. Con el tope de 10 archivos × 10 MB el peor caso son 100 MB; el route handler que lo ejecuta declara una duración amplia y, si el total supera 60 MB, se avisa en la interfaz antes de enviar.

### Creación del reclamo, de punta a punta

```
Wizard  ──1── URL firmada ──▶ bucket (directo, sin pasar por Next)
        ──2── crearReclamoGM
                 ├─ inserta en Supabase (fuente de verdad del portal)
                 ├─ POST multipart a /webhook/reclamo-gastos-medicos
                 │     · campos: identidad, iddetalle, Diagnostico, total, dependienteid
                 │     · binarios: los adjuntos leídos del bucket
                 ├─ éxito → sf_reclamo_id + sf_sync_estado='sincronizado'
                 └─ fallo  → sf_sync_estado='error' + sf_sync_error, nota en bitácora
```

Mapeo del webhook, que calza casi 1:1 con lo que el wizard ya captura:

| Webhook | Origen en el portal |
|---|---|
| `identidad` | identidad buscada |
| `iddetalle` | `poliza.detalle_id` |
| `Diagnostico` | `datos_tipo.diagnostico` |
| `total` | `datos_tipo.total` |
| `dependienteid` | `datos_tipo.dependiente_id` |

**El orden importa: primero Supabase, después el webhook.** Si el webhook falla, el reclamo ya está guardado y se ofrece reintentar; al revés se perdería la captura. Un reclamo en Salesforce sin fila en Supabase sería invisible para el portal.

**La fecha del gasto no viaja todavía.** El `Case` no tiene campo para ella. La primera tarea del plan es consultar con el MCP de n8n si existe un campo custom apto; si existe, se agrega al flujo y al mapeo; si no, se reporta y la fecha queda solo en el portal. **El plan no debe inventar un nombre de campo de Salesforce.**

### Reclamos de Salesforce en la interfaz

```ts
export interface ReclamoSalesforce {
  numero: string           // CaseNumber
  estado: string           // Status
  diagnostico: string
  monto: number
  total_reclamado: number
  valor_reclamado: number
  importe_pago: number
  deducible: number
  coaseguro: number
  fecha: string            // CreatedDate
  asegurado?: string
}
```

Se añade `reclamos?: ReclamoSalesforce[]` a `Poliza`. Todos los campos son opcionales o con defecto: la respuesta viene de un flujo que puede cambiar sin avisar, así que un campo ausente no debe romper la pantalla.

- **Wizard, paso 1:** bajo cada póliza, sus reclamos existentes en Salesforce. Es el punto donde se evita el duplicado, que es el error caro.
- **Tablero:** un panel "Buscar en Salesforce" por identidad, junto a la lista del portal. Se distingue visualmente de los reclamos propios: los de Salesforce no se pueden editar desde aquí.

### Filtro del tablero

**Listas desplegables, no chips** — incluidos tipo y estado, que hoy son chips y ocupan dos filas. El contador se mantiene dentro de cada opción ("Gastos Médicos (8)").

Se añaden: rango de fechas con selector de **fecha del reclamo / fecha del gasto**, filtro por agente, orden (reciente, antiguo, monto) y botón de limpiar con contador de resultados.

Todo el filtrado sale a `lib/reclamos/filtros.ts` como función pura sobre un objeto de criterios. Sigue corriendo en el navegador —el volumen es bajo y la respuesta es instantánea—, pero `getReclamos()` pasa a tener **límite explícito de 500** con aviso visible al alcanzarlo. Hoy no tiene tope, y eso se degrada en silencio el día que el volumen crezca: es preferible un aviso honesto a una paginación que nadie necesita todavía.

### Errores

| Falla | Qué ve el usuario | Qué queda |
|---|---|---|
| Webhook caído al crear | "El reclamo se guardó pero no llegó a Salesforce" + reintentar | fila en Supabase, `sf_sync_estado='error'` |
| Carpeta de Drive inexistente | El flujo ya avisa a Slack; el portal marca el adjunto en error | archivo en el bucket, se puede reintentar |
| Subida al bucket falla | Esa fila queda marcada en rojo, las demás siguen | el reclamo se puede crear sin ese archivo |
| Archivo > 10 MB o más de 10 | Se rechaza antes de subir, con el motivo | nada |
| Fecha del gasto vacía o futura | Se bloquea el paso, con el motivo junto al campo | nada |
| Fecha del gasto fuera de vigencia | Aviso junto al campo; se puede continuar | se guarda con la advertencia en bitácora |
| `consultar-polizas` sin respuesta | El mensaje actual de timeout, ya implementado | nada |

## Pruebas

Unitarias sobre las funciones puras de `lib/`, que es lo que Vitest recoge:

- `rutaAMigaja`: rutas de los tres módulos, detalle con uuid, ruta desconocida.
- `filtrarReclamos`: cada criterio por separado y combinados, texto vacío, sin resultados, los dos campos de fecha.
- `validarFechaGasto`: hoy, futura, antes de la vigencia, después del vencimiento, sin vigencia conocida.
- `validarAdjuntos`: 10 archivos, 11, uno de 10 MB justos, uno de 10 MB + 1 byte, tipo no permitido.
- Mapeo de la respuesta de `consultar-polizas`: con `reclamos`, sin el campo, con campos faltantes.

Las pantallas son Server Components con `auth()` y consultas: se verifican con `npx tsc --noEmit`, `npm run build` y prueba manual.

**Orden obligatorio de verificación:** `rm -rf .next && npm run build && npx tsc --noEmit`. Correr `tsc` antes del build, después de haber movido rutas, produce una tanda de `TS2307` falsos, porque `tsconfig` incluye `.next/types/**/*.ts`.

## Riesgos

- **El webhook es público y sin autenticación.** Se llama solo desde el servidor para no publicar la URL. Recomendación aparte: una cabecera secreta en n8n.
- **La carpeta de Drive se busca por nombre.** Dos carpetas homónimas mandarían los archivos a la equivocada. Tarea del plan: verificar si `Poliza__c` guarda el ID de la carpeta de XFiles y, si lo guarda, usarlo.
- **El flujo puede cambiar sin avisar.** El portal no lo controla. De ahí que todos los campos de la respuesta se traten como opcionales.
- **100 MB en el peor caso** atravesando el servidor hacia n8n. Mitigado con el tope de 10 × 10 MB, duración amplia en el handler y aviso sobre 60 MB.

## Restricciones

- **Rama:** `feature/reclamos-captura-y-salesforce`. **Nunca commitear en `main`: auto-despliega a producción.**
- **Idioma:** interfaz, comentarios y mensajes de commit en español.
- **Autor de commits:** `MPL Soporte Tecnico <soportetecnico@mpl.hn>`, con trailer `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>`.
- **Estilo:** tokens Merlin (`brand-*`, `ink-*`, `page`, `error-*`, `success-*`) e iconos de `lucide-react`. Sin colores Tailwind por defecto ni emojis en la interfaz. Nota: `components/reclamos/tablero-view.tsx` usa hoy colores crudos (`bg-teal-50`…) para los badges de tipo; se migran a tokens al reescribir los filtros.
- **Cada tarea deja la aplicación funcionando** y no rompe ningún enlace.
