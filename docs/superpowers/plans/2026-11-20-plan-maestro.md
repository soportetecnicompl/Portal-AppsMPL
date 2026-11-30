# Plan maestro — cerrar lo que encontró el informe del 2026-11-17

> **Para quien lo ejecute:** este plan se sigue etapa por etapa. Una etapa no se declara
> cerrada: se comprueba, con el comando que dice su línea **La etapa se cierra cuando**.
> Las tareas usan casillas `- [ ]` y cada una lleva **Hecho cuando:** (lo comprueba una
> máquina) o **Acta:** (lo comprueba una persona y firma).

**Fecha:** 2026-11-20 · **Sobre:** `main` en `b266a90` · **Tareas:** 116 en 11 etapas (117 diseñadas; `D2` se descarta, ver abajo)

**Goal:** cerrar los 25 hallazgos del informe del 2026-11-17 —y los 9 que ese informe dejó
a medias— en un orden que una sola persona, trabajando con sesiones de agente, pueda
seguir sin perderse: lo irreversible primero y mientras la ventana está abierta, las fugas
baratas antes que las caras, y nada que espere un dato de MPL bloqueando lo demás.

**De dónde sale:** ocho diseñadores leyeron el código por frente, ocho escépticos
intentaron romper cada plan contra los archivos reales, un secuenciador los ordenó y un
crítico verificó que ningún hallazgo quedara sin tarea. Los escépticos levantaron **116
correcciones** y **28 tareas que los diseñadores no habían visto**; el crítico encontró
**6 huecos más** que ningún frente tenía asignados. Todo eso ya está incorporado: las
tareas `Z1`–`Z11` son exactamente lo que solo se ve mirando los ocho frentes juntos.

---

## Lo que de verdad limita este plan

No son ocho frentes. Son **tres recursos escasos y una ventana que se cierra.**

1. **Una persona pegando SQL** en el SQL Editor de Supabase. Seis frentes le piden
   corridas y ninguno sabía de los otros. Por eso `Z2` junta cinco preguntas de solo
   lectura en un solo archivo, el día 1, y después va **una ventana de escritura por vez**,
   nunca dos en la misma semana, ninguna en la semana de `A5`.
2. **Una persona con las llaves** de GitHub, Vercel, n8n, Salesforce y Google. Nueve
   tareas van ahí y hoy están escritas en cinco frentes distintos.
3. **MPL contestando preguntas de negocio**, con semanas de latencia. Por eso las seis
   cartas (`Z1`) salen el día 1 aunque la tarea que usa la respuesta sea de la etapa 11.

**El código no es el cuello de botella.** El plan está armado alrededor de esos tres.

### La ventana

La reescritura de la historia (`A4`, `A5`) cambia los 701 SHA e invalida todo clon,
worktree y rama. **Hoy no cuesta nada:** las 8 ramas remotas que no son `main` están a 0
commits de `main`, el árbol está limpio y `origin` no se toca desde el 2026-11-03. El
minuto en que cualquier otro frente abre su primer PR, la ventana se cierra. Por eso la
etapa 4 va antes que la 5, y **es la única etapa del plan que no tiene nada en paralelo.**

Dos correcciones al plan viejo de reescritura, que lo subestimaba:

- El radio no es «~83 commits de main». Es **701 de 701**: `supabase/seed.sql` entró en el
  commit raíz `b99d6f7`, así que el `--replace-text` toca hasta la raíz.
- **El force-push no borra los diffs de los PR.** Comprobado hoy: la API de GitHub sigue
  sirviendo los datos reales desde las páginas de los PR #20, #21 y #32. Eso es `A6` y
  necesita un ticket a GitHub Support, no un push.

---

## La regla de seguimiento

El diagnóstico, recontado: **1759 casillas sin marcar contra 60 marcadas, en 32 planes.**
Un 3,3%. La casilla falla porque es una afirmación que nadie verifica y que cuesta cero
poner o no poner, así que se deja de poner. El arreglo no es insistir: **es que el estado
deje de declararse y pase a calcularse.**

0. **Una sola gramática**, en `docs/operacion/gramatica-del-acta.md`. Es lo que `estado-plan.sh`
   lee y lo que todo registro de este repositorio escribe. `D8` (el comando de estado) y `E3` (el
   registro de migraciones corridas) la siguen: ninguno inventa la suya. Eso es lo que `D12` cerró,
   y se acordó antes de que nadie escribiera un script, que era el punto.
1. **Un solo archivo de plan:** este.
2. **Un solo comando:** `bash docs/superpowers/scripts/estado-plan.sh`, que recorre las
   tareas, corre cada **Hecho cuando:**, mira si el **Acta:** está llena, e imprime
   `HECHO` / `FALTA` / `MANUAL-CON-ACTA` / `MANUAL-SIN-ACTA`. Sale **2** cuando no pudo
   verificar, que nunca se lee como «limpio».
3. **Un solo test que lo vigila:** `scripts/plan/estado-plan.test.ts`, validado con
   mutación deliberada: borrarle el **Hecho cuando:** a una tarea tiene que ponerlo rojo.
4. **Un solo enganche:** el workflow de CI corre `estado-plan.sh` en el push a `main` y
   pega su salida en el resumen. `scripts/privacidad/barrer.mjs` (`A8`) y el guardián del
   registro de migraciones (`E3`) pasan a ser dos de los **Hecho cuando:** que ese script
   invoca, no scripts sueltos.
5. **Un solo tablero humano:** `PENDIENTES.md` sigue siendo la bitácora, pero deja de ser
   donde se busca el estado. El procedimiento de vuelta atrás sale a `ROLLBACK.md` en la
   raíz, porque hoy vive en la línea 1710 de un archivo de 1835 y nadie lo encuentra a las
   11 de la noche.

**La regla, que es una sola:** al mergear un PR se marcan las casillas de **esa** tarea en
el **mismo commit**, y si su **Hecho cuando:** no da la salida esperada, el PR no se
mergea. No hay una segunda regla, y en particular no hay una que diga «ponerse al día cada
tanto»: ese es el paso que no se da.

---

## Lo que deliberadamente NO se hace

Declarado una vez, con fecha, para que nadie lo descubra a mitad de camino:

- **No se marcan las 1759 casillas viejas.** Los 32 planes anteriores al 2026-11-20 quedan
  como historia sin marcar. Lo que hicieron se lee del registro de migraciones (`E3`), del
  código y del CI, no de sus casillas. Prometer que alguien va a recorrer 1759 casillas es
  exactamente cómo este plan se convertiría en el plan número 33 sin marcar.
- **`D2` se descarta.** Proponía mover el foco de `requestAnimationFrame` a `useEffect` con
  `[abierto]` como dependencia. `abierto` es un objeto que se vuelve a crear en `releer()`
  cada vez que alguien manda una respuesta: el efecto volvería a robar el foco en cada
  envío. Tiene valor negativo como está escrita y era opcional.
- **`B4` nace condenado, y se hace igual.** Baja el cerrojo de la analítica a la consulta
  en media jornada; `C-A6` y `C-B4` borran ese helper tres semanas después. Se hace porque
  media jornada de cerrojo real vale más que tres semanas de filtro en memoria — pero va
  escrito en el cuerpo del PR de `C` para que nadie lo deshaga creyendo que sobra.
- **`B2` se absorbe en el Frente C.** Medía con un proxy (45 llamadas a `alcanzaA`) lo que
  el Frente C ya midió con el dato real (92 consultas literales en 25 archivos, por tabla).
- **`E7` queda marcada y no se ejecuta sin decisión explícita.** Bajar una copia de la base
  real a una máquina de desarrollo trabaja **en contra** del objetivo del Frente A, que
  está reescribiendo 701 commits para que no exista ninguna copia de datos de salud fuera
  de control. Si se hace, se hace con el compromiso escrito de que el script aborta si no
  puede anonimizar todo y de que la pila se borra al terminar.

---

## Las once etapas

| # | Etapa | Qué cierra | En paralelo con |
|---|---|---|---|
| 1 | Día 1: las preguntas salen | Z3, Z1, Z2, Z4 | 2, parte de 3 |
| 2 | Que verde signifique verde | H4, la señal de pruebas | 1, parte de 3 |
| 3 | HEAD sin datos personales | H25, parte de H11 y H13 | 1, 2 |
| 4 | **El punto de no retorno** | H10 | **nada** |
| 5 | La puerta: CI, gancho y método | H3, H16 | parte de 6 |
| 6 | Operación: qué corrió y cómo se vuelve | H20, H9, H15, H24, H6 | 5, 9 |
| 7 | Las fugas de esta semana | H2, H7, H8, H17, H18, H19 | 9 |
| 8 | PR 2 del Incremento 3 | H1 | 9, parte de 10 |
| 9 | Continuidad de accesos | H5, H14 | 6, 7, 8, 10 |
| 10 | Producto, Reclamos y acabado | H12, H13, H23 | 8, 9 |
| 11 | Nómina: cuando lleguen los datos | H21, H22 | parte de 10 |

**Camino crítico:** `Z3` → `Z2` → `D1` → `A2` → `A4` → `A5` → `D4` → `E1` → `E2` → `B1` →
`B3` → `C-A1` → `C-A3` → `C-A6` → `C-B1` → `C-B4` → `C-C1` → `C-C3` → `G5`.

---

## Choques entre frentes, ya resueltos

Doce pares de tareas se pisaban. Las resoluciones están incorporadas en el orden, pero se
dejan escritas porque cada una es una trampa si alguien reordena:

1. **`A5` contra cualquier PR abierto.** La etapa 4 no tiene nada en paralelo. Entre el
   force-push y el re-clonado **no se pega SQL en producción desde ningún clon**: un clon
   viejo aplicaría una migración que ya no corresponde al código.
2. **`D1` contra los criterios de B, C, G y H.** Casi todas esas tareas terminan en
   «`npx vitest run` verde». Hasta que `D1` esté hecho, ni el rojo ni el verde significan
   nada. `D1` no es una tarea del Frente D: es **la precondición de la verificación de
   todos los demás**, y cuesta dos días. Es el reordenamiento de mayor palanca del plan.
3. **`B1` y `C-A3`** cambian las dos la firma de `getContratoDocumento`. `B1` primero
   (medio día, cierra la fuga esta semana); `C-A3` hereda la firma tres semanas después.
4. **`B3` y `B4`** se pisan en `analitica-server.ts:209`. La línea se migra **dentro** de
   `B3`, cambiándole la firma a `nombresDeDepartamentos(ambito, ids)`.
5. **`G9` y `H2`** editan las mismas dos líneas de `lib/portales.ts`. Es **un solo PR**, en
   la etapa 10, con dueño en el Frente H.
6. **Cuatro frentes** quieren editar `app/api/rrhh/avisos-diarios/route.ts`. `A1` va primero
   y se amplía a las cuatro líneas que quedaban fuera; `E8`, `F7` y `H11` agregan trabajos
   al endpoint sin volver a tocar los logs.
7. **Cuatro frentes** tocan `lib/reclamos`. Orden: `A7` → la respuesta de `Z2` → `E9` →
   `H4` y `Z7`.
8. **El SQL Editor** es un solo recurso humano: `Z2` el día 1, después una ventana por vez.
9. **Cinco mecanismos de seguimiento** propuestos: `Z4` acuerda uno el día 1.
10. **`E3` y `E4`** chocan por la definición de «migración». `E3` usa el mismo criterio que
    ya usa `scripts/pruebas/db.mjs` (`/^(\d+)_.+\.sql$/`) y se mergea **antes** que `E4`.
11. **`G5` depende de `C-A1`/`C-A2`:** necesita leer `rrhh_contratos`, que entra en
    `TABLAS_CON_EMPRESA` con el PR 2A. Va después, y así no hay que escribir una exención
    para borrarla tres semanas más tarde.
12. **`F3` depende de `F5`:** el permission set de Salesforce se arma leyendo los JSON del
    repo, y esos JSON son del commit inicial del 2026-07-20. La medición se muda a `F5`.

---

## Trazabilidad: los 25 hallazgos

Tras incorporar `Z1`–`Z11`, los 25 quedan cubiertos. Esta tabla es la que hay que volver a
correr al final: un hallazgo «cubierto a medias» cuenta como **no cerrado**.

| Hallazgo | Tareas |
|---|---|
| H1 — 14 tablas sin `empresa_id` | `C-A1`…`C-C3`, `Z8` |
| H2 — contrato con salario por URL | `B1`, `C-A3` |
| H3 — no hay CI | `D1`, `D3`, `D4`, `D5`, `D6` |
| H4 — test intermitente | `D1` |
| H5 — offboarding no toca Google | `F6`, `F7` |
| H6 — trampa de rollback | `E4`, `E5`, `Z11` |
| H7 — Trámites en consolidado | `B6` |
| H8 — nómina sin RLS | `G1`, `G2`, `G3` |
| H9 — ¿corrió `20260911000001`? | `E1`, `E2` |
| H10 — datos de salud en la historia | `A4`, `A5`, `A6` |
| H11 — 44 correos en el seed | `A2`, `A3`, `A5`, `A8`, `Z5` |
| H12 — tres módulos vacíos | `H1`, `H2`, `G9` |
| H13 — Reclamos sin auditoría | `A7`, `E9`, `H3`, `H4`, `Z7` |
| H14 — Salesforce con cuenta personal | `F3`, `F4`, `F5` |
| H15 — sin respaldo ni vuelta atrás | `E4`, `E6`, `E7`, `Z11` |
| H16 — sin README ni CLAUDE.md | `D7` |
| H17 — paginación de PostgREST | `B5` |
| H18 — tres catálogos fuera del guardián | `B3` |
| H19 — analítica con tabla en variable | `B4`, `C-A6`, `C-B4` |
| H20 — 23 migraciones sin confirmar | `E1`, `E2`, `E3`, `G3`, `D8` |
| H21 — nómina sin consumidor | `G4`, `G5`, `G6`, `G9`, `G12` |
| H22 — plantilla y parámetros vacíos | `G7`, `G8`, `G10`, `G11` |
| H23 — IT Manager y analítica sin móvil | `H6`, `H7` |
| H24 — fallas silenciosas de configuración | `E8`, `E5`, `Z6` |
| H25 — el cron loguea nombres y correos | `A1` |

**Lo que el crítico encontró que no estaba en los 25**, y que ahora tiene dueño: la
descarga del expediente médico sin permiso ni rastro (`Z7`), el expediente personal fuera
del PR 2 (`Z8`), el super administrador sin bitácora (`Z9`), la ausencia de política de
retención en producción (`Z10`) y la trampa de rollback gemela de IT Manager (`Z11`).

---

# Etapa 1 — Día 1: las preguntas salen y el pedido de SQL se arma

**Objetivo.** Que nada de lo que tiene semanas de latencia empiece a contar después. Cuatro tareas nuevas que ningún frente tenía dueño. Z3 = la pregunta urgente a Marcelo sobre mpl-reclamos-handoff, que va sola y primero. Z1 = las seis cartas a MPL agrupadas POR DESTINATARIO (Marcelo; Jeffrey; RRHH; el contador; dirección; el ejecutivo de Davivienda y las instituciones) en vez de por frente, con la pregunta de cada frente íntegra y sin resumir. Z2 = UN archivo .sql de solo lectura que responde de una vez las cinco preguntas que hoy están repartidas en cinco frentes. Z4 = acordar la gramática del acta y el comando de estado antes de que nadie escriba un script.

**Por qué va acá.** Z3 va primero y solo porque su respuesta cambia el cuadro legal completo: si el repositorio de entrega se construyó y se entregó a un desarrollador externo, los datos de salud salieron de la empresa y hay que replanificar el Frente A entero ANTES de tocar nada. El Frente A lo pone como paso de A6, es decir después del force-push irreversible; el propio Frente A dice que hay que preguntarlo antes de empezar el frente. Z2 existe porque comprobé que E2, G3, H3, B3 y H1/SQL-1 son todas preguntas de solo lectura al mismo SQL Editor y a la misma persona. Z4 existe porque cinco frentes proponen cinco mecanismos de seguimiento distintos y el primero que se escriba fija el formato de hecho para los demás.

**En paralelo con.** Etapa 2; Etapa 3 (solo A3, A1 y A7)

**La etapa se cierra cuando.** Las seis cartas están enviadas, con fecha y destinatario anotados en PENDIENTES.md; el archivo de Z2 está en manos de quien tiene el SQL Editor del proyecto mssdtyludtbjdijexunr; y existe docs/superpowers/plans/2026-11-20-plan-maestro.md con la gramática del acta escrita en su cabecera y las ~80 tareas, cada una con su línea **Hecho cuando:** (comando y salida esperada) o su línea **Acta:** (Fecha/Quién/Commit en blanco).


### Task Z3: La pregunta urgente: ¿se entregó mpl-reclamos-handoff a alguien de afuera?

`chico` · bloqueado por: decisión de MPL

Si el repositorio de entrega se construyó a partir de esta historia y se entregó a un desarrollador externo, los datos de salud salieron de la empresa y el cuadro legal cambia por completo. El Frente A lo pone como paso de A6, es decir DESPUÉS del force-push irreversible. Va antes de todo.

**Files:** `docs/superpowers/plans/2026-09-04-entrega-reclamos-dev-externo.md`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: Respuesta escrita, con fecha, en PENDIENTES.md.

*2 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task Z3.*

### Task Z1: Las seis cartas a MPL, agrupadas por destinatario

`chico` · bloqueado por: nada

Cada frente escribió sus preguntas por separado. Agrupadas por frente se mandan seis veces a la misma persona y se contestan tarde; agrupadas por destinatario salen una vez, el día 1, y la latencia de semanas empieza a correr hoy.

**Files:** `PENDIENTES.md`

- [ ] **Hecho cuando:** La cola de PENDIENTES.md tiene seis actas con Fecha y Destinatario llenos.

*3 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task Z1.*

### Task Z2: UN archivo .sql de solo lectura que responde cinco preguntas de una vez

`chico` · bloqueado por: nada

E2, G3, H3, B3 y H1 son todas preguntas de solo lectura, al mismo SQL Editor, a la misma persona. Pedirlas por separado pierde cinco vueltas de días cada una.

**Files:** `supabase/migrations/consultar-estado-nube.sql`

- [ ] **Hecho cuando:** El archivo corre entero en el SQL Editor sin abortar, aunque falten tablas, y devuelve cinco bloques de resultado.

*6 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task Z2.*

### Task Z4: Acordar la gramática del acta y el comando de estado ANTES de que nadie escriba un script

`chico` · bloqueado por: nada

Cinco frentes proponen cinco mecanismos de seguimiento distintos (A8, D8, E3, el del Frente B y el del Frente G). Si cada uno escribe el suyo, el defecto de las 1759 casillas sin marcar se reproduce a escala cinco.

**Files:** `docs/superpowers/plans/2026-11-20-plan-maestro.md`

- [ ] **Hecho cuando:** Toda tarea de este documento tiene una de las dos líneas. Ninguna tiene las dos.

*2 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task Z4.*

---

# Etapa 2 — Que verde signifique verde

**Objetivo.** Que una corrida roja signifique un error y una verde signifique que no lo hay, que hoy no es cierto ninguna de las dos.

**Por qué va acá.** Porque es la precondición de la verificación de los frentes B, C, G y H, no una mejora del Frente D. Medido hoy en este contenedor: la suite entera dio 5727/5727 en verde, y el archivo components/rrhh/casos/seguimiento-por-codigo.test.tsx corrido solo dio 4 rojas de 5. Las dos cosas a la vez. Si el CI de la etapa 5 arranca antes de D1, la primera corrida roja de la primera PR enseña que el rojo se ignora, y con este plan de GitHub el rojo tampoco bloquea el merge: lo único que sostiene la puerta es la credibilidad de la señal. D3 son dos importaciones muertas y hoy `npx eslint . --max-warnings 0` sale 1, medido; si el CI arranca exigiéndolo sin limpiarlas, nace desacreditado. D6 es la otra mitad de la señal rota: 10 de 12 pruebas estructurales que recorren carpetas no filtran las copias de conflicto de OneDrive, y es la fuente de rojos que solo ve la máquina de Jeffrey, que es donde se forma el hábito.

**En paralelo con.** Etapa 1; Etapa 3 (solo A3, A1 y A7)

**La etapa se cierra cuando.** `for i in $(seq 20); do npx vitest run components/rrhh/casos/seguimiento-por-codigo.test.tsx; done` da 0 rojas de 20, y 10 corridas de la suite entera dan 0 rojas de 10 (hoy: 4 de 5 y ~4 de 7). `npx eslint . --max-warnings 0; echo $?` imprime 0 (hoy imprime 1). El bucle de D6 `for f in $(grep -rln readdirSync --include=*.test.ts --include=*.test.tsx lib components app scripts); do grep -q esCopiaDeConflicto "$f" || echo "FALTA $f"; done` no imprime nada (hoy imprime 10 líneas). D2 va en PR aparte y después de D1, con la dependencia del efecto sobre un booleano y no sobre el objeto `abierto`.


### Task D1: Arreglar el test intermitente de seguimiento por código, en el test y no en el componente

`chico` · bloqueado por: nada

Cierra H4. Mientras siga, el 57% de las corridas de la suite sale en rojo por algo que no es un error, y un CI que miente el 57% de las veces se vuelve decoración en una semana: es la misma enfermedad que dejó 711 casillas sin marcar. Si no se hace antes del CI, la primera corrida roja de la primera PR enseña que el rojo se ignora.

**Files:** `/home/user/Portal-AppsMPL/components/rrhh/casos/seguimiento-por-codigo.test.tsx`, `/home/user/Portal-AppsMPL/components/rrhh/casos/seguimiento-por-codigo.tsx`, `/home/user/Portal-AppsMPL/components/rrhh/casos/conversacion-caso.tsx`

- [x] **Hecho cuando:** cd /home/user/Portal-AppsMPL && n=0; for i in $(seq 20); do npx vitest run components/rrhh/casos/seguimiento-por-codigo.test.tsx >/dev/null 2>&1 || n=$((n+1)); done; echo "archivo solo, rojas: $n de 20"; m=0; for i in $(seq 10); do npx vitest run >/dev/null 2>&1 || m=$((m+1)); done; echo "suite entera, rojas: $m de 10"  →  tiene que imprimir 0 de 20 y 0 de 10. Antes del arreglo da 8 de 8 y ~4 de 7. Tarda unos 14 minutos; es el precio de afirmar que un intermitente se fue.

*7 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task D1.*

**Medido el 2026-11-20** (commit `b50d120`): archivo solo **0 rojas de 20** (antes 7 de 8); suite entera **0 rojas de 10**, 5727 de 5727 en las diez. Mutación de control: quitándole el `focus()` al componente caen 8 pruebas, así que la espera está atada al comportamiento y no es un retardo disfrazado.

### Task D3: Dejar el lint en cero advertencias para que el CI pueda exigirlo

`chico` · bloqueado por: nada

Son dos importaciones muertas. Si el CI arranca con `--max-warnings 0` sin limpiarlas, la primera corrida sale roja por basura y la señal nace desacreditada. Si arranca sin exigirlo, las advertencias se acumulan y el lint deja de decir nada.

**Files:** `/home/user/Portal-AppsMPL/components/rrhh/directorio-view.tsx`, `/home/user/Portal-AppsMPL/components/rrhh/solicitudes-view.tsx`

- [x] **Hecho cuando:** cd /home/user/Portal-AppsMPL && npx eslint . --max-warnings 0; echo "salida=$?"  →  tiene que imprimir salida=0. Hoy imprime salida=1.

*4 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task D3.*

**Medido el 2026-11-20:** `npx eslint . --max-warnings 0` sale **0**. Averiguado antes de borrar, como pedía el paso 3: editar una solicitud NO se perdió — pasa por `ModalEditarSolicitud` (`components/rrhh/solicitudes-view.tsx:521`), que importa y llama a `editarSolicitud` por su cuenta. El import de la vista era un sobrante de cuando la vista la llamaba directo. No es hallazgo de producto.

### Task D6: Que las 10 pruebas estructurales que recorren carpetas filtren las copias de conflicto de OneDrive

`chico` · bloqueado por: nada

Es la otra mitad de la señal rota, y no estaba en la lista de 25. lib/copias-de-conflicto.ts cuenta que el 2026-09-18 aparecieron 75 copias y dejaron '7 errores de lint y 3 tests en rojo que no eran de nadie'. ESLint y tsconfig cerraron su puerta (ignores y exclude de *-NEFI-PC* y *-Dell-29*); las pruebas que recorren con readdirSync, no: de 12, solo 2 llaman a esCopiaDeConflicto. Es la causa más probable del intermitente de lib/rrhh/embebidos.test.ts que quedó anotado al pie del informe del 2026-11-01. Un CI limpio nunca lo va a ver; la máquina de Jeffrey sí, y es ahí donde se forma el hábito de ignorar rojos.

**Files:** `/home/user/Portal-AppsMPL/lib/rrhh/embebidos.test.ts`, `/home/user/Portal-AppsMPL/lib/rrhh/shell-movil.test.ts`, `/home/user/Portal-AppsMPL/lib/rrhh/casos/rutas.test.ts`, `/home/user/Portal-AppsMPL/lib/rrhh/documentos.test.ts`, `/home/user/Portal-AppsMPL/lib/rrhh/migracion-notificaciones.test.ts`, `/home/user/Portal-AppsMPL/lib/rrhh/tramites/constancia-pdf.test.ts`, `/home/user/Portal-AppsMPL/lib/ui/sin-botones-copiados.test.ts`, `/home/user/Portal-AppsMPL/lib/ui/loading-sin-layouts-anidados.test.ts`, `/home/user/Portal-AppsMPL/lib/ui/boton-solo-icono.test.ts`, `/home/user/Portal-AppsMPL/scripts/pruebas/scripts-pruebas.test.ts`, `/home/user/Portal-AppsMPL/lib/copias-de-conflicto.ts`, `/home/user/Portal-AppsMPL/lib/rrhh/esquema.test.ts`

- [x] **Hecho cuando:** `for f in $(grep -rln readdirSync --include=*.test.ts --include=*.test.tsx lib components app scripts); do python3 -c "import re,sys; s=open(sys.argv[1]).read(); t=re.sub(r'/\*[\s\S]*?\*/','',re.sub(r'^\s*//[^\n]*$','',s,flags=re.M)); sys.exit(0 if t.count('esCopiaDeConflicto')>t.count('copias-de-conflicto') else 1)" "$f" || echo "FALTA $f"; done` → no tiene que imprimir nada. **Corregido al ejecutar (2026-11-20):** el comando original usaba `grep -q esCopiaDeConflicto "$f"`, que se satisface con una simple MENCIÓN en un comentario —y este arreglo agrega comentarios que la nombran en los diez archivos—, así que daba por hecha la tarea sin que el filtro existiera. La versión de arriba cuenta usos fuera de comentarios y descuenta el import. Es la tercera vez en este repositorio que un test estructural se deja engañar por un comentario.

> ⚠ **1 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - El `como_se_verifica` no verifica nada. Dice `touch lib/rrhh/zzz-NEFI-PC.ts && npx vitest run && rm lib/rrhh/zzz-NEFI-PC.ts` → 'tiene que seguir verde'. `touch` crea un archivo VACÍO, y un .ts vacío pasa las 12 pruebas e…

*5 pasos y 2 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task D6.*

**Medido el 2026-11-20:** los 10 archivos tienen uso real (1 cada uno, 2 en `embebidos.test.ts` y en `scripts-pruebas.test.ts`). Suite entera 5727 de 5727. **Mutación, con las dos mitades que exigió el escéptico** —porque la verificación original usaba `touch`, y un `.ts` vacío pasa con filtro y sin filtro—: con `lib/rrhh/zzz-NEFI-PC.ts` conteniendo `sb.from('employees').select('id, d:rrhh_departamentos(nombre)')`, la prueba sale **verde con el filtro (7 de 7)** y **roja sin él (1 de 7)**, nombrando el archivo y el par ambiguo. El procedimiento quedó escrito en el comentario de `fuentes()`.

### Task D9: Decidir y documentar qué pasa con las pruebas que el CI corre y la máquina de Jeffrey no (y al revés)

`mediano` · bloqueado por: código · *la encontró el escéptico*

D6 arregla que las copias de conflicto de OneDrive ensucien las 10 pruebas estructurales en la máquina de Jeffrey. Pero el plan no cierra la consecuencia: el corredor de ubuntu-latest NUNCA va a ver una copia de conflicto, así que el filtro de D6 es código que el CI no puede ejercitar y cuya rotura solo se nota en la máquina donde duele. Es exactamente el patrón que produjo el defecto: una verificación que solo una persona ve. Sin una prueba que fabrique el caso, el filtro de D6 se puede borrar en un refactor y las 5727 pruebas siguen verdes.

**Files:** `/home/user/Portal-AppsMPL/lib/copias-de-conflicto.ts`, `/home/user/Portal-AppsMPL/lib/copias-de-conflicto.test.ts`, `/home/user/Portal-AppsMPL/lib/rrhh/embebidos.test.ts`

- [x] **Hecho cuando:** `npx vitest run lib/copias-de-conflicto-aplicado.test.ts` en verde (9 pruebas) y el bucle de D6 sin salida.

**Hecho el 2026-11-20.** El entregable es `lib/copias-de-conflicto-aplicado.test.ts`: convierte en PRUEBA lo que hasta ahora era un comando que alguien tenía que acordarse de correr. Recorre `lib`, `components`, `app` y `scripts`, encuentra toda prueba que recorra carpetas y exige que llame al filtro.

**Lo que apareció al escribirlo, y que ningún frente había visto:** el alcance de D6 lo definía la palabra `readdirSync`, y **tres guardianes recorren el fuente con el `readdir` asíncrono de `node:fs/promises`** — `lib/rrhh/ambito-ausencias.test.ts`, `lib/rrhh/casos/aislamiento.test.ts` y `lib/fechas.test.ts`. Los tres denuncian infracciones, así que una copia de OneDrive vieja —con las consultas sin ámbito, con un `logActivity` sobre un caso, con un `toISOString()` recortado— se denunciaba como código vivo. Arreglados acá.

**Mutaciones, tres, todas atrapadas:** (1) quitarle la llamada a un guardián → lo denuncia por nombre; (2) dejar solo la mención en un comentario → sigue roja, que es el engaño que ya pasó tres veces en este repositorio; (3) cegar el detector → el piso de 10 recorridos lo caza antes de que apruebe por vacío.

### Task D10: Hacer que el gancho pre-push de D5 corra solo lo que cambió, o medir de verdad cuánto cuesta

`mediano` · bloqueado por: código · *la encontró el escéptico*

D5 reconoce el riesgo ('que 2,5 minutos por push empujen a usar --no-verify siempre') y lo deja como riesgo sin mitigación, con la respuesta aplazada a 'pagar US$4'. Pero el número que da es optimista: las tres puertas medidas por el propio plan suman ~130 s en caliente, y `npx tsc --noEmit` tardó 4,6 s acá SOLO porque existe la caché incremental; en frío el plan mismo midió 28 s. Un gancho que a veces tarda 40 s y a veces 3 minutos es el que se termina salteando. Vale una decisión explícita antes de escribirlo, no después de que el hábito se forme.

**Files:** `/home/user/Portal-AppsMPL/scripts/git-hooks/pre-push`, `/home/user/Portal-AppsMPL/package.json`

- [x] **Hecho cuando:** `grep -n eslintcache .gitignore` devuelve una línea, y la decisión sobre la forma del gancho está escrita acá abajo antes de que D5 lo escriba.

