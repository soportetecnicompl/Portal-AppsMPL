# Autenticación de webhooks n8n + deduplicación de reclamos — Diseño

**Fecha:** 2026-08-06
**Estado:** Aprobado por el usuario (conversación de diseño del 2026-08-06)

## Contexto y problema

Los dos webhooks de n8n que consume el portal están abiertos a internet:

- `POST https://n8n.mplasesores.com/webhook/reclamo-gastos-medicos` — flujo
  `MPL-Flujo-Reclamo-Gastos-Medicos` (id `BIKJ1yQQYQpWnIbK9DYd1`). Crea un Case
  real en Salesforce y sube adjuntos a Google Drive.
- `POST https://webhook.mplasesores.com/webhook/consultar-polizas` — flujo
  `Portal Clientes - MPL (Corregido)` (id `8rYnGI07hUpsROLNFdZsP`). Devuelve
  pólizas y reclamos por identidad.

Ninguno pide autenticación (`authentication` ausente en el nodo Webhook) y ambos
tienen `allowedOrigins: "*"`. Cualquiera que conozca la URL puede crear reclamos
falsos en Salesforce o consultar pólizas de terceros con solo la identidad.

Además, si el portal reintenta un envío de reclamo que en realidad sí llegó
(timeout después de que "Crear Reclamo Final" ya corrió), se crea un Case
duplicado. Hoy solo lo mitiga la confirmación manual en la UI del portal.

### Consumidores actuales

- **Portal Next (este repo)** — llama a ambos webhooks **desde el servidor**:
  `lib/reclamos/sync-sf.ts` (reclamo) y `lib/reclamos/polizas.ts` (pólizas).
- **Mini-portal legado** (localizadoc.com, Hostinger) — llama a ambos **desde el
  navegador** (`legado-miniportal/sitio-original/js/app.js`). **Decisión del
  usuario: ya nadie lo usa y puede romperse.** No hay ruta de transición; tras
  este cambio recibirá 403. Apagar ese sitio queda como tarea aparte.

## Decisiones

1. **Header Auth nativo de n8n** con **un solo secreto compartido** para ambos
   webhooks. Basic Auth/JWT no aportan nada entre dos sistemas propios y
   complican la rotación. Un secreto único = una sola variable en Vercel.
2. **Deduplicación exacta por `reclamo_id`** (el UUID de Supabase) usando una
   **Data Table de n8n**, no un campo en Salesforce (requiere cambio de esquema
   en Setup) ni una heurística por póliza+monto (falsos positivos).
3. La dedup es **best-effort a propósito**: ante fallo de la Data Table se
   prefiere un posible duplicado antes que bloquear reclamos.

## Diseño

### 1. Secreto compartido

- Secreto aleatorio fuerte (≥32 bytes, hex/base64), generado localmente.
- **Portal:** variable `N8N_WEBHOOK_SECRET` en `.env.local`, documentada en
  `.env.local.example`, y cargada en Vercel (Production + Preview).
- **n8n:** credencial tipo **Header Auth** (nombre sugerido: "Portal MPL
  Webhook Secret") con cabecera `x-mpl-webhook-secret` y el mismo valor.
- Los nodos `Webhook` (reclamo) y `Webhook Landing` (pólizas) pasan a
  `authentication: headerAuth` con esa credencial. Sin cabecera correcta, n8n
  responde 403 y el flujo no se ejecuta.

### 2. Portal (Next)

- `lib/reclamos/sync-sf.ts` y `lib/reclamos/polizas.ts` agregan la cabecera
  `x-mpl-webhook-secret` a sus `fetch`, leyendo `N8N_WEBHOOK_SECRET` con el
  mismo patrón de error que ya usan para las URLs
  (`Configuración faltante: N8N_WEBHOOK_SECRET`).
- `construirFormData` (sync-sf.ts) agrega el campo `reclamo_id` al multipart.
  `enviarReclamoASalesforce` ya recibe el `reclamoId`; solo hay que pasarlo.

### 3. Dedup en el flujo de reclamos (n8n)

- Data Table `reclamos_sf` con columnas `reclamo_id` (string) y `case_number`
  (string).
- **Al inicio** (entre `Webhook` y `Buscar Poliza Detalle1`): buscar
  `reclamo_id` en la tabla.
  - Si el campo viene y ya existe la fila → responder de inmediato
    `{ case_number, status: "duplicado" }` con el valor guardado, sin tocar
    Salesforce ni Drive.
  - Si no viene el campo (llamada vieja/manual) o no hay fila → seguir el flujo
    normal. Fallo del lookup → seguir el flujo normal (fail-open).
- **Después de "Crear Reclamo Final"** (cuando ya hay `CaseNumber`): insertar la
  fila `reclamo_id → case_number`. Fallo del insert → no rompe la respuesta al
  portal; el peor caso es el statu quo actual (un reintento podría duplicar).
- Retrocompatible al 100%: sin `reclamo_id` el flujo se comporta como hoy.

### 4. Orden de despliegue (cero downtime)

1. Generar el secreto; cargarlo en Vercel (Production + Preview) y `.env.local`.
2. Desplegar el portal que **manda** la cabecera y el `reclamo_id` (n8n los
   ignora mientras tanto — inofensivo).
3. Crear la Data Table y los nodos de dedup en n8n (cambio aditivo, activable
   antes que la auth).
4. Recién entonces activar Header Auth en los dos nodos Webhook.
5. Verificar (sección 5).

La rotación futura del secreto se hace en el orden inverso al pánico: cambiar
el valor en la credencial de n8n y de inmediato en Vercel + redeploy; hay una
ventana breve de 403 que el portal ya muestra como error reintentable.

### 5. Manejo de errores y verificación

- Portal ante 403: ya existe el manejo (`El flujo respondió 403` /
  `El servicio de pólizas respondió 403`); el reclamo queda a salvo en Supabase
  con el botón de reintentar.
- Verificación manual al final:
  1. `POST` sin cabecera a ambos webhooks → 403 y el flujo no se ejecuta.
  2. Flujo completo del portal (crear reclamo con adjuntos) → funciona.
  3. Reenviar el mismo `reclamo_id` → responde el mismo `case_number` y **no**
     aparece un segundo Case en Salesforce ni carpeta/archivos duplicados en
     Drive.
  4. Consulta de pólizas desde el portal → funciona.
- Pruebas automatizadas del portal: cabecera presente en ambos `fetch`,
  `reclamo_id` en el FormData, y error claro cuando falta `N8N_WEBHOOK_SECRET`.
- Los cambios de flujos n8n se validan con `n8n_validate_workflow` tras cada
  edición.

## Supuestos a confirmar en implementación

- La instancia n8n (n8n.mplasesores.com) soporta Data Tables. Si no, volver a
  discutir el fallback (campo External ID en Salesforce o heurística).
- `webhook.mplasesores.com` y `n8n.mplasesores.com` sirven la misma instancia
  (los flujos viven en la misma); la auth aplica igual por cualquiera de los
  dos dominios.

## Fuera de alcance

- Apagar el mini-portal legado de Hostinger (recomendado como tarea aparte).
- Endurecer `allowedOrigins` (irrelevante con solo consumidores server-side,
  pero se puede limpiar de paso si resulta trivial).
- Los demás follow-ups del PR #3 (carpeta de Drive por ID, búsqueda por
  nombre/número, cobros, endosos).
