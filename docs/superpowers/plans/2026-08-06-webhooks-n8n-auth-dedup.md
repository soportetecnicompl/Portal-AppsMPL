# Autenticación de webhooks n8n + dedup de reclamos — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Exigir una cabecera secreta en los dos webhooks n8n que consume el portal y hacer idempotente el envío de reclamos a Salesforce mediante una Data Table.

**Architecture:** El portal (Next, server-side) manda la cabecera `x-mpl-webhook-secret` leída de `N8N_WEBHOOK_SECRET`; n8n la valida con su Header Auth nativo en ambos nodos Webhook. La dedup usa las operaciones "If Row (Not) Exists" del nodo Data Table, que filtran el ítem original del Webhook sin romper las referencias `$('Webhook').item` del flujo. Orden estricto: primero el portal manda la cabecera (inofensivo), después n8n la exige.

**Tech Stack:** Next.js (App Router), vitest, n8n 2.x vía MCP `n8n-mcp` (instancia https://n8n.mplasesores.com).

**Spec:** `docs/superpowers/specs/2026-08-06-webhooks-n8n-auth-dedup-design.md`

## Global Constraints

- Rama de trabajo: `feature/webhooks-n8n-auth-dedup` (ya existe). NUNCA commitear en `main`: auto-despliega a producción en Vercel.
- Commits con autoría: `git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit ...`. Para push: `gh auth switch --user soportetecnicompl` primero.
- Todos los mensajes de UI/errores en español. Patrón de error de configuración existente: `Configuración faltante: <VAR>`.
- Nombre de la cabecera: `x-mpl-webhook-secret`. Variable de entorno: `N8N_WEBHOOK_SECRET`. **El valor del secreto jamás se commitea** (solo `.env.local`, Vercel y la credencial de n8n).
- Flujos n8n: `MPL-Flujo-Reclamo-Gastos-Medicos` (id `BIKJ1yQQYQpWnIbK9DYd1`, webhook `reclamo-gastos-medicos`) y `Portal Clientes - MPL (Corregido)` (id `8rYnGI07hUpsROLNFdZsP`, webhook `consultar-polizas`). Ambos ACTIVOS y en producción: cada edición se valida con `n8n_validate_workflow` antes de publicar.
- **NUNCA ejecutar el flujo de reclamos de punta a punta como prueba**: crea un Case real en Salesforce, manda correo y avisa a Slack. Las pruebas manuales usan solo el camino de dedup con una fila sembrada (Tasks 6-7).
- n8n tiene modelo borrador/publicado: tras editar, publicar con la operación `activateWorkflow` y verificar con `n8n_get_workflow` `mode: "active"`.
- Antes de afirmar que el build pasa: `git worktree add --detach` + `npm ci` + `npm run build` en el worktree limpio (un build local con working tree sucio da falsos verdes).
- Consultar las skills `n8n-mcp-skills:n8n-mcp-tools-expert`, `n8n-node-configuration` y `n8n-validation-expert` antes de editar nodos; los parámetros exactos de los nodos Data Table pueden variar por versión — validar con `validate_node` y ajustar la forma del parámetro si la validación lo pide, sin cambiar la semántica.

---

### Task 1: Helper de cabecera secreta (`webhook-auth.ts`)

**Files:**
- Create: `lib/reclamos/webhook-auth.ts`
- Test: `lib/reclamos/webhook-auth.test.ts`

**Interfaces:**
- Consumes: `process.env.N8N_WEBHOOK_SECRET`.
- Produces: `CABECERA_SECRETO: string` (= `'x-mpl-webhook-secret'`) y `cabecerasWebhook(): { ok: true; headers: Record<string, string> } | { ok: false; error: string }`. Tasks 2 y 3 los importan con estos nombres exactos.

- [ ] **Step 1: Escribir los tests que fallan**

```ts
// lib/reclamos/webhook-auth.test.ts
import { describe, it, expect, vi, afterEach } from 'vitest'
import { cabecerasWebhook, CABECERA_SECRETO } from './webhook-auth'

afterEach(() => vi.unstubAllEnvs())

describe('cabecerasWebhook', () => {
  it('devuelve la cabecera cuando el secreto está configurado', () => {
    vi.stubEnv('N8N_WEBHOOK_SECRET', 'secreto-de-prueba')
    expect(cabecerasWebhook()).toEqual({
      ok: true,
      headers: { [CABECERA_SECRETO]: 'secreto-de-prueba' },
    })
  })

  it('falla con mensaje claro cuando falta el secreto', () => {
    vi.stubEnv('N8N_WEBHOOK_SECRET', '')
    expect(cabecerasWebhook()).toEqual({
      ok: false,
      error: 'Configuración faltante: N8N_WEBHOOK_SECRET',
    })
  })
})
```

- [ ] **Step 2: Correr los tests y verificar que fallan**

Run: `npx vitest run lib/reclamos/webhook-auth.test.ts`
Expected: FAIL — no existe `./webhook-auth`.

- [ ] **Step 3: Implementación mínima**

```ts
// lib/reclamos/webhook-auth.ts
import 'server-only'

/** Nombre de la cabecera que n8n valida con su credencial Header Auth. */
export const CABECERA_SECRETO = 'x-mpl-webhook-secret'

/**
 * Cabecera de autenticación de los webhooks n8n. El secreto vive en
 * N8N_WEBHOOK_SECRET (Vercel + .env.local) y en la credencial Header Auth de
 * n8n; ver docs/superpowers/specs/2026-08-06-webhooks-n8n-auth-dedup-design.md.
 */
export function cabecerasWebhook():
  | { ok: true; headers: Record<string, string> }
  | { ok: false; error: string } {
  const secreto = process.env.N8N_WEBHOOK_SECRET
  if (!secreto) return { ok: false, error: 'Configuración faltante: N8N_WEBHOOK_SECRET' }
  return { ok: true, headers: { [CABECERA_SECRETO]: secreto } }
}
```

Nota: el import de `'server-only'` está stubbeado en vitest (`vitest.config.ts` lo alias a `test/server-only-stub.ts`) — no rompe los tests.

- [ ] **Step 4: Correr los tests y verificar que pasan**

Run: `npx vitest run lib/reclamos/webhook-auth.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add lib/reclamos/webhook-auth.ts lib/reclamos/webhook-auth.test.ts
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "feat(reclamos): helper de cabecera secreta para los webhooks n8n"
```

---

### Task 2: `reclamo_id` en el FormData y cabecera en el envío a Salesforce

**Files:**
- Modify: `lib/reclamos/sync-sf.ts` (interfaz `PayloadReclamoSF` líneas 15-21, `construirFormData` líneas 33-46, `enviarReclamoASalesforce` líneas 55-112)
- Test: `lib/reclamos/sync-sf.test.ts`

**Interfaces:**
- Consumes: `cabecerasWebhook()` de Task 1.
- Produces: `PayloadReclamoSF` gana el campo `reclamo_id: string`; el multipart gana el campo `reclamo_id`. El flujo n8n (Task 6) lo leerá como `$json.body.reclamo_id`.

- [ ] **Step 1: Extender los tests (fallan)**

En `lib/reclamos/sync-sf.test.ts`, agregar `reclamo_id` al `PAYLOAD` y un test nuevo:

```ts
const PAYLOAD = {
  identidad: '0801-1990-12345',
  iddetalle: 'a0X000000000001',
  Diagnostico: 'Rinitis',
  total: 1500.5,
  dependienteid: '',
  reclamo_id: 'b7e6a1c2-0000-4000-8000-000000000001',
}
```

```ts
  it('incluye reclamo_id, la llave de dedup del flujo', () => {
    const fd = construirFormData(PAYLOAD, [])
    expect(fd.get('reclamo_id')).toBe('b7e6a1c2-0000-4000-8000-000000000001')
  })
```

- [ ] **Step 2: Correr los tests y verificar que fallan**

Run: `npx vitest run lib/reclamos/sync-sf.test.ts`
Expected: FAIL — TypeScript rechaza `reclamo_id` en el payload (y/o `fd.get('reclamo_id')` es null).

- [ ] **Step 3: Implementar en `sync-sf.ts`**

1. Interfaz — agregar el campo al final de `PayloadReclamoSF`:

```ts
export interface PayloadReclamoSF {
  identidad: string
  iddetalle: string
  Diagnostico: string
  total: number
  dependienteid: string
  reclamo_id: string
}
```

2. `construirFormData` — después de la línea del `dependienteid` condicional:

```ts
  fd.append('reclamo_id', payload.reclamo_id)
```

3. `enviarReclamoASalesforce` — importar el helper y cortar temprano si falta el secreto (junto al chequeo de URL existente):

```ts
import { cabecerasWebhook } from './webhook-auth'
```

```ts
  const url = process.env.RECLAMO_GM_WEBHOOK_URL
  if (!url) return { ok: false, error: 'Configuración faltante: RECLAMO_GM_WEBHOOK_URL' }
  const auth = cabecerasWebhook()
  if (!auth.ok) return auth
```

4. Pasar el id al payload (en la llamada a `construirFormData`):

```ts
      dependienteid: datos.dependiente_id ?? '',
      reclamo_id: reclamoId,
```

5. Mandar la cabecera en el fetch (línea 97). **No** agregar `Content-Type`: con `FormData`, fetch pone solo el boundary del multipart:

```ts
    const res = await fetch(url, {
      method: 'POST',
      body: fd,
      headers: auth.headers,
      signal: controller.signal,
      cache: 'no-store',
    })
```

- [ ] **Step 4: Correr TODOS los tests y verificar que pasan**

Run: `npx vitest run`
Expected: PASS completo (los 21 previos + los nuevos).

- [ ] **Step 5: Commit**

```bash
git add lib/reclamos/sync-sf.ts lib/reclamos/sync-sf.test.ts
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "feat(reclamos): mandar cabecera secreta y reclamo_id al webhook de Salesforce"
```

---

### Task 3: Cabecera en la consulta de pólizas + `.env.local.example`

**Files:**
- Modify: `lib/reclamos/polizas.ts` (función `buscarPolizas`, líneas 85-101)
- Modify: `.env.local.example`
- Test: `lib/reclamos/polizas.test.ts`

**Interfaces:**
- Consumes: `cabecerasWebhook()` y `CABECERA_SECRETO` de Task 1.
- Produces: nada nuevo hacia otras tasks; `buscarPolizas` conserva su firma.

- [ ] **Step 1: Escribir los tests que fallan**

Agregar a `lib/reclamos/polizas.test.ts` (nuevo `describe`; importar también `buscarPolizas`, `vi` y `afterEach`):

```ts
import { describe, it, expect, vi, afterEach } from 'vitest'
import { normalizarReclamosSF, buscarPolizas } from './polizas'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('buscarPolizas — autenticación del webhook', () => {
  it('manda la cabecera secreta al servicio de pólizas', async () => {
    vi.stubEnv('CONSULTAR_POLIZAS_URL', 'https://n8n.example/webhook/consultar-polizas')
    vi.stubEnv('N8N_WEBHOOK_SECRET', 'secreto-de-prueba')
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => [] })
    vi.stubGlobal('fetch', fetchMock)

    const r = await buscarPolizas('0801-1990-12345')
    expect(r).toEqual({ ok: true, polizas: [] })
    const [, init] = fetchMock.mock.calls[0]
    expect(init.headers['x-mpl-webhook-secret']).toBe('secreto-de-prueba')
    expect(init.headers['Content-Type']).toBe('application/json')
  })

  it('no llama al servicio si falta el secreto', async () => {
    vi.stubEnv('CONSULTAR_POLIZAS_URL', 'https://n8n.example/webhook/consultar-polizas')
    vi.stubEnv('N8N_WEBHOOK_SECRET', '')
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const r = await buscarPolizas('0801-1990-12345')
    expect(r).toEqual({ ok: false, error: 'Configuración faltante: N8N_WEBHOOK_SECRET' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
```

- [ ] **Step 2: Correr los tests y verificar que fallan**

Run: `npx vitest run lib/reclamos/polizas.test.ts`
Expected: FAIL — la cabecera no se manda y el caso sin secreto devuelve `{ ok: true, ... }`.

- [ ] **Step 3: Implementar en `polizas.ts`**

1. Importar el helper:

```ts
import { cabecerasWebhook } from './webhook-auth'
```

2. En `buscarPolizas`, después del chequeo de `CONSULTAR_POLIZAS_URL` (línea 87):

```ts
  const auth = cabecerasWebhook()
  if (!auth.ok) return auth
```

3. Fusionar la cabecera en el fetch (línea 97):

```ts
      headers: { 'Content-Type': 'application/json', ...auth.headers },
```

- [ ] **Step 4: Correr TODOS los tests y verificar que pasan**

Run: `npx vitest run`
Expected: PASS completo.

- [ ] **Step 5: Documentar la variable en `.env.local.example`**

Después de la línea `RECLAMO_GM_WEBHOOK_URL=`, agregar:

```bash
# Secreto compartido con n8n para autenticar los dos webhooks (cabecera x-mpl-webhook-secret).
# El mismo valor vive en la credencial "Webhook Portal MPL" de n8n.
N8N_WEBHOOK_SECRET=
```

- [ ] **Step 6: Commit**

```bash
git add lib/reclamos/polizas.ts lib/reclamos/polizas.test.ts .env.local.example
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "feat(reclamos): autenticar la consulta de polizas con la cabecera secreta"
```

---

### Task 4: Secreto, verificación en worktree limpio y PR

**Files:**
- Modify: `.env.local` (local, no versionado)
- Ninguún archivo versionado nuevo.

**Interfaces:**
- Consumes: rama con Tasks 1-3 commiteadas.
- Produces: el valor del secreto (en `.env.local` y en manos del usuario para Vercel); PR abierto. Tasks 5 y 7 usan el mismo secreto.

- [ ] **Step 1: Generar el secreto**

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Guardar el valor: va a `.env.local` (Step 2), a Vercel (Step 5, humano) y a la credencial n8n (Task 5).

- [ ] **Step 2: Agregar `N8N_WEBHOOK_SECRET=<valor>` a `.env.local`** (crear desde `.env.local.example` si no existe).

- [ ] **Step 3: Verificar build en worktree limpio**

```bash
git worktree add --detach ../pa-verify HEAD
cd ../pa-verify && npm ci && npm run build
cd - && git worktree remove ../pa-verify --force
```

Expected: build exit 0. Si falla, arreglar ANTES de abrir el PR.

- [ ] **Step 4: Push y PR**

```bash
gh auth switch --user soportetecnicompl
git push -u origin feature/webhooks-n8n-auth-dedup
gh pr create --title "Autenticar webhooks n8n y dedup de reclamos" --body "(resumen del spec; follow-ups: apagar mini-portal legado)"
```

El cuerpo del PR debe avisar: **no mergear hasta que `N8N_WEBHOOK_SECRET` esté en Vercel** (Production + Preview).

- [ ] **Step 5 (HUMANO): Cargar `N8N_WEBHOOK_SECRET` en Vercel** — dashboard → proyecto → Settings → Environment Variables → Production y Preview. Confirmar antes de seguir.

- [ ] **Step 6 (HUMANO): Revisar y mergear el PR.** El deploy de producción sale con la cabecera activa del lado portal; n8n aún no la exige — sin impacto.

---

### Task 5: n8n — Data Table `reclamos_sf` y credencial Header Auth

**Files:** ninguno (todo vía MCP `n8n-mcp`).

**Interfaces:**
- Consumes: el secreto de Task 4.
- Produces: `TABLE_ID` de la Data Table `reclamos_sf` (columnas `reclamo_id` string, `case_number` string) y `CRED_ID` de la credencial `Webhook Portal MPL` (tipo `httpHeaderAuth`). Tasks 6-7 los referencian.

- [ ] **Step 1: Crear la Data Table**

```js
n8n_manage_datatable({
  action: 'createTable',
  name: 'reclamos_sf',
  columns: [
    { name: 'reclamo_id', type: 'string' },
    { name: 'case_number', type: 'string' },
  ],
})
```

Anotar el `TABLE_ID` devuelto.

- [ ] **Step 2: Confirmar el esquema de la credencial**

```js
n8n_manage_credentials({ action: 'getSchema', type: 'httpHeaderAuth' })
```

Expected: campos `name` y `value`.

- [ ] **Step 3: Crear la credencial con el secreto de Task 4**

```js
n8n_manage_credentials({
  action: 'create',
  name: 'Webhook Portal MPL',
  type: 'httpHeaderAuth',
  data: { name: 'x-mpl-webhook-secret', value: '<SECRETO>' },
})
```

Anotar el `CRED_ID` devuelto.

- [ ] **Step 4: Sembrar la fila de prueba de dedup** (se usa en Tasks 6-7 para probar sin tocar Salesforce):

```js
n8n_manage_datatable({
  action: 'insertRows',
  tableId: '<TABLE_ID>',
  data: [{ reclamo_id: 'PRUEBA-DEDUP-NO-BORRAR', case_number: 'CASO-PRUEBA-000' }],
})
```

---

### Task 6: n8n — nodos de dedup en el flujo de reclamos

**Files:** ninguno (flujo `BIKJ1yQQYQpWnIbK9DYd1` vía MCP).

**Interfaces:**
- Consumes: `TABLE_ID` (Task 5); el campo `reclamo_id` del multipart (Task 2), accesible como `$json.body.reclamo_id` en el ítem del Webhook.
- Produces: respuesta `{ case_number, status: 'duplicado' }` para reintentos; fila nueva `reclamo_id → case_number` tras cada creación exitosa.

Topología a construir (los nombres son exactos; generar UUID v4 para cada `id` de nodo):

```
Webhook ──> ¿No Enviado Antes? (rowNotExists) ──> Buscar Poliza Detalle1   (reemplaza la conexión directa Webhook→Buscar)
   └──────> ¿Ya Enviado? (rowExists) ──> Obtener Case Guardado (get) ──> IF ¿Case Guardado? ──true──> Responder Duplicado
Datos del Reclamo ──> IF ¿Trae reclamo_id? ──true──> Guardar Dedup (insert)   (rama paralela a Restaurar Archivos Adjuntos)
```

Claves del diseño (no negociables):
- `rowNotExists`/`rowExists` **filtran el ítem original del Webhook** (binarios y pairedItem intactos): las referencias `$('Webhook').item...` de los nodos existentes siguen funcionando. NO usar `get` + `alwaysOutputData` en el camino principal: un ítem vacío rompe el rastreo de paired items.
- La condición usa `{{ $json.body.reclamo_id || 'sin-id' }}`: si el campo no viene (llamada vieja/manual), `'sin-id'` nunca está en la tabla → sigue el flujo normal.
- Fail-open: `onError: "continueRegularOutput"` en los tres nodos Data Table del camino de lectura y en `Guardar Dedup`. Si la tabla falla, `IF ¿Case Guardado?` corta la rama de duplicado (case_number vacío) y el flujo crea el Case como hoy.

- [ ] **Step 1: Agregar los nodos de chequeo (una sola llamada `n8n_update_partial_workflow`)**

Operaciones (config resumida; validar la forma exacta del parámetro `filters` con `validate_node` sobre `nodes-base.dataTable` antes de aplicar, ajustando forma sin cambiar semántica):

```js
n8n_update_partial_workflow({
  id: 'BIKJ1yQQYQpWnIbK9DYd1',
  intent: 'Agregar chequeo de dedup por reclamo_id antes de crear el Case',
  operations: [
    { type: 'addNode', node: {
        id: '<uuid4>', name: '¿No Enviado Antes?', type: 'n8n-nodes-base.dataTable', typeVersion: 1.1,
        position: [-1280, 608], onError: 'continueRegularOutput',
        parameters: {
          resource: 'row', operation: 'rowNotExists',
          dataTableId: { __rl: true, mode: 'id', value: '<TABLE_ID>' },
          filters: { conditions: [{ keyName: 'reclamo_id', condition: 'eq', keyValue: "={{ $json.body.reclamo_id || 'sin-id' }}" }] },
        } } },
    { type: 'addNode', node: {
        id: '<uuid4>', name: '¿Ya Enviado?', type: 'n8n-nodes-base.dataTable', typeVersion: 1.1,
        position: [-1280, 896], onError: 'continueRegularOutput',
        parameters: {
          resource: 'row', operation: 'rowExists',
          dataTableId: { __rl: true, mode: 'id', value: '<TABLE_ID>' },
          filters: { conditions: [{ keyName: 'reclamo_id', condition: 'eq', keyValue: "={{ $json.body.reclamo_id || 'sin-id' }}" }] },
        } } },
    { type: 'addNode', node: {
        id: '<uuid4>', name: 'Obtener Case Guardado', type: 'n8n-nodes-base.dataTable', typeVersion: 1.1,
        position: [-1104, 896], onError: 'continueRegularOutput',
        parameters: {
          resource: 'row', operation: 'get',
          dataTableId: { __rl: true, mode: 'id', value: '<TABLE_ID>' },
          filters: { conditions: [{ keyName: 'reclamo_id', condition: 'eq', keyValue: "={{ $json.body.reclamo_id || 'sin-id' }}" }] },
        } } },
    { type: 'addNode', node: {
        id: '<uuid4>', name: 'IF ¿Case Guardado?', type: 'n8n-nodes-base.if', typeVersion: 2.2,
        position: [-928, 896],
        parameters: { conditions: {
          options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
          combinator: 'and',
          conditions: [{ leftValue: '={{ $json.case_number }}', rightValue: '', operator: { type: 'string', operation: 'notEmpty', singleValue: true } }],
        } } } },
    { type: 'addNode', node: {
        id: '<uuid4>', name: 'Responder Duplicado', type: 'n8n-nodes-base.respondToWebhook', typeVersion: 1,
        position: [-752, 896],
        parameters: { respondWith: 'json',
          responseBody: "={{ JSON.stringify({ case_number: $json.case_number, status: 'duplicado' }) }}", options: {} } } },
    { type: 'rewireConnection', from: 'Webhook', to: 'Buscar Poliza Detalle1', newTo: '¿No Enviado Antes?' },
    { type: 'addConnection', from: '¿No Enviado Antes?', to: 'Buscar Poliza Detalle1' },
    { type: 'addConnection', from: 'Webhook', to: '¿Ya Enviado?' },
    { type: 'addConnection', from: '¿Ya Enviado?', to: 'Obtener Case Guardado' },
    { type: 'addConnection', from: 'Obtener Case Guardado', to: 'IF ¿Case Guardado?' },
    { type: 'addConnection', from: 'IF ¿Case Guardado?', to: 'Responder Duplicado', branch: 'true' },
  ],
})
```

- [ ] **Step 2: Agregar el guardado post-creación (segunda llamada)**

```js
n8n_update_partial_workflow({
  id: 'BIKJ1yQQYQpWnIbK9DYd1',
  intent: 'Guardar reclamo_id → case_number tras crear el Case',
  operations: [
    { type: 'addNode', node: {
        id: '<uuid4>', name: 'IF ¿Trae reclamo_id?', type: 'n8n-nodes-base.if', typeVersion: 2.2,
        position: [-272, 400],
        parameters: { conditions: {
          options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
          combinator: 'and',
          conditions: [{ leftValue: "={{ $('Webhook').item.json.body.reclamo_id }}", rightValue: '', operator: { type: 'string', operation: 'notEmpty', singleValue: true } }],
        } } } },
    { type: 'addNode', node: {
        id: '<uuid4>', name: 'Guardar Dedup', type: 'n8n-nodes-base.dataTable', typeVersion: 1.1,
        position: [-48, 400], onError: 'continueRegularOutput',
        parameters: {
          resource: 'row', operation: 'insert',
          dataTableId: { __rl: true, mode: 'id', value: '<TABLE_ID>' },
          columns: { mappingMode: 'defineBelow', value: {
            reclamo_id: "={{ $('Webhook').item.json.body.reclamo_id }}",
            case_number: '={{ $json.CaseNumber }}',
          }, matchingColumns: [], schema: [] },
        } } },
    { type: 'addConnection', from: 'Datos del Reclamo', to: 'IF ¿Trae reclamo_id?' },
    { type: 'addConnection', from: 'IF ¿Trae reclamo_id?', to: 'Guardar Dedup', branch: 'true' },
  ],
})
```

Nota: `Datos del Reclamo` es un `get` del Case recién creado — su salida trae `CaseNumber`. La conexión existente `Datos del Reclamo → Restaurar Archivos Adjuntos` NO se toca (la rama nueva es paralela).

- [ ] **Step 3: Validar el flujo**

```js
n8n_validate_workflow({ id: 'BIKJ1yQQYQpWnIbK9DYd1' })
```

Expected: sin errores (consultar `n8n-validation-expert` si hay warnings; los de "expresión no resuelta" sobre `$('Webhook')` en nodos no conectados directamente son falsos positivos conocidos).

- [ ] **Step 4: Publicar y verificar**

```js
n8n_update_partial_workflow({ id: 'BIKJ1yQQYQpWnIbK9DYd1', operations: [{ type: 'activateWorkflow' }] })
n8n_get_workflow({ id: 'BIKJ1yQQYQpWnIbK9DYd1', mode: 'active' })
```

Expected: el grafo publicado incluye los 7 nodos nuevos.

- [ ] **Step 5: Prueba manual segura del camino duplicado** (el webhook aún es público; NO toca Salesforce):

```bash
curl -s -X POST https://n8n.mplasesores.com/webhook/reclamo-gastos-medicos -F reclamo_id=PRUEBA-DEDUP-NO-BORRAR
```

Expected: `{"case_number":"CASO-PRUEBA-000","status":"duplicado"}`. Verificar en `n8n_executions` que NO se ejecutó `Crear Reclamo Final`.

---

### Task 7: n8n — exigir la cabecera en ambos webhooks (solo tras el deploy del portal)

**Files:** ninguno (flujos `BIKJ1yQQYQpWnIbK9DYd1` y `8rYnGI07hUpsROLNFdZsP` vía MCP).

**PRECONDICIÓN:** Task 4 Steps 5-6 confirmados (variable en Vercel + PR mergeado + deploy de producción sirviendo el build nuevo). Si no, el portal en producción quedaría recibiendo 403.

**Interfaces:**
- Consumes: `CRED_ID` (Task 5).
- Produces: ambos webhooks responden 403 sin la cabecera.

- [ ] **Step 1: Activar Header Auth en el flujo de reclamos**

```js
n8n_update_partial_workflow({
  id: 'BIKJ1yQQYQpWnIbK9DYd1',
  intent: 'Exigir cabecera secreta en el webhook de reclamos',
  operations: [{ type: 'updateNode', nodeName: 'Webhook', updates: {
    'parameters.authentication': 'headerAuth',
    'credentials.httpHeaderAuth': { id: '<CRED_ID>', name: 'Webhook Portal MPL' },
  } }],
})
```

Luego publicar (`activateWorkflow`) y verificar con `mode: 'active'`.

- [ ] **Step 2: Activar Header Auth en el flujo de pólizas**

Igual que Step 1 pero `id: '8rYnGI07hUpsROLNFdZsP'` y `nodeName: 'Webhook Landing'`.

- [ ] **Step 3: Verificar el rechazo (sin cabecera → 403)**

```bash
curl -s -o /dev/null -w "%{http_code}" -X POST https://n8n.mplasesores.com/webhook/reclamo-gastos-medicos -F reclamo_id=x
curl -s -o /dev/null -w "%{http_code}" -X POST https://webhook.mplasesores.com/webhook/consultar-polizas -H "Content-Type: application/json" -d '{"identidad":"0000-0000-00000"}'
```

Expected: `403` en ambos. Esto también confirma que `webhook.mplasesores.com` y `n8n.mplasesores.com` sirven la misma instancia (supuesto del spec) — si el segundo NO da 403, DETENERSE e investigar antes de seguir.

- [ ] **Step 4: Verificar la aceptación (con cabecera, sin tocar Salesforce)**

```bash
curl -s -X POST https://n8n.mplasesores.com/webhook/reclamo-gastos-medicos -H "x-mpl-webhook-secret: <SECRETO>" -F reclamo_id=PRUEBA-DEDUP-NO-BORRAR
```

Expected: `{"case_number":"CASO-PRUEBA-000","status":"duplicado"}`.

- [ ] **Step 5: Verificar el portal en producción** — buscar pólizas por identidad en https://portal-apps-mpl.vercel.app (portal de Reclamos → nuevo reclamo → paso de póliza). Expected: resultados normales, sin error 403.

---

### Task 8: Verificación E2E y limpieza

**PRECONDICIÓN:** Task 7 completa.

- [ ] **Step 1 (HUMANO): E2E real** — crear un reclamo con adjunto desde el portal en producción. Expected: sincroniza y muestra `case_number`.

- [ ] **Step 2: Confirmar la fila de dedup del E2E**

```js
n8n_manage_datatable({ action: 'getRows', tableId: '<TABLE_ID>', limit: 10 })
```

Expected: fila con el `reclamo_id` (UUID) del reclamo del Step 1 y su `case_number`.

- [ ] **Step 3: Borrar la fila sembrada de prueba**

```js
n8n_manage_datatable({ action: 'deleteRows', tableId: '<TABLE_ID>',
  filter: { filters: [{ columnName: 'reclamo_id', condition: 'eq', value: 'PRUEBA-DEDUP-NO-BORRAR' }] } })
```

- [ ] **Step 4: Anotar los datos de prueba pendientes de limpiar** (el Case real del E2E en Salesforce/Drive y el reclamo en el portal) en el follow-up ya existente del PR #3.
