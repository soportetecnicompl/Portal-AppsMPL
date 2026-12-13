# Evaluaciones 360, parte 2: responder. Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cada persona ve «Mis evaluaciones» del ciclo abierto de su empresa (su autoevaluación, la de su líder y las de su equipo), responde el cuestionario con guardado automático, lo envía, lo revisa en solo lectura y lo edita mientras el ciclo esté abierto.

**Architecture:** Sobre las tablas de la parte 1 (`rrhh_eval_asignaciones`, `rrhh_eval_ciclo_preguntas`, versiones). Una tabla nueva de respuestas. Lógica pura en `lib/rrhh/evaluaciones/respuestas.ts`, lecturas y acciones de servidor propias de quien responde (la titularidad la da SER el evaluador de la asignación, no un permiso), y dos pantallas de autoservicio. Es el molde de la autoevaluación actual (`lib/rrhh/autoevaluacion-actions.ts`, `autoevaluacion-server.ts`): léelo antes de las tareas 3 y 4.

**Tech Stack:** Next.js 16 App Router, Supabase (service role vía `clienteConAmbito`), Vitest, Tailwind con los tokens del portal.

**Spec:** `docs/superpowers/specs/2026-12-11-evaluaciones-360-design.md` (parte 2 de 4). Lo que la parte 1 dejó dicho para esta parte está en `docs/operacion/evaluaciones-360-parte1.md`, sección «Para la parte 2»: es obligatorio leerla. Resultados, firma y retiro de lo viejo son las partes 3 y 4 y NO se tocan aquí.

## Global Constraints

- Nunca push, PR ni merge. Nada contra producción. Las migraciones las corre el dueño a mano con su `verificar-*.sql`, antes del despliegue.
- Un archivo `'use server'` exporta solo funciones `async`. Los componentes cliente solo hacen `import type` de módulos `server-only` (ni constantes ni textos).
- Toda tabla con `empresa_id` se registra en `lib/empresas/tablas.ts` y se consulta con `clienteConAmbito` (nunca `.from()`); cada tabla nueva lleva en la misma migración `enable row level security`, `revoke all … from anon, authenticated`, `grant all … to service_role`, y se declara en `lib/empresas/rls-tablas-nuevas.test.ts` y `tablas.test.ts` (los conteos exactos suben).
- La hora de hoy se calcula con `fechaEnHonduras()`, nunca con `new Date().toISOString()`.
- No se modifican `rrhh_evaluaciones`, `rrhh_evaluacion_respuestas`, `rrhh_competencias` ni los componentes de desempeño actuales.
- Visual: componentes y tokens del portal (`brand-*`, `ink-*`, `success-*`, `Button`); no copiar colores ni degradados de la plataforma de referencia. Español con tuteo, sin emojis en código ni errores.
- Anonimato (del dueño): lo que alguien responde sobre su líder nunca se devuelve con identidad en ninguna lectura del portal, y mientras el ciclo esté abierto nadie (RRHH incluido) ve nada sobre las evaluaciones al líder, ni cuántas hay. La única lectura de esas respuestas en esta parte es la que hace su propio autor, por su propia asignación.
- Commits: `git -c user.name=soportetecnicompl -c user.email=soportetecnico@mpl.hn commit -m "..." -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"`. Los directorios `.superpowers/` son espacio de trabajo ignorado por git: no los añadas con `git add -f`.
- Fallas conocidas del entorno, ignorar: tests que escanean fuente con CRLF (`edicion*.test.ts`, `contratos-documento-server.test.ts`) y ~25 vistas con `localStorage.clear is not a function`.

## Decisiones de la parte 2 (del redactor, no del dueño)

