# Recursos Humanos — Brainstorming y arquitectura

Fecha: 2026-08-21
Estado: **brainstorming** — decisiones de fondo tomadas, pendiente de aprobación y plan de implementación
Rama: `claude/hr-module-brainstorm-7kw9dg`

---

## 1. Punto de partida

RRHH no arranca de cero. El portal ya tiene, en producción, la mitad del modelo de datos que
un módulo de recursos humanos necesita — solo que hoy lo usa IT.

| Lo que ya existe | Dónde | Qué aporta a RRHH |
|---|---|---|
| `employees` (~60 filas reales, 4 sedes: TGU, SPS, OS, CHL) | `20240101000000_init.sql` | El padrón de colaboradores ya está cargado y en uso |
| `assets` + `license_assignments` | idem | Qué tiene asignado cada persona: insumo del offboarding |
| `activity_log` con `employee_id` | `20240103000000_activity_entity_ids.sql` | Bitácora por persona, ya con FK al empleado |
| `tickets` + `ticket_comments` + motor de SLA | `20240105000000_tickets.sql`, `lib/it-manager/sla.ts` | Cola de trabajo y medición de cumplimiento, reutilizables |
| `portal_users` / `user_portal_access` / `portal_roles` | `20240110…`, `20240115…` | Modelo de accesos por módulo y rol, con `can_approve` ya agregado en Fase 0 |
| Wizards de onboarding y offboarding | `components/it-manager/*-wizard.tsx` | El carril de IT del proceso de alta/baja ya está escrito |
| `rrhh` en el catálogo de módulos | `lib/portales.ts` | La tarjeta existe con `url: "#"`; solo hay que apuntarla |
| Adjuntos en Supabase Storage con validación de pertenencia | `lib/reclamos/adjuntos-server.ts` | Patrón probado para los documentos del expediente |

Dos detalles del estado actual que vale la pena nombrar porque son oportunidad, no deuda:

- **`employees.dept` es texto libre y está vacío en la mayoría de las filas.** Normalizarlo en un
  catálogo de departamentos con jefatura y centro de costo es requisito de RRHH — y de paso le
  da a IT Manager filtros y reportes por departamento que hoy no puede hacer.
- **`rrhh@mpl.hn` (la jefatura de RRHH, SPS, dept RRHH) ya está en `employees`.** La primera usuaria del
  módulo ya es una fila de la tabla que el módulo va a administrar.

---

## 2. Decisiones tomadas

| Decisión | Elección | Motivo |
|---|---|---|
| Fuente de verdad del empleado | **Extender `employees`** — una sola tabla | Un empleado = una fila. Cero sincronización, cero duplicados, cero "¿cuál de los dos registros es el bueno?". Es lo que hace que la conexión con IT sea real y no un puente de datos. |
| Alcance de nómina | **RRHH incluye el cálculo de planilla** | Deducciones IHSS/RAP, ISR, décimo tercer y décimo cuarto mes, y liquidaciones viven dentro del módulo. Se construye al final porque consume todo lo anterior (§7). |
| Quién entra | **Jefaturas con aprobación + colaborador solo de consulta** | RRHH y jefaturas operan; el colaborador ve su expediente y su saldo de vacaciones pero no escribe. Reduce la superficie de escritura sin perder el valor percibido. |
| Alcance de la primera entrega | Expediente, vacaciones y permisos, onboarding/offboarding unificado, incapacidades/asistencia/evaluaciones | Todo el ciclo de vida del colaborador. Se ordena en incrementos (§9), no en un solo entregable. |

### El ajuste que exige la primera decisión

Una sola tabla es la decisión correcta, pero tiene un filo: `lib/it-manager/queries.ts` hace
`select('*')` sobre `employees` en cinco lugares. Si el salario fuera una columna de `employees`,
cualquier técnico de IT con acceso al módulo vería la planilla completa de la empresa.

La solución no es partir la tabla, es **partir las capas**:

- **`employees` carga la capa organizacional** — puesto, jefatura, departamento, tipo de contrato,
  estado laboral, fechas de ingreso y salida. Datos que IT legítimamente aprovecha: saber el
  departamento y la jefatura de alguien mejora los tickets y los reportes de costo.
- **Todo lo sensible vive en tablas satélite** — identidad, RTN, número de IHSS y RAP, fecha de
  nacimiento, dirección, cuenta bancaria, salario, historial salarial. IT no las consulta nunca,
  no aparecen en ningún `select('*')` suyo, y sus permisos se controlan por separado.

Un empleado sigue siendo una fila. El sueldo simplemente no está en esa fila.

---

## 3. La tesis: un solo empleado, dos portales

El módulo no es "RRHH al lado de IT Manager". Es **el otro lado del mismo expediente**.

