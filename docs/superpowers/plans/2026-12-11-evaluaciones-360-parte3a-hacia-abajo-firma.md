# Evaluaciones 360, parte 3a: evaluación hacia abajo y firma. Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** El líder completa, sobre cada persona de su equipo, comentario y plan de acción además de sus respuestas; la persona ve lado a lado su autoevaluación y la del líder, la firma (cambio de estado, como hoy) y, al firmar, ambas evaluaciones quedan fijas.

**Architecture:** Sobre las tablas de las partes 1 y 2. La evaluación hacia abajo ES la asignación `tipo='equipo'` (evaluador = líder, evaluado = la persona): se le añaden columnas fijas (comentario de la jefatura, plan de acción, firma). Lógica pura en `lib/rrhh/evaluaciones/firma.ts`; lecturas y acciones nuevas junto a las de la parte 2 (misma titularidad por sesión, mismo `clienteConAmbito`); una pantalla nueva «Tu evaluación» para la persona evaluada, y el cuestionario del líder gana los campos fijos y la columna con la autoevaluación.

**Tech Stack:** Next.js 16 App Router, Supabase (service role vía `clienteConAmbito`), Vitest, Tailwind con los tokens del portal.

**Spec:** `docs/superpowers/specs/2026-12-11-evaluaciones-360-design.md` (parte 3a: ver «Decisiones del redactor», «Evaluación hacia abajo», y «Decisiones del dueño durante la parte 3»). Lee también `docs/operacion/evaluaciones-360-parte2.md` (cómo quedó la parte 2). Resultados anónimos del líder y la vista de RRHH son la parte 3b: NO se tocan aquí. El retiro de lo viejo es la parte 4.

## Global Constraints

- Nunca push, PR ni merge. Nada contra producción. Las migraciones las corre el dueño a mano con su `verificar-*.sql`, antes del despliegue.
- Un archivo `'use server'` exporta solo funciones `async`. Los componentes cliente solo hacen `import type` de módulos `server-only`.
- Toda consulta a tablas con `empresa_id` va por `clienteConAmbito` (nunca `.from()`); el ámbito sale de la empresa de la PERSONA de la sesión (`empresaDelSolicitante` + `ambitoUna`), nunca del payload.
- La hora de hoy se calcula con `fechaEnHonduras()`; las marcas de tiempo con `new Date().toISOString()` solo para `firmada_el`/`enviada_el` como ya hace la parte 2.
- No se modifican `rrhh_evaluaciones`, `rrhh_evaluacion_respuestas`, las acciones de desempeño ni la autoevaluación vieja. La firma NO genera PDF ni archivo.
- Visual: tokens y componentes del portal (`brand-*`, `ink-*`, `success-*`, `Button`, `Anillo`); español con tuteo (nunca voseo: «tienes», «elige», «firma»), sin emojis. Ningún componente cliente importa valores de módulos `server-only`.
- Anonimato (binding): esta parte solo toca asignaciones `auto` y `equipo`; no lee, no devuelve ni cuenta nada de las asignaciones `lider`.
- Commits: `git -c user.name=soportetecnicompl -c user.email=soportetecnico@mpl.hn commit -m "..." -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"`. `.superpowers/` es espacio de trabajo ignorado: no usar `git add -f`.
- Fallas conocidas del entorno, ignorar: tests con CRLF (`edicion*.test.ts`, `contratos-documento-server.test.ts`), vistas con `localStorage.clear is not a function`, y `.next/types/validator.ts` en `tsc`.

## Decisiones de la parte 3a (del redactor, no del dueño)