- **Quién responde:** cualquier persona con fila en el padrón (resuelta por el correo de la sesión, como `lib/rrhh/autoevaluacion-actions.ts`: `empresaDelSolicitante` + `ambitoUna`, `miColaboradorId` de `lib/rrhh/guard.ts`), sea cual sea su rol. Solo puede abrir o escribir una asignación cuyo `evaluador_id` es ella. Un administrador no responde por nadie.
- **Una tabla de respuestas** `rrhh_eval_respuestas` con `asignacion_id` (FK `ON DELETE RESTRICT`, ver «Para la parte 2» de la parte 1: borrar una asignación o una persona con respuestas debe fallar, no arrastrarlas). La anonimidad de las respuestas al líder se sostiene por regla de lectura, ya acordada con el dueño (no es criptográfica): ninguna consulta de esta parte devuelve `asignacion_id` ni `evaluador_id` de filas `tipo='lider'` a nadie que no sea su autor, y un test lo fija.
- **Valores:** `valor` entero nulo. Tipo `niveles`: 1..N (N = cantidad de niveles de esa versión). `escala5`: 1..5. `texto`: solo `comentario`. «No cuento con información suficiente» = `sin_info true` con `valor` nulo; solo si la versión lo permite. Un comentario opcional en preguntas de nivel no existe (el comentario es la pregunta tipo `texto`).
- **Guardado automático:** cada elección llama a `guardarRespuesta` (una pregunta); el comentario se guarda al salir del campo o tras una pausa. Mientras la asignación no esté `enviada`, el estado pasa a `en_curso` en el primer guardado. No se guardan respuestas vacías.
- **Enviar:** exige todas las preguntas obligatorias respondidas (`sin_info` cuenta como respondida). Marca `enviada` y `enviada_el`.
- **Editar después de enviar** (ciclo abierto): la pantalla trabaja sobre una copia local; nada cambia hasta «Guardar cambios», que confirma («Vas a reemplazar tus respuestas anteriores») y reemplaza todas las respuestas en un solo upsert. No hay autoguardado en modo edición. La parte 3 añadirá el cierre por firma de las evaluaciones hacia abajo y de las autoevaluaciones: `puedeResponder` ya recibe `firmada` para eso y por ahora siempre es falso.
- **«Mis evaluaciones»** vive en `/portales/rrhh/mis-evaluaciones` (entrada) y `/portales/rrhh/mis-evaluaciones/[asignacionId]` (cuestionario y solo lectura); entrada de menú «Mis evaluaciones» para todos los roles con padrón, junto a «Mi desempeño». Las filas se agrupan en «Tu autoevaluación», «Evalúa a tu líder» y «Evalúa a tu equipo».
- **Altas posteriores y cambios de líder:** al entrar a «Mis evaluaciones», si hay ciclo abierto en la empresa de la persona, se ejecuta la sincronización de asignaciones (solo agrega, idempotente) con una función de servidor sin guard de administrador, extraída de `sincronizarAsignaciones` (la regla de la parte 1 sigue igual: solo ciclos `abierto`, nunca borra). Si la sincronización falla, la pantalla igual muestra lo que ya existe.
- **Ciclo cerrado o con `cierre` vencido:** todo queda en solo lectura (`cicloAbierto` de la parte 1); no se permite guardar ni enviar.
- **Texto de cada pregunta:** al evaluar a otra persona (`lider`, `equipo`) se usa `texto_otro` si no está vacío; si no, `texto`. Las preguntas que se muestran son las copias del ciclo (`rrhh_eval_ciclo_preguntas`) cuyo flag `aplica_*` corresponde al tipo, en el orden de sección y de pregunta de la copia.

## Review Focus

Entradas que el spec implica pero ninguna tarea ejercería sola; cada una tiene su prueba en la tarea indicada:

1. Una persona intenta guardar o enviar una asignación que no es suya, o de otra empresa: rechazado sin escribir (Task 4).
2. Guardar o enviar con el ciclo cerrado, o con el día de cierre ya pasado: rechazado (Task 4).
3. `valor` fuera de rango para la versión (0, 5 en una de 4 niveles, no entero) o `sin_info` en una pregunta que no lo permite o de tipo `texto`; comentario de más de 2000 caracteres (Task 2 y 4).
4. Enviar con una obligatoria sin responder: rechazado y se nombra cuántas faltan (Task 2 y 4).
5. Enviar dos veces seguidas, o doble clic en «Sí, enviar»: la segunda no duplica ni falla de forma confusa (Task 4).
6. Editar una evaluación enviada con una respuesta borrada o cambiada a `sin_info`, y que un fallo a la mitad no deje una mezcla (Task 4).
7. La lectura de «mis respuestas» al líder no devuelve identidad a nadie más, y la lista de «Mis evaluaciones» de otra persona nunca incluye asignaciones ajenas (Task 3).
8. Persona sin correo en el padrón o sin ciclo abierto: pantalla con explicación, sin error (Task 3 y 5).
9. Una versión de pregunta con 4 niveles y otra de la misma pregunta con 5 en ciclos distintos: cada evaluación se valida contra SU copia (Task 2 y 4).

---

## File Structure

- Create `supabase/migrations/20261211000001_evaluaciones360_respuestas.sql` y `supabase/migrations/verificar-20261211b-evaluaciones360-respuestas.sql`.
- Modify `lib/empresas/tablas.ts`, `lib/empresas/tablas.test.ts`, `lib/empresas/rls-tablas-nuevas.test.ts`, `docs/operacion/migraciones-corridas.md`, `supabase/migrations/verificar-estado-base.sql`.
- Create `lib/rrhh/evaluaciones/respuestas.ts` (+ `.test.ts`): tipos y funciones puras.
- Create `lib/rrhh/evaluaciones/mis-evaluaciones-server.ts`, `mis-evaluaciones-actions.ts` (+ tests).
- Modify `lib/rrhh/evaluaciones/ciclos-server.ts` y `ciclos-actions.ts`: extraer la sincronización a una función de servidor reutilizable.
- Create `app/portales/rrhh/mis-evaluaciones/page.tsx` y `app/portales/rrhh/mis-evaluaciones/[asignacionId]/page.tsx`.
- Create `components/rrhh/evaluaciones/mis-evaluaciones-view.tsx`, `cuestionario-view.tsx` (+ tests).
- Modify `lib/rrhh/menu.ts` (+ test), `components/rrhh/sidebar.tsx`/layout solo si el menú lo exige.
- Create `docs/operacion/evaluaciones-360-parte2.md`.