**Decidido el 2026-11-20, con medición en vez de estimación.** El escéptico temía «a veces 40 s y a veces 3 minutos». Medido en esta máquina:

| | en frío | en caliente |
|---|---|---|
| `tsc --noEmit` | 19,5 s | 3,7 s |
| `eslint .` sin caché | 24,0 s | 24,9 s |
| `eslint . --cache` | 23,9 s | **1,3 s** |
| `vitest run` | — | ~63 s |

**La decisión: el gancho corre `tsc --noEmit` y `eslint --cache`, y NO la suite.** Eso es ~5 s en caliente y ~44 s en frío. La suite entera va al CI, que es donde corresponde.

**Y la premisa de esta tarea —«que corra solo lo que cambió»— es incorrecta para este repositorio, así que se descarta explícitamente.** Los guardianes estructurales (`tablas.test.ts`, `embebidos.test.ts`, `aislamiento.test.ts`, `copias-de-conflicto-aplicado.test.ts`) leen el ÁRBOL ENTERO: acotar las pruebas a los archivos tocados saltearía justo a los que más probabilidad tienen de cazar un error que cruza módulos. La respuesta no es acotar, es mover la puerta lenta al CI y hacer que la rápida sea de verdad rápida.

Para eso `.eslintcache` tenía que estar ignorado, y no lo estaba. Agregado.

### Task D11: Un paso que arranque el CI en modo informativo antes de que nadie dependa de él

`mediano` · bloqueado por: código · *la encontró el escéptico*

D4 mitiga el riesgo de la primera corrida roja haciendo que la primera PR sea la del propio workflow, lo cual es correcto. Pero no hay ningún punto en el plan donde se compruebe que `npm ci` resuelve en un corredor limpio de Linux: acá el árbol ya tiene node_modules instalado y nadie corrió jamás una instalación desde cero contra el package-lock.json (que sí existe y está versionado, lo comprobé). Un `npm ci` que falle por una dependencia opcional de plataforma convertiría la primera corrida en roja por algo que no es del repo, que es justo lo que D4 quiere evitar.

**Files:** `/home/user/Portal-AppsMPL/package-lock.json`, `/home/user/Portal-AppsMPL/.github/workflows/verificacion.yml`

- [x] **Hecho cuando:** `npm ci` desde cero en un directorio limpio sale 0, y existe `.nvmrc` en la raíz.

**Comprobado el 2026-11-20, de verdad y no en simulacro:** copié `package.json` y `package-lock.json` a un directorio vacío y corrí `npm ci` con caché aparte. **Exit 0, 635 paquetes, 17 s, 823 MB.** El lockfile resuelve limpio en Linux: la primera corrida del CI no va a salir roja por la instalación, que era el riesgo que esta tarea venía a descartar. Hay 7 avisos de dependencias transitivas obsoletas (`rimraf@2`, `glob@7`, `inflight`, `uuid@8`, …); son avisos, no errores, y no son del repo.

**Lo que faltaba y nadie había notado: nada en el repositorio fija la versión de Node.** No hay `.nvmrc`, no hay `.node-version`, no hay `engines` en `package.json`, y `@types/node` dice `^20` mientras el proyecto corre en v22.23.4. El CI de D4 necesita una versión y no tenía de dónde sacarla. Creado `.nvmrc` con `22`, que es donde el proyecto demostradamente funciona; `setup-node` lo lee con `node-version-file`.

**Acta pendiente, chica:** confirmar contra el tablero de Vercel que su proyecto también construye con Node 22. Desde esta sesión no se puede (403). Si Vercel usa otra, mandan ellos y el `.nvmrc` se ajusta.

### Task D12: Acordar la gramática del acta con el frente de H20 ANTES de escribir D8, no después

`mediano` · bloqueado por: código · *la encontró el escéptico*

Las notas del plan dicen que la gramática del acta de D8 es la misma que H20 necesita para las 23 migraciones sin confirmación escrita, y que 'vale la pena que acuerden la línea antes'. Pero eso quedó en las notas y no es una tarea de nadie, con lo cual no va a pasar. Si D8 se ejecuta primero, el grep de estado-plan.sh fija un formato de hecho; si H20 se ejecuta primero, fija otro. El costo de arreglarlo después es reescribir las actas ya firmadas, que son justamente el tipo de evidencia que no se debería reescribir.

**Files:** `/home/user/Portal-AppsMPL/PENDIENTES.md`, `/home/user/Portal-AppsMPL/docs/superpowers/scripts/estado-plan.sh`

- [x] **Hecho cuando:** existe `docs/operacion/gramatica-del-acta.md`, y tanto D8 como E3 la nombran en vez de inventar cada uno la suya.

**Hecho el 2026-11-20.** La queja de esta tarea era exacta: la gramática «quedó en las notas y no es tarea de nadie», así que el primero que escribiera su script fijaría el formato de hecho para los demás. Ahora es un archivo, con las dos líneas (`**Hecho cuando:**` y `**Acta:**`), quién la usa, y la regla del marcado en el mismo commit del merge.

Lleva además la lección que estas tareas dejaron, escrita como regla: **antes de escribir un «Hecho cuando», correrlo sin haber hecho la tarea; si sale bien, no verifica nada.** Con los dos casos reales de este plan —el `touch` sobre un archivo vacío y el `grep -q` que se satisface con un comentario— porque una regla con su contraejemplo al lado se entiende y una sola no.

---

# Etapa 3 — HEAD sin datos personales

**Objetivo.** Que el árbol de trabajo de hoy no contenga ningún dato personal real —correo, nombre completo, identidad, diagnóstico, nombre de adjunto médico— ni lo siga produciendo cada día. Z5 = sacar los 44 nombres completos reales de los 7 archivos fuera del padrón que el escéptico del Frente A encontró: lib/rrhh/guard.ts:171, lib/rrhh/tramites/constancia-pdf.test.ts (:21, :83, :240), lib/rrhh/tramites/constancia-server.test.ts (:76, :113) y tres documentos.

**Por qué va acá.** Porque la reescritura de la historia (etapa 4) es irreversible y una sola pasada: todo lo que esté sucio en HEAD en ese momento se queda sucio en HEAD después, y limpiarlo luego cuesta otra pasada que ya no se va a hacer. A1 va aquí y no después porque el cron corre todos los días a las 13:00 UTC y repone la fuga sola: limpiar la historia sin arreglar el cron es barrer debajo de una canilla abierta. A2 arrastra el saneo de docs/superpowers/plans/2026-09-06-reescribir-historial-datos-reales.md, que es el cuarto de los cuatro archivos trackeados con correo personal (lo verifiqué: los cuatro son supabase/seed.sql, apps/IT-Manager/MPL_IT_Manager.html, legado-miniportal/referencias/MPL-Flujo-Reclamo-Gastos-Medicos.json y ese plan) y sin él A2 no puede pasar su propia prueba. Z5 existe porque el objetivo declarado del Frente A nombra «nombre de paciente» y ninguna de sus ocho tareas cubre los nombres fuera del padrón.

**En paralelo con.** Etapa 1; Etapa 2

**La etapa se cierra cuando.** Con el conjunto de los 45 correos congelado en un archivo de referencia ANTES de sintetizar: `git ls-files -z | xargs -0 grep -lIF -f <referencia>` no devuelve ningún archivo fuera de los buzones funcionales de la lista blanca (hoy devuelve 4). Los 44 nombres completos no aparecen en ningún archivo trackeado fuera de la referencia (hoy aparecen en 9). Una pasada DENTRO de los binarios trackeados —descomprimir el .docx en un directorio aislado y grepear— no encuentra correos reales; un `grep -I` jamás va a probar esto. Y `grep -nE 'console\.' app/api/rrhh/avisos-diarios/route.ts lib/rrhh/notificaciones-server.ts lib/reclamos/*.ts | grep -iE 'fallidos|destinatario|nombre|email|\.message'` no devuelve nada salvo las excepciones declaradas una por una con su motivo.


### Task A3: Sanear legado-miniportal/referencias/ en HEAD

`chico` · bloqueado por: nada

Es el punto 4 del encargo. Verifiqué el contenido pieza por pieza: el export de n8n lleva 2 correos reales (líneas 199 `sendTo` y 210 `ccList`), el path del webhook de producción y 3 webhookId; el .docx lleva 3 correos reales y es de otro proyecto. Lo que NO lleva datos: los dos PDF, el CSV (metadatos de campos de Salesforce, 531 filas) y el otro JSON. Si no se hace, la limpieza de la historia (A5) dejaría los mismos correos vivos en HEAD.

**Files:** `legado-miniportal/referencias/MPL-Flujo-Reclamo-Gastos-Medicos.json`, `legado-miniportal/referencias/DRN - MPL 01 2026.docx`, `legado-miniportal/referencias/Manual-de-Marca-MPL.pdf`, `legado-miniportal/referencias/Portal Clientes - MPL (Corregido).json`, `legado-miniportal/referencias/camposreclamospolizaypolizadetalledelimitado.csv`, `legado-miniportal/referencias/implementation_plan_v2.md`, `legado-miniportal/SECURITY_NOTICE.md`

- [x] **Hecho cuando:** cd /home/user/Portal-AppsMPL && grep -rohI "[A-Za-z0-9._%+-]\+@mpl\.hn" legado-miniportal/ | sort -u   tiene que devolver solo buzones funcionales (hoy devuelve karen.rodriguez@ y soportetecnico@). Y  python3 -I -c "import json;d=json.load(open('legado-miniportal/referencias/MPL-Flujo-Reclamo-Gastos-Medicos.json'));print('ok')"  para confirmar que el JSON sigue siendo válido.

> ⚠ **1 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - La verificación no ve el archivo mas sucio de la carpeta. `grep -rohI ... legado-miniportal/` lleva -I, así que SALTEA los binarios: el .docx es un zip y sus correos son invisibles para ese comando. Lo abri en aislado y…

*5 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task A3.*

### Task A7: Reclamos: sacar el nombre del adjunto médico de la auditoría y el error de PostgREST del log

`chico` · bloqueado por: nada

Es la parte de datos personales de H13, y es acotada y verificable. Comprobé que audit_log se escribe y NADIE lo lee: el único `audit_log` de todo el árbol es el insert de lib/reclamos/audit.ts:10. Mientras tanto lib/reclamos/actions.ts:303 y :348 guardan ahí el NOMBRE ORIGINAL del adjunto médico, que en la práctica trae el nombre del paciente y a veces el diagnóstico; y audit.ts:18 imprime `error.message` de PostgREST, que puede traer «Failing row contains (...)» con esa fila entera — el riesgo que lib/rrhh/casos/registro.ts ya documenta en su cabecera para el módulo de casos.

**Files:** `lib/reclamos/audit.ts`, `lib/reclamos/actions.ts`, `lib/rrhh/casos/registro.ts`