- **Dónde vive:** columnas nuevas en `rrhh_eval_asignaciones` (no tabla nueva): `comentario_jefatura text not null default ''`, `plan_accion text not null default ''`, `firmada_el timestamptz null`, `firmada_por_email text null`, `comentario_colaborador text not null default ''`. CHECKs: cada texto ≤ 2000; `firmada_el` solo con `tipo='equipo'` y `estado='enviada'`. No se agrega `'firmada'` a `estado`: «firmada» = `firmada_el is not null`.
- **Quién ve qué:** la persona evaluada ve la evaluación del líder (asignación `equipo` donde ella es `evaluado_id`) SOLO cuando `estado='enviada'`. Nunca ve borradores. El líder ve la autoevaluación de la persona según la política ya existente `getPoliticaAutoevaluacion()` (`lib/rrhh/politicas.ts`): si `activa` y (`visibleAntes` o la autoevaluación ya está `enviada`).
- **Campos fijos del líder:** comentario y plan de acción son opcionales, máximo 2000 caracteres cada uno, recortados. Se guardan con una acción propia (`guardarNotasJefatura`) al salir del campo, y se incluyen en el estado de solo lectura. El líder puede editar respuestas y notas de una evaluación enviada hasta que la persona firme (mecanismo `guardarCambios` de la parte 2, extendido a las notas).
- **Firmar:** solo la persona evaluada; solo si su propia autoevaluación del mismo ciclo está `enviada`; solo sobre una asignación `equipo` `enviada` y sin firmar; con comentario opcional (≤ 2000). Si hay varias evaluaciones hacia abajo en el ciclo (cambio de líder a mitad de ciclo), firma la MÁS RECIENTE enviada (`enviada_el` mayor); las anteriores se consultan pero no se firman. Se permite firmar con el ciclo abierto o cerrado (decisión del redactor, ver el spec), nunca con el ciclo en borrador.
- **Bloqueo al firmar:** firmada la evaluación hacia abajo, quedan fijas esa asignación `equipo` (respuestas y notas) y la autoevaluación de la persona en ese ciclo. Las asignaciones `lider` NO se bloquean por firmar. En código: `puedeResponder(..., firmada)` recibe el booleano real (hoy `false`).
- **Pantallas:** «Tu evaluación» en `/portales/rrhh/mis-evaluaciones/recibida/[asignacionId]` (la persona; dos columnas autoevaluación vs líder por pregunta, nivel con etiqueta o texto, «sin información», comentario y plan de acción del líder, firma con comentario opcional y diálogo de confirmación, estado firmado de solo lectura). En «Mis evaluaciones» aparece una sección «Evaluación de tu líder sobre ti» (tarjeta con «Ver y firmar» / «Ver») solo para las enviadas.
- **Promedios:** NO se calcula nota global. Se muestra por sección el promedio de los niveles numéricos de cada columna (sin «sin información»), usando `valor` 1..N.

## Review Focus

Entradas que el spec implica pero ninguna tarea ejercería sola; cada una tiene su prueba en la tarea indicada:

1. Una persona intenta ver o firmar la evaluación de OTRA persona, o una de otra empresa, o una `lider`: rechazado sin escribir (Task 3 y 4).
2. Firmar sin haber enviado la autoevaluación, firmar dos veces, o firmar a la vez desde dos pestañas: una sola firma, el segundo intento recibe un error claro (Task 4).
3. El líder intenta editar respuestas o notas después de que la persona firmó, o editar una evaluación ajena: rechazado (Task 4).
4. La persona intenta editar su autoevaluación después de firmar: rechazado, aunque el ciclo siga abierto (Task 4).
5. Cambio de líder a mitad de ciclo: dos evaluaciones hacia abajo enviadas; se firma la más reciente y la anterior no se puede firmar (Task 2 y 4).
6. Ciclo cerrado: firmar sigue permitido, responder no (Task 4).
7. El líder abre una evaluación de alguien cuya autoevaluación no está enviada con `visibleAntes` apagado: no ve sus respuestas (Task 3).
8. Notas de 2001 caracteres, solo espacios, o con tipos raros en el payload: se rechazan o se normalizan sin lanzar (Task 2 y 4).
9. La persona sin evaluación hacia abajo enviada no ve la tarjeta ni puede abrir la pantalla (Task 3 y 6).

---

## File Structure

- Create `supabase/migrations/20261211000002_evaluaciones360_hacia_abajo_firma.sql` y `supabase/migrations/verificar-20261211c-evaluaciones360-hacia-abajo-firma.sql`.
- Modify `supabase/migrations/verificar-estado-base.sql`, `docs/operacion/migraciones-corridas.md`.
- Create `lib/rrhh/evaluaciones/firma.ts` (+ `.test.ts`): reglas puras.
- Modify `lib/rrhh/evaluaciones/mis-evaluaciones-server.ts`, `mis-evaluaciones-guard.ts`, `mis-evaluaciones-actions.ts` (+ tests); create `lib/rrhh/evaluaciones/recibida-server.ts`, `recibida-actions.ts` (+ tests).
- Create `app/portales/rrhh/mis-evaluaciones/recibida/[asignacionId]/page.tsx`, `components/rrhh/evaluaciones/recibida-view.tsx` (+ test).
- Modify `components/rrhh/evaluaciones/cuestionario-view.tsx`, `mis-evaluaciones-view.tsx` (+ tests).
- Create `docs/operacion/evaluaciones-360-parte3a.md`.

