# Reforma del onboarding (RRHH + IT) — diseño

Fecha: 2026-12-15. Estado: borrador para aprobación.

## Intención y por qué

Jeffrey hizo un onboarding real en el portal y encontró tres problemas:

1. **Es difícil encontrar a quienes están en proceso de onboarding.** Hoy hay una sola lista
   (`/portales/rrhh/procesos`) que mezcla altas y bajas, sin filtros ni orden por urgencia.
2. **IT no sabe cómo abrir y gestionar los tickets; fue confuso y difícil.** Causas leídas en el código:
   - Los tickets no se crean solos: RRHH tiene que apretar «Abrir los tickets»
     (`materializarTickets`) en el detalle del proceso. Si no lo hace, IT no ve nada.
   - El asistente de IT (`components/it-manager/onboarding-wizard.tsx`, 4 pasos) y la cola de
     Tickets (`/portales/it-manager/tickets`) son dos pantallas separadas; la tarea y su ticket no
     están en el mismo lugar.
3. **Pasos sin soporte.** Contrato firmado, alta IHSS, alta RAP y expediente completo están
   sembrados como tareas `declarativa` (una casilla que alguien marca), aunque el motor
   (`lib/rrhh/procesos.ts`) ya sabe comprobar contra documento (`subida`), firma (`firma`),
   inventario (`derivada`) y ticket (`ticket`). Además no hay pantalla para editar la plantilla:
   se cambia con SQL (ver `docs/operacion`, guía de tareas de firma y subida).

La tesis del motor se conserva: **el avance no se declara, se deriva de donde haya realidad que
consultar.** La reforma la aplica a los pasos que hoy son casillas.

## Metas

- Encontrar de un vistazo quién está entrando, cuándo, qué falta y de quién.
- IT trabaja cada tarea de onboarding desde la tarjeta de la persona, sin saltar a Tickets.
- Cada paso de RRHH deja un soporte (documento, número o dato comprobable), de modo que el
  expediente se vaya llenando mientras el onboarding avanza.
- RRHH puede editar la plantilla de pasos desde una pantalla.

## No metas

- No se tocan las bajas (offboarding) salvo lo que comparten (lista, tarjeta). Se reutiliza lo
  construido pero no se rediseña su flujo.
- No se reemplazan los tickets ni se cambia la cola de Tickets: el ticket sigue existiendo como
  registro (se descartó la opción C, «tareas internas en lugar de tickets»).
- No se integra con el IHSS, el RAP ni la Secretaría de Trabajo: son trámites externos; el portal
  solo guarda su soporte.

## Antimetas

Fracasa si IT sigue necesitando abrir la cola de Tickets para completar una tarea de onboarding, o
si una tarea aparece como hecha sin que exista su soporte.

## Enfoques considerados

- **A. Pulir lo existente** (filtros, plantilla con soportes, enlaces proceso↔ticket). Barato, pero
  IT sigue saltando entre dos pantallas. Descartado.
- **B. Tablero compartido** (elegido): una vista por persona con los pasos de RRHH y de IT juntos;
  IT completa cada tarea ahí mismo; el ticket se crea solo y se resuelve al completar la tarea.
- **C. Reemplazar tickets por tareas internas.** Caro, y IT perdería su cola e historial.

## Diseño (enfoque B)

### 1. Encontrar: pantalla «Altas»

Reemplaza a `/portales/rrhh/procesos` para el tipo onboarding (las bajas conservan su lista).
- Pestañas: **Entra pronto** (ingreso en los próximos 14 días o ya vencido con tareas obligatorias
  pendientes), **En curso**, **Cerradas** (últimos 90 días).
- Fila: persona, sede, fecha de ingreso («ingresa en 3 días» / «ingresó hace 2 días» en rojo),
  barra de avance, y la frase «falta: N de RRHH, M de IT».
- Orden: vencidas primero, luego por fecha de ingreso.
- La misma lista (solo el carril de IT) se muestra en el Inicio de IT; el Inicio de RRHH muestra un
  resumen con enlace.

### 2. Cada paso con su soporte

Nuevos pasos de la plantilla de RRHH (propuesta; los pasos exactos se validan con Jeffrey):

| Paso | Dueño | Clase | Se comprueba con |
|---|---|---|---|
| Datos del expediente | RRHH | derivada (nueva clave `expediente_completo`) | campos de la ficha llenos: identidad, RTN, banco, contacto de emergencia |
| Contrato firmado | RRHH | firma | solicitud de firma `firmada` (ya existe) |
| Alta en IHSS | RRHH | subida + dato | comprobante subido y número de afiliación guardado en la ficha |
| Alta en RAP | RRHH | subida + dato | comprobante subido y número de afiliación guardado en la ficha |
| Inducción y reglamento | RRHH | firma o declarativa | reglamento firmado; si no, casilla con quién y cuándo |
| Correo institucional | IT | ticket con dato | ticket resuelto y correo creado registrado |
| Accesos a sistemas | IT | ticket con dato | ticket resuelto y lista de accesos concedidos |
| Equipo asignado / Licencias | IT | derivada | inventario (ya existe) |

Reglas:
- Una tarea cuyo soporte es un documento **no se puede completar a mano**: el soporte es su cierre.
- Los números de IHSS y RAP se guardan en la ficha de la persona (si hoy no hay columnas, se
  agregan) y la tarea se cierra al existir número **y** comprobante.
