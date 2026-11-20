# La gramática del acta

**Acordado el 2026-11-20.** Esto es lo que `docs/superpowers/scripts/estado-plan.sh` lee y lo que
todo registro de este repositorio escribe. Una sola gramática, en un solo lugar.

## Por qué existe este archivo

Tres cosas necesitan anotar «esto se hizo, y así consta»: el estado del plan maestro, el registro de
qué migraciones corrieron en la nube, y las verificaciones que se corren después de un merge. Si
cada una inventa su formato, el script que los lee tiene que aprender tres, y el día que se unifiquen
hay que reescribir actas ya firmadas — que son justamente la clase de evidencia que no se debería
reescribir.

El defecto que esto viene a corregir está medido: **1759 casillas sin marcar contra 60 marcadas, en
32 planes.** Un 3,3 %. La casilla falla porque es una afirmación que nadie verifica y que cuesta cero
poner o no poner. Por eso acá el estado no se declara: se calcula.

## Las dos líneas

Cada tarea, cada migración y cada verificación lleva **una** de estas dos, nunca las dos.

### Lo que comprueba una máquina

```
**Hecho cuando:** <comando de una línea> → <salida esperada, literal>
```

El comando tiene que poder correrse tal cual, sin editar. La salida esperada se escribe literal, no
descrita: `tiene que imprimir 0 de 20`, no `tiene que estar en verde`.

Un comando que sale bien **antes** de hacer la tarea no sirve, aunque parezca que verifica. Dos
ejemplos reales de este repositorio, los dos corregidos al ejecutarlos:

- `touch archivo.ts && npx vitest run` — un `.ts` vacío pasa las pruebas estructurales con el
  arreglo y sin él. No distingue hecho de no hecho.
- `grep -q esCopiaDeConflicto "$f"` — se satisface con una **mención en un comentario**, y el propio
  arreglo agrega comentarios que la nombran. Daba la tarea por hecha sin que el filtro existiera.

La regla que sale de ahí: **antes de escribir un «Hecho cuando», correrlo sin haber hecho la tarea.
Si sale bien, no verifica nada.**

### Lo que comprueba una persona

```
**Acta:** Fecha: ____ | Quién: ____ | Commit: ____ | Qué se observó: ____
```

Para lo que ninguna máquina de este repositorio puede ver: un SQL pegado en el editor de Supabase,
una carta contestada, un ticket abierto, una pantalla mirada a 375 px, una baja de prueba corrida
contra Google.

Los cuatro campos son obligatorios. **«Qué se observó» no es un visto bueno**: es lo que la persona
vio, con números si los hubo — `los nueve chequeos en OK, conteos idénticos a la corrida anterior`,
no `corrió bien`. Un acta sin ese campo lleno vale lo mismo que una casilla marcada de memoria, que
es lo que estamos tratando de dejar atrás.

Las plantillas de verificación de los Incrementos 1 y 2 de multiempresa están, hoy, con Fecha, Quién
probó y Commit en blanco. Ése es el modo de fallo: el formulario existe y nadie lo llena.

## Quién la usa

| Dónde | Qué anota |
|---|---|
| `docs/superpowers/plans/2026-11-20-plan-maestro.md` | una línea por tarea |
| `docs/operacion/migraciones-corridas.md` | una fila por migración, con su acta |
| `supabase/migrations/verificar-*.sql` | el acta de cada corrida, en el plan que la pidió |

`docs/superpowers/scripts/estado-plan.sh` recorre los `### Task` del plan maestro, corre cada
**Hecho cuando**, mira si el **Acta** está llena, e imprime `HECHO` / `FALTA` / `MANUAL-CON-ACTA` /
`MANUAL-SIN-ACTA`. Sale **2** cuando no pudo verificar, que nunca se lee como «limpio»: un barrido
que da PASA sin comprobar nada es el modo de fallo que este método existe para evitar.

## La regla, que es una sola

Al mergear un PR se marcan las casillas de **esa** tarea en el **mismo commit**, y si su **Hecho
cuando** no da la salida esperada, el PR no se mergea.

No hay una segunda regla. En particular no hay una que diga «ponerse al día cada tanto»: ése es el
paso que no se da.

## Lo que deliberadamente no se hace

Las 1759 casillas de los 32 planes anteriores al 2026-11-20 **no se van a marcar**. Lo que esos
planes hicieron se lee del registro de migraciones, del código y de la integración continua, no de
sus casillas. Prometer que alguien va a recorrerlas es exactamente cómo el plan maestro se
convertiría en el plan número 33 sin marcar.