---

### Task 1: Tabla de respuestas

**Files:**
- Create: `supabase/migrations/20261211000001_evaluaciones360_respuestas.sql`, `supabase/migrations/verificar-20261211b-evaluaciones360-respuestas.sql`
- Modify: `lib/empresas/tablas.ts`, `lib/empresas/tablas.test.ts`, `lib/empresas/rls-tablas-nuevas.test.ts`, `supabase/migrations/verificar-estado-base.sql`, `docs/operacion/migraciones-corridas.md`

**Interfaces:**
- Produces: tabla `rrhh_eval_respuestas` (`id uuid pk default gen_random_uuid()`, `empresa_id uuid not null references rrhh_empresas(id) on delete restrict`, `created_at`, `updated_at timestamptz not null default now()`, `asignacion_id uuid not null references rrhh_eval_asignaciones(id) on delete restrict`, `ciclo_pregunta_id uuid not null references rrhh_eval_ciclo_preguntas(id) on delete restrict`, `valor integer`, `sin_info boolean not null default false`, `comentario text not null default ''`); único `(asignacion_id, ciclo_pregunta_id)`; checks: `valor is null or valor between 1 and 6`, `not (sin_info and valor is not null)`, `char_length(comentario) <= 2000`; índices por `empresa_id` y `asignacion_id`. Declarada en `TABLAS_CON_EMPRESA` con identidad `ID`.
- Consumes: moldes de la parte 1: `supabase/migrations/20261211000000_evaluaciones360_banco_ciclos.sql` (estilo, idempotencia con `do $$` y `pg_constraint`) y su verificador.

- [ ] **Step 1: Ajustar los tests de registro (rojo).** En `lib/empresas/tablas.test.ts` un caso «la tabla de respuestas de evaluaciones 360 lleva ámbito»; en `rls-tablas-nuevas.test.ts` declara la tabla nueva con su archivo y sube los conteos exactos de tablas (84→85 y 34→35, o los que correspondan al leer el archivo).
- [ ] **Step 2: Correr** `npx vitest run lib/empresas/tablas.test.ts lib/empresas/rls-tablas-nuevas.test.ts`. Esperado: FALLA.
- [ ] **Step 3: Escribir la migración** (idempotente; las tres sentencias de seguridad; sin default de `empresa_id`; cabecera que explique que `RESTRICT` es deliberado: una asignación o persona con respuestas no se borra) y registrar la tabla en `tablas.ts`.
- [ ] **Step 4: Escribir el verificador** `verificar-20261211b-…sql` con el molde del de la parte 1, y que sus chequeos de definición comparen la definición real (los de la parte 1 eran flojos): `confdeltype = 'r'` de las dos FK, los tres checks por su texto completo, el único por sus columnas. Fila testigo en `verificar-estado-base.sql` y fila `falta` en `migraciones-corridas.md` (corre DESPUÉS de `20261211000000`).
- [ ] **Step 5: Correr** `npx vitest run lib/empresas lib/operacion`. Esperado: PASS.
- [ ] **Step 6: Commit** `feat(evaluaciones): tabla de respuestas`.

---

### Task 2: Dominio puro de las respuestas

**Files:**
- Create: `lib/rrhh/evaluaciones/respuestas.ts`, `lib/rrhh/evaluaciones/respuestas.test.ts`

