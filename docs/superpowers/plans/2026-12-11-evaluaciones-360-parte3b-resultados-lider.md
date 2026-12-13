# Evaluaciones 360, parte 3b: resultados anónimos de la evaluación al líder. Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cuando un ciclo se cierra, cada líder ve lo que su equipo dijo de él (promedios por pregunta y sección, distribución y comentarios sin nombre) y RRHH ve lo mismo por líder y ciclo, siempre que hayan respondido al menos 3 personas; con menos, solo el aviso «Aún no hay suficientes respuestas para proteger el anonimato». Mientras el ciclo está abierto nadie ve nada, ni cuántas respuestas hay.

**Architecture:** Solo lectura, sobre las tablas de las partes 1 a 3a (sin migración). Un módulo puro agrega y aplica las reglas de anonimato; una lectura de servidor nueva arma los datos con consultas que, por construcción, NO traen quién respondió ni cuándo; una vista compartida muestra el resultado; dos pantallas (el líder y RRHH).

**Tech Stack:** Next.js 16 App Router, Supabase (service role vía `clienteConAmbito`), Vitest, Tailwind con los tokens del portal.

**Spec:** `docs/superpowers/specs/2026-12-11-evaluaciones-360-design.md` (decisiones 2 y 8, «Decisión del dueño posterior a la revisión», «Decisiones del redactor» sobre puntaje y RRHH, anti-meta de anonimato). Lee también `docs/operacion/evaluaciones-360-parte3a.md` (notas para la parte 3b al final) y `docs/operacion/evaluaciones-360-parte2.md` (sección de anonimato).

## Global Constraints

- Nunca push, PR ni merge. Nada contra producción. **No hay migración nueva.**
- Un archivo `'use server'` exporta solo funciones `async`; esta parte no necesita acciones. Los componentes cliente solo hacen `import type` de módulos `server-only`.
- Toda consulta a tablas con `empresa_id` va por `clienteConAmbito` (nunca `.from()`).
- **Anonimato (vinculante, es lo que más importa de esta parte):**
  - Las lecturas de asignaciones `tipo='lider'` seleccionan SOLO `id`, `evaluado_id`, `ciclo_id` y `estado`. Nunca `evaluador_id`, `enviada_el`, `created_at`, `updated_at` ni ninguna columna que identifique o fije el momento de quien respondió.
  - Las lecturas de `rrhh_eval_respuestas` de esas asignaciones seleccionan SOLO `ciclo_pregunta_id`, `valor`, `sin_info`, `comentario`. Nunca `asignacion_id`, `created_at` ni `updated_at`: así el resultado no puede volver a agruparse por persona.
  - Resultados solo con `ciclo.estado = 'cerrado'`. Con el ciclo abierto o en borrador la lectura devuelve «aún no disponible» SIN haber consultado respuestas ni asignaciones `lider` (ni conteos).
  - Mínimo de 3 asignaciones `enviada` para mostrar algo. Una pregunta con menos de 3 valores numéricos (por «sin información») no muestra promedio ni distribución. Con menos de 3 asignaciones enviadas no se devuelve ningún número, ni el conteo.
  - Los comentarios se devuelven sin autor, sin orden de origen (mezclados en el servidor) y solo si hay al menos 3 asignaciones enviadas.
  - La persona de la sesión solo ve resultados donde ella es el `evaluado_id`. RRHH (`puedeAdministrarEvaluaciones`) ve los de las empresas de su ámbito. Nadie más.
- La persona y el ámbito salen de la sesión (`empresaDelSolicitante` + `ambitoUna`, o el ámbito del guard de administración), nunca del payload.
- Visual: tokens y componentes del portal (`brand-*`, `ink-*`, `success-*`); español con tuteo (nunca voseo), sin emojis.
- Commits: `git -c user.name=soportetecnicompl -c user.email=soportetecnico@mpl.hn commit -m "..." -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"`. `.superpowers/` está ignorado: no usar `git add -f`.
- Fallas conocidas del entorno, ignorar: tests con CRLF (`edicion*.test.ts`, `contratos-documento-server.test.ts`), vistas con `localStorage.clear is not a function`, `.next/types/validator.ts` en `tsc`.

