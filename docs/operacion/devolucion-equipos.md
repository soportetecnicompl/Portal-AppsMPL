# Constancia de devolución de equipos

Cuando el IT Manager libera un equipo que tenía una persona, el portal le pide por correo que **firme
una constancia de devolución**. Es el espejo de la hoja de responsabilidad (la de entrega): misma
orquestación, mismo flujo de firma, texto propio. Cada documento se distingue por el `tipo` de sus
filas en `rrhh_solicitud_equipos` (`hoja` o `devolucion`) y una no anula ni cubre a la otra.

La constancia es «mejor esfuerzo»: se pide **después** de que la liberación quedó escrita. Si falla,
la liberación sigue hecha y el IT Manager muestra un aviso.

## Orden de despliegue (importante)

0. Confirmar que `20261209000000_plantillas_modulo.sql` ya corrió (ver `migraciones-corridas.md`); si no, esa va primero.
1. Correr `supabase/migrations/20261210100000_devolucion_equipos.sql` en el SQL Editor de Supabase.
2. Correr `verificar-20261210b-devolucion-equipos.sql`: las 9 filas de chequeo tienen que decir `OK`
   (las 2 informativas no bloquean).
3. Recién entonces, el deploy del código.

**Si el código sale antes que la migración**, la hoja de responsabilidad también falla: ahora todas
sus consultas filtran por `tipo`, y esa columna todavía no existe. Registrar la corrida en
`migraciones-corridas.md`.

La migración agrega `rrhh_solicitud_equipos.tipo` (`not null default 'hoja'`, así las filas
existentes quedan como hoja) y siembra la versión 1 activa de `devolucion_equipos` en cada empresa
que aún no tenga ninguna. No envía correos.

## Qué dispara la constancia

Tres caminos del IT Manager, todos cuando un equipo **pasa de tener titular a quedar libre**:

1. **Liberar un equipo suelto** (`assignAsset` con persona vacía): una constancia a quien lo tenía.
2. **Liberar un conjunto de equipos vinculados** (`asignarConVinculados` con persona vacía): **una
   constancia por cada titular previo**, con los equipos que tenía cada uno.
3. **Offboarding** (`confirmOffboarding`): una constancia con los equipos que la persona de verdad
   tenía asignados (se leen antes de ejecutar la baja).

Un equipo sin titular previo al liberarse no genera nada.

### Qué NO la dispara

- **Cambiar el titular** de un equipo a otra persona (de una a otra): es una reasignación, no una
  devolución. Lo que pasa ahí es lo de siempre: la hoja pendiente del titular anterior se anula y se
  pide una hoja nueva al titular nuevo. La constancia no se pide.
- **Editar el equipo en el formulario** (`updateAsset`, incluida la baja con `status: retired`). Ahí
  se corrige el inventario; no se considera una devolución. Si la persona devolvió el equipo, hay que
  liberarlo por las vías de arriba.
- **Eliminar a la persona** (`deleteEmployee`): no pide ninguna constancia.

Además, la constancia pendiente **no se anula** cuando el equipo se reasigna o se libera después: la
devolución ya ocurrió y sigue valiendo (solo las hojas se anulan en esos casos).

## A quién va

**Siempre al correo personal** de la persona, **nunca al corporativo**: quien devuelve suele estar
yéndose y su buzón corporativo puede cerrarse. El corporativo no se usa ni como respaldo.

El correo personal tiene que tener formato válido y ser distinto del corporativo. Si no, el estado es
`sin_correo` y el IT Manager muestra exactamente:

> La persona no tiene correo personal: no se pudo enviar la constancia de devolución

La liberación queda hecha y no se crea ninguna solicitud. El código no ofrece un botón para pedir la
constancia después sin volver a liberar un equipo: conviene cargar el correo personal de la persona
**antes** de liberar sus equipos.

Avisos que puede mostrar el IT Manager (texto exacto del código):