**Interfaces:**
- Consumes: `TipoEvaluacion`, `TipoRespuesta`, `cicloAbierto` de `lib/rrhh/evaluaciones/dominio.ts` (sin `server-only`; este módulo tampoco lo importa, lo usan componentes cliente).
- Produces:
  - `interface PreguntaDelCuestionario { id: string; seccion: string; seccionOrden: number; orden: number; texto: string; tipo: TipoRespuesta; niveles: string[]; obligatoria: boolean; permiteSinInfo: boolean }` (`id` = id de la copia del ciclo; `texto` ya resuelto según el tipo de evaluación).
  - `interface RespuestaDada { preguntaId: string; valor: number | null; sinInfo: boolean; comentario: string }`
  - `valorMaximo(p: Pick<PreguntaDelCuestionario, 'tipo' | 'niveles'>): number` (niveles → `niveles.length`; escala5 → 5; texto → 0).
  - `validarRespuesta(p: PreguntaDelCuestionario, r: { valor?: unknown; sinInfo?: unknown; comentario?: unknown }): { ok: true; respuesta: { valor: number | null; sinInfo: boolean; comentario: string } } | { ok: false; error: string }`. Reglas: tipo `texto`: `valor` nulo, `sinInfo` falso, comentario recortado, máximo 2000; tipos de nivel: o `sinInfo` verdadero (solo si `permiteSinInfo`, y entonces `valor` nulo) o `valor` entero entre 1 y `valorMaximo(p)`; comentario siempre `''` para tipos de nivel; nunca lanza ante tipos raros.
  - `estaRespondida(p: PreguntaDelCuestionario, r: RespuestaDada | undefined): boolean` (`texto`: comentario no vacío; niveles: `sinInfo` o `valor` no nulo).
  - `progreso(preguntas: readonly PreguntaDelCuestionario[], dadas: readonly RespuestaDada[]): { respondidas: number; total: number; faltanObligatorias: number; porcentaje: number }` (`total` y `respondidas` cuentan solo las obligatorias; `porcentaje` entero 0 a 100; sin obligatorias, `total` es 0 y `porcentaje` es 100).
  - `mensajeDeAnimo(p: { respondidas: number; total: number }): string` con los textos del spec: sin respuestas «Empecemos: elige una opción en cada pregunta»; hasta 25 % «¡Buen comienzo! Cada respuesta cuenta»; hasta 50 % «Vas por buen camino»; menos de 100 % con faltan ≤ 2 «¡Casi listo! Te faltan solo N»; más de 50 % «¡Ya vas por la mitad!»; 100 % «¡Todo respondido! Ya puedes enviar tu evaluación».
  - `hitoAlcanzado(antes: number, despues: number): 25 | 50 | 75 | 100 | null` (porcentajes enteros; el mayor hito cruzado hacia arriba, `null` si no cruzó ninguno).
  - `puedeResponder(a: { estado: 'pendiente' | 'en_curso' | 'enviada' }, c: { estado: 'borrador' | 'abierto' | 'cerrado'; cierre: string }, hoy: string, firmada?: boolean): { ok: true } | { ok: false; motivo: 'ciclo_cerrado' | 'firmada' }` (`firmada` verdadero bloquea; ciclo no abierto o vencido bloquea).
  - `textoDePregunta(p: { texto: string; textoOtro: string }, tipo: TipoEvaluacion): string` (`auto` → `texto`; otros → `textoOtro` si no vacío, si no `texto`).

- [ ] **Step 1: Tests (rojo)** en `respuestas.test.ts`, nombres exactos:
  - `validarRespuesta` acepta un nivel entero dentro de rango y rechaza 0, N+1, 2.5, `'3'` y `null`.
  - `validarRespuesta` usa el máximo de ESA pregunta: 4 es válido con 5 niveles y no con 4 niveles (valida 5 niveles → 5 sí, 4 niveles → 5 no).
  - `validarRespuesta` acepta `sinInfo` solo si la pregunta lo permite y fuerza `valor` nulo; lo rechaza en una pregunta que no lo permite y en tipo `texto`.
  - `validarRespuesta` rechaza `sinInfo` verdadero con `valor` dado.
  - `validarRespuesta` de tipo `texto` recorta el comentario, rechaza más de 2000 caracteres y acepta exactamente 2000.
  - `validarRespuesta` no lanza con `undefined`, objetos y números donde esperaba texto.
  - `estaRespondida` distingue texto vacío o de solo espacios de uno con contenido.
  - `progreso` cuenta solo obligatorias, da `faltanObligatorias` correcto y `porcentaje` 100 cuando no hay obligatorias.
  - `mensajeDeAnimo` devuelve el texto de cada tramo, incluido «Te faltan solo 2» con 2 pendientes y el de «todo respondido» con 100 %.
  - `hitoAlcanzado` devuelve 50 al pasar de 40 a 55, 100 al pasar de 90 a 100, `null` al pasar de 30 a 40 y `null` al bajar.
  - `puedeResponder` rechaza ciclo cerrado, ciclo abierto con `cierre` anterior a `hoy` y `firmada` verdadero; acepta el mismo día del `cierre`.
  - `textoDePregunta` usa `textoOtro` al evaluar a otra persona solo si no está vacío.
- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/evaluaciones/respuestas.test.ts`. Esperado: FALLA.
- [ ] **Step 3: Implementar** las funciones de la sección Interfaces.
- [ ] **Step 4: Correr** el test del Step 2 y `npx tsc --noEmit`. Esperado: PASS (ignora los errores viejos de `.next/types/validator.ts`).
- [ ] **Step 5: Commit** `feat(evaluaciones): dominio puro de las respuestas`.

---

### Task 3: Lecturas de quien responde

**Files:**
- Create: `lib/rrhh/evaluaciones/mis-evaluaciones-server.ts`, `lib/rrhh/evaluaciones/mis-evaluaciones-server.test.ts`
- Modify: `lib/rrhh/evaluaciones/ciclos-server.ts`, `lib/rrhh/evaluaciones/ciclos-actions.ts` (+ sus tests): extraer el núcleo de `sincronizarAsignaciones` a `sincronizarCiclo(ambito: Ambito, cicloId: string): Promise<{ nuevas: number }>` (`server-only`, sin guard de administrador; `ciclos-actions` lo llama tras su guard y su comportamiento y mensajes no cambian)

**Interfaces:**
- Consumes: `PreguntaDelCuestionario`, `RespuestaDada`, `progreso`, `textoDePregunta` (Task 2); `getFilasCiclos`, `getAsignacionesDelCiclo`, `getPreguntasDelCiclo` (parte 1); moldes: `lib/rrhh/autoevaluacion-server.ts` y `lib/rrhh/guard.ts` (`miColaboradorId`).
- Produces (todo `server-only`, tipos exportados desde este módulo):
  - `interface AsignacionMia { id: string; tipo: TipoEvaluacion; estado: 'pendiente' | 'en_curso' | 'enviada'; enviadaEl: string | null; evaluado: { id: string; nombre: string; puesto: string | null }; total: number; respondidas: number }`.
  - `interface MisEvaluaciones { ciclo: { id: string; nombre: string; cierre: string; abierto: boolean } | null; yo: { id: string; nombre: string } | null; asignaciones: AsignacionMia[] }`.
  - `getMisEvaluaciones(email: string): Promise<MisEvaluaciones>`: resuelve a la persona por correo y su empresa (`empresaDelSolicitante` + `ambitoUna`); toma el ciclo `abierto` de su empresa o, si no hay, el cerrado más reciente; si el ciclo está abierto ejecuta `sincronizarCiclo` (si falla, sigue con lo que hay); devuelve solo asignaciones con `evaluador_id` = la persona. Sin fila en el padrón o sin ciclo: `{ ciclo: null, yo: …, asignaciones: [] }`, sin lanzar.
  - `interface CuestionarioDe { asignacion: AsignacionMia; ciclo: { id: string; nombre: string; cierre: string; abierto: boolean }; preguntas: PreguntaDelCuestionario[]; respuestas: RespuestaDada[] }`.
  - `getCuestionario(email: string, asignacionId: string): Promise<CuestionarioDe | null>` (`null` si la asignación no existe, no es de esa persona o es de otra empresa; arma las preguntas desde las copias del ciclo cuyo `aplica_*` corresponde al tipo y desde su versión (texto resuelto con `textoDePregunta`); las respuestas son solo las de esa asignación).

- [ ] **Step 1: Tests (rojo)**, nombres exactos:
  - `getMisEvaluaciones` devuelve solo asignaciones donde la persona es el evaluador, con el conteo de respondidas sobre las obligatorias.
  - `getMisEvaluaciones` no incluye asignaciones de otra persona ni de otra empresa aunque el doble las devuelva.
  - `getMisEvaluaciones` sincroniza solo si el ciclo está abierto, y sigue mostrando lo existente si la sincronización lanza.
  - `getMisEvaluaciones` devuelve `ciclo: null` y lista vacía si no hay ciclo, y no lanza si el correo no está en el padrón.
  - `getMisEvaluaciones` con ciclo cerrado devuelve `abierto: false`.
  - `getCuestionario` devuelve `null` para una asignación ajena y para una inexistente.
  - `getCuestionario` incluye solo las preguntas cuyo flag `aplica_*` corresponde al tipo, ordenadas por sección y orden, con `textoOtro` al evaluar a otra persona.
  - `getCuestionario` valida el rango contra la copia del ciclo (la versión congelada), no contra la versión vigente del banco.
  - las lecturas de respuestas de `tipo='lider'` nunca se piden con `asignacion_id` ni `evaluador_id` en el SELECT hacia pantallas de terceros: test de código fuente que fija que `mis-evaluaciones-server.ts` solo consulta `rrhh_eval_respuestas` filtrando por la `asignacion_id` de una asignación ya comprobada como propia.
  - `sincronizarCiclo` agrega las asignaciones faltantes, no toca las existentes y rechaza un ciclo no abierto (tests de `ciclos-actions` de la parte 1 siguen pasando sin cambios).
- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/evaluaciones`. Esperado: FALLA.
- [ ] **Step 3: Implementar**. La extracción de `sincronizarCiclo` no cambia mensajes ni comportamiento de `sincronizarAsignaciones`.
- [ ] **Step 4: Correr** `npx vitest run lib/rrhh/evaluaciones lib/empresas` y `npx tsc --noEmit`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(evaluaciones): lecturas de quien responde y sincronización reutilizable`.

---

### Task 4: Acciones de quien responde (guardar, enviar, editar)

**Files:**
- Create: `lib/rrhh/evaluaciones/mis-evaluaciones-actions.ts`, `lib/rrhh/evaluaciones/mis-evaluaciones-actions.test.ts`

**Interfaces:**
- Consumes: `validarRespuesta`, `progreso`, `puedeResponder` (Task 2); `getCuestionario` (Task 3); molde de titularidad y de `Resultado`: `lib/rrhh/autoevaluacion-actions.ts`; el ámbito sale de la empresa de la PERSONA (`empresaDelSolicitante` + `ambitoUna`), nunca del payload.
- Produces (`'use server'`, solo funciones `async`, devuelven `{ ok: true, … } | { ok: false, error: string }`; todo payload es `unknown` y se convierte sin lanzar):
  - `guardarRespuesta(asignacionId: string, entrada: unknown): Promise<Resultado<{ respondidas: number; total: number }>>` donde `entrada = { preguntaId, valor?, sinInfo?, comentario? }`. Rechaza si la asignación no es de quien llama, si el ciclo no está abierto/vencido, si la asignación ya está `enviada` (el modo edición usa `guardarCambios`), o si la pregunta no pertenece al cuestionario de esa asignación; valida contra la copia del ciclo; upsert por `(asignacion_id, ciclo_pregunta_id)`; pasa `pendiente`→`en_curso`.
  - `enviarEvaluacion(asignacionId: string): Promise<Resultado<{ pendientes: number }>>`: exige todas las obligatorias respondidas (si no, error con cuántas faltan); marca `enviada` y `enviada_el` con condición de estado previo (`pendiente`/`en_curso`) para que un segundo envío no duplique ni falle de forma confusa; `pendientes` = cuántas asignaciones suyas siguen sin enviar en ese ciclo.
  - `guardarCambios(asignacionId: string, entrada: unknown): Promise<Resultado>` donde `entrada` es la lista completa `{ preguntaId, valor?, sinInfo?, comentario? }[]`: solo sobre asignaciones `enviada` y ciclo abierto; valida TODA la lista antes de escribir (todas las obligatorias deben quedar respondidas); reemplaza en UN solo upsert y elimina con un borrado acotado por `asignacion_id` las respuestas que ya no vienen (comentarios vaciados).

- [ ] **Step 1: Tests (rojo)** con el doble de Supabase del molde (`lib/rrhh/pulse/doble-supabase.ts`) y mismo estilo de `autoevaluacion-actions.test.ts`; nombres exactos:
  - `guardarRespuesta` rechaza una asignación ajena sin escribir y sin leer respuestas.
  - `guardarRespuesta` rechaza una asignación de otra empresa.
  - `guardarRespuesta` rechaza con el ciclo cerrado y con el día de cierre ya pasado (con `hoy` de `fechaEnHonduras`).
  - `guardarRespuesta` rechaza una pregunta que no es del cuestionario de esa asignación (otro tipo o de otro ciclo).
  - `guardarRespuesta` rechaza valor fuera del rango de la copia congelada, `sinInfo` no permitido y comentario de más de 2000 caracteres.
  - `guardarRespuesta` hace upsert con `onConflict` por `(asignacion_id, ciclo_pregunta_id)`, con la `empresa_id` de la persona, y pasa la asignación de `pendiente` a `en_curso` solo en el primer guardado.
  - `guardarRespuesta` rechaza si la asignación ya está `enviada`.
  - `enviarEvaluacion` rechaza con obligatorias faltantes y dice cuántas.
  - `enviarEvaluacion` marca `enviada` con `enviada_el` y condición de estado previo; la segunda llamada seguida devuelve un error claro y no duplica.
  - `enviarEvaluacion` rechaza ajena, de otra empresa y con ciclo cerrado.
  - `guardarCambios` rechaza una asignación no enviada y una lista con una obligatoria sin responder, sin escribir nada.
  - `guardarCambios` valida toda la lista antes de la primera escritura (un valor inválido en la última no deja nada escrito) y hace un solo upsert y un solo borrado acotado por `asignacion_id`.
  - `guardarCambios` conserva `estado` y `enviada_el`.
  - `ninguna acción acepta empresa ni evaluador en el payload`: un payload con `empresa_id`/`evaluador_id` escribe igual con la empresa y la persona de la sesión.
  - toda acción rechaza a quien no está en el padrón.
  - test de fuente: las tres acciones llaman al guard de titularidad antes de cualquier escritura, y el archivo exporta solo funciones `async`.
- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/evaluaciones/mis-evaluaciones-actions.test.ts`. Esperado: FALLA.
- [ ] **Step 3: Implementar** las tres acciones y su guard de titularidad compartido (`exigirMiAsignacion`) dentro de `mis-evaluaciones-server.ts` o un módulo `server-only` aparte, nunca en el archivo `'use server'`.
- [ ] **Step 4: Correr** `npx vitest run lib/rrhh/evaluaciones lib/empresas` y `npx tsc --noEmit`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(evaluaciones): guardar, enviar y editar respuestas`.

---

### Task 5: Pantalla «Mis evaluaciones» y menú

**Files:**
- Create: `app/portales/rrhh/mis-evaluaciones/page.tsx`, `components/rrhh/evaluaciones/mis-evaluaciones-view.tsx`, `components/rrhh/evaluaciones/mis-evaluaciones-view.test.tsx`
- Modify: `lib/rrhh/menu.ts` (+ test)

**Interfaces:**
- Consumes: `getMisEvaluaciones`, `MisEvaluaciones`, `AsignacionMia` (Task 3, solo `import type` en el cliente); moldes de página de autoservicio: `app/portales/rrhh/mis-vacaciones/page.tsx` (incluida la pantalla de «tu usuario no está vinculado a un colaborador»).
- Produces: `MisEvaluacionesView({ datos }: { datos: MisEvaluaciones })` y la ruta `/portales/rrhh/mis-evaluaciones`; entrada de menú «Mis evaluaciones» en la sección «Expediente», después de «Mi desempeño», para los menús de autoservicio y de gestión.

Contenido de la vista (tal como lo decidió el dueño sobre el video de referencia): saludo con el primer nombre, resumen «Tienes N evaluaciones pendientes», pills «N completadas» y «N pendientes», anillo de progreso con porcentaje y «X de Y», filtros «Todas / Mi autoevaluación / Mi equipo / Mi líder» con conteos, secciones «Tu autoevaluación», «Evalúa a tu líder», «Evalúa a tu equipo» (cada una con su subtítulo) con tarjetas (iniciales, nombre, puesto, anillo `respondidas/total`, botón «Empezar» / «Continuar» / «Ver mis respuestas» según estado), y debajo la lista «Completadas». Ciclo cerrado: aviso «El ciclo ya cerró» y solo «Ver mis respuestas». Sin ciclo: estado vacío «No hay una evaluación abierta por ahora.». Los enlaces van a `/portales/rrhh/mis-evaluaciones/<asignacionId>`.

- [ ] **Step 1: Tests de vista y menú (rojo)**: los filtros cambian las secciones visibles y los conteos; el botón correcto por estado (Empezar/Continuar/Ver mis respuestas); el anillo y las pills reflejan completadas y pendientes; ciclo cerrado solo muestra «Ver mis respuestas»; estado vacío sin ciclo; el enlace de cada tarjeta apunta a su asignación; la entrada de menú aparece para los cinco roles con padrón y no para quien no tiene alcance propio ni de gestión (sigue el patrón de `menu.test.ts`).
- [ ] **Step 2: Correr** `npx vitest run components/rrhh/evaluaciones lib/rrhh/menu`. Esperado: FALLA.
- [ ] **Step 3: Implementar** vista, página (usa `requireRrhhPerms` y `getMisEvaluaciones(email)`) y menú.
- [ ] **Step 4: Correr** los tests del Step 2, `npx tsc --noEmit` y `npx eslint components/rrhh/evaluaciones app/portales/rrhh/mis-evaluaciones lib/rrhh/menu.ts`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(evaluaciones): pantalla Mis evaluaciones`.