## Decisiones de la parte 3b (del redactor, no del dueño)

- **Qué se muestra por pregunta de nivel o número:** promedio (1 decimal, sin «sin información»), cuántas personas respondieron esa pregunta con valor (solo si ≥ 3) y distribución (cuántas por cada nivel). Por sección: promedio de sus preguntas con datos. Sin nota global. Preguntas de texto: sus comentarios mezclados.
- **Cuántas respondieron:** al cerrar el ciclo y con al menos 3, se muestra «N personas respondieron». Con menos de 3 no se muestra el número, solo el aviso.
- **Qué preguntas:** las de la copia congelada del ciclo con `aplica_lider`, con el texto propio de `lider` (`textoDePregunta(p, 'lider')`).
- **Quién es «líder» de los resultados:** el `evaluado_id` de las asignaciones `lider`. Un líder anterior (cambio de líder a mitad de ciclo) tiene sus propios resultados, con sus propias respuestas.
- **RRHH:** por ciclo cerrado, la lista de líderes que recibieron al menos una asignación `lider` en ese ciclo, cada uno con «Con resultados» (≥ 3 enviadas) o «Sin suficientes respuestas», y al abrir uno, la misma vista que ve el líder. La lista nunca muestra cuántas respuestas hay por líder.
- **Dónde lo ve el líder:** una sección «Lo que tu equipo opina de tu liderazgo» en «Mis evaluaciones» (enlace por ciclo cerrado en que la persona tuvo evaluaciones `equipo` propias como evaluador) hacia `/portales/rrhh/mis-evaluaciones/liderazgo/[cicloId]`. RRHH entra por un enlace «Resultados» en la lista de ciclos cerrados hacia `/portales/rrhh/evaluaciones/[cicloId]/resultados` y de ahí a `/portales/rrhh/evaluaciones/[cicloId]/resultados/[liderId]`.
- **Quien dejó un comentario con datos que lo identifican** (por ejemplo su nombre) no se puede evitar con código; el aviso al responder ya dice que es anónima. Se anota en el instructivo.

## Review Focus

Entradas que el spec implica pero ninguna tarea ejercería sola; cada una tiene su prueba en la tarea indicada:

1. Ciclo abierto o en borrador: no se lee nada de `rrhh_eval_asignaciones` `lider` ni de respuestas, y la respuesta no incluye ni conteos (Task 2).
2. Exactamente 2 asignaciones enviadas (aunque haya una tercera sin enviar): solo el aviso, sin números, sin comentarios (Task 1 y 2).
3. 3 enviadas pero una pregunta con solo 2 valores numéricos (los demás «sin información»): esa pregunta sin promedio ni distribución; las demás sí (Task 1).
4. Un líder pide resultados de otro líder o de otro ciclo, o una persona sin evaluaciones recibe la pantalla: no ve nada ajeno (Task 2 y 4).
5. Comentarios: ni orden de origen ni ningún campo de autoría en la salida; vacíos descartados; 2000 caracteres tal cual (Task 1 y 2).
6. Ningún `select` nuevo trae columnas prohibidas, probado en ejecución sobre lo que el doble de Supabase recibió Y por lectura del fuente (Task 2).
7. Cambio de líder: los resultados del líder anterior y del nuevo no se mezclan (Task 2).
8. La persona en RRHH que también es líder ve los suyos solo por su ruta de líder, y la ruta de RRHH exige `puedeAdministrarEvaluaciones` (Task 4).
9. Empresas distintas en el ámbito consolidado: cada ciclo se resuelve con la empresa de su propia fila (Task 2).

---

## File Structure

- Create `lib/rrhh/evaluaciones/resultados-lider.ts` (+ `.test.ts`): reglas puras de agregación y anonimato.
- Create `lib/rrhh/evaluaciones/resultados-server.ts` (+ `.test.ts`): lecturas de servidor.
- Create `components/rrhh/evaluaciones/resultados-lider-view.tsx` (+ test): vista compartida; `components/rrhh/evaluaciones/resultados-ciclo-view.tsx` (+ test): lista de líderes de RRHH.
- Create pages: `app/portales/rrhh/mis-evaluaciones/liderazgo/[cicloId]/page.tsx`, `app/portales/rrhh/evaluaciones/[cicloId]/resultados/page.tsx`, `app/portales/rrhh/evaluaciones/[cicloId]/resultados/[liderId]/page.tsx`.
- Modify `lib/rrhh/evaluaciones/mis-evaluaciones-server.ts` (campo `liderazgo` del listado), `components/rrhh/evaluaciones/mis-evaluaciones-view.tsx`, `components/rrhh/evaluaciones/ciclos-view.tsx` (enlace «Resultados») y sus tests.
- Create `docs/operacion/evaluaciones-360-parte3b.md`.

