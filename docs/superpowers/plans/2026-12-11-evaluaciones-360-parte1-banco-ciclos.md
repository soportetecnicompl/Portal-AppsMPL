# Evaluaciones 360, parte 1: banco de preguntas y ciclos. Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** RRHH puede mantener un banco de preguntas (secciones, preguntas versionadas, a qué tipos aplica cada una) y abrir/cerrar ciclos de evaluación que congelan el banco y generan las evaluaciones pendientes de cada persona (auto, al líder, al equipo).

**Architecture:** Tablas nuevas y separadas de `rrhh_evaluaciones` (que no se toca). Lógica pura en `lib/rrhh/evaluaciones/dominio.ts`; lecturas y acciones de servidor aparte; pantallas de administración bajo `/portales/rrhh/evaluaciones`. Se copia el molde del módulo Pulse (`lib/rrhh/pulse/admin-*.ts`, `components/rrhh/pulse/preguntas-pulse-view.tsx`, `rondas-view.tsx`): léelo antes de empezar cada tarea de servidor o de pantalla.

**Tech Stack:** Next.js 16 App Router, Supabase (service role vía `clienteConAmbito`), Vitest, Tailwind con los tokens del portal (`brand-*`, `ink-*`, `success-*`).

**Spec:** `docs/superpowers/specs/2026-12-11-evaluaciones-360-design.md` (parte 1 de 4: banco y ciclos). Responder, resultados/firma y retiro de lo viejo son las partes 2 a 4 y NO se tocan aquí.

## Global Constraints

- Nunca push, PR ni merge. Nada contra producción. Las migraciones las corre el dueño a mano, con su `verificar-*.sql`, antes del despliegue.
- Un archivo `'use server'` solo exporta funciones `async`. Los componentes cliente solo hacen `import type` de módulos `server-only`.
- Toda tabla con `empresa_id` se registra en `lib/empresas/tablas.ts` (`TABLAS_CON_EMPRESA` e `IDENTIDAD_DE_LA_TABLA`) y se consulta con `clienteConAmbito`, nunca con `.from()` directo. Hay que ajustar `lib/empresas/tablas.test.ts` y `lib/empresas/rls-tablas-nuevas.test.ts` (cada tabla nueva: `enable row level security`, `revoke all … from anon, authenticated`, `grant all … to service_role`, en la misma migración).
- No se modifican `rrhh_evaluaciones`, `rrhh_evaluacion_respuestas`, `rrhh_competencias` ni los componentes/acciones actuales de desempeño.
- Español neutro con tuteo en la interfaz; sin emojis en código ni textos de error.
- Commits: `git -c user.name=soportetecnicompl -c user.email=soportetecnico@mpl.hn commit -m "..." -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"`.
- Fallas conocidas del entorno, ignorar: tests que escanean fuente con CRLF (`edicion*.test.ts`, `contratos-documento-server.test.ts`) y ~25 vistas con `localStorage.clear is not a function`.

## Decisiones de la parte 1 (del redactor, no del dueño)

- **Un ciclo es de UNA empresa** (la fila lleva `empresa_id`). Crear un ciclo «para varias empresas» crea un ciclo por empresa con el mismo nombre. Mantiene el modelo de ámbito sin tablas puente.
- **Solo un ciclo `abierto` por empresa a la vez** (índice único parcial).
- **Quién administra:** `puedeAdministrarEvaluaciones(role)` = `role === 'admin_rrhh'`.
- **Participan:** empleados con `estado_laboral = 'activo'` y con `email` no vacío (acceso al portal) de la empresa del ciclo. Un `jefe_id` que apunta a alguien fuera de ese conjunto (inactivo, sin correo o de otra empresa) no genera evaluaciones al líder ni al equipo para esa pareja.
- **Altas posteriores y cambios de líder:** esta parte entrega `sincronizarAsignaciones(cicloId)` (idempotente, solo agrega) y un botón en la pantalla de ciclos. La llamada automática desde «Mis evaluaciones» es de la parte 2.
- **Abrir es reintentable:** copia el banco y genera asignaciones con inserciones idempotentes y marca `abierto` al final; si falla a medias, se vuelve a pulsar.
- **Edición de preguntas:** una pregunta tiene identidad estable (`rrhh_eval_preguntas`) y versiones (`rrhh_eval_pregunta_versiones`). Si la versión vigente ya fue copiada a algún ciclo, un cambio de contenido (texto, tipo, niveles, obligatoria, sin_info) crea versión nueva; si no, se actualiza en el lugar. Sección, orden, a qué tipos aplica y activa son de la pregunta y no versionan.