---

### Task 6: Cuestionario, confirmación, éxito, solo lectura y edición

**Files:**
- Create: `app/portales/rrhh/mis-evaluaciones/[asignacionId]/page.tsx`, `components/rrhh/evaluaciones/cuestionario-view.tsx`, `components/rrhh/evaluaciones/cuestionario-view.test.tsx`

**Interfaces:**
- Consumes: `getCuestionario`, `CuestionarioDe` (Task 3, `import type`), `guardarRespuesta`, `enviarEvaluacion`, `guardarCambios` (Task 4), `progreso`, `mensajeDeAnimo`, `hitoAlcanzado`, `estaRespondida`, `validarRespuesta`, `puedeResponder` (Task 2).
- Produces: `CuestionarioView({ datos }: { datos: CuestionarioDe })` y la ruta `/portales/rrhh/mis-evaluaciones/[asignacionId]` (si `getCuestionario` devuelve `null`: `notFound()`).

Contenido (decidido por el dueño sobre el video): barra superior fija con «Regresar», avatar, nombre y tipo («Autoevaluación» / «Tu líder» / «Tu equipo»), el mensaje de ánimo y el anillo `n/N`; tarjeta de encabezado con título según tipo («Cuéntanos cómo te ves hoy» / «Elige lo que mejor describa a <nombre>») e indicaciones y chips «N preguntas · M opcionales · Tu avance se guarda solo»; secciones con barra de color y contador; cada pregunta es una tarjeta con «Pregunta n de N», «Elige una opción» / «Respondida» / «Opcional», texto, fichas de opción numeradas con su etiqueta (tipo `niveles`: etiquetas de la versión; `escala5`: 1 a 5), ficha gris «No cuento con la información suficiente para responder esta pregunta» solo si `permiteSinInfo`, y para `texto` un área con contador `n / 2000` y la ayuda «Puedes dejarlo en blanco si no tienes nada que agregar.»; barra inferior fija con «n de N respondidas», la ayuda «Te faltan N para poder enviar. Toca un número para ir a esa pregunta.» (o «Todo listo, ya puedes enviar.»), puntos numerados clicables que llevan a la pregunta, «Guardar y volver» y «Enviar evaluación» (visualmente apagado, pero clicable con explicación, mientras falten obligatorias); aviso emergente al cruzar 25, 50, 75 y 100 % (`hitoAlcanzado`); diálogo «¿Enviar tu evaluación?» con «Volver» / «Sí, enviar» (el texto nombra a quién se evalúa y, para la evaluación al líder, dice que es anónima); pantalla final «Listo, gracias por tu evaluación» con «Ver lo que respondí» y «Ver mis evaluaciones»; modo solo lectura (insignia «Solo lectura», fecha de envío, respuestas como tarjetas, botón «Editar mis respuestas» solo si `puedeResponder` lo permite); modo edición con aviso «Los cambios solo se aplican cuando pulses Guardar cambios», sin autoguardado, «Cancelar» / «Guardar cambios» y diálogo «¿Guardar los cambios?» («Vas a reemplazar tus respuestas anteriores.»). Con el ciclo cerrado todo es solo lectura sin botón de editar.