| Estado | Aviso |
|---|---|
| `solicitado` | «Se envió la constancia de devolución al correo personal de la persona» (o «… a `correo`» si la pantalla conoce el correo) |
| `sin_correo` | «La persona no tiene correo personal: no se pudo enviar la constancia de devolución» |
| `no_enviado` | «La constancia se creó pero el correo no salió; reenvíala desde Firmas» |
| `ya_existia` | «Ya tiene una constancia de devolución pendiente» |
| `error` | El mensaje del error; si no hay, «No se pudo pedir la constancia de devolución» |
| `no_aplica` | Nada (sin aviso) |

En el asistente de **offboarding**, cuando hay un aviso se muestra y la pantalla espera **4
segundos** antes de volver al IT Manager (el aviso vive en ese componente y se perdería al navegar).
Sin aviso, se sale de inmediato. Si una liberación de conjunto genera varias constancias, solo se
muestra un aviso: el de la que falló, si alguna falló.

## Qué queda congelado en la solicitud

Al emitir, cada equipo se guarda en `rrhh_solicitud_equipos.datos` como foto: **tipo, marca,
modelo, serie, etiqueta IT, condición registrada en el inventario (no se revisa al devolver), fecha de asignación y accesorios**. Los accesorios del
equipo también se vinculan con su propia fila (`accesorioDe`). Si el inventario cambia después, la
constancia ya emitida no cambia.

- La **fecha de asignación** es la que el equipo tenía **antes de liberarlo** (el IT Manager la lee
  antes del cambio). Si no tenía fecha, queda vacía.
- La **fecha de devolución** no es un dato aparte: es la **fecha del documento** (`{{fecha}}`, la del
  momento en que se emite, hora de Honduras).
- Un accesorio solo se imprime dentro de su equipo principal si ese principal también se devolvió en
  la misma constancia; si no, va como un equipo más. No se agregan accesorios que no se devolvieron.
- Una constancia puede cubrir equipos de una sola persona y una sola empresa; los equipos retirados
  (`retired`) no entran.

## El texto: se edita en Plantillas

Igual que la hoja: **RRHH → Plantillas**, plantilla de sistema con código `devolucion_equipos`
(«Constancia de devolución de equipos»). Quién puede editar, versiones inmutables, texto por empresa
y plantilla activa: ver `hoja-equipos-editar-texto.md`, aplica igual.

**Marcadores válidos** para esta plantilla:

| Marcador | Qué imprime |
|---|---|
| `{{fecha}}` | Fecha del documento (la de la devolución), `dd/mm/aaaa` |
| `{{persona_nombre}}` | Nombre y apellido de la persona |
| `{{empresa_nombre}}` | Nombre de la empresa de la persona |
| `{{encargado_nombre}}` | Quien pidió la constancia (su nombre en `employees`; si no está, su correo) |
| `{{equipos}}` | La tabla de equipos |

`{{departamento_cobro}}` **no** existe aquí (es solo de la hoja): usarlo da error al guardar.
**El texto tiene que incluir `{{equipos}}`**, solo en su párrafo (línea en blanco antes y después);
sin él no se puede guardar. Reglas de párrafos y negrita (`**así**`) como en la hoja. El título del
PDF y las líneas de firma las pone el generador, no van en el texto. Al guardar, la pantalla valida
y muestra los errores en español; la vista previa usa datos de muestra.

### El borrador sembrado: Legal tiene que revisarlo antes de usarse

El texto que dejó la migración es un **borrador**: su primer párrafo dice «BORRADOR — a revisar por
Legal antes de usarse». **Legal debe revisarlo y publicar la versión definitiva en Plantillas
ANTES de usar la función en serio**; si no, las constancias reales saldrán con esa línea de borrador.
Al publicar una versión nueva, desaparece el aviso de borrador (a menos que se conserve en el texto).

### Si la empresa no tiene texto activo

La constancia no se crea. Estado `error`, y el IT Manager muestra: «Tu empresa no tiene un texto
activo de la constancia de devolución. Cárgalo en Plantillas». La liberación sí queda hecha. Pasa con
las empresas creadas **después** de la migración (no se les sembró nada) o si se desactivó la versión
activa. El verificador (chequeo 6) cuenta las empresas sin exactamente una versión activa.

