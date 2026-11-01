# Google Workspace en IT Manager — configuración

> **Antes de desplegar esta rama: corré la migración `supabase/migrations/20261002000000_licencias_google_sku.sql`
> en el SQL Editor de Supabase. Primero la migración, después el despliegue. Nunca al revés.**
>
> No es una cuestión de prolijidad. `createLicense` inserta el objeto completo que sale del esquema,
> y ese esquema ahora siempre incluye `google_sku_id`. Si el código sale antes de que exista la
> columna, **falla el alta de cualquier licencia** — también las que no tienen nada que ver con
> Google (Microsoft, Adobe, lo que sea). En cambio, con la migración corrida y el código viejo
> todavía desplegado no se rompe nada: la columna es opcional.

Esta integración deja de ser código y pasa a funcionar recién cuando alguien completa seis pasos
manuales: uno en Google Cloud, uno en cada tenant de Google Workspace, y uno en la base de datos.
Sin ellos, cualquier acción sobre Google (alta, reseteo, suspensión, códigos) devuelve un 403 y no
hace nada más.

Este documento asume que quien lo sigue **no participó de construir la integración**. Cada paso
dice qué hacer y cómo confirmar que salió bien.

## 1. Proyecto de Google Cloud

1. Entrar a [console.cloud.google.com](https://console.cloud.google.com) con `soportetecnico@mpl.hn`
   (la cuenta de servicios del portal — ver la nota de memoria "Cuenta de servicios").
2. Crear un proyecto nuevo, o reusar uno existente si ya hay uno para el portal. El nombre no
   importa para el código; solo tiene que quedar identificable como "el proyecto de IT Manager /
   Google Workspace" para quien lo administre después.

## 2. Habilitar las APIs

Dentro de ese proyecto, en **APIs y servicios → Biblioteca**, buscar y habilitar:

- **Admin SDK API** (alta, reseteo, suspensión, códigos de respaldo — todo lo que pega contra
  `admin.googleapis.com`).
- **Enterprise License Manager API** (las licencias asignadas que se ven en la ficha del
  empleado y en el panel de huérfanos).
- **Google Calendar API** (los eventos de ausencias aprobadas de los permisos de RRHH, en el
  calendario de cada colaborador y en el calendario compartido «Ausencias MPL»).

Si falta alguna, las llamadas correspondientes devuelven 403 aunque la delegación del paso 4 esté
bien hecha — son candados independientes.

## 3. Service account y llave JSON

1. **IAM y administración → Cuentas de servicio → Crear cuenta de servicio.**
2. Cualquier nombre descriptivo sirve (ej. `it-manager-google-workspace`). No hace falta asignarle
   roles de IAM en el proyecto: los permisos reales se los da cada tenant en el paso 4, no este
   proyecto.
3. Una vez creada, **Claves → Agregar clave → Crear clave nueva → JSON**. Se descarga un archivo
   una sola vez; si se pierde hay que generar una clave nueva (la vieja se puede revocar).
4. Anotar dos valores de ese JSON, porque son los que van al paso 5:
   - `client_email` → va en `GOOGLE_SA_EMAIL`.
   - `private_key` → va en `GOOGLE_SA_PRIVATE_KEY`.
5. Anotar también el **client ID numérico** de la cuenta de servicio (una cadena de dígitos larga,
   visible en el detalle de la cuenta de servicio, sección "Delegación de todo el dominio" /
   "Domain-wide delegation", o en el campo `client_id` del mismo JSON). Ese número es el que se usa
   en el paso 4 — **no** el `client_email`.

## 4. Delegación de todo el dominio, en cada tenant

Este paso se repite **una vez por cada tenant de Google Workspace** que vaya a usar el portal (uno
por empresa que tenga Workspace propio).

1. Entrar a `admin.google.com` como super admin de ese tenant.
2. **Seguridad → Acceso y control de datos → Controles de API → Delegación de todo el dominio**
   (en inglés: Security → Access and data control → API controls → Domain-wide delegation).
3. **Agregar nuevo**. En "ID de cliente" pegar el client ID numérico del paso 3. Si ese client ID
   **ya tiene una entrada** (el tenant ya estaba configurado), no se agrega otra: se **edita** la
   existente.
4. En "Ámbitos OAuth" pegar exactamente estos cuatro (la lista de `SCOPES` en `lib/google/llave.ts`),
   separados por coma, sin espacios extra ni saltos de línea:

   ```
   https://www.googleapis.com/auth/admin.directory.user,https://www.googleapis.com/auth/admin.directory.user.security,https://www.googleapis.com/auth/apps.licensing,https://www.googleapis.com/auth/calendar.events
   ```

   **Al editar, pegar siempre la lista COMPLETA de cuatro.** Lo que se pega reemplaza la lista
   anterior: pegar solo `calendar.events` deja afuera los otros tres y tumba IT Manager (altas,
   reseteos, suspensiones, licencias). Los tres primeros los usa IT Manager suplantando a
   `admin_subject`; `calendar.events` lo usan los permisos de RRHH para escribir las ausencias
   aprobadas, solo y por separado (el código pide cada parte en su propio token, así que mientras
   Calendar no esté autorizado, IT Manager sigue andando).

5. Autorizar. La consola de Google no avisa si un scope está mal escrito: simplemente esa llamada
   específica va a fallar más adelante con 403. Si algo no funciona después, este es el primer
   lugar para volver a revisar carácter por carácter.
6. Para los permisos de RRHH, en Google Calendar: crear el calendario «Ausencias MPL» y
   compartirlo con **la cuenta configurada como administradora de la integración** (el
   `admin_subject` de la empresa en `google_tenants`) con el permiso **"Hacer cambios en los
   eventos"**. Los eventos del calendario compartido se escriben suplantando a ESA cuenta: si se
   comparte con otra, Google los rechaza. Después, un super admin pega su ID (Configuración del
   calendario → Integrar el calendario → ID del calendario, termina en
   `@group.calendar.google.com`) en RRHH → Catálogos → Calendario compartido de ausencias.

## 5. Variables de entorno

Cargar estas dos variables:

- `GOOGLE_SA_EMAIL` — el `client_email` del JSON del paso 3.
- `GOOGLE_SA_PRIVATE_KEY` — el `private_key` del JSON del paso 3, **con los `\n` literales**
  (el módulo que la lee la normaliza; no hace falta convertirla a una sola línea a mano, pero sí
  pegarla completa, incluyendo las líneas `-----BEGIN PRIVATE KEY-----` / `-----END PRIVATE KEY-----`).

Dónde cargarlas:

1. **Vercel** → Project Settings → Environment Variables → agregar ambas en los **tres entornos**
   (Production, Preview, Development).
2. **`.env.local`** (no se commitea) → agregar ambas para poder correr el portal en la máquina de
   desarrollo. Ver `.env.example` en la raíz del repo para el formato esperado.

## 6. Una fila en `google_tenants` por empresa

La tabla la crea la migración `supabase/migrations/20260927000000_google_workspace.sql`. Esa
migración **hay que correrla a mano en el SQL Editor de Supabase**: el MCP de este proyecto no
llega a esta base (ver la nota de memoria "Supabase: el MCP no alcanza el portal" — el proyecto es
`mssdtyludtbjdijexunr` y no está en esa cuenta).

Una vez corrida la migración, insertar una fila por cada empresa que tenga Workspace, con
`empresa_id` real (buscarlo en `rrhh_empresas`):

```sql
insert into google_tenants (empresa_id, dominio, admin_subject, ou_por_defecto)
values (
  '00000000-0000-0000-0000-000000000000',  -- reemplazar por el id real en rrhh_empresas
  'ejemplo.hn',                             -- el dominio del Workspace de esa empresa
  'admin@ejemplo.hn',                       -- a quién se hace pasar la service account en ese tenant
  '/'                                       -- OU por defecto para las cuentas nuevas; '/' es la raíz
);
```

Notas sobre las columnas:

- `admin_subject` no es una credencial: es el nivel de privilegio con el que actúa el portal en
  ese tenant (debe ser un admin real de ese Workspace, para que la impersonación tenga permiso de
  hacer lo que el Admin SDK le pide).
- Una empresa **sin** fila en `google_tenants` no es un error: el portal simplemente no le ofrece
  estas acciones, y el panel de huérfanos se lo dice explícitamente en vez de fallar.

## La empresa de las filas de Google en `activity_log`

**Hecho al mergear multiempresa (Incremento 2).** `activity_log` ya lleva `empresa_id`, y las seis
acciones de Google (`altaGoogle`, `suspenderGoogle`, `reactivarGoogle`, `cerrarSesionesGoogle`,
`resetearGoogle`, `codigosGoogle`) lo escriben: cada una arma su `clienteConAmbito(ambito)` y llama
a `logActivity` con la forma de seis argumentos.

La empresa que se guarda es la del **empleado afectado** (`ctx.empleado.empresa_id`), nunca el
ámbito activo de quien opera. Es la regla general del log —un renglón pertenece a la empresa de la
cosa que cambió— y acá importa especialmente: un admin con ámbito consolidado puede operar sobre
gente de varias empresas en la misma sesión, así que atribuir el renglón a "su" empresa dejaría la
bitácora mintiendo sobre a quién se le tocó la cuenta.

## Qué sí y qué no muestra el panel de licencias

La API de licenciamiento de Google (Enterprise License Manager) informa **asignaciones**, no
**inventario**: puede decir a quién está asignada una licencia, pero no cuántas licencias compró
la empresa ni cuántas quedan libres. Por eso el portal **no** promete algo como "licencias pagas
sin dueño" — esa cifra no existe en la respuesta de Google.

Lo que sí puede mostrar, y muestra en el panel de huérfanos, es una licencia que sigue asignada a
alguien que ya no trabaja en la empresa (la lista "Cuentas activas de personas que ya salieron").
Esa comparación no necesita saber cuántas licencias hay en total: solo cruza a quién está asignada
cada una contra quién sigue activo en `employees`.

## Licencias de Google: cómo enlazarlas y qué esperar

Esta sección explica cómo se relaciona el módulo de licencias del portal con lo que Google tiene
realmente. Leela antes de cargar el primer SKU.

### El total de puestos lo cargás vos

El "total" de cada licencia (el campo **Unidades** del formulario, `total_units` en la base) **lo
escribe el operador**. Google no lo expone: la API de licenciamiento dice a quién está asignada cada
licencia, pero no cuántas compraste. Si en la consola de Google comprás o das de baja puestos y no
tocás el portal, el total del portal queda viejo y nadie avisa. Cuando cambies la cantidad en
`admin.google.com`, cambiala también en la licencia del portal.

Lo que **sí** viene de Google es el consumo: en una licencia enlazada, la barra de uso muestra
"N/M" y debajo dice "Asignadas en Google". Ese N es real; el M es lo que vos declaraste. Hay UN
número de uso por licencia, y su fuente siempre está a la vista: con SKU y dato de Google manda
Google (y el ahorro potencial se calcula sobre ese número); con SKU pero sin dato de Google (la API
no contestó, o nadie tiene ese plan todavía) la barra dice "Registro del portal (sin dato de Google)"
y **no se muestra ahorro**, porque el registro del portal puede decir 0 con todos los puestos
ocupados. Una licencia sin SKU (Adobe y compañía) sigue usando el registro del portal, sin etiqueta.

La misma regla vale en **Renovaciones** ("N asignados según Google"), en la ficha de **Usuarios**
("Asignar licencia") y en el paso de licencias del **asistente de alta**. En las dos últimas la cifra
decide si una licencia se puede elegir, y hay DOS fuentes que pueden rechazarla: Google, y el
registro del portal (el servidor valida el cupo al asignar contra el registro, no contra Google). Por
eso **se ofrece sólo si las dos tienen lugar**, y se rotula con la que limita: "(6 disponibles según
Google)", "(2 disponibles según el registro del portal, que es el que valida el cupo)", "(sin cupo
según Google)". Una licencia sin cupo no desaparece del selector de Usuarios: queda deshabilitada y
dice por qué; en el asistente se ve en gris con "Sin cupo ...". Si Google no contestó, se usa el
conteo del portal, con la etiqueta "según el registro del portal, sin dato de Google", y no se
bloquea nada que el registro del portal permitiera. Si Google y el registro no coinciden y no te
deja asignar, corregí el registro (o el total) para que coincidan.

### Suspender no libera la licencia

En Google, una cuenta suspendida **sigue ocupando su licencia y se cobra igual que una activa**.
Por eso el formulario de suspender trae marcada la casilla "Liberar la licencia para asignarla a
otra persona". Si la dejás marcada, el portal suspende la cuenta y después le quita la licencia. Si
la desmarcás, la cuenta queda suspendida y pagando.

Al **reactivar**, la licencia **no vuelve sola**: el portal avisa que hay que reasignarla, y se
reasigna a mano desde la ficha (selector "Licencia a asignar").

### En plan anual solo se puede asignar hasta lo comprado

Con un plan anual, Google no deja asignar más puestos que los comprados, y rechaza el intento. Si
el operador ve el mensaje del portal sobre el **total declarado**, lo más probable es que el total
cargado en el portal esté desactualizado (compraste puestos y no lo actualizaste, o al revés).
Primero revisá cuántos puestos tenés en `admin.google.com` y corregí el total en el portal; recién
después sospechá de otra cosa.

> **El código con el que Google rechaza por falta de puestos está adivinado.** El portal supone
> HTTP **412** con razón **`conditionNotMet`**, y exige **las dos cosas a la vez**. Si el rechazo
> real viene con otro código u otra razón, el operador va a ver el mensaje crudo de Google en
> lugar de la explicación sobre el total declarado. Está aislado en
> `lib/google/licencias-escritura.ts`, en las constantes `STATUS_SIN_PUESTOS` y
> `RAZON_SIN_PUESTOS`. El paso 6 de la verificación manual de más abajo existe para averiguarlo:
> anotá el código **y la razón** exactos.

### Cómo enlazar una licencia con su SKU

Cada licencia del portal se enlaza con un plan de Google a través de su **SKU**, que es el
identificador numérico del plan. El portal lo guarda en `google_sku_id`.

1. En **IT Manager → Licencias**, abrí la licencia (o creala) y andá al campo **SKU de Google**.
2. El selector lista los planes que Google reporta **porque alguien ya los tiene asignados**. Si el
   plan que buscás está en la lista, elegilo por su nombre y listo.
3. Si el plan **no** aparece —típico de uno recién comprado que nadie tiene todavía—, elegí
   "Otro (escribirlo)" y escribí el SKU a mano. El SKU se ve en la consola de Google, en
   **Facturación → Suscripciones**, y es un número (el campo muestra `1010020020` de ejemplo).
4. Una licencia que no es de Google se deja en "No es una licencia de Google". Es la mayoría.
5. Dos licencias de la misma empresa **no pueden** apuntar al mismo SKU (lo impide un índice único
   en la base). Si el portal rechaza el guardado por eso, ya hay otra licencia enlazada a ese SKU.

Una vez enlazada, el SKU alimenta dos cosas: la línea de consumo real de la licencia, y el selector
"Licencia a asignar" de la ficha del empleado. Una licencia con SKU cargado aparece ahí aunque
nadie la tenga asignada todavía.

### Cosas a tener presentes

- **Un SKU equivocado se ve como éxito.** Quitar una licencia que el usuario no tiene **no da
  error, a propósito** (el resultado buscado ya es el que hay). Pero eso significa que si alguien
  cargó a mano un SKU equivocado en una licencia del portal, quitarla se muestra como exitoso
  aunque no haya pasado nada en Google. Eso sí: en ese caso **no queda renglón** `google_license_revoke`
  en el historial, porque el portal solo registra "licencia quitada" cuando Google confirmó que
  quitó algo. Al cargar un SKU a mano, copialo de la consola con cuidado y comprobá que el nombre
  del plan coincida.
- **La ficha del empleado consulta la Licensing API en cada apertura y en cada refresco.** No usa
  caché, a propósito: la caché de licencias vive en la memoria de cada instancia del servidor, así
  que en Vercel el refresco posterior a asignar o quitar puede caer en otra instancia con su copia
  vieja, y la ficha mostraría lo anterior de forma intermitente (el peor tipo de bug para
  diagnosticar). Además, así la ficha puede distinguir "no pude consultar" de "no tiene licencia".
  **Costo:** antes era una consulta cada 5 minutos por instancia; ahora es una por cada apertura o
  refresco (se trae todo el producto de una vez: un par de llamadas paginadas por tenant). Para el
  tamaño de estas empresas no roza la cuota de la API, pero si algún día crecen mucho o la ficha se
  abre en masa, es lo primero a revisar. La página del módulo de Licencias, en cambio, **sí** usa la
  caché de 5 minutos: se abre poco y una cifra de hace unos minutos no lleva a apretar un botón equivocado.
- **El CSV de licencias cambió de forma.** La columna "Fuente de asignadas" (Google, Portal o Portal
  (sin dato de Google)) se inserta **entre "Asignadas" y "Costo anual total"**, así que una
  plantilla o un script que dependa de la **posición** de las columnas queda corrido. Además,
  "Asignadas" ahora sigue la misma regla que la pantalla: para una licencia con SKU y dato de
  Google, es el número de Google, no el del registro del portal.
- **El historial guarda el SKU numérico, no el nombre del plan.** Sirve para auditar, pero hay que
  traducirlo mentalmente: ese número es el mismo que figura en Facturación → Suscripciones, y ahí
  está el nombre.
- **Límite conocido del conteo de consumo.** Si el tenant tuviera más de 1000 usuarios y fallara una
  página intermedia de la consulta a Google, el consumo podría quedar por debajo del real, y ese
  resultado se cachea 5 minutos. Con empresas de este tamaño no pasa: con una sola página, si
  falla, directamente no se muestra ningún número (que es lo correcto).
- **Dos tenants siguen sin delegación autorizada: `acctpa.com` y `aisaasistencias.com`.** Está
  bien: las dos empresas tienen cero empleados. Se hace el día que entre alguien (paso 4 de este
  documento). Mientras tanto, la ficha dice "La cuenta de servicio no está autorizada en
  {dominio}", que es el mensaje correcto para ese estado.

## Cuando algo no funciona

Hay **dos traductores**, y no dicen lo mismo con el mismo código de Google: el mismo 404 o 412 se
explica distinto según se esté tocando una **cuenta** o una **licencia**. Primero la sección de
cuentas (`lib/google/errores.ts`, `traducirError`) y después la de licencias
(`lib/google/licencias-escritura.ts`, `traducirFalloDeLicencia`). Es una traducción, no un catálogo
completo de errores de Google: cualquier código no cubierto cae en el último ítem de su sección.

### Operaciones de cuenta (alta, restablecer contraseña, suspender, códigos de respaldo)

- **"La cuenta de servicio no está autorizada en `<dominio>`. Revisá la delegación de todo el
  dominio..."** (Google respondió 401 o 403) → El caso más común. Revisar, en ese tenant
  específico, el paso 4: que el client ID cargado sea el numérico (no el `client_email`), que los
  cuatro scopes estén completos y bien escritos (al editar la entrada se pega la lista completa: si
  quedó solo `calendar.events`, IT Manager pierde los otros tres), y que `admin_subject` en
  `google_tenants` sea realmente un admin de ese dominio. También puede ser que falte habilitar una
  de las APIs del paso 2 en el proyecto de Cloud.
- **"Google Calendar no está autorizado..."** (en la cola de eventos de los permisos de RRHH, y en
  Catálogos → Calendario compartido de ausencias, que solo ve un super admin) → Falta
  `calendar.events` en la entrada del paso 4 de ese tenant. Editarla con la lista completa de
  cuatro, y después apretar "Reintentar" en esa misma sección.
- **"Ya existe una cuenta con ese correo en `<dominio>`"** (409, o `razon === 'duplicate'`) → La
  cuenta ya existe en Google con ese correo exacto. Buscarla en `admin.google.com` antes de
  reintentar el alta; puede que ya esté creada de un intento anterior o manualmente.
- **"Esa cuenta no existe en `<dominio>`"** (404, **en una operación de cuenta**) → El correo cargado en la ficha del empleado no
  tiene cuenta en ese tenant. Confirmar el correo en la ficha, y si la cuenta se creó con otro
  correo o en otro dominio.
- **"Esa persona todavía no activó la verificación en dos pasos..."** (412, o el mensaje de Google
  menciona 2SV/two-step, **solo en una operación de cuenta**: en la práctica, generar códigos de
  respaldo) → Google no genera códigos de respaldo para una cuenta sin 2FA activo. La
  persona tiene que activarlo ella misma (o un admin, desde `admin.google.com`) antes de que el
  portal pueda generarle códigos.
- **"La contraseña no cumple la política del dominio"** (400 con "password" en el mensaje de
  Google) → La política de contraseñas de ese Workspace (largo mínimo, complejidad) rechazó la que
  generó el portal. Revisar la política en `admin.google.com` → Seguridad → Política de
  contraseñas; si es más estricta que lo que el portal genera, hay que ajustar el generador
  (`lib/google/contrasena.ts`) o la política.
- **"Google respondió `<status>`: `<mensaje>`"** (cualquier otro caso) → El texto crudo de Google.
  No es lindo, pero es buscable: copiar el mensaje tal cual y buscarlo en la documentación de la
  Admin SDK o del error correspondiente.

### Operaciones de licencia (asignar, quitar, leer las asignaciones)

Acá un 412 **no** significa verificación en dos pasos, ni un 404 "esa cuenta no existe", ni un 409
"ya existe una cuenta": esos tres mensajes son de las operaciones de cuenta y, en una licencia,
mandarían a revisar lo que no es. Si ves uno de ellos al asignar o quitar una licencia, es un error
del portal, no de Google.

- **"Esa persona ya tiene esa licencia asignada."** (409 o 412 con razón `duplicate`, al asignar)
  → No hay nada que arreglar: la licencia ya está puesta. Refrescá la ficha. Si la ficha seguía
  mostrando "Sin licencia", la lectura estaba vieja o no se pudo hacer (ver más abajo).
- **"Google no encontró lo que se quiso asignar: o el SKU de la licencia no existe (o está mal
  escrito), o la cuenta no existe en `<dominio>`. Revisá las dos cosas."** (404, al asignar) → El
  portal **no sabe cuál de las dos** es, y por eso nombra las dos. El SKU se puede escribir a mano
  (opción "Otro" del selector), así que un SKU mal tipeado da lo mismo que una cuenta inexistente.
  Revisar primero el SKU de la licencia en IT Manager → Licencias, y después que la cuenta exista en
  `<dominio>`.
- **"Google rechazó la asignación: no quedan puestos de esa licencia. El total que figura en el
  portal lo cargaste vos y puede estar desactualizado..."** (412 con razón `conditionNotMet`, al
  asignar) → Falta de puestos. Ver "En plan anual solo se puede asignar hasta lo comprado", más
  arriba: se revisa en `admin.google.com` cuántos hay contratados y se corrige el total de la
  licencia en el portal. Ojo: ese par 412 + `conditionNotMet` es **una suposición sin verificar**; si
  el rechazo real viene con otro código, vas a ver el texto crudo de Google en su lugar.
- **"La cuenta de servicio no está autorizada en `<dominio>`..."** (401 o 403, en cualquiera de las
  tres operaciones) → Es el mismo mensaje y la misma causa que en las cuentas: la delegación del
  dominio. Ver el primer ítem de la sección anterior.
- **"Google respondió `<status>`: `<mensaje>`"** (cualquier otro caso) → El texto crudo de Google,
  buscable igual que arriba.

Dos situaciones que **no** son un mensaje de error traducido:

- **Quitar una licencia que la persona no tiene** (404 al quitar) se da por cumplido: el resultado
  es el que se pedía, y la acción se repite también desde la suspensión.
- **"No se pudo consultar la licencia"** en la ficha del empleado: la Licensing API no contestó al
  leer las asignaciones. **No** quiere decir que la persona no tenga licencia, y por eso la ficha no
  ofrece "Asignar" ni "Quitar" mientras tanto: no se sabe qué tiene. Reintentá en un momento; la
  ficha sigue funcionando con el resto de los datos. (La ficha lee las licencias en vivo, sin
  caché. La página del módulo de Licencias, en cambio, usa una lectura con caché de 5 minutos y, si
  Google no contesta, simplemente no muestra el conteo.)

## Verificación, una vez configurado

Esto reemplaza una prueba automática que no existe y no puede existir: nada en este repo llama a un
tenant real de Google (todo el código se prueba con `fetch` simulado). La única forma de confirmar
que los seis pasos de arriba quedaron bien hechos es probarlo a mano, una vez, contra un tenant
real, con un empleado de prueba. Esta lista es para quien haga esa prueba — no fue ejecutada como
parte de esta tarea.

Con un empleado de prueba (no uno real), en este orden:

1. **Dar de alta la cuenta** desde la ficha del empleado en IT Manager → observar que la cuenta
   aparece en `admin.google.com` con el correo y la OU esperados.
