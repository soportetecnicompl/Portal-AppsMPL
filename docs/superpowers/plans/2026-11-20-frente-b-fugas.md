# Frente B — las fugas de ámbito del módulo de RRHH

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** cerrar las cinco fugas de ámbito que el informe del 2026-11-17 encontró en RRHH, dejar medida la superficie que falta para el PR 2, y —esto es lo que hace distinto a este archivo— que el estado de cada tarea sea comprobable desde afuera en vez de prometido.

**Architecture:** las cinco fugas son la misma clase de error visto desde cinco ángulos: el ÁMBITO recorta de qué empresas son las filas y el ALCANCE de qué personas, y cada fuga nació de confundirlos o de aplicar solo uno. El arreglo nunca inventa un mecanismo nuevo: usa los que el repositorio ya tiene —`clienteConAmbito`, `empresaDelColaborador`, `motivoSinEmpresaActiva`, `TABLAS_CON_EMPRESA`— y cuando uno falta, lo agrega en un lugar (`lib/rrhh/paginar.ts`) en vez de copiarlo.

**Tech Stack:** Next.js 15 (App Router, Server Components, Server Actions), TypeScript, Supabase con service role key (sin RLS), zod 4, vitest.

**Spec:** `docs/superpowers/plans/2026-11-20-plan-maestro.md` (etapa 7) y su `-detalle.md`. Los hallazgos originales: H2, H2bis, H7, H8, H17, H18, H19.

---

## La regla de marcado

Esta sección es la razón por la que este archivo existe, así que va antes que el plan y no en la cola.

**La regla.** Cuando una tarea se mergea, las casillas de ESA tarea se marcan EN EL MISMO COMMIT, junto con su `**Commit:**`. No en una pasada de limpieza después, no «cuando termine el frente». El commit que cierra el trabajo es el que mueve la casilla.

**Por qué no alcanza con escribirla.** Ya se escribió antes, como recomendación en la cola de un plan, y así falló. Medido hoy sobre este repositorio:

| | Planes | Casillas sin marcar | Marcadas |
|---|---|---|---|
| Septiembre y octubre de 2026 | 17 | **1 170** | 0 |
| Todos los planes anteriores a este frente | 32 | **1 759** | 138 |

El plan maestro habla de «711 casillas de los nueve planes de septiembre y octubre». No pude reproducir ese recorte: hay varios subconjuntos de nueve archivos que suman 711, y ninguno se distingue de los otros. Lo que sí se mide sin ambigüedad es lo de la tabla, y es peor que la cifra citada. En veintinueve de esos treinta y dos planes no hay UNA sola casilla marcada: no es que el marcado se haya atrasado, es que nunca ocurrió.

**Qué lo hace cumplir.** `lib/operacion/plan-frente-b.test.ts`, que corre con la suite y no necesita credenciales. Para cada `### Task` de este archivo evalúa su **testigo** —una condición sobre el código, no sobre este documento— y exige las dos direcciones:

- testigo **verdadero** → todas sus casillas en `[x]` **y** un `**Commit:**` escrito;
- testigo **falso** → todas sus casillas en `[ ]` **y** ningún commit.

Así, mergear el trabajo sin tocar este archivo pone la suite en rojo, y marcar una casilla sin haber hecho el trabajo también. Las dos mentiras fallan, que es lo que una recomendación no podía lograr.

**Qué es un testigo.** Una condición mecánica que distingue «hecha» de «no hecha», en una de dos formas:

```
**Testigo:** `ruta/al/archivo.ts` contiene `una cadena que solo existe después del arreglo`
**Testigo:** `ruta/al/archivo.sql` existe
```

La disciplina es la misma que la de `supabase/migrations/verificar-estado-base.sql`: **no alcanza con nombrar algo que la tarea toca, tiene que ser algo que ANTES no estaba.** Un testigo que ya era verdadero antes de empezar no verifica nada, y el test que lo usa pasa en verde sobre trabajo sin hacer.

---

## Global Constraints