La ficha de un colaborador en RRHH muestra su contrato, su salario y sus vacaciones, y en la misma
pantalla muestra la laptop que tiene asignada y las licencias que consume — leídos en vivo de las
tablas de IT, sin copiar nada. La ficha del mismo colaborador en IT Manager muestra sus equipos y
licencias, y ahora también su puesto, su jefatura y su departamento — sin ver un solo lempira.

Esa es la conexión: no un webhook entre dos sistemas, sino dos vistas con permisos distintos sobre
un mismo registro.

---

## 4. Las seis conexiones con IT Manager

### 4.1 Un solo padrón

Ya descrito. Es la base de las otras cinco: sin registro compartido, todo lo demás sería
sincronización.

### 4.2 Onboarding de dos carriles

Hoy el alta de una persona ocurre dos veces: RRHH la contrata en su Excel, IT la crea en el wizard.
Nadie sabe si el correo ya está listo cuando la persona llega.

Propuesta: RRHH crea el expediente y eso **genera un proceso de onboarding con dos carriles**.

- **Carril RRHH**: contrato firmado, alta en IHSS y RAP, expediente completo, inducción.
- **Carril IT**: correo, equipo, licencias, accesos. Este carril *es* el wizard que ya existe —
  no se reescribe, se conecta. Cada tarea se materializa como un `ticket` real con `employee_id`,
  así IT trabaja en su cola de siempre y su SLA aplica sin cambios.

Ambos portales ven el mismo semáforo de avance. RRHH sabe si el equipo está listo; IT sabe la
fecha de ingreso real y no la escucha por WhatsApp.

### 4.3 Offboarding con bloqueo real

Es la conexión que paga el módulo. Hoy nada impide que una licencia de Microsoft 365 siga
facturándose seis meses después de que la persona se fue.

Propuesta: **la liquidación no se puede cerrar mientras IT no confirme la devolución de equipos y
la revocación de licencias.** RRHH ve la lista exacta de qué falta devolver, con el valor de compra
del equipo al lado, dentro de la pantalla de liquidación. Y al contrario: cuando RRHH registra la
fecha de salida, IT recibe el offboarding en su cola automáticamente, sin que nadie avise.

### 4.4 Costo total por colaborador

`components/it-manager/costs-view.tsx` ya calcula el costo anual de licencias. RRHH aporta el
salario y el centro de costo. Juntos producen el reporte que la Gerencia quiere y que hoy no
existe en ninguna parte: **costo total por colaborador, por departamento y por sede** — planilla,
equipo amortizado y licencias en una sola cifra.

Este reporte vive en RRHH (donde está el permiso de ver compensación), no en IT.

### 4.5 Bitácora unificada

`activity_log` ya tiene `employee_id`, `asset_id` y `license_id`. Extendiendo su `type` con eventos
de RRHH, el feed cuenta la historia completa de una persona en una sola línea de tiempo:
contratada → laptop asignada → licencia de Office → ascenso → vacaciones → aumento → salida →
equipo devuelto. Hoy esa historia está partida entre un Excel y una tabla.

### 4.6 Catálogos compartidos

Los departamentos y puestos normalizados que RRHH necesita para su organigrama son los mismos que
IT Manager necesita para segmentar tickets, equipos y costos. Se definen una vez, en RRHH, y IT
los consume. `employees.dept` (texto libre) se migra a `departamento_id` una sola vez.

---

## 5. Modelo de datos

### 5.1 Extensiones a `employees`

Solo la capa organizacional. Nada sensible.

```sql
alter table employees
  add column if not exists departamento_id  uuid references rrhh_departamentos(id),
  add column if not exists puesto_id        uuid references rrhh_puestos(id),
  add column if not exists jefe_id          uuid references employees(id),   -- organigrama
  add column if not exists tipo_contrato    text,   -- permanente | temporal | servicios | pasantia
  add column if not exists estado_laboral   text default 'activo';
  -- activo | periodo_prueba | suspendido | licencia | inactivo
```

`status` (`active`/`inactive`) se conserva tal cual: IT Manager lo usa en toda su UI. `estado_laboral`
es el estado fino de RRHH y `status` pasa a derivarse de él con un trigger, para que IT no cambie.

`jefe_id` autorreferencial es lo que habilita el alcance "mi equipo" de las jefaturas (§6) y el
organigrama, con una CTE recursiva para la cadena de mando.

### 5.2 Tablas nuevas

**Catálogos y expediente**

| Tabla | Contenido | Sensible |
|---|---|---|
| `rrhh_departamentos` | nombre, sede, jefatura, centro de costo, activo | No |
| `rrhh_puestos` | nombre, descripción, rango salarial, departamento | Parcial |
| `rrhh_expediente` | 1:1 con `employees`: identidad, RTN, IHSS, RAP, nacimiento, estado civil, dependientes, dirección, contacto de emergencia, banco y cuenta | **Sí** |
| `rrhh_documentos` | tipo, archivo en Storage, fecha de emisión, **fecha de vencimiento**, estado | **Sí** |
| `rrhh_contratos` | tipo, salario base, moneda, jornada, vigencia, vigente | **Sí** |
| `rrhh_movimientos` | ascenso, aumento, traslado, cambio de jefatura — con valor anterior y nuevo | **Sí** |