## Review Focus

Entradas que el spec implica pero ninguna tarea ejercería sola; cada una tiene su prueba en la tarea indicada:

1. Abrir un ciclo cuando ya hay otro abierto en la empresa: error claro, no segundo ciclo (Task 4).
2. Abrir con una pregunta activa que no aplica a ningún tipo, o con un tipo sin preguntas (p. ej. no hay preguntas de «líder»): se rechaza con el nombre del tipo vacío (Task 4).
3. Reintentar `abrirCiclo` tras una falla a medias no duplica copias ni asignaciones (Task 4).
4. Persona con `jefe_id` inactivo, sin correo o de otra empresa: solo recibe su autoevaluación (Task 2).
5. Pregunta tipo `niveles` con etiquetas repetidas, vacías o fuera de 2 a 6; tipo `texto` con niveles: rechazadas (Task 2).
6. Reordenar, desactivar o editar una pregunta NO altera lo ya copiado a un ciclo (Task 3).
7. Cerrar un ciclo ya cerrado o abrir uno ya abierto: error, sin efectos (Task 4).
8. Usuario sin permiso, o de otra empresa, no puede leer ni escribir banco ni ciclos (Tasks 3 y 4).

---

## File Structure

- Create `supabase/migrations/20261211000000_evaluaciones360_banco_ciclos.sql` y `supabase/migrations/verificar-20261211-evaluaciones360-banco-ciclos.sql`.
- Modify `lib/empresas/tablas.ts`, `lib/empresas/tablas.test.ts`, `lib/empresas/rls-tablas-nuevas.test.ts`, `docs/operacion/migraciones-corridas.md`, `supabase/migrations/verificar-estado-base.sql`.
- Create `lib/rrhh/evaluaciones/dominio.ts` (+ `.test.ts`): tipos y funciones puras.
- Create `lib/rrhh/evaluaciones/banco-server.ts`, `banco-actions.ts` (+ tests).
- Create `lib/rrhh/evaluaciones/ciclos-server.ts`, `ciclos-actions.ts` (+ tests).
- Modify `lib/rrhh/permissions.ts` (+ su test): `puedeAdministrarEvaluaciones`.
- Create `app/portales/rrhh/evaluaciones/page.tsx` (ciclos) y `app/portales/rrhh/evaluaciones/banco/page.tsx`.
- Create `components/rrhh/evaluaciones/banco-view.tsx`, `ciclos-view.tsx` (+ tests).
- Modify `lib/rrhh/menu.ts` (+ test): entrada «Evaluaciones» para quien administra.
- Create `docs/operacion/evaluaciones-360-parte1.md`.

---

### Task 1: Migración, verificador y registro de tablas

**Files:**
- Create: `supabase/migrations/20261211000000_evaluaciones360_banco_ciclos.sql`, `supabase/migrations/verificar-20261211-evaluaciones360-banco-ciclos.sql`
- Modify: `lib/empresas/tablas.ts`, `lib/empresas/tablas.test.ts`, `lib/empresas/rls-tablas-nuevas.test.ts`, `supabase/migrations/verificar-estado-base.sql`, `docs/operacion/migraciones-corridas.md`

**Interfaces:**
- Produces (tablas, todas con `empresa_id uuid not null references rrhh_empresas(id) on delete restrict`, `id uuid pk default gen_random_uuid()`, `created_at timestamptz not null default now()`):
  - `rrhh_eval_secciones(nombre text, orden int, activo bool default true)`; índice único `(empresa_id, rrhh_normalizar_nombre(nombre))`.
  - `rrhh_eval_preguntas(seccion_id → secciones, orden int, activo bool default true, aplica_auto bool, aplica_lider bool, aplica_equipo bool)` con check «al menos un aplica_* verdadero».
  - `rrhh_eval_pregunta_versiones(pregunta_id → preguntas on delete cascade, version int, texto text not null, texto_otro text not null default '', tipo text check in ('niveles','escala5','texto'), niveles jsonb not null default '[]', obligatoria bool, permite_sin_info bool)`; único `(pregunta_id, version)`; check: `tipo='niveles'` ⇒ `jsonb_array_length(niveles) between 2 and 6`, y `tipo <> 'niveles'` ⇒ `niveles = '[]'`.
  - `rrhh_eval_ciclos(nombre text, inicio date, cierre date check cierre >= inicio, estado text check in ('borrador','abierto','cerrado') default 'borrador', abierto_el, cerrado_el timestamptz, creado_por text)`; índice único parcial `(empresa_id) where estado = 'abierto'`.
  - `rrhh_eval_ciclo_preguntas(ciclo_id → ciclos on delete cascade, version_id → versiones on delete restrict, seccion_nombre text, seccion_orden int, orden int, aplica_auto, aplica_lider, aplica_equipo bool)`; único `(ciclo_id, version_id)`.
  - `rrhh_eval_asignaciones(ciclo_id → ciclos on delete cascade, tipo text check in ('auto','lider','equipo'), evaluador_id → employees on delete cascade, evaluado_id → employees on delete cascade, estado text check in ('pendiente','en_curso','enviada') default 'pendiente', enviada_el timestamptz)`; único `(ciclo_id, tipo, evaluador_id, evaluado_id)`; check `tipo='auto'` ⇔ `evaluador_id = evaluado_id`.
- Produces: las seis tablas aparecen en `TABLAS_CON_EMPRESA` con identidad `ID`.

- [ ] **Step 1: Ajustar primero los tests de registro (rojo).** En `lib/empresas/tablas.test.ts` agrega un caso «las seis tablas de evaluaciones 360 llevan ámbito» con las seis tablas arriba y `toContain` sobre `TABLAS_CON_EMPRESA`. En `rls-tablas-nuevas.test.ts` agrega las seis con `creadaEn: '20261211000000_evaluaciones360_banco_ciclos.sql'` siguiendo el formato de las entradas existentes de tablas nuevas (no las de la lista de «50 viejas»).
- [ ] **Step 2: Correr** `npx vitest run lib/empresas/tablas.test.ts lib/empresas/rls-tablas-nuevas.test.ts`. Esperado: FALLA (tablas no registradas / sin migración).
- [ ] **Step 3: Escribir la migración** con las seis tablas arriba, idempotente (`if not exists`, `do $$` para constraints), y por tabla las tres sentencias: `alter table … enable row level security; revoke all on … from anon, authenticated; grant all on … to service_role;`. Sin `default` de `empresa_id` (las escrituras de esta parte siempre lo mandan). Cabecera en el estilo de `20260909000000_rrhh_autoevaluacion.sql`: qué hace, por qué tablas nuevas y no las actuales.
- [ ] **Step 4: Registrar** las seis en `lib/empresas/tablas.ts` (lista e `IDENTIDAD_DE_LA_TABLA` con `ID`).
- [ ] **Step 5: Escribir el verificador** `verificar-20261211-…sql` con los mismos moldes que `verificar-20261130-rrhh-desempeno-procesos.sql`: por cada tabla, existe + RLS encendida + `service_role` con los cuatro verbos + `anon`/`authenticated` en cero; los checks de constraints (índice único parcial de ciclo abierto, el check de niveles, el de `auto`). Agrega la fila de testigo a `verificar-estado-base.sql` y una fila `falta` a `docs/operacion/migraciones-corridas.md`.
- [ ] **Step 6: Correr** los dos tests de Step 2 y `npx vitest run lib/empresas`. Esperado: PASS (salvo fallas conocidas del entorno).
- [ ] **Step 7: Commit** `feat(evaluaciones): tablas del banco, ciclos y asignaciones`.