- [x] **Hecho cuando:** cd /home/user/Portal-AppsMPL && npx vitest run lib/reclamos   verde ; y  grep -n 'console\.' lib/reclamos/*.ts  tiene que devolver solo la línea permitida de audit.ts, sin `error.message` ; y el guardián de A1 rojo cuando se repone la forma vieja.

> ⚠ **1 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - El como_se_verifica es inalcanzable con los pasos listados. Dice que `grep -n 'console\.' lib/reclamos/*.ts` «tiene que devolver solo la linea permitida de audit.ts». Hoy devuelve 8 lineas y los pasos de A7 solo tocan un…

*7 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task A7.*

**Hecho el 2026-11-20.** Los ocho `console.` del módulo pasan a uno solo, `lib/reclamos/registro.ts`, con etapa de lista cerrada. Queda una excepción declarada (`copiar-datos.ts`, aviso de variable de entorno faltante).

La bitácora de auditoría guardaba `{ nombre, bytes }` y `{ nombre: adjunto.nombre_original }`: pasa a guardar el id de la fila.

**La tercera puerta, que el plan no había visto:** `sync-sf.ts` armaba un error con `No se pudo leer el archivo ${a.nombre_original} del bucket`, y ese texto viajaba al log, a `reclamos.sf_sync_error` **y** a una nota del reclamo. El nombre sale del mensaje. En vez del texto, la bitácora guarda una CLASE de una unión cerrada que cada sitio declara; el tipo encontró un noveno sitio de fallo que el grep no había visto.

Cuatro mutaciones, las cuatro atrapadas.

### Task A1: Sacar nombres y correos de los logs del cron diario, con guardián estructural

`chico` · bloqueado por: nada

Cierra H25 y los dos agujeros hermanos que encontré. El cron corre todos los días a las 13:00 UTC (vercel.json) y cada envío fallido escribe `{ nombre, email, error }` de un colaborador a los logs de Vercel, con la retención y el acceso que tengan esos logs. Si no se hace, la fuga se repone sola cada día, incluso después de limpiar la historia.

**Files:** `app/api/rrhh/avisos-diarios/route.ts`, `lib/rrhh/avisos-server.ts`, `lib/rrhh/notificaciones-server.ts`, `lib/rrhh/avisos-diarios-route.test.ts`, `lib/rrhh/casos/registro.ts`, `lib/rrhh/casos/aislamiento.test.ts`, `lib/rrhh/avisos-actions.ts`

- [x] **Hecho cuando:** cd /home/user/Portal-AppsMPL && npx vitest run lib/rrhh/avisos-diarios-route.test.ts lib/rrhh/sin-datos-personales-en-logs.test.ts  (hoy el primero da 15 tests verdes en 562 ms) ; y  grep -nE 'console\.' app/api/rrhh/avisos-diarios/route.ts lib/rrhh/notificaciones-server.ts | grep -iE 'fallidos|destinatario|, e\)|nombre|email'  tiene que no devolver nada.

*8 pasos y 2 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task A1.*

**Hecho el 2026-11-20.** `[avisos] envíos fallidos: total=3 sin-empresa=1 reserva=0 envio=2` en vez de la lista de personas. El guardián `lib/sin-datos-personales-en-logs.test.ts` (creado en A7) se ensancha al camino del cron, por lista de archivos y no por directorio: `lib/rrhh` entero tiene 72 consolas y no todas están bajo esta regla todavía.

**Se amplió a las cuatro líneas que el escéptico señaló** (opción (a)), incluida `route.ts:119`, que imprimía `purga.error` de una función SQL. Y a dos más que ni el plan ni el escéptico habían nombrado: `notificaciones-server.ts:257` imprimía el correo del destinatario en un `console.info` de éxito —un aviso de que todo salió bien que dejaba una dirección en los logs en cada reintento— y `avisos-server.ts:256` imprimía el código y el mensaje de Postgres.

**Decisión sobre D2, distinta de la que el plan recomendaba:** el cuerpo de la respuesta CONSERVA el detalle. El plan proponía reducirlo también. No lo hice porque el cuerpo está detrás del secreto del cron y es efímero, mientras que el log queda en un sistema de terceros con retención desconocida: el riesgo no es comparable, y reducir el cuerpo le quita el detalle a quien depura a mano. El detalle por persona sigue además en el camino con sesión, que es lo que la pantalla de RRHH pinta.

**Seis pruebas existentes fijaban el texto viejo y se actualizaron.** Dos de ellas afirmaban literalmente «el detalle, al log» para la purga: esa afirmación se invierte, porque es justo la fuga que el escéptico señaló. El caso nuevo comprueba que lo impreso no contiene ni un arroba ni un nombre, y la mutación que repone el volcado lo pone en rojo.

### Task A2: Sintetizar el padrón real: supabase/seed.sql y apps/IT-Manager/MPL_IT_Manager.html

`grande` · bloqueado por: nada · *el diseñador la marcó mediano; corregido*

Cierra H11 y el H11-bis que encontré. Los 43 correos personales y los 44 nombres completos están en esos dos archivos y en ningún otro lado del código. Comprobé que ningún test ni ningún archivo fuente los usa, y que supabase/seed.sql no lo corre nadie, así que sintetizar es barato y no rompe nada: hoy la barrera para hacerlo es creer que sí rompe.

**Files:** `supabase/seed.sql`, `apps/IT-Manager/MPL_IT_Manager.html`, `supabase/migrations/20260821000001_rrhh_catalogos.sql`, `supabase/seed-pruebas.sql`, `scripts/pruebas/db.mjs`, `docs/superpowers/plans/2026-08-21-rrhh-incremento-0.md`, `PENDIENTES.md`

- [x] **Hecho cuando:** cd /home/user/Portal-AppsMPL && git ls-files -z | xargs -0 grep -ohI "[A-Za-z0-9._%+-]\+@mpl\.hn" | sort -u   tiene que devolver SOLO la lista blanca (hoy devuelve 45 reales). Además: npx vitest run  verde, y  npm run pruebas:db:reiniciar  sigue levantando la base local (no toca seed.sql: scripts/pruebas/db.mjs:45 apunta a seed-pruebas.sql).

> ⚠ **2 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - El como_se_verifica no prueba lo que dice. `git ls-files -z | xargs -0 grep -ohI "[A-Za-z0-9._%+-]\+@mpl\.hn" | sort -u` devuelve HOY 150 direcciones distintas, no 45: el patron no distingue el padron real de los cientos…
> - El «porque» descansa en dos afirmaciones falsas que son las que justifican el alcance. (a) «los 44 nombres completos están en esos dos archivos y en ningún otro lado del código»: arme los 44 nombres completos de seed.sql…

*8 pasos y 2 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task A2.*

**Hecho el 2026-11-20.** Los dos padrones son sintéticos. Se conservó **todo** salvo nombre y correo, así que los conteos que la auditoría del Incremento 0 usa como línea base quedan intactos por construcción y están verificados por `lib/sin-padron-real.test.ts`: 44 filas, 13 con departamento y 31 sin, 10 departamentos con «Producción» y «Producción TGA» separados, las cuatro sedes, una persona inactiva y dos con nota.

Se sintetizaron además los equipos: número de serie, `it_tag` y sobre todo los **ids de AnyDesk**, que son identificadores de acceso remoto.

**El guardián va al derecho y no al revés**, por la corrección del escéptico: una lista negra tendría que guardar los correos reales en el repositorio, que es lo que esto viene a evitar, y una lista blanca sobre todo el árbol chocaría con las ~150 direcciones sintéticas de los archivos de prueba. Así que la regla está acotada a los dos archivos QUE SON un padrón, con la lista de los 44 sintéticos declarada.

**Dos errores propios, encontrados y corregidos en la misma tanda:**
1. Verifiqué que no se repitiera el nombre COMPLETO y nada más, y quedaron **tres nombres de pila y seis apellidos reales** repartidos en otras combinaciones del padrón sintético. Hay que comprobar las partes por separado.
2. Una fila del prototipo de IT Manager quedó con el nombre real y el correo sintético, porque su nombre no coincidía con el del seed para el mismo correo. Era una segunda divergencia entre los dos archivos, además de la que el plan ya anticipaba.

**Una divergencia preexistente se declara en vez de taparse:** el prototipo tiene **una persona menos** que el seed. No se le inventa una fila para que cuadre un test recién escrito; es un archivo muerto y su padrón es la foto de lo que tenía.

**Barrido final contra la referencia congelada:** cero correos personales y cero nombres completos en todo el árbol versionado, con **una excepción declarada**: la línea de atribución de `docs/superpowers/specs/2026-08-21-rrhh-brainstorm.md:452`, que nombra a los participantes de una sesión de diseño. Es procedencia de un documento, no un padrón —sin correo, sede ni departamento— y quitarla rompería la trazabilidad de quién afirmó qué. **Si MPL prefiere que salga, es una línea.**

### Task Z5: Sacar los 44 nombres completos reales de los siete archivos fuera del padrón

`mediano` · bloqueado por: código

El objetivo del Frente A nombra «nombre de paciente» y ninguna de sus ocho tareas cubre los nombres fuera del padrón. Dos de los siete archivos DEPENDEN del dato para pasar.

**Files:** `lib/rrhh/guard.ts:171`, `lib/rrhh/tramites/constancia-pdf.test.ts:21,83,240`, `lib/rrhh/tramites/constancia-server.test.ts:76,113`

- [x] **Hecho cuando:** Los 44 nombres completos no aparecen en ningún archivo trackeado fuera del archivo de referencia. Hoy aparecen en 9.

*2 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task Z5.*

**Hecho el 2026-11-20, junto con A2.** Los 44 nombres completos salieron de los siete archivos que el escéptico encontró, más dos que él tampoco vio: `lib/rrhh/tramites/admin-actions.test.ts` y el plan de Trámites, que citan el mismo fixture. Y el plan del 2026-09-06 (A10) quedó saneado: era el cuarto archivo con un correo personal.

**Lo que el barrido por nombre completo NO veía:** ocho fixtures tenían el nombre **partido** en `first_name` y `last_name`. Un `grep` de «Nombre Apellido» los daba por limpios. El barrido se corrigió para buscar también las dos partes en la misma línea.

### Task A9: Sacar del arbol los nombres completos reales del padron (código, tests y docs), no solo los correos

`mediano` · bloqueado por: código · *la encontró el escéptico*

El objetivo declarado del frente nombra «nombre de paciente» y «correo de colaborador», pero ninguna tarea cubre los NOMBRES de los 44 colaboradores fuera de los dos archivos del padron, y el barrido de A8 solo mira correos. Arme los 44 nombres completos de seed.sql y grepee todo lo trackeado: aparecen en 7 archivos mas. Dos son TESTS que dependen del dato (lib/rrhh/tramites/constancia-pdf.test.ts usa el nombre completo de una persona real como `emisor:` y lo afirma en :21, :83 y :240; constancia-server.test.ts lo afirma en :76 y :113), y uno es código (lib/rrhh/guard.ts:171, en un comentario que liga rrhh@mpl.hn con el nombre de la persona). O sea: se puede ejecutar A2 entera, sintetizar seed.sql y el HTML, correr el barrido de A8, ver cinco PASA, y seguir teniendo nombres de personas reales en el repositorio y en su historia — incluido en el diff que A5 no va a reemplazar, porque esos nombres no están en las 11 categorias del --replace-text.

**Files:** `lib/rrhh/guard.ts`, `lib/rrhh/tramites/constancia-pdf.test.ts`, `lib/rrhh/tramites/constancia-server.test.ts`, `docs/superpowers/plans/2026-10-15-tramites.md`, `docs/superpowers/specs/2026-08-21-rrhh-brainstorm.md`, `docs/superpowers/plans/2026-08-21-rrhh-incremento-0.md`, `PENDIENTES.md`, `supabase/seed.sql`

- [x] **Hecho cuando:** (definir al abrir la tarea)

**Hecho el 2026-11-20, junto con A2.** Los 44 nombres completos salieron de los siete archivos que el escéptico encontró, más dos que él tampoco vio: `lib/rrhh/tramites/admin-actions.test.ts` y el plan de Trámites, que citan el mismo fixture. Y el plan del 2026-09-06 (A10) quedó saneado: era el cuarto archivo con un correo personal.

**Lo que el barrido por nombre completo NO veía:** ocho fixtures tenían el nombre **partido** en `first_name` y `last_name`. Un `grep` de «Nombre Apellido» los daba por limpios. El barrido se corrigió para buscar también las dos partes en la misma línea.

### Task A10: Sanear docs/superpowers/plans/2026-09-06-reescribir-historial-datos-reales.md ANTES de A2

`mediano` · bloqueado por: código · *la encontró el escéptico*

Es el cuarto de los cuatro archivos trackeados con correo personal (lo confirme: 1 aparicion), y ninguna tarea lo toca antes de A5. A2 llega primero y su verificación exige que el arbol este limpio de correos reales: con este archivo todavia sucio, A2 no puede pasar su propia prueba y el ejecutor va a tener que improvisar (lo mas probable: meterlo en la lista blanca, que es justo lo contrario de lo que el frente quiere). A5 paso 4 si lo limpia, porque el --replace-text pega también en HEAD, pero eso es tres tareas despues. El plan lo nombra en el estado (dice que karen.rodriguez@ aparece «en el JSON de n8n y el propio plan de reescritura») y después no le asigna duena.

**Files:** `docs/superpowers/plans/2026-09-06-reescribir-historial-datos-reales.md`

- [x] **Hecho cuando:** (definir al abrir la tarea)

**Hecho el 2026-11-20, junto con A2.** Los 44 nombres completos salieron de los siete archivos que el escéptico encontró, más dos que él tampoco vio: `lib/rrhh/tramites/admin-actions.test.ts` y el plan de Trámites, que citan el mismo fixture. Y el plan del 2026-09-06 (A10) quedó saneado: era el cuarto archivo con un correo personal.

**Lo que el barrido por nombre completo NO veía:** ocho fixtures tenían el nombre **partido** en `first_name` y `last_name`. Un `grep` de «Nombre Apellido» los daba por limpios. El barrido se corrigió para buscar también las dos partes en la misma línea.

### Task A11: Una comprobacion que mire dentro de los archivos binarios trackeados

`mediano` · bloqueado por: código · *la encontró el escéptico*

Las cinco comprobaciones de A8 y las verificaciones de A2 y A3 son todas grep sobre texto, con -I explicito o implicito. El .docx de legado es un zip: lo abri en un directorio aislado y tiene 3 correos reales, uno de ellos (proyectos@mpl.hn) que no esta en ningún otro lado del repositorio. Hoy, y después de ejecutar el frente entero con D3 = no, todas las comprobaciones dan verde con ese archivo intacto. Un barrido que no puede ver el archivo mas sucio del arbol es exactamente el modo de fallo que A8 dice querer evitar («un barrido que de PASA sin comprobar nada»).

**Files:** `scripts/privacidad/barrer.mjs`, `legado-miniportal/referencias/DRN - MPL 01 2026.docx`, `legado-miniportal/referencias/Manual-de-Marca-MPL.pdf`

- [x] **Hecho cuando:** (definir al abrir la tarea)

---

# Etapa 4 — EL PUNTO DE NO RETORNO: la reescritura de la historia

**Objetivo.** Que los datos de salud de personas reales dejen de ser recuperables de la historia de git, y que el repositorio quede con una sola rama y un mirror de vuelta atrás con fecha de destrucción escrita.

**Por qué va acá.** Es el único paso irreversible del plan y el único que invalida todo clon, todo worktree y toda rama abierta. Hoy no cuesta nada: lo comprobé, las 8 ramas remotas están a 0 commits de main y el árbol está limpio. Cada PR que abra cualquier otro frente a partir de mañana es un clon más que hay que rehacer y una coordinación más. Va DESPUÉS de la etapa 3 porque el --replace-text pega también en HEAD y conviene que HEAD ya esté como tiene que quedar, y va ANTES de la etapa 5 porque un .github/workflows/ creado antes es lo primero que el force-push dejaría huérfano. Precondición dura: la respuesta de Z3. Si mpl-reclamos-handoff se entregó a un externo, esta etapa se replanifica entera antes de empezar, no durante.

**La etapa se cierra cuando.** `git ls-remote --heads origin` devuelve solo refs/heads/main (hoy devuelve 9, verificado). Sobre el mirror reescrito y ANTES del push: los ONCE términos del --replace-text dan 0 en `git log --all --oneline -S'<término>' | wc -l`, y los DOS excluidos a propósito (el nombre de la aseguradora y el dominio Lightning) siguen dando 3 y 12 — si bajaron a 0, el replace-text pegó donde no debía y se descarta el mirror. `git rev-list --count --all` sigue dando 701 y NINGÚN commit conserva su SHA: `git log --reverse --format=%H | head -1` ya no es b99d6f7. Después del push, desde un clon nuevo, `git cat-file -t 06d5ca7` falla. El mirror existe, `git -C <mirror> rev-parse HEAD` da b266a9037c41e5261e16ab1161808f555312d917 y su fecha de destrucción (30 días) está escrita en PENDIENTES.md.

**Hecho el 2026-11-20.** El `sendTo` del flujo de n8n lleva ahora `destinatario-real-en-n8n@ejemplo.invalid`; se conserva `soportetecnico@` en el `ccList`, que es un buzón funcional. Queda `legado-miniportal/referencias/README.md` con qué se sacó, qué se dejó a propósito y por qué.

**La decisión que el escéptico pedía tomar acá y no delegar:** `DRN - MPL 01 2026.docx` se borra de HEAD. Es el documento de requerimientos de **otro proyecto** (IA en Conciliación de Comisiones, Cobros, marzo 2026), ningún archivo de este repositorio lo nombra, y verifiqué sus **tres correos reales** abriéndolo en aislado —uno de una persona que no está en el padrón del portal—. Los llevaba dentro del zip que es un `.docx`, así que ningún `grep -I` los veía. Sigue en la historia hasta `A5`.

**Hecho el 2026-11-20.** `scripts/privacidad/binarios-declarados.mjs` más su prueba. Exige que todo archivo versionado que un `grep` no pueda leer esté declarado con qué es y cómo se lo miró.

**El criterio «binario» resultó ser el equivocado**, y la heurística obvia falla en este mismo repositorio: `MPL_MiniPortal_Plan.pdf` no tiene un solo byte NUL en sus 17.857 bytes, así que `git ls-files --eol` lo reporta como texto. El criterio pasa a ser «opaco para un `grep`», por firma de formato, con el barrido de NUL como red de atrás. Lo cazó la prueba sintética del detector.

Sobre el manual de marca se declara lo que se sabe y no más: `pdftotext` devuelve 34 caracteres porque su texto está en imágenes, así que no se puede afirmar que no haya un correo impreso en una página. «No se pudo comprobar» es honesto; «limpio» sin haber mirado, no.

### Task A4: Quiescencia, poda de ramas y PUNTO DE NO RETORNO

`grande` · bloqueado por: un acceso · *el diseñador la marcó chico; corregido* · depende de A1, A2, A3, A7

La reescritura es irreversible y rompe todo clon. El paso de quiescencia del plan viejo está mal planteado hoy: asume dos máquinas con OneDrive y no sabe de los clones de sesiones en la nube. Sin este paso, un force-push mientras una máquina tiene trabajo sin empujar es la forma más fácil de perder commits, y no hay vuelta atrás desde GitHub.

**Files:** `lib/copias-de-conflicto.ts`, `docs/superpowers/plans/2026-09-06-reescribir-historial-datos-reales.md`, `PENDIENTES.md`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: git ls-remote --heads origin   tiene que devolver solo refs/heads/main (hoy devuelve 9). Y  gh api repos/soportetecnicompl/Portal-AppsMPL --jq '{forks_count,network_count,pushed_at}'   para confirmar que sigue sin forks. Y: el mirror existe, `git -C <mirror> rev-parse HEAD` da b266a9037c41e5261e16ab1161808f555312d917, y la fecha de destrucción está escrita en PENDIENTES.md.

*6 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task A4.*

### Task A5: La reescritura con git filter-repo y su verificación

`grande` · bloqueado por: código · *el diseñador la marcó mediano; corregido* · depende de A1, A2, A3, A4, A7

Cierra H10. Los datos de salud de personas reales siguen recuperables con un comando de una línea. Es el único hallazgo de los 25 con consecuencia legal directa y el único que no depende de nadie más. Si no se hace, todo lo demás de este frente es cosmético: la historia los sigue sirviendo.

**Files:** `lib/reclamos/copiar-datos.test.ts`, `lib/reclamos/identidad.test.ts`, `lib/reclamos/polizas.test.ts`, `lib/reclamos/termino-busqueda.test.ts`, `lib/reclamos/sync-sf.test.ts`, `lib/reclamos/filtros.test.ts`, `lib/reclamos/copiar-datos.ts`, `docs/superpowers/plans/2026-09-06-reescribir-historial-datos-reales.md`

- [ ] **Hecho cuando:** Sobre el mirror reescrito, antes del push: for t in <los 13 términos>; do echo -n "$t: "; git log --all --oneline -S"$t" | wc -l; done   tiene que dar 0 en los 13. Y `git rev-list --count --all` = 701. Después del push, desde un clon nuevo: `git cat-file -t 06d5ca7` tiene que FALLAR (el SHA viejo ya no existe) mientras que el commit anterior sigue resolviendo.

> ⚠ **2 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - La verificación 7(c) —«los 71 commits anteriores a 06d5ca7 tienen que CONSERVAR su SHA»— es FALSA, y la frase de cierre («git cat-file -t 06d5ca7 tiene que FALLAR mientras que el commit anterior sigue resolviendo») tambi…
> - Contradiccion interna entre el paso 3 y la verificacion. El paso 3 excluye a proposito DOS de las 13 categorias del --replace-text (el nombre de la aseguradora y el dominio Lightning del org), con buen argumento. Pero el…

*10 pasos y 2 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task A5.*

---

# Etapa 5 — La puerta: integración continua, el gancho y el método

**Objetivo.** Que ningún cambio llegue a main sin que una máquina haya corrido tipos, lint y las 5727 pruebas; que el estado del plan maestro se calcule con un comando; y que alguien que no sea Jeffrey pueda arrancar el repo leyendo dos archivos de la raíz.

**Por qué va acá.** Después de la reescritura porque el workflow es lo primero que un force-push deja huérfano y su primera corrida tiene que ser sobre la historia nueva. Después de la etapa 2 porque un CI que sale rojo más de la mitad de las veces por algo que no es un error se vuelve decoración en una semana. Y antes de las etapas 6 a 11 porque ahí entran ~50 PRs: hoy 111 PRs se fusionaron sin que nada corriera tsc, eslint ni vitest, y la única puerta es el next build de Vercel, que llega después del merge. A8 y D8 entran aquí juntos y no en sus frentes: A8 es el barrido de privacidad y D8 el comando de estado del plan, y los dos se enganchan al mismo workflow, que es lo que Z4 acordó el día 1.

**En paralelo con.** Etapa 6 (solo E1, E3, E4 y E8, que son escritura local sin SQL)

**La etapa se cierra cuando.** `gh api repos/soportetecnicompl/Portal-AppsMPL/actions/workflows --jq '.total_count'` devuelve 1 (hoy devuelve 0, verificado). `git ls-files -s scripts/git-hooks/pre-push` empieza con 100755 y no con 100644, y un push con un error de tipos deliberado se rechaza imprimiendo la primera línea identificable del gancho. `node scripts/privacidad/barrer.mjs` sale 0 e imprime sus SEIS comprobaciones en PASA (las cinco de correos, más la de los 44 nombres completos y la que mira dentro de los binarios trackeados). `bash docs/superpowers/scripts/estado-plan.sh` imprime una línea por tarea del plan maestro y sale 0, y `npx vitest run scripts/plan` está en verde. Existen README.md y CLAUDE.md en la raíz, y la prueba que de verdad cierra H16: alguien que nunca vio el repo sigue el README en una máquina limpia y llega a http://localhost:3100 sin preguntarle nada a Jeffrey.


### Task D4: El workflow de GitHub Actions: tipos, lint y pruebas en cada PR y en cada push a main

`chico` · bloqueado por: nada · *el diseñador la marcó mediano; corregido* · depende de D1, D3

Cierra H3. Hoy la única puerta es el next build de Vercel, que llega después del merge y solo atrapa errores de tipos. 111 PRs entraron sin que nadie corriera las 5727 pruebas. Esta tarea pone la puerta; D5 decide si además bloquea.

**Files:** `/home/user/Portal-AppsMPL/.github/workflows/verificacion.yml`, `/home/user/Portal-AppsMPL/.nvmrc`, `/home/user/Portal-AppsMPL/package.json`

- [ ] **Hecho cuando:** Local, antes de abrir la PR: `cd /home/user/Portal-AppsMPL && test -f .nvmrc && test -f .github/workflows/verificacion.yml && npx tsc --noEmit && npx eslint . --max-warnings 0 && npm test; echo "las tres puertas: $?"` → 0. Después del merge, desde cualquier sesión: `gh api repos/soportetecnicompl/Portal-AppsMPL/actions/workflows --jq '.total_count'` → tiene que devolver 1 (hoy devuelve 0; esa ruta del API sí pasa el proxy, la probé). Y en la PR siguiente, la comprobación 'Tipos, lint y pruebas' tiene que aparecer en verde al pie de la conversación.

*8 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task D4.*

### Task D5: La puerta que sí se puede poner hoy: gancho pre-push, y la regla de rama solo si MPL aprueba GitHub Pro

`chico` · bloqueado por: nada · depende de D4

Comprobado con el API: en este repo privado de cuenta personal NO se puede exigir que una comprobación pase antes de fusionar (rulesets responde 'Upgrade to GitHub Pro or make this repository public'). Sin eso el CI informa pero no detiene nada, y quien trabaja solo con sesiones de agente puede fusionar en rojo sin enterarse. El gancho local mueve la puerta a antes del push, que es donde sí se puede cerrar sin pagar.

**Files:** `/home/user/Portal-AppsMPL/scripts/git-hooks/pre-push`, `/home/user/Portal-AppsMPL/README.md`

- [ ] **Hecho cuando:** cd /home/user/Portal-AppsMPL && git config core.hooksPath  →  imprime scripts/git-hooks. Y la prueba de que muerde: `git switch -c descarte-gancho && sed -i 's/const vacio =/const vacio: number =/' components/rrhh/casos/seguimiento-por-codigo.tsx && git commit -am 'prueba del gancho' && git push origin descarte-gancho` → tiene que rechazar el push por el error de tipos. Después: `git reset --hard origin/main && git switch main && git branch -D descarte-gancho`. Si MPL paga Pro: `gh api repos/soportetecnicompl/Portal-AppsMPL/rulesets --jq 'length'` deja de dar 403 y devuelve 1.

*6 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task D5.*

### Task A8: Dejar el frente verificable desde afuera, con un comando

`chico` · bloqueado por: código · depende de A1, A2, A3, A5, A7

Corrige el defecto de método diagnosticado: las 711 casillas de los nueve planes de septiembre y octubre están sin marcar aunque el código está mergeado, así que un plan de este repo hoy no sirve para saber qué se hizo. Este frente es el que MÁS necesita ser auditable, porque puede haber que demostrarle a un tercero que los datos ya no están. Y no hay integración continua que lo corra por nadie: .github no existe, lo confirmé.

**Files:** `PENDIENTES.md`, `scripts/pruebas/verificar.mjs`, `vitest.config.ts`

- [ ] **Hecho cuando:** cd /home/user/Portal-AppsMPL && node scripts/privacidad/barrer.mjs  sale con 0 e imprime cinco PASA ; npx vitest run scripts/privacidad  verde ; y la sección de PENDIENTES.md tiene sus renglones llenos con fecha y commit.

*5 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task A8.*

### Task D8: La disciplina de seguimiento del plan maestro: el estado se calcula, no se declara

`mediano` · bloqueado por: nada · depende de D4

711 casillas sin marcar en nueve planes mergeados es el síntoma de un método, no un descuido. La casilla es una afirmación que nadie verifica y que cuesta cero poner o no poner, así que se deja de poner. Este frente no sirve de nada si el plan maestro termina igual: dentro de tres meses nadie va a saber qué de estas 25 cosas quedó hecha.

**Files:** `/home/user/Portal-AppsMPL/docs/superpowers/scripts/estado-plan.sh`, `/home/user/Portal-AppsMPL/scripts/plan/estado-plan.test.ts`, `/home/user/Portal-AppsMPL/docs/superpowers/scripts/verificar-saneamiento.sh`, `/home/user/Portal-AppsMPL/PENDIENTES.md`, `/home/user/Portal-AppsMPL/.github/workflows/verificacion.yml`

- [ ] **Hecho cuando:** cd /home/user/Portal-AppsMPL && bash docs/superpowers/scripts/estado-plan.sh; echo "salida=$?"  →  imprime una línea por tarea del plan maestro (HECHO / FALTA / MANUAL-CON-ACTA / MANUAL-SIN-ACTA) y sale 0. Y `npx vitest run scripts/plan/estado-plan.test.ts` verde. La prueba de que el método sirve: borrar una línea `**Hecho cuando:**` del plan maestro y ver que esa prueba se pone roja.

> ⚠ **1 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - La tarea nunca nombra el archivo del plan maestro, y los tres entregables lo necesitan: estado-plan.sh tiene que recorrer sus `### Task N`, estado-plan.test.ts tiene que comparar el conjunto de ids del plan contra el del…

*7 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task D8.*

### Task D7: README.md y CLAUDE.md en la raíz, y qué hacer con los dos comandos de PowerShell

`mediano` · bloqueado por: nada · depende de D4

Cierra H16. Hoy el repo entero es conocimiento de una sola cabeza: 701 commits de una identidad, sin README, sin CLAUDE.md, y el único documento de arranque asume Windows. Si Jeffrey no está, nadie puede ni levantar el proyecto, y ninguna de las reglas que hacen que este código sea seguro (sin RLS, clienteConAmbito, el conteo de filas) está escrita donde alguien la lea antes de romperla.

**Files:** `/home/user/Portal-AppsMPL/README.md`, `/home/user/Portal-AppsMPL/CLAUDE.md`, `/home/user/Portal-AppsMPL/scripts/plan/documentos-de-entrada.test.ts`, `/home/user/Portal-AppsMPL/docs/pruebas-local.md`, `/home/user/Portal-AppsMPL/package.json`

- [ ] **Hecho cuando:** cd /home/user/Portal-AppsMPL && npx vitest run scripts/plan/documentos-de-entrada.test.ts  →  verde. Y que muerde: `sed -i '/clienteConAmbito/d' CLAUDE.md && npx vitest run scripts/plan/documentos-de-entrada.test.ts` → roja; después `git checkout CLAUDE.md`. Prueba de humo humana, que es la que de verdad cierra H16: alguien que nunca vio el repo sigue el README en una máquina limpia y llega a http://localhost:3100 con un usuario de prueba, sin preguntarle nada a Jeffrey.

*6 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task D7.*

---

# Etapa 6 — Operación: qué corrió, cómo se vuelve atrás, qué falta configurar

**Objetivo.** Que cualquiera pueda responder en una tarde qué migraciones están aplicadas en la nube, qué pasa si hay que volver atrás, dónde está la copia de la base y qué variables le faltan a producción. Z6 = la tarea de media hora que ningún frente ejecuta: comparar la lista de variables configuradas en Vercel contra el catálogo de E8 y PONER las que falten, empezando por CRON_SECRET.

**Por qué va acá.** Porque las etapas 7, 8 y 11 pegan 13 migraciones nuevas en producción, a mano, sobre datos de personas reales, sin respaldo y sin entorno de ensayo, y hoy 23 de 25 migraciones posteriores al 2026-09-04 no tienen una sola confirmación escrita de haber corrido. Entrar al PR 2 del Incremento 3 sin saber en qué estado está la base es planificar sobre una suposición. A6 entra aquí, y no en el Frente A, porque necesita exactamente el mismo acceso al tablero de Vercel que E5: son un solo pedido a la misma persona. H3 y G3 entran aquí porque Z2 ya trajo la respuesta el día 1 y lo que queda es anotarla y, si hace falta, correr la migración. E9 se parte: E9a (la firma de logAudit y la pantalla) no está bloqueada; E9b (confirmar audit_log en la nube) ya está contestada por Z2.

**En paralelo con.** Etapa 5; Etapa 9

**La etapa se cierra cuando.** docs/operacion/migraciones-corridas.md tiene una fila por cada .sql que cumpla `/^[0-9]{8,14}_/` (62 hoy) y ninguna de las 25 posteriores al 2026-09-04 dice 'desconocido'. `npx vitest run lib/operacion` en verde. ROLLBACK.md existe en la raíz, trae el archivo de reverso que se pega y nombra el deployment más viejo que quedó en Vercel, con fecha. El bloque fechado de A6 en PENDIENTES.md tiene sus cinco renglones llenos, incluido `gh api .../pulls/21/files --jq '.[].patch' | grep -c '<término>'` en 0 o, si GitHub Support dice que no se puede, la respuesta del ticket y la decisión tomada con esa respuesta en la mano. Y `curl -H "Authorization: Bearer $CRON_SECRET" .../api/rrhh/avisos-diarios` deja de devolver 503.


### Task E1: El verificador único: una corrida dice qué migraciones están aplicadas en la nube

`grande` · bloqueado por: nada · *el diseñador la marcó mediano; corregido*

Cierra H20 y H9. Hoy para saber si una migración corrió hay que abrir 11 verificadores sueltos (y 12 de las 23 no tienen ninguno). Si nadie puede responder la pregunta en un minuto, nadie la hace, y el próximo despliegue se planea sobre una base que no se sabe en qué estado está. 20260911000001 es el caso puntual de H9: su único control quedó como comentario al pie del archivo, y el verificador de su hermana espera lo contrario.

**Files:** `/home/user/Portal-AppsMPL/supabase/migrations/verificar-estado-base.sql (CREAR)`, `/home/user/Portal-AppsMPL/lib/operacion/verificador-estado.test.ts (CREAR)`, `/home/user/Portal-AppsMPL/supabase/migrations/verificar-20261101-rrhh-ausencias.sql (MOLDE, no se toca)`, `/home/user/Portal-AppsMPL/supabase/migrations/verificar-20261011-fechas.sql (MOLDE para los chequeos sobre pg_get_functiondef)`

- [x] **Hecho cuando:** Dos comprobaciones, las dos corribles por otra persona. (1) El test estructural: `cd /home/user/Portal-AppsMPL && npx vitest run lib/operacion/verificador-estado.test.ts` — verde, y rojo si se le borra un renglón al verificador. (2) La calibración contra una base que SÍ tiene todas las migraciones: `npm run pruebas:db:reiniciar` (reconstruye el Postgres de Docker aplicando las 62 migraciones) y después `psql "postgresql://postgres:postgres@127.0.0.1:55322/postgres" -f supabase/migrations/verificar-estado-base.sql`. Ahí la salida TIENE que dar cero FALLA, porque esa base acaba de recibir todas las migraciones; si alguna fila dice FALLA, el testigo está mal escrito y hay que arreglarlo antes de llevar el archivo a la nube. Esta corrida local es lo que impide que el verificador mienta en producción.

> ⚠ **2 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - El verificador no puede responder la pregunta para la que existe. El plan lo arma como UNA sola sentencia (`with chequeos as (... union all ...)`) y autoriza explícitamente «`count(*)` sobre tablas». En Postgres los nomb…
> - Dos de los 25 testigos no distinguen «corrió» de «no corrió», que es lo único que el verificador tiene que decidir. El plan propone: 20261016000000 → función `rrhh_documentos_tramite_no_borrar()`, y 20261017000000 → func…

*10 pasos y 2 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task E1.*

### Task E3: El registro único de qué corrió, con un guardián que no deja que se quede a medias

`mediano` · bloqueado por: nada

Es el arreglo del defecto de método, no un documento más. Hoy hay 711 casillas sin marcar en nueve planes y dos plantillas de verificación con Fecha/Quién/Commit en blanco desde septiembre: el repo no tiene ningún lugar que diga qué se hizo. Un registro sin guardián se va a quedar igual de vacío que esas plantillas; por eso lo que define esta tarea no es el .md sino el test que lo obliga.

**Files:** `/home/user/Portal-AppsMPL/docs/operacion/migraciones-corridas.md (CREAR)`, `/home/user/Portal-AppsMPL/lib/operacion/registro-migraciones.test.ts (CREAR)`, `/home/user/Portal-AppsMPL/docs/superpowers/plans/2026-09-10-multiempresa-incremento-1-verificacion.md (MODIFICAR: líneas 3-5)`, `/home/user/Portal-AppsMPL/docs/superpowers/plans/2026-09-11-multiempresa-incremento-2-verificacion.md (MODIFICAR: líneas 3-5)`, `/home/user/Portal-AppsMPL/PENDIENTES.md (MODIFICAR: enlazar el registro desde la cabecera)`

- [x] **Hecho cuando:** `cd /home/user/Portal-AppsMPL && npx vitest run lib/operacion/registro-migraciones.test.ts` en verde. Y la comprobación de que no se olvidó ninguna: `ls supabase/migrations/*.sql | grep -v verificar- | grep -v contar- | wc -l` da 62, y `grep -c '^| 20' docs/operacion/migraciones-corridas.md` tiene que dar 62 también. El test (a) ya cubre esto, pero el conteo lo hace visible sin correr nada.

> ⚠ **1 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - El guardián de E3 se pone rojo el día que se mergea E4, y la comprobación que E3 ofrece deja de dar el número que dice. La regla (a) es «cada .sql de supabase/migrations/ que no sea verificador tiene exactamente una fila…

*6 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task E3.*

**Hecho el 2026-11-21.** `supabase/migrations/verificar-estado-base.sql`: una corrida de solo lectura contesta las **62** migraciones, no solo las 25 posteriores al 2026-09-04.

**Los testigos no se escribieron leyendo el SQL.** Sin Docker, levanté un Postgres 16 a mano, reproduje lo que Supabase trae de fábrica (roles `anon`/`authenticated`/`service_role`, esquema `auth`, `storage`, la publicación de realtime) y apliqué las 62 **una por una**, mirando qué objeto aparecía en el catálogo con cada una. 45 tienen un objeto nuevo; las otras **17 no** —solo siembran datos, cambian permisos, reescriben el cuerpo de una función o *quitan* cosas— y ésas llevan testigo escrito a mano.

**Calibrado en las dos direcciones**, que es lo único que prueba que un verificador sirve:
- base con las 62 → **62 CORRIO, 0 FALTA**;
- base con solo las primeras 40 → **exactamente 40 CORRIO y 22 FALTA, cero falsos positivos y cero falsos negativos**.

La segunda corrida encontró **tres testigos míos que estaban mal**, y los tres por la misma razón que el escéptico había señalado para otras dos: el objeto YA existía antes. `employees_estado_laboral_valido` lo crea una migración de agosto y ésta solo lo redefine (`licencia` → `permiso_sin_sueldo`); y los testigos por AUSENCIA (`licenses.company`, el unique de tres columnas, el default de `empresa_id`) son ciertos también cuando no existe nada, así que hubo que anclarlos al objeto padre.

Las dos correcciones del escéptico quedaron aplicadas: el verificador no es un solo `union all` —la parte estructural solo mira catálogos, y la de datos va aparte atrapando `undefined_table`—, y `20261016000000`/`20261017000000` se comprueban por el **cuerpo** de su función, no por su existencia.

Cuatro mutaciones contra el test estructural, las cuatro atrapadas.

### Task E2: Correr el verificador en la nube y dejar escrito el resultado

`chico` · bloqueado por: un acceso · depende de E1, E3

Es el paso que de verdad cierra H20: el verificador sin correr no responde nada. Y es donde se descubre si falta alguna de las 23, incluido el caso de H9 y el de audit_log de PENDIENTES.md:187. Mientras no se corra, cualquier plan que toque la base se está apoyando en una suposición.

**Files:** `/home/user/Portal-AppsMPL/supabase/migrations/verificar-estado-base.sql (se pega en el SQL Editor; lo crea E1)`, `/home/user/Portal-AppsMPL/docs/operacion/migraciones-corridas.md (se llena; lo crea E3)`, `/home/user/Portal-AppsMPL/PENDIENTES.md:187 (la casilla de la migración Fase 0, que acá se responde)`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: docs/operacion/migraciones-corridas.md tiene una fila por cada una de las 25 migraciones posteriores al 2026-09-04 más audit_log, todas con Fecha/Quién/Commit llenos y ninguna en estado 'desconocido'. Y `npx vitest run lib/operacion/registro-migraciones.test.ts` (el guardián de E3) pasa en verde, que es lo que impide que queden filas a medio llenar.

*7 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task E2.*

### Task G3: Confirmar en producción que 20260918 corrió, y dejar la constancia escrita

`chico` · bloqueado por: un acceso · depende de G1

Es la precondición de G1 y un agujero de H20 en este frente: PENDIENTES.md no menciona ni una vez la migración del catálogo (grep de 'nomina|nómina|20260918' sobre sus 1835 líneas: cero resultados), y no existe verificador para ella. Hoy nadie puede decir si las cuatro tablas existen en la nube. Si no existen, G1 falla ruidosamente (y está bien que así sea), pero además todo el Plan 2 estaría construyendo sobre tablas que no están.

**Files:** `supabase/migrations/verificar-20261121-nomina-catalogo.sql`, `supabase/migrations/20260918000000_nomina_catalogo_conceptos.sql`, `PENDIENTES.md`, `docs/superpowers/plans/2026-09-18-nomina-1-catalogo-y-motor.md`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: grep -n '20260918\|20261121' /home/user/Portal-AppsMPL/PENDIENTES.md — esperado: al menos dos líneas con fecha, nombre de quien lo corrió y el commit. Hoy ese grep devuelve cero. Y en el SQL Editor, el verificador de G1 entero devolviendo cuatro filas en true y cero privilegios de anon.

*5 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task G3.*

### Task H3: Confirmar que la Fase 0 corrió en la nube y que la auditoría de Reclamos está escribiendo de verdad

`chico` · bloqueado por: un acceso

Es el nudo de H13 y se puede desatar en una hora. `audit_log` se crea únicamente en 20260707_fase0...sql:106, la migración que PENDIENTES.md:187 marca como sin confirmar en la nube. logAudit (lib/reclamos/audit.ts) se traga cualquier error en un console.error. Si la tabla no existe, los nueve puntos de auditoría del único módulo con datos médicos en producción llevan cuatro meses escribiendo en el vacío y nadie se enteró. No se puede diseñar ninguna revisión de datos médicos sin saber primero si hay rastro o no lo hay.

**Files:** `lib/reclamos/audit.ts`, `lib/reclamos/actions.ts`, `supabase/migrations/20260707_fase0_reclamos_polizas_ot_portal_cliente.sql`, `supabase/migrations/20260820000000_seguridad_revocar_anon.sql`, `supabase/migrations/verificar-20261124-fase0-reclamos.sql (Create)`, `PENDIENTES.md`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: supabase/migrations/verificar-20261124-fase0-reclamos.sql existe y corre sin error contra el Postgres local. En PENDIENTES.md, la casilla de la línea 187 está marcada y debajo tiene la salida pegada con fecha y nombre; `grep -n 'Fase 0' PENDIENTES.md` ya no muestra 'falta confirmar'. Si hizo falta una migración nueva, existe su archivo y su verificador, y el verificador devuelve `relrowsecurity = true` y cero privilegios para anon y authenticated sobre audit_log.

> ⚠ **1 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - El paso 6 dice 'Probar el verificador contra el Postgres local en Docker (`npm run pruebas:db`)' y el como_se_verifica dice que el .sql 'corre sin error contra el Postgres local'. `npm run pruebas:db` NO corre verificado…

*6 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task H3.*

### Task E9: audit_log: confirmarla, que deje de tragarse el error, y que alguien la pueda leer

`mediano` · bloqueado por: nada · depende de E1

Es la parte de infraestructura de H13. Reclamos maneja diagnósticos y pólizas de personas reales, y su bitácora hoy tiene tres problemas encadenados: no está confirmado que la tabla exista en la nube (PENDIENTES.md:187 lleva meses con la casilla abierta), si el insert falla lib/reclamos/audit.ts:17 lo manda a un console.error que nadie mira, y ninguna pantalla la lee. Una bitácora que puede estar vacía, que puede fallar en silencio y que nadie abre no es una bitácora.

**Files:** `/home/user/Portal-AppsMPL/lib/reclamos/audit.ts (MODIFICAR: 18 líneas, el insert y el console.error de la línea 17)`, `/home/user/Portal-AppsMPL/lib/reclamos/actions.ts (MODIFICAR: los 10 llamadores, líneas 136, 148, 159, 203, 225, 303, 348, 364, 379)`, `/home/user/Portal-AppsMPL/lib/reclamos/audit.test.ts (CREAR: hoy no existe)`, `/home/user/Portal-AppsMPL/app/portales/admin/bitacora/page.tsx (CREAR)`, `/home/user/Portal-AppsMPL/supabase/migrations/20260707_fase0_reclamos_polizas_ot_portal_cliente.sql:106 (LEER: la definición de audit_log)`, `/home/user/Portal-AppsMPL/PENDIENTES.md:187 (MODIFICAR: responder la casilla)`

- [ ] **Hecho cuando:** `cd /home/user/Portal-AppsMPL && npx vitest run lib/reclamos/audit.test.ts` en verde, incluido el caso de error. La comprobación de que no quedó ningún llamador ignorando el resultado: `grep -n 'await logAudit' lib/reclamos/actions.ts` — ninguna de las 10 líneas puede quedar como sentencia suelta sin usar lo que devuelve; el compilador no lo obliga, así que se cuenta a mano contra las 10. Y la pantalla: sobre el ensayo de E7, abrir /portales/admin/bitacora como super admin y ver los renglones; abrirla como admin_rrhh y recibir el rechazo del guard.

> ⚠ **1 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - El paso 2 le miente al usuario. Dice: «en los que son el efecto principal (eliminar_adjunto, cambiar_estado) el fallo se devuelve a la interfaz». En los dos casos logAudit corre DESPUÉS de que el efecto ya se consumó: en…

*7 pasos y 5 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task E9.*

**Hecho el 2026-11-21.** `docs/operacion/migraciones-corridas.md`, con **62 filas**. Dos en `corrió` con su acta llena (las del 2026-11-02, las únicas con confirmación escrita hoy); las otras 60 en `sin confirmar`, que se resuelve corriendo el verificador.

El guardián usa el mismo criterio de «qué es una migración» que `scripts/pruebas/db.mjs` (`/^\d+_.+\.sql$/`), así que los `verificar-*`, `contar-*` y `reverso-*` quedan fuera solos, sin una segunda lista que mantener. Eso era el choque 10 del plan, resuelto.

Tres mutaciones, las tres atrapadas: un `corrió` con el acta en blanco, una fila borrada y un estado inventado.

### Task E4: El reverso del rollback: un archivo para pegar y un ROLLBACK.md en la raíz

`grande` · bloqueado por: nada · *el diseñador la marcó mediano; corregido*

Cierra la mitad de H6 que vive en el repo. El procedimiento correcto ya está escrito, pero en PENDIENTES.md:1710-1721, línea 1710 de 1835, bajo un título que habla de despliegue y no de rollback. Quien revierte un deploy a las 11 de la noche no lo va a encontrar, y lo que necesita en ese momento no es un párrafo que explica por qué: es un archivo que pegar. Hoy ese archivo no existe — hay que deducir que la manera de reponer el default es volver a correr 20261101000000 entera, que toma ACCESS EXCLUSIVE sobre seis tablas.

**Files:** `/home/user/Portal-AppsMPL/ROLLBACK.md (CREAR, en la raíz)`, `/home/user/Portal-AppsMPL/supabase/migrations/reverso-20261101000001_reponer_default_empresa.sql (CREAR)`, `/home/user/Portal-AppsMPL/lib/operacion/reversos.test.ts (CREAR)`, `/home/user/Portal-AppsMPL/PENDIENTES.md:1704-1721 (MODIFICAR: el aviso pasa a apuntar a ROLLBACK.md en vez de ser la única copia)`, `/home/user/Portal-AppsMPL/supabase/migrations/20261101000000_rrhh_ausencias_empresa.sql (LEER: de ahí sale el paso 6 que repone el default)`, `/home/user/Portal-AppsMPL/supabase/migrations/20261101000001_rrhh_ausencias_empresa_quitar_default.sql (LEER: es lo que se revierte)`

- [x] **Hecho cuando:** `cd /home/user/Portal-AppsMPL && npx vitest run lib/operacion/reversos.test.ts` en verde, y rojo al agregarle una migración destructiva sin reverso. El archivo de reverso se prueba de verdad contra el Docker: `npm run pruebas:db:reiniciar`, después `psql "postgresql://postgres:postgres@127.0.0.1:55322/postgres" -c "insert into rrhh_ausencias (employee_id, fecha, tipo) values ('<un uuid del seed>', current_date, 'vacaciones')"` tiene que FALLAR con el error de not-null; se pega el reverso; el mismo insert tiene que PASAR y dejar la fila con la empresa principal. Correr el reverso dos veces seguidas no da error.

> ⚠ **2 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - El SQL del reverso, tal como está escrito en el paso 1, no corre. El paso dice textualmente: seis `alter table <tabla> alter column empresa_id set default (select id from rrhh_empresas where es_principal)`. La migración…
> - El test de reversos no puede encontrar su propia válvula de escape. El paso dice: leer cada migración «(sin comentarios)» y exigir un `reverso-<nombre>.sql` hermano «o una línea `-- SIN REVERSO:` con un motivo». Si se qu…

*6 pasos y 2 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task E4.*

### Task Z11: El reverso de la trampa gemela: 20260911000001, IT Manager

`mediano` · bloqueado por: código

E4 escribe ROLLBACK.md y el reverso para las seis tablas de ausencias. La trampa idéntica existe desde septiembre en IT Manager y es PEOR: además del drop de los seis DEFAULT lleva un drop column licenses.company que el código anterior al deploy todavía escribía. Un reverso de defaults no la arregla.

**Files:** `supabase/migrations/20260911000001_multiempresa_drop_licenses_company.sql`, `ROLLBACK.md`

- [ ] **Hecho cuando:** ROLLBACK.md nombra las dos trampas, no una, y cada una con su archivo de reverso y su deployment seguro más antiguo.

*2 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task Z11.*

### Task A6: Lo que la reescritura NO borra: las páginas de los PR, Vercel, el gc de GitHub y los clones sueltos

`mediano` · bloqueado por: un acceso · depende de A5

Es el agujero más grande del plan del 2026-09-06, que solo contempla el ticket del gc. Probé hoy que `gh api repos/soportetecnicompl/Portal-AppsMPL/pulls/21/files` devuelve 6 coincidencias con el nombre del paciente, la identidad y el diagnóstico — GitHub los sirve de su propia copia del PR, y el force-push no la toca. Si este frente se cierra sin esto, alguien va a afirmar que los datos se fueron cuando no es cierto.

**Files:** `vercel.json`, `docs/superpowers/plans/2026-09-06-reescribir-historial-datos-reales.md`, `docs/superpowers/plans/2026-09-04-entrega-reclamos-dev-externo.md`, `docs/superpowers/plans/2026-10-22-vacaciones-permisos-guiado.md`, `PENDIENTES.md`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: Un bloque fechado en PENDIENTES.md con: (a) sí/no sobre mpl-reclamos-handoff y a quién; (b) número del ticket de GitHub Support y su respuesta; (c) la salida de  gh api repos/soportetecnicompl/Portal-AppsMPL/pulls/21/files --jq '.[].patch' | grep -c '<término>'  que hoy da 6 y tiene que dar 0; (d) la lista de deployments de Vercel borrados; (e) la fecha de destrucción del mirror.

*7 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task A6.*

**Hecho el 2026-11-21.** `ROLLBACK.md` **en la raíz**, no en la línea 1710 de un archivo de 1835.

El reverso de ausencias escrito, probado y **ejercitado de ida y vuelta** contra la base local: las 62 aplicadas → se pegan los reversos → el verificador marca `FALTA` en exactamente esas dos y en ninguna otra → se vuelven a pegar las originales → 62 `CORRIO` otra vez. Los dos reversos corridos dos veces seguidas, sin error: son idempotentes.

`lib/operacion/rollback.test.ts` impide que el procedimiento y los reversos se desincronicen, en las dos direcciones.

### Task E5: Vercel: borrar los deployments a los que el rollback no debe poder llegar

`chico` · bloqueado por: un acceso · depende de E4

Es la otra mitad de H6, y es la única parte que cierra el riesgo de forma permanente en vez de recordarlo. Un ROLLBACK.md ayuda a quien lo lee; borrar los deployments peligrosos ayuda a quien no lo lee. El Instant Rollback de Vercel solo ofrece deployments que existen: si los anteriores al merge f054108 (2026-11-02) no están, el rollback peligroso deja de ser alcanzable con un clic, y no hay nada que recordar a las 11 de la noche.

**Files:** `/home/user/Portal-AppsMPL/ROLLBACK.md (MODIFICAR: anotar el punto de corte; lo crea E4)`, `/home/user/Portal-AppsMPL/docs/operacion/migraciones-corridas.md (MODIFICAR: anotar la fecha del corte; lo crea E3)`, `/home/user/Portal-AppsMPL/vercel.json (LEER: es lo único del repo que habla de la configuración de Vercel; no se modifica)`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: En el panel, la lista de deployments de producción no muestra ninguno anterior a f054108, y el menú de Instant Rollback no ofrece ninguno de ellos. Equivalente desde la línea de comandos, con la cuenta correcta: `vercel ls --prod` no lista nada anterior a esa fecha. Y ROLLBACK.md nombra el deployment más viejo que quedó, con fecha.

*6 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task E5.*

### Task E8: Las 23 variables de entorno y una pantalla que diga cuáles faltan

`mediano` · bloqueado por: nada

Cierra H24. Las cuatro fallas son silenciosas por diseño y cada una se nota tarde: sin CRON_SECRET los dos cron de vercel.json devuelven 503 todos los días y nadie mira; sin NEXTAUTH_URL ni VERCEL_PROJECT_PRODUCTION_URL `resolverUrlBase` devuelve null y los correos salen sin enlace; sin IT_MANAGER_WEBHOOK_URL `lib/it-manager/notificaciones.ts:31` hace `return` y el escalado no avisa; sin RESEND_API_KEY `validarConfigCorreo` devuelve el error en un campo del resultado del cron. Nada de eso se ve hasta que alguien pregunta por qué no le llegó un correo.

**Files:** `/home/user/Portal-AppsMPL/lib/operacion/variables.ts (CREAR: el catálogo)`, `/home/user/Portal-AppsMPL/lib/operacion/variables.test.ts (CREAR: el guardián)`, `/home/user/Portal-AppsMPL/app/portales/admin/salud/page.tsx (CREAR)`, `/home/user/Portal-AppsMPL/.env.example (MODIFICAR: hoy documenta 2)`, `/home/user/Portal-AppsMPL/.env.local.example (MODIFICAR: documenta 16, una de ellas —N8N_API_KEY— que el código no lee)`, `/home/user/Portal-AppsMPL/app/portales/admin/layout.tsx (MODIFICAR: enlazar la pantalla)`, `/home/user/Portal-AppsMPL/lib/correo.ts (MOLDE: `validarConfigCorreo` ya hace exactamente esto para dos variables)`, `/home/user/Portal-AppsMPL/lib/portal-admin/bienvenida.ts (LEER: `resolverUrlBase`, líneas 44-59)`

- [x] **Hecho cuando:** El guardián: `cd /home/user/Portal-AppsMPL && npx vitest run lib/operacion/variables.test.ts` en verde, y rojo al agregar una lectura de `process.env` nueva sin catalogarla. El conteo, corrible por otra persona: `for v in $(grep -rhoE "process\.env\.[A-Z0-9_]+" --include=*.ts --include=*.tsx app lib components auth.ts proxy.ts next.config.ts scripts apps | sed 's/process\.env\.//' | sort -u); do grep -rl "process\.env\.$v\b" --include=*.ts --include=*.tsx app lib components auth.ts proxy.ts next.config.ts scripts apps | grep -v '\.test\.' | head -1 | sed "s|^|$v |"; done` — devuelve 23 nombres con lector que no es test (TZ aparece solo en tests), y los 23 tienen que estar en lib/operacion/variables.ts. Y la pantalla: abrirla en el ensayo de E7 con todas las variables puestas (todo en verde) y después quitando CRON_SECRET del entorno (esa fila en rojo, con su frase).

*8 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task E8.*

**Hecho el 2026-11-21.** `lib/operacion/variables.ts` con las **25**: las 23 que el código lee —las medí, y son exactamente las que el plan listaba— más `AUTH_GOOGLE_ID` y `AUTH_GOOGLE_SECRET`, que no aparecen en ningún `process.env` porque las lee NextAuth y sin ellas **no entra nadie**.

Cada una dice quién la lee (con archivo real, y un test comprueba que ese archivo existe), si la pone una persona o la plataforma, y **qué se rompe**. Todas fallan en silencio, que es el punto.

**La regla única que el escéptico pedía**, porque el plan se contradecía: el catálogo lleva las 25 con su `origen`; `.env.example` declara solo las de origen `persona` y nombra las otras como comentario; el test exige presencia solo para ésas. Y una sola lista de directorios para el test y la comprobación, la ancha —`app, lib, components, scripts, apps` más los sueltos—, así no pueden decir cosas distintas.

**Tres cosas que corrigen al plan:**
1. Son **21** las que pone una persona, no 22: `VERCEL_PROJECT_PRODUCTION_URL` la pone Vercel y el plan la contaba como de persona.
2. `faltantes()` **no reclama** `ACCESO_PRUEBAS`. Reclamarla sería pedir que enciendan el ingreso con usuarios de prueba en producción. Las `opcional` se documentan pero no se reclaman.
3. `.env.local.example` **se elimina**. Era la segunda fuente de verdad, sin guardián, y por eso se pudrió: documentaba `N8N_API_KEY`, que ningún archivo lee. Ahora un test exige que haya **un solo** archivo de ejemplo.

La pantalla vive en `/portales/admin/salud`, bajo el layout que ya exige `is_super_admin`, y **no muestra ni un valor**: es literalmente la lista de dónde están las llaves del sistema.

Las lecturas van con el nombre literal, nunca `process.env[nombre]`: un bucle compila, pasa los tests en Node y en el build de Next reporta que faltan todas.

**Seis mutaciones, las seis atrapadas.** Y el propio test encontró un error mío: como el catálogo lee las 21 para poder reportarlas, se contaba a sí mismo como lector y volvía inútil la comprobación de variables fantasma.

### Task Z6: Poner en Vercel las variables que faltan, empezando por CRON_SECRET

`chico` · bloqueado por: un acceso

E8 escribe el catálogo y una pantalla que dice qué falta; E5 exporta la lista configurada. Nadie compara las dos listas y actúa. Es la media hora que de verdad cierra H24.

**Files:** `(tablero de Vercel)`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: curl con el Bearer de CRON_SECRET contra /api/rrhh/avisos-diarios deja de devolver 503.

*2 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task Z6.*

### Task E6: El respaldo: que exista una copia de la base fuera de Supabase

`mediano` · bloqueado por: decisión de MPL

Cierra H15(a), que es el hallazgo que no tiene ningún atenuante. Grepeé todo el repo: no hay pg_dump, ni PITR documentado, ni un solo archivo que diga dónde está la copia. 74 .sql se pegan a mano en el SQL Editor de producción sobre datos de personas reales. Un `delete` sin `where` a las 11 de la noche hoy no tiene vuelta.

**Files:** `/home/user/Portal-AppsMPL/scripts/operacion/respaldo.mjs (CREAR)`, `/home/user/Portal-AppsMPL/docs/operacion/respaldo.md (CREAR)`, `/home/user/Portal-AppsMPL/package.json (MODIFICAR: agregar `respaldo` a scripts)`, `/home/user/Portal-AppsMPL/scripts/pruebas/db.mjs (MOLDE: cómo se invoca la CLI de supabase con versión fija desde Node)`, `/home/user/Portal-AppsMPL/scripts/pruebas/comun.mjs (MOLDE: validación de URL y utilidades compartidas)`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: `node scripts/operacion/respaldo.mjs` produce un archivo, y `pg_restore -l <archivo> | head` lista los objetos (si el dump salió vacío o corrupto, esto falla). La prueba que de verdad cuenta, y que hay que hacer una vez: `npm run pruebas:db:reiniciar` y después restaurar el dump sobre ese Docker con `pg_restore -d "postgresql://postgres:postgres@127.0.0.1:55322/postgres" --clean --if-exists <archivo>`, y comprobar que `select count(*) from employees` devuelve el número de producción. Eso prueba el respaldo y el procedimiento de restauración a la vez. **Ojo: ese Docker queda con datos reales — hay que correr `npm run pruebas:db:parar` al terminar, que borra los volúmenes** (docs/pruebas-local.md avisa que la pila queda expuesta a la red local).

*6 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task E6.*

### Task E7: El entorno de ensayo: un dump anonimizado sobre el Docker que ya existe

`grande` · bloqueado por: nada · depende de E6

Cierra H15(c). Hoy las migraciones se prueban contra un Postgres en Docker con datos inventados y después se pegan en producción: lo que nunca se ensaya es el paso sobre datos reales, que es donde aparecen las filas sucias (20260910000000_employees_estado_laboral tiene una rama entera para ese caso, y su resultado depende de datos que el seed no tiene). No es que falte un entorno: falta que el entorno tenga la FORMA de los datos de producción.

**Files:** `/home/user/Portal-AppsMPL/scripts/operacion/anonimizar.sql (CREAR)`, `/home/user/Portal-AppsMPL/scripts/operacion/ensayo.mjs (CREAR)`, `/home/user/Portal-AppsMPL/docs/operacion/ensayo.md (CREAR)`, `/home/user/Portal-AppsMPL/docs/pruebas-local.md (MODIFICAR: enlazar el ensayo como el segundo modo, junto al seed inventado)`, `/home/user/Portal-AppsMPL/supabase/seed-pruebas.sql (LEER: qué tablas se siembran hoy y con qué forma)`, `/home/user/Portal-AppsMPL/package.json (MODIFICAR)`

- [ ] **Hecho cuando:** `node scripts/operacion/ensayo.mjs` termina sin error y deja la base arriba. Después, sobre esa base: `psql "postgresql://postgres:postgres@127.0.0.1:55322/postgres" -c "select count(*) from employees where correo not like '%.local'"` tiene que dar 0, y lo mismo para las demás columnas que lista el guardián. Y la prueba de que el guardián sirve: comentar una línea del anonimizador, correr de nuevo, y confirmar que el script ABORTA en vez de dejar la base a medio anonimizar. Por último, `psql ... -f supabase/migrations/verificar-estado-base.sql` sobre el ensayo tiene que dar cero FALLA.

> ⚠ **2 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - Los nombres de columna del anonimizador están inventados en español cuando las tablas viejas están en inglés, y por eso la verificación de la tarea no es ejecutable. `employees` tiene `email`, `first_name` y `last_name`…
> - La lista de anonimización deja afuera el módulo con los datos más sensibles del portal, que es justo el que el propio plan describe en E9 como «diagnósticos y pólizas de personas reales». No aparecen `reclamos` ni `recla…

*6 pasos y 2 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task E7.*

### Task E10: El reverso y el aviso de rollback de IT Manager: la otra mitad de H6, que el plan no vio

`mediano` · bloqueado por: código · *la encontró el escéptico*

ROLLBACK.md y el reverso de E4 cubren solo las seis tablas de ausencias (20261101000001). La trampa idéntica existe desde septiembre en IT Manager y nadie la escribió: `20260911000001_multiempresa_drop_licenses_company.sql` quita el default de empresa_id en assets, licenses, tickets, activity_log, license_assignments y ticket_comments, y su propio encabezado dice que sin ese default «toda alta de IT Manager (equipos, licencias, asignaciones, tickets, comentarios) más cada renglón de bitácora fallaría con null value in column empresa_id». Peor todavía: la misma migración hace `alter table licenses drop column if exists company`, y el código anterior al deploy de la Task 4 escribe esa columna (`licenciaCampos.company` en lib/it-manager/schemas.ts), así que un rollback a ese punto también revienta con «column company of relation licenses does not exist» — y eso ningún reverso de defaults lo arregla. El plan apoya todo el cierre de ese riesgo en E5 (borrar deployments anteriores a f054108), que está bloqueada por acceso a Vercel; mientras tanto ROLLBACK.md, que es la mitad no bloqueada, describe solo la mitad del peligro.

**Files:** `/home/user/Portal-AppsMPL/supabase/migrations/20260911000001_multiempresa_drop_licenses_company.sql`, `/home/user/Portal-AppsMPL/supabase/migrations/20260911000000_multiempresa_it_manager.sql`, `/home/user/Portal-AppsMPL/ROLLBACK.md`, `/home/user/Portal-AppsMPL/supabase/migrations/reverso-20260911000001_reponer_default_empresa_it.sql`, `/home/user/Portal-AppsMPL/lib/it-manager/schemas.ts`

- [x] **Hecho cuando:** (definir al abrir la tarea)

**Hecho el 2026-11-21, junto con E4.** `supabase/migrations/reverso-20260911000001_reponer_empresa_it_manager.sql`.

El escéptico tenía razón en que es **peor** que la de ausencias: además de los seis defaults, repone `licenses.company`, que la migración borró y que el código anterior a ese deploy escribe. Un reverso de defaults no arregla eso, y `ROLLBACK.md` describía solo la mitad del peligro. Ahora nombra las dos trampas, con el commit desde el que cada una empieza a morder.

Queda dicho por escrito lo que el reverso NO recupera: los valores que `company` tenía antes del drop se fueron con la columna.

### Task E11: Qué pasa con las 36 filas del registro que nadie puede responder

`mediano` · bloqueado por: código · *la encontró el escéptico*

E3 obliga a que el registro tenga 62 filas, una por migración, y manda arrancar en `desconocido` todo lo que no tenga una línea escrita en un .md. E1 solo produce evidencia para las 25 posteriores al 2026-09-04 más audit_log: quedan 36 migraciones anteriores sin ningún testigo y sin ningún camino para salir de `desconocido`. El guardián de E3 no las toca (solo prohíbe `corrió` con campos vacíos), así que el registro nace con más de la mitad de sus filas en un estado que nada puede resolver — exactamente la forma en que las plantillas de los Incrementos 1 y 2 se quedaron en blanco. Hay que decidirlo ahora: o el verificador se extiende a esas 36, o el registro declara por escrito que las anteriores al 2026-09-04 se dan por corridas porque el portal lleva meses funcionando contra ellas (y entonces el estado es `corrió` con «Cómo se comprobó: el portal usa estas tablas en producción desde <fecha>»), pero no pueden quedar en `desconocido` sin plan.

**Files:** `/home/user/Portal-AppsMPL/docs/operacion/migraciones-corridas.md`, `/home/user/Portal-AppsMPL/lib/operacion/registro-migraciones.test.ts`, `/home/user/Portal-AppsMPL/supabase/migrations/verificar-estado-base.sql`

- [x] **Hecho cuando:** (definir al abrir la tarea)

**Resuelta sin trabajo propio, el 2026-11-21.** El problema que esta tarea planteaba —36 filas del registro naciendo en `desconocido` sin ningún camino para salir— **desaparece** porque E1 se extendió a las 62 migraciones en vez de a las 25 que el plan preveía. Una corrida del verificador contesta todas, incluidas las 36 anteriores al 2026-09-04.

No hizo falta elegir entre las dos salidas que la tarea proponía. El registro tiene 62 filas y ninguna está condenada a quedar sin respuesta.

### Task E12: Poner en Vercel las variables que faltan: nadie cierra el 503 diario

`mediano` · bloqueado por: código · *la encontró el escéptico*

H24 se diagnostica y se documenta, pero ninguna tarea la arregla. E8 escribe el catálogo, reescribe .env.example y construye una pantalla que dice qué falta; E5 exporta la lista de nombres configurados en Production. Nadie compara las dos listas y PONE lo que falte. Mientras tanto `app/api/rrhh/avisos-diarios/route.ts:48-54` y `app/api/rrhh/eventos-calendario/route.ts:29-36` siguen devolviendo 503 todos los días a las 13:00 y 13:30 UTC si CRON_SECRET no está, y la pantalla de salud solo lo va a revelar DESPUÉS de desplegarla. Falta la tarea de media hora que de verdad cierra el hallazgo, con la pregunta exacta a quien administre Vercel.

**Files:** `/home/user/Portal-AppsMPL/lib/operacion/variables.ts`, `/home/user/Portal-AppsMPL/vercel.json`, `/home/user/Portal-AppsMPL/app/api/rrhh/avisos-diarios/route.ts`, `/home/user/Portal-AppsMPL/app/api/rrhh/eventos-calendario/route.ts`

- [ ] **Hecho cuando:** (definir al abrir la tarea)

---

# Etapa 7 — Las fugas que se cierran esta semana

**Objetivo.** Que ninguna de las cinco fugas verificadas del Frente B siga abierta por falta de código, y que las cuatro tablas del catálogo de nómina dejen de ser las únicas creadas después de la auditoría del 2026-08-20 sin RLS, sin revoke y sin grant.

**Por qué va acá.** Una fuga que se tapa en medio día va antes que una que necesita dos semanas, aunque la grande sea más grave. B1 cierra H2 —la única fuga de compensación alcanzable navegando— en medio día; C-A3 la cerraría en tres semanas. B4 convierte «la fila se descartó en memoria» en «la fila nunca salió de la base» en media jornada. B2 deja medida la superficie del PR 2 ANTES de que el PR 2 empiece, que es lo que hace que la etapa 8 sepa cuánto es «todo». G1 y G2 entran aquí porque son la misma clase de trabajo —una migración correctiva chica y un guardián estructural— y porque G1 necesita la respuesta de Z2 sobre si 20260918 corrió. Orden interno comprobado: B1, luego B5 y B6 (no se tocan con nadie), luego B3 migrando la línea 209 de analitica-server.ts adentro, luego B4, y B2 al final cuando las cuentas de alcanzaA ya no se mueven.

**En paralelo con.** Etapa 9

**La etapa se cierra cuando.** `for t in rrhh_departamentos rrhh_puestos rrhh_centros_costo; do grep -ro ".from('$t')" --include=*.ts --include=*.tsx lib/rrhh lib/it-manager app lib/empresas lib/google | grep -v '\.test\.' | wc -l; done` baja de 8/8/3 (medido hoy) a 0/1/0, donde el 1 es la insert de crearPuesto tapada por su exención. `npx vitest run lib/empresas/tablas.test.ts` en verde con las tres tablas nuevas adentro y con el conteo declarado de analitica-server.ts coincidiendo con el medido. `grep -c 'const sinEmpresa = motivoSinEmpresaActiva(' lib/rrhh/tramites/tramites-actions.ts` da 4 y en admin-actions.ts da 2. El verificador de G1 devuelve las cuatro tablas del catálogo con relrowsecurity y cero filas de privilegios para anon y authenticated. Y los ocho PRs pasaron por el CI de la etapa 5 en verde, con sus casillas marcadas en el mismo commit del merge.


### Task B1: H2: el contrato impreso deja de salir por URL desde otra empresa

`chico` · bloqueado por: nada

Cierra H2, la única fuga de compensacion alcanzable navegando. Hoy un admin_rrhh, analista_rrhh o auditor de cualquier empresa del grupo abre /portales/rrhh/contratos/<uuid>/imprimir y ve el contrato con el salario de una persona de otra empresa: getContratoDocumento no recibe Ámbito y alcanzaA devuelve true para los tres roles de alcance 'todos'. Si no se hace, la única barrera sigue siendo que nadie adivine un UUID, y los UUID de contratos circulan en enlaces internos y en la ficha.

**Files:** `lib/rrhh/contratos-documento-server.ts`, `app/portales/rrhh/contratos/[id]/imprimir/page.tsx`, `app/portales/rrhh/colaboradores/[id]/page.tsx`, `lib/rrhh/empresa-del-colaborador.ts`, `lib/rrhh/contratos-documento-actions.ts`, `lib/rrhh/contratos-documento-server.test.ts`

- [x] **Hecho cuando:** npx vitest run lib/rrhh/contratos-documento-server.test.ts (4 tests nuevos en verde) && npx tsc --noEmit (el cambio de firma tiene que obligar a los dos llamadores: si compila sin tocarlos, la firma no cambio) && grep -n 'getContratoDocumento' 'app/portales/rrhh/contratos/[id]/imprimir/page.tsx' 'app/portales/rrhh/colaboradores/[id]/page.tsx' (las dos lineas tienen que decir ámbito) && npx vitest run (los 5727 siguen en verde)

*11 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task B1.*

### Task B5: H17: paginar getSaldosDelPadron y getClavesEnviadas contra el tope de 1000 filas de PostgREST

`mediano` · bloqueado por: nada

Cierra H17. lib/rrhh/saldo-server.ts:201 lee rrhh_ausencias con tipo='vacaciones' sin filtro de fecha, sin order y sin range: una fila por dia tomado, acumulandose ano tras ano. El disparador no es que el grupo crezca, es el paso del tiempo. Una lectura recortada INFLA los saldos (faltan ausencias que descontar) en los avisos automaticos y en la analítica, y no lanza ningún error: una lista mas corta se ve igual que una lista completa. Sin order, ademas, el recorte es arbitrario. getClavesEnviadas (avisos-server.ts:198) es leve —la reserva choca contra la clave primaria y no hay correo repetido— pero es la misma lectura entera y cuesta lo mismo arreglarla.

**Files:** `lib/rrhh/saldo-server.ts`, `lib/rrhh/avisos-server.ts`, `lib/rrhh/saldo-server.test.ts`, `lib/rrhh/avisos-server.test.ts`, `lib/rrhh/padron-visible-server.ts`, `lib/rrhh/pulse/doble-supabase.ts`

- [x] **Hecho cuando:** npx vitest run lib/rrhh/saldo-server.test.ts lib/rrhh/avisos-server.test.ts && grep -n "tabla('employees'\|tabla('rrhh_periodos_vacaciones'\|tabla('rrhh_ausencias'\|tabla('rrhh_avisos_enviados'" lib/rrhh/saldo-server.ts lib/rrhh/avisos-server.ts (cada una de las lecturas de lote tiene que tener .order y .range cerca; las de una sola fila con maybeSingle, como saldo-server.ts:70, NO) && npx vitest run

> ⚠ **1 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - El paso 6 manda agregar range() al doble propio de lib/rrhh/saldo-server.test.ts y solo pide que 'recorte de verdad' (this.filas().slice(desde, hasta+1)). Falta lo esencial: ese doble NO simula el tope de 1000 filas de P…

*9 pasos y 2 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task B5.*

### Task B6: H7: Tramites deja de contradecir la franja del consolidado

`mediano` · bloqueado por: nada

Cierra H7. Hoy el modulo es mitad y mitad: de las cinco escrituras, solo comentarTramite (lib/rrhh/tramites/tramites-actions.ts:245) pide motivoSinEmpresaActiva. O sea que en consolidado se puede APROBAR un tramite (irreversible: materializa días en rrhh_ausencias, emite una constancia con número y PDF) y no se puede COMENTARLO. Y Tramites es el único modulo de RRHH asi: solicitudes (5 llamadas), incapacidades (6), comentarios (3), boleta (2) y permisos guiados (2) bloquean todas sus escrituras. Si no se hace, la franja sigue diciendo una cosa y el modulo haciendo otra, que es como se pierde la confianza en la franja para los modulos donde SI es cierta.

**Files:** `lib/rrhh/tramites/tramites-actions.ts`, `lib/rrhh/tramites/admin-actions.ts`, `lib/rrhh/tramites/tramites-actions.test.ts`, `lib/rrhh/tramites/admin-actions.test.ts`, `lib/rrhh/tramites/permiso-server.test.ts`, `components/empresas/franja-empresa.tsx`, `PENDIENTES.md`

- [x] **Hecho cuando:** npx vitest run lib/rrhh/tramites/ (los cinco casos nuevos en verde y permiso-server.test.ts:175 y :375 TAMBIEN, sin cambios de comportamiento) && grep -c 'motivoSinEmpresaActiva' lib/rrhh/tramites/tramites-actions.ts (tiene que dar 5: el import mas cuatro usos) && grep -c 'motivoSinEmpresaActiva' lib/rrhh/tramites/admin-actions.ts (tiene que dar 3: el import mas dos usos) && npx vitest run

*9 pasos y 2 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task B6.*

### Task B3: H18: los tres catalogos de RRHH entran a TABLAS_CON_EMPRESA y el guardian empieza a mirarlos

`grande` · bloqueado por: nada · *el diseñador la marcó mediano; corregido*

Cierra H18. rrhh_departamentos, rrhh_puestos y rrhh_centros_costo tienen empresa_id NOT NULL desde el Incremento 1 (supabase/migrations/20260910000000_multiempresa_cimientos.sql:201-203) pero no están en la lista, así que el guardian estructural no los mira y ya hay un .from() directo sin filtro: lib/rrhh/directorio-server.ts:70-71 lee los dos catalogos ENTEROS, de todas las empresas. Hoy eso no es fuga de datos personales (solo id y nombre de puesto y departamento) pero SI es un desplegable donde se puede elegir el departamento de otra empresa, y sobre todo es la puerta por la que entra la proxima consulta sin filtro sin que nada se entere.

**Files:** `lib/empresas/tablas.ts`, `lib/rrhh/catalogos.ts`, `lib/rrhh/directorio-server.ts`, `lib/rrhh/actions.ts`, `lib/rrhh/contratos-documento-server.ts`, `lib/rrhh/tramites/constancia-server.ts`, `lib/rrhh/analitica/analitica-server.ts`, `lib/rrhh/puesto-banda.test.ts`, `supabase/migrations/verificar-20260910-multiempresa.sql`

- [x] **Hecho cuando:** npx vitest run lib/empresas/tablas.test.ts (los 8 tests en verde con las tres tablas nuevas adentro) && for t in rrhh_departamentos rrhh_puestos rrhh_centros_costo; do grep -ro ".from('$t')" --include=*.ts --include=*.tsx lib/rrhh lib/it-manager app lib/empresas lib/google | grep -v '\.test\.' | wc -l; done (tiene que bajar de 9/8/2 a 0/1/0: la única que queda es la insert de crearPuesto, tapada por la exencion de actions.ts) && npx vitest run lib/rrhh/puesto-banda.test.ts && npx tsc --noEmit && npx vitest run

> ⚠ **2 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - El plan afirma: 'ESTE ES EL UNICO TEST EXISTENTE QUE CAMBIA EN ESTA TAREA' (por puesto-banda.test.ts:36). Es falso. lib/rrhh/ambito-escrituras.test.ts (313 lineas) lee lib/rrhh/actions.ts como fuente y B3 lo rompe en una…
> - El como_se_verifica de B3 da numeros equivocados en los dos extremos. Corri el comando tal cual: hoy da 8 / 8 / 3 (departamentos / puestos / centros_costo), no '9/8/2' — el 9 es el conteo por ARCHIVO de actions.ts, no el…

*10 pasos y 5 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task B3.*

### Task B4: H19: la analítica baja el cerrojo a la consulta y el guardian pasa a poder verlo

`mediano` · bloqueado por: nada

Cierra el margen de error de H19. lib/rrhh/analitica/analitica-server.ts:111 lee con el nombre de tabla en variable (cliente.from(tabla)), así que el guardian textual no la ve y la exencion declara 0 apariciones a proposito. Hoy contratos, evaluaciones y procesos de TODO el grupo salen de la base y lo único que los descarta es soloDelConjunto, en memoria. Migrar esas tres tablas es del PR 2, pero dejar el filtro en memoria otro mes no hace falta: los ids ya están calculados antes de las tres lecturas, así que el mismo filtro puede ir en la consulta y el dato deja de salir de la base. Si no se hace, cualquier error de armado del conjunto (o un soloDelConjunto que alguien 'simplifique') se convierte en una fuga de las tres tablas a la vez.

**Files:** `lib/rrhh/analitica/analitica-server.ts`, `lib/rrhh/analitica/conjunto.ts`, `lib/rrhh/analitica/analitica-server.test.ts`, `lib/empresas/tablas.ts`, `lib/rrhh/cliente.ts`

- [x] **Hecho cuando:** npx vitest run lib/rrhh/analitica/analitica-server.test.ts && npx vitest run lib/empresas/tablas.test.ts (el número declarado para analitica-server.ts tiene que coincidir con el medido) && npx tsc --noEmit (la union literal tiene que rechazar leer('rrhh_documentos', ...) si alguien lo prueba a mano) && npx vitest run

> ⚠ **1 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - El plan dice textualmente: 'Crear lib/rrhh/analitica/analitica-server.test.ts (hoy no existe)'. SI EXISTE: son 351 lineas con unas 20 pruebas, y es el archivo que hoy defiende el cerrojo en memoria. Su cabecera (:8-21) d…

*9 pasos y 2 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task B4.*

### Task B2: H2bis: el censo de 'id de la peticion + tabla sin empresa_id + solo alcanzaA', verificado por un test

`mediano` · bloqueado por: nada · depende de B1

B1 cierra el único sitio de ese patron alcanzable navegando, pero el patron tiene 45 apariciones en 22 archivos y hoy NADIE las cuenta: una nueva se agrega sin que nada se entere, igual que paso con padron-actions.ts (dos declaradas, tres reales) antes de que ARCHIVOS_EXENTOS empezara a contar. Ademas corrige el defecto de metodo del repo: deja la superficie que falta del PR 2 medida y marcable desde afuera, en vez de prometida en un plan. Si no se hace, el PR 2 arranca sin saber cuanto es 'todo'.

**Files:** `lib/rrhh/alcance-sin-ambito.ts`, `lib/rrhh/alcance-sin-ambito.test.ts`, `lib/empresas/tablas.ts`, `lib/empresas/tablas.test.ts`, `lib/rrhh/alcance.ts`

- [x] **Hecho cuando:** npx vitest run lib/rrhh/alcance-sin-ambito.test.ts (9 en verde) && npx vitest run lib/empresas/tablas.test.ts (el guardián viejo sigue verde) && npx vitest run (5845). La línea base NO es 45: son **44**. El grep del plan contaba también la mención en prosa de `expediente.ts:28`, que está dentro de un comentario y no ejecuta nada — justamente lo que este censo quita antes de contar. El reparto es **(a) 23, (b) 1, (c) 20**, y las 20 de (c) son el número que el PR 2 tiene que llevar a cero.

*7 pasos y 2 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task B2.*

### Task G1: Migración correctiva: RLS, revoke y grant para las cuatro tablas del catálogo de nómina

`chico` · bloqueado por: nada

Cierra H8. Son las únicas cuatro tablas creadas después de la auditoría del 2026-08-20 sin las tres sentencias; lo comprobé tabla por tabla sobre las 62 migraciones. La llave anon NO llega hoy (el `alter default privileges … revoke` de 20260820000000_seguridad_revocar_anon.sql:44-46 cerró el camino para objetos futuros), así que esto NO es una puerta abierta: es la defensa en profundidad que falta. Si no se hace, el día que alguien re-otorgue privilegios por defecto —o que una restauración de respaldo reponga los grants de 20240102000000_grants.sql— las cuatro tablas nacen legibles con la clave que viaja al navegador, y son las que van a guardar las tasas y los tramos del ISR de cada empresa.

**Files:** `supabase/migrations/20261121000000_nomina_catalogo_rls.sql`, `supabase/migrations/verificar-20261121-nomina-catalogo.sql`, `supabase/migrations/20260918000000_nomina_catalogo_conceptos.sql`, `supabase/migrations/20260927000000_google_workspace.sql`, `supabase/migrations/20261023000000_rrhh_permisos_guiado.sql`

- [x] **Hecho cuando:** NO hay demonio de Docker en este entorno, así que se usó el cluster de referencia Postgres 16 local, con la corrección del escéptico aplicada (crear antes los roles `anon`, `authenticated` y `service_role`, que no existen en un Postgres recién levantado y sin los cuales el verificador da VERDE FALSO). Resultado: 20260918000000 aplicada sobre un cimiento mínimo; la correctiva corrida TRES veces seguidas sin error; `verificar-20261121-nomina-catalogo.sql` en 7 OK + 1 informativo. Contra-calibrado en seis sentidos: antes de la correctiva los chequeos 1 y 4 dicen FALLA; con un `grant select` a `anon` el 2 dice FALLA; con `truncate` a `service_role` el 5; con una política de RLS el 6; con la RLS apagada en una tabla el 1; y sin el rol `anon` en el cluster el chequeo 0 dice FALLA mientras el 2 daría OK por vacío — que es exactamente la trampa que el escéptico describió. La migración sobre una base sin las tablas LANZA con el mensaje que nombra 20260918000000, en vez de callarse.

> ⚠ **1 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - El `como_se_verifica` no puede dar nunca el resultado que declara ("esperado: ninguna línea FALLA"). Sobre un `postgres:17` recién levantado los roles `anon`, `authenticated` y `service_role` NO existen, y supabase/migra…

*6 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task G1.*

### Task G2: Guardián estructural: toda tabla creada desde el 2026-09-10 tiene que traer sus tres sentencias

`chico` · bloqueado por: nada · depende de G1

Cierra la otra mitad de H8: que no vuelva a pasar. El defecto no fue un descuido al escribir SQL, fue que el PLAN dictó un SQL incompleto (plan 2026-09-18, Task 1, líneas 39-152) y nadie lo notó en el merge — y sin CI (H3) tampoco había nada que lo notara. Un guardián textual sobre las migraciones es lo único que corre hoy sin credenciales y atrapa la próxima tabla huérfana el día que se escribe, no dieciocho meses después.

**Files:** `lib/empresas/rls-tablas-nuevas.test.ts`, `lib/rrhh/esquema.test.ts`, `lib/rrhh/embebidos.test.ts`, `lib/copias-de-conflicto.ts`, `supabase/migrations/20260820000000_seguridad_revocar_anon.sql`

- [x] **Hecho cuando:** npx vitest run lib/empresas/rls-tablas-nuevas.test.ts (8 en verde). Se eligió la opción (a) del escéptico: las tres sentencias pueden venir en CUALQUIER archivo con fecha >= la del que crea la tabla, porque una migración correctiva es legítima y la lista de excepciones es lo que se pudre. Los conteos declarados son los medidos —50 viejas y 28 nuevas, no las 31 del plan— y van con `toBe`. Mutación deliberada: borrando por separado las líneas 49, 50 y 51 de 20260927000000_google_workspace.sql el test falla nombrando el archivo, `google_tenants` y cuál de las tres falta; borrando la correctiva de G1 entera, falla nombrando las cuatro tablas de nómina. Tres casos más fijan que un comentario no cumple, que la sentencia de otra tabla no cumple, y que un prefijo real (`rrhh_contratos` / `rrhh_contratos_documento`) tampoco.

> ⚠ **2 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - Contradicción interna que deja el guardián en rojo para siempre. El paso 4 exige las tres sentencias «en el MISMO archivo» que el `create table`, pero G1 las pone en supabase/migrations/20261121000000_nomina_catalogo_rls…
> - El número está mal: «una constante TABLAS_CUBIERTAS_POR_EL_REVOKE_MASIVO con las 31 tablas creadas antes del 2026-09-10». Corrí el conteo sobre las 62 migraciones quitando comentarios: son 50 tablas distintas creadas ant…

*7 pasos y 2 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task G2.*

### Task B7: Reexpresar las propiedades de lib/rrhh/ambito-escrituras.test.ts para los tres catalogos migrados

`mediano` · bloqueado por: código · *la encontró el escéptico*

Es el trabajo real que B3 esconde. Ese archivo (313 lineas) fija, leyendo el fuente de actions.ts, que toda escritura acotada cuenta filas (.select('id') + errorDeEscrituraAcotada) y aplica aplicarAmbito, y que los tres crear* resuelven la empresa con empresaDelAmbito antes de insertar escribiendo empresa_id: empresa.empresaId. B3 hace desaparecer las cinco cadenas de los cinco cuerpos y borra la linea del empresa_id en dos de los tres crear*. Son ~12 casos de prueba que hay que reescribir, no 'un literal' como dice el plan. El propio archivo trae el molde en CASOS_CLIENTE (:97-110): para lo que pasa por el cliente se verifica 'db.escribir(' / 'db.borrar(' y la tabla, porque la garantia de cero-filas-no-es-exito la cubre lib/empresas/cliente.test.ts. Si esto no se planifica, B3 llega al PR con la suite roja y la propiedad que el repo mas cuida (el exito silencioso) deja de estar fijada mientras alguien improvisa el arreglo.

**Files:** `lib/rrhh/ambito-escrituras.test.ts`, `lib/rrhh/actions.ts`, `lib/empresas/cliente.test.ts`

- [x] **Hecho cuando:** npx vitest run lib/rrhh/ambito-escrituras.test.ts (42 en verde; los 5 casos de catálogo pasaron al molde CASOS_CLIENTE, que ahora lleva verbo y tabla por caso, y se sumó uno que prohíbe volver a `from('<catálogo>')`) && npx vitest run lib/empresas/cliente.test.ts (la garantía de cero-filas-no-es-éxito se sigue probando ahí, una vez para todas). Hecho dentro de B3, commit `8dc2cba`.

### Task B8: Decidir y escribir que pasa con las tres altas de catalogo en el consolidado

`mediano` · bloqueado por: código · *la encontró el escéptico*

Es una consecuencia que el plan no vio y que cae justo en la grieta entre B3 y B6. crearDepartamento (:115), crearPuesto (:459) y crearCentroCosto (:591) usan hoy el helper local empresaDelAmbito (actions.ts:68), que atrapa el throw de empresaParaEscribir y lo devuelve como { error } — y ambito-escrituras.test.ts:200-214 lo fija como propiedad ('el consolidado llega a la pantalla como mensaje, no como excepcion'). db.insertar lanza. O sea que la migración de B3 puede reintroducir en Catalogos de RRHH exactamente el bug que el plan le reprocha a IT Manager en decisiones_abiertas. Hay que elegir, escribirlo y probarlo: o las tres altas se quedan fuera del envoltorio (exencion de actions.ts de 3 a 6), o db.insertar se llama dentro del try que empresaDelAmbito ya tiene. No es una decision del implementador: cambia el número declarado de la exencion, que es lo que el guardian compara con toBe.

**Files:** `lib/rrhh/actions.ts`, `lib/empresas/tablas.ts`, `lib/rrhh/ambito-escrituras.test.ts`

- [x] **Hecho cuando:** DECIDIDO: ninguna de las dos opciones del plan, sino una tercera que el escéptico no consideró — las tres altas van por `db.insertarEnEmpresa`, que NO llama a `empresaParaEscribir` y por tanto NO lanza en consolidado, pone la empresa igual, la vuelve a comprobar contra el ámbito y devuelve el SQLSTATE crudo que `crearPuesto` necesita. El consolidado se sigue resolviendo arriba con `empresaDelAmbito`, así que llega a la pantalla como mensaje. La exención de `lib/rrhh/actions.ts` se queda en 3 y no sube a 6. Verificado con: npx vitest run lib/empresas/tablas.test.ts (el conteo declarado sigue coincidiendo con el medido) && npx vitest run lib/rrhh/ambito-escrituras.test.ts (los tres `crear*` fijan ahora `insertarEnEmpresa(`, que el cuerpo NO escriba `empresa_id:` a mano, y un caso propio que prohíbe `insertar`). Hecho dentro de B3, commit `8dc2cba`.

### Task B9: Escribir el archivo del plan y la regla de marcado, con su propia verificación

`mediano` · bloqueado por: código · *la encontró el escéptico*

El encargo del frente pide corregir el defecto de metodo (711 casillas sin marcar) y el plan lo contesta en 'notas', como recomendacion. Una recomendacion en la cola de un plan es exactamente la forma que ya fallo nueve veces en este repo. Hace falta una tarea con los mismos requisitos que las otras cinco: crear docs/superpowers/plans/2026-11-20-frente-b-fugas.md con el formato del molde (Goal, Architecture, Global Constraints, Review Focus, Estructura de archivos, ### Task N con **Files:** y pasos en - [ ]) llevando el comando de verificación pegado dentro de cada tarea, y una regla escrita de que al mergear cada PR se marcan las casillas de ESA tarea en el mismo commit. Su verificación puede ser mecanica: grep de casillas sin marcar en ese archivo contra las tareas ya mergeadas según git log.

**Files:** `docs/superpowers/plans/2026-11-20-frente-b-fugas.md`, `docs/superpowers/plans/2026-11-01-multiempresa-incremento-3-pr1.md`, `PENDIENTES.md`

- [x] **Hecho cuando:** npx vitest run lib/operacion/plan-frente-b.test.ts (15 en verde). El archivo es `docs/superpowers/plans/2026-11-20-frente-b-fugas.md`, con la regla de marcado en su PRIMERA sección y no en la cola, y cada una de sus 12 tareas con su comando de verificación pegado dentro y un **testigo** mecánico. La verificación NO es un grep contra `git log` —un clon superficial no tiene los commits viejos y el guardián se volvería rojo por el `fetch-depth` del CI—: el testigo mira el CÓDIGO, y el guardián exige las dos direcciones (hecho ⇒ marcado, marcado ⇒ hecho). Mutación deliberada, seis mutantes y los seis mueren: desmarcar una casilla de una tarea hecha, romper un testigo, quitar un commit, poner un segundo «pendiente», borrar la sección de la regla y moverla a la cola. El defecto medido es peor que el citado: **1 759 casillas en 32 planes**, 29 de ellos sin una sola marca; no pude reproducir el recorte de «711 en nueve planes».

### Task B10: Anotar en PENDIENTES.md el resultado de B1 a B5, no solo el de B6

`mediano` · bloqueado por: código · *la encontró el escéptico*

El paso 9 de B6 manda marcar hecha su entrada con fecha y commit, y la sql_a_correr manda anotar la corrida del verificador de B3. Pero B1 (una fuga de compensacion que estuvo abierta), B2 (el censo que el PR 2 va a usar como linea base) y B5 (un tope que se iba a cruzar solo con el paso del tiempo) no dejan rastro en la bitacora operativa. PENDIENTES.md es el único documento del repo que hoy sirve para saber que paso; si cinco tareas cierran cinco hallazgos y solo una se anota, el frente reproduce a escala chica el defecto que vino a corregir.

**Files:** `PENDIENTES.md`

- [x] **Hecho cuando:** grep -c 'Frente B — lo que se cerró el 2026-11-21' PENDIENTES.md (tiene que dar 1) y las cinco entradas (H2, H7, H17, H18, H19) nombran su commit. Las de H7, H17 y H19 se anotaron sobre la entrada que ya existía; las de H2 y H18 no tenían ninguna y abren la sección nueva.

---

# Etapa 8 — PR 2 del Incremento 3: las 14 tablas que faltan

**Objetivo.** Que las 14 tablas lleven empresa_id, que las 95 consultas que las tocan pasen por clienteConAmbito, y que /desempeno, /procesos, /archivos, /catalogos y la impresión de contratos dejen de mostrar filas de otra empresa, verificado por el guardián y no por revisión.

**Por qué va acá.** Es la pieza más grande del plan (tres PRs, tres ventanas de SQL, ~3-4 semanas) y la que más se beneficia de todo lo anterior: la señal arreglada (etapa 2), el CI puesto (etapa 5), el estado de la base conocido (etapa 6) y la superficie medida por B2 (etapa 7). Va después del Frente B y no al revés porque comparten cuatro archivos —lib/rrhh/contratos-documento-server.ts, lib/rrhh/analitica/analitica-server.ts, lib/empresas/tablas.ts y lib/rrhh/actions.ts— y porque B cierra en una semana lo que C cerraría en tres. Orden interno: C-A1→C-A2→{C-A3,C-A4,C-A5}→C-A6; C-B1→{C-B2,C-B3}→C-B4; C-C1→{C-C2,C-C3}. C-C1 declara depende_de C-A1: rrhh_plantillas_contrato recibe su empresa_id en C-A1, así que el PR 2C no puede ir antes del 2A. Y la replicación de semillas por empresa se muda DESPUÉS del merge del 2C, no antes, o /portales/rrhh/vacaciones se cae para todo el mundo mientras el código viejo sigue sirviendo.

**En paralelo con.** Etapa 9; Etapa 10 (solo H1, H5 y H11, que son cartas y accesos, no código)

**La etapa se cierra cuando.** `grep -rnE "from\('(rrhh_contratos|rrhh_contratos_documento|rrhh_documentos|rrhh_movimientos|rrhh_historial_laboral|rrhh_evaluaciones|rrhh_evaluacion_respuestas|rrhh_amonestaciones|rrhh_procesos|rrhh_proceso_tareas|rrhh_carpetas_archivo|rrhh_archivos|rrhh_politicas|rrhh_plantillas_contrato)'\)" lib/ app/ components/ | grep -v '\.test\.' | wc -l` da 0 (hoy da 92, medido). `npx vitest run` queda en 5727 de 5727 más los tests nuevos, en verde, y `npx tsc --noEmit` limpio. Criterio navegable, que es el que importa: con un usuario que solo tenga AISA, /portales/rrhh/desempeno, /procesos, /archivos y /catalogos no muestran una sola fila de MPL Asesores. Y los seis verificadores (tres antes del merge, tres después) tienen Fecha/Quién/Commit llenos en el registro de E3.


### Task C-A1: PR 2A — La migración del expediente: empresa_id en seis tablas, con DEFAULT temporal

`mediano` · bloqueado por: nada

Es la precondición de todo el PR 2A: sin la columna, ninguna consulta puede filtrar. Cierra la mitad de esquema de H1 y de H2. El DEFAULT temporal es lo que impide que el código viejo tumbe cada alta de documento, contrato y movimiento entre que se corre el SQL y se mergea (en el Incremento 2 su ausencia fue un Critical de la revisión final).

**Files:** `supabase/migrations/20261121000000_rrhh_expediente_empresa.sql`, `supabase/migrations/20261121000001_rrhh_expediente_empresa_quitar_default.sql`, `supabase/migrations/verificar-20261121-rrhh-expediente.sql`, `supabase/migrations/20261101000000_rrhh_ausencias_empresa.sql`, `supabase/migrations/verificar-20261101-rrhh-ausencias.sql`

- [x] **Hecho cuando:** NO hay demonio de Docker en este entorno, así que se usó un cluster Postgres 16 local con las **63 migraciones previas aplicadas sin un solo fallo** (hizo falta un `create publication supabase_realtime` en el arranque: sin él, `20240101000000_init.sql` aborta en su línea 96 y `set_updated_at()` nunca se crea, que era la causa en cascada de 30 fallos). Sobre esa base, con datos sembrados en DOS empresas: la migración corrió TRES veces seguidas sin error y el verificador dio **9 OK de 9** más 6 informativos. Los cinco escenarios del molde, comprobados uno por uno: (1) tres corridas idempotentes; (2) una fila huérfana aborta el preflight nombrando la tabla y el conteo, y la base queda INTACTA —cero columnas creadas—; (3) con el default puesto, un insert sin `empresa_id` cae en la principal; (4) tras quitar el default, el mismo insert falla con `null value in column "empresa_id"`; (5) el chequeo 8 se da vuelta a FALLA. Y cuatro más: el backfill respeta la empresa de CADA persona (AISA 1 / MPL 1, no todo a la principal), el documento de contrato sigue a su contrato y no a la principal, `updated_at` queda en 2024 en las tres tablas con trigger, y el único por empresa deja a AISA tener su propia «Contrato permanente» pero no dos. **`rrhh_historial_laboral` queda fuera**: ver la cabecera de la migración. Los dos testigos nuevos de `verificar-estado-base.sql`, calibrados en tres sentidos.

> ⚠ **1 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - Falta el paso de los triggers updated_at, que es justamente el paso que el molde que A1 manda copiar dedica un bloque entero a explicar. set_updated_at() (20240101000000_init.sql:105-108) hace `new.updated_at = now()` SI…

*9 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task C-A1.*

### Task C-A2: PR 2A — Registrar las seis tablas en el guardián y anotar las exenciones temporales

`chico` · bloqueado por: nada · depende de C-A1

El guardián de lib/empresas/tablas.test.ts solo mira las tablas que están en TABLAS_CON_EMPRESA. Hasta que entren, las 45 consultas del PR 2A son invisibles para él y ninguna tarea posterior se puede verificar desde afuera. Entra aquí y no en el PR 2B ni en el 2C: cada PR agrega SOLO sus tablas, para que nunca haya una exención que cruce de un PR a otro.

**Files:** `lib/empresas/tablas.ts`, `lib/empresas/tablas.test.ts`

- [x] **Hecho cuando:** npx vitest run lib/empresas/tablas.test.ts (10 en verde) y npx tsc --noEmit (comandos SEPARADOS, no encadenados con `&&`: el escéptico tenía razón en que el `&&` hace que tsc ni siquiera corra si el test falla). **La suite NO queda roja a propósito**, que es lo que el plan proponía: en vez de anotar las exenciones temporales en prosa —la frase que `ninguna exención temporal quedó sin cumplir` prohíbe— se agregó el campo `hasta` al tipo `ArchivoExento`, legible por una máquina. Lo que impide que una temporal se quede para siempre no era nunca la frase: es «cada exento tapa exactamente las consultas que declara», que compara con `toBe` y se pone rojo en cuanto el archivo se migra. Se sumó además un test que dice qué hacer («su exención cumplió: BORRARLA, no bajarle el número»). Conteos MEDIDOS, no copiados: nueve entradas nuevas (9/7/4/3/3/2/1/1/1) y tres incrementadas (expediente-actions 1→8, actions 3→5, constancia-server 1→4), 43 apariciones en total. `detalle-actions.ts` no necesita entrada, que es la consecuencia visible de dejar `rrhh_historial_laboral` fuera — el propio plan lo anticipaba. Mutación deliberada: sacar una tabla de la lista, bajar un conteo, migrar un archivo sin borrar su exención, y volver a la prosa; los cuatro mueren.

> ⚠ **1 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - El como_se_verifica no puede dar verde, y el `&&` hace que tsc ni siquiera corra. lib/empresas/tablas.test.ts contiene `it('ninguna exencion temporal quedo sin cumplir')`, que lee lib/empresas/tablas.ts y exige `.not.toM…

*5 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task C-A2.*

### Task C-A3: PR 2A — Contratos, su documento y la plantilla, con ámbito (cierra H2)

`grande` · bloqueado por: nada · depende de C-A1, C-A2

Es la fuga de compensación confirmada: con el uuid del contrato, un admin_rrhh de otra empresa imprime el contrato con salario, porque getContratoDocumento lee rrhh_contratos_documento por contrato_id antes de comprobar nada. Y es donde se decide el mecanismo de la primera derivada: la columna propia es lo único que corta una lectura que arranca por el id del hijo.

**Files:** `lib/rrhh/contratos-documento-server.ts`, `lib/rrhh/contratos-documento-actions.ts`, `lib/rrhh/expediente.ts`, `lib/rrhh/expediente-actions.ts`, `lib/rrhh/catalogos.ts`, `app/portales/rrhh/contratos/[id]/imprimir/page.tsx`, `app/portales/rrhh/colaboradores/[id]/page.tsx`, `app/portales/rrhh/catalogos/page.tsx`

- [ ] **Hecho cuando:** npx vitest run lib/rrhh/ && npx tsc --noEmit (tsc SIEMPRE: vitest transpila con esbuild y no comprueba tipos). Y el conteo: grep -rn "from('rrhh_contratos')\|from('rrhh_contratos_documento')\|from('rrhh_plantillas_contrato')" lib/ app/ components/ | grep -v '\.test\.' | wc -l → 0.

*9 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task C-A3.*

### Task C-A4: PR 2A — Documentos con ámbito (expediente, trámites, constancias y boletas)

`mediano` · bloqueado por: nada · depende de C-A1, C-A2

rrhh_documentos es la tabla con más consultas del PR (13) y la más repartida: el expediente, los trámites, las constancias y las boletas de incapacidad escriben en ella. Hoy obtenerUrlDescarga devuelve un enlace firmado a partir de un id, que es la misma forma de fuga que H2 pero sobre el PDF del expediente.

**Files:** `lib/rrhh/documentos-server.ts`, `lib/rrhh/documentos-actions.ts`, `lib/rrhh/tramites/tramites-server.ts`, `lib/rrhh/tramites/tramites-actions.ts`, `lib/rrhh/tramites/constancia-server.ts`, `lib/rrhh/boleta-actions.ts`

- [ ] **Hecho cuando:** npx vitest run lib/rrhh/ && npx tsc --noEmit, y grep -rn "from('rrhh_documentos')" lib/ app/ components/ | grep -v '\.test\.' | wc -l → 0.

*5 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task C-A4.*

### Task C-A5: PR 2A — Movimientos, historial laboral, y las ocho aserciones estructurales que esto rompe

`mediano` · bloqueado por: nada · depende de C-A1, C-A2

rrhh_movimientos es la bitácora de cambios de puesto, departamento, jefe y salario: una fila de otra empresa ahí dice quién ganaba cuánto. Y es la tarea que paga la deuda escondida del PR: siete aserciones de tres archivos de test afirman el ORDEN de dos escrituras buscando la cadena literal from('rrhh_movimientos') / from('rrhh_documentos'), que el cliente con ámbito hace desaparecer. Si no se arreglan acá, el PR llega a revisión en rojo y alguien las va a "arreglar" aflojándolas.

**Files:** `lib/rrhh/expediente-actions.ts`, `lib/rrhh/actions.ts`, `lib/rrhh/expediente.ts`, `lib/rrhh/detalle-actions.ts`, `lib/rrhh/edicion.test.ts`, `lib/rrhh/ambito-escrituras.test.ts`, `lib/rrhh/expediente.test.ts`, `lib/rrhh/expediente-actions.test.ts`, `lib/empresas/tablas.ts`, `lib/rrhh/alcance-sin-ambito.ts`, `app/portales/rrhh/colaboradores/[id]/page.tsx`

- [x] **Acta:** Fecha: 2026-11-22 | Quién: Claude (sesión de C-A1..C-A5) | Commit: ver abajo | Qué se observó: la decisión D2 ya estaba tomada cuando se corrió C-A1 —la migración 20261121000001 altera cinco tablas y `rrhh_historial_laboral` no está entre ellas—, así que la tarea no estaba bloqueada. Las seis consultas de `rrhh_movimientos` migraron a `insertarEnEmpresa` con la empresa de la PERSONA (el verificador lo exige y nada en la base lo sostiene: no hay FK compuesta ni trigger). `getMovimientos` recibe `Ambito`. El `exigir()` de `detalle-actions.ts` resuelve la persona con `empresaDelColaborador`: ese archivo no tenía NI UN test y ahora tiene cinco. Eran OCHO aserciones y no siete: faltaba `edicion.test.ts:387`, que fija el literal del SELECT que la tarea cambia.
  <br>Se cierra cuando: `npx vitest run` queda en verde entero (5902 → 5913; cualquier fallo es de este cambio), `npx tsc --noEmit` y `npm run lint` sin salida, y grep -rn "from('rrhh_movimientos')\|from('rrhh_historial_laboral')" lib/ app/ components/ | grep -v '\.test\.' | wc -l → 2, los dos de `rrhh_historial_laboral` en detalle-actions.ts, que NO está en TABLAS_CON_EMPRESA (D2: viaja con la persona).

> ✓ Las dos correcciones del escéptico se aplicaron: el criterio de cierre ya no autoriza «4 fallos preexistentes» (no existían) y el conteo de aserciones dice ocho. Se le sumó una novena, que el plan no tenía: `edicion.test.ts:387`.

*7 pasos y 2 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task C-A5.*

### Task C-A6: PR 2A — Cerrar el guardián, migrar la lectura de contratos de la analítica y escribir el despliegue

`mediano` · bloqueado por: nada · depende de C-A3, C-A4, C-A5

Es lo único que prueba que no quedó ninguna consulta afuera, y es donde el plan se vuelve verificable desde afuera en vez de marcable de memoria. La analítica entra acá porque lee rrhh_contratos con el nombre de tabla en variable: si se deja, el conteo final da cero con esa lectura intacta, que es exactamente el hueco del Incremento 1.

**Files:** `lib/empresas/tablas.ts`, `lib/rrhh/analitica/analitica-server.ts`, `lib/rrhh/analitica/analitica-server.test.ts`, `lib/rrhh/ambito-expediente.test.ts`, `lib/rrhh/detalle-server.ts`, `lib/rrhh/solicitudes-actions.test.ts`, `supabase/migrations/verificar-20261121-rrhh-expediente.sql`, `supabase/migrations/20261121000001_rrhh_expediente_empresa.sql`, `supabase/migrations/20261121000002_rrhh_expediente_empresa_quitar_default.sql`, `lib/rrhh/tramites/constancia-server.ts`, `PENDIENTES.md`, `ROLLBACK.md`, `docs/operacion/migraciones-corridas.md`

- [x] **Acta:** Fecha: 2026-11-23 | Quién: Claude (sesión de C-A1..C-A6) | Commit: ver abajo | Qué se observó: **el criterio de cierre de abajo ya daba 0 ANTES de empezar la tarea**, medido sobre la serie entera (8b727d8 → 43, ea6a914 → 19, 26c03b1 → 6, e01f1aa → **0**), que es exactamente el agujero que la justificación de esta tarea describe dos renglones más arriba. El número tampoco era 45 sino 44 (43 literales más la lectura por variable), como ya había medido `lib/rrhh/alcance-sin-ambito.ts:84` para otro conteo del mismo plan. Y los archivos del dominio son DOCE, no trece: el treceavo que devuelve el `git grep` es `solicitudes-actions.test.ts`, un archivo de test.
  <br>Se cierra cuando: `npx vitest run` queda en verde entero (5913 → **5930**; cualquier fallo es de este cambio), `npx tsc --noEmit` y `npm run lint` sin salida, y —en vez del grep de abajo, que no distingue «se hizo» de «no se hizo»— los dos guardianes que sí fallan si la tarea no se hace: `lib/rrhh/ambito-expediente.test.ts` (14 casos, validado con cuatro mutaciones: un `.from()` vivo repuesto cae, el mismo texto en un comentario NO cae, uno en `components/` cae, y la unión derivada escrita a mano cae) y el bloque «los contratos se leen CON ámbito (C-A6)» de `analitica-server.test.ts` (validado con tres mutaciones: ámbito equivocado, vuelta al cliente crudo, y columnas omitidas — cada una muere en el test que le toca).

> ✓ El criterio de cierre original queda abajo como registro, no como criterio: `grep -rn "from('rrhh_contratos')\|from('rrhh_contratos_documento')\|from('rrhh_documentos')\|from('rrhh_movimientos')\|from('rrhh_plantillas_contrato')" lib/ app/ components/ | grep -v '\.test\.' | wc -l → 0`. Sigue dando 0, y seguía dándolo con la lectura de la analítica intacta.

*5 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task C-A6.*

### Task C-B1: PR 2B — Migración, verificador y guardián de desempeño y procesos

`mediano` · bloqueado por: nada

Son las cinco tablas detrás de las DOS pantallas que H1 dice que se ven navegando: /portales/rrhh/desempeno y /portales/rrhh/procesos. Es el PR que cierra la parte visible a simple vista del hallazgo.

**Files:** `supabase/migrations/20261130000000_rrhh_desempeno_procesos_empresa.sql`, `supabase/migrations/20261130000001_rrhh_desempeno_procesos_empresa_quitar_default.sql`, `supabase/migrations/verificar-20261130-rrhh-desempeno-procesos.sql`, `supabase/migrations/verificar-estado-base.sql`, `docs/operacion/migraciones-corridas.md`, `lib/empresas/tablas.ts`, `lib/empresas/tablas.test.ts`, `lib/rrhh/analitica/analitica-server.ts`, `lib/rrhh/analitica/analitica-server.test.ts`, `lib/rrhh/ambito-expediente.test.ts`, `ROLLBACK.md`, `PENDIENTES.md`

- [x] **Acta:** Fecha: 2026-11-30 | Quién: Claude (sesión de C-A1..C-B1) | Commit: ver abajo | Qué se observó: **el disparador que C-A6 dejó armado se disparó y movió trabajo de C-B4 a C-B1**. Meter las cinco tablas en `TABLAS_CON_EMPRESA` volvió `never` al tipo derivado `Exclude<TablaDeLaFoto, TablaConEmpresa>` de la analítica, y `tsc` cortó en el sitio de llamada: migrar esas dos lecturas no era postergable, y no convenía que lo fuera —con la columna puesta y la lectura sin migrar, el tablero habría seguido contando evaluaciones de otras empresas—. Además: el nombre `20261122000000` que pedía el plan ya está reservado por el propio plan para la migración de G8 (dos archivos con la misma versión rompen la CLI de Supabase), así que se usó `20261130`; el índice único que el plan manda no tocar es hoy `(evaluacion_id, competencia_nombre, origen)` y no el de dos columnas que nombra; y faltaban en el plan los DOS registros estructurales que la suite exige por migración nueva (un testigo en `verificar-estado-base.sql` y una fila en `migraciones-corridas.md`).
  <br>Se cierra cuando: NO hay demonio de Docker en este entorno, así que —como en C-A1— se usó un Postgres 16 local con las **65 migraciones anteriores corridas desde cero** —64 aplican sin un solo fallo y la 65.ª, `20261121000002`, aborta por su propio freno— y datos sembrados en DOS empresas. Los cinco escenarios del molde, uno por uno: (1) tres corridas idempotentes; (2) el preflight aborta nombrando la tabla y el conteo y la base queda INTACTA —cero columnas—, y para conseguir la fila huérfana hubo que soltar la FK a mano; (3) con el default puesto, un insert sin `empresa_id` de alguien de AISA cae en la principal, que es la fila que el chequeo 4 existe para encontrar y encontró; (4) tras quitar el default el mismo insert falla con `null value in column "empresa_id"`; (5) el chequeo 8 se da vuelta a FALLA. Y cinco más: el backfill respeta la empresa de CADA persona (AISA 1 / MPL 1), la respuesta sigue a su evaluación y la tarea a su proceso, `updated_at` queda en 2024 en las tres tablas que lo tienen, el freno de la de quitar el default aborta y deja los cinco defaults puestos, y volver a correr la de ida tras quitarlo lo reinstala. Verificador: **11 OK de 11** más 8 informativos, con CINCO chequeos —4, 5, 6, 10 y 11— calibrados también en el sentido «detecta», en seis escenarios; el 9 solo en el sentido OK, y queda dicho porque nombrarlo entre los calibrados sería contar evidencia que no hay. El informativo 19 (el denominador del 11) se agregó al revisar el PR y está medido en los dos sentidos. Los dos testigos de `verificar-estado-base.sql`, calibrados en tres sentidos. `npx tsc --noEmit`, `npm run lint` y `npx vitest run` (5930 → **5939**) en verde.

> ✓ El criterio original (`npm run pruebas:db:reiniciar` + `docker exec`) no se pudo correr y no se simuló: no hay demonio de Docker. Se sustituyó por el camino de C-A1, que prueba lo mismo contra un Postgres 16 real, y queda dicho acá en vez de darse por hecho.

*5 pasos y 3 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task C-B1.*

### Task C-B2: PR 2B — Evaluaciones, respuestas y amonestaciones (cierra /portales/rrhh/desempeno)

`grande` · bloqueado por: nada · depende de C-B1

Es la pantalla que H1 nombra primero: hoy app/portales/rrhh/desempeno/page.tsx tiene el ámbito en la mano y no se lo pasa a ninguna de las tres lecturas, así que un admin_rrhh de otra empresa ve evaluaciones y amonestaciones con nombre y apellido.

**Files:** `lib/rrhh/desempeno-server.ts`, `lib/rrhh/desempeno-actions.ts`, `lib/rrhh/autoevaluacion-server.ts`, `lib/rrhh/autoevaluacion-actions.ts`, `lib/rrhh/avisos-server.ts`, `app/portales/rrhh/desempeno/page.tsx`, `app/portales/rrhh/colaboradores/[id]/page.tsx`

- [ ] **Hecho cuando:** npx vitest run lib/rrhh/ && npx tsc --noEmit, y grep -rn "from('rrhh_evaluaciones')\|from('rrhh_evaluacion_respuestas')\|from('rrhh_amonestaciones')" lib/ app/ components/ | grep -v '\.test\.' | wc -l → 0. Criterio de aceptación navegable: con un usuario que solo tenga AISA, /portales/rrhh/desempeno no muestra ni una fila de MPL Asesores en ninguna de las dos pestañas.

*5 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task C-B2.*

### Task C-B3: PR 2B — Procesos y tareas (cierra /portales/rrhh/procesos)

`mediano` · bloqueado por: nada · depende de C-B1

La segunda pantalla de H1. getProcesos ya recibe un ámbito y lo usa solo para los equipos y licencias de IT Manager: la consulta a rrhh_procesos no lo lleva, y el propio archivo lo dice. Y tareaDelAlcance lee una tarea POR SU ID antes de resolver su proceso, que es la misma forma de fuga que H2.

**Files:** `lib/rrhh/procesos-server.ts`, `lib/rrhh/procesos-actions.ts`, `app/portales/rrhh/procesos/page.tsx`, `app/portales/rrhh/procesos/[id]/page.tsx`, `lib/rrhh/procesos-actions.test.ts`

- [ ] **Hecho cuando:** npx vitest run lib/rrhh/ && npx tsc --noEmit, y grep -rn "from('rrhh_procesos')\|from('rrhh_proceso_tareas')" lib/ app/ components/ | grep -v '\.test\.' | wc -l → 0. Criterio de aceptación navegable: con un usuario que solo tenga AISA, /portales/rrhh/procesos muestra 0 en las cuatro pestañas si AISA no tiene procesos, y ninguna fila de MPL.

*5 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task C-B3.*

### Task C-B4: PR 2B — Cerrar el guardián, quitar el helper de la analítica y escribir el despliegue

`mediano` · bloqueado por: nada · depende de C-B2, C-B3

Es el cierre verificable del PR 2B y el final de H19: con evaluaciones y procesos migradas, el helper leer(tabla, …) de la analítica se queda sin usuarios y su exención de 0 apariciones —que existe justamente para tapar lo que el guardián textual no ve— se puede borrar.

**Files:** `lib/empresas/tablas.ts`, `lib/empresas/tablas.test.ts`, `lib/rrhh/analitica/analitica-server.ts`, `lib/rrhh/ambito-desempeno.test.ts`, `PENDIENTES.md`

- [ ] **Hecho cuando:** npx tsc --noEmit && npm run lint && npx vitest run, y grep -rn "from('rrhh_evaluaciones')\|from('rrhh_evaluacion_respuestas')\|from('rrhh_amonestaciones')\|from('rrhh_procesos')\|from('rrhh_proceso_tareas')" lib/ app/ components/ | grep -v '\.test\.' | wc -l → 0. Además, grep -n "leer(" lib/rrhh/analitica/analitica-server.ts no debe devolver ninguna definición de helper genérico.

*5 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task C-B4.*

### Task C-C1: PR 2C — Migración de archivos y políticas: PK compuesta, únicos por empresa y semillas replicadas

`mediano` · bloqueado por: decisión de MPL

Son las tres tablas que el diseño llama «el caso más claro de todo el diseño y el más fácil de olvidar»: una política, una carpeta de reglamento y sus archivos son de UNA empresa y no tienen employee_id por el que filtrarse de rebote. Y son las tres que no se pueden migrar con la receta: rrhh_politicas no tiene columna id (su PK es `clave`), y los índices únicos de nombre de carpetas y plantillas son globales.

**Files:** `supabase/migrations/20261123000000_rrhh_empresa_archivos_politicas.sql`, `supabase/migrations/20261123000001_rrhh_empresa_archivos_politicas_quitar_default.sql`, `supabase/migrations/verificar-20261123-rrhh-empresa.sql`, `supabase/migrations/20260905000000_rrhh_archivos_empresa.sql`, `supabase/migrations/20260907000000_rrhh_politicas.sql`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: npm run pruebas:db:reiniciar && docker exec -i supabase_db_portal-pruebas-local psql -U postgres -d postgres < supabase/migrations/verificar-20261123-rrhh-empresa.sql → todos OK, incluido el chequeo de que cada empresa activa tiene el mismo juego de claves. Y npx vitest run lib/empresas/tablas.test.ts && npx tsc --noEmit.

> ⚠ **2 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - A C1 le falta entero el paso de ARCHIVOS_EXENTOS que A2 y B1 si tienen. C1 agrega rrhh_politicas, rrhh_carpetas_archivo y rrhh_archivos a TABLAS_CON_EMPRESA, y en ese momento el guardian denuncia 5 archivos que nadie exe…
> - La replicacion de semillas abre una ventana de caida en produccion que el plan no ve, y el DEFAULT temporal no la tapa. El sql_a_correr dice que 20261123000000 se corre ANTES del merge del PR 2C. Esa migración replica un…

*7 pasos y 3 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task C-C1.*

### Task C-C2: PR 2C — Carpetas y archivos de empresa con ámbito (cierra /portales/rrhh/archivos)

`mediano` · bloqueado por: nada · depende de C-C1

lib/rrhh/archivos-server.ts lee las dos tablas con .limit(2000) y sin ningún filtro de empresa, y urlDeArchivoDeEmpresa devuelve un enlace firmado a partir del id del archivo: con el uuid, cualquiera con RRHH descarga el reglamento interno de otra empresa del grupo. Es el escenario literal del diseño, «AISA ve el reglamento de MPL Asesores».

**Files:** `lib/rrhh/archivos-server.ts`, `lib/rrhh/archivos-actions.ts`, `app/portales/rrhh/archivos/page.tsx`

- [ ] **Hecho cuando:** npx vitest run lib/rrhh/ && npx tsc --noEmit, y grep -rn "from('rrhh_carpetas_archivo')\|from('rrhh_archivos')" lib/ app/ components/ | grep -v '\.test\.' | wc -l → 0. Criterio de aceptación navegable: con un usuario que solo tenga AISA, /portales/rrhh/archivos muestra únicamente las carpetas de AISA.

*5 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task C-C2.*

### Task C-C3: PR 2C — Políticas por empresa, la siembra al crear una empresa, y cerrar el PR

`mediano` · bloqueado por: decisión de MPL · depende de C-C1

Cierra el último pedazo de H1 y el criterio de aceptación de /portales/rrhh/catalogos, donde getPoliticas() y getPlantillasContrato() se llaman hoy sin un solo argumento. Y es donde aparece el modo de falla nuevo que esta migración crea: tres lecturas hacen .eq('clave', …).maybeSingle(), que con una fila por empresa y ámbito consolidado devuelve ERROR y tumba /portales/rrhh/vacaciones.

**Files:** `lib/rrhh/politicas.ts`, `lib/rrhh/politicas-actions.ts`, `lib/rrhh/permisos-guiado/guiadas-server.ts`, `lib/portal-admin/empresas-actions.ts`, `app/portales/rrhh/catalogos/page.tsx`, `lib/empresas/tablas.ts`, `lib/rrhh/ambito-empresa.test.ts`, `PENDIENTES.md`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: npx tsc --noEmit && npm run lint && npx vitest run, y el conteo final de las 14 tablas: grep -rnE "from\('(rrhh_contratos|rrhh_contratos_documento|rrhh_documentos|rrhh_movimientos|rrhh_historial_laboral|rrhh_evaluaciones|rrhh_evaluacion_respuestas|rrhh_amonestaciones|rrhh_procesos|rrhh_proceso_tareas|rrhh_carpetas_archivo|rrhh_archivos|rrhh_politicas|rrhh_plantillas_contrato)'\)" lib/ app/ components/ | grep -v '\.test\.' | wc -l → 0 (o 2 si D2 deja rrhh_historial_laboral con la persona). Criterio navegable: con un usuario que solo tenga AISA, /portales/rrhh/catalogos muestra las políticas y la plantilla de AISA y ninguna de MPL.

> ⚠ **1 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - El analisis del modo de falla nuevo es incorrecto en dos de las tres funciones, y las dos equivocadas son del tipo SILENCIOSO que el propio plan califica de peor. El plan dice (estado_hoy §6, el porque de C3 y el punto 2…

*8 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task C-C3.*

### Task Z8: rrhh_expediente, rrhh_dependientes y rrhh_educacion: la fuga que quedó fuera del inventario

`mediano` · bloqueado por: código

Son el expediente personal —beneficiarios, estudios, datos de familia— y NO están entre las 14 tablas del PR 2, así que el Frente C tampoco las toca. Su única guarda comprueba el ALCANCE y no el ÁMBITO, y para admin_rrhh, analista_rrhh y auditor alcanzaA devuelve true siempre. Es la misma clase de fuga que H2 sobre datos más sensibles.

**Files:** `lib/rrhh/expediente-actions.ts`, `lib/rrhh/queries.ts`

- [ ] **Hecho cuando:** Un admin_rrhh con ámbito de una sola empresa no puede leer ni escribir el expediente de alguien de otra, mandando su id directo a la server action.

*2 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task Z8.*

### Task C-X1: El reverso del cambio de llave primaria de rrhh_politicas

`mediano` · bloqueado por: código · *la encontró el escéptico*

El aviso de vuelta atras del plan cubre SOLO el DEFAULT temporal («correr otra vez la migración, revertir, volver a quitar el default»). El PR 2C hace dos cosas que ese aviso no deshace: cambia la PK de (clave) a (empresa_id, clave) y escribe filas nuevas. Si hay que revertir el deploy del PR 2C, la PK compuesta y las filas replicadas se quedan, y el código viejo —getPoliticaAnticipacion con .eq('clave').maybeSingle()— se cae con el error de multiples filas: el rollback no devuelve el portal a un estado que funcione. El plan reconoce que C1 es «el único cambio de PK de todo el Incremento 3» y aun así no le escribe su reverso. Verifique que es viable: no hay ninguna FK `references rrhh_politicas`, así que el reverso es local (borrar las filas de empresas no principales, drop constraint, add primary key (clave)).

**Files:** `supabase/migrations/20261123000000_rrhh_empresa_archivos_politicas.sql`, `PENDIENTES.md`

- [ ] **Hecho cuando:** (definir al abrir la tarea)

### Task C-X2: Corregir PENDIENTES.md: las «108 consultas» del PR 2 son 92

`mediano` · bloqueado por: código · *la encontró el escéptico*

La tesis entera del plan es que un plan de este repo tiene que ser recalculable desde afuera, y senala con razon que PENDIENTES.md es «el documento que la gente si lee». Pero el número malo esta en PENDIENTES.md linea 1802 («Son 108 consultas»), y ninguna de las tres tareas de cierre (A6, B4, C3) lo corrige: las tres escriben el orden de despliegue y la lista de lo que falta, y ninguna toca esa linea. Queda el absurdo de un plan que demuestra que el número es 92 conviviendo con la bitacora oficial que dice 108, y el proximo informe va a volver a levantar el 108.

**Files:** `PENDIENTES.md`

- [ ] **Hecho cuando:** (definir al abrir la tarea)

### Task C-X3: Decidir y escribir que pasa con el resto del expediente que viaja con la persona

`mediano` · bloqueado por: código · *la encontró el escéptico*

El plan lo nombra en sus notas finales («lo que este frente no cierra») pero no lo convierte en tarea, y lo deja colgando de una decision abierta: si MPL elige que rrhh_historial_laboral lleve columna propia (la salida que el plan ofrece como alternativa), entonces el cierre de `exigir` que A5 trae de rebote NO ocurre, y rrhh_expediente, rrhh_dependientes y rrhh_educacion quedan sin ninguna proteccion de empresa, con su guarda compartida (detalle-actions.ts:20-28) comprobando solo alcanzaA. Lo verifique: `exigir` no mira el ámbito, y lo usan las tres tablas. O sea que una de las dos ramas de la decision D2 deja un agujero abierto sin tarea que lo cierre. Esa tarea tiene que existir en las dos ramas, no solo en una.

**Files:** `lib/rrhh/detalle-actions.ts`, `lib/rrhh/detalle-server.ts`

- [ ] **Hecho cuando:** (definir al abrir la tarea)

---

# Etapa 9 — Continuidad: que ningún acceso tenga un solo titular

**Objetivo.** Que ningún acceso crítico cuelgue de una persona, que el flujo de reclamos deje de correr con una cuenta personal y un certificado sin copia, y que la baja de un colaborador cierre también su cuenta de Google o avise sola si no se pudo.

**Por qué va acá.** Va en paralelo con las etapas 7 y 8 porque es trabajo de OTRAS personas y OTROS accesos: el administrador de Salesforce, el de Google Workspace, el de n8n, la dirección que aprueba la licencia. No compite por el SQL Editor salvo en dos corridas chicas (el verificador de super admins y el alter de rrhh_empresas), y no toca ninguno de los archivos del Frente B ni del Frente C salvo lib/empresas/tablas.ts en F7, que es un conteo de exención. Orden interno corregido: F5 va ANTES de F3, porque F3 arma el permission set leyendo los JSON del repo y esos JSON son del commit inicial del 2026-07-20 y declaran la credencial OAuth2 vieja: construir el permiso mínimo sobre un archivo que el propio plan clasifica como desfasado es construirlo sobre nada. F1 y F2 primero porque son las dos más baratas y las que más se pierden si falta la persona.

**En paralelo con.** Etapa 6; Etapa 7; Etapa 8; Etapa 10

**La etapa se cierra cuando.** docs/continuidad/accesos-criticos.md tiene las 12 filas con dos titulares cada una, y `grep -nEi 'BEGIN PRIVATE KEY|eyJ|re_[A-Za-z0-9]{8}|GOCSPX' docs/continuidad/accesos-criticos.md` no devuelve nada. verificar-continuidad-super-admins.sql devuelve sus tres filas en OK y la prueba negativa pasa (quitarle super admin al primero funciona; quitárselo a los dos falla con el mensaje del trigger). El export de n8n en el repo muestra headerAuth y la credencial JWT en los cuatro nodos Salesforce, y `git log -1 --format=%ad --date=short` sobre él devuelve una fecha de 2026-11 y no 2026-07-20. Y una baja de prueba completada como admin deja la cuenta de Google suspendida y sin licencia, con esa cuenta ya no listada en /portales/it-manager/google.


### Task F1: Registro de accesos críticos con dos titulares por cada uno

`chico` · bloqueado por: decisión de MPL

Cierra la parte de accesos del bus de una sola persona. Hoy el inventario está repartido entre PENDIENTES.md, dos .env.example, el SECURITY_NOTICE y el RUNBOOK, y en ninguno consta quién más puede entrar. Si no se hace, el día que falte la persona nadie sabe ni qué cuentas existen ni a quién pedírselas, y cada tarea de este frente arranca con una arqueología.

**Files:** `PENDIENTES.md`, `.env.example`, `.env.local.example`, `legado-miniportal/SECURITY_NOTICE.md`, `legado-miniportal/RUNBOOK_FASE0.md`, `docs/google-workspace-configuracion.md`, `docs/continuidad/accesos-criticos.md`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: `ls docs/continuidad/accesos-criticos.md` existe; el documento tiene las 12 filas; y `grep -cE '^\| ' docs/continuidad/accesos-criticos.md` cuadra con el inventario. Control de que no se filtró nada: `grep -nEi 'BEGIN PRIVATE KEY|eyJ|re_[A-Za-z0-9]{8}|GOCSPX' docs/continuidad/accesos-criticos.md` no devuelve nada. Control de cobertura: `grep -rhoE 'process\.env\.[A-Z0-9_]+' --include=*.ts --include=*.tsx . --exclude-dir=node_modules --exclude-dir=.next | sed 's/process\.env\.//' | sort -u` devuelve 24 nombres y cada uno aparece en el documento o está explicado como provisto por Vercel (VERCEL, VERCEL_ENV, VERCEL_PROJECT_PRODUCTION_URL, NODE_ENV, TZ).

*4 pasos y 2 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task F1.*

### Task F2: Un segundo super administrador del portal, con verificador

`chico` · bloqueado por: decisión de MPL

Hoy existe exactamente un super admin (soportetecnico@mpl.hn, sembrado en 20240110000000_portal_users.sql:33 y restaurado por 20260821000000_super_admin_guardrail.sql:12). El trigger portal_users_proteger_ultimo_super_admin garantiza al menos UNO activo, no dos. /portales/admin es la única pantalla donde se crean usuarios, se asignan empresas y se reparten roles, y requireSuperAdmin la cierra entera. Si esa cuenta de Google se pierde, se suspende o sale de la empresa, nadie puede administrar el portal y la única salida es SQL a mano contra producción. Es el eslabón más barato de arreglar y el más caro de perder.

**Files:** `supabase/migrations/20260821000000_super_admin_guardrail.sql`, `supabase/migrations/20240110000000_portal_users.sql`, `lib/portal-admin/guard.ts`, `lib/portal-admin/queries.ts`, `app/portales/admin/usuarios/page.tsx`, `supabase/migrations/verificar-continuidad-super-admins.sql`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: Correr supabase/migrations/verificar-continuidad-super-admins.sql en el SQL Editor de Supabase: las tres filas dicen OK. En el portal: entrar con la cuenta nueva y abrir /portales/admin/usuarios sin error. Prueba negativa, que es la que importa: desde la cuenta nueva, quitarle super admin a soportetecnico@mpl.hn tiene que FUNCIONAR (hay otro) y volver a ponérselo; intentar quitárselo a los dos tiene que fallar con el mensaje del trigger 'Debe quedar al menos un super administrador activo'. Y `npx vitest run app/portales/admin` en verde.

> ⚠ **1 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - La verificación dice «Y `npx vitest run app/portales/admin` en verde». Lo corrí tal cual: devuelve «No test files found, exiting with code 1». No es que falte el test todavía — es que el comando no puede ponerse en verde…

*5 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task F2.*

### Task F5: Respaldo real de los dos workflows de n8n, con guardián de frescura

`chico` · bloqueado por: un acceso

El único respaldo versionado de los workflows está vencido y lo comprobé: `git log -1 -- legado-miniportal/referencias/MPL-Flujo-Reclamo-Gastos-Medicos.json` devuelve b99d6f7 del 2026-07-20, el commit inicial; los dos JSON declaran `salesforceOAuth2Api` en lugar de la credencial JWT que PENDIENTES.md:192 da por vigente desde 2026-08-06, y los dos tienen el webhook con `authentication: None` cuando el portal manda `x-mpl-webhook-secret` desde lib/reclamos/webhook-auth.ts. Si la instancia de n8n se pierde, lo que hay en el repositorio reconstruye una versión que no funciona y que además no autentica. Y n8n es el único lugar donde vive la lógica de reclamos.

**Files:** `legado-miniportal/referencias/MPL-Flujo-Reclamo-Gastos-Medicos.json`, `legado-miniportal/referencias/Portal Clientes - MPL (Corregido).json`, `legado-miniportal/scripts-n8n/inspect-workflows.js`, `lib/reclamos/webhook-auth.ts`, `lib/reclamos/sync-sf.ts`, `lib/reclamos/polizas.ts`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: `npx vitest run` incluye el test nuevo y está en verde con los exports frescos. Comprobación manual de que el respaldo es real: `python3 -I -c "import json; d=json.load(open('legado-miniportal/referencias/MPL-Flujo-Reclamo-Gastos-Medicos.json')); print([ (n['name'], n.get('credentials')) for n in d['nodes'] if 'salesforce' in n.get('type','').lower() ])"` tiene que mostrar la credencial JWT en los cuatro nodos. Y `git log -1 --format=%ad --date=short -- legado-miniportal/referencias/MPL-Flujo-Reclamo-Gastos-Medicos.json` tiene que devolver la fecha de hoy, no 2026-07-20.

> ⚠ **1 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - La verificación dice «`npx vitest run` incluye el test nuevo y está en verde», pero la tarea nunca dice DÓNDE vive ese test, y sus **Files:** son todos de legado-miniportal/ y lib/reclamos/. Si el test se escribe junto a…

*5 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task F5.*

### Task F3: Salesforce: usuario de integración dedicado y permission set mínimo

`mediano` · bloqueado por: decisión de MPL

Cierra la mitad de H14. Hoy los cuatro nodos Salesforce corren como marcelo@mpl.hn, cuenta personal con perfil Administrador del sistema: el flujo de reclamos puede hacer en la org todo lo que puede hacer esa persona, su salida desactiva el flujo sin aviso, y cualquier auditoría de la org atribuye los Case a un humano. El runbook del propio repositorio (legado-miniportal/RUNBOOK_FASE0.md:33) pide exactamente esto y PENDIENTES.md:191 lo dio por cerrado con la excusa contraria.

**Files:** `legado-miniportal/RUNBOOK_FASE0.md`, `PENDIENTES.md`, `legado-miniportal/referencias/MPL-Flujo-Reclamo-Gastos-Medicos.json`, `legado-miniportal/referencias/Portal Clientes - MPL (Corregido).json`, `lib/reclamos/sync-sf.ts`, `lib/reclamos/polizas.ts`, `docs/continuidad/salesforce-integracion.md`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: Con el usuario nuevo ya asignado a la credencial de n8n (F4), ejecutar a mano los cuatro nodos del workflow MPL-Flujo-Reclamo-Gastos-Medicos una vez y confirmar que crea un Case real; después, en Salesforce, abrir ese Case y comprobar que el campo CreatedBy es el usuario de integración y no marcelo@mpl.hn. Prueba negativa, la que demuestra que el permission set es mínimo: desde la consola de ejecución anónima o un intento manual con ese usuario, un update sobre un Case existente y una lectura de un objeto que no esté en la tabla (p.ej. Opportunity) tienen que ser rechazados. Y `grep -n 'marcelo@mpl.hn' PENDIENTES.md` tiene que devolver solo la línea histórica, marcada como superada.

*6 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task F3.*

### Task F4: Salesforce: copia del certificado JWT y rotación sin cortar el flujo de reclamos

`mediano` · bloqueado por: un acceso · depende de F3

Cierra la otra mitad de H14. El certificado de 10 años generado el 2026-07-08 vive en C:\Users\IT\.mpl-certs\ de una sola máquina Windows, deliberadamente fuera de OneDrive (PENDIENTES.md:190) y por lo tanto sin ninguna copia. Si ese disco muere, los cuatro nodos Salesforce dejan de autenticar y no hay forma de regenerar la credencial sin rehacer la External Client App. Hoy además no hay ningún procedimiento escrito para cambiarlo sin apagar reclamos.

**Files:** `legado-miniportal/RUNBOOK_FASE0.md`, `PENDIENTES.md`, `legado-miniportal/referencias/MPL-Flujo-Reclamo-Gastos-Medicos.json`, `docs/continuidad/salesforce-integracion.md`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: La copia: otra persona distinta del titular la recupera de donde se decidió, corre los dos comandos de openssl y obtiene 'RSA key ok' y la fecha de vencimiento. La rotación: ejecutar el workflow MPL-Flujo-Reclamo-Gastos-Medicos una vez de punta a punta y comprobar en Salesforce que creó un Case nuevo; después, desde el portal, crear un reclamo de prueba y comprobar que `enviarReclamoASalesforce` devuelve `ok: true` con sfId (la pantalla muestra el número de caso). Si alguno de los cuatro nodos quedó con la credencial vieja, ese paso falla y se ve en la ejecución de n8n antes de borrar nada.

*5 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task F4.*

### Task F6: Quinto paso del asistente de offboarding: la cuenta de Google

`mediano` · bloqueado por: nada

Cierra el camino normal de H5. Hoy el asistente termina en 'Resumen' y la cuenta de Google queda viva y con licencia facturándose. Lo verifiqué: STEPS en components/it-manager/offboarding-wizard.tsx:19 es ['Empleado','Equipos','Licencias','Resumen'] y handleConfirm solo llama confirmOffboarding, que solo llama al RPC. Sin este paso, cada baja depende de que alguien se acuerde de abrir otra pantalla.

**Files:** `components/it-manager/offboarding-wizard.tsx`, `lib/it-manager/actions.ts`, `lib/it-manager/google-actions.ts`, `lib/google/permisos.ts`, `components/it-manager/google/formularios.tsx`, `app/portales/it-manager/offboarding/page.tsx`, `lib/google/tenants.ts`

- [ ] **Hecho cuando:** `npx vitest run components/it-manager/offboarding-wizard` en verde con los cuatro casos. A mano, con un empleado de prueba en el tenant real (sirve el mismo de F9): completar una baja como admin y comprobar en admin.google.com que la cuenta quedó suspendida y sin licencia, y en /portales/it-manager/actividad que hay renglones `offboarding`, `google_user_suspend` y `google_license_revoke` para esa persona. Después abrir /portales/it-manager/google y comprobar que esa cuenta YA NO está en 'Cuentas activas de personas que ya salieron' — que es el detector independiente de que esto funcionó.

*7 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task F6.*

### Task F7: Aviso diario de cuentas de Google activas de personas que ya salieron

`mediano` · bloqueado por: nada

Cierra el camino que F6 no puede cubrir: la baja hecha por un técnico sin permiso de Google, el fallo de la API de Google en el momento de la baja, la persona a la que RRHH desactivó por otra vía, y las que ya están acumuladas hoy. `cruzarCuentas` ya calcula exactamente esa lista (activasDeSalidos) y el panel ya la muestra; lo que falta es que empuje. Mientras no empuje, cada cuenta ahí es un acceso vivo de alguien que ya no trabaja y una licencia que se cobra.

**Files:** `app/api/rrhh/avisos-diarios/route.ts`, `vercel.json`, `lib/google/cruce.ts`, `lib/google/tenants.ts`, `lib/google/directorio.ts`, `lib/rrhh/avisos-server.ts`, `lib/it-manager/notificaciones.ts`, `supabase/migrations/20260904000000_rrhh_avisos_enviados.sql`

- [ ] **Hecho cuando:** Local: `npx vitest run lib/it-manager/huerfanas-aviso-server app/api/rrhh/avisos-diarios` en verde con los cuatro casos. Contra el entorno real: invocar el endpoint a mano con `curl -s -H "Authorization: Bearer $CRON_SECRET" https://<dominio>/api/rrhh/avisos-diarios | jq` y comprobar que el JSON trae el bloque nuevo con el conteo de huérfanas. Después, en SQL: `select clave, destinatario, reservado_el, enviado_el from rrhh_avisos_enviados where clave like 'google_huerfana:%' order by reservado_el desc;` tiene que mostrar una fila por cuenta avisada, con enviado_el no nulo. Correr el endpoint una segunda vez el mismo día no agrega filas: ésa es la prueba de que no va a repetir.

> ⚠ **2 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - El paso 1 dice: «Es exactamente lo que hace app/portales/it-manager/google/page.tsx:26-50; se extrae esa lectura a una función compartida en vez de duplicarla». Esa lectura es `db.from('employees')` y `db.from('google_cu…
> - El paso 2 dice que exportar `reservarClave` «es el único cambio que necesita ese archivo». No lo es, y la propia verificación de la tarea lo desmiente. `reservarClave` solo RESERVA (escribe la fila con enviado_el en null…

*6 pasos y 2 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task F7.*

### Task F8: Pantalla de diagnóstico de la configuración de Google, que distingue 'no usa Workspace' de 'falta configurar'

`grande` · bloqueado por: nada

Hoy los dos estados dan el mismo mensaje: tenantDeEmpresa devuelve null y empleadoYTenant lo traduce al SIN_TENANT de google-actions.ts:31, que dice 'Esa empresa no tiene Google Workspace conectado'. Nadie puede saber desde el portal si eso es correcto o es una fila que falta. Lo mismo pasa con las variables en los tres entornos de Vercel, con la delegación de dominio por tenant, con el id de google_calendarios y con licenses.google_sku_id: son cinco configuraciones manuales que solo se descubren mal cuando alguien aprieta un botón y recibe un 403.

**Files:** `lib/it-manager/google-actions.ts`, `lib/google/tenants.ts`, `lib/google/llave.ts`, `lib/google/errores.ts`, `lib/google/directorio.ts`, `lib/rrhh/permisos-guiado/calendario-config-server.ts`, `supabase/migrations/20260821000001_rrhh_catalogos.sql`, `supabase/migrations/20260927000000_google_workspace.sql`, `app/portales/admin/empresas/page.tsx`, `lib/portal-admin/guard.ts`

- [ ] **Hecho cuando:** Correr supabase/migrations/verificar-continuidad-google.sql en el SQL Editor: las cuatro filas dicen OK. `npx vitest run` incluye el módulo nuevo en verde. En el portal, con el super admin: abrir la pantalla y comprobar que las empresas con Workspace salen en verde con su dominio y su conteo de usuarios, y que acctpa.com y aisaasistencias.com salen como 'no usa Workspace' en gris y no como error. Prueba negativa, la que demuestra que sirve: poner a mano `update google_tenants set activo = false where dominio = '<uno real>'`, recargar, comprobar que esa empresa pasa a rojo con el texto de configuración faltante (no al mensaje de 'no tiene Workspace'), y revertir.

*7 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task F8.*

### Task F9: Correr una vez, contra un tenant real, la lista de verificación de Google que nunca se ejecutó

`mediano` · bloqueado por: un acceso

docs/google-workspace-configuracion.md tiene dos listas de verificación (líneas 357 y 389) y las dos dicen en su propio texto que no fueron ejecutadas. Nada en el repositorio llama a un tenant real —todo se prueba con fetch simulado, como la propia sección :359 reconoce—, así que ésta es la única forma de saber si los seis pasos manuales están bien hechos. Además hay un paso que SOLO se puede contestar probando: el :396 pide anotar el código y la razón exactos que devuelve Google al pasarse de puestos comprados, porque de eso dependen las constantes STATUS_SIN_PUESTOS y RAZON_SIN_PUESTOS de lib/google/licencias-escritura.ts, que hoy son una suposición.

**Files:** `docs/google-workspace-configuracion.md`, `lib/google/licencias-escritura.ts`, `lib/google/llave.ts`, `lib/it-manager/google-actions.ts`, `components/it-manager/google/huerfanos-view.tsx`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: El documento queda con las 16 casillas marcadas, cada una con lo observado, y con Fecha / Quién / Commit llenos al pie. Comprobación externa: `grep -c '^\s*- \[ \]' docs/google-workspace-configuracion.md` devuelve 0 en esas dos secciones. Si el paso :396 obligó a corregir las constantes, el diff de lib/google/licencias-escritura.ts es la evidencia de que se corrió de verdad.

> ⚠ **1 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - La verificación externa dice: «`grep -c '^\s*- \[ \]' docs/google-workspace-configuracion.md` devuelve 0 en esas dos secciones». Lo corrí sobre el archivo entero HOY, antes de que nadie haga nada: devuelve 0.

Las dos li…

*6 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task F9.*

### Task Z9: Dejar rastro de lo que hace el super administrador, antes de que sean dos

`mediano` · bloqueado por: código

F2 duplica los super admins por continuidad, y hace bien. Pero el super administrador crea usuarios, reparte roles, asigna empresas y por esa vía ve los salarios de todo el grupo — y hoy no deja ningún rastro. Duplicar sin bitácora duplica también lo que no se puede reconstruir.

**Files:** `lib/auth/`, `app/portales/admin/`

- [ ] **Hecho cuando:** Una alta de usuario de prueba deja una fila legible con actor, acción y fecha.

*2 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task Z9.*

### Task F10: La credencial de Gmail de n8n y el destinatario fijo del aviso de reclamos

`mediano` · bloqueado por: código · *la encontró el escéptico*

Parseando MPL-Flujo-Reclamo-Gastos-Medicos.json aparece un quinto nodo que el plan no menciona en ningún lado: `Send a message1`, de tipo n8n-nodes-base.gmail, con credencial `gmailOAuth2` id AKBhItkGKq3uEoGN, nombre 'Gmail SoporteIT', que manda el correo '🚨 RECLAMO MÉDICO CREADO DESDE PORTAL 🚨' a un destinatario ESCRITO A MANO en el nodo: el correo de una persona del padrón.

Son dos dependencias de una sola persona cada una, en el mismo frente que el plan dice cerrar. La credencial 'Gmail SoporteIT' casi con seguridad es la misma soportetecnico@mpl.hn que F2 identifica como el super admin único: si esa cuenta se pierde, además del portal se cae el aviso de cada reclamo creado. Y si Karen cambia de puesto o sale, los avisos de reclamos entran a un buzón que nadie lee, sin que nada falle ni avise — el flujo sigue en verde.

El inventario de F1 tiene 12 filas y en la (3) enumera lo de n8n: «API key, credencial JWT 'Salesforce JWT account', credencial Header Auth 'Webhook Portal MPL' y los dos workflows». La credencial de Gmail no está. Y el grep de secretos del paso 2 de F5 (`Bearer |api[_-]?key|secret|password|BEGIN PRIVATE KEY`) tampoco levantaría la dirección personal incrustada, porque no es un secreto: es peor, es un destinatario.

**Files:** `legado-miniportal/referencias/MPL-Flujo-Reclamo-Gastos-Medicos.json`, `docs/continuidad/accesos-criticos.md`, `lib/it-manager/notificaciones.ts`

- [ ] **Hecho cuando:** (definir al abrir la tarea)

### Task F11: Terminar en el panel de IT la distinción que F8 abre solo en el panel de admin

`mediano` · bloqueado por: código · *la encontró el escéptico*

El estado_hoy del plan señala, con razón, que la ambigüedad vive en DOS lugares: `empleadoYTenant` → SIN_TENANT (google-actions.ts:31), y `app/portales/it-manager/google/page.tsx:57`, que pasa `sinTenants={tenants.length === 0}` a HuerfanosView. Pero F8 solo arregla uno y medio: crea la pantalla nueva bajo /portales/admin y cambia el texto de SIN_TENANT. El `sinTenants` del panel de huérfanas de IT queda igual.

Queda una pantalla a medias y, peor, una asimetría de audiencia: la pantalla que distingue los dos estados es de super admin (requireSuperAdmin, y con razón, porque muestra admin_subject), mientras que quien va a toparse con el mensaje ambiguo todos los días es el técnico o el admin de IT, que no entra a /portales/admin. El técnico sigue viendo el mismo texto para 'esta empresa no usa Workspace' y 'a esta empresa le falta la fila'.

Es barato una vez que existe la columna: el panel ya lee `tenantsDeEmpresas(empresaIds)` y ya tiene las empresas del ámbito, así que puede comparar contra usa_google_workspace sin una consulta nueva.

**Files:** `app/portales/it-manager/google/page.tsx`, `components/it-manager/google/huerfanos-view.tsx`, `lib/it-manager/google-actions.ts`

- [ ] **Hecho cuando:** (definir al abrir la tarea)

### Task F12: Una pantalla para google_cuentas_esperadas, que es la sexta configuración manual sin puerta

`mediano` · bloqueado por: código · *la encontró el escéptico*

El propio plan lo descubre y lo escribe en sus notas («es una sexta configuración manual sin pantalla, y la de F8 es el lugar natural para darle una»), pero después no lo convierte en ninguna tarea ni en ningún paso de F8. Lo confirmé: `grep -rn google_cuentas_esperadas` sobre todo .ts/.tsx devuelve UNA sola línea, la lectura en app/portales/it-manager/google/page.tsx:36. La tabla existe desde 20260927000000_google_workspace.sql:22, con unique (empresa_id, correo), y solo se puede poblar con un INSERT a mano contra producción.

La consecuencia es concreta y empeora con F7: cada buzón compartido, alias o cuenta de servicio que nadie marcó aparece en la lista `sinEmpleado` del panel para siempre. El plan tiene razón en que eso no bloquea F7 —sinEmpleado no es activasDeSalidos, y el aviso diario solo mira la segunda—, pero sí convierte el panel en una lista con ruido permanente que la gente aprende a ignorar, que es el mismo mecanismo de desgaste que F7 se cuida tanto de evitar con la reserva.

Y es la única de las seis configuraciones manuales que no requiere entrar a la consola de Google ni a Vercel: es una fila en una tabla propia, con ámbito, que cualquier admin de IT podría cargar desde el portal.

**Files:** `app/portales/it-manager/google/page.tsx`, `components/it-manager/google/huerfanos-view.tsx`, `lib/it-manager/google-actions.ts`, `supabase/migrations/20260927000000_google_workspace.sql`, `lib/empresas/tablas.ts`

- [ ] **Hecho cuando:** (definir al abrir la tarea)

---

# Etapa 10 — Producto: lo vacío, lo móvil y el acabado

**Objetivo.** Que el portal deje de prometer lo que no entrega, que Reclamos quede auditable antes de confiarle otro año de datos médicos, y que IT Manager y la analítica de RRHH sean usables en un teléfono. Z7 = el PR que ningún frente ejecuta: auditar urlDescargaAction (lib/reclamos/actions.ts:385 descarga el expediente médico con el UUID de un adjunto, sin comprobar permiso, sin filtrar por reclamo y sin dejar rastro) y poner caducidad a reclamo_busquedas, que guarda identidad hondureña y nombre del titular de cada búsqueda y hoy no caduca nunca.

**Por qué va acá.** Después del PR 2 porque H9 toca lib/empresas/tablas.ts, que el Frente C mueve en los tres PRs, y porque H6 y H7 son trabajo de interfaz que no gana nada por adelantarse. H1, H5 y H11 son cartas y accesos y pueden irse contestando desde el día 1. H2 y G9 son UN SOLO PR: verificado que editan las mismas dos líneas de lib/portales.ts y los mismos tests. Z7 va aquí y no se deja para el spec de H4 porque es el hallazgo más grave que el Frente H encontró —el expediente médico descargable por cualquier rol con una URL firmada de 300 s y cero rastro— y H4 dice explícitamente «no implementarlos en esta tarea», con lo cual el frente podría cerrarse entero con la fuga intacta.

**En paralelo con.** Etapa 8 (solo H1, H5 y H11); Etapa 9

**La etapa se cierra cuando.** `grep -n 'url: "#"' lib/portales.ts` puede seguir devolviendo líneas, pero un test nuevo en lib/portales.test.ts demuestra que ninguna de ellas llega a la portada, y `npx vitest run lib/portales.test.ts lib/auth/acceso.test.ts` está en verde (ese segundo archivo hace readFileSync de los dos layouts que H2 borra y hoy nadie lo nombra). `grep -rn 'overflow-x-auto' components/it-manager | wc -l` da al menos 4 (hoy da 0, verificado) y `grep -n 'flex h-dvh' app/portales/it-manager/layout.tsx` devuelve una línea. `find app/portales/rrhh -name loading.tsx | wc -l` da al menos 18 (hoy 4). En un navegador a 375px se llega a todas las columnas de las cuatro tablas de IT Manager y a las cuatro pestañas de la analítica. Y `grep -n 'logAudit' lib/reclamos/actions.ts` muestra que urlDescargaAction audita.


### Task H1: Expediente de decisión: qué pasa con Pólizas, Órdenes de Trabajo y Portal Cliente

`mediano` · bloqueado por: nada

Cierra la mitad decidible de H12. Hoy el portal muestra dos tarjetas que llevan a un icono de obra, el admin puede asignar siete roles a módulos que no existen, y hay cuatro tablas corriendo en producción que ninguna línea consulta. Nadie puede decidir porque nadie tiene el costo de cada camino escrito en un solo lugar. Si no se hace, la promesa sigue en pantalla y dentro de seis meses alguien vuelve a descubrir lo mismo desde cero.

**Files:** `app/portales/seguros/polizas/page.tsx`, `app/portales/seguros/polizas/layout.tsx`, `app/portales/seguros/polizas/loading.tsx`, `app/portales/seguros/ordenes-trabajo/page.tsx`, `app/portales/seguros/ordenes-trabajo/layout.tsx`, `app/portales/seguros/ordenes-trabajo/loading.tsx`, `lib/polizas/permissions.ts`, `lib/ordenes-trabajo/permissions.ts`, `lib/portales.ts`, `lib/portales.test.ts`, `supabase/migrations/20260707_fase0_reclamos_polizas_ot_portal_cliente.sql`, `docs/superpowers/specs/2026-07-29-agrupar-seguros-design.md`, `docs/superpowers/specs/2026-07-08-portal-reclamos-design.md`, `docs/superpowers/specs/2026-09-04-entrega-reclamos-dev-externo-design.md`, `legado-miniportal/referencias/camposreclamospolizaypolizadetalledelimitado.csv`, `PENDIENTES.md`, `docs/superpowers/specs/2026-11-24-destino-modulos-vacios-design.md (Create)`

- [ ] **Hecho cuando:** El archivo docs/superpowers/specs/2026-11-24-destino-modulos-vacios-design.md existe y `grep -n 'Opción (a)\|Opción (b)\|Opción (c)\|Recomendación\|Fecha:\|Quién:' docs/superpowers/specs/2026-11-24-destino-modulos-vacios-design.md` devuelve al menos una línea por cada uno. El inventario del spec se vuelve a comprobar desde el repo y coincide: `ls lib/polizas lib/ordenes-trabajo` da un archivo por carpeta; `grep -c Construction app/portales/seguros/polizas/page.tsx app/portales/seguros/ordenes-trabajo/page.tsx` da 2 y 2; `grep -rn 'tipo_endoso\|adjuntos_temporales' app/ lib/ components/` sigue dando cero. El resultado de SQL-1 está pegado con fecha y nombre, no en blanco.

> ⚠ **1 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - SQL-1 es una sola sentencia con cinco UNION ALL. En Postgres, si tipo_endoso, usuarios o adjuntos_temporales no existen —que es exactamente el escenario que H3 quiere detectar— la sentencia entera aborta con 42P01 y NO d…

*8 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task H1.*

### Task H2: Aplicar la decisión sobre los módulos vacíos

`chico` · bloqueado por: decisión de MPL · depende de H1

Cierra H12. El expediente no sirve de nada si la decisión no se ejecuta; y las dos ramas baratas (esconder y dar de baja) comparten el mismo PR de código, así que conviene tenerlo escrito de antemano para que el día que MPL responda sea medio día de trabajo y no una semana de recordar el contexto.

**Files:** `lib/portales.ts`, `lib/portales.test.ts`, `app/portales/seguros/polizas/page.tsx`, `app/portales/seguros/polizas/layout.tsx`, `app/portales/seguros/polizas/loading.tsx`, `app/portales/seguros/ordenes-trabajo/page.tsx`, `app/portales/seguros/ordenes-trabajo/layout.tsx`, `app/portales/seguros/ordenes-trabajo/loading.tsx`, `lib/polizas/permissions.ts`, `lib/ordenes-trabajo/permissions.ts`, `app/portales/seguros/page.tsx`, `supabase/migrations/20261124000000_baja_modulos_seguros.sql (Create, solo si el camino es (c))`, `supabase/migrations/verificar-20261124-baja-modulos.sql (Create, solo si el camino es (c))`, `PENDIENTES.md`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: `grep -n "id: \"polizas\"\|id: \"ordenes-trabajo\"" lib/portales.ts` no devuelve nada. `ls app/portales/seguros` devuelve solo error.tsx, page.tsx y reclamos. `ls lib/ | grep -E '^(polizas|ordenes-trabajo)$'` no devuelve nada. `grep -rn "lib/polizas\|lib/ordenes-trabajo\|@/lib/polizas\|@/lib/ordenes-trabajo" app/ lib/ components/` devuelve cero. `npx vitest run lib/portales.test.ts` y `npm run build` pasan en un worktree limpio. Si fue (c): el verificador SQL devuelve 0 filas en user_portal_access y portal_roles para esos dos portal_id y confirma que tipo_endoso, usuarios y adjuntos_temporales ya no existen.

> ⚠ **2 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - Borrar app/portales/seguros/polizas/layout.tsx y .../ordenes-trabajo/layout.tsx rompe lib/auth/acceso.test.ts:229-234, que hace readFileSync de los DOS archivos en un bucle (`for (const modulo of ['reclamos','polizas','o…
> - lib/portales.test.ts ya contiene cuatro aserciones que afirman lo CONTRARIO de lo que H2 quiere: :20-25 ('sigue incluyendo los tres módulos de seguros', con toContain('polizas') y toContain('ordenes-trabajo')), :57-61 (p…

*9 pasos y 2 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task H2.*

### Task G9: La tarjeta 'Nómina' de la portada deja de apuntar a '#'

`chico` · bloqueado por: nada

Punto 6 del encargo, y parte visible de H21/H12. lib/portales.ts:50 tiene `url: '#'` para Nómina (y la línea 58 lo mismo para Inventario). `portalesRaizVisibles()` no filtra por url, así que las dos tarjetas se pintan, prometen un módulo y no llevan a ningún lado. Recomiendo OCULTAR, no borrar: borrar la entrada del array la saca también del admin de usuarios y de roles (app/portales/admin/usuarios/page.tsx:3 y roles/page.tsx:2), y H12 dice que esos roles ya están sembrados en producción — quedarían filas de acceso huérfanas que nadie puede ver ni quitar.

**Files:** `lib/portales.ts`, `components/portal-sidebar.test.tsx`, `app/portales/admin/usuarios/page.tsx`, `app/portales/admin/roles/page.tsx`, `app/portales/page.tsx`

- [ ] **Hecho cuando:** cd /home/user/Portal-AppsMPL && npx vitest run components/portal-sidebar.test.tsx lib/portales.test.ts — esperado PASS con el test nuevo. Y: grep -n "url: \"#\"" lib/portales.ts — las dos líneas pueden seguir ahí, pero el test tiene que demostrar que ninguna de las dos llega a la portada.

> ⚠ **1 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - La tarea rompe dos tests existentes que no están en su lista de **Files** y cuyo `como_se_verifica` declara «esperado PASS». En lib/portales.test.ts: la línea 109-110 afirma `portalesRaizVisibles(new Set(), true).map(p =…

*6 pasos y 2 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task G9.*

### Task H4: Revisión de Reclamos como módulo de datos médicos: diseñarla y correrla

`mediano` · bloqueado por: nada · depende de H3

Cierra la parte de producto de H13. Reclamos es el único módulo de Seguros en producción, guarda identidad hondureña, diagnóstico, póliza y adjuntos médicos de clientes reales, y nadie lo ha revisado nunca con esa lente. Lleva congelado desde agosto y el diseño multiempresa lo dejó fuera a propósito (2026-09-10-multiempresa-design.md:668), así que tampoco pasó por esa pasada. Tres huecos ya están verificados y no van a aparecer solos en ninguna otra revisión.

**Files:** `lib/reclamos/actions.ts`, `lib/reclamos/queries.ts`, `lib/reclamos/guard.ts`, `lib/reclamos/permissions.ts`, `lib/reclamos/audit.ts`, `lib/reclamos/busquedas.ts`, `lib/reclamos/adjuntos-server.ts`, `lib/reclamos/polizas.ts`, `lib/reclamos/sync-sf.ts`, `lib/reclamos/webhook-auth.ts`, `lib/reclamos/copiar-datos.ts`, `components/reclamos/detalle-view.tsx`, `components/reclamos/adjuntos-drop.tsx`, `app/portales/seguros/reclamos/[id]/page.tsx`, `supabase/migrations/20260720000000_reclamos_incremento1.sql`, `supabase/migrations/20260729000000_reclamos_incremento2.sql`, `docs/superpowers/specs/2026-07-08-portal-reclamos-design.md`, `docs/superpowers/specs/2026-09-10-multiempresa-design.md`, `docs/superpowers/specs/2026-11-24-reclamos-datos-medicos-design.md (Create)`

- [ ] **Hecho cuando:** docs/superpowers/specs/2026-11-24-reclamos-datos-medicos-design.md existe, tiene una fila por cada `export async function` de lib/reclamos/actions.ts (son 12; comprobarlo con `grep -c 'export async function' lib/reclamos/actions.ts`) diciendo permiso, datos devueltos y si audita, y una sección de cambios propuestos donde cada uno tiene tamaño. Los tres huecos verificados aparecen con su archivo y su número de línea. La revisión no toca código: `git diff --stat` del PR solo muestra docs/.

*7 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task H4.*

### Task Z7: urlDescargaAction: el expediente médico se descarga con el UUID, sin permiso y sin rastro

`mediano` · bloqueado por: código

Es el hallazgo más grave que encontró el Frente H y es el único que ninguna tarea ejecuta: H4 produce SOLO un spec y lo dice textualmente. Sin esto, el frente se cierra con la fuga intacta.

**Files:** `lib/reclamos/actions.ts:385`, `lib/reclamos/audit.ts`

- [ ] **Hecho cuando:** grep -n 'logAudit' lib/reclamos/actions.ts muestra que urlDescargaAction audita, y un test prueba que un agente de otro reclamo recibe negativa.

*3 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task Z7.*

### Task H5: Verificar que el flujo de n8n sigue vivo y que el export del repo coincide con lo que corre

`mediano` · bloqueado por: un acceso

Cierra la otra mitad de H13. Reclamos no funciona sin n8n: lib/reclamos/polizas.ts y lib/reclamos/sync-sf.ts llaman a webhook.mplasesores.com y ahí termina la visibilidad del repo. Hay un export en el repo, y ya está probado que NO coincide con lo que debería estar corriendo: su nodo Webhook tiene `credentials: None` y `allowedOrigins: "*"`, mientras el spec del 2026-08-06 dice que el flujo lleva credencial Header Auth y una Data Table de dedup. O el flujo que corre no tiene Header Auth, o el export lleva cuatro meses desfasado. Desde el repo no se puede saber cuál, y las dos respuestas importan.

**Files:** `legado-miniportal/referencias/MPL-Flujo-Reclamo-Gastos-Medicos.json`, `legado-miniportal/RUNBOOK_FASE0.md`, `legado-miniportal/scripts-n8n/inspect-workflows.js`, `legado-miniportal/scripts-n8n/inspect-detail.js`, `docs/superpowers/specs/2026-08-06-webhooks-n8n-auth-dedup-design.md`, `docs/superpowers/plans/2026-08-06-webhooks-n8n-auth-dedup.md`, `lib/reclamos/polizas.ts`, `lib/reclamos/sync-sf.ts`, `lib/reclamos/webhook-auth.ts`, `.env.local.example`, `PENDIENTES.md`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: `git log -1 --format=%ci -- 'legado-miniportal/referencias/MPL-Flujo-Reclamo-Gastos-Medicos.json'` devuelve una fecha de 2026-11 y no 2026-07-20. `python3 -c "import json; d=json.load(open('legado-miniportal/referencias/MPL-Flujo-Reclamo-Gastos-Medicos.json')); n=[x for x in d['nodes'] if x['type'].endswith('webhook')][0]; print(n['parameters'].get('authentication'), n.get('credentials'))"` imprime `headerAuth` y una credencial, no `None None`. En PENDIENTES.md hay una línea nueva con la fecha de la última ejecución con éxito del flujo y con el estado de las cuatro variables en Vercel.

*7 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task H5.*

### Task H9: Cerrar el lazo del panel de huérfanas de Google: dar de alta desde la lista y poder marcar una cuenta como esperada

`mediano` · bloqueado por: nada

Dos cosas a medias que se resuelven juntas porque son la misma pantalla. La lista 'Empleados activos sin cuenta' de components/it-manager/google/huerfanos-view.tsx:159 es texto plano sin ningún botón, mientras las otras dos listas del mismo panel sí tienen acción; el spec prometía que desde ahí se dispara el alta. Y `google_cuentas_esperadas` se LEE en app/portales/it-manager/google/page.tsx:36 para quitar falsos positivos del cruce, pero ningún archivo la escribe: la única forma de marcar una cuenta como esperada es un INSERT a mano en el SQL Editor, cosa que nadie va a hacer. El resultado es que el panel acumula ruido y la gente deja de abrirlo.

**Files:** `app/portales/it-manager/google/page.tsx`, `components/it-manager/google/huerfanos-view.tsx`, `lib/google/cruce.ts`, `lib/google/permisos.ts`, `lib/google/directorio.ts`, `lib/empresas/cliente.ts`, `lib/empresas/escritura.ts`, `lib/empresas/tablas.ts`, `lib/empresas/tablas.test.ts`, `supabase/migrations/20260927000000_google_workspace.sql`, `docs/superpowers/specs/2026-09-26-google-workspace-it-manager-design.md`, `docs/superpowers/specs/2026-10-02-google-acciones-y-licencias-design.md`

- [ ] **Hecho cuando:** `grep -n 'sinCuenta' -A 12 components/it-manager/google/huerfanos-view.tsx` muestra un `<button>` o un `<Link>` dentro del `<li>`. `grep -rn "google_cuentas_esperadas" lib/ app/ --include=*.ts --include=*.tsx` devuelve ahora al menos una escritura además de la lectura. `grep -n "db.from('employees')\|db.from('google_cuentas_esperadas')" app/portales/it-manager/google/page.tsx` no devuelve nada, o si devuelve, la exención correspondiente está declarada en lib/empresas/tablas.ts con su conteo. `npx vitest run lib/empresas/tablas.test.ts` pasa.

> ⚠ **1 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - El paso 4 ('si no está en TABLAS_CON_EMPRESA, agregarla') rompe dos cosas que el plan no menciona. Primero: IDENTIDAD_DE_LA_TABLA en lib/empresas/tablas.ts:111 es un `Record<TablaConEmpresa, Identidad>` y el propio comen…

*7 pasos y 2 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task H9.*

### Task H10: Pantalla para la bitácora de receptores de casos

`chico` · bloqueado por: nada

rrhh_caso_receptores_cambios se escribe en cada alta y baja (lib/rrhh/casos/receptores-actions.ts:72) y no la lee nadie. La migración 20261022000000_rrhh_casos.sql:319 incluso le concedió `select` a service_role, así que el permiso está y la lectura nunca se escribió. Es una bitácora de quién puede ver los casos de acoso y maltrato del personal — justo el registro que alguien querría consultar el día que haya una queja sobre quién tuvo acceso — y hoy solo existe por SQL. O se le pone pantalla o se admite por escrito que es una tabla de solo escritura.

**Files:** `lib/rrhh/casos/receptores-actions.ts`, `lib/rrhh/casos/receptores-server.ts`, `components/rrhh/casos/receptores-casos-view.tsx`, `components/rrhh/casos/receptores-casos-view.test.tsx`, `app/portales/rrhh/catalogos/page.tsx`, `lib/empresas/cliente.ts`, `lib/empresas/tablas.ts`, `supabase/migrations/20261022000000_rrhh_casos.sql`, `supabase/migrations/verificar-20261022-casos.sql`, `docs/superpowers/specs/2026-10-21-casos-rrhh-design.md`

- [ ] **Hecho cuando:** `grep -rn "rrhh_caso_receptores_cambios" lib/ app/ components/ --include=*.ts --include=*.tsx | grep -v test` devuelve ahora una lectura además de la escritura de receptores-actions.ts:72. En /portales/rrhh/catalogos, entrando como super admin, se ve la bitácora con las filas que haya; entrando con otro rol, no se ve. `npx vitest run components/rrhh/casos/receptores-casos-view.test.tsx lib/empresas/tablas.test.ts` pasa.

*6 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task H10.*

### Task H6: IT Manager usable a 375px, con el patrón que RRHH ya tiene probado

`grande` · bloqueado por: nada

Cierra la mitad grande de H23. A 375px el menú lateral de 220px se come el 59% de la pantalla y no se puede ocultar, porque components/it-manager/sidebar.tsx monta PortalSidebar sin el envoltorio `hidden md:flex` que RRHH sí tiene (components/rrhh/sidebar.tsx:95). El layout usa `flex h-screen` (línea 56) en vez de `h-dvh`, así que en un navegador móvil con la barra de direcciones visible se pierde el alto real. Y las cuatro tablas del módulo viven dentro de contenedores `overflow-hidden` sin ningún `overflow-x-auto`: las columnas que no caben no se ven y no hay forma de llegar a ellas. No es que se vea feo: hay datos inalcanzables.

**Files:** `app/portales/it-manager/layout.tsx`, `components/it-manager/sidebar.tsx`, `components/portal-sidebar.tsx`, `components/rrhh/sidebar.tsx`, `components/rrhh/barra-inferior.tsx`, `components/rrhh/mis-vacaciones-view.tsx`, `components/it-manager/employees-view.tsx`, `components/it-manager/assets-view.tsx`, `components/it-manager/licenses-view.tsx`, `components/it-manager/costs-view.tsx`, `components/it-manager/activity-view.tsx`, `components/ui/button.tsx`, `app/portales/it-manager/page.tsx`, `app/portales/it-manager/employees/page.tsx`, `app/portales/it-manager/assets/page.tsx`, `app/portales/it-manager/licenses/page.tsx`, `app/portales/it-manager/costs/page.tsx`, `app/portales/it-manager/tickets/page.tsx`, `app/portales/it-manager/onboarding/page.tsx`, `app/portales/it-manager/offboarding/page.tsx`, `app/portales/it-manager/renewals/page.tsx`, `app/portales/it-manager/actividad/page.tsx`, `app/portales/it-manager/google/page.tsx`, `docs/superpowers/plans/2026-10-16-movil-buscador-campana.md`, `components/it-manager/barra-inferior.tsx (Create)`, `lib/ui/movil-it-manager.test.ts (Create)`

- [ ] **Hecho cuando:** `grep -n 'flex h-screen' app/portales/it-manager/layout.tsx` no devuelve nada y `grep -n 'flex h-dvh' app/portales/it-manager/layout.tsx` sí. `grep -n 'hidden md:flex' components/it-manager/sidebar.tsx` devuelve una línea. `grep -rn 'overflow-x-auto' components/it-manager | wc -l` devuelve al menos 4 (hoy devuelve 0). `grep -rn '\"p-6\"' app/portales/it-manager/*/page.tsx app/portales/it-manager/page.tsx | wc -l` devuelve 0. `git diff main -- components/portal-sidebar.tsx` sale vacío. `npx vitest run lib/ui/movil-it-manager.test.ts` pasa, y cada aserción se puso roja al revertir su cambio. En el navegador a 375px: se llega a todas las columnas de las cuatro tablas y el menú no ocupa la pantalla.

*10 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task H6.*

### Task H7: La analítica de RRHH en el celular: la primera pantalla de admin_rrhh y analista_rrhh

`mediano` · bloqueado por: nada

Cierra la otra mitad de H23, y es más urgente de lo que parecía. lib/rrhh/portada.ts `portadaDe()` manda a `/portales/rrhh/analitica` a quien tiene permiso de analítica, y components/rrhh/sidebar.tsx:101 pasa ese mismo valor como `inicioHref` de la barra inferior del celular: admin_rrhh y analista_rrhh aterrizan ahí al entrar y cada vez que tocan 'Inicio' en el teléfono. Esa pantalla nunca entró al paquete móvil: `p-6` fijo en components/rrhh/analitica/analitica-view.tsx:209, `px-6` fijo en la página, y una fila de cuatro pestañas de nombre largo ('Plantilla y movimiento', 'Ausentismo', 'Vacaciones y saldos', 'Contratos y desempeño') en un `flex gap-1` sin `overflow-x-auto` (línea 241). O sea: el portal hizo el trabajo móvil y dejó fuera justo la pantalla donde caen los dos roles que más lo usan.

**Files:** `app/portales/rrhh/analitica/page.tsx`, `components/rrhh/analitica/analitica-view.tsx`, `components/rrhh/analitica/analitica-view.test.tsx`, `components/rrhh/analitica/lista-detalle.tsx`, `lib/pestanas.ts`, `lib/rrhh/portada.ts`, `components/rrhh/sidebar.tsx`, `components/rrhh/mis-vacaciones-view.tsx`, `components/ui/button.tsx`, `docs/superpowers/plans/2026-10-16-movil-buscador-campana.md`

- [ ] **Hecho cuando:** `grep -n 'overflow-x-auto' components/rrhh/analitica/analitica-view.tsx` devuelve la línea del tablist. `grep -n 'p-4 md:p-6' components/rrhh/analitica/analitica-view.tsx` devuelve una línea y `grep -n '\"p-6 space-y-5\"'` no devuelve nada. `grep -n 'px-4 md:px-6' app/portales/rrhh/analitica/page.tsx` devuelve dos líneas. `npx vitest run components/rrhh/analitica/analitica-view.test.tsx` pasa con el test nuevo, y ese test se puso rojo al quitar la clase a mano. En un navegador a 375px se puede llegar a las cuatro pestañas y leer las cifras de las cuatro.

*8 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task H7.*

### Task H8: Carga, error y vacío: lo que el paquete A no alcanzó

`mediano` · bloqueado por: nada

Es el acabado que quedó a medias y que nadie va a retomar si no está escrito. RRHH tiene 31 páginas y 4 loading.tsx, así que 27 pantallas se quedan en blanco mientras el servidor trabaja, y un solo error.tsx para todo el portal. Soporte no tiene ninguno de los dos, y app/portales/soporte/mis-tickets/page.tsx sí es un server component que espera por la base. Admin tiene loading pero no error. Y components/portal-admin/roles-view.tsx:383 todavía pinta a mano un bloque vacío que EstadoVacio ya resuelve. Todo esto es barato y se nota en cada uso.

**Files:** `app/portales/rrhh/loading.tsx`, `app/portales/rrhh/error.tsx`, `app/portales/rrhh/analitica/loading.tsx`, `app/portales/rrhh/inicio/loading.tsx`, `app/portales/rrhh/colaboradores/[id]/loading.tsx`, `app/portales/soporte/page.tsx`, `app/portales/soporte/mis-tickets/page.tsx`, `app/portales/admin/loading.tsx`, `components/ui/esqueleto-pagina.tsx`, `components/ui/error-de-seccion.tsx`, `components/ui/estado-vacio.tsx`, `components/portal-admin/roles-view.tsx`, `lib/ui/loading-sin-layouts-anidados.test.ts`, `docs/superpowers/plans/2026-10-10-acabado-ux-paquete-a.md`, `app/portales/soporte/loading.tsx (Create)`, `app/portales/soporte/error.tsx (Create)`, `app/portales/admin/error.tsx (Create)`

- [ ] **Hecho cuando:** `find app/portales/rrhh -name loading.tsx | wc -l` devuelve al menos 18 (hoy 4). `ls app/portales/soporte` incluye loading.tsx y error.tsx; `ls app/portales/admin` incluye error.tsx. `grep -n 'EstadoVacio' components/portal-admin/roles-view.tsx` devuelve el import y el uso, y `grep -n 'No hay roles definidos' components/portal-admin/roles-view.tsx` ya no aparece dentro de un `<p>` suelto. `npx vitest run lib/ui/loading-sin-layouts-anidados.test.ts` pasa. `npm run build` pasa en un worktree limpio.

*7 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task H8.*

### Task H11: Pulse: decidir y construir el canal de invitación

`chico` · bloqueado por: decisión de MPL

Pulse está construido y nadie se entera de que hay una ronda abierta. docs/superpowers/specs/2026-10-11-pulse-design.md:59 lo dice sin rodeos: 'Sin correo en esta versión (Resend aún no está configurado): el aviso es solo el pendiente en Inicio'. Resend ya se usa en el resto del portal (lib/correo.ts), así que el motivo técnico desapareció, pero la pregunta 6 del brainstorm de octubre (docs/superpowers/specs/2026-10-10-rrhh-peopleforce-brainstorm.md:104 — '¿Pulse se envía por correo, por Slack o por ambos?') sigue sin responder. Una encuesta de clima a la que nadie es invitado tiene una tasa de respuesta que no mide nada, y con el umbral mínimo por segmento que el diseño exige, directamente no da resultados.

**Files:** `lib/rrhh/pulse/pulse-server.ts`, `lib/rrhh/pulse/admin-server.ts`, `lib/rrhh/pulse/pulse-actions.ts`, `lib/rrhh/notificaciones.ts`, `lib/rrhh/notificaciones-server.ts`, `lib/correo.ts`, `app/api/rrhh/avisos-diarios/route.ts`, `components/rrhh/pulse/rondas-view.tsx`, `docs/superpowers/specs/2026-10-11-pulse-design.md`, `docs/superpowers/specs/2026-10-10-rrhh-peopleforce-brainstorm.md`, `supabase/migrations/20261012000000_rrhh_pulse.sql`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: La respuesta de MPL está escrita con fecha en docs/superpowers/specs/2026-10-11-pulse-design.md. Si fue correo: `grep -rn 'pulse' lib/rrhh/notificaciones.ts lib/rrhh/notificaciones-server.ts` devuelve el tipo de aviso nuevo, `grep -n 'pulse\|Pulse' app/api/rrhh/avisos-diarios/route.ts` devuelve el paso nuevo, y los tests de notificaciones pasan con los dos casos añadidos. Una ronda abierta en el entorno de pruebas genera una fila en rrhh_notificaciones por persona del padrón y un solo correo por persona.

*6 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task H11.*

### Task Z10: Política de retención de datos personales en producción

`mediano` · bloqueado por: decisión de MPL

El Frente A se detiene exactamente donde empieza la base de datos. En producción siguen, sin fecha de caducidad y sin tarea: el expediente completo de cada persona que ya salió (employees solo pasa a status inactive), los diagnósticos y adjuntos médicos de los reclamos, y las búsquedas con identidad. El único purgado del repo es el de notificaciones.

**Files:** `PENDIENTES.md`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: La política está escrita con plazos por tipo de dato, y existe al menos un purgado programado además del de notificaciones.

*3 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task Z10.*

### Task H12: El reverso de SQL-2: cómo se vuelve atrás si el drop fue un error

`mediano` · bloqueado por: código · *la encontró el escéptico*

El plan tiene verificador para SQL-2 pero ningún camino de vuelta, y SQL-2 hace `drop table if exists usuarios` sobre un nombre genérico del esquema public. El propio plan avisa de que hay que 'confirmar que no la usa ningún otro sistema conectado a la misma base' — pero si esa confirmación falla después del drop, no hay script que la recree. La convención del repo es que el SQL lo corre una persona a mano, antes del merge: un error ahí no se revierte con un git revert.

**Files:** `supabase/migrations/20261124000000_baja_modulos_seguros.sql`, `supabase/migrations/verificar-20261124-baja-modulos.sql`, `PENDIENTES.md`

- [ ] **Hecho cuando:** (definir al abrir la tarea)

### Task H13: Decidir también qué pasa con `nomina` e `inventario`, las otras dos tarjetas muertas

`mediano` · bloqueado por: código · *la encontró el escéptico*

El propio estado_hoy del plan dice que el catálogo tiene cinco entradas que no llevan a ninguna parte, no tres, y que `nomina` e `inventario` tienen url '#' en lib/portales.ts. Pero las tareas solo tratan dos. El objetivo declarado del frente es 'que el portal deje de prometer lo que no entrega', y H2 deja en pantalla dos tarjetas que tampoco entregan nada. Además hay un plan de nómina ya escrito (docs/superpowers/plans/2026-09-18-nomina-1-catalogo-y-motor.md) y tablas de conceptos ya en TABLAS_CON_EMPRESA, así que nómina NO está en la misma situación que pólizas y hay que decirlo por escrito en vez de dejarlo implícito.

**Files:** `lib/portales.ts`, `lib/portales.test.ts`, `docs/superpowers/plans/2026-09-18-nomina-1-catalogo-y-motor.md`, `docs/superpowers/specs/2026-11-24-destino-modulos-vacios-design.md`

- [ ] **Hecho cuando:** (definir al abrir la tarea)

### Task H14: El PR que arregla urlDescargaAction: auditar la descarga de adjuntos médicos

`mediano` · bloqueado por: código · *la encontró el escéptico*

H4 produce un spec y dice expresamente 'No implementarlos en esta tarea'. H3 confirma si existe la tabla. Nadie arregla el hallazgo. El resultado es que el frente puede cerrarse entero con el expediente médico siguiendo descargable por cualquier rol del módulo, con una URL firmada de 300 s y sin una sola fila de rastro — que es el hallazgo más grave que el propio plan encontró. Las decisiones_abiertas lo recomiendan ('Primero el rastro, después el permiso') pero ninguna tarea lo ejecuta, así que no tiene dueño ni tamaño ni verificación.

**Files:** `lib/reclamos/actions.ts`, `lib/reclamos/audit.ts`, `lib/reclamos/guard.ts`, `lib/reclamos/permissions.ts`

- [ ] **Hecho cuando:** (definir al abrir la tarea)

### Task H15: La purga de reclamo_busquedas: tarea, no solo recomendación

`mediano` · bloqueado por: código · *la encontró el escéptico*

Es el único dato personal del frente sin caducidad (identidad hondureña y nombre del titular de cada búsqueda) y aparece como hallazgo en H4 y como recomendación en decisiones_abiertas ('purga automática a los 90 días, por el cron que ya existe'), pero no es tarea de nadie. Y el cron que la recomendación nombra es app/api/rrhh/avisos-diarios/route.ts, que es de RRHH y recorre empresas; reclamo_busquedas no es tabla de tenant y Reclamos está fuera del diseño multiempresa, así que engancharla ahí no es trivial. O se hace tarea con su migración y su verificador, o la recomendación es humo.

**Files:** `lib/reclamos/busquedas.ts`, `app/api/rrhh/avisos-diarios/route.ts`, `supabase/migrations/20260729000000_reclamos_incremento2.sql`

- [ ] **Hecho cuando:** (definir al abrir la tarea)

### Task H16: Partir H6 en los dos PRs que el propio plan dice que hacen falta

`mediano` · bloqueado por: código · *la encontró el escéptico*

H6 es la única tarea 'grande' y sus notas dicen 'conviene partirla en al menos dos PRs: menú y layout primero, tablas después', pero la tarea sigue siendo una sola, con un único como_se_verifica que mezcla las cinco comprobaciones. Si se parte de verdad, el primer PR no puede pasar el check `grep -rn 'overflow-x-auto' components/it-manager | wc -l` devuelve al menos 4, que es del segundo. Tal como está, el plan obliga a cerrar los dos a la vez o a dejar un criterio de cierre que no se cumple.

**Files:** `app/portales/it-manager/layout.tsx`, `components/it-manager/sidebar.tsx`, `components/it-manager/barra-inferior.tsx`, `components/it-manager/employees-view.tsx`, `components/it-manager/assets-view.tsx`, `lib/ui/movil-it-manager.test.ts`

- [ ] **Hecho cuando:** (definir al abrir la tarea)

---

# Etapa 11 — Nómina: cuando lleguen los datos

**Objetivo.** Que la nómina deje de ser un motor sin consumidor: el catálogo editable, las ocho tablas del Plan 2 en tres PRs, la pantalla de parámetros capaz de expresar porcentajes y lempiras, y la plantilla de contrato produciendo contratos.

**Por qué va acá.** Última porque es la única etapa cuyo valor depende por completo de datos que solo MPL puede dar —las tasas de IHSS, RAP, INFOP y los tramos del ISR; los tres parámetros de incapacidad; el cuerpo de la plantilla de contrato; los cinco formatos externos; las cuatro preguntas del §14— y esas cartas salieron el día 1. Pero NO está parada: G7 (que la pantalla de parámetros admita porcentaje y lempiras) y G8 (la forma de maternidad) son código puro y son lo que vuelve RECIBIBLE la respuesta cuando llegue; sin ellas, el dato llega y no tiene dónde entrar que no sea el SQL Editor. G4 tampoco está parada: es el único PR de nómina que se mergea sin pasar por el SQL Editor. Lo que sí espera a la etapa 8 es G5: necesita leer rrhh_contratos, que entra en TABLAS_CON_EMPRESA con C-A1/C-A2. Y G5 espera además la respuesta a la pregunta 3 del §14, porque renumerar planillas ya emitidas no se hace.

**En paralelo con.** Etapa 10 (solo G7, G8, G4 y G14)

**La etapa se cierra cuando.** La prueba que de verdad cuenta: dos períodos calculados por el motor y comparados línea por línea contra el Excel del contador, con diferencia cero. Antes de eso: `select nombre, length(cuerpo), activo from rrhh_plantillas_contrato` da largo > 0 y una vista previa real no reporta marcadores faltantes; `select clave, valor, unidad, fuente from rrhh_parametros_legales where clave like 'incapacidad.%' and vigente_hasta is null` no tiene ninguna fila con valor no nulo y fuente vacía; `grep -n -A 25 'Preguntas abiertas' docs/superpowers/specs/2026-09-18-nomina-design.md` muestra las cuatro con respuesta, fecha y quién; y la tarjeta Nómina de la portada lleva a una pantalla que existe.


### Task G7: La pantalla de parámetros legales admite porcentaje y lempiras, y deja de mirar solo `incapacidad.%`

`mediano` · bloqueado por: nada

El punto 5 del encargo, pero el encargo subestima el trabajo: no alcanza con agregar dos unidades. Comprobé que la pantalla se alimenta de `getParametrosIncapacidad()` (lib/rrhh/incapacidades-server.ts:135-143), que filtra `.like('clave','incapacidad.%')` — o sea que un parámetro de nómina con cualquier otra clave no aparecería aunque la unidad exista. Y que `planDeCarga` (lib/rrhh/parametros.ts:112-120) exige `Number.isInteger` y tope 365 para TODA unidad, lo que vuelve imposible cargar una tasa de 0.025 o un techo en lempiras. Sin esto, cuando el contador entregue las tasas (G12) no hay dónde ponerlas que no sea el SQL Editor.

**Files:** `lib/rrhh/parametros.ts`, `lib/rrhh/parametros.test.ts`, `lib/rrhh/parametros-actions.ts`, `lib/rrhh/parametros-actions.test.ts`, `components/rrhh/parametros-legales-view.tsx`, `lib/rrhh/incapacidades-server.ts`, `app/portales/rrhh/catalogos/page.tsx`, `lib/rrhh/incapacidades.ts`

- [ ] **Hecho cuando:** cd /home/user/Portal-AppsMPL && npx vitest run lib/rrhh/parametros.test.ts lib/rrhh/parametros-actions.test.ts lib/rrhh/incapacidades.test.ts — esperado PASS, con tests nuevos que cubran: una tasa 0.025 aceptada con unidad porcentaje, un 25 RECHAZADO con unidad porcentaje, y un intento de poner porcentaje en una clave `.dias_patrono` rechazado. Y: grep -n "like('clave'" lib/rrhh/incapacidades-server.ts — esperado: la lectura de la pantalla ya no pasa por ahí.

> ⚠ **1 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - El `grep -n "like('clave'" lib/rrhh/incapacidades-server.ts — esperado: la lectura de la pantalla ya no pasa por ahí` no puede probar lo que dice. El paso 4 de la propia tarea ordena CONSERVAR `getParametrosIncapacidad()…