---

### Task 1: Reglas puras de agregación y anonimato

**Files:**
- Create: `lib/rrhh/evaluaciones/resultados-lider.ts`, `lib/rrhh/evaluaciones/resultados-lider.test.ts`

**Interfaces:**
- Consumes: `PreguntaDelCuestionario`, `RespuestaDada` y `COMENTARIO_MAX` de `respuestas.ts`; `textoDePregunta`; el tipo de pregunta de `dominio.ts` (lee ambos módulos para los nombres reales).
- Produces (puro, sin `server-only`, nunca lanza):
  - `export const MINIMO_RESPUESTAS = 3` y `export const AVISO_POCAS_RESPUESTAS = 'Aún no hay suficientes respuestas para proteger el anonimato'`.
  - `RespuestaAnonima = { preguntaId: string; valor: number | null; sinInfo: boolean; comentario: string }` (sin ningún campo de autoría ni de tiempo).
  - `ResultadoPregunta = { preguntaId: string; seccion: string; texto: string; tipo: TipoRespuesta; niveles: string[]; promedio: number | null; respondieron: number | null; distribucion: { valor: number; etiqueta: string; cantidad: number }[] | null; comentarios: string[] }`.
  - `ResultadoLider = { suficiente: false; mensaje: string } | { suficiente: true; respondieron: number; secciones: { seccion: string; promedio: number | null; preguntas: ResultadoPregunta[] }[] }`.
  - `agregarResultadosLider(preguntas: readonly PreguntaDelCuestionario[], respuestas: readonly RespuestaAnonima[], enviadas: number, mezclar?: (xs: string[]) => string[]): ResultadoLider`. `enviadas` es la cantidad de asignaciones `lider` en `enviada`. Con `enviadas < MINIMO_RESPUESTAS` devuelve `{ suficiente:false, mensaje: AVISO_POCAS_RESPUESTAS }` sin tocar `respuestas`. Por pregunta: valores numéricos = `valor` no nulo y no `sinInfo`; con menos de 3, `promedio`, `respondieron` y `distribucion` son `null`; con 3 o más, promedio a 1 decimal, `respondieron` = cuántos, `distribucion` una entrada por nivel de la pregunta (incluso con cantidad 0). Comentarios: `comentario.trim()` no vacío, de TODAS las preguntas que lo admitan, pasados por `mezclar` (por defecto un barajado Fisher-Yates con `Math.random`), sin duplicar el orden de entrada. Orden de preguntas y secciones: el de `preguntas`. Promedio de sección: promedio de los promedios no nulos de sus preguntas, 1 decimal, `null` si ninguna tiene.
- [ ] **Step 1: Tests (rojo)**, nombres exactos:
  - `con menos de 3 enviadas devuelve solo el aviso y no lee las respuestas` (usa un arreglo de respuestas que lanza al acceder: un `Proxy` que falla si se itera).
  - `con exactamente 3 enviadas calcula promedio, cantidad y distribución por nivel`.
  - `una pregunta con solo 2 valores numéricos no muestra promedio ni distribución y las demás sí`.
  - `sin información no entra al promedio ni a la cantidad`.
  - `promedio de sección es el promedio de los promedios con datos y null si ninguno`.
  - `los comentarios descartan vacíos y espacios, se mezclan con la función dada y no llevan autoría`.
  - `la salida no contiene ningún campo de autoría ni de tiempo` (recorre las claves de toda la salida y falla si aparece `asignacion`, `evaluador`, `email`, `fecha`, `creada`, `enviada`, `created`, `updated`).
  - `el orden de entrada de las respuestas no cambia ningún número`.
  - `entradas raras no lanzan` (valor fuera de rango, NaN, comentario no string se ignoran).
- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/evaluaciones/resultados-lider.test.ts`. Esperado: FALLA.
- [ ] **Step 3: Implementar** las funciones de la sección Interfaces.
- [ ] **Step 4: Correr** el test y `npx tsc --noEmit`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(evaluaciones): reglas puras de los resultados anónimos del líder`.

---

### Task 2: Lecturas de servidor de los resultados

**Files:**
- Create: `lib/rrhh/evaluaciones/resultados-server.ts`, `lib/rrhh/evaluaciones/resultados-server.test.ts`

**Interfaces:**
- Consumes: Task 1; de las partes 1 a 3a: cómo se resuelve la persona y el ámbito (`quienConsulta`/`empresaDelSolicitante`/`ambitoUna` en `mis-evaluaciones-server.ts`), cómo se arman las `PreguntaDelCuestionario` desde la copia del ciclo (reutiliza los helpers que ya existen, léelos), `clienteConAmbito`.
- Produces (`server-only`):
  - `getResultadosDeMiLiderazgo(email: string, cicloId: string): Promise<ResultadosVista | null>`: la persona de la sesión como `evaluado_id`. `null` si el ciclo no es de su empresa o no existe.
  - `getResultadosDeLiderParaRrhh(ambito: Ambito, cicloId: string, liderId: string): Promise<ResultadosVista | null>`: para el guard de administración; `null` si el ciclo no está en el ámbito.
  - `getLideresDelCiclo(ambito: Ambito, cicloId: string): Promise<LideresDelCiclo | null>`: `{ ciclo: { id; nombre; estado }; lideres: { id: string; nombre: string; conResultados: boolean }[] }`, orden alfabético por nombre; `conResultados` es `enviadas >= MINIMO_RESPUESTAS` y NO se devuelve el conteo; `null` si el ciclo no está en el ámbito; con ciclo no cerrado devuelve `lideres: []` y `ciclo.estado` sin haber leído asignaciones `lider`.
  - `ResultadosVista = { ciclo: { id: string; nombre: string; estado: 'borrador' | 'abierto' | 'cerrado' }; lider: { id: string; nombre: string }; resultado: ResultadoLider | { disponible: false; mensaje: string } }`. Con ciclo no cerrado: `resultado = { disponible: false, mensaje: 'Los resultados se publican cuando el ciclo se cierra' }` sin leer asignaciones `lider` ni respuestas.
  - El constructor interno de la lectura (una sola función compartida por las tres exportadas): lee asignaciones `lider` del ciclo y `evaluado_id` con `select('id, evaluado_id, ciclo_id, estado')` y filtros en la base `tipo='lider'`, `ciclo_id`, `evaluado_id`, `estado='enviada'` para los resultados; lee respuestas con `select('ciclo_pregunta_id, valor, sin_info, comentario')` y `.in('asignacion_id', ids)`; aplica `agregarResultadosLider` con `enviadas = ids.length`.
- [ ] **Step 1: Tests (rojo)**, nombres exactos (doble de `lib/rrhh/pulse/doble-supabase.ts`, mismo estilo que `recibida-server.test.ts`):
  - `con el ciclo abierto o en borrador no lee asignaciones lider ni respuestas y no devuelve conteos` (las tres funciones).
  - `con 2 enviadas devuelve solo el aviso y no lee respuestas` y `con 3 enviadas devuelve resultados`.
  - `la persona solo recibe resultados donde ella es el evaluado` (otra persona, otro ciclo, otra empresa, ciclo inexistente).
  - `cambio de líder: los resultados de cada líder usan solo sus propias asignaciones`.
  - `cada ciclo se resuelve con la empresa de su fila en el ámbito consolidado`.
  - `getLideresDelCiclo no devuelve conteos y marca conResultados con el mínimo`.
  - `ningún select de asignaciones lider trae columnas de autoría` y `ningún select de respuestas trae asignacion_id ni fechas` (aserciones en ejecución sobre lo que recibió el doble: la cadena exacta de columnas, no una regex sobre el archivo) y un test de fuente que falla si el archivo contiene `evaluador_id`, `enviada_el`, `created_at`, `updated_at` o `email` dentro de una cadena `select(` de estas lecturas.
  - `la salida completa no contiene campos de autoría ni de tiempo` (misma comprobación de claves que Task 1, sobre la respuesta de cada función).
- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/evaluaciones`. Esperado: FALLA.
- [ ] **Step 3: Implementar**. El mapa de nombres (líder) sale del padrón del ámbito; no leas nada de quien respondió.
- [ ] **Step 4: Correr** `npx vitest run lib/rrhh/evaluaciones lib/empresas` y `npx tsc --noEmit`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(evaluaciones): lecturas de los resultados anónimos del líder`.

---

### Task 3: Vistas de resultados

**Files:**
- Create: `components/rrhh/evaluaciones/resultados-lider-view.tsx`, `components/rrhh/evaluaciones/resultados-lider-view.test.tsx`, `components/rrhh/evaluaciones/resultados-ciclo-view.tsx`, `components/rrhh/evaluaciones/resultados-ciclo-view.test.tsx`

**Interfaces:**
- Consumes: `ResultadosVista`, `LideresDelCiclo` (solo `import type` desde `resultados-server`), `ResultadoLider`/`ResultadoPregunta` de `resultados-lider.ts` (módulo puro, importable como valor).
- Produces: `ResultadosLiderView({ datos, titulo }: { datos: ResultadosVista; titulo?: string })` y `ResultadosCicloView({ datos, rutaBase }: { datos: LideresDelCiclo; rutaBase: string })`.
- Contenido de `ResultadosLiderView`: encabezado con ciclo y líder; si `disponible:false` o `suficiente:false`, un aviso con el mensaje y nada más (ni números ni comentarios); si hay resultados, «N personas respondieron», por sección su promedio, por pregunta una tarjeta con promedio y barras por nivel con su cantidad (texto accesible equivalente: «Nivel X: n»), «Sin datos suficientes» cuando `promedio` es `null`, y bloque «Comentarios» (lista, nota «Se muestran sin nombre y en orden aleatorio»). Sin ningún dato de autoría. `ResultadosCicloView`: tabla/lista de líderes con insignia «Con resultados» o «Sin suficientes respuestas» y enlace «Ver» solo cuando `conResultados`; con `lideres` vacío, «Los resultados se publican cuando el ciclo se cierra».
- [ ] **Step 1: Tests de vista (rojo)**, nombres exactos:
  - `muestra solo el aviso cuando no hay resultados suficientes y no pinta ningún número`.
  - `muestra el aviso de ciclo no cerrado`.
  - `con resultados muestra personas, promedios por sección y por pregunta, distribución accesible y comentarios con la nota de orden aleatorio`.
  - `una pregunta sin promedio dice Sin datos suficientes`.
  - `la lista de líderes marca Con resultados y solo enlaza esos, sin mostrar cuántas respuestas hay`.
  - `la vista solo hace import type de módulos de servidor` (test de fuente como en las demás vistas).
