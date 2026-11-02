# Multiempresa para RRHH e IT Manager — diseño

Fecha: 2026-09-10
Estado: **diseño aprobado** — pendiente de plan de implementación
Rama: `docs/multiempresa`

---

## 1. El problema

MPL no es una empresa, es un grupo de empresas pequeñas: **MPL Asesores**, **AISA Asistencias**,
**ACC** y las que vengan. Cada una lleva sus cosas por separado y no deben mezclarse — su gente,
sus equipos, sus licencias, sus tickets y su historial. El portal, en cambio, nació asumiendo una
sola razón social, y hoy cualquiera con acceso a RRHH o a IT Manager ve todo lo de todas.

El comportamiento buscado es de tipo SaaS: aislamiento duro entre empresas, aunque todas sean del
mismo dueño. Con una excepción explícita — el consolidado del grupo para quien lo necesite.

### Lo que ya existe

| Pieza | Dónde | Qué aporta |
|---|---|---|
| `rrhh_empresas` (nombre, razón social, RTN, `es_principal`, `activo`) | `20260821000001_rrhh_catalogos.sql` | La identidad de la empresa ya está modelada |
| `empresa_id` en `employees`, `rrhh_departamentos`, `rrhh_puestos`, `rrhh_centros_costo` | idem y `20260825000000` | La columna existe y RRHH ya la muestra como catálogo |
| El **Alcance** de RRHH (`todos` / `equipo` / `propio`) | `lib/rrhh/alcance.ts` | El patrón exacto que este diseño copia: tipo marcado, módulo puro con tests, un solo punto donde se aplica el filtro |
| `portal_users` / `user_portal_access` / `portal_roles` | `20240110…`, `20240115…` | Acceso por portal y rol, con la pantalla de administración ya hecha |
| La franja de rol de RRHH | `app/portales/rrhh/layout.tsx` | El lugar natural para el selector de empresa |

### Lo que falta

- **La empresa no es un eje de permiso.** Un `analista_rrhh` con alcance `todos` ve las tres
  empresas y no hay forma de limitarlo.
- **IT Manager no conoce la empresa.** `assets`, `tickets` y `activity_log` no la tienen, y
  `licenses.company` es texto libre con default `MPL Asesores`.
- **No hay dónde crear una empresa.** Hoy se insertan a mano en el SQL Editor.

### La escala del cambio

Entre `lib/rrhh` y `lib/it-manager` hay **279 llamadas a `.from()` en 44 archivos**, sobre 39
tablas. Fuera de esos dos módulos solo las tocan **4 rutas API** (`/api/it-manager/*`); los otros
cuatro portales —Seguros, Reclamos, Órdenes de Trabajo y Soporte— no leen ninguna de estas tablas
y quedan intactos.

Inventario, para que el plan no tenga que volver a derivarlo:

```bash
grep -rho "\.from('[a-z_]*'" lib/rrhh lib/it-manager | sed "s/\.from('//;s/'//" | sort | uniq -c | sort -rn
```

Ese número es el que manda en el diseño. Filtrar 185 consultas a mano y confiar en la revisión es
exactamente el método con el que estos cambios fallan: el fallo típico no es una excepción, es una
fila de más en una pantalla que nadie volvió a mirar.

---

## 2. Decisiones tomadas

| Decisión | Elección | Motivo |
|---|---|---|
| Naturaleza del aislamiento | **Tenant duro por empresa** | Cada empresa del grupo lleva lo suyo y no se mezcla, aunque el dueño sea el mismo |
| Multi-empresa por usuario | **Sí, con selector, más "Todas las empresas" para quien lo tenga habilitado** | Soporte técnico, RRHH, gerencia y contabilidad necesitan el consolidado; el resto trabaja en una |
| Granularidad del acceso | **Un solo conjunto de empresas por usuario**, no por módulo | Una matriz usuario × módulo × empresa se mantiene a mano y es donde se cometen los errores. Lo que ve dentro de un módulo ya lo limita el rol |
| Cruces de equipos y licencias | **No existen** | Un activo y una licencia pertenecen a una empresa y solo se usan ahí |
| Traslado de personas | **Sí, es un caso real** | Alguien puede pasar de MPL Asesores a AISA |
| Historial de quien se traslada | **Se queda en la empresa donde ocurrió** | AISA no tiene por qué ver las incapacidades que la persona tuvo en MPL Asesores. Con la puerta abierta a cambiarlo (ver §8.4) |
| Liquidación o continuidad al trasladar | **Opcional, lo decide RRHH en cada traslado** | Depende de la negociación con el empleado; el sistema no puede elegirlo |
| Dónde se crean las empresas | **`/portales/admin`, solo super admin** | La empresa es infraestructura del portal, igual que un usuario |
| Nombre de la tabla | **`rrhh_empresas` no se renombra** | Cinco FK la referencian; el rename es riesgo de migración a cambio de nada funcional. Lo que cambia es de quién es conceptualmente |
| Dónde vive el filtro | **En TypeScript, no en RLS** | Todo el portal consulta con la service role key y RLS no interviene en ningún módulo. Ver §3.4 |

