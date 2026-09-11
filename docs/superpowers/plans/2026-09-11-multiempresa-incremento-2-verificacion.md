# Incremento 2 — verificación de aislamiento (IT Manager)

Fecha:
Quien probó:
Commit:

## ⚠️ Antes de empezar: el orden de despliegue

Este incremento tiene **tres migraciones y una de ellas va en un momento distinto de las otras
dos.** Léelo antes de tocar Supabase, no mientras estás en medio del despliegue.

1. `supabase/migrations/20260911000000_multiempresa_it_manager.sql` — el esquema: `empresa_id`
   NOT NULL en `assets`, `licenses`, `tickets`, `activity_log`, `license_assignments` y
   `ticket_comments`, más la vista `license_assignment_counts` recreada con `empresa_id`. **Antes
   del merge.**
   Incluye un **DEFAULT temporal** de `empresa_id` a la empresa principal (paso 4b), puesto entre
   el backfill y el `set not null`. Es lo que hace que esta migración se pueda correr antes del
   merge sin romper nada: en esa ventana el código que sirve tráfico es el VIEJO, y el viejo no
   escribe `empresa_id` en ninguna de las seis tablas (`lib/it-manager/actions.ts`,
   `lib/it-manager/ticket-actions.ts` —incluido el alta pública de `/portales/soporte`— y
   `materializarTickets` en `lib/rrhh/procesos-actions.ts`), así que sin el default **toda** alta
   de IT Manager fallaría con `null value in column "empresa_id" violates not-null constraint` y
   cada renglón de `activity_log` de ese rato se perdería en silencio. La migración 4 lo quita.
   Si no hay ninguna empresa con `es_principal`, esta migración se detiene con un mensaje que lo
   dice, en vez de dejar las seis columnas en NULL y fallar después en el `set not null`.
2. `supabase/migrations/20260911000002_multiempresa_fix_rpc_onboarding_empresa.sql` — recrea
   `it_onboarding_confirmar` e `it_offboarding_confirmar` para que sus inserts en `activity_log` y
   `license_assignments` lleven `empresa_id`. **También antes del merge, en el mismo momento que
   la 1, no después.** Si corre después del merge, cualquier onboarding u offboarding real que se
   haga en la ventana intermedia falla con `null value in column "empresa_id" violates not-null
   constraint` — la migración 1 ya puso la columna en NOT NULL y estos dos RPC seguirían
   insertando sin ella.
3. `supabase/migrations/verificar-20260911-it-manager.sql` — el verificador, de solo lectura.
   Correr después de la 1 y la 2, confirmar **cero FALLA**. Son diez chequeos; el #10 exige que el
   default temporal ESTÉ puesto, porque en este momento el código viejo todavía lo necesita.
4. `supabase/migrations/20260911000001_multiempresa_drop_licenses_company.sql` — elimina
   `licenses.company` **y quita el default temporal de `empresa_id` de las seis tablas**. **Va
   DESPUÉS del merge, y solo después.** El código de este incremento ya no escribe esa columna,
   pero mientras el deploy anterior (sin este código) siga sirviendo tráfico, sigue mandando
   `company` en cada alta o edición de licencia. Si la columna se borra antes de que ese deploy
   viejo termine de apagarse, crear o editar una licencia falla con `column "company" of relation
   "licenses" does not exist` durante toda la ventana de despliegue. Está en una migración aparte
   exactamente para que esa ventana no exista: se corre solo cuando el código nuevo ya es el único
   que sirve tráfico. El `drop default` va acá por el motivo simétrico: hasta este punto el
   default es lo único que evita que toda alta falle, y a partir de este punto un default
   permanente sería una puerta abierta —una consulta que se olvide de la empresa escribiría en MPL
   en silencio— así que se saca en el mismo momento.
   Después de esta migración, **el chequeo #10 del verificador pasa a decir FALLA (0 de 6) y eso
   es lo correcto**: ese chequeo se lee antes del merge, no después.

**Resumen del orden:** 1 y 2 antes del merge (juntas) → 3 para confirmar → merge y despliegue →
4 al final, nunca antes.

## ⚠️ Lo que TODAVÍA se ve del grupo entero

**Leé esto antes de probar.** Sigue vigente lo que ya decía la plantilla del Incremento 1 sobre
las cinco pantallas de RRHH (incapacidades, solicitudes de vacaciones, desempeño, procesos,
documentos): siguen sin `empresa_id`, se difieren al Incremento 3, y **no es una falla de este
incremento.**

Lo que este incremento SÍ cierra, y por lo tanto ahora SÍ tiene que dar aislado: `assets`,
`licenses`, `tickets`, `activity_log`, sus dos tablas derivadas (`license_assignments`,
`ticket_comments`) y la vista `license_assignment_counts`. Si alguna de estas se ve mezclada, **eso
sí es una falla.**