*6 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task G7.*

### Task G8: La clave que maternidad necesita: el modelo de complemento, sin inventar un solo número

`mediano` · bloqueado por: nada · depende de G7

Cierra la mitad de código de H22. PENDIENTES.md:1266-1273 lo dice con todas las letras: un 0 en `incapacidad.maternidad.dias_patrono` NO significa 'no hay espera', el sistema lo lee como 'el patrono no debe nada' y APAGA el aviso, que es lo contrario de la realidad. Y PENDIENTES.md:1289-1294 agrega que la regla correcta es «patrono = salario real del período menos el subsidio efectivamente otorgado», que ninguna clave de días puede expresar. Mientras la forma no exista, el dato no se puede cargar aunque el contador lo entregue: esta tarea es la que vuelve recibible la respuesta de G11.

**Files:** `lib/rrhh/incapacidades.ts`, `lib/rrhh/incapacidades.test.ts`, `lib/rrhh/incapacidades-server.ts`, `lib/rrhh/incapacidades-actions.ts`, `supabase/migrations/20261122000000_rrhh_parametros_maternidad.sql`, `components/rrhh/parametros-legales-view.tsx`, `PENDIENTES.md`

- [ ] **Hecho cuando:** cd /home/user/Portal-AppsMPL && npx vitest run lib/rrhh/incapacidades.test.ts lib/rrhh/incapacidades-actions.test.ts — esperado PASS con los tests nuevos. Mutación deliberada: cargar 0 en incapacidad.maternidad.dias_patrono en un fixture y comprobar que el reparto NO devuelve ok:true con patrono=0 sino un motivo explicado. Y: grep -n 'maternidad' lib/rrhh/incapacidades.ts — esperado: la forma nueva nombrada y comentada, no un `if (tipo === 'maternidad') return 0`.