- [ ] **Step 2: Correr** `npx vitest run components/rrhh/evaluaciones`. Esperado: FALLA.
- [ ] **Step 3: Implementar** con tokens del portal, tuteo, accesible (barras con texto equivalente, encabezados jerárquicos), sin emojis, sin librerías de gráficos nuevas (barras con `div` y ancho porcentual).
- [ ] **Step 4: Correr** los tests, `npx tsc --noEmit` y `npx eslint components/rrhh/evaluaciones`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(evaluaciones): vistas de los resultados anónimos del líder`.

---

### Task 4: Pantallas, enlaces y permisos

**Files:**
- Create: `app/portales/rrhh/mis-evaluaciones/liderazgo/[cicloId]/page.tsx`, `app/portales/rrhh/evaluaciones/[cicloId]/resultados/page.tsx`, `app/portales/rrhh/evaluaciones/[cicloId]/resultados/[liderId]/page.tsx`
- Modify: `lib/rrhh/evaluaciones/mis-evaluaciones-server.ts` (+ test), `components/rrhh/evaluaciones/mis-evaluaciones-view.tsx` (+ test), `components/rrhh/evaluaciones/ciclos-view.tsx` (+ test)

**Interfaces:**
- Consumes: Task 2 y 3; el patrón de página de `app/portales/rrhh/mis-evaluaciones/[asignacionId]/page.tsx` (Next 16: `params` es una Promesa) y de `app/portales/rrhh/evaluaciones/page.tsx` (redirigir a quien no administra con `puedeAdministrarEvaluaciones` y `destinoDePortada` antes de leer nada).
- Produces: en `MisEvaluaciones` (parte 2/3a) un campo `liderazgo: { cicloId: string; cicloNombre: string }[]` con los ciclos **cerrados** de la empresa de la persona en los que ella tuvo asignaciones `equipo` propias como evaluador (lectura de SUS propias asignaciones `equipo`, ya filtradas por `evaluador_id = yo`; nunca lee `lider`). En la lista, sección «Lo que tu equipo opina de tu liderazgo» con una tarjeta por ciclo («Ver resultados»), que no aparece sin ciclos. En `ciclos-view`, enlace «Resultados» en los ciclos con estado `cerrado` hacia `/portales/rrhh/evaluaciones/<id>/resultados`.
- Páginas: la del líder usa `getResultadosDeMiLiderazgo(email, cicloId)` con la persona de la sesión (`notFound()` si `null`); la de RRHH lista con `getLideresDelCiclo` y la del detalle usa `getResultadosDeLiderParaRrhh`; ambas de RRHH redirigen a quien no administra ANTES de leer nada y dan `notFound()` si `null`.
- [ ] **Step 1: Tests (rojo)**, nombres exactos:
  - `getMisEvaluaciones.liderazgo` solo incluye ciclos cerrados con asignaciones equipo propias, nunca ciclos abiertos y nunca lee asignaciones lider (aserción en ejecución y de fuente, actualizando conscientemente los conteos de cadenas del test de fuente existente).
  - la lista muestra la sección y el enlace correcto, y no la muestra sin `liderazgo`; no cambia nada de lo ya probado.
  - la lista de ciclos muestra «Resultados» solo en ciclos cerrados.
  - test de fuente de las tres páginas: la del líder no importa `puedeAdministrarEvaluaciones` ni acepta un líder por parámetro; las de RRHH llaman a la comprobación de permiso antes de cualquier lectura y no leen `email` del payload.
- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/evaluaciones components/rrhh/evaluaciones`. Esperado: FALLA.
- [ ] **Step 3: Implementar** campo, enlaces y páginas.
- [ ] **Step 4: Correr** los tests, `npx tsc --noEmit` y `npx eslint components/rrhh/evaluaciones app/portales/rrhh/evaluaciones app/portales/rrhh/mis-evaluaciones`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(evaluaciones): pantallas de resultados del líder y de RRHH`.

---

### Task 5: Documentación operativa

**Files:**
- Create: `docs/operacion/evaluaciones-360-parte3b.md`
- Modify: `docs/operacion/evaluaciones-360-parte3a.md` (un puntero al final)

**Interfaces:** ninguna.

- [ ] **Step 1: Escribir** `evaluaciones-360-parte3b.md` con lo que el código HACE (léelo antes): qué ve cada quien y cuándo; el mínimo de 3 y qué se oculta con menos; que con el ciclo abierto no hay números ni conteos; qué datos se leen y cuáles nunca (las columnas prohibidas de «Global Constraints»); la limitación honesta: el anonimato es regla de lectura (la base guarda quién respondió para poder editar), un comentario que incluya datos personales o un equipo de 3 donde se pueda deducir por otro dato no se puede proteger por código, y quien tenga acceso directo a la base puede ver `evaluador_id`; cómo cerrar un ciclo para publicar los resultados y que no se puede reabrir si no existe la acción (revisa `ciclos-actions.ts`); que no hay migración; prueba de humo (ciclo de prueba con al menos 4 personas: abrir, responder al líder desde 4 cuentas, comprobar que abierto no muestra nada, cerrar, comprobar que el líder y RRHH ven resultados, repetir con 2 respuestas y ver solo el aviso); y notas para la parte 4.
- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/evaluaciones components/rrhh/evaluaciones lib/empresas lib/operacion lib/rrhh/menu` y `npx tsc --noEmit`. Esperado: PASS salvo fallas conocidas del entorno.
- [ ] **Step 3: Commit** `docs(evaluaciones): operación de la parte 3b`.