`rrhh_documentos.fecha_vencimiento` no es decorativa: alimenta un tablero de vencimientos
(contratos temporales, carnés, licencias de conducir, exámenes médicos) que es una de las cosas
que un módulo de RRHH hace y un Excel no.

`rrhh_contratos` como tabla y no como columna es lo que da historial salarial gratis: el salario
vigente es la fila vigente, y el aumento del año pasado sigue ahí para la liquidación.

**Ausencias**

| Tabla | Contenido |
|---|---|
| `rrhh_periodos_vacaciones` | Un período por año de servicio: días de derecho, tomados, pagados, fecha de vencimiento |
| `rrhh_solicitudes` | **Una sola tabla para todo lo que se aprueba**: vacaciones, permiso con y sin sueldo, home office, adelanto. Estado, fechas, días hábiles, motivo, solicitante, aprobador, resolución |
| `rrhh_ausencias` | El resultado: lo aprobado más lo registrado directo (incapacidad, falta injustificada). **Es lo que consume la planilla** |
| `rrhh_incapacidades` | Extiende la ausencia: tipo (enfermedad, maternidad, riesgo profesional), días a cargo del empleador vs. del IHSS, boleta, subsidio |

Una sola tabla de solicitudes en lugar de una por tipo significa **una sola bandeja de aprobación**
para la jefatura, un solo motor de estados y un solo lugar donde auditar quién aprobó qué. Es la
misma lección de `lib/reclamos/estados.ts`.

**Desempeño y disciplina**

`rrhh_evaluaciones` + `rrhh_evaluacion_respuestas` (período, competencias, calificación, plan de
acción, firma del colaborador) y `rrhh_amonestaciones` (verbal, escrita, suspensión — con
documento adjunto, porque en Honduras la constancia escrita es lo que sostiene un despido con
causa justificada).

**Asistencia**

`rrhh_marcajes` a nivel de día u hora. Es la tabla que más crece de todo el módulo: 60 personas ×
2 marcajes × 250 días son 30 000 filas al año. Va con índice por `(employee_id, fecha)` y
particionado por año desde el diseño, no después.

**Planilla**

| Tabla | Contenido |
|---|---|
| `rrhh_parametros_legales` | **Versionada por vigencia**: tabla de ISR, techos y tasas de IHSS, tasa de RAP, salario mínimo por sector |
| `rrhh_conceptos` | Catálogo de ingresos y deducciones: gravable o no, fórmula o manual, orden de cálculo |
| `rrhh_planillas` | Período, tipo (quincenal, mensual, décimo tercero, décimo cuarto, liquidación), estado |
| `rrhh_planilla_lineas` | Una por colaborador: devengados, deducciones, neto, **más un snapshot JSON del salario y los parámetros usados** |
| `rrhh_liquidaciones` | Finiquito: preaviso, auxilio de cesantía, vacaciones y décimos proporcionales |

---

## 6. Permisos y alcance — el punto más delicado del módulo

Hasta hoy todos los módulos del portal comparten un supuesto: **quien entra es staff con permiso
explícito, y ve todo lo del módulo**. Las políticas RLS son `allow_all` y la autorización real la
hace Next.js del lado del servidor con la service key.

RRHH rompe ese supuesto por primera vez. Una jefatura debe ver a su equipo y no al resto. Un
colaborador debe verse solo a sí mismo. Y lo que está detrás de esa frontera son los salarios de
toda la empresa.

### Por qué no RLS de Postgres

La autenticación es NextAuth, no Supabase Auth: `auth.uid()` no existe en las consultas del portal.
Mover la autenticación completa a Supabase solo para tener RLS es un proyecto aparte, no parte de
este módulo.

### El diseño propuesto: alcance obligatorio por tipos

Se mantiene el patrón del repo (guard + server actions), pero endurecido para que **la consulta sin
alcance no se pueda escribir**:

```ts
// lib/rrhh/guard.ts
export type Alcance =
  | { tipo: 'todos' }                              // admin_rrhh, analista_rrhh
  | { tipo: 'equipo'; employeeIds: string[] }      // jefatura: su cadena de mando
  | { tipo: 'propio'; employeeId: string }         // colaborador

export async function requireRrhhPerms(): Promise<{
  email: string
  perms: Perms          // + canPayroll, canSeeCompensation
  alcance: Alcance
}>
```

Y en `lib/rrhh/queries.ts`, **ninguna función exportada recibe menos que el alcance**:

```ts
export async function getColaboradores(alcance: Alcance): Promise<Colaborador[]>
export async function getExpediente(alcance: Alcance, id: string): Promise<Expediente | null>
```

No es una convención que se recuerda, es una firma que el compilador exige. Olvidar el filtro deja
de ser posible; se convierte en un error de tipos. La misma idea que `lib/reclamos/guard.ts`, pero
con el alcance como parámetro obligatorio en lugar de un chequeo que se puede omitir.

### Roles y dos permisos nuevos

`portal_roles` tiene `can_create`, `can_edit`, `can_delete`, `can_ticket` y `can_approve`. La
planilla necesita dos más, porque "puede editar" y "puede ver sueldos" son cosas distintas:

```sql
alter table portal_roles
  add column if not exists can_payroll           boolean not null default false,
  add column if not exists can_see_compensation  boolean not null default false;
```

| Rol | Alcance | Aprueba | Ve compensación | Corre planilla |
|---|---|---|---|---|
| `admin_rrhh` | Todos | Sí | Sí | Sí |
| `analista_rrhh` | Todos | No | Sí | No |
| `jefatura` | Su equipo | Sí | No | No |
| `colaborador` | Solo él | No | Solo la propia | No |
| `auditor` | Todos, solo lectura | No | Sí | No |

`jefatura` aprueba vacaciones de su equipo sin ver un solo salario: es el caso que justifica separar
`can_approve` de `can_see_compensation`.

### El super admin

Hoy `is_super_admin` da acceso total a todo módulo. Con salarios en juego, vale preguntarse si
también debe implicar `can_see_compensation` — o si RRHH es el primer módulo donde el acceso a un
dato se concede explícitamente incluso al super admin. **Queda como pregunta abierta (§11).**

---

## 7. Planilla: por qué va al final

La planilla está en alcance. La recomendación es construirla en el último incremento, y el motivo
es que **todos sus insumos los produce lo anterior**:

| La planilla necesita | Lo produce |
|---|---|
| Salario vigente y su historial | `rrhh_contratos` (Incremento 1) |
| Días de ausencia y su tipo | `rrhh_ausencias` (Incremento 2) |
| Días de incapacidad a cargo del empleador vs. IHSS | `rrhh_incapacidades` (Incremento 4) |
| Antigüedad exacta para cesantía y vacaciones | `employees.start_date` + períodos (Incrementos 1–2) |
| Departamento y centro de costo | `rrhh_departamentos` (Incremento 0) |

Construirla primero obliga a inventar y capturar a mano cada uno de esos insumos, y a reescribir el
motor cuando lleguen de verdad. Construirla al final es construirla una vez.

### Los dos principios no negociables del motor

**1. Parámetros versionados, nunca constantes en el código.** Las tasas y techos del IHSS, la tabla
del ISR y el salario mínimo cambian por acuerdo y decreto, típicamente cada año. Un `const
TASA_IHSS = 0.025` obliga a un despliegue por cada cambio de ley y hace imposible recalcular una
planilla de hace dos años. Van en `rrhh_parametros_legales` con vigencia desde y hasta, y el
cálculo siempre resuelve los parámetros **a la fecha del período**.

**2. Planilla cerrada es inmutable, con snapshot.** Cada línea guarda un JSON con el salario y los
parámetros exactos que se usaron. Recalcular nunca reescribe una planilla cerrada: genera un ajuste
en la siguiente. Sin esto, un cambio de salario retroactivo altera silenciosamente la historia
contable y el módulo deja de ser auditable — que es justo lo que se le pide a un sistema que toca
dinero.

---

## 8. Marco legal hondureño — parametrizado, no cableado

Estos son los conceptos que el motor debe modelar. **Todas las cifras son parámetros con vigencia y
deben validarse con el contador de MPL antes de la primera corrida.** Se listan aquí para que el
modelo de datos les dé cabida, no como valores de producción.