---

## 3. El modelo de acceso: el Ámbito

### 3.1 La tabla de acceso

```sql
create table user_empresa_access (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references portal_users(id) on delete cascade,
  empresa_id uuid not null references rrhh_empresas(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (user_id, empresa_id)
);

alter table portal_users
  add column puede_ver_consolidado boolean not null default false;
```

El acceso es **del usuario**, no del portal: el mismo conjunto de empresas aplica en RRHH, en IT
Manager y en lo que venga después. `puede_ver_consolidado` habilita la opción "Todas las empresas"
—soporte técnico, RRHH, gerencia y contabilidad—.

El **super admin no necesita filas**: ve todas las empresas activas, incluidas las que se creen
mañana. Sin esta regla, crear una empresa nueva la dejaría invisible para quien la acaba de crear.

### 3.2 El tipo

`lib/empresas/ambito.ts`, módulo **puro** con tests, mismo molde que `lib/rrhh/alcance.ts`:

```ts
declare const MARCA_AMBITO: unique symbol
interface Marca { readonly [MARCA_AMBITO]: 'lib/empresas/ambito' }

export type Ambito =
  | ({ tipo: 'una';    empresaId: string }    & Marca)
  | ({ tipo: 'varias'; empresaIds: string[] } & Marca)
```

La marca es un campo fantasma que solo este módulo puede producir. Sin ella el tipo sería
estructural y cualquiera podría escribir un ámbito a mano; con ella, el único camino para obtener
uno son las constructoras, y las llama el guard. No existe en runtime.

**`varias` es una lista explícita, nunca "sin filtro".** Es la decisión más importante de esta
sección. Si el consolidado fuera la ausencia de filtro, cualquier bug que perdiera el ámbito por
el camino mostraría todo a todos. Así, el consolidado de quien tiene acceso a dos empresas filtra
a esas dos aunque existan cinco, y perder el ámbito no compila.

`alcanceEquipo` lanza si la lista viene vacía; `ambitoVarias` hace lo mismo y por la misma razón:
un `in('empresa_id', [])` devuelve cero filas en el mejor caso y se malinterpreta como "sin
filtro" en el peor.

### 3.3 Un solo punto donde se aplica

```ts
export function aplicarAmbito<Q extends FiltrablePorEmpresa<Q>>(
  consulta: Q, ambito: Ambito, columna = 'empresa_id',
): Q
```

Espejo de `aplicarAlcance`, con el mismo builder declarado estructuralmente para que el módulo
siga siendo puro y testeable con un doble de prueba.

### 3.4 Por qué no RLS de Postgres

RLS es el lugar correcto para un filtro de tenant, y no se puede usar hoy: todo el portal consulta
con la **service role key**, que salta RLS por definición. Ponerlo ahí obligaría a cambiar antes el
modelo de conexión completo —autenticación de Supabase, propagación del JWT, revisión de los cinco
módulos—, que es un proyecto en sí mismo y mucho más grande que este. Queda anotado como el camino
correcto a futuro. Mientras tanto, el filtro vive en TypeScript y §9 explica cómo se garantiza que
no se escape ninguna consulta.

### 3.5 La empresa activa viaja en cookie, y el guard no le cree

El selector escribe una cookie con el `empresa_id`. El guard la lee y la **valida contra las
empresas que el usuario realmente tiene**. Cookie ausente, ilegible o apuntando a una empresa a la
que no tiene acceso → cae al valor por defecto, en este orden exacto:

1. Si tiene **una sola** empresa, esa.
2. Si tiene `puede_ver_consolidado`, el **consolidado** de sus empresas.
3. Si no, **la primera de sus empresas ordenadas por nombre**.

El paso 3 dice "de sus empresas" y no "la principal" a propósito: la empresa principal puede no
estar en su conjunto, y caer ahí sería mostrarle datos de una empresa a la que no tiene acceso.

Mismo criterio que `sidebarColapsado`: cualquier valor que no sea exactamente el esperado cae al
estado que no muestra de más.

### 3.6 Cómo se combina con el Alcance

En RRHH quedan dos filtros encadenados, y el orden ayuda a razonarlos:

- El **Ámbito** recorta *de qué empresas*.
- El **Alcance** recorta *de qué personas*.

Una jefatura de AISA ve `su equipo ∩ AISA`. Los dos guards (`requireRrhhPerms`,
`requireITManagerPerms`) devuelven el ámbito en su contexto, y ninguna consulta lo recibe por otro
camino.

**Un usuario sin ninguna empresa asignada no entra** a RRHH ni a IT Manager. No cae a "ve todo" ni
a "ve la principal": los dos son fallos silenciosos hacia el lado inseguro. Ve la misma pantalla de
configuración incompleta que ya existe para el caso `sin_vinculo` de RRHH, con su correo, para que
se pueda arreglar en dos clics.