## Reglas de reemplazo

- Una constancia **pendiente** de la misma persona sobre alguno de los mismos equipos **se
  reemplaza**: se anula **entera** y los otros equipos que cubría pasan a la nueva (con la fecha de
  asignación con que se congelaron). Así no quedan dos pendientes vivas sobre lo mismo.
- Una constancia **firmada no bloquea ni se toca**: un equipo puede devolverse más de una vez (se
  entrega, se devuelve, se entrega de nuevo, se devuelve), y cada devolución tiene la suya.
- Las **hojas nunca cuentan** para esto, ni las constancias cuentan para las hojas.
- Si ya hay una pendiente para esa persona que no se pudo reemplazar, el estado es `ya_existia`
  («Ya tiene una constancia de devolución pendiente»).

## Reenviar

Desde **RRHH → Firmas** (la bandeja), botón **Reenviar** en una solicitud pendiente o vencida (una
firmada o anulada no se reenvía; para una anulada, hay que crear una nueva). Reenviar anula la
pendiente y emite otra con el **mismo PDF** (el texto no se regenera) y los **mismos equipos**.

El reenvío **respeta el tipo**: una constancia va al **correo personal**, nunca al corporativo
(la hoja sigue yendo al corporativo). Si la persona no tiene correo personal válido, el reenvío
falla antes de anular nada, con «La persona no tiene correo personal válido: no se puede reenviar la
constancia». Si no se pueden vincular los equipos a la nueva, esta se anula y hay que volver a pedirla.

Reenviar no regenera el PDF: un cambio de texto en Plantillas no llega a una constancia ya emitida,
aunque se reenvíe.

## Checklist de verificación en producción

Con una **persona y un equipo de prueba** (ojo: son datos reales en producción; limpiarlos al final).

1. Migración corrida y verificador en OK **antes** del deploy; después del deploy, abrir una hoja
   de responsabilidad cualquiera para comprobar que sigue funcionando.
2. En RRHH → Plantillas, comprobar que `devolucion_equipos` aparece con texto activo y que Legal ya
   publicó la versión definitiva (si todavía es el borrador, avisar que es solo prueba).
3. **Con correo personal:** asignar el equipo a la persona de prueba (que tenga correo personal
   distinto del corporativo), liberarlo desde el IT Manager. Ver el aviso «Se envió la constancia…»,
   que llegue al correo **personal** (y no al corporativo), y que aparezca la solicitud en **Firmas**
   con el nombre «Devolución de equipos: …».
4. Abrir el enlace, firmar, y descargar el PDF firmado desde Firmas: debe salir **sellado** y con el
   texto, la fecha de hoy y los datos del equipo (marca, modelo, serie, etiqueta, accesorios, fecha de
   asignación).
5. **Sin correo personal:** repetir con una persona sin correo personal. Debe salir el aviso «La
   persona no tiene correo personal…» y no crearse ninguna solicitud.
6. Probar también que **cambiar el titular** y **editar el equipo** en el formulario **no** crean
   constancia.
7. Opcional: liberar dos veces antes de firmar para ver que la pendiente anterior se reemplaza, y
   probar «Reenviar» desde Firmas.
8. **Limpiar los datos de prueba** al terminar (solicitudes, documentos y equipos de prueba). Un
   equipo con hojas o constancias emitidas o firmadas no se puede eliminar del inventario (son
   evidencia): se da de baja. Ver también la nota de datos de prueba de firma ya registrada.

### Consultas útiles

```sql
-- Constancias de devolución y sus equipos
select s.id, s.estado, s.plantilla_nombre, s.plantilla_version, s.created_at,
       x.asset_id, x.datos
  from rrhh_solicitudes_firma s
  join rrhh_solicitud_equipos x on x.solicitud_id = s.id
 where x.tipo = 'devolucion'
 order by s.created_at desc;
```