| Concepto | Base legal | Cómo se modela |
|---|---|---|
| **Vacaciones** | Código del Trabajo, art. 346: 10 días hábiles al primer año, 12 al segundo, 15 al tercero, 20 del cuarto en adelante | Tabla de derecho por antigüedad en `rrhh_parametros_legales`, un período por año de servicio, tope de acumulación configurable |
| **Décimo tercer mes** (aguinaldo) | Decreto 112-82 — pagadero en diciembre | Tipo de planilla propio; proporcional por tiempo trabajado en el período de causación |
| **Décimo cuarto mes** | Decreto 135-94 — pagadero en junio | Igual, con su propio período de causación |
| **IHSS** | Régimen del Seguro Social: enfermedad-maternidad e invalidez-vejez-muerte, con techos distintos; riesgos profesionales a cargo del empleador | Tasas y techos por régimen y por vigencia, cuota patronal y cuota del trabajador separadas |
| **RAP** | Ley del Régimen de Aportaciones Privadas — sobre el excedente del techo del IHSS | Tasa y base configurables; aplica según número de trabajadores |
| **INFOP** | Aportación patronal al Instituto Nacional de Formación Profesional | Tasa configurable sobre la base que fije la ley; es **solo patronal**, no se deduce al trabajador. Lo nombró el demo de Legadmi (§12.1) y faltaba en esta tabla. |
| **ISR** | Tabla progresiva anual del SAR, con deducción de gastos médicos sin comprobante | Tabla de tramos versionada por año; retención mensual proyectada con ajuste anual |
| **Incapacidades** | Primeros días a cargo del empleador, subsidio del IHSS después; maternidad con su propio plazo | Días a cargo de cada parte como parámetro, no como número en el código |
| **Preaviso** | Código del Trabajo, art. 116 — escala por antigüedad | Tabla de escala parametrizada |
| **Auxilio de cesantía** | Art. 120 — un mes de salario por año de servicio, con tope legal de meses | Cálculo con tope configurable, sobre el salario promedio del período que defina la ley |
| **Derechos adquiridos** | Vacaciones y décimos proporcionales, se deben siempre | Se calculan en la liquidación con independencia de la causa de la salida |

La liquidación debe distinguir **prestaciones** (preaviso y cesantía, que dependen de la causa de la
terminación) de **derechos adquiridos** (proporcionales, que se deben siempre). Es la distinción que
más errores produce cuando se hace a mano.

---

## 9. Incrementos propuestos

### Incremento 0 — Cimientos
Portal `rrhh` apuntado a su ruta, roles en `portal_roles` con las dos columnas nuevas,
`lib/rrhh/guard.ts` con alcance obligatorio, catálogos de departamentos y puestos, migración de
`employees.dept` (texto libre) a `departamento_id`.
*Sin esto, todo lo demás se construye sobre permisos que no distinguen a una jefatura de un
administrador.*

### Incremento 1 — Expediente digital
Extensión de `employees`, `rrhh_expediente`, `rrhh_contratos` con historial salarial,
`rrhh_movimientos`, `rrhh_documentos` con tablero de vencimientos, organigrama por `jefe_id`.
**La ficha 360 muestra desde el primer día los equipos y licencias leídos de IT Manager** — la
conexión se ve, no se promete.

### Incremento 2 — Vacaciones y ausencias
Motor de derecho por antigüedad, `rrhh_solicitudes` con bandeja de aprobación para jefaturas,
calendario de ausencias por sede y departamento, autoservicio de consulta para el colaborador.
*Es el incremento que más carga administrativa quita a RRHH.*

**Añadido tras el demo de Legadmi (§12):**
- **Carga de los saldos de vacaciones existentes**, con pantalla de conciliación contra el Excel
  de RRHH. Es lo que faltaba y sin ello el módulo arranca con el saldo equivocado para las 45
  personas: un motor de devengo correcto sobre un saldo inicial inventado da resultados
  incorrectos. Teresa describió su propia implementación como "carga de históricos, de saldos…
  los saldos de vacaciones, la antigüedad de los trabajadores".
- **Calendario de feriados de Honduras**, incluida la Semana Morazánica, que se mueve. Sin él una
  solicitud de 3 días descuenta 3 corridos en vez de 3 hábiles.
- **Notificación por correo al aprobador** y **campanita de pendientes**. El spec asumía que la
  jefatura entra al portal por su cuenta; sin aviso las solicitudes se quedan esperando.

### Incremento 3 — Onboarding y offboarding unificados
Proceso de dos carriles, tareas de IT materializadas como tickets, semáforo compartido, y el
bloqueo de la liquidación hasta que IT confirme devolución de equipos y revocación de licencias.
*Es el incremento que se paga solo en licencias no canceladas.*

### Incremento 4 — Incapacidades, asistencia, evaluaciones y disciplina
`rrhh_incapacidades` con reparto empleador/IHSS, `rrhh_marcajes` con índices y particionado,
evaluaciones por período, amonestaciones con documento.

**Añadido tras el demo de Legadmi (§12):**
- **La marca cruda y la incidencia aprobada son dos entidades distintas** (§12.4). El sistema
  importa del reloj, *propone* la incidencia, y una persona la confirma, ajusta o descarta con su
  justificación. Un motor que descuente automáticamente sería un retroceso frente al Excel.
- **Turno / horario del colaborador**: sin él no hay contra qué comparar la marca.
- **Horas extras cargadas por la jefatura** sobre alguien de su equipo, pasando por aprobación.

### Incremento 5 — Planilla y liquidaciones
`rrhh_parametros_legales`, catálogo de conceptos, motor de cálculo con snapshot inmutable,
planilla **quincenal con base de sueldo mensual** (confirmado en §12.1), décimo tercero y décimo
cuarto, liquidaciones, comprobante de pago para el colaborador.

