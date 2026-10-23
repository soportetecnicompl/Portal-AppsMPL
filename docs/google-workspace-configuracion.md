# Google Workspace en IT Manager — configuración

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

## Cuando algo no funciona

Estos son los mensajes que produce `lib/google/errores.ts` (`traducirError`) a partir de lo que
responde Google, y qué revisar en cada caso. Es una traducción, no un catálogo completo de errores
de Google: cualquier código no cubierto abajo cae en el último ítem.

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
- **"Esa cuenta no existe en `<dominio>`"** (404) → El correo cargado en la ficha del empleado no
  tiene cuenta en ese tenant. Confirmar el correo en la ficha, y si la cuenta se creó con otro
  correo o en otro dominio.
- **"Esa persona todavía no activó la verificación en dos pasos..."** (412, o el mensaje de Google
  menciona 2SV/two-step) → Google no genera códigos de respaldo para una cuenta sin 2FA activo. La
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
7. **Entrar como un usuario con rol `tecnico`** en IT Manager → observar que ve el estado de la
   cuenta de Google y el botón de resetear, pero **no** ve botones de alta ni de suspensión/
   reactivación → y, si de todas formas se invoca esa acción a mano (por ejemplo llamando la
   Server Action directamente), observar que el servidor la rechaza con el mensaje de permisos, no
   que simplemente el botón esté oculto.

Si algún paso de esta lista no se comporta como se describe, volver a la sección "Cuando algo no
funciona" de arriba antes de sospechar del código.