---

## 4. Taxonomía de las tablas

No todas se comportan igual, y tratarlas parejo es lo que produce los errores.

### Grupo 1 — Tablas de hecho: llevan `empresa_id` y se quedan donde ocurrieron

**De IT Manager (5):** `employees`\* · `assets` · `licenses` · `tickets` · `activity_log`

**De RRHH, ligadas a una persona (12):** `rrhh_ausencias` · `rrhh_incapacidades` ·
`rrhh_evaluaciones` · `rrhh_amonestaciones` · `rrhh_contratos` · `rrhh_movimientos` ·
`rrhh_procesos` · `rrhh_documentos` · `rrhh_solicitudes` · `rrhh_periodos_vacaciones` ·
`rrhh_historial_laboral` · `rrhh_avisos_enviados`

**De RRHH, propiedad de la empresa y de nadie en particular (3):** `rrhh_politicas` ·
`rrhh_plantillas_contrato` · `rrhh_carpetas_archivo`

Estas tres últimas merecen su renglón porque son el caso más claro de todo el diseño y el más
fácil de olvidar: una política interna, una plantilla de contrato con la razón social y el RTN, y
la carpeta del reglamento interno **son de una empresa** y no tienen `employee_id` por el que
filtrarlas de rebote. Si no llevan `empresa_id`, AISA ve el reglamento de MPL Asesores.

Cuidado con el nombre del archivo `20260905000000_rrhh_archivos_empresa.sql`: ahí "empresa"
significa *archivos de la compañía* (en contraste con los del expediente personal), **no** el
tenant. No confundir una cosa con la otra al leer esa migración.

\* `employees.empresa_id` ya existe; pasa de nullable a obligatoria.

### Grupo 2 — Derivadas: heredan la empresa del padre

`license_assignments` (← `licenses`) · `ticket_comments` (← `tickets`) · `rrhh_proceso_tareas`
(← `rrhh_procesos`) · `rrhh_evaluacion_respuestas` (← `rrhh_evaluaciones`) · `rrhh_archivos`
(← `rrhh_carpetas_archivo`) · `rrhh_contratos_documento` (← `rrhh_contratos`)

Se filtran por el `id` del padre, que ya viene filtrado. Darles columna propia sería duplicar un
dato que puede desincronizarse.

> **Revisado el 2026-09-11: este grupo se disuelve.** El argumento de arriba no sobrevivió al
> Incremento 1. Filtrar por el padre es un **camino especial**, y cada camino especial de ese
> incremento —los archivos exentos, la co-ocurrencia por archivo, los joins embebidos— fue por
> donde se escapó un dato; la única fuga que llegó a `main` salió justamente de una derivada sin
> empresa (`license_assignments` en el Reporte de Costos).
>
> **Las derivadas reciben `empresa_id` propia** y se filtran como cualquier otra tabla, empezando
> por `license_assignments` y `ticket_comments` en el Incremento 2 (§9.1). Las cuatro de RRHH
> siguen el mismo criterio en el Incremento 3. La duplicación que este párrafo temía es aceptable
> mientras no haya cruces (§2); si algún día los hay, se agrega la propagación.

**`rrhh_comentarios` es el caso difícil y va aparte.** Es polimórfica: tiene FK anulables a
`rrhh_solicitudes` y a `rrhh_incapacidades`, y el padre real es el que venga con valor. No se
puede filtrar por "el padre" sin saber cuál es.

> **Revisado el 2026-11-01, al planificar el Incremento 3: lleva `empresa_id` propia**, como el
> resto de las derivadas. Resolver el padre en cada consulta —aunque fuera con una función del
> cliente con ámbito— es exactamente el camino especial que el párrafo de arriba acaba de descartar
> para las demás. Una sola regla, y el guardián la cubre sin excepciones.

### Grupo 3 — De ficha: viajan con la persona

`rrhh_expediente` · `rrhh_dependientes` · `rrhh_educacion`

No son hechos con fecha, son el estado actual de alguien: sus hijos, sus estudios, su ficha. Si se
traslada, esto lo acompaña. Se filtran vía `employee_id`, sin columna nueva.

### Grupo 4 — Catálogos que ya tienen empresa

`rrhh_departamentos` · `rrhh_puestos` · `rrhh_centros_costo`. Solo hay que empezar a filtrarlos.

### Grupo 5 — Catálogos del grupo, sin empresa

`rrhh_feriados` (son los feriados de Honduras) · `rrhh_parametros_legales` · `rrhh_competencias` ·
`rrhh_plantilla_tareas`.

### Grupo 6 — El registro de empresas y las vistas

`rrhh_empresas` no lleva `empresa_id`: **es** la empresa. Se filtra por otra regla —qué empresas
puede ver este usuario— y esa lectura vive en `lib/empresas/queries.ts`, no en el cliente con
ámbito.

`license_assignment_counts` (`20260821010000_it_manager_nucleo.sql`) es una **vista**, y merece
mención propia porque es el agujero menos visible de todo el cambio: agrega asignaciones de
licencias y hoy lo hace sobre todas las empresas. Ningún filtro sobre `licenses` o
`license_assignments` la alcanza — la vista ya resolvió su propio `select` antes de que el ámbito
entre en juego. En el Incremento 2 hay que **recrearla con `empresa_id` en el `select` y en el
`group by`**, y filtrarla como una tabla del grupo 1.

Regla general que se deriva de esto: **toda vista nueva sobre tablas del grupo 1 debe exponer
`empresa_id`.** Una vista que no lo exponga no se puede filtrar y no se nota que no se filtra.

---

## 5. El esquema

### 5.1 `empresa_id` es NOT NULL en el grupo 1

Es la decisión más importante del esquema. Una fila sin empresa es una fila que ningún filtro
alcanza y que por lo tanto nadie ve nunca — o peor, que aparece en el consolidado y en ningún otro
lado. Con NOT NULL, un `insert` que se olvide de la empresa falla ruidosamente en desarrollo en vez
de crear datos huérfanos en producción.

**Podemos permitírnoslo justamente porque hoy solo existe MPL Asesores**: el backfill es una línea
y queda completo por construcción. Dentro de seis meses, con tres empresas operando, esta migración
ya no sería posible sin limpieza previa.

FK con `on delete restrict`, y un índice por `empresa_id` en cada tabla del grupo 1: todas las
consultas van a filtrar por esa columna.

### 5.2 Verificaciones previas, a correr en el SQL Editor

Las migraciones de este repo se aplican a mano y el MCP de Supabase no alcanza este proyecto
(`mssdtyludtbjdijexunr`). Antes de la migración del Incremento 1:

```sql
-- Debe dar 0. Si no, hay que asignarle empresa a esas filas antes del NOT NULL.
select count(*) from employees where empresa_id is null;

-- Dice si licenses.company tiene valores que no sean MPL Asesores.
select company, count(*) from licenses group by company order by 2 desc;

-- Confirma que MPL Asesores existe y es la principal.
select id, nombre, es_principal, activo from rrhh_empresas;
```

Si `licenses.company` tiene valores distintos de MPL, el backfill los **respeta** en vez de
aplanarlos, cruzando el texto con `rrhh_normalizar_nombre`.

### 5.3 `licenses.company` no se borra en la misma migración

Se deja de leer en el Incremento 2 y se elimina en el 3. Si el backfill sale mal, el dato original
sigue ahí para reconstruirlo.

### 5.4 Cambios en `rrhh_empresas`

```sql
alter table rrhh_empresas
  add column codigo text not null default '';

create unique index rrhh_empresas_codigo_uq
  on rrhh_empresas (upper(btrim(codigo))) where btrim(codigo) <> '';
```

El **código corto** (`MPL`, `AISA`, `ACC`) existe porque con tres empresas hace falta
distinguirlas en una tabla apretada, en una etiqueta de estado y en un CSV exportado, y
"MPL Asesores S. de R.L. de C.V." no entra en ninguno de los tres.

Los campos de logo y numeración de planilla ya están previstos y quedan para el Incremento 5 de
RRHH, como estaba planeado.

### 5.5 Dos cosas que quedan como están

- **La numeración de tickets sigue siendo del grupo.** `ticket_number_seq` es global. Numerar por
  empresa obligaría a renumerar los tickets existentes, y un número que ya circuló en correos no
  se puede cambiar. Si hace falta, se agrega un prefijo visual (`AISA-1042`) sin tocar la secuencia.
- **`rrhh_empresas` no se renombra.** Ver §2.

---

## 6. El módulo de empresas

`/portales/admin/empresas`, tercera sección junto a Usuarios y Roles. El layout de
`/portales/admin` ya exige `is_super_admin` estricto, así que la restricción sale gratis y no hay
un segundo lugar donde equivocarse.

Campos: nombre, razón social, RTN, código corto, activa.

**No se borra una empresa, se desactiva.** Las FK son `on delete restrict`, así que borrar una
empresa con un solo empleado ya falla — pero fallaría con un error de Postgres en pantalla. Mejor
que la opción no exista: desactivar la saca de los selectores y de las altas nuevas, y deja intacto
el histórico. Una empresa del grupo puede cerrar; sus tickets y sus expedientes no dejan de haber
existido.

**La asignación de accesos** va en `/portales/admin/usuarios`, que ya existe: la lista de empresas
del usuario (casillas) y la casilla "Puede ver el consolidado del grupo".

---

## 7. El selector y el consolidado

**Va en la franja superior.** RRHH ya tiene una franja que dice "Estás viendo Recursos Humanos como
*analista* — su equipo (12 personas)". El selector de empresa va ahí, y la franja pasa a mostrarse
**siempre**, incluso para el admin total, que hoy no la ve. Saber en qué empresa estás parado no es
una advertencia de permisos limitados, es contexto que necesita todo el mundo — y quien ve las tres
es justamente quien más lo necesita. IT Manager gana la misma franja, que hoy no tiene.

Tres comportamientos:

1. **Con una sola empresa no hay selector**, solo el nombre. Es el caso de la mayoría de los
   usuarios y un desplegable de un elemento no aporta nada.
2. **Cambiar de empresa recarga.** Server action que reescribe la cookie y hace `revalidatePath`.
   **Nada de estado de empresa en el cliente**: si el filtro viviera en React, una pantalla que se
   olvidara de leerlo mostraría datos de otra empresa con el nombre correcto arriba. El servidor es
   el único que sabe en qué empresa estás.
3. **El consolidado se ve distinto.** Franja de otro color y una columna de empresa en cada tabla.
   Es lectura y comparación, no operación: **en consolidado no se crea nada**. Los botones de alta
   se desactivan con el texto "elegí una empresa para crear". Sin esto, la primera alta desde el
   consolidado obligaría al sistema a adivinar la empresa, y va a adivinar mal.

---

## 8. El traslado de personas

### 8.1 `empresa_id` sale del formulario de edición

Es lo primero y es más importante que el flujo. Hoy la empresa es un desplegable más en la ficha
del colaborador. Si se queda ahí, un cambio de dos clics deja a la persona en AISA con un
departamento de MPL Asesores, un puesto de MPL Asesores y una laptop de MPL Asesores asignada — las
tres violando el "no hay cruces". La empresa deja de ser editable y se cambia por un solo camino,
que valida.

Cuidado con `zod`: un esquema de edición con `.partial()` conserva los `.default()`, así que sacar
el campo del formulario no basta — hay que sacarlo del esquema de edición.

**El estado real de esto en cada módulo es distinto, y hay que tratarlo distinto:**

- **IT Manager ya no lo escribe, por accidente.** `empleadoCampos` en `lib/it-manager/schemas.ts`
  es una lista blanca y `z.object()` descarta sin avisar lo que no declara; `empresa_id` no está
  declarado. O sea que el invariante que este diseño quiere ya se cumple ahí — pero por omisión, no
  por decisión. En el Incremento 1 hay que **dejarlo por escrito**: un comentario que diga que
  `empresa_id` no va en esa lista a propósito y que se cambia solo por la acción de traslado. Sin
  eso, el próximo que "complete la lista blanca" reabre el agujero creyendo que arregla un olvido.
- **En RRHH hay que sacarlo de verdad**, del formulario y del esquema de edición del padrón.

Ojo con el contexto: en `empleadoCampos` faltan además `departamento_id`, `puesto_id`, `jefe_id` y
`tipo_contrato`, y por eso el `<select>` de departamento de IT Manager no guarda nada. **Es un bug
aparte y no se arregla en este proyecto** — pero como el Incremento 1 empieza a filtrar los
catálogos del grupo 4, conviene saber que ese formulario ya estaba roto antes de tocarlo, para no
atribuirle la falla al multiempresa.

### 8.2 El flujo

Server action guiada:

1. **Empresa destino y fecha del traslado.**
2. **La lista de lo que hay que resolver antes**, cada punto con su botón para resolverlo ahí mismo:
   - Equipos asignados → devolverlos. El activo es de la empresa que lo compró y no puede seguirlo.
   - Licencias asignadas → liberarlas, avisando cuántas unidades quedan libres en la origen.
   - Departamento, puesto y centro de costo → elegir los de la destino; los actuales no existen ahí.
   - Si es jefe de alguien → reasignar a su equipo, o quedarían reportando a otra empresa.
   - Solicitudes de vacaciones pendientes → resolverlas o cancelarlas. Una solicitud aprobada
     después del traslado la estaría aprobando una empresa que ya no es su empleadora.
3. **Se escribe el movimiento** en `rrhh_movimientos`, que ya tiene el tipo `traslado` previsto,
   con empresa anterior y nueva en `valor_anterior` / `valor_nuevo`.
4. **Se actualiza `employees.empresa_id`.** Desde ese momento todo lo nuevo se genera en la destino;
   lo viejo se queda en la origen.

Es una **lista de verificación, no un bloqueo**. La alternativa —"no se puede trasladar, andá a
arreglar cinco cosas en cuatro pantallas"— es cómo se consigue que la gente deje de usar el
traslado y edite la base a mano.

### 8.3 Liquidación o continuidad: lo decide RRHH en cada traslado

`rrhh_periodos_vacaciones` calcula el derecho del artículo 346 por año de servicio contando desde
la fecha de ingreso. Un traslado abre dos caminos con números distintos:

- **Con liquidación** — se cierra el período en la origen, se pagan los días pendientes, y en la
  destino la antigüedad arranca de cero.
- **Con continuidad** — la antigüedad sigue corriendo y el saldo de días cruza con la persona.

La acción **pregunta cuál de los dos** y guarda la respuesta en el movimiento. No es una
configuración global: depende de la negociación con el empleado, y eso lo sabe RRHH, no el sistema.

Y `employees` lleva **dos fechas**: ingreso al grupo e ingreso a la empresa actual. Con las dos,
cualquiera de los dos cálculos es posible después, y el reporte de antigüedad puede decir la verdad
completa — "12 años en el grupo, 2 en AISA".

### 8.4 La puerta abierta al historial continuo

El historial se queda donde ocurrió, pero eso puede cambiar. Por eso el filtro se concentra en
`aplicarAmbito` y en el cliente con ámbito (§9): abrirlo mañana es cambiar una regla en un lugar,
no recorrer treinta consultas.

---

## 9. Cómo se garantiza el aislamiento

Esta sección decide si el multiempresa aísla de verdad o solo lo parece. La respuesta no es
disciplina ni revisión: es **hacer que lo incorrecto sea difícil de escribir**.

### 9.1 El cliente con ámbito

> **Diseñado en detalle el 2026-09-11, después de ejecutar el Incremento 1.** Lo que sigue
> reemplaza el boceto original de esta sección; el cambio de fondo está en el punto 2.

Hoy toda consulta empieza con `getSupabase().from('assets')`. En RRHH e IT Manager eso deja de ser
posible: `clienteConAmbito(ambito)` pasa a ser la única puerta a la base.

```ts
const db = clienteConAmbito(ambito)

db.tabla('assets')                  // lectura: el builder YA viene filtrado por empresa_id
db.insertar('assets', { ... })      // alta: inyecta empresa_id; LANZA en consolidado
db.escribir('assets', id)           // update/delete acotado que FALLA si toca cero filas
```

Los tres verbos existen por separado porque los tres modos de falla son distintos:

1. **Leer sin filtro** devuelve filas de otra empresa. Es la fuga obvia.
2. **Insertar sin empresa** deja una fila que ningún filtro alcanza, o en la empresa equivocada.
   El llamador no elige la empresa: la pone el ámbito. En consolidado no hay una empresa que
   elegir, así que lanza — es la barrera real detrás de los botones deshabilitados de §7.
3. **Escribir acotado y tocar cero filas devuelve `error: null`.** Esto no estaba en el diseño
   original y apareció unas diez veces en el Incremento 1: la fila estaba fuera del ámbito, el
   `update` no hacía nada, la acción devolvía éxito y **escribía un renglón en la bitácora sobre
   algo que nunca pasó**. `db.escribir()` comprueba que haya tocado la fila y devuelve
   "no existe o está fuera de tu ámbito" si no.

#### Las tablas derivadas llevan su propia `empresa_id`

Cambio respecto del diseño original, que las había puesto en el grupo 2 sin columna, filtradas a
través del padre. `license_assignments` y `ticket_comments` **reciben `empresa_id`** y se filtran
igual que todas las demás.

El motivo es lo que enseñó el Incremento 1: **cada camino especial fue una fuga.** Los archivos
exentos, la co-ocurrencia por archivo, los joins embebidos — en los tres casos la regla distinta
fue por donde se escapó el dato, y el reporte de costos se escapó justamente por una derivada sin
empresa. Una sola regla aplicada a seis tablas se verifica; dos reglas bien razonadas se olvidan.

El costo es dato duplicado que podría desincronizarse, y es aceptable: una licencia no cambia de
empresa porque no hay cruces (§2). Si algún día los hubiera, la propagación se agrega entonces.

#### Por qué esto cierra los joins embebidos

Hay **36 joins** de la forma `employee:employees(...)` en el repo, y son invisibles para cualquier
regla textual sobre `.from()`: así se escapó la única fuga que llegó a `main` en el Incremento 1.

No hacen falta reglas nuevas para ellos. Casi todos son decorativos —traen `first_name, last_name`
para pintar un nombre al lado de una fila— y la puerta de entrada al dato es la fila **padre**, no
el embebido. Con toda tabla padre filtrada, el embebido queda seguro **por inducción**. El caso
peligroso era exactamente el padre sin empresa, y la sección anterior lo elimina.

### 9.2 El test que recorre el repo

Falla si aparece un `getSupabase().from('<tabla de tenant>')` fuera del cliente con ámbito. Se
escribe **comprobando comportamiento y no recortando texto del fuente**: los que parten el fuente
por líneas en blanco ya fallaron acá en Windows por los saltos de línea CRLF.

> **Historia de esta regla, que conviene no repetir.** El Incremento 1 la escribió así y **no podía
> pasar nunca**: sin el envoltorio, la arquitectura deja el `.from()` en el archivo y le aplica
> `aplicarAmbito` a continuación, así que el test marcaba como infracción hasta a los archivos
> correctamente migrados. Hubo que bajarla a **co-ocurrencia por archivo** —el archivo debe
> mencionar `aplicarAmbito`—, que es mucho más débil: un archivo con diez consultas y un solo
> `aplicarAmbito` pasa, y durante la ejecución apareció un caso real aprovechando ese hueco.
>
> **El Incremento 2 la devuelve a la forma estricta**, que ahora sí es alcanzable porque el
> `.from()` desaparece de los dos módulos. Es la verificación POR CONSULTA que el Incremento 1 no
> pudo tener.