**Añadido tras el demo de Legadmi (§12):**
- **Grupo de pago** como concepto propio (frecuencia, base salarial, días hábiles), distinto del
  contrato laboral de `rrhh_contratos`.
- **Retroactivos**: un aumento con fecha pasada sobre una planilla ya cerrada. El principio de
  inmutabilidad obliga a resolverlo como ajuste en el período siguiente, y hay que escribirlo.
- **Cierre contable independiente del cierre de nómina**: son dos cierres, no uno. Afecta la
  máquina de estados de la planilla.
- **Archivo bancario de Davivienda y archivos gubernamentales de RAP, ISR, IHSS e INFOP.**
  Generar el archivo bancario es una acción de nivel compensación: el TXT lleva el monto por
  trabajador sí o sí, y por eso lo debe emitir RRHH y no el pagador (§12.7).
- **Pasivo laboral** por centro de costo, pedido explícitamente por Marcelo.
- **Firma del colaborador en el comprobante de pago**, dentro del portal y no por correo, para
  tener trazabilidad de que lo vio.
- **Multi-empresa en la planilla**: tres planillas separadas, numeración y logo por empresa.
  La columna `empresa_id` la aporta el Incremento 0.

---

## 10. Riesgos

| Riesgo | Mitigación |
|---|---|
| **Fuga de salarios por un `select('*')`** en IT Manager o en una consulta nueva de RRHH | Compensación en tablas satélite que IT nunca consulta + alcance obligatorio por tipos en toda función de consulta (§6) |
| **Cálculo de planilla equivocado** — toca dinero real y sueldos de personas | Parámetros versionados y validados por el contador; corrida en paralelo con el proceso actual durante al menos dos períodos antes de sustituirlo |
| **Historia contable alterada** por un recálculo retroactivo | Planilla cerrada inmutable con snapshot; los ajustes van en el período siguiente |
| **`rrhh_marcajes` crece sin control** | Índice por `(employee_id, fecha)` y particionado por año desde el diseño |
| **Migración de `dept` a `departamento_id`** rompe vistas de IT Manager | La columna `dept` se conserva y se sincroniza por trigger durante la transición |
| **Un módulo de 15 tablas se vuelve inmanejable** de una sola vez | Seis incrementos, cada uno entregable y usable por sí mismo |
| **Datos personales sin política de retención** — el expediente guarda identidad, salud y salarios | Definir retención y borrado antes del Incremento 1, no después |

---

## 11. Preguntas abiertas

1. **Periodicidad de la planilla**: ¿quincenal, mensual, o ambas según tipo de colaborador?
2. **Quién valida el cálculo**: ¿hay un contador o firma externa que apruebe los parámetros legales
   y firme la corrida en paralelo?
3. **Reloj marcador**: ¿existe hardware de marcaje hoy, o la asistencia se captura a mano? Cambia
   por completo el Incremento 4.
4. **El Excel actual de RRHH**: ¿qué tiene y en qué estado? Es la fuente de la migración inicial del
   expediente y define cuánto trabajo es el Incremento 1.
5. **Super admin y compensación**: ¿`is_super_admin` implica ver salarios, o RRHH es el primer módulo
   donde ese acceso se concede aparte? (§6)
6. **Cuentas de los colaboradores**: ~60 personas necesitan acceso para el autoservicio de consulta.
   ¿Se crean con el correo `@mpl.hn` en `portal_users` durante el Incremento 2?
7. **Retención de datos**: ¿cuánto tiempo se conserva el expediente de alguien que ya salió, y quién
   puede consultarlo?

---

## 12. Lo que aporta el demo de Legadmi (2026-06-24)

Fuente: `Legadmi-MPL: Demo RRHH — 2026-06-24 11:00 CST`, transcripción automática de Gemini
(1h09m). Participaron Marcelo Pedemonte Lara y Jeffrey Martínez por MPL, y Teresa Guzmán,
ejecutiva de Legadmi. **Todo lo atribuido a Legadmi son afirmaciones de un demo comercial, no
hechos verificados.** La transcripción es automática y trae errores de nombres propios
("LegatMi", "D vivienda" por Davivienda, "residuo de pago" por recibo de pago), así que las
cifras exactas conviene confirmarlas.

### 12.1 Datos de MPL que el demo dejó en firme

Esto es lo más valioso de la transcripción: no es información sobre Legadmi, es información
sobre MPL que no estaba en ninguna parte del repositorio.

| Dato | Valor | Qué resuelve |
|---|---|---|
| **Número de empresas** | **Tres.** MPL Asesores con 39 en nómina, más dos empresas con ~3 cada una. Todas en Honduras. | **Cambia el modelo de datos** (§12.2). El spec asumía una sola empresa. |
| **Periodicidad de la planilla** | **Quincenal**, con base de sueldo mensual. | Resuelve la Pregunta Abierta 1 de §11. |
| **Cómo se lleva hoy** | Excel. No hay sistema. | Resuelve la Pregunta Abierta 4 de §11: la migración inicial del expediente sale de un Excel. |
| **Reloj marcador** | **Ya existe hardware biométrico**, y hacen **interpretación humana** de las marcas ("es que él hoy tenía una reunión en la mañana"). | Resuelve la Pregunta Abierta 3 de §11, y fija un requisito de diseño (§12.4). |
| **Banco de pago** | Davivienda, con archivo TXT de dispersión bancaria. | Insumo del Incremento 5. |
| **Contabilidad** | QuickBooks. El asiento contable de nómina va por centro de costo. | Define el destino de la integración contable. |
| **Centros de costo** | Comercial y administrativo. | Confirma que `centro_costo` en `rrhh_departamentos` tiene uso real. |
| **Política de vacaciones** | "Las de ley nada más." | Simplifica: no hay política extra-legal que parametrizar. |
| **Aportes patronales nombrados** | Aporte, RAP e **INFOP**. | **INFOP faltaba en la tabla de §8.** Se agrega. |

### 12.2 El hallazgo estructural: MPL es multi-empresa

`employees` no tiene ninguna noción de empresa. Los 44 empleados del padrón conviven en una
sola tabla plana, y el spec entero se escribió asumiendo una sola razón social.

Con tres empresas, cada planilla, cada liquidación, cada constancia laboral y cada archivo
gubernamental es **por empresa**. Un empleado pertenece a una, y el aguinaldo de una empresa no
se mezcla con el de otra.

La consecuencia práctica es de secuencia, no de tamaño: **`empresa_id` es una columna de la capa
organizacional, o sea del Incremento 0.** Agregarla después obliga a migrar cada fila de
`rrhh_departamentos`, `rrhh_puestos` y `employees`, y a revisar cada consulta ya escrita. Ahora
es una columna nulable, una tabla de catálogo con tres filas y un backfill trivial (todos a MPL
Asesores). El resto del multi-empresa —planillas separadas, numeración por empresa, logo por
empresa en los documentos— vive en el Incremento 5, donde ya existe la planilla.

### 12.3 Requisitos nuevos que el demo reveló

Ninguno cambia el Incremento 0; todos son insumo de los incrementos 1 a 5.

- **Cartas y constancias con parámetros autocompletables.** Constancia salarial, contrato laboral
  y acciones de personal, generadas desde plantilla con los datos del expediente. El colaborador
  las **solicita** y RRHH las emite. Es el caso de uso de autoservicio más pedido en cualquier
  RRHH, y §9 solo lo mencionaba de pasada.
- **Préstamos con amortización**, visibles al colaborador para que no llame a RRHH a preguntar su
  saldo. No estaba en el spec.
- **Comprobante de pago con firma del trabajador**, dentro del portal y no por correo,
  precisamente para tener trazabilidad de que lo vio. Teresa fue explícita: por correo "no nos
  damos cuenta".
- **El colaborador propone cambios a su expediente y RRHH aprueba** antes de que se reflejen. Es
  un punto medio entre "solo consulta" y "autoservicio de escritura" que resuelve mejor la
  decisión de §2: el colaborador mantiene sus datos no sensibles al día sin poder alterar nada
  por su cuenta.
- **Pasivo laboral** (o "pasivo máximo teórico"): Marcelo lo pidió explícitamente. Es la
  provisión acumulada de cesantía, vacaciones y décimos a una fecha, con desglose por centro de
  costo. §7 tiene las provisiones pero no nombraba el reporte.
- **Conceptos de pago con banderas de comportamiento**: si es gasto o nómina, si suma o resta, si
  es costo directo o indirecto, sus cuentas contables de débito y crédito, y **si afecta el
  aguinaldo, las vacaciones y la liquidación**. Esas banderas son la diferencia entre un catálogo
  de conceptos que sirve y uno decorativo. §5.2 las tenía a medias.
- **Variación contable**: reasignar el costo de un colaborador a otro centro de costo por un
  período ("trabajó en comercial este mes, aunque es de administrativo"). Sofisticado, y Marcelo
  lo entendió al instante.
- **Feriados en el calendario**, para que el conteo de días hábiles de vacaciones sea correcto.
- **Información social**: cumpleaños del mes, aniversarios y nuevos ingresos. Cuesta poco y es lo
  que hace que la gente entre al portal.

### 12.4 El requisito que el demo dejó como advertencia

Teresa fue clara en que su sistema **no** hace interpretación humana de las marcas: si el horario
es de 8 a 5 y alguien marcó 8:30, descuenta los 30 minutos, sin excepción. MPL hoy hace
exactamente lo contrario: Jeffrey confirmó que se revisa entrada y salida y "se hace la gestión".