*7 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task G8.*

### Task G4: Plan 2, PR A — el catálogo de conceptos se ve y se edita (sin tablas nuevas)

`grande` · bloqueado por: nada · depende de G1

Cierra la primera mitad de H21: hoy el motor no tiene UNA SOLA lectura, y las cuatro tablas del catálogo están vacías sin forma de llenarlas que no sea el SQL Editor. Este PR es el corte natural porque NO NECESITA NINGUNA MIGRACIÓN: las cuatro tablas ya existen y ya están en TABLAS_CON_EMPRESA (lib/empresas/tablas.ts:63-66). Es el primer PR de nómina que produce algo que alguien puede abrir, y es el que hace cargable lo que el contador entregue en G12 — sin él, las tasas reales no tienen dónde entrar.

**Files:** `lib/rrhh/planilla/catalogo-server.ts`, `lib/rrhh/planilla/catalogo-actions.ts`, `lib/rrhh/planilla/catalogo.ts`, `lib/rrhh/planilla/catalogo.test.ts`, `lib/rrhh/planilla/catalogo-ambito.test.ts`, `app/portales/rrhh/planilla/conceptos/page.tsx`, `components/rrhh/planilla/conceptos-view.tsx`, `lib/rrhh/planilla/tipos.ts`, `lib/empresas/cliente.ts`, `lib/empresas/escritura.ts`, `lib/empresas/tablas.test.ts`, `lib/rrhh/permissions.ts`, `lib/rrhh/guard.ts`