## Preparación
- [ ] Crear "AISA Asistencias" (código AISA) en /portales/admin/empresas, si no existe ya del
      Incremento 1
- [ ] Confirmar que hay al menos un colaborador de prueba en AISA y otro en MPL Asesores
- [ ] Confirmar que hay un usuario de portal con acceso SOLO a AISA y a IT Manager

## Un usuario solo de AISA — IT Manager
- [ ] Equipos (`assets`): solo ve los de AISA, ninguno de MPL Asesores
- [ ] Licencias (`licenses`): idem
- [ ] Tickets: idem
- [ ] Bitácora / Actividad (`activity_log`): idem
- [ ] La franja dice "AISA Asistencias" y no hay desplegable (una sola empresa)

## Onboarding y offboarding — el caso que más vale probar a mano

Es el bug real de esta ronda: los dos RPC insertaban en `activity_log` y `license_assignments`
sin `empresa_id` y quedaban rotos por la migración de esquema hasta que se corrió la migración de
arreglo (§ orden de despliegue, paso 2).

- [ ] Con el usuario de AISA, completar un **onboarding** entero (asignar al menos un equipo y una
      licencia). Debe confirmar sin error de Postgres en pantalla.
- [ ] Revisar la Actividad de esa persona: debe aparecer el asiento de asignación de equipo, el de
      licencia y el de "onboarding", los tres con la empresa de AISA (no deben aparecer para un
      usuario de MPL Asesores).
- [ ] Con el mismo usuario, completar un **offboarding** de esa misma persona (equipo y licencia
      incluidos). Debe confirmar sin error.
- [ ] Revisar la Actividad: los asientos de devolución/revocación y el de "offboarding" también
      quedan en AISA.
- [ ] **Si cualquiera de los dos pasos anteriores falla con un error de Postgres visible en
      pantalla** (mensaje tipo "null value in column empresa_id"), la migración
      `20260911000002_...` no se corrió, o se corrió después de que alguien ya la necesitara. No
      es un bug de código: es el orden de despliegue.

## Tickets — los cinco caminos

`logTicket` insertaba en `activity_log` sin `empresa_id` y rompía crear, editar, borrar, comentar
y el alta pública. Probar los cinco:

- [ ] **Crear** un ticket desde IT Manager con el usuario de AISA. Se crea sin error y su número
      sigue la secuencia global del grupo (no reinicia por empresa).
- [ ] **Editar** ese ticket (cambiar estado o prioridad). Sin error.
- [ ] **Comentar** ese ticket. Sin error.
- [ ] **Borrar** un ticket de prueba. Sin error, y desaparece de la cola.
- [ ] **Alta pública desde `/portales/soporte`**: con un colaborador de AISA que NO tenga acceso al
      portal de IT Manager, reportar una incidencia desde el formulario público. Debe crearse sin
      error y aparecer en la cola de IT Manager con la empresa de AISA.
- [ ] Revisar la Actividad de cada una de las acciones de arriba: los asientos quedan en la
      empresa del ticket, no en una empresa adivinada.

## Todo lo anterior, EN MODO CONSOLIDADO

**El bug más grave de este incremento solo aparecía en consolidado**, que es el modo por defecto
de un super admin con varias empresas asignadas. La escritura se aplicaba igual y la acción
fallaba después (o al revés: parecía fallar y en realidad había escrito). Repetir en consolidado,
con un super admin que vea AISA y MPL Asesores a la vez:

- [ ] Completar un **onboarding** en consolidado, eligiendo explícitamente un colaborador de AISA.
      Confirmar que los asientos de `activity_log` y la fila de `license_assignments` quedan con
      la empresa de AISA (la del colaborador elegido), no con "varias" ni con la primera empresa
      del listado.
- [ ] Completar un **offboarding** en consolidado, mismo criterio.
- [ ] **Crear, editar, borrar y comentar un ticket en consolidado**, eligiendo un colaborador de
      AISA. La empresa del ticket y de sus asientos de actividad tiene que quedar en AISA.
- [ ] El **alta pública** de Soporte no depende de "consolidado" (no tiene ámbito propio: resuelve
      la empresa del solicitante por su correo) — de todos modos, repetir con un colaborador de
      AISA y confirmar que la empresa correcta es la suya, no la del super admin que esté mirando
      la cola en ese momento.

## No se puede asignar un equipo o una licencia de una empresa a alguien de otra

- [ ] Con un usuario que vea AISA (o el super admin en consolidado), intentar asignar un equipo
      del inventario de MPL Asesores a la persona de prueba de AISA.
- [ ] Queda BLOQUEADO, con un mensaje que dice que equipo y empleado son de empresas distintas —no
      un error crudo de Postgres ni un éxito silencioso.
