# «Contrato firmado» derivado de la firma del contrato — Plan de implementación

> **Para agentes:** SUB-HABILIDAD REQUERIDA: superpowers:subagent-driven-development (recomendada) o superpowers:executing-plans. Los pasos usan casillas `- [ ]`.

**Meta:** que el paso «Contrato firmado» del onboarding de RRHH se cumpla solo cuando el contrato vigente de la persona tiene su documento firmado, y que diga qué falta.

**Arquitectura:** `contrato_firmado` entra en las claves derivadas del motor puro (`lib/rrhh/procesos.ts`); `getRealidad` lee SOLO el estado del contrato vigente y su documento; el detalle del proceso enlaza a la pestaña «Contrato» de la ficha; una migración cambia la plantilla del paso a `derivada`.

**Tecnología:** Next.js 16, Supabase (PostgREST), vitest, Tailwind.

**Spec:** `docs/superpowers/specs/2026-12-21-contrato-firmado-derivado-design.md`

## Restricciones globales

- El motor (`procesos.ts`) es puro: sin I/O. Una clave derivada nueva exige su fila en `COMPROBACIONES` y en `TEXTO_COMPROBACION` (son `Record` completos: si falta, no compila).
- «El avance no se declara, se deriva»: `completada` de una tarea derivada sigue en `false` (lo exige un CHECK).
- Privacidad: al motor solo llega el ESTADO (`'sin_contrato' | 'sin_documento' | 'sin_firmar' | 'firmado'`), nunca salario, términos ni cuerpo. Las lecturas piden columnas explícitas (nunca `*`).
- Un error de lectura LANZA; nunca se traduce a «sin contrato» (mismo criterio que la ficha).
- Escrituras y lecturas con ámbito: usar el mismo cliente con ámbito que ya usa `leerRealidad`.
- Texto nuevo en español, tratamiento de «tú», sin voseo. Controles táctiles de 44 px (`min-h-11 md:min-h-0`).
- Archivos con CRLF: conservar los finales de línea al editar.
- Orden de despliegue: **primero el código, después la migración** (el código viejo no conoce una derivada nueva).
- Commits: `git -c user.name=soportetecnico -c user.email=soportetecnico@mpl.hn commit`, terminando con `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

- Contrato con `vigente = false` solamente (terminado): cuenta como `'sin_contrato'`, no como firmado.
- Documento `estado = 'enviado'` → `'sin_firmar'`; `'firmado'` → `'firmado'`; contrato vigente sin fila de documento → `'sin_documento'`.
- Error de red/PostgREST al leer contrato o documento: `getRealidad` lanza.
- Persona fuera del ámbito: `'sin_contrato'` y NO se consulta el contrato.
- El enlace «Ir a su contrato» no aparece a quien no ve compensación (la pestaña no existe para esa persona) ni con el proceso cerrado.

---

### Task 1: Motor — `contrato_firmado` como clave derivada

**Files:**
- Modify: `lib/rrhh/procesos.ts` (`CLAVES_DERIVADAS`, `Realidad`, `COMPROBACIONES`, `TEXTO_COMPROBACION`)
- Modify (fixtures): `lib/rrhh/procesos.test.ts`, `lib/rrhh/procesos-actions.test.ts`, `lib/rrhh/procesos-fecha-aviso.test.ts` — todo objeto `Realidad` literal gana `contrato: 'sin_contrato'`
- Test: `lib/rrhh/procesos.test.ts`, `lib/rrhh/plantilla-proceso.test.ts` (si existe; si no, el test de `validarTareaPlantilla` donde ya viva)

**Interfaces:**
- Produces: `export type EstadoContrato = 'sin_contrato' | 'sin_documento' | 'sin_firmar' | 'firmado'`; `Realidad.contrato: EstadoContrato`; `'contrato_firmado'` en `CLAVES_DERIVADAS`.

- [ ] **Step 1: pruebas que fallan.** En `procesos.test.ts`, una tarea `{ clase: 'derivada', clave: 'contrato_firmado', carril: 'rrhh' }` resuelta con `resolverTareas` da: `estado 'completada'` solo con `contrato: 'firmado'`; `'pendiente'` con los otros tres; y `comprobacion` exacta por estado: «Falta registrar el contrato», «Falta generar el documento del contrato», «Falta que la persona lo firme», «Contrato firmado». Además: `faltanPorCarril` cuenta ese paso en RRHH mientras no esté `'firmado'`. En el test de `validarTareaPlantilla`: una entrada derivada con clave `contrato_firmado` y carril `rrhh` es válida.
- [ ] **Step 2: ver que fallan** — `npx vitest run lib/rrhh/procesos.test.ts` (no compila / falla).
- [ ] **Step 3: implementar** en `procesos.ts` el tipo, el campo, la clave y las dos filas de los `Record`. Cumplido = `r.contrato === 'firmado'`.
- [ ] **Step 4: pasan** — `npx vitest run lib/rrhh` (solo las fallas de siempre: `contratos-documento-server` ×1, `edicion-actions` ×1, `edicion` ×3) y `npx tsc --noEmit -p .` limpio.
- [ ] **Step 5: commit** `feat(rrhh): contrato_firmado es un paso derivado del motor`.

### Task 2: Lectura — `getRealidad` trae el estado del contrato

**Files:**
- Modify: `lib/rrhh/procesos-server.ts` (`leerRealidad`)
- Test: `lib/rrhh/procesos-actions.test.ts` (bloque nuevo `describe('getRealidad.contrato')`, igual de forma que el de `expedienteCompleto`)

**Interfaces:**
- Consumes: `EstadoContrato` (Task 1); tablas `rrhh_contratos (id, employee_id, vigente)` y `rrhh_contratos_documento (contrato_id unique, estado in ('enviado','firmado'))`.
- Produces: `getRealidad(...).contrato: EstadoContrato`.

- [ ] **Step 1: pruebas que fallan**, con el doble de lecturas existente (`doble.lecturas.set(tabla, { data, error })`): vigente + documento `firmado` → `'firmado'`; vigente + `enviado` → `'sin_firmar'`; vigente sin documento → `'sin_documento'`; sin contratos → `'sin_contrato'`; solo contratos con `vigente: false` → `'sin_contrato'`; persona fuera del ámbito (`employees` vacío) → `'sin_contrato'` Y la tabla `rrhh_contratos` no se lee; error en `rrhh_contratos` o en `rrhh_contratos_documento` → la promesa rechaza.
- [ ] **Step 2: ver que fallan.**
- [ ] **Step 3: implementar.** Después de comprobar a la persona, leer `rrhh_contratos` (`id`, filtro `employee_id` y `vigente = true`, con el cliente con ámbito de la tabla, siguiendo el registro de `lib/empresas/tablas.ts`) y, si hay uno, `rrhh_contratos_documento` (`estado`, filtro `contrato_id`). Dos consultas en serie son aceptables; el segundo paso solo corre si hay contrato. Columnas explícitas, nunca `*`. Mapear al `EstadoContrato`.
- [ ] **Step 4: pasan** las pruebas de `lib/rrhh`; `tsc` limpio; eslint limpio en los archivos tocados.
- [ ] **Step 5: commit** `feat(rrhh): getRealidad lee el estado del contrato vigente`.

### Task 3: Pantalla — «Ir a su contrato»

**Files:**
- Modify: `components/rrhh/proceso-detalle-view.tsx` (componente `Tarea`; nueva prop `puedeVerContrato: boolean`)
- Modify: `app/portales/rrhh/procesos/[id]/page.tsx` (`puedeVerContrato={perms.canSeeCompensation}`)
- Modify: `components/rrhh/ficha-view.tsx` y `app/portales/rrhh/colaboradores/[id]/page.tsx` (la ficha acepta `?pestania=contrato` como pestaña inicial; valor inválido o pestaña que la persona no ve → `'datos'`)
- Test: `components/rrhh/proceso-detalle-view.test.tsx` (nuevo o existente), prueba de la validación de la pestaña inicial en `lib/rrhh/pestanias-ficha.test.ts`

**Interfaces:**
- Produces: `pestaniaInicial(valor: string | undefined, visibles: Pestania[]): Pestania` en `lib/rrhh/pestanias-ficha.ts` (pura).

- [ ] **Step 1: pruebas que fallan.** `pestaniaInicial('contrato', ['datos','contrato'])` → `'contrato'`; `('contrato', ['datos'])` → `'datos'`; `('xyz', …)` y `undefined` → `'datos'`. En la vista: una tarea derivada `contrato_firmado` con `estado !== 'completada'`, `puedeVerContrato` y proceso abierto muestra el enlace «Ir a su contrato» con `href="/portales/rrhh/colaboradores/<employeeId>?pestania=contrato"`; no lo muestra sin `puedeVerContrato`, con el proceso cerrado, ni con la tarea completada.
- [ ] **Step 2: ver que fallan.**
- [ ] **Step 3: implementar** la función pura, el estado inicial de `ficha-view` (`useState(pestaniaInicial(...))` con la prop `pestaniaInicial`), el paso de `searchParams` en la página de la ficha, y el enlace en `Tarea` (mismo estilo y tamaño táctil que los demás enlaces de la tarjeta).
- [ ] **Step 4: pasan** pruebas de `components/rrhh` y `lib/rrhh`; `tsc` y eslint limpios.
- [ ] **Step 5: commit** `feat(rrhh): enlace del paso de contrato a la pestaña Contrato de la ficha`.

### Task 4: Migración, verificador y reverso

**Files:**
- Create: `supabase/migrations/20261222000000_rrhh_onboarding_contrato_derivado.sql`, `supabase/migrations/verificar-20261222-rrhh-onboarding-contrato-derivado.sql`, `supabase/migrations/reverso-20261222-rrhh-onboarding-contrato-derivado.sql`
- Modify: `docs/operacion/migraciones-corridas.md` (fila nueva «sin confirmar», «78 filas» → «79 filas»), `supabase/migrations/verificar-estado-base.sql` (entrada nueva), `ROLLBACK.md` (sección nueva que nombre el reverso), `docs/operacion/firma-configurar-tareas.md` (una línea: «Contrato firmado» ya no es de firma por plantilla)
- Test: `npx vitest run lib/operacion` (registro, rollback y verificador exigen esas piezas)

- [ ] **Step 1:** la migración (idempotente, `begin/commit`) hace `update rrhh_plantilla_tareas set clase = 'derivada', tipo_documento = '', plantilla_firma_id = null, dato_requerido = '' where tipo_proceso = 'onboarding' and clave = 'contrato_firmado'`. Cabecera con el orden de despliegue: **primero el código (Task 1–3 en producción), después esta migración**, y la advertencia de que NO se debe volver a correr `20261216000000_rrhh_onboarding_soportes.sql` después de esta (devolvería el paso a firma/declarativa). Solo afecta a procesos nuevos.
- [ ] **Step 2:** el reverso devuelve el paso a `declarativa` (con `tipo_documento = ''`, `plantilla_firma_id = null`).
- [ ] **Step 3:** el verificador (una sola consulta, filas `OK/FALLA`): `contrato_firmado` es `derivada` del carril `rrhh`; con `tipo_documento = ''` y `plantilla_firma_id is null`; ninguna otra tarea cambió de clase (`alta_ihss` y `alta_rap` siguen `subida`, `expediente_completo` `derivada`, `induccion` `declarativa`).
- [ ] **Step 4:** las filas del acta, del verificador general y de `ROLLBACK.md`.
- [ ] **Step 5: verificar** `npx vitest run lib/operacion`; correr la migración, el verificador y el reverso en una base local desechable (el stack `npm run pruebas:db`; ver sus frenos en las migraciones 0065 y 0067) y comprobar que la migración corre dos veces sin error.
- [ ] **Step 6: commit** `feat(rrhh): migración que deriva «Contrato firmado» de la firma`.

### Cierre

- Prueba en navegador con la base local: proceso con contrato registrado sin documento → «Falta generar el documento…»; generarlo → «Falta que la persona lo firme»; firmar como la persona → «Contrato firmado» y el paso queda completo.
- Revisión final del conjunto y un PR (base `main`).
- Antes de la migración en producción: comprobar que la plantilla de contrato exista para cada empresa (ver «Por verificar» en el spec).