- [ ] **Hecho cuando:** cd /home/user/Portal-AppsMPL && npx vitest run lib/empresas/tablas.test.ts lib/rrhh/planilla — esperado: PASS, incluidos los 105 tests del motor sin cambios. Y: grep -rn "from('rrhh_concepto" lib/rrhh/planilla/ — esperado: cero resultados (todo pasa por clienteConAmbito). Y en la pantalla: abrir /portales/rrhh/planilla/conceptos con un usuario admin_rrhh de una empresa y comprobar que no lista un concepto creado en otra empresa.

*8 pasos y 2 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task G4.*

### Task G14: Las cuatro preguntas abiertas del §14 — decisiones de MPL, no de quien programa

`chico` · bloqueado por: decisión de MPL

El §14 del diseño dejó cuatro preguntas sin responder y cada una define un parámetro o una estructura que se cablea mal si alguien decide por su cuenta. Dos de ellas (la cuota impagable y la numeración) bloquean tareas concretas de este frente: G6 y G5. Las cuatro son decisiones de negocio con consecuencias en dinero o en auditoría, y ninguna se puede deducir del código.

**Files:** `docs/superpowers/specs/2026-09-18-nomina-design.md`, `lib/rrhh/planilla/prestamos.ts`, `lib/rrhh/planilla/corrida-server.ts`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: grep -n -A3 'Preguntas abiertas' /home/user/Portal-AppsMPL/docs/superpowers/specs/2026-09-18-nomina-design.md — esperado: las cuatro con su respuesta, su fecha y quién la dio, en lugar de los cuatro signos de pregunta que tienen hoy (líneas 291-302).