- [ ] **Step 1: Tests de vista (rojo)**, nombres exactos:
  - elegir una opción llama a `guardarRespuesta(asignacionId, { preguntaId, valor })` con los argumentos exactos y actualiza «n de N respondidas».
  - elegir «No cuento con la información…» llama con `sinInfo: true` y la ficha solo existe si la pregunta lo permite.
  - el comentario se guarda al salir del campo y muestra el contador y el límite de 2000.
  - «Enviar evaluación» con obligatorias faltantes no abre el diálogo y dice cuántas faltan; con todo respondido abre el diálogo y «Sí, enviar» llama a `enviarEvaluacion` una sola vez aunque se haga doble clic, y muestra la pantalla final.
  - el diálogo de la evaluación al líder dice que es anónima y el de las demás nombra a la persona evaluada.
  - los puntos numerados llevan a su pregunta y reflejan respondidas.
  - el aviso de hito aparece al cruzar 50 % y no al volver a pasar por él.
  - un error de acción se muestra en pantalla y no avanza.
  - en solo lectura no hay fichas editables y «Editar mis respuestas» solo aparece con el ciclo abierto; con ciclo cerrado no aparece.
  - en edición no se llama a `guardarRespuesta`; «Cancelar» descarta; «Guardar cambios» confirma y llama a `guardarCambios` con la lista completa exacta.
  - los textos usan `textoOtro` resuelto en el servidor (la vista solo muestra `texto`).