- **No hay RLS en ningún módulo.** Todo consulta con la service role key, así que el filtro de empresa vive entero en TypeScript: si una consulta no lo lleva, no hay segunda línea de defensa.
- **`clienteConAmbito` (`lib/empresas/cliente.ts`) es la única puerta** a una tabla con `empresa_id`.
- **`alcanzaA` NO es un filtro de empresa.** Con alcance `'todos'` devuelve true para cualquier id del grupo. Toda lectura por un id que venga de la petición necesita ADEMÁS una lectura con ámbito.
- **Cada test nuevo se valida con mutation testing deliberado** antes del commit: se rompe a mano lo que el test dice proteger y se comprueba que falla. Un test que no se rompió nunca no se sabe si protege.
- **Los tests estructurales quitan los comentarios antes de buscar.** Este repositorio ya cometió tres veces el error de un grep que un comentario satisfacía.
- **Las migraciones se aplican a mano** en el SQL Editor de Supabase, y el SQL va **antes** del merge. Un verificador es UNA sola consulta: el editor muestra el resultado del último select y no muestra los NOTICE.
- **Español** con acentos en identificadores nuevos, comentarios, mensajes de interfaz y de commit.

## Review Focus

Cuatro cosas que ninguna tarea ejercita por sí sola y que muerden a una persona real.

1. **Una garantía que vive solo en el llamador no es una garantía.** Es la forma exacta que tenía H2: la ruta de impresión del contrato «sabía» que el id venía de la ficha, hasta que alguien escribió el UUID a mano. — Tasks B1 y B2.
2. **Un recorte silencioso no se ve.** PostgREST corta en 1 000 filas con `error: null`, y una lista corta se ve igual que una completa. El modo de falla no es «se cayó», es «el número salió mal». — Task B5.
3. **Un verificador que puede dar verde por vacío no verifica nada.** Si los roles `anon` y `authenticated` no existen, contar sus privilegios da cero y parece correcto. — Task G1.
4. **Un guardián demasiado laxo es peor que no tenerlo**, porque da confianza falsa: buscar `revoke all` en cualquier parte del archivo pasa en verde con una tabla descubierta. — Task G2.

---

## Alcance medido

Contado sobre `main` el 2026-11-21, con los comentarios quitados.

| Qué | Medido | Lo que decía el plan |
|---|---|---|
| Llamadas directas a `alcanzaA(` | **44** en 22 archivos | 45 |
| De esas, deuda del PR 2 (categoría `c`) | **20** | sin medir |
| Tablas creadas antes del 2026-09-10 | **50** | 31 |
| Tablas creadas desde el 2026-09-10 | **28** | sin medir |
| Consultas de catálogo fuera del cliente, al cerrar | **0 / 0 / 0** | 0 / 1 / 0 |

Los cuatro números del plan que se pudieron contrastar estaban mal. No es anecdótico: es el mismo defecto de método que las casillas sin marcar —una cifra escrita una vez y nunca vuelta a medir— y por eso cada tarea de abajo lleva su conteo dentro del comando de verificación.

## Estructura de archivos

**Se crean:**

| Archivo | Responsabilidad |
|---|---|
| `lib/rrhh/paginar.ts` | El bucle de páginas de 1 000, una sola vez, con el orden obligatorio |
| `lib/rrhh/alcance-sin-ambito.ts` | El censo de las 44 llamadas a `alcanzaA`, con su categoría |
| `lib/empresas/rls-tablas-nuevas.test.ts` | El guardián de RLS, `revoke` y `grant` por tabla nueva |
| `lib/operacion/plan-frente-b.test.ts` | El guardián de la regla de marcado de este archivo |
| `supabase/migrations/20261121000000_nomina_catalogo_rls.sql` | La correctiva de H8 |
| `supabase/migrations/verificar-20261121-nomina-catalogo.sql` | Su verificador, de una sola consulta |
| `supabase/migrations/verificar-b3-catalogos.sql` | El previo al despliegue de los catálogos |

**Se modifican, y conviene saber por qué:** `lib/empresas/cliente.ts` (su `eq` acepta `boolean`), `lib/empresas/tablas.ts` (entran los tres catálogos), `lib/rrhh/alcance.ts` (la advertencia de cabecera), `lib/rrhh/ambito-escrituras.test.ts` y `lib/rrhh/puesto-banda.test.ts` (sus propiedades se reexpresan, no se aflojan).

---