- [ ] Repetir con una licencia en vez de un equipo: también bloqueado.
- [ ] Repetir la asignación de equipo y de licencia **en modo consolidado**: también bloqueado
      igual — el corte es por igualdad de `empresa_id`, no por pertenencia al ámbito, así que
      estar viendo las dos empresas a la vez no lo destraba.
- [ ] Intentar **reasignar un ticket** (cambiarle el `employee_id`) a alguien de otra empresa que
      la del ticket: también bloqueado, mismo criterio.
- [ ] Confirmar que ninguno de los intentos bloqueados de arriba dejó rastro: ni el equipo/licencia
      quedó asignado, ni se sumó un asiento en Actividad.

## El Reporte de Costos

- [ ] Con una sola empresa activa (AISA), los totales (anual, asignado, mensual estimado) y el
      "Desglose por Licencia" son solo del gasto de AISA.
- [ ] En **consolidado**, los mismos totales suman las dos empresas.
- [ ] En consolidado, cada renglón de "Por Sede" y "Por Departamento" dice de qué empresa es (por
      ejemplo "Tegucigalpa · AISA" y "Tegucigalpa · MPL Asesores" como dos renglones distintos, no
      uno solo que sume las dos). Si las dos empresas tienen una sede con el mismo nombre y el
      reporte las funde en un renglón, es una falla — ese fue justamente el bug que se cerró en
      esta tarea.
- [ ] En consolidado, "Por Empresa" y "Por Servicio" (Desglose por Licencia) también muestran a
      qué empresa pertenece cada línea.
- [ ] Con una sola empresa activa, el reporte se ve exactamente igual que antes de este incremento
      (sin sufijos de empresa, sin ruido).

## Crear y editar una licencia

La columna `licenses.company` se eliminó del código en esta tarea; su `drop` en la base va en una
migración posterior (`20260911000001_...`, ver el orden de despliegue arriba). Mientras esa
migración no haya corrido, la columna sigue existiendo en la base pero el código ya no la escribe
— así que probar esto ANTES de correr esa cuarta migración es válido y esperado.

- [ ] Crear una licencia nueva desde IT Manager (con el usuario de AISA). Sin error.
- [ ] Editar una licencia existente. Sin error.
- [ ] La licencia creada queda con la empresa de AISA (verificarlo entrando con un usuario de MPL
      Asesores y confirmando que NO la ve).
- [ ] Si esto se prueba DESPUÉS de correr `20260911000001_...`, el resultado esperado es el mismo
      — el código nunca volvió a mandar `company` desde esta tarea en adelante. Si fallara con
      `column "company" does not exist` en algún punto, es la señal de que la migración 4 se corrió
      antes de que el código nuevo estuviera desplegado (ver el orden de despliegue).

## Un usuario solo de MPL Asesores
- [ ] No ve ni al colaborador de AISA ni a sus equipos/licencias/tickets/actividad en ninguna de
      las pantallas de arriba

## Consolidado — lo que sigue igual del Incremento 1
- [ ] El desplegable ofrece "Todas las empresas (N)"
- [ ] En consolidado se ven las dos empresas mezcladas en las listas (equipos, licencias, tickets,
      actividad), y la franja cambia de color
- [ ] Cambiar de empresa recarga y los datos cambian

---

## Lo que TODAVÍA se ve del grupo entero — sin cambios respecto al Incremento 1

Sigue siendo resultado ESPERADO, no una falla de este incremento, que estas cinco pantallas de
RRHH muestren personas de todo el grupo con nombre y apellido (se difieren al Incremento 3, que es
donde esas tablas ganan `empresa_id`):

| Pantalla | Consulta |
| --- | --- |
| `/portales/rrhh/incapacidades` (y el bloque de la ficha) | `lib/rrhh/incapacidades-server.ts` |
| `/portales/rrhh/vacaciones` — bandeja y calendario | `lib/rrhh/solicitudes.ts` |
| `/portales/rrhh/desempeno` | `lib/rrhh/desempeno-server.ts` |
| `/portales/rrhh/procesos` | `lib/rrhh/procesos-server.ts` |
| documentos del expediente | `lib/rrhh/documentos-server.ts` |

## Nota sobre lo que las pruebas automáticas NO cubren

Las 1780 pruebas automáticas (baseline + las nuevas de este incremento) verifican que el filtro se
**llamó** con el ámbito correcto, en varios casos con un doble falso de Supabase
(`BuilderFalso`, en `lib/it-manager/actions-consolidado.test.ts` y
`lib/it-manager/ticket-actions.test.ts`) cuyos métodos `.eq()`/`.in()` solo **registran** el
filtro que se les pidió — no lo aplican de verdad sobre ninguna lista de filas. Un test que se
apoya en ese doble prueba que la llamada se hizo con el filtro correcto, no que el filtrado
efectivamente reduce lo que vuelve. Por eso este documento existe: es la única red que prueba el
filtrado real, contra la base real.