*5 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task G14.*

### Task G5: Plan 2, PR B — las cuatro tablas de la corrida y el motor conectado, con la máquina de estados

`grande` · bloqueado por: nada · depende de G4

Es la segunda mitad de H21: que el motor calcule algo y lo guarde. El corte está acá porque estas cuatro tablas (rrhh_grupos_pago, rrhh_planillas, rrhh_planilla_lineas, rrhh_planilla_linea_conceptos) son las que necesitan los dos cierres y el snapshot, y son independientes de las entradas variables (novedades, préstamos, marcajes), que pueden llegar después sin cambiar nada de lo que este PR escribe.

**Files:** `supabase/migrations/20261128000000_nomina_corrida.sql`, `supabase/migrations/verificar-20261128-nomina-corrida.sql`, `lib/empresas/tablas.ts`, `lib/rrhh/planilla/corrida-server.ts`, `lib/rrhh/planilla/corrida-actions.ts`, `lib/rrhh/planilla/estados.ts`, `lib/rrhh/planilla/estados.test.ts`, `lib/rrhh/planilla/corrida-ambito.test.ts`, `app/portales/rrhh/planilla/page.tsx`, `components/rrhh/planilla/corrida-view.tsx`, `lib/rrhh/planilla/motor/index.ts`, `lib/rrhh/estados-solicitud.ts`