Para el Incremento 4 eso es un requisito, no un detalle: **la marca cruda y la incidencia
aprobada son dos cosas distintas.** El sistema importa las marcas del reloj, propone la
incidencia, y una persona la confirma, la ajusta o la descarta con su justificación. Un motor que
descuente automáticamente sería un retroceso frente al Excel actual.

### 12.5 Dónde el portal ya gana y dónde no

Marcelo le preguntó a Teresa si Legadmi tiene módulo de control de equipos y licencias. La
respuesta fue **"dotaciones"**: un registro de qué se le entregó a cada persona —laptop,
suministros, uniformes— con solicitud y aprobación. Es un acta de entrega, no gestión de activos.

Eso deja el mapa competitivo bastante nítido:

| | Portal AppsMPL | Legadmi (según el demo) |
|---|---|---|
| Inventario de equipos con serie, precio, estado y AnyDesk | **Existe y está en uso** | No: solo acta de entrega |
| Licencias con costo, ciclo de facturación y renovaciones | **Existe y está en uso** | No |
| Costo total por colaborador (salario + equipo + licencias) | Diseñado (§4.4) | Parcial: llega al costo de planilla con conceptos configurables |
| Tickets con SLA | **Existe y está en uso** | No |
| Onboarding/offboarding que cruza RRHH e IT | Diseñado (§4.2, §4.3) | No: son módulos separados |
| Motor de planilla, ISR/IHSS/RAP/INFOP, archivos gubernamentales | Por construir (Incremento 5) | **Su producto principal, 28 años, 18 países** |
| Archivo bancario y asiento contable | Por construir | Existe, con QuickBooks **sin confirmar** |
| Autogestión del colaborador | Diseñado | Existe y es maduro |
| Capacitaciones | No | Solo informativo, sin e-learning |

Y el marco que puso Marcelo al cerrar es el que importa: *"nosotros estamos viendo un ERP que se
está formando... queremos ver qué otros sistemas podemos complementar o hacer API a nuestro
ERP"*. No es una disyuntiva de todo o nada. La lectura honesta es que **la planilla es la pieza
donde comprar tiene más sentido y construir tiene más riesgo** —toca dinero, cambia por decreto
cada año y exige archivos gubernamentales con formato propio—, mientras que el expediente,
vacaciones, activos, licencias y el onboarding cruzado son justo donde el portal ya tiene la
mitad hecha y una integración externa no aportaría nada.

Eso no decide nada por sí solo: falta la propuesta comercial de Legadmi, que Teresa condicionó a
un formulario de levantamiento y de la que no quiso dar ni un estimado. Su modelo es costo único
de implementación por horas de consultoría, más suscripción por trabajador en el rango de 0 a
100. Cuando llegue, la comparación útil no es contra el costo de construir la planilla, sino
contra el costo de **mantenerla al día cada año** cuando cambien la tabla del ISR, los techos del
IHSS y el salario mínimo.

### 12.6 Preguntas de §11 que el demo resolvió

- **§11.1 Periodicidad:** quincenal, base mensual. **Resuelta.**
- **§11.3 Reloj marcador:** ya existe hardware biométrico y hoy la interpretación es humana.
  **Resuelta**, con el requisito de §12.4.
- **§11.4 El Excel de RRHH:** confirmado que la nómina se lleva en Excel y que no hay sistema.
  Falta ver el archivo, pero la fuente de la migración ya no es una incógnita.

Siguen abiertas §11.2 (quién valida el cálculo), §11.5 (super admin y compensación — resuelta
aparte en el plan del Incremento 0), §11.6 (cuentas de los colaboradores) y §11.7 (retención).

### 12.7 Lo que valida el diseño ya aprobado

Vale registrarlo porque son coincidencias independientes, no confirmación buscada:

- Legadmi tiene exactamente **dos roles en autogestión**: usuario, y supervisor con personal bajo
  su línea de mando, que ve las vacaciones, incapacidades y expediente **solo de su equipo**. Es
  el alcance `equipo` de §6, con otro nombre.
- **Marcelo preguntó dos veces** cómo evitar que contabilidad o el pagador vean los valores
  individuales de la planilla. Es la separación entre `can_approve` y `can_see_compensation` de
  §6, planteada por él sin que nadie la propusiera. Y añade un requisito: **generar el archivo
  bancario es una acción de nivel compensación**, porque el TXT lleva el monto por trabajador
  sí o sí.
- **Marcelo pidió el costo total del empleado** con celular y seguros incluidos, que es §4.4.
- La solicitud de vacaciones con saldo, calendario de hábiles y feriados, y flujo de aprobación
  por jefatura es, paso por paso, el Incremento 2.