- La clase `declarativa` queda solo para lo que no tiene nada que comprobar.

### 3. Editor de plantilla

Pantalla en Ajustes de RRHH: ver, agregar, reordenar, marcar obligatoria y cambiar la clase y el
tipo de documento de cada paso. Cambios solo afectan procesos nuevos; los abiertos conservan sus
tareas (comportamiento actual de la copia de plantilla al iniciar el proceso).

### 4. IT trabaja desde la tarjeta

Reemplaza el asistente de 4 pasos. La tarjeta de la persona en IT («Altas» de IT Manager) muestra
sus tareas de IT con la acción dentro:
- **Equipo**: elegir del inventario disponible y asignar.
- **Licencias**: elegir y asignar (con el aviso de cupos de Google que ya existe).
- **Correo**: anotar la cuenta creada.
- **Accesos**: marcar los accesos concedidos del puesto.

Completar una tarea resuelve su ticket y deja el comentario; reabrir el ticket reabre la tarea
(comportamiento actual, el estado se deriva del ticket). La cola de Tickets no cambia.

### 5. Tickets automáticos

Al iniciar un onboarding se crean los tickets de IT sin que RRHH apriete nada. El botón «Abrir los
tickets» deja de ser necesario (se conserva solo para reintentar si falló la creación).

### 6. Avisos

- A IT cuando se inicia o se cambia la fecha de ingreso.
- A RRHH (y al dueño de la tarea) cuando faltan 3 días o menos con obligatorias pendientes, y el
  día en que la persona ingresa sin estar lista. Usa el sistema de avisos existente
  (`lib/rrhh/avisos`); los correos siguen sujetos al estado de Resend (dominio sin verificar).

## Entregas propuestas (cada una se usa sola)

1. **Altas**: pantalla con pestañas, avance y «falta de quién».
2. **Soportes**: nuevos pasos de RRHH (`expediente_completo` derivada, firma de contrato, IHSS y RAP
   con comprobante y número) y editor de plantilla.
3. **Tarjeta de IT**: tareas de IT con acción dentro; tickets automáticos.
4. **Avisos** de plazos.

Antes de implementar cada entrega se muestra una maqueta y se espera aprobación.

## Decisiones mías (a confirmar)

- Ventana de «Entra pronto»: 14 días; «Cerradas»: 90 días.
- IHSS y RAP exigen comprobante **y** número; si RRHH no recibe comprobante, la tarea no cierra.
- Los pasos de la tabla son una propuesta; faltan por validar: examen médico, seguro privado,
  registro ante la Secretaría de Trabajo.
- Las bajas no se rediseñan en este trabajo.

## Decisiones técnicas (mías, tras la revisión del diseño)

- **Tareas con dos condiciones.** No se crea una clase compuesta. IHSS y RAP son `subida`: el formulario de subida exige el número de afiliación (obligatorio) y lo guarda en la ficha al registrar el documento; el cierre sigue siendo "existe el documento". Correo y Accesos siguen siendo `ticket`: completar desde la tarjeta pide el dato (cuenta creada, lista de accesos), lo guarda en una columna nueva `valor` de la tarea (es un dato, no una copia del estado) y resuelve el ticket con ese dato en su comentario. Si falla una de las dos escrituras, la tarea no se da por hecha: el estado sigue derivándose del ticket.
- **`expediente_completo` derivada de RRHH.** Hoy el CHECK `rrhh_tarea_derivada_es_de_it` obliga a que las derivadas sean de IT; la migración lo relaja para permitir derivadas de RRHH. Cuenta como lleno: identidad, RTN, banco (banco y cuenta) y contacto de emergencia (nombre y teléfono), según las columnas que ya existen.
- **Qué ve IT.** Solo su carril, como hoy (`getProcesosAbiertosParaIt`): nunca RTN, banco ni números de IHSS/RAP. La tarjeta de IT no trae datos del expediente.
- **Procesos ya abiertos.** Conservan sus tareas; los pasos nuevos aplican solo a procesos nuevos. No hay backfill.
- **Tickets automáticos.** Se crean al iniciar el proceso, haya o no fecha de ingreso. Quedan en la cola de IT, sin persona asignada. Si la fecha cambia, no se recrean: se avisa. Si falla la creación, se reintenta al abrir el proceso y queda el botón. La creación solo toca tareas sin ticket, así que no duplica los que RRHH ya abrió a mano.
- **Dueño de la tarea = el carril**, no una persona. Los avisos y el «falta: N de RRHH, M de IT» van por carril.
- **Pestañas.** *Entra pronto*: abiertos con ingreso en 14 días o ya pasado, hasta que RRHH cierre el proceso (aunque todo esté completo). *En curso*: abiertos con ingreso posterior a 14 días o sin fecha. *Cerradas*: completados o cancelados en los últimos 90 días; los más viejos se ven con «Ver todas».
- **Inducción.** Se siembra como `declarativa` hasta que se decida otra cosa; la plantilla editable permite cambiarla a firma. Los pasos por validar (examen médico, seguro privado, Secretaría de Trabajo) no se siembran hasta confirmarlos.

## Qué queda al constructor

Nombres de componentes y rutas nuevas, migraciones concretas (columnas de IHSS/RAP, claves nuevas
de plantilla), forma del editor de plantilla, y el detalle visual de cada pantalla dentro de las
maquetas aprobadas.