- [ ] **Hecho cuando:** cd /home/user/Portal-AppsMPL && npx vitest run lib/rrhh/planilla lib/empresas — esperado PASS, incluido el guardián de G2 sobre la migración nueva. En Docker: las tres corridas sin FALLA más el verificador. Y la prueba que importa: crear una planilla en borrador, calcularla y cerrarla, después intentar recalcularla — tiene que rechazarse nombrando el estado, no reescribir el snapshot.

*8 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task G5.*

### Task G6: Plan 2, PR C — las entradas variables: novedades, préstamos con amortización y marcajes

`grande` · bloqueado por: nada · depende de G5

Completa H21. Son las cuatro tablas restantes (rrhh_novedades, rrhh_prestamos, rrhh_prestamo_cuotas, rrhh_marcajes) y la grilla de captura. Van en un PR aparte porque dependen de decisiones de MPL que todavía no llegaron (la política de cuota impagable, §14.1 del diseño), y porque la planilla puede correr sin ellas: un período con solo sueldo y deducciones de ley ya es una corrida válida contra la cual comparar el Excel.

**Files:** `supabase/migrations/20261205000000_nomina_entradas.sql`, `supabase/migrations/verificar-20261205-nomina-entradas.sql`, `lib/empresas/tablas.ts`, `lib/rrhh/planilla/novedades-server.ts`, `lib/rrhh/planilla/novedades-actions.ts`, `lib/rrhh/planilla/prestamos.ts`, `lib/rrhh/planilla/prestamos.test.ts`, `lib/rrhh/planilla/marcajes.ts`, `lib/rrhh/planilla/marcajes.test.ts`, `components/rrhh/planilla/novedades-grilla.tsx`, `app/portales/rrhh/planilla/comparacion/page.tsx`, `docs/superpowers/specs/2026-09-18-nomina-design.md`

- [ ] **Hecho cuando:** cd /home/user/Portal-AppsMPL && npx vitest run lib/rrhh/planilla lib/empresas — esperado PASS. Prueba de idempotencia de marcajes: importar el mismo archivo dos veces y comprobar con una consulta que la cantidad de filas de rrhh_marcajes no cambió. Prueba de amortización: un préstamo de monto y cuotas conocidos cuyo plan sume exactamente el capital, verificado en prestamos.test.ts sin base de datos.

*6 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task G6.*

### Task G10: El cuerpo de la plantilla de contrato — pedírselo a MPL y cargarlo

`chico` · bloqueado por: dato de MPL

Es la mitad más cara de H22: dos meses y medio de código terminado (migración, resolución de marcadores, firma, hash, congelado, pantalla de carga, panel del colaborador) que no produce NADA porque la plantilla está sembrada vacía (20260908000000_rrhh_contratos_documento.sql:52-56). No falta una línea de código: falta un texto. Hasta que llegue, el portal no emite ni manda a firmar un solo contrato.

**Files:** `components/rrhh/plantilla-contrato-view.tsx`, `lib/rrhh/contrato-documento.ts`, `lib/rrhh/contratos-documento-actions.ts`, `app/portales/rrhh/catalogos/page.tsx`, `supabase/migrations/20260908000000_rrhh_contratos_documento.sql`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: En el portal: Catálogos → plantilla, y que el contador de caracteres del cuerpo deje de ser 0. Contra la base: select nombre, length(cuerpo) as largo, activo from rrhh_plantillas_contrato; — esperado: largo > 0 (la propia migración, en su línea 158, propone esa consulta). Y la prueba que importa: generar la vista previa de un contrato real y que no reporte marcadores faltantes.

*5 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task G10.*

### Task G11: Los tres parámetros de incapacidad — las preguntas al contador y al IHSS por escrito

`chico` · bloqueado por: dato de MPL · depende de G8

La otra mitad de H22. Los tres siguen en null y ESO ES CORRECTO: PENDIENTES.md:1223-1240 documenta que se investigaron por tres ángulos y las siete afirmaciones que aparecieron fueron las siete refutadas, porque el entorno de investigación no pudo abrir un solo documento normativo (tsc.gob.hn, ihss.hn, trabajo.gob.hn denegados). Mientras sigan en null, `repartir()` devuelve 'sin_parametro' y la pantalla avisa en vez de calcular: el sistema está siendo honesto. Lo que falta es el dato, y no se puede deducir.

**Files:** `PENDIENTES.md`, `supabase/migrations/20260903000000_rrhh_parametros_incapacidad_nota.sql`, `lib/rrhh/incapacidades.ts`, `components/rrhh/parametros-legales-view.tsx`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: En el portal, Catálogos → Parámetros legales: las filas de enfermedad y riesgo profesional dejan de decir 'Falta confirmarlo con el contador' y muestran el valor con su norma. Contra la base: select clave, valor, unidad, fuente from rrhh_parametros_legales where clave like 'incapacidad.%' and vigente_hasta is null; — esperado: fuente no vacía en toda fila con valor no nulo. Y: registrar una incapacidad de enfermedad de prueba y ver que el reparto deja de decir 'sin_parametro'.

*4 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task G11.*

### Task G12: Las tasas reales — IHSS por régimen con su techo, RAP, INFOP y los tramos del ISR del año

`chico` · bloqueado por: dato de MPL · depende de G4

Es la dependencia §13.5 del diseño, y sin ella el motor existe pero no puede calcular una planilla real. AVISO CENTRAL DE ESTA TAREA: las tasas que aparecen en lib/rrhh/planilla/motor/casos-ley.test.ts NO SON LAS DE LA LEY HONDUREÑA y el propio archivo lo advierte en sus líneas 9-10 ('Las tasas son de PRUEBA — las reales las carga el contador en el catálogo'). Los valores 0.025, techo 11000 y RAP 0.015 que se leen ahí son ejemplos para que los casos se puedan calcular a mano. NADIE debe copiarlos al catálogo: ni a la migración de siembra, ni a la pantalla, ni a un fixture que después alguien promueva.

**Files:** `lib/rrhh/planilla/motor/casos-ley.test.ts`, `lib/rrhh/planilla/tipos.ts`, `supabase/migrations/20260918000000_nomina_catalogo_conceptos.sql`, `docs/superpowers/specs/2026-09-18-nomina-design.md`, `lib/rrhh/planilla/catalogo-actions.ts`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: select clave, tipo_formula, parametros, vigente_desde from rrhh_conceptos where empresa_id = <MPL> and vigente_hasta is null order by orden; — esperado: cada concepto con sus parámetros cargados y ninguno con el jsonb vacío. Y la verificación que de verdad cuenta: la pantalla de comparación contra el Excel de G6, con dos períodos cerrados y diferencia cero línea por línea.

*5 pasos y 0 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task G12.*

### Task G13: Los cinco formatos externos del §13 — banco, gobierno, contabilidad y reloj

`mediano` · bloqueado por: dato de MPL

Es lo que separa al Plan 3 de poder empezar. docs/superpowers/specs/2026-09-18-nomina-formatos-provisionales.md existe precisamente para desbloquear la construcción con formatos INVENTADOS, y abre con la advertencia en mayúsculas de que un archivo generado con ellos no se le manda al banco ni a una institución. El diseño del repo ya hizo lo correcto —una función pura por formato, con su VERSION_FORMATO— así que reemplazar cada uno cuesta una función y su test. Lo que falta es el papel.

**Files:** `docs/superpowers/specs/2026-09-18-nomina-formatos-provisionales.md`, `docs/superpowers/specs/2026-09-18-nomina-design.md`, `supabase/migrations/20260822000000_rrhh_expediente.sql`

- [ ] **Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
  <br>Se cierra cuando: Para cada formato recibido, un test de FORMA (no de valores de ley) que falle si el ancho de un campo no es el declarado o si los totales del encabezado no cuadran con el detalle: npx vitest run lib/rrhh/planilla/archivos. Y una prueba de aceptación externa: que el banco acepte un archivo de prueba antes de usarlo en una dispersión real.

> ⚠ **1 corrección(es) que rompen la tarea si se ignoran** — leer el detalle antes de empezar:
> - `npx vitest run lib/rrhh/planilla/archivos` apunta a un directorio que no existe (lib/rrhh/planilla/ contiene sólo motor/, tipos.ts y tipos.test.ts) y que ninguna tarea de este frente crea: los **Files** de G13 son dos d…

*4 pasos y 1 corrección(es) en el detalle → `2026-11-20-plan-maestro-detalle.md`, Task G13.*

### Task G15: La columna y el formulario donde se captura el subsidio que el IHSS efectivamente otorgó

`mediano` · bloqueado por: código · *la encontró el escéptico*

G8 define la forma nueva de maternidad como «patrono = salario real del período menos el subsidio efectivamente otorgado» y dice que ese subsidio «es un DATO QUE SE CAPTURA de la resolución, en lempiras». Pero no hay dónde ponerlo: revisé el `create table rrhh_incapacidades` de 20260824000000_rrhh_incapacidades.sql (líneas 114-154) y no existe ninguna columna de monto ni de subsidio — la palabra 'subsidio' aparece sólo en comentarios y en las notas de los parámetros. La migración que G8 declara (20261122000000_rrhh_parametros_maternidad.sql) siembra claves de `rrhh_parametros_legales` y nada más. Sin la columna, la bandera 'sin derecho a subsidio IHSS' y el formulario, la forma nueva no tiene de dónde leer su entrada y G11 no puede cargar nada aunque MPL responda. Es la consecuencia obvia del modelo que G8 elige y que el plan no siguió hasta el final.

**Files:** `supabase/migrations/20260824000000_rrhh_incapacidades.sql`, `lib/rrhh/incapacidades.ts`, `lib/rrhh/incapacidades-actions.ts`, `components/rrhh/modal-editar-incapacidad.tsx`, `components/rrhh/incapacidades-view.tsx`, `components/rrhh/incapacidades-view.test.tsx`, `components/rrhh/incapacidades-de-la-ficha.tsx`

- [ ] **Hecho cuando:** (definir al abrir la tarea)

### Task G16: rrhh_contratos: o entra en TABLAS_CON_EMPRESA, o se declara su exención con conteo

`mediano` · bloqueado por: código · *la encontró el escéptico*

G5 necesita leer `rrhh_contratos` para la corrida (nadie sin contrato vigente, el salario del snapshot) y su paso 7 lo despacha con «hay que coordinar o leerlo con exención declarada». Comprobé que `rrhh_contratos` NO está en TABLAS_CON_EMPRESA (lib/empresas/tablas.ts, líneas 40-79) y que PENDIENTES.md:1799-1806 lo pone entre las 108 consultas del PR 2 del Incremento 3. Las dos salidas son trabajo concreto que nadie tiene asignado: o G5 depende del PR 2 (y eso cambia su fecha), o alguien escribe la entrada en ARCHIVOS_EXENTOS con el número de apariciones que tapa, que es como el repo declara estas excepciones — por ARCHIVO y con cuenta. Sin esto, el guardián lib/empresas/tablas.test.ts frena el PR B el día que se escriba la primera lectura, y es el peor momento para enterarse.

**Files:** `lib/empresas/tablas.ts`, `lib/empresas/tablas.test.ts`, `PENDIENTES.md`

- [ ] **Hecho cuando:** (definir al abrir la tarea)

### Task G17: La fila en PENDIENTES.md para las migraciones de G5 y G6

`mediano` · bloqueado por: código · *la encontró el escéptico*

El plan diagnostica bien el agujero (20260918 no tiene una sola constancia escrita: el grep de 'nomina|nómina|20260918' sobre las 1835 líneas de PENDIENTES.md devuelve exactamente 0, lo confirmé) y lo repara para 20260918 y 20261121 en G3. Pero G5 y G6 agregan ocho tablas en dos migraciones más y sus pasos sólo llegan hasta «escribir el verificador y correrlo en Docker»: ninguno dice que la salida se pegue en PENDIENTES.md con Fecha, Quién y Commit. El propio plan lo exige en sus `decisiones_abiertas` («mientras eso siga así, cada migración de este frente necesita su verificador y su fila en PENDIENTES.md; si no, en seis meses volvemos a no saber si corrió»), pero no lo convirtió en paso de ninguna tarea. Es el mismo defecto de método que el frente dice venir a corregir.

**Files:** `PENDIENTES.md`, `supabase/migrations/verificar-20261128-nomina-corrida.sql`, `supabase/migrations/verificar-20261205-nomina-entradas.sql`

- [ ] **Hecho cuando:** (definir al abrir la tarea)