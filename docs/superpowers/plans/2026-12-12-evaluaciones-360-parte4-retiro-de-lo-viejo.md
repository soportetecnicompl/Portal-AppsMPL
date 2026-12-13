# Evaluaciones 360, parte 4: retiro de lo viejo (solo lectura). Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** El flujo viejo de evaluaciones de desempeño y de autoevaluación queda en solo lectura: no se puede crear, calificar, enviar, firmar ni borrar nada nuevo, no hay avisos ni pendientes sobre él, y lo ya hecho (incluidas las firmas) sigue consultable como «Evaluaciones anteriores». Las amonestaciones, que viven en la misma pantalla, NO cambian. Todo es reversible con una sola constante.

**Architecture:** Una constante única `EVALUACIONES_ANTERIORES_SOLO_LECTURA` y un mensaje en `lib/rrhh/desempeno.ts` (módulo puro, importable desde acciones y vistas). Las siete acciones de evaluación vieja la consultan justo después de su guard. La vista recibe `soloLectura` y oculta lo que escribe. Se apagan el recordatorio de firma por correo y el pendiente «Autoevaluación pendiente». No se borra código, tablas ni datos; no hay migración.

**Tech Stack:** Next.js 16 App Router, Supabase, Vitest, Tailwind con los tokens del portal.

**Spec:** `docs/superpowers/specs/2026-12-11-evaluaciones-360-design.md` (decisión 7 «Datos antiguos», parte 4 de la entrega, riesgo «Dos flujos conviviendo»). Decisión del dueño de esta parte (2026-12-12): «Solo ocultar y dejar lectura».

## Global Constraints

- Nunca push, PR ni merge. Nada contra producción. **No hay migración.** No se borra ningún archivo ni dato, ni se toca una evaluación o firma existente.
- Las amonestaciones (`registrarAmonestacion`, `registrarDescargo`, `eliminarAmonestacion`, `amonestaciones-view.tsx`, la pestaña `?ver=disciplina`, la tarjeta de amonestaciones de la ficha) NO se tocan ni se bloquean.
- `getPoliticaAutoevaluacion` (`lib/rrhh/politicas.ts`), `lib/rrhh/autoevaluacion.ts` y `lib/rrhh/desempeno.ts` (tipos y funciones puras) se conservan: el módulo nuevo y las lecturas los usan. Solo se AÑADE a `desempeno.ts`.
- Un archivo `'use server'` exporta solo funciones `async`. Los componentes cliente solo hacen `import type` de módulos `server-only`.
- El bloqueo va DESPUÉS del guard de la acción (`requireRrhhPerms` o el que ya use) y ANTES de cualquier lectura o escritura de la base: los tests de fuente existentes comprueban que el guard va primero. No agregues lecturas sin ámbito: `lib/rrhh/alcance-sin-ambito.test.ts` cuenta apariciones.
- Español con tuteo (nunca voseo), sin emojis; tokens `brand-*`, `ink-*`, `success-*`.
- Commits: `git -c user.name=soportetecnicompl -c user.email=soportetecnico@mpl.hn commit -m "..." -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"`. `.superpowers/` está ignorado: no usar `git add -f`.
- Fallas conocidas del entorno, ignorar: tests con CRLF (`edicion*.test.ts`, `contratos-documento-server.test.ts`), vistas con `localStorage.clear is not a function`, `.next/types/validator.ts` en `tsc`.

## Decisiones de la parte 4 (del redactor, no del dueño)

- **Menú:** la entrada «Desempeño» / «Mi desempeño» se QUEDA con su nombre, porque aloja las amonestaciones; lo que cambia es la pestaña de evaluaciones, que pasa a «Evaluaciones anteriores». Ocultar la entrada dejaría las amonestaciones sin acceso.
- **Pestaña y página:** la pestaña «Evaluaciones» pasa a «Evaluaciones anteriores» con un aviso arriba: «Las evaluaciones anteriores se conservan solo para consulta. Para evaluar, firmar o hacer tu autoevaluación usa Mis evaluaciones», con enlace a `/portales/rrhh/mis-evaluaciones` para todos y, solo para `puedeAdministrarEvaluaciones`, a `/portales/rrhh/evaluaciones`.
- **Quién ve el histórico:** el mismo alcance de hoy (lecturas sin cambio).
- **Evaluaciones viejas a medio hacer (borrador o enviada sin firmar):** quedan como están, sin poder avanzar. Se muestran con una etiqueta «Sin completar (flujo anterior)» en lugar de botones. Quien necesitara firmar una enviada tendría que reactivar la constante (decisión del dueño, documentada).
- **Correos:** se apaga el recordatorio diario de firma de evaluaciones viejas (retorno temprano con ceros) porque pediría firmar algo que ya no se puede firmar. El aviso inmediato de «evaluación enviada» desaparece solo porque `enviarEvaluacion` queda bloqueada.
- **Pendientes:** deja de aparecer «Autoevaluación pendiente».

## Review Focus

Entradas que el spec implica pero ninguna tarea ejercería sola; cada una tiene su prueba en la tarea indicada:

1. Llamar directamente a cualquiera de las siete acciones viejas (aunque la pantalla esté oculta): devuelve el error claro y NO toca la base, para cada una (Task 1).
2. Las acciones de amonestaciones siguen funcionando exactamente igual (Task 1).
3. Una evaluación vieja firmada se sigue viendo completa, con «firmada <fecha>» y su comparación, sin botones de escribir (Task 2).
4. Una evaluación vieja enviada sin firmar muestra su etiqueta y ningún botón de firmar (Task 2).
5. El colaborador que solo tenía autoevaluaciones abiertas no ve ya el bloque de autoevaluación ni recibe pendiente (Task 2 y 3).
6. El cron de avisos diarios sigue corriendo sin error y sin enviar recordatorios de firma (Task 3).
7. Con la constante en `false` todo vuelve a funcionar (los tests de bloqueo cubren ambos valores sin tocar el archivo real) (Task 1 y 2).
8. El menú conserva «Desempeño» y «Mis evaluaciones» en su orden, para todos los roles (Task 2).

---

## File Structure

- Modify `lib/rrhh/desempeno.ts` (constante y mensaje), `lib/rrhh/desempeno-actions.ts`, `lib/rrhh/autoevaluacion-actions.ts` (+ sus tests).
- Modify `components/rrhh/evaluaciones-view.tsx`, `components/rrhh/desempeno-de-la-ficha.tsx`, `app/portales/rrhh/desempeno/page.tsx` (+ tests, incluido `components/rrhh/botones-tactiles-confirmaciones.test.tsx`).
- Modify `lib/rrhh/avisos-server.ts`, `lib/rrhh/pendientes-server.ts`, `lib/rrhh/tablero.ts` (+ tests).
- Create `docs/operacion/evaluaciones-360-parte4.md`.

---

### Task 1: El bloqueo en las acciones viejas

**Files:**
- Modify: `lib/rrhh/desempeno.ts`, `lib/rrhh/desempeno-actions.ts`, `lib/rrhh/autoevaluacion-actions.ts`, `lib/rrhh/desempeno-actions.test.ts`, `lib/rrhh/autoevaluacion-actions.test.ts`

**Interfaces:**
- Produces en `lib/rrhh/desempeno.ts` (puro, no `'use server'`): `export const EVALUACIONES_ANTERIORES_SOLO_LECTURA = true`, `export const MENSAJE_EVALUACIONES_ANTERIORES = 'Esta evaluación pertenece al flujo anterior y ya no se puede modificar. Usa Mis evaluaciones.'` y `export function bloqueoEvaluacionesAnteriores(activo: boolean = EVALUACIONES_ANTERIORES_SOLO_LECTURA): { ok: false; error: string } | null` (devuelve el fallo si `activo`, `null` si no).
- Las acciones que se bloquean, cada una con su guard intacto y, justo después, `const bloqueo = bloqueoEvaluacionesAnteriores(); if (bloqueo) return bloqueo` (conserva su tipo de retorno: confirma en cada una que el fallo cabe en su `Resultado`; si una devuelve otra forma, adapta al tipo existente sin cambiar el texto): `crearEvaluacion`, `guardarRespuesta`, `enviarEvaluacion`, `firmarEvaluacion`, `eliminarEvaluacion` (en `desempeno-actions.ts`) y `guardarAutoevaluacion`, `enviarAutoevaluacion` (en `autoevaluacion-actions.ts`). Las tres de amonestaciones no cambian.
- [ ] **Step 1: Tests (rojo)**, nombres exactos:
  - `bloqueoEvaluacionesAnteriores devuelve el mensaje con la constante activa y null apagada` (parametrizado con `true`/`false`).
  - `cada acción de evaluación vieja devuelve el mensaje y no toca la base` (una por acción: las siete, con el doble de Supabase y aserción de cero llamadas a la base).
  - `las acciones de amonestaciones no consultan el bloqueo` (test de fuente: el cuerpo de las tres no contiene `bloqueoEvaluacionesAnteriores`).
  - `el bloqueo va después del guard y antes de leer la base` (test de fuente en el estilo de los existentes, para las siete).
  - los tests de fuente existentes siguen pasando (ajusta su regex solo si el nuevo orden los rompe, sin debilitarlos).
- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/desempeno-actions.test.ts lib/rrhh/autoevaluacion-actions.test.ts lib/rrhh/alcance-sin-ambito.test.ts`. Esperado: FALLA.
- [ ] **Step 3: Implementar** la constante, la función y los siete guards.
- [ ] **Step 4: Correr** esos tests y `npx tsc --noEmit`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(evaluaciones): las acciones del flujo anterior quedan en solo lectura`.

---

### Task 2: Pantallas: histórico en solo lectura

**Files:**
- Modify: `components/rrhh/evaluaciones-view.tsx`, `components/rrhh/desempeno-de-la-ficha.tsx`, `app/portales/rrhh/desempeno/page.tsx`, y sus tests (incluido `components/rrhh/botones-tactiles-confirmaciones.test.tsx`); `lib/rrhh/menu.test.ts` solo si algo lo exige.

**Interfaces:**
- Consumes: Task 1 (`EVALUACIONES_ANTERIORES_SOLO_LECTURA`, `MENSAJE_EVALUACIONES_ANTERIORES`).
- Produces: `EvaluacionesView` gana la prop `soloLectura: boolean`; con `true` oculta el formulario de crear, la calificación editable, «Enviar al colaborador», borrar y «Firmar mi evaluación», y muestra en su lugar, para evaluaciones en borrador o enviadas sin firmar, la etiqueta «Sin completar (flujo anterior)»; las firmadas muestran «Firmada <fecha>» como hoy, y la comparación sigue visible cuando ya existía. La página `desempeno/page.tsx` pasa `soloLectura={EVALUACIONES_ANTERIORES_SOLO_LECTURA}`, renombra la pestaña y el título de evaluaciones a «Evaluaciones anteriores», muestra el aviso de «Decisiones de la parte 4» con los enlaces (el de administración solo si `puedeAdministrarEvaluaciones`), deja de renderizar `MiAutoevaluacionView` y pasa `puedeCrear=false` cuando la constante está activa. `DesempenoDeLaFicha`: título «Evaluaciones anteriores» y quita el enlace «Crear una» (conserva «Ver todas» y «firmada <fecha>»). Amonestaciones intactas.
- [ ] **Step 1: Tests de vista (rojo)**, nombres exactos:
  - `con soloLectura no hay botones de crear, calificar, enviar, borrar ni firmar` (una aserción por botón sobre fixtures de borrador, enviada y firmada).
  - `con soloLectura una evaluación sin completar muestra su etiqueta y una firmada conserva su fecha y su comparación`.
  - `sin soloLectura la vista se comporta como antes` (los tests existentes de acciones siguen pasando con `soloLectura={false}`).
  - `la ficha muestra Evaluaciones anteriores sin el enlace Crear una y conserva Ver todas y las amonestaciones`.
  - `la página muestra el aviso, no renderiza la autoevaluación y solo ofrece el enlace de administración a quien administra` (test de fuente o de render en el estilo de las páginas existentes).
  - `el menú conserva Desempeño y Mis evaluaciones en su orden para todos los roles` (los tests del menú existentes, sin cambiar sus expectativas).
- [ ] **Step 2: Correr** `npx vitest run components/rrhh lib/rrhh/menu.test.ts`. Esperado: FALLA.
- [ ] **Step 3: Implementar**.
- [ ] **Step 4: Correr** los tests, `npx tsc --noEmit` y `npx eslint components/rrhh app/portales/rrhh/desempeno`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(evaluaciones): las evaluaciones anteriores se muestran solo para consulta`.

---

### Task 3: Avisos y pendientes

**Files:**
- Modify: `lib/rrhh/avisos-server.ts`, `lib/rrhh/pendientes-server.ts`, `lib/rrhh/tablero.ts`, y sus tests (`avisos-server.test.ts`, `avisos.test.ts` si cambia, `pendientes-server.test.ts`, `tablero.test.ts`)

**Interfaces:**
- Consumes: Task 1 (`EVALUACIONES_ANTERIORES_SOLO_LECTURA`).
- Produces: `correrRecordatoriosDeFirma` retorna al inicio, con la constante activa, `{ enviados: 0, fallidos: [], omitidos: [], evaluados: 0 }` (la forma real del tipo existente: confírmala leyendo la función) sin leer la base ni enviar nada; el cron `app/api/rrhh/avisos-diarios/route.ts` sigue funcionando. `pendientes-server.ts` y `tablero.ts` dejan de generar el pendiente «Autoevaluación pendiente» con la constante activa (el campo `autoevaluaciones` del tablero queda como lista vacía para no cambiar su tipo; si el pendiente se quita por completo, conserva la forma que usan los tests existentes).
- [ ] **Step 1: Tests (rojo)**, nombres exactos:
  - `correrRecordatoriosDeFirma con el flujo anterior en solo lectura no lee la base ni envía correos y devuelve ceros`.
  - `correrRecordatoriosDeFirma con el flujo anterior activo (constante en false) sigue enviando como antes` (parametriza con la función interna o inyecta el valor, sin editar la constante real; si el diseño actual no lo permite, extrae un parámetro con valor por defecto).
  - `el tablero no incluye el pendiente de autoevaluación con la constante activa` y `con la constante apagada lo incluye como antes`.
  - `pendientes-server no consulta las autoevaluaciones con la constante activa`.
- [ ] **Step 2: Correr** `npx vitest run lib/rrhh`. Esperado: FALLA.
- [ ] **Step 3: Implementar** los retornos tempranos y la omisión del pendiente.
- [ ] **Step 4: Correr** `npx vitest run lib/rrhh` y `npx tsc --noEmit`. Esperado: PASS salvo fallas conocidas del entorno.
- [ ] **Step 5: Commit** `feat(evaluaciones): sin recordatorios ni pendientes del flujo anterior`.

---

### Task 4: Documentación operativa

**Files:**
- Create: `docs/operacion/evaluaciones-360-parte4.md`
- Modify: `docs/operacion/evaluaciones-360-parte3b.md` (puntero al final)

**Interfaces:** ninguna.

- [ ] **Step 1: Escribir** `evaluaciones-360-parte4.md` con lo que el código HACE (léelo antes): qué queda en solo lectura y qué NO (amonestaciones, lecturas, firmas existentes); el mensaje que ve quien llama una acción vieja; cómo se ve la pantalla y la ficha; qué se apagó (recordatorio de firma por correo, pendiente de autoevaluación) y por qué; el caso de las evaluaciones viejas a medio hacer y cómo reactivarlas (cambiar la constante a `false` y redesplegar: restaura acciones, botones, recordatorios y pendientes); que no hay migración ni datos tocados; límites honestos (hay evaluaciones enviadas sin firmar que ya nadie podrá firmar mientras la constante esté activa; la entrada de menú «Desempeño» se mantiene por las amonestaciones; el código viejo sigue en el repositorio a propósito y su retiro definitivo es una decisión aparte para cuando las nuevas evaluaciones se hayan usado con datos reales); prueba de humo (entrar a Desempeño, ver el aviso y «Evaluaciones anteriores», confirmar que no hay botones de escribir, abrir una firmada y ver su fecha, registrar una amonestación de prueba para confirmar que sigue funcionando, y comprobar que el colaborador sin autoevaluaciones abiertas no recibe pendiente); y qué revisar antes de borrar el código viejo definitivamente (lista, sin hacerlo).
- [ ] **Step 2: Correr** `npx vitest run lib/rrhh components/rrhh lib/empresas lib/operacion` y `npx tsc --noEmit`. Esperado: PASS salvo fallas conocidas del entorno.
- [ ] **Step 3: Commit** `docs(evaluaciones): operación de la parte 4`.