Dos correcciones más que la ejecución del Incremento 1 dejó pendientes:

- **`DIRS` incluye `app/`.** Hoy son solo `lib/rrhh` y `lib/it-manager`, así que una consulta en
  una ruta de API o en un `page.tsx` no la mira nadie — y ahí vivía la única fuga que llegó a
  `main`.
- **Las exenciones se revisan.** Quedan dos de `employees` (`lib/rrhh/guard.ts`, que resuelve el
  vínculo correo→empleado antes de que exista un ámbito, y `lib/rrhh/padron-actions.ts`, donde el
  chequeo de correo duplicado debe mirar todo el grupo). Con el envoltorio, hay que confirmar que
  siguen siendo necesarias y que la exención es de la consulta y no del archivo entero.

### 9.3 La prueba de aislamiento, a mano

Es la que cuenta, porque el fallo típico no es una excepción sino una fila de más:

1. Crear AISA con un empleado, un equipo y un ticket.
2. Entrar con un usuario que **solo** tenga AISA y recorrer las nueve pantallas de RRHH y las once
   de IT Manager: no debe aparecer ni una fila de MPL Asesores.
3. El inverso: un usuario solo de MPL no debe ver nada de AISA.
4. Un usuario con consolidado ve las dos, con la columna de empresa, y no puede crear nada.

---

## 10. Incrementos

**Incremento 1 — Cimientos.** `user_empresa_access`, `puede_ver_consolidado`, `codigo` en
`rrhh_empresas`, `empresa_id` NOT NULL en `employees`. `lib/empresas/` con el Ámbito puro. El CRUD
en `/portales/admin/empresas`, la asignación por usuario, el selector y la franja. Filtra
`employees` y los catálogos del grupo 4. **Al terminar ya se pueden crear AISA y ACC de verdad** —
es el incremento que desbloquea todo lo demás.

> **Corrección (2026-09-10, durante la ejecución):** este incremento decía también
> `clienteConAmbito`, y **no se construyó**. El motivo: con una sola tabla migrada (`employees`),
> un envoltorio sobre un solo caso es una abstracción escrita antes de tener con qué justificarla.
> En su lugar, cada consulta aplica `aplicarAmbito` explícitamente y el test guardián verifica
> **co-ocurrencia por archivo** (§9.2).
>
> Eso tiene un costo que hay que tener presente y que se descubrió ejecutando: la co-ocurrencia
> **no verifica que todas las consultas de un archivo estén filtradas**, solo que el archivo conoce
> el ámbito. Un archivo con diez consultas y un solo `aplicarAmbito` pasa — y durante la ejecución
> ya apareció un caso real aprovechando justamente ese hueco (`getSaldosDelPadron`).
>
> **La verificación por consulta exige el envoltorio, y por eso el `clienteConAmbito` pasa a ser la
> PRIMERA tarea del Incremento 2**, donde además entran cuatro tablas más y con ellas el segundo y
> el tercer caso de uso que lo justifican.

**Incremento 2 — IT Manager.** Diseñado en detalle el 2026-09-11 (ver §9.1 y §9.2).

Alcance medido, no estimado: **64 consultas directas** sobre seis tablas (`assets` 21, `tickets` 11,
`licenses` 10, `activity_log` 10, `license_assignments` 10, `ticket_comments` 2), **36 joins
embebidos** y **4 rutas API**.

Cinco pasos, en este orden:

1. **`clienteConAmbito`** (§9.1) y migrar `employees` a él. Va primero porque es la forma en que se
   escribe todo lo demás; hacerlo al final obligaría a reescribir lo recién migrado.
2. **Esquema**: `empresa_id` NOT NULL en las seis tablas —las cuatro de hecho **y las dos
   derivadas** (§9.1)—, con backfill **todo a MPL Asesores**: las otras dos empresas del grupo no
   tienen ni un empleado. Se elimina `licenses.company`, que quedó sin leer desde el Incremento 1.
3. **Las 64 consultas** al cliente con ámbito, incluidas las 4 rutas API.
4. **La vista `license_assignment_counts` recreada con `empresa_id`** (§4, grupo 6), la validación
   de no-cruce al asignar equipo o licencia, y **el Reporte de Costos acotado a la empresa activa**
   —hoy muestra el gasto y el catálogo de licencias de todo el grupo—.
5. **El guardián estricto** (§9.2): cero `.from()` directo, con `app/` incluido en sus directorios.

Decisiones tomadas con el usuario el 2026-09-11:

| Pregunta | Decisión |
|---|---|
| ¿Las derivadas llevan `empresa_id` propia? | **Sí** — una sola regla para las seis tablas. El motivo, en §9.1 |
| ¿El Reporte de Costos qué muestra? | **Solo la empresa activa**, coherente con el resto del portal |
| ¿A qué empresa va el backfill? | **Todo a MPL Asesores**, sin deducirlo del empleado |