2. **Resetear la contraseña** → entrar a Gmail (o a cualquier servicio del tenant) con esa
   contraseña y observar que Google exige cambiarla antes de dejar pasar.
3. **Activar la verificación en dos pasos** en esa cuenta (desde la cuenta misma, no desde el
   portal) y luego **generar códigos de respaldo** desde el portal → observar que Google lista los
   diez códigos nuevos en la sección de seguridad de la cuenta.
4. **Suspender con cierre de sesiones** → observar que la cuenta queda marcada como suspendida en
   `admin.google.com` y que una sesión abierta previamente se corta.
5. **Reactivar** → observar que la cuenta vuelve a estar activa y puede iniciar sesión de nuevo.
6. **Abrir el panel de huérfanos** de esa empresa → observar que las tres listas tienen sentido:
   cuentas activas de gente que ya no está en `employees` (idealmente ninguna, salvo que se arme el
   escenario a propósito), cuentas en Google sin dueño en el portal (buzones compartidos, alias),
   y empleados activos sin cuenta creada todavía.
   Si hay una cuenta activa de un ex empleado, **Suspender** abre una confirmación con la casilla
   "Liberar la licencia" (marcada): confirmá en la consola que quedó suspendida y sin licencia.
7. **Entrar como un usuario con rol `tecnico`** en IT Manager → observar que ve el estado de la
   cuenta de Google y el botón de resetear, pero **no** ve botones de alta ni de suspensión/
   reactivación → y, si de todas formas se invoca esa acción a mano (por ejemplo llamando la
   Server Action directamente), observar que el servidor la rechaza con el mensaje de permisos, no
   que simplemente el botón esté oculto.

### Casos nuevos: contraseña, suspensión, sesiones y licencias

Con el mismo empleado de prueba, tené `admin.google.com` abierto en otra pestaña para confirmar cada
resultado del lado de Google. Esta lista tampoco fue ejecutada como parte de la tarea: la corre
quien configura.

1. **Resetear con contraseña escrita y sin forzar el cambio.** En "Restablecer contraseña" elegí
   "Escribir una", escribí la contraseña y **desmarcá** "Pedir que la cambie al iniciar sesión" →
   entrá con esa contraseña y confirmá que **no** pide cambiarla.
2. **Resetear con generación automática** ("Generar automáticamente", casilla marcada) → entrá con
   la contraseña que muestra el portal y confirmá que **sí** pide cambiarla.
3. **Suspender con motivo y liberando la licencia.** Escribí un motivo (sin motivo el botón no se
   habilita) y dejá marcada "Liberar la licencia para asignarla a otra persona" → en la consola,
   confirmá que la cuenta quedó suspendida **y sin licencia**.
4. **Reactivar** → confirmá que el portal avisa que la licencia hay que reasignarla, y que en la
   consola efectivamente **no volvió**.
5. **Asignar una licencia** desde "Licencia a asignar" → confirmá en la consola que la cuenta la
   tiene.
6. **Forzar el rechazo por falta de puestos.** Declará en el portal un `total_units` mayor al real
   de una licencia enlazada y asigná hasta pasarte de lo comprado de verdad. **Anotá el código y la
   razón exactos que devuelve Google** (el mensaje crudo, tal cual). Si no es 412 con razón
   `conditionNotMet`, corregí `STATUS_SIN_PUESTOS` y `RAZON_SIN_PUESTOS` en
   `lib/google/licencias-escritura.ts`. Es el único modo de saberlo. Después devolvé el total a su
   valor real.
7. **Cerrar sesiones** → el botón abre una confirmación (con el aviso del retardo adentro); confirmá
   y verificá que la sesión abierta se corta, teniendo en cuenta que Google tarda **hasta 10 minutos**
   en propagarlo.
8. **Quitar una licencia** → confirmá en la consola que la cuenta ya no la tiene.
9. **Un plan recién comprado se puede asignar.** Cargá un `google_sku_id` (escribiéndolo con "Otro")
   en una licencia que **nadie** tiene asignada en Google y confirmá que aparece en el selector
   "Licencia a asignar" de la ficha del empleado. Antes de esta rama no se podía asignar un plan
   recién comprado; ya tiene test, pero conviene verlo de punta a punta.

Si algún paso de esta lista no se comporta como se describe, volver a la sección "Cuando algo no
funciona" de arriba antes de sospechar del código.