### Task B1: H2 — el contrato impreso deja de salir por URL desde otra empresa

**Estado:** cerrada · **Commit:** `3c8aacf`
**Testigo:** `lib/rrhh/contratos-documento-server.ts` contiene `.tabla('rrhh_contratos_documento', COL_DOCUMENTO)`

**Files:** `lib/rrhh/contratos-documento-server.ts`, `lib/rrhh/contratos-documento-server.test.ts`, `app/portales/rrhh/contratos/[id]/imprimir/page.tsx`, `app/portales/rrhh/colaboradores/[id]/page.tsx`

**Qué cerró.** `getContratoDocumento` comprobaba compensación y alcance y nada más. Con alcance `'todos'`, alguien de una empresa del grupo que conociera el UUID de un contrato de otra veía el documento entero con el sueldo. Era la única fuga de compensación alcanzable navegando.

- [x] Agregar el tercer corte después del `alcanzaA`: leer al dueño con `empresaDelColaborador(clienteConAmbito(ambito), dueno)`.
- [x] Devolver `null` y no un error: la página hace `notFound()`, y distinguir «no existe» de «existe y no podés verlo» filtra información.
- [x] Cambiar la firma para que `tsc` obligue a los dos llamadores.
- [x] Cuatro tests de comportamiento con un doble que SÍ filtra, más tres estructurales sobre las páginas.
- [x] Mutation testing: borrar la línea del ámbito, quitarlo de cada llamada, y dejarlo solo en un comentario.

**El testigo cambió el 2026-11-21, y conviene decir por qué.** Era
`empresaDelColaborador(clienteConAmbito(ambito), dueno)`: la defensa que B1 pudo poner, que leía al
dueño CON ámbito después de traer el documento y lo descartaba en el servidor. Era lo único posible
entonces, porque `rrhh_contratos_documento` no tenía columna de empresa.

La Task C-A3 del plan maestro se la llevó, y no por descuido: la migración `20261121000001` le dio
columna propia a la tabla, así que el corte bajó a la consulta y el cuerpo con el salario ya no sale
de la base. La comprobación de alcance contra el dueño se quedó ADEMÁS, no en vez.

El guardián hizo exactamente lo que existe para hacer: se puso rojo cuando el testigo dejó de ser
verdadero. Lo que corresponde en ese caso —y lo dice la sección de la regla de marcado— es mirar si
la tarea se deshizo o si el testigo apunta mal. Acá apuntaba mal: H2 está MÁS cerrada que antes, y
el testigo nuevo nombra la defensa en vigor. Lo que no se hace nunca es bajar el testigo a algo que
ya era verdadero antes del arreglo para que el test deje de molestar.

**Verificación (pegar tal cual):**

```bash
npx vitest run lib/rrhh/contratos-documento-server.test.ts lib/rrhh/contratos-documento-ambito.test.ts && npx tsc --noEmit
```

### Task B5: H17 — las lecturas de lote del cron van paginadas

**Estado:** cerrada · **Commit:** `22346e5`
**Testigo:** `lib/rrhh/paginar.ts` contiene `export async function leerPaginado`

**Files:** `lib/rrhh/paginar.ts`, `lib/rrhh/saldo-server.ts`, `lib/rrhh/avisos-server.ts`, `lib/rrhh/padron-visible-server.ts`, `lib/rrhh/saldo-server.test.ts`, `lib/rrhh/avisos-server.test.ts`

**Qué cerró.** PostgREST recorta en 1 000 filas con `error: null`. `rrhh_ausencias` guarda una fila por día tomado y se lee sin filtro de fecha: el tope se cruza por el PASO DEL TIEMPO, no porque el grupo crezca, y cuando se cruce el saldo sale inflado sin que nada falle.

- [x] Extraer el bucle a `lib/rrhh/paginar.ts`, recibiendo una FUNCIÓN que arma la consulta —así la llamada `db.tabla(...)` se queda escrita en el cuerpo, que es lo que los guardianes de ámbito leen—.
- [x] Paginar las tres lecturas de `getSaldosDelPadron`, las dos del padrón de avisos y `getClavesEnviadas`, esta última ordenada por `clave` porque esa tabla no tiene `id`.
- [x] Hacer que el doble de `saldo-server.test.ts` simule el tope: sin eso, el test pasa en verde sobre el código roto.
- [x] Mutation testing: sin `order`, con una sola página, con el corte en `<=`, y con la lectura entera.

**Verificación (pegar tal cual):**

```bash
npx vitest run lib/rrhh/saldo-server.test.ts lib/rrhh/avisos-server.test.ts lib/rrhh/ambito-escrituras.test.ts
```

### Task B6: H7 — Trámites deja de contradecir la franja del consolidado

**Estado:** cerrada · **Commit:** `9fcf00e`
**Testigo:** `lib/rrhh/tramites/admin-actions.ts` contiene `motivoSinEmpresaActiva(g.ctx.ambito)`

**Files:** `lib/rrhh/tramites/tramites-actions.ts`, `lib/rrhh/tramites/admin-actions.ts`, sus dos tests, `lib/rrhh/tramites/permiso-server.test.ts`, `PENDIENTES.md`

**Qué cerró.** De las cinco escrituras del módulo, solo `comentarTramite` pedía `motivoSinEmpresaActiva`. En consolidado se podía APROBAR un trámite —irreversible— y no se podía COMENTARLO.

- [x] Seis cerrojos, después del guard y de las validaciones puras y ANTES de leer nada.
- [x] El cerrojo va en la ACCIÓN y no en la capa server: `aprobarPermisoEn` y `emitirConstanciaEn` siguen siendo correctas con ámbito consolidado, y ponerlo abajo las dejaría lanzando a mitad de camino.
- [x] Dejar escrito en las dos cabeceras qué NO lleva cerrojo y por qué: las lecturas, y las plantillas, que son una tabla global por diseño.
- [x] Mutation testing uno por uno: quitando cada cerrojo cae exactamente el test que le corresponde.

**Verificación (pegar tal cual):**

```bash
npx vitest run lib/rrhh/tramites/ && grep -c 'const sinEmpresa = motivoSinEmpresaActiva(' lib/rrhh/tramites/tramites-actions.ts lib/rrhh/tramites/admin-actions.ts
```

### Task B3: H18 — los tres catálogos de RRHH entran a `TABLAS_CON_EMPRESA`

**Estado:** cerrada · **Commit:** `8dc2cba`
**Testigo:** `lib/empresas/tablas.ts` contiene `'rrhh_centros_costo',`

**Files:** `lib/empresas/tablas.ts`, `lib/empresas/cliente.ts`, `lib/rrhh/catalogos.ts`, `lib/rrhh/directorio-server.ts`, `lib/rrhh/actions.ts`, `lib/rrhh/contratos-documento-server.ts`, `lib/rrhh/tramites/constancia-server.ts`, `lib/rrhh/analitica/analitica-server.ts`, `lib/rrhh/ambito-escrituras.test.ts`, `lib/rrhh/puesto-banda.test.ts`

**Qué cerró.** Las tres tablas tenían `empresa_id` NOT NULL desde el Incremento 1 y el guardián no las miraba. En ese hueco ya había entrado una consulta sin filtro: el directorio leía dos catálogos enteros, de todas las empresas.

- [x] Agregarlas a `TABLAS_CON_EMPRESA` y a `IDENTIDAD_DE_LA_TABLA`.
- [x] Migrar las catorce consultas. En el directorio, NO volver a meter embebidos: fallan con PGRST201 porque hay dos FKs entre `employees` y cada catálogo.
- [x] Las tres altas por `insertarEnEmpresa` y no por `insertar`, que lanza en consolidado (ver Task B8).
- [x] `Builder.eq` acepta `boolean`, porque los tres se leen con `.eq('activo', true)`.
- [x] Reexpresar los guardianes que leían el fuente, sin aflojar su propiedad (ver Task B7).
- [x] Mutation testing: devolver una lectura a `.from()`, y sacar una tabla de la lista para que el compilador la rechace.

**Verificación (pegar tal cual):**

```bash
npx vitest run lib/empresas/tablas.test.ts lib/rrhh/puesto-banda.test.ts lib/rrhh/ambito-escrituras.test.ts
for t in rrhh_departamentos rrhh_puestos rrhh_centros_costo; do
  printf "%s: " "$t"
  grep -ro ".from('$t')" --include=*.ts --include=*.tsx lib app | grep -v '\.test\.' | wc -l
done   # tiene que dar 0, 0 y 0
```

**SQL antes del despliegue:** `supabase/migrations/verificar-b3-catalogos.sql`. Si `empresa_id` estuviera nulo, los tres catálogos aparecerían VACÍOS en producción —en SQL ni `=` ni `in` alcanzan un NULL— y se vería como una caída del módulo.

### Task B4: H19 — la analítica baja el cerrojo del conjunto a la consulta

**Estado:** cerrada · **Commit:** `a2c4383`
**Testigo:** `lib/rrhh/analitica/analitica-server.ts` contiene `type TablaDeLaFoto`

**Files:** `lib/rrhh/analitica/analitica-server.ts`, `lib/rrhh/analitica/analitica-server.test.ts`, `lib/empresas/tablas.ts`

**Qué cerró.** Contratos, evaluaciones y procesos salían de la base para todo el grupo y lo único que los descartaba era `soloDelConjunto`, en memoria.

- [x] Acotar las tres lecturas con `in('employee_id', …)` usando los ids que ya estaban calculados, troceados de a 200 porque el `in` viaja en la URL.
- [x] Dejar el cerrojo en memoria como SEGUNDO: es la red por si el primero se pierde en una edición.
- [x] Tipar la tabla del helper como unión cerrada: el guardián textual no la ve, pero una cuarta tabla pasa a ser un error de compilación.
- [x] Modificar —no crear— el test que ya existía, y reescribir su cabecera: la frase «lo único que separa a x9» dejó de describir el código.
- [x] Mutation testing, incluida la del troceo off-by-one, que es la peor porque un tablero con menos contratos parece un tablero correcto.

**Verificación (pegar tal cual):**

```bash
npx vitest run lib/rrhh/analitica/analitica-server.test.ts lib/empresas/tablas.test.ts
```

### Task B2: H2bis — el censo de las lecturas comprobadas solo por alcance

**Estado:** cerrada · **Commit:** `6301231`
**Testigo:** `lib/rrhh/alcance-sin-ambito.ts` contiene `export const DEUDA_DEL_PR_2`

**Files:** `lib/rrhh/alcance-sin-ambito.ts`, `lib/rrhh/alcance-sin-ambito.test.ts`, `lib/rrhh/alcance.ts`

**Qué cerró.** B1 tapó un sitio de un patrón que tiene 44 apariciones en 22 archivos y que nadie contaba.

- [x] Medir la línea base en vez de estimarla: son **44**, no 45. La 45.ª del plan estaba dentro de un comentario.
- [x] Declarar las 44 con su categoría y su motivo, con `toBe` y no `toBeGreaterThan`.
- [x] Poner la línea entre (a) y (c) en la FIRMA y no en el llamador: una garantía que vive solo en el llamador es la forma que tenía H2.
- [x] Dejar escrito el límite del instrumento: cuenta llamadas directas, así que `DEUDA_DEL_PR_2` es un PISO.
- [x] Advertir en la cabecera de `alcance.ts` que `alcanzaA` no filtra por empresa.
- [x] Mutation testing: una llamada de mentira, una real borrada, una solo en comentario, y una (c) declarada como (a).

**Verificación (pegar tal cual):**

```bash
npx vitest run lib/rrhh/alcance-sin-ambito.test.ts
```

### Task G1: H8 — RLS, `revoke` y `grant` para las cuatro tablas del catálogo de nómina

**Estado:** cerrada · **Commit:** `26fa051`
**Testigo:** `supabase/migrations/20261121000000_nomina_catalogo_rls.sql` existe

**Files:** `supabase/migrations/20261121000000_nomina_catalogo_rls.sql`, `supabase/migrations/verificar-20261121-nomina-catalogo.sql`, `supabase/migrations/verificar-estado-base.sql`, `docs/operacion/migraciones-corridas.md`, `ROLLBACK.md`

**Qué cerró.** Las únicas cuatro tablas de las 78 del esquema sin las tres sentencias. **No era una puerta abierta** —la llave `anon` no llegaba— pero sí la defensa en profundidad que falta, sobre las tablas que van a guardar las tasas y los tramos del ISR.

- [x] El `grant` acotado de Trámites, no el `grant all` viejo: TRUNCATE sobre el catálogo es el borrado masivo de los conceptos de todas las empresas.
- [x] Abrir con un bloque que LANZA si las tablas no existen, en vez de un `if exists` mudo.
- [x] Un verificador de UNA sola consulta cuyo chequeo 0 comprueba que los tres roles existen: sin ellos, los chequeos de `anon` dan verde por vacío.
- [x] Probar sin Docker, contra un Postgres local, creando antes los roles; tres corridas seguidas y contra-calibración en seis sentidos.
- [x] Anotar en `ROLLBACK.md` por qué esta migración NO tiene reverso: deshacerla reabre el agujero.

**Verificación (pegar tal cual):**

```bash
npx vitest run lib/operacion/
# y en el SQL Editor, después de la migración:
#   supabase/migrations/verificar-20261121-nomina-catalogo.sql  → 7 OK + 1 informativo
```

### Task G2: el guardián de las tres sentencias por tabla nueva

**Estado:** cerrada · **Commit:** `26fa051`
**Testigo:** `lib/empresas/rls-tablas-nuevas.test.ts` contiene `TABLAS_CUBIERTAS_POR_EL_REVOKE_MASIVO`

**Files:** `lib/empresas/rls-tablas-nuevas.test.ts`

**Qué cerró.** La otra mitad de H8: que no vuelva a pasar. El defecto no fue teclear mal el SQL — el plan del 2026-09-18 dictó un SQL incompleto y el merge lo copió.

- [x] Exigir las tres sentencias para toda tabla creada desde el 2026-09-10, aceptándolas en CUALQUIER archivo posterior: una migración correctiva es legítima, y la lista de excepciones es lo que se pudre.
- [x] Declarar las tablas anteriores una por una con conteos exactos: son **50** y **28**, no las 31 del plan.
- [x] Atar cada regex al nombre de la tabla y no dejar que cruce un `;`: hay dos pares reales donde una tabla es prefijo exacto de otra.
- [x] Mutation testing: borrar por separado cada una de las tres sentencias de `google_tenants`, y borrar la correctiva entera.

**Verificación (pegar tal cual):**

```bash
npx vitest run lib/empresas/rls-tablas-nuevas.test.ts
sed -i '50d' supabase/migrations/20260927000000_google_workspace.sql
npx vitest run lib/empresas/rls-tablas-nuevas.test.ts   # tiene que FALLAR nombrando google_tenants
git checkout supabase/migrations/20260927000000_google_workspace.sql
```

### Task B7: reexpresar las propiedades de `ambito-escrituras.test.ts`

**Estado:** cerrada · **Commit:** `8dc2cba`
**Testigo:** `lib/rrhh/ambito-escrituras.test.ts` contiene `escribe por el cliente con ámbito`

**Files:** `lib/rrhh/ambito-escrituras.test.ts`

**Qué cerró.** B3 hace desaparecer de los cuerpos las cadenas que ese archivo exigía (`.select('id')`, `errorDeEscrituraAcotada(`, `aplicarAmbito(`). Sin esta tarea, B3 llega al PR con la suite rota y alguien afloja el test para que pase.

- [x] Pasar los cinco casos al molde `CASOS_CLIENTE` que el propio archivo ya tenía, con verbo y tabla por caso.
- [x] Dejar escrito que la propiedad no cambió, cambió DÓNDE se verifica: «cero filas no es éxito» lo prueba `cliente.test.ts` una vez para todas.
- [x] Sumar un caso que prohíbe volver a un `.from('<catálogo>')` suelto.

**Verificación (pegar tal cual):**

```bash
npx vitest run lib/rrhh/ambito-escrituras.test.ts lib/empresas/cliente.test.ts
```

### Task B8: qué pasa con las tres altas de catálogo en el consolidado

**Estado:** cerrada · **Commit:** `8dc2cba`
**Testigo:** `lib/rrhh/actions.ts` contiene `insertarEnEmpresa(`

**Files:** `lib/rrhh/actions.ts`, `lib/empresas/tablas.ts`, `lib/rrhh/ambito-escrituras.test.ts`

**Qué cerró.** `db.insertar` llama a `empresaParaEscribir`, que LANZA en consolidado, mientras las tres altas usan `empresaDelAmbito`, que devuelve `{ error }`. Migrarlas sin pensarlo reintroduce en Catálogos la explosión genérica que el plan le reprocha a IT Manager.

- [x] Elegir la tercera salida, que el plan no contemplaba: `db.insertarEnEmpresa`, que no lanza, pone la empresa igual, la vuelve a comprobar contra el ámbito y devuelve el SQLSTATE crudo que `crearPuesto` necesita.
- [x] Dejar la exención de `actions.ts` en 3 en vez de subirla a 6.
- [x] Fijar en el test que los tres `crear*` usan `insertarEnEmpresa` y NO `insertar`, y que el cuerpo ya no escribe `empresa_id:` a mano.

**Verificación (pegar tal cual):**

```bash
npx vitest run lib/empresas/tablas.test.ts lib/rrhh/ambito-escrituras.test.ts
```

### Task B9: este archivo, y el guardián que lo hace cumplir

**Estado:** cerrada · **Commit:** `50c8ec3`
**Testigo:** `lib/operacion/plan-frente-b.test.ts` existe

**Files:** `docs/superpowers/plans/2026-11-20-frente-b-fugas.md`, `lib/operacion/plan-frente-b.test.ts`, `PENDIENTES.md`

**Qué cierra.** El defecto de método: 1 759 casillas sin marcar en 32 planes, veintinueve de ellos sin una sola marca. El plan maestro lo contestaba como recomendación en la cola, que es la forma que ya falló.

- [x] Medir el defecto en vez de citarlo: 17 planes de septiembre y octubre, 1 170 casillas, 0 marcadas.
- [x] Escribir la regla ANTES del plan y no en la cola.
- [x] Darle a cada tarea un testigo mecánico, con la disciplina del verificador de migraciones: algo que ANTES no estaba.
- [x] Escribir el guardián que exige las DOS direcciones, para que mergear sin marcar y marcar sin mergear fallen los dos.
- [x] Mutation testing con documentos sintéticos, porque las doce tareas reales están hechas y el lado «no hecha» no se puede ejercitar con ellas.

**Verificación (pegar tal cual):**

```bash
npx vitest run lib/operacion/plan-frente-b.test.ts
```

### Task B10: anotar el resultado en `PENDIENTES.md`

**Estado:** cerrada · **Commit:** `6dfe837`
**Testigo:** `PENDIENTES.md` contiene `Frente B — lo que se cerró el 2026-11-21`

**Files:** `PENDIENTES.md`

**Qué cerró.** Si siete tareas cierran siete hallazgos y solo una se anota, el frente reproduce a escala chica el defecto que vino a corregir.

- [x] Anotar H7, H17 y H19 sobre el diagnóstico que ya existía, conservándolo.
- [x] Abrir una sección nueva para H2, H18, H8 y H2bis, que no tenían entrada.
- [x] Que cada entrada nombre su commit, y que las de H18 y H8 lleven lo que hay que correr antes de desplegar.

**Verificación (pegar tal cual):**

```bash
grep -c 'Frente B — lo que se cerró el 2026-11-21' PENDIENTES.md   # 1
```

---

## Lo que este frente NO hace

- **No migra las catorce tablas del PR 2.** Lo que deja es la superficie medida: `DEUDA_DEL_PR_2 = 20` en `lib/rrhh/alcance-sin-ambito.ts`, y es un PISO, no el total.
- **No toca `rrhh_contratos`, `rrhh_evaluaciones` ni `rrhh_procesos`.** B4 les bajó el cerrojo del conjunto a la consulta, pero el `empresa_id` de verdad es del PR 2.
- **No corre ninguna migración en la nube.** Las dos que quedan listas —`verificar-b3-catalogos.sql` antes de desplegar los catálogos, y la correctiva de nómina con su verificador— las corre una persona en el SQL Editor.
- **No arregla las 1 759 casillas de los planes viejos.** La regla y su guardián valen para este archivo; aplicarlos hacia atrás es otra decisión, y falsa precisión escribir hoy qué se hizo en septiembre.