**Incremento 3 — RRHH, tablas de hecho.** `empresa_id` en las **15** tablas de hecho de RRHH (las
12 ligadas a una persona y las 3 que son propiedad de la empresa), más las derivadas; el
encadenado Ámbito ∩ Alcance; el consolidado. (`licenses.company` ya se eliminó en el Incremento 2.)

Es el incremento más grande de los cuatro.

**Alcance medido el 2026-11-01, no estimado** — contado sobre `main` en `d35ad7d`:

| | |
|---|---|
| Consultas directas | **177** sobre 20 tablas |
| Archivos | **48** |
| Las más pesadas | `rrhh_ausencias` 28 · `rrhh_solicitudes` 19 · `rrhh_incapacidades` 15 · `rrhh_documentos` 14 · `rrhh_contratos` 13 |

El número creció bastante desde que se escribió este diseño: Trámites, Casos, Permisos guiados y
la Analítica se construyeron encima de estas tablas y son consumidores nuevos de ellas.

Decisiones tomadas con el usuario el 2026-11-01, antes de planificar:

| Pregunta | Decisión |
|---|---|
| ¿De dónde sale el `empresa_id` del backfill? | **De la persona** (`employee_id` → su `empresa_id`) en las 12 ligadas a alguien; a MPL Asesores en las 3 que no tienen persona. Hoy da lo mismo —las 15 personas son de MPL— pero deja el dato correcto si algún día se carga histórico de otra empresa |
| ¿`rrhh_comentarios`, polimórfica, cómo se filtra? | **Columna propia**, como el resto de las derivadas. Deroga lo que decía §4: resolver el padre en cada consulta es un camino especial más, y este diseño ya aprendió que cada camino especial es por donde se escapa un dato |
| ¿Un PR o dos? | **Dos.** Expediente y ausencias primero; archivos, plantillas y políticas después. 177 consultas en un solo PR no se revisan de verdad |

> **Corrección (2026-11-02, al cerrar el PR 1): la fila «¿Un PR o dos?» de arriba queda derogada en
> cuanto al corte.** Seguían siendo dos PR, pero no por donde decía la tabla («expediente y ausencias
> primero; archivos, plantillas y políticas después»). El PR 1 fue **solo ausencias**: las seis
> tablas `rrhh_ausencias`, `rrhh_solicitudes`, `rrhh_incapacidades`, `rrhh_periodos_vacaciones`,
> `rrhh_comentarios` y `rrhh_avisos_enviados`, con **69 consultas** y su guardián. El expediente
> pasó al PR 2. Reparto real:
>
> | | Contenido | Consultas |
> |---|---|---|
> | **PR 1** | Las seis tablas de ausencias | **69** |
> | **PR 2** | Expediente, desempeño, procesos, archivos y las tablas de empresa | **108** |
>
> 69 + 108 = 177, el total medido el 2026-11-01. El PR 2 se planifica desde este reparto, no desde la
> fila vieja de la tabla.

**Incremento 4 — Traslado de personas.** La acción guiada, las dos fechas de ingreso, la opción de
liquidación o continuidad, `empresa_id` fuera del formulario de edición.

2 y 3 son independientes entre sí y se pueden invertir. 4 depende de 3.

---

## 11. Despliegue

**El riesgo operativo más grande no es el código, es el orden.** Las migraciones se aplican a mano
en el SQL Editor de Supabase. Si el código sale antes que el SQL, cada consulta filtra por una
columna que no existe y los dos módulos quedan caídos.

Cada incremento se despliega en dos pasos explícitos:

1. Correr el SQL y **verificarlo** con una consulta de comprobación.
2. Recién entonces mergear el PR.

Otras notas operativas que ya costaron tiempo en este repo:

- `npm run build` local da falsos verdes: verificar en un worktree limpio con `npm ci`.
- Al mover rutas de `app/`, `tsc` da TS2307 falsos: borrar `.next` y compilar de nuevo primero.
- 4 tests de `rrhh/edicion` fallan en `main` desde antes del 2026-09-07; son preexistentes.
- `gh` y `git` sin `GITHUB_TOKEN` en el entorno, para no salir con la cuenta equivocada.

---

## 12. Lo que queda afuera

- **RLS en Postgres.** El camino correcto, imposible hoy sin cambiar el modelo de conexión entero.
- **Numeración de tickets por empresa.** Ver §5.5.
- **Logo y planilla por empresa.** Los campos ya están; se llenan en el Incremento 5 de RRHH.
- **Préstamos de equipo entre empresas.** No existen hoy; se pueden agregar después sin rehacer nada.
- **Los otros cuatro portales.** Seguros, Reclamos, Órdenes de Trabajo y Soporte siguen igual.
- **Historial continuo al trasladar.** Decidido que no; §8.4 explica por dónde se abre si cambia.
