# Devolución de equipos con firma (parte 3) — diseño

**Fecha:** 2026-12-10
**Estado:** a aprobar. El usuario eligió quién firma («A: firma quien devuelve») y el enfoque («1: una sola
orquestación con un parámetro `tipo`»).
**Antecedentes:** `2026-12-09-modulo-plantillas-documentos-design.md` (parte 3 del roadmap, decisiones
3.1 y 3.2), `2026-12-04-descargos-equipo-design.md` (la hoja de responsabilidad que se reutiliza).
Rama: sale de `origin/main` (PR 1 mergeado); no depende de 2a ni 2b.

## 1. Intención

Cuando IT recibe de vuelta un equipo, la persona que lo devuelve debe firmar una **constancia de
devolución** con los equipos y la fecha, igual que firma la hoja de responsabilidad al recibirlos. El
texto se edita desde Plantillas.

## 2. Metas y no-metas

**Metas**
- Plantilla de sistema `devolucion_equipos`, editable en Plantillas (por empresa, versionada), con un
  borrador marcado «borrador, a revisar por Legal».
- Al devolver equipos en IT Manager se pide la firma de la constancia a quien los devuelve, con el
  mismo mecanismo de la hoja (PDF por persona, enlace de un solo uso, sellado, expediente).
- Se dispara en los tres caminos que hoy liberan equipos: un equipo (`assignAsset` con `employeeId`
  nulo), un conjunto (`assignConjunto`/`moverConjunto`, el que mueve padre e hijos) y la confirmación
  de offboarding (`confirmOffboarding`).
- Hoja y devolución no se estorban: una devolución firmada no bloquea una hoja nueva del mismo equipo
  y reasignar un equipo no anula una devolución pendiente.

**No-metas:** capturar la condición del equipo al devolverlo; cobro por daños o faltantes (el
marcador `{{departamento_cobro}}` sigue existiendo solo para la hoja); segundo firmante de IT;
recordatorios automáticos; que falte la firma impida o revierta la devolución; mostrar la constancia
en la ficha del equipo más allá de lo que ya muestra la bandeja de Firmas.

**Anti-metas:** bloquear la devolución por un fallo de correo o de PDF; mandar la constancia al correo
corporativo de alguien que se va; que cambiar el texto altere una constancia ya emitida; que quien no
tenga alcance sobre la persona o la empresa pueda emitirla.

## 3. Cómo es hoy

- `lib/firma/hoja-equipos-server.ts` (`solicitarHojaEquipos`, `anularHojasPendientesDeEquipos`) arma el
  PDF de la hoja con `renderizarHoja`, lo sube a `descargos/<empresa>/<uuid>.pdf`, emite con `emitir`
  al **correo corporativo** y vincula los equipos en `rrhh_solicitud_equipos` con una foto de sus datos.
- `lib/it-manager/actions.ts` pide la hoja tras asignar (`pedirHoja`) y la anula al liberar o cambiar de
  titular (`anularHoja`). Liberar un equipo hoy no pide ningún documento.
- `rrhh_solicitud_equipos` solo guarda `(solicitud_id, asset_id, datos)`: la hoja la usa para saber si
  un equipo ya tiene hoja viva (`coberturas`) y para anular pendientes de un titular anterior
  (`pendientesDeOtros`, `anularHojasPendientesDeEquipos`). Sin un discriminador, una devolución
  firmada contaría como «hoja viva» y una devolución pendiente se anularía al reasignar el equipo.
- El módulo de firmas ya manda a `employees.correo_personal` (validado con `validarCorreoPersonal`).
- Los textos viven en `rrhh_plantillas_documento` por empresa; `CODIGOS_SISTEMA` en
  `lib/plantillas/texto.ts` hoy solo trae `hoja_responsabilidad_equipos`.

## 4. Decisiones

1. **`tipo` en `rrhh_solicitud_equipos`.** Columna `tipo text not null default 'hoja' check (tipo in
   ('hoja','devolucion'))`. Toda lectura de cobertura, anulación y «pendientes de otros» filtra por el
   tipo que le toca. Lo existente queda como `hoja`.