---

### Task 1: Columnas de la evaluación hacia abajo

**Files:**
- Create: `supabase/migrations/20261211000002_evaluaciones360_hacia_abajo_firma.sql`, `supabase/migrations/verificar-20261211c-evaluaciones360-hacia-abajo-firma.sql`
- Modify: `supabase/migrations/verificar-estado-base.sql`, `docs/operacion/migraciones-corridas.md`

**Interfaces:**
- Produces: en `rrhh_eval_asignaciones`, las cinco columnas de «Decisiones» y los CHECK `rrhh_eval_asignaciones_notas_largo` (tres textos ≤ 2000 con `char_length`) y `rrhh_eval_asignaciones_firma_valida` (`firmada_el is null or (tipo = 'equipo' and estado = 'enviada')`). Idempotente (`add column if not exists`, constraints guardados por `pg_constraint`). Corre DESPUÉS de `20261211000001`.
- Consumes: moldes `supabase/migrations/20261211000001_evaluaciones360_respuestas.sql` y su verificador (estilo, idempotencia, y la lección de la parte 2: los chequeos de definición comparan la definición real, con `pg_get_constraintdef` o `conkey`).

- [ ] **Step 1: Escribir la migración** con la cabecera que explique la decisión (firma = `firmada_el`, sin tabla nueva, sin tocar el CHECK de `estado`).
- [ ] **Step 2: Escribir el verificador** (`verificar-20261211c-…sql`): columnas con tipo y default, los dos CHECK por su texto, y que el CHECK de `estado` NO cambió. Fila testigo en `verificar-estado-base.sql` y fila `falta` en `migraciones-corridas.md`.
- [ ] **Step 3: Correr** `npx vitest run lib/operacion lib/empresas`. Esperado: PASS (el test de `registro-migraciones` lee la fila nueva).
- [ ] **Step 4: Commit** `feat(evaluaciones): columnas de la evaluación hacia abajo y la firma`.

---

### Task 2: Reglas puras de firma y comparación

**Files:**
- Create: `lib/rrhh/evaluaciones/firma.ts`, `lib/rrhh/evaluaciones/firma.test.ts`

**Interfaces:**
- Consumes: `PreguntaDelCuestionario`, `RespuestaDada` de `respuestas.ts`.
- Produces (puro, sin `server-only`, nunca lanza):
  - `validarNotas(entrada: unknown): { ok: true; notas: { comentario: string; plan: string } } | { ok: false; error: string }` (cada texto recortado, ≤ 2000, tipos raros → rechazo; `undefined` → cadena vacía).
  - `validarComentarioFirma(entrada: unknown): { ok: true; comentario: string } | { ok: false; error: string }` (opcional, recortado, ≤ 2000).
  - `puedeFirmarEvaluacion(a: { esElEvaluado: boolean; tipo: 'auto' | 'lider' | 'equipo'; estado: 'pendiente' | 'en_curso' | 'enviada'; firmadaEl: string | null; esLaMasReciente: boolean; autoevaluacionEnviada: boolean; estadoCiclo: 'borrador' | 'abierto' | 'cerrado' }): { ok: true } | { ok: false; motivo: 'no_es_el_evaluado' | 'no_aplica' | 'no_enviada' | 'ya_firmada' | 'no_es_la_ultima' | 'falta_autoevaluacion' | 'ciclo_no_abierto' }` y `EXPLICACION_NO_FIRMABLE: Record<motivo, string>` en tuteo.
  - `laMasReciente(evaluaciones: readonly { id: string; estado: string; enviadaEl: string | null }[]): string | null` (id de la enviada con `enviadaEl` mayor; empate → id mayor).
  - `jefaturaVeAutoevaluacion(politica: { activa: boolean; visibleAntes: boolean }, autoEstado: 'pendiente' | 'en_curso' | 'enviada' | 'ausente'): boolean`.
  - `FilaComparada = { preguntaId: string; seccion: string; texto: string; tipo: TipoRespuesta; niveles: string[]; auto: CeldaLado | null; lider: CeldaLado | null }` con `CeldaLado = { valor: number | null; sinInfo: boolean; comentario: string }`; `compararLados(preguntas: readonly PreguntaDelCuestionario[], auto: readonly RespuestaDada[], lider: readonly RespuestaDada[]): FilaComparada[]` (una fila por pregunta, orden de entrada) y `promedioPorSeccion(filas: readonly FilaComparada[]): { seccion: string; auto: number | null; lider: number | null }[]` (promedio de los `valor` numéricos de tipos de nivel, sin `sinInfo`, redondeado a 1 decimal; `null` si no hay datos; el orden de sección es el de aparición).