---

### Task 2: Dominio puro (validación, generación de asignaciones, estado del ciclo)

**Files:**
- Create: `lib/rrhh/evaluaciones/dominio.ts`, `lib/rrhh/evaluaciones/dominio.test.ts`

**Interfaces:**
- Produces:
  - `type TipoEvaluacion = 'auto' | 'lider' | 'equipo'`; `type TipoRespuesta = 'niveles' | 'escala5' | 'texto'`.
  - `interface EntradaPregunta { seccionId: string; texto: string; textoOtro: string; tipo: TipoRespuesta; niveles: string[]; obligatoria: boolean; permiteSinInfo: boolean; aplicaAuto: boolean; aplicaLider: boolean; aplicaEquipo: boolean }`
  - `validarPregunta(e: EntradaPregunta): { ok: true; valor: EntradaPregunta } | { ok: false; error: string }` (recorta textos; texto 1 a 600 caracteres; `niveles` solo con tipo `niveles`, 2 a 6 etiquetas únicas sin distinguir mayúsculas, cada una 1 a 60 caracteres; `permiteSinInfo` no aplica a `texto`; al menos un `aplica*`; `texto` no puede ser obligatoria=true y permiteSinInfo=true a la vez).
  - `interface Persona { id: string; jefeId: string | null }` y `interface Asignacion { tipo: TipoEvaluacion; evaluadorId: string; evaluadoId: string }`.
  - `generarAsignaciones(personas: readonly Persona[]): Asignacion[]` (`personas` ya es el conjunto participante; para cada una: `auto`; si su `jefeId` está en el conjunto y no es ella: `lider` {evaluador: ella, evaluado: jefe} y `equipo` {evaluador: jefe, evaluado: ella}; sin duplicados; orden estable por id).
  - `tiposSinPreguntas(preguntas: readonly { aplicaAuto: boolean; aplicaLider: boolean; aplicaEquipo: boolean }[], asignaciones: readonly Asignacion[]): TipoEvaluacion[]` (los tipos que SÍ aparecen en `asignaciones` pero no tienen ninguna pregunta aplicable).
  - `cicloAbierto(c: { estado: 'borrador' | 'abierto' | 'cerrado'; cierre: string }, hoy: string): boolean` (`estado === 'abierto'` y `hoy <= cierre`; fechas `YYYY-MM-DD`).

- [ ] **Step 1: Escribir los tests (rojo)** en `dominio.test.ts`, nombres exactos:
  - `validarPregunta` acepta una pregunta de niveles válida con 4 etiquetas y recorta espacios.
  - `validarPregunta` rechaza niveles con etiquetas repetidas sin distinguir mayúsculas («Cumplí» y «cumplí»).
  - `validarPregunta` rechaza 1 nivel y 7 niveles, y una etiqueta vacía.
  - `validarPregunta` rechaza tipo `texto` con niveles no vacíos.
  - `validarPregunta` rechaza una pregunta que no aplica a ningún tipo.
  - `validarPregunta` rechaza texto vacío y texto de más de 600 caracteres.
  - `validarPregunta` rechaza `texto` con `obligatoria` y `permiteSinInfo` a la vez.
  - `generarAsignaciones` da autoevaluación a todas, y líder+equipo para cada pareja persona/jefe presentes: con A (sin jefe), B (jefe A), C (jefe A) devuelve 7 asignaciones: auto×3, lider(B→A), lider(C→A), equipo(A→B), equipo(A→C).
  - `generarAsignaciones` ignora un `jefeId` que no está en el conjunto y un `jefeId` igual a su propio id.
  - `generarAsignaciones` no duplica aunque la entrada traiga la misma persona dos veces.
  - `tiposSinPreguntas` devuelve `['lider']` cuando hay asignaciones de líder pero ninguna pregunta aplica a líder.
  - `cicloAbierto` es falso en borrador, falso cerrado, falso con `hoy` posterior a `cierre`, verdadero el mismo día del `cierre`.
- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/evaluaciones/dominio.test.ts`. Esperado: FALLA (módulo no existe).
- [ ] **Step 3: Implementar** las funciones de la sección Interfaces en `dominio.ts` (sin dependencias de servidor; sin `server-only`, para poder usarlas en componentes cliente).
- [ ] **Step 4: Correr** el test del Step 2. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(evaluaciones): dominio puro del banco y los ciclos`.

---

### Task 3: Banco de preguntas (lecturas, acciones, permiso)

**Files:**
- Modify: `lib/rrhh/permissions.ts` (+ su test existente)
- Create: `lib/rrhh/evaluaciones/banco-server.ts`, `lib/rrhh/evaluaciones/banco-actions.ts`, `lib/rrhh/evaluaciones/banco-actions.test.ts`, `lib/rrhh/evaluaciones/banco-server.test.ts`

**Interfaces:**
- Consumes: `validarPregunta`, `EntradaPregunta` (Task 2); molde de guard y de doble de pruebas: `lib/rrhh/pulse/admin-actions.ts`, `lib/rrhh/pulse/doble-supabase.ts`.
- Produces:
  - `puedeAdministrarEvaluaciones(role: RrhhRole): boolean` en `permissions.ts`.
  - `interface PreguntaDelBanco { id: string; seccionId: string; orden: number; activo: boolean; aplicaAuto: boolean; aplicaLider: boolean; aplicaEquipo: boolean; versionId: string; version: number; texto: string; textoOtro: string; tipo: TipoRespuesta; niveles: string[]; obligatoria: boolean; permiteSinInfo: boolean }`; `interface SeccionDelBanco { id: string; nombre: string; orden: number; activo: boolean; preguntas: PreguntaDelBanco[] }`.
  - `getBanco(ambito: Ambito): Promise<SeccionDelBanco[]>` (`server-only`; versión vigente = mayor `version` de cada pregunta; ordenado por sección y pregunta).
  - Acciones (`'use server'`, todas `async`, devuelven `{ ok: true, … } | { ok: false, error: string }`, empiezan por el guard de permiso y empresa como las de Pulse): `guardarSeccion(id: string | null, entrada: { nombre: string }): Promise<Resultado<{ id: string }>>`, `activarSeccion(id, activo)`, `guardarPreguntaBanco(id: string | null, entrada: unknown): Promise<Resultado<{ id: string }>>`, `activarPreguntaBanco(id, activo)`, `moverPreguntaBanco(id, direccion: 'arriba' | 'abajo')` (intercambia `orden` con la vecina de la misma sección), `moverSeccionBanco(id, direccion)`.

- [ ] **Step 1: Tests de permiso y acciones (rojo).** En el test de `permissions` agrega: `admin_rrhh` puede administrar; `analista_rrhh`, `jefatura`, `colaborador` no. En `banco-actions.test.ts` (con el doble de Supabase del molde Pulse) nombres exactos:
  - `guardarSeccion` rechaza a quien no administra.
  - `guardarSeccion` rechaza un nombre repetido en la misma empresa sin distinguir acentos ni mayúsculas.
  - `guardarPreguntaBanco` con `id` nulo crea pregunta y versión 1 con `empresa_id` del ámbito.
  - `guardarPreguntaBanco` sin cambios de contenido sobre una pregunta ya en un ciclo no crea versión.
  - `guardarPreguntaBanco` con cambio de texto sobre una pregunta cuya versión vigente ya está en `rrhh_eval_ciclo_preguntas` crea versión N+1 y deja intacta la N.
  - `guardarPreguntaBanco` con cambio de texto sobre una versión que ningún ciclo usó actualiza la versión en el lugar (no crea otra).
  - `guardarPreguntaBanco` rechaza una pregunta de una sección de otra empresa.
  - `activarPreguntaBanco` solo cambia `activo` y no toca ninguna fila de ciclo.
  - `moverPreguntaBanco` intercambia el orden con la vecina y no hace nada en el extremo.
  - toda acción devuelve error y no escribe cuando el ámbito es consolidado (sin empresa única).
- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/evaluaciones lib/rrhh/permissions` . Esperado: FALLA.
- [ ] **Step 3: Implementar** `puedeAdministrarEvaluaciones`, `getBanco` y las seis acciones. La decisión «¿la versión vigente ya fue copiada a un ciclo?» es una lectura de `rrhh_eval_ciclo_preguntas` por `version_id`. Escrituras con `insertarEnEmpresa`/`escribir…` del cliente con ámbito, igual que Pulse; no uses `.from()`.
- [ ] **Step 4: Test de lectura** en `banco-server.test.ts`: `getBanco` devuelve la versión de mayor número por pregunta y secciones ordenadas; solo filas de la empresa del ámbito.
- [ ] **Step 5: Correr** los tests de Step 2 y 4 más `npx tsc --noEmit`. Esperado: PASS, sin errores de tipos.
- [ ] **Step 6: Commit** `feat(evaluaciones): banco de preguntas con versiones y permiso de administración`.

---

### Task 4: Ciclos (crear, abrir, sincronizar, cerrar)

**Files:**
- Create: `lib/rrhh/evaluaciones/ciclos-server.ts`, `lib/rrhh/evaluaciones/ciclos-actions.ts`, `lib/rrhh/evaluaciones/ciclos-actions.test.ts`, `lib/rrhh/evaluaciones/ciclos-server.test.ts`

**Interfaces:**
- Consumes: `generarAsignaciones`, `tiposSinPreguntas`, `cicloAbierto`, `Persona` (Task 2); `getBanco`/guard (Task 3); `fechaEnHonduras` de `lib/fechas`.
- Produces:
  - `interface CicloResumen { id: string; nombre: string; inicio: string; cierre: string; estado: 'borrador' | 'abierto' | 'cerrado'; abiertoEl: string | null; cerradoEl: string | null; asignaciones: { auto: number; lider: number; equipo: number; enviadas: number } }`
  - `getCiclos(ambito: Ambito): Promise<CicloResumen[]>` (`server-only`, más recientes primero).
  - Acciones `'use server'`: `crearCiclo(entrada: { nombre: string; inicio: string; cierre: string; empresaIds: string[] }): Promise<Resultado<{ ids: string[] }>>` (un ciclo `borrador` por empresa; el usuario debe alcanzar cada empresa), `abrirCiclo(id: string): Promise<Resultado<{ asignaciones: number }>>`, `sincronizarAsignaciones(id: string): Promise<Resultado<{ nuevas: number }>>`, `cerrarCiclo(id: string): Promise<Resultado>`.
  - `abrirCiclo`: exige `borrador`; copia preguntas activas de secciones activas (versión vigente) a `rrhh_eval_ciclo_preguntas` con nombre y orden de sección; lee participantes (`employees`: `estado_laboral = 'activo'`, `email` no vacío, empresa del ciclo; columnas `id, jefe_id`); `generarAsignaciones`; rechaza si `tiposSinPreguntas` no es vacío (mensaje nombra el tipo, p. ej. «No hay preguntas activas para evaluar al líder»); inserta asignaciones con upsert `onConflict: 'ciclo_id,tipo,evaluador_id,evaluado_id', ignoreDuplicates: true`; marca `abierto` y `abierto_el` AL FINAL.
  - `sincronizarAsignaciones`: solo ciclo `abierto`; mismo cálculo; inserta las que faltan; nunca borra ni modifica.

- [ ] **Step 1: Tests (rojo)** en `ciclos-actions.test.ts`, nombres exactos:
  - `crearCiclo` rechaza fechas con `cierre` anterior a `inicio` y nombre vacío.
  - `crearCiclo` con dos empresas crea dos ciclos `borrador`, uno por empresa, con el mismo nombre.
  - `crearCiclo` rechaza una empresa a la que el usuario no tiene alcance.
  - `abrirCiclo` copia solo preguntas activas de secciones activas y guarda el nombre y orden de la sección en la copia.
  - `abrirCiclo` genera 1 auto por participante y líder/equipo por cada pareja válida (misma matriz que el caso de 7 asignaciones de Task 2).
  - `abrirCiclo` no incluye inactivos ni empleados sin correo ni al jefe de otra empresa.
  - `abrirCiclo` rechaza si ya hay un ciclo abierto en la empresa, sin copiar ni insertar nada.
  - `abrirCiclo` rechaza con el nombre del tipo cuando no hay preguntas para «líder», sin copiar ni insertar nada.
  - `abrirCiclo` reintentado tras una falla simulada al insertar asignaciones no duplica copias ni asignaciones y termina `abierto`.
  - `abrirCiclo` sobre un ciclo ya abierto o cerrado devuelve error y no escribe.
  - `sincronizarAsignaciones` agrega la autoevaluación de quien se activó después y las del nuevo par persona/jefe, y no toca las existentes ni sus estados.
  - `sincronizarAsignaciones` en un ciclo cerrado devuelve error.
  - `cerrarCiclo` pasa `abierto` a `cerrado` con `cerrado_el`; sobre un ciclo ya cerrado devuelve error sin escribir.
  - toda acción rechaza a quien no administra y a un ámbito consolidado.
- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/evaluaciones/ciclos-actions.test.ts`. Esperado: FALLA.
- [ ] **Step 3: Implementar** `ciclos-server.ts` y `ciclos-actions.ts` según Interfaces. El conteo de `CicloResumen.asignaciones` sale de `rrhh_eval_asignaciones` del ciclo.
- [ ] **Step 4: Test de lectura** en `ciclos-server.test.ts`: `getCiclos` devuelve solo ciclos de la empresa del ámbito, ordenados, con los conteos por tipo y las enviadas.
- [ ] **Step 5: Correr** los tests de Step 2 y 4 y `npx tsc --noEmit`. Esperado: PASS.
- [ ] **Step 6: Commit** `feat(evaluaciones): ciclos que congelan el banco y generan las asignaciones`.

---

### Task 5: Pantallas de administración y menú

**Files:**
- Create: `app/portales/rrhh/evaluaciones/page.tsx`, `app/portales/rrhh/evaluaciones/banco/page.tsx`, `components/rrhh/evaluaciones/banco-view.tsx`, `components/rrhh/evaluaciones/ciclos-view.tsx`, y un `.test.tsx` para cada vista
- Modify: `lib/rrhh/menu.ts` (+ su test)

**Interfaces:**
- Consumes: `getBanco`, acciones del banco (Task 3); `getCiclos`, acciones de ciclos (Task 4); `puedeAdministrarEvaluaciones`; moldes de pantalla: `components/rrhh/pulse/preguntas-pulse-view.tsx`, `rondas-view.tsx` y sus tests, y `app/portales/rrhh/pulse/page.tsx` para el guard de página (redirige a quien no administra).
- Produces: dos páginas (`/portales/rrhh/evaluaciones` ciclos, `/portales/rrhh/evaluaciones/banco`), componentes `BancoView({ secciones }: { secciones: SeccionDelBanco[] })` y `CiclosView({ ciclos, empresas }: { ciclos: CicloResumen[]; empresas: { id: string; nombre: string }[] })`, y la entrada de menú «Evaluaciones» visible solo si `puedeAdministrarEvaluaciones(role)`.

- [ ] **Step 1: Tests de vista (rojo).** `banco-view.test.tsx`: muestra las secciones y preguntas con las etiquetas Auto / Líder / Equipo según corresponda; el botón «Desactivar» llama a `activarPreguntaBanco(id, false)`; el formulario de pregunta con niveles repetidos muestra el error de `validarPregunta` y no llama a la acción; «Subir»/«Bajar» llaman a `moverPreguntaBanco`; la pregunta desactivada se muestra atenuada con «Activar». `ciclos-view.test.tsx`: lista ciclos con estado y conteos por tipo; «Abrir ciclo» solo en borrador y «Cerrar ciclo» solo en abierto, ambos con confirmación; «Actualizar asignaciones» solo en abierto; el error de una acción se muestra en pantalla. Menú: la entrada aparece para `admin_rrhh` y no para `analista_rrhh`, `jefatura`, `colaborador`.
- [ ] **Step 2: Correr** los tests nuevos. Esperado: FALLA.
- [ ] **Step 3: Implementar** las vistas y páginas con los tokens del portal (no copiar colores de la plataforma de referencia). El formulario de pregunta usa `validarPregunta` del lado del cliente para el mensaje inmediato, y las acciones validan de nuevo. Cada acción: `useTransition`, error visible, `router.refresh()` al terminar, como en las vistas de Pulse.
- [ ] **Step 4: Menú**: agrega la entrada en `lib/rrhh/menu.ts` junto a Desempeño/Pulse, con su test.
- [ ] **Step 5: Correr** `npx vitest run components/rrhh/evaluaciones lib/rrhh/menu` y `npx tsc --noEmit` y `npx eslint components/rrhh/evaluaciones app/portales/rrhh/evaluaciones lib/rrhh/evaluaciones`. Esperado: PASS y sin errores (salvo fallas conocidas del entorno).
- [ ] **Step 6: Commit** `feat(evaluaciones): pantallas del banco y de los ciclos`.

---

### Task 6: Documentación operativa y orden de despliegue

**Files:**
- Create: `docs/operacion/evaluaciones-360-parte1.md`
- Modify: `docs/operacion/migraciones-corridas.md` (la fila de Task 1, con el orden)

**Interfaces:** ninguna.

- [ ] **Step 1: Escribir** `evaluaciones-360-parte1.md` en el estilo de `docs/operacion/firma-configurar-tareas.md`: qué entrega la parte 1 (y qué no: nadie puede responder todavía), cómo crear secciones y preguntas, la regla de versiones, cómo crear/abrir/cerrar un ciclo, qué hace «Actualizar asignaciones», el límite «un ciclo abierto por empresa», y que `rrhh_evaluaciones` y el flujo actual siguen igual.
- [ ] **Step 2: Orden de despliegue** en la fila de `migraciones-corridas.md` y en el documento: correr `20261211000000_evaluaciones360_banco_ciclos.sql` y `verificar-20261211-evaluaciones360-banco-ciclos.sql` ANTES del despliegue; verificación posterior: crear una sección y una pregunta, crear y abrir un ciclo de prueba, y cerrarlo.
- [ ] **Step 3: Correr** `npx vitest run lib/rrhh/evaluaciones components/rrhh/evaluaciones lib/empresas` y `npx tsc --noEmit`. Esperado: PASS, salvo fallas conocidas del entorno.
- [ ] **Step 4: Commit** `docs(evaluaciones): operación de la parte 1`.