2. **Una sola orquestación.** `solicitarHojaEquipos` y `anularHojasPendientesDeEquipos` reciben el tipo
   (por defecto `hoja`, así los llamadores actuales no cambian) y eligen código de plantilla, carpeta del
   PDF, destinatario y qué equipos cuentan como «de la persona».
3. **Quién recibe y a dónde.** La constancia va a la persona que **devolvía** los equipos, a su
   `correo_personal` (con `validarCorreoPersonal`); sin correo personal válido el estado es
   `sin_correo` (como en 2a) y no se manda a ningún otro lado.
4. **Los equipos de la constancia** son los que la persona tenía asignados y se liberan en esa
   operación. Como al liberar ya no están a su nombre, el servidor recibe el **titular anterior y los
   equipos leídos ANTES de escribir**; la constancia congela marca, modelo, serie, etiqueta,
   accesorios y la fecha de devolución (hoy en Honduras) en `rrhh_solicitud_equipos.datos`. No se
   exige la condición del equipo; si la tiene registrada se muestra.
5. **Una solicitud viva por persona y operación.** Una devolución pendiente de la misma persona que
   cubre alguno de los mismos equipos se reemplaza (se anula entera y entra a la nueva), igual que
   `reenviar` en la hoja. Una devolución firmada de un equipo no se toca.
6. **Nunca bloquea.** Igual que la hoja, devuelve un estado (`solicitado`, `sin_correo`, `no_enviado`,
   `ya_existia`, `no_aplica`, `error`) y un mensaje; la devolución del equipo ya ocurrió. IT Manager lo
   muestra como aviso junto al resultado, con el mismo mecanismo que la hoja.
7. **Plantilla.** `CODIGOS_SISTEMA` suma `devolucion_equipos`; sus marcadores válidos son `fecha`,
   `persona_nombre`, `empresa_nombre`, `equipos` y `encargado_nombre`; exige `{{equipos}}`. Título
   `Constancia de devolución de equipos`. La migración siembra la versión 1 (borrador) en cada empresa
   existente. Una empresa sin texto activo no genera el documento, igual que la hoja (decisión 3.1 del
   spec del módulo); el aviso dice que se cargue en Plantillas.
8. **Al reasignar o dar de baja un equipo** las constancias pendientes NO se anulan por eso: la
   devolución ya pasó. Solo las anula la propia lógica de reemplazo (decisión 5).

## 5. Enfoques considerados

- **1 (elegido): una orquestación con `tipo`.** Reutiliza armado del PDF, vínculo, limpieza y pruebas;
  el costo es tocar código de la hoja que ya está en producción (se cubre con sus pruebas y con
  pruebas nuevas de que `hoja` sigue igual).
- **2: módulo paralelo.** Aísla la hoja pero duplica ~350 líneas y dos lugares que arreglar.
- **3: solo desde la tarea de firma del offboarding.** Necesita antes el 2c y no cubre devoluciones
  sueltas.

## 6. Riesgos y verificación

- Migración con una columna nueva en una tabla con datos y una siembra por empresa: idempotente, con
  verificador (columna y CHECK, ninguna fila sin tipo, una versión activa por empresa de
  `devolucion_equipos`, la hoja intacta). Se corre antes del deploy; el código nuevo sobre el esquema
  viejo falla al filtrar por `tipo`, así que el orden es migración y luego deploy.
- Regresión de la hoja: pruebas de que `solicitarHojaEquipos`/`anular…` sin tipo se comportan igual y de
  que una devolución no cuenta como cobertura de hoja ni es anulada por ella.
- Producción a comprobar: devolver un equipo de prueba con y sin correo personal, ver la solicitud en
  Firmas, firmar con el enlace y ver el PDF sellado en el expediente.

## 7. Queda para quien construya

Redacción exacta del borrador (marcado «borrador, a revisar por Legal»), nombres de funciones y
archivos nuevos, la forma del parámetro de «titular anterior y equipos leídos antes de escribir», y los
textos de los avisos, siguiendo los patrones de `hoja-equipos-server.ts` y `it-manager/actions.ts`.