- [ ] **Step 1: Tests (rojo)**, nombres exactos:
  - `validarNotas` acepta vacío y undefined, recorta, rechaza 2001 y acepta 2000 exactos, rechaza números y objetos.
  - `validarComentarioFirma` acepta vacío, rechaza 2001 y tipos raros.
  - `puedeFirmarEvaluacion` acepta el caso feliz y rechaza cada motivo (uno por test), incluido tipo `lider`/`auto` (`no_aplica`) y ciclo `borrador`; acepta con ciclo `cerrado`.
  - `laMasReciente` elige la de `enviadaEl` mayor, ignora las no enviadas, devuelve `null` si no hay ninguna y desempata por id.
  - `jefaturaVeAutoevaluacion` es verdadero con política activa y (visibleAntes o `enviada`), falso con política inactiva, falso con `ausente`, falso con `visibleAntes` apagado y autoevaluación en curso.
  - `compararLados` alinea por pregunta, deja `null` el lado sin respuesta y conserva `sinInfo` y comentario.
  - `promedioPorSeccion` excluye `sinInfo` y tipo texto, redondea a 1 decimal, devuelve `null` sin datos y respeta el orden de aparición.
- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/evaluaciones/firma.test.ts`. Esperado: FALLA.
- [ ] **Step 3: Implementar** las funciones de la sección Interfaces.
- [ ] **Step 4: Correr** el test y `npx tsc --noEmit`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(evaluaciones): reglas puras de la firma y la comparación`.

---

### Task 3: Lecturas de la evaluación hacia abajo

**Files:**
- Create: `lib/rrhh/evaluaciones/recibida-server.ts`, `lib/rrhh/evaluaciones/recibida-server.test.ts`
- Modify: `lib/rrhh/evaluaciones/mis-evaluaciones-server.ts` (+ su test): ver abajo

**Interfaces:**
- Consumes: Task 2; de la parte 2: `cargarAsignacionPropia`/`quienConsulta`/helpers de `mis-evaluaciones-server.ts` (léelos: ahí está cómo se resuelve la persona y el ámbito y cómo se arman `PreguntaDelCuestionario` desde la copia del ciclo), `getPoliticaAutoevaluacion` de `lib/rrhh/politicas.ts`.
- Produces (`server-only`):
  - `interface RecibidaResumen { id: string; lider: { id: string; nombre: string }; enviadaEl: string; firmada: boolean; esLaMasReciente: boolean }` y, en `MisEvaluaciones` (parte 2), el campo `recibidas: RecibidaResumen[]` (asignaciones `equipo` con `evaluado_id` = la persona, `estado='enviada'`; vacío si no hay).
  - `interface RecibidaDe { asignacionId: string; ciclo: { id; nombre; cierre; estado: 'abierto' | 'cerrado' }; lider: { nombre: string; puesto: string | null }; filas: FilaComparada[]; promedios: { seccion; auto; lider }[]; comentarioJefatura: string; planAccion: string; enviadaEl: string; firmadaEl: string | null; comentarioColaborador: string; esLaMasReciente: boolean; autoevaluacionEnviada: boolean; puedeFirmar: boolean }` y `getRecibida(email: string, asignacionId: string): Promise<RecibidaDe | null>` (`null` si la asignación no existe, no es `equipo`, no está `enviada`, o la persona de la sesión no es su `evaluado_id`, o es de otra empresa; arma las preguntas desde la copia del ciclo con `textoDePregunta(p, 'auto')` para la columna de la persona y el mismo texto en la fila; lee respuestas solo de la autoevaluación de la persona y de esa asignación).
  - Para el líder: `CuestionarioDe` (parte 2) gana `autoevaluacionDeLaPersona: { respuestas: RespuestaDada[] } | null` y `notas: { comentario: string; plan: string } | null` y `firmada: boolean`, solo cuando `tipo='equipo'`; `autoevaluacionDeLaPersona` solo si `jefaturaVeAutoevaluacion(politica, estadoDeLaAuto)`; si no, `null`. `notas` y `firmada` se llenan siempre para `equipo`.