- [ ] **Step 2: Correr** `npx vitest run components/rrhh/evaluaciones`. Esperado: FALLA.
- [ ] **Step 3: Implementar** vista y página. Ninguna importación de valores desde módulos `server-only`; la página sí puede (es de servidor). Accesibilidad: cada opción es un botón con nombre accesible y `aria-pressed`, los diálogos con `role="dialog"` y foco inicial, los puntos con `aria-label`.
- [ ] **Step 4: Correr** los tests del Step 2, `npx tsc --noEmit` y `npx eslint components/rrhh/evaluaciones app/portales/rrhh/mis-evaluaciones`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(evaluaciones): cuestionario con guardado automático, envío y edición`.

---

### Task 7: Documentación operativa y orden de despliegue

**Files:**
- Create: `docs/operacion/evaluaciones-360-parte2.md`
- Modify: `docs/operacion/migraciones-corridas.md` (la fila de Task 1)

**Interfaces:** ninguna.

- [ ] **Step 1: Escribir** `evaluaciones-360-parte2.md` con lo que el código HACE (léelo antes): qué puede hacer cada persona, cómo se ve cada estado, qué pasa con ciclo cerrado, la regla de edición, que nadie recibe aviso por correo, la regla de anonimato aplicada (qué se guarda y qué ninguna pantalla muestra), y las notas para la parte 3 (firma, resultados, lo que `puedeResponder` ya espera con `firmada`).
- [ ] **Step 2: Orden de despliegue:** `20261211000000` y su verificador (parte 1) ya corridos; luego `20261211000001_evaluaciones360_respuestas.sql` y `verificar-20261211b-…sql`, ANTES del despliegue; prueba de humo con un ciclo de prueba: abrir, entrar como una persona con jefe, responder y enviar la autoevaluación, editarla, responder la evaluación al líder, cerrar; y cómo quitar el ciclo de prueba (las respuestas tienen `RESTRICT`: primero `delete from rrhh_eval_respuestas where empresa_id = …` del ciclo, luego el ciclo; escribe la consulta exacta y pruébala sobre el esquema de la migración).
- [ ] **Step 3: Correr** `npx vitest run lib/rrhh/evaluaciones components/rrhh/evaluaciones lib/empresas lib/operacion lib/rrhh/menu` y `npx tsc --noEmit`. Esperado: PASS salvo fallas conocidas del entorno.
- [ ] **Step 4: Commit** `docs(evaluaciones): operación de la parte 2`.