- [ ] **Step 1: Tests (rojo)**, nombres exactos (con el doble de `lib/rrhh/pulse/doble-supabase.ts`, mismo estilo que la parte 2):
  - `getRecibida` devuelve `null` para la asignación de otra persona, de otra empresa, de tipo `lider`/`auto`, no enviada e inexistente, sin leer respuestas.
  - `getRecibida` devuelve las dos columnas alineadas por pregunta con el texto de la copia congelada del ciclo y promedios por sección sin `sinInfo`.
  - `getRecibida` marca `esLaMasReciente` con dos evaluaciones del mismo ciclo y `puedeFirmar` falso si la autoevaluación no está enviada, si ya firmó o si no es la más reciente.
  - `getMisEvaluaciones` incluye `recibidas` solo con asignaciones `equipo` enviadas donde la persona es el evaluado, nunca una `lider`, nunca borradores.
  - `getCuestionario` de una asignación `equipo` incluye `autoevaluacionDeLaPersona` solo cuando la política lo permite (cuatro combinaciones) y `notas`/`firmada`; para `auto` y `lider` esos campos son `null`/falso.
  - Anonimato: ninguna lectura nueva toca asignaciones `lider` (test de código fuente por cadena `.tabla(` como el de la parte 2 y aserción en ejecución de que toda lectura de asignaciones de `recibida-server` filtra `tipo = 'equipo'` y `evaluado_id` de la persona).
  - Las lecturas de respuestas de otra persona (la autoevaluación que ve el líder) filtran por el `asignacion_id` de una asignación verificada como autoevaluación del evaluado de ESA evaluación (nunca por un id del payload).
- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/evaluaciones`. Esperado: FALLA.
- [ ] **Step 3: Implementar**. Los conteos de cadenas `.tabla(` del test de fuente de la parte 2 (`mis-evaluaciones-server.test.ts`) se actualizan de forma consciente si añades lecturas allí; conserva sus aserciones de filtro en ejecución.
- [ ] **Step 4: Correr** `npx vitest run lib/rrhh/evaluaciones lib/empresas` y `npx tsc --noEmit`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(evaluaciones): lecturas de la evaluación hacia abajo y la comparación`.

---

### Task 4: Acciones: notas de la jefatura, firma y bloqueo

**Files:**
- Create: `lib/rrhh/evaluaciones/recibida-actions.ts`, `lib/rrhh/evaluaciones/recibida-actions.test.ts`
- Modify: `lib/rrhh/evaluaciones/mis-evaluaciones-guard.ts`, `mis-evaluaciones-actions.ts` (+ tests)

**Interfaces:**
- Consumes: Task 2 y 3; molde de acciones: `mis-evaluaciones-actions.ts` y `mis-evaluaciones-guard.ts` (parte 2; reutiliza `cargarAsignacionPropia`, los verbos de `cliente.ts` y los mensajes), `lib/rrhh/desempeno-actions.ts` `firmarEvaluacion` solo como referencia de la política de firma.
- Produces (`'use server'`, solo funciones `async`, devuelven `Resultado`):
  - `guardarNotasJefatura(asignacionId: string, entrada: unknown): Promise<Resultado>` con `entrada = { comentario?, plan? }`: solo sobre una asignación `equipo` propia (evaluador = la persona), ciclo abierto y no vencido, no firmada; valida con `validarNotas`; un solo `UPDATE` condicionado a `firmada_el is null`.
  - `firmarEvaluacionRecibida(asignacionId: string, entrada: unknown): Promise<Resultado<{ firmadaEl: string }>>` con `entrada = { comentario? }`: la persona de la sesión es el `evaluado_id`; usa `puedeFirmarEvaluacion` con los datos leídos en servidor (nunca del payload); un solo `UPDATE` con condición `estado = 'enviada'` y `firmada_el is null` que guarda `firmada_el`, `firmada_por_email` (el de la sesión) y `comentario_colaborador`; cero filas → error claro «ya se firmó»; `revalidatePath('/portales/rrhh/mis-evaluaciones')`.
  - Cambios en la parte 2: `exigirMiAsignacion` calcula `firmada` de verdad y se lo pasa a `puedeResponder`: para una asignación `equipo` es `firmada_el != null`; para la `auto` de la persona es que EXISTA una asignación `equipo` firmada con `evaluado_id` = la persona en el mismo ciclo; para `lider` es siempre falso. `guardarRespuesta`, `enviarEvaluacion` y `guardarCambios` heredan el bloqueo sin cambiar su firma. `guardarCambios` de una `equipo` ya enviada acepta además `notas` opcionales en la entrada (lista de respuestas + `notas`), las valida con `validarNotas` ANTES de escribir y las guarda en el mismo `UPDATE` de la asignación tras el upsert de respuestas (conserva el orden upsert → borrado → notas y su mensaje de error si algo falla).
- [ ] **Step 1: Tests (rojo)**, nombres exactos:
  - `guardarNotasJefatura` rechaza una asignación ajena, de otra empresa, `auto`, `lider`, y una `equipo` de la que la persona es el evaluado, sin escribir.
  - `guardarNotasJefatura` rechaza con ciclo cerrado, con el día de cierre pasado y con la evaluación ya firmada; rechaza 2001 caracteres y tipos raros; guarda recortado con una sola escritura condicionada a `firmada_el is null`.
  - `firmarEvaluacionRecibida` rechaza una asignación de otra persona (incluida la del propio líder como evaluador), de otra empresa, de tipo `lider`/`auto`, no enviada e inexistente, sin escribir.
  - `firmarEvaluacionRecibida` rechaza si la autoevaluación de la persona no está enviada, si no es la más reciente (cambio de líder) y si ya está firmada.
  - `firmarEvaluacionRecibida` firma con ciclo abierto y con ciclo cerrado, rechaza con ciclo en borrador, y guarda `firmada_por_email` de la sesión y `comentario_colaborador` recortado; el comentario de 2001 caracteres se rechaza sin escribir.
  - `firmarEvaluacionRecibida` dos llamadas seguidas: la segunda devuelve el error de «ya se firmó» y no duplica (la escritura lleva la condición `firmada_el is null`).
  - `firmarEvaluacionRecibida` ignora cualquier `empresa_id`/`evaluado_id`/`firmada_por_email` del payload.
  - Bloqueo (tests en `mis-evaluaciones-actions.test.ts`): tras firmar, `guardarRespuesta`/`enviarEvaluacion`/`guardarCambios` sobre la `equipo` firmada devuelven el mensaje `FIRMADA`; lo mismo sobre la `auto` de la persona cuando su evaluación hacia abajo está firmada; sobre una `lider` de la misma persona siguen permitidos.
  - `guardarCambios` de una `equipo` enviada: valida respuestas Y notas antes de escribir (notas inválidas → nada escrito) y las guarda junto con las respuestas; con la evaluación firmada se rechaza.
  - Fuente: el archivo `recibida-actions.ts` exporta solo funciones `async`, llama al guard de titularidad antes de cualquier escritura y no importa nada de las asignaciones `lider`.
- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/evaluaciones`. Esperado: FALLA.
- [ ] **Step 3: Implementar**. Las condiciones de estado van en el `UPDATE` (`.eq`/`is null`), no en una lectura previa.
- [ ] **Step 4: Correr** `npx vitest run lib/rrhh/evaluaciones lib/empresas lib/operacion lib/rrhh/expediente-actions` y `npx tsc --noEmit`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(evaluaciones): notas de la jefatura, firma y bloqueo al firmar`.

---

### Task 5: Cuestionario del líder: autoevaluación al lado y campos fijos

**Files:**
- Modify: `components/rrhh/evaluaciones/cuestionario-view.tsx`, `components/rrhh/evaluaciones/cuestionario-view.test.tsx`

**Interfaces:**
- Consumes: `CuestionarioDe` ampliado (Task 3: `autoevaluacionDeLaPersona`, `notas`, `firmada`), `guardarNotasJefatura`, `guardarCambios` con `notas` (Task 4), `compararLados`/`FilaComparada` de Task 2 solo para etiquetar valores si lo necesitas.
- Produces: sin API nueva. Comportamiento: en una evaluación `equipo`, cada pregunta muestra debajo del texto, cuando `autoevaluacionDeLaPersona` existe, la respuesta de la persona («<nombre> respondió: <etiqueta>» o su comentario o «No cuento con información suficiente»), en un bloque discreto; al final del cuestionario, dos campos fijos «Tu comentario para <nombre>» y «Plan de acción» (≤ 2000, contador, se guardan con `guardarNotasJefatura` al salir del campo y son opcionales); en modo edición se mandan dentro de `guardarCambios`; si `firmada`, todo en solo lectura con el aviso «La persona ya firmó esta evaluación: no se puede cambiar» y sin botón de editar; el fallo de guardado de notas se muestra en la barra como los demás errores. En evaluaciones `auto` y `lider` nada de esto aparece.
- [ ] **Step 1: Tests de vista (rojo)**, nombres exactos:
  - en una evaluación de equipo la respuesta de la persona aparece bajo cada pregunta cuando viene en los datos y no aparece cuando es `null`.
  - los campos comentario y plan solo existen en evaluaciones de equipo, muestran su contador `n / 2000` y guardan al salir del campo con `guardarNotasJefatura(asignacionId, { comentario, plan })` exactos.
  - un fallo al guardar las notas muestra el error en la región de acciones y no pierde el texto.
  - «Enviar evaluación» sigue exigiendo solo las obligatorias del banco, no las notas; antes de enviar o salir se reintentan las notas que no se guardaron (mismo patrón que los comentarios) y se bloquea la acción si el reintento falla.
  - en edición, «Guardar cambios» llama a `guardarCambios(asignacionId, { respuestas, notas })` con la forma exacta que definió Task 4 (confírmala leyendo la acción) y sin llamar a `guardarRespuesta`.
  - con `firmada` verdadero: sin fichas editables, sin «Editar mis respuestas», con el aviso exacto.
  - nada de lo anterior aparece en `auto` ni `lider`.
- [ ] **Step 2: Correr** `npx vitest run components/rrhh/evaluaciones`. Esperado: FALLA.
- [ ] **Step 3: Implementar** sobre el patrón ya existente de comentarios (autoguardado al salir del campo, rollback, región de acciones). No cambies el comportamiento de `auto`/`lider`.
- [ ] **Step 4: Correr** los tests, `npx tsc --noEmit` y `npx eslint components/rrhh/evaluaciones`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(evaluaciones): el cuestionario del líder muestra la autoevaluación y las notas fijas`.

---

### Task 6: «Tu evaluación»: dos columnas y firma

**Files:**
- Create: `app/portales/rrhh/mis-evaluaciones/recibida/[asignacionId]/page.tsx`, `components/rrhh/evaluaciones/recibida-view.tsx`, `components/rrhh/evaluaciones/recibida-view.test.tsx`
- Modify: `components/rrhh/evaluaciones/mis-evaluaciones-view.tsx` (+ test)

**Interfaces:**
- Consumes: `RecibidaDe`, `RecibidaResumen`, `getRecibida` (Task 3, solo `import type` en el cliente), `firmarEvaluacionRecibida` (Task 4), `Anillo`/helpers de `anillo.tsx`, patrón de diálogo y aviso de `cuestionario-view.tsx` (`Dialogo`, región de acciones, `role="alert"`).
- Produces: `RecibidaView({ datos }: { datos: RecibidaDe })` y la ruta `/portales/rrhh/mis-evaluaciones/recibida/[asignacionId]` (`notFound()` si `getRecibida` devuelve `null`; params es Promise en Next 16: sigue el patrón de la página del cuestionario). En `mis-evaluaciones-view.tsx`, sección «Evaluación de tu líder sobre ti» con una tarjeta por cada `RecibidaResumen` (nombre del líder, fecha de envío, «Ver y firmar» si `esLaMasReciente` y no firmada, «Ver» en los demás casos), enlazada a la ruta nueva; sin tarjetas, la sección no aparece.
- Contenido de `RecibidaView`: encabezado con el nombre del líder y el ciclo; resumen de promedios por sección (dos números por sección, «Tu autoevaluación» y «Tu líder», sin nota global); tarjetas por pregunta con las dos columnas lado a lado (en móvil, una bajo la otra) mostrando etiqueta del nivel o texto y «No cuento con información suficiente» cuando aplica; bloque «Comentario de tu líder» y «Plan de acción» (si están vacíos, «Sin comentarios»); si `puedeFirmar`: campo «Tu comentario (opcional)» con contador y botón «Firmar mi evaluación» con diálogo «¿Firmar tu evaluación?» («Al firmar, tu autoevaluación y la de tu líder quedan fijas.»), que llama a `firmarEvaluacionRecibida(asignacionId, { comentario })` una sola vez aunque se haga doble clic; si no puede firmar, el motivo (`EXPLICACION_NO_FIRMABLE`, p. ej. «Primero envía tu autoevaluación») con enlace a «Mis evaluaciones»; ya firmada: insignia «Firmada», fecha y tu comentario en solo lectura; errores de la acción en una región `role="alert"` a la vista.
- [ ] **Step 1: Tests de vista (rojo)**, nombres exactos:
  - las dos columnas aparecen por pregunta con la etiqueta correcta de cada lado y con «No cuento con información suficiente» cuando `sinInfo`.
  - los promedios por sección se muestran por lado y «Sin datos» cuando es `null`.
  - el comentario y el plan del líder se muestran, y vacíos dicen «Sin comentarios».
  - con `puedeFirmar` el botón abre el diálogo, «Sí, firmar» llama a `firmarEvaluacionRecibida` una sola vez con `{ comentario }` exacto (también con doble clic síncrono) y la vista pasa a «Firmada» con fecha.
  - sin `puedeFirmar` no hay botón de firmar y se explica el motivo; ya firmada, muestra insignia, fecha y comentario, sin botón.
  - un error de la acción se muestra en una región `role="alert"` y la vista no pasa a firmada.
  - la lista de «Mis evaluaciones» muestra la sección y la tarjeta correcta («Ver y firmar» / «Ver») y no la muestra sin `recibidas`; no cambia nada de lo ya probado en la parte 2.
  - la vista solo hace `import type` de módulos de servidor (test de fuente como en las demás vistas).
- [ ] **Step 2: Correr** `npx vitest run components/rrhh/evaluaciones`. Esperado: FALLA.
- [ ] **Step 3: Implementar** vista, página (`requireRrhhPerms` solo para el correo; datos solo de `getRecibida(email, id)`) y la sección de la lista. Tokens del portal, tuteo, sin emojis, accesible (botones con nombre, diálogo con foco inicial y Escape, columnas con encabezados).
- [ ] **Step 4: Correr** los tests, `npx tsc --noEmit` y `npx eslint components/rrhh/evaluaciones app/portales/rrhh/mis-evaluaciones`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(evaluaciones): pantalla Tu evaluación con dos columnas y firma`.

---

### Task 7: Documentación operativa y orden de despliegue

**Files:**
- Create: `docs/operacion/evaluaciones-360-parte3a.md`
- Modify: `docs/operacion/migraciones-corridas.md` (la fila de Task 1, solo si hace falta una nota de orden)

**Interfaces:** ninguna.

- [ ] **Step 1: Escribir** `evaluaciones-360-parte3a.md` con lo que el código HACE (léelo antes de escribir): qué hace el líder con las notas, qué ve la persona y cuándo, la regla de la autoevaluación visible para el líder (la política existente), cómo se firma (cambio de estado, sin PDF, con comentario opcional), qué queda fijo al firmar, el cambio de líder a mitad de ciclo (se firma la más reciente), que se puede firmar con el ciclo cerrado, que nadie recibe correo, que el PDF del diseño original se retiró por decisión del dueño, y las notas para la parte 3b (resultados anónimos, vista de RRHH y de los líderes, y la lista de lo que 3b debe respetar del anonimato).
- [ ] **Step 2: Orden de despliegue:** migraciones de las partes 1 y 2 corridas; luego `20261211000002_evaluaciones360_hacia_abajo_firma.sql` y `verificar-20261211c-…sql` en el SQL Editor ANTES del despliegue (nunca se corrieron en un Postgres real); prueba de humo con un ciclo de prueba: líder envía la evaluación de una persona con comentario y plan, la persona la ve y firma, el líder intenta editar y no puede, la persona intenta cambiar su autoevaluación y no puede; y cómo quitar el ciclo de prueba (las firmas viven en la asignación, así que el borrado es el mismo de la parte 2).
- [ ] **Step 3: Correr** `npx vitest run lib/rrhh/evaluaciones components/rrhh/evaluaciones lib/empresas lib/operacion lib/rrhh/menu` y `npx tsc --noEmit`. Esperado: PASS salvo fallas conocidas del entorno.
- [ ] **Step 4: Commit** `docs(evaluaciones): operación de la parte 3a`.
