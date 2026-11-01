# Google Workspace en IT Manager — diseño (Incremento 1: identidades)

Fecha: 2026-09-26
Estado: diseño aprobado, pendiente de plan de implementación

---

## 1. El problema

IT Manager ya sabe quién entra y quién sale: tiene `employees` con su alta y su baja, tiene
onboarding y offboarding como pantallas, y desde el multiempresa sabe además de qué empresa es cada
persona. Lo que no sabe es nada de la cuenta de correo de esa persona.

Hoy el circuito es: se da de alta al empleado en el portal, y después alguien abre
`admin.google.com` del tenant que corresponda y crea el correo a mano. Al salir alguien, se marca
`inactive` en el portal y —si nadie se olvida— se suspende la cuenta a mano. Entre medio, los
reseteos de contraseña y los códigos de respaldo de 2FA son el pedido más frecuente del día, y
todos pasan por la consola de Google.

Son dos sistemas que describen a la misma persona y no se hablan. El costo no es solo el tiempo:
es que **nadie puede decir con certeza qué cuentas activas ya no corresponden a nadie**.

### Lo que ya existe y se reusa

- `requireITManagerPerms()` en `lib/it-manager/guard.ts`: sesión, rol y **ámbito por empresa**.
- `logActivity()` en `lib/it-manager/actions.ts`: el registro con `actor_email`, que la auditoría
  del 2026-08-21 dejó como obligatorio para toda mutación.
- `lib/empresas/`: el Ámbito, `clienteConAmbito`, y `rrhh_empresas` como eje del portal.
- El molde de módulo puro + tests que sigue todo el repo: lo que **decide** no hace IO.

### Lo que falta

Todo lo que toca a Google. No hay credencial, no hay cliente, no hay mapeo de empresa a tenant.

---

## 2. Decisiones tomadas

| Pregunta | Decisión |
|---|---|
| ¿Cómo está organizado Workspace? | **Varios tenants separados**, uno por empresa |
| ¿Qué acciones? | Alta, suspensión, reseteo de contraseña, códigos de seguridad |
| ¿Quién puede? | `admin` todo; `tecnico` solo reseteo y códigos; `viewer` nada |
| ¿Qué se ve en la ficha? | Estado vivo consultado a Google + panel de huérfanos |
| ¿Edición de Workspace? | **Enterprise Standard / Plus** (habilita Context-Aware Access) |
| ¿Código o n8n? | **Código**, directo desde Server Actions |
| ¿La contraseña temporal? | **En pantalla, una sola vez.** No se guarda en ningún lado |

### Por qué código y no n8n

Se evaluaron tres caminos: todo directo, todo por webhook a n8n (el patrón que ya usa Reclamos), e
híbrido. Se eligió directo por dos razones concretas:

1. **La mitad del alcance son lecturas.** El estado vivo de la ficha y el panel de huérfanos son
   consultas paginadas y frecuentes. Pasarlas por un webhook agrega un salto de red y un punto de
   falla a cambio de nada.
2. **El error de Google tiene que llegar a la pantalla.** "Ese correo ya existe", "esa persona no
   tiene 2FA activo", "la service account no está autorizada en este tenant" son mensajes que el
   admin necesita leer para actuar. Un webhook asíncrono los convierte en un 200 y un log.

n8n sigue siendo el lugar correcto para lo que sí es coreografía asíncrona de varios pasos: el
offboarding completo —suspender, transferir el Drive, quitar licencias, avisar por Slack— donde
cada paso puede fallar y reintentarse por separado. Eso es trabajo posterior, no de este diseño.

---

## 3. Alcance: tres incrementos

Lo pedido no cabe en un solo spec. Se parte en tres, con dependencias reales entre ellos.

**Incremento 1 — Identidades (este documento).** La credencial, el mapeo empresa→tenant, las cuatro
acciones, el estado vivo y el panel de huérfanos.

**Incremento 2 — Equipos.** Listar dispositivos con la Cloud Identity Devices API y cruzarlos por
número de serie contra `assets`: equipo en Google que no está en el inventario, activo del
inventario que Google nunca vio, equipo activo de alguien que ya salió. Y aprobar o bloquear un
dispositivo desde el portal. Reusa **toda** la credencial del Incremento 1, sumando el scope
`cloud-identity.devices.readonly`.

**Incremento 3 — Context-Aware Access.** La restricción de inicio de sesión en equipos no
reconocidos. Acá "equipo reconocido" pasa a significar "está en el inventario del portal". Es
mayormente configuración en la consola de Google —niveles de acceso por estado del dispositivo—;
el código del portal es la parte chica. Requiere Enterprise Standard/Plus, que ya se confirmó.

El orden importa: el 3 no tiene sentido sin el 2, y el 2 no arranca sin el 1.

### Lo que queda explícitamente fuera del Incremento 1

- **Eliminar cuentas.** Borrar un usuario destruye su correo. La eliminación pertenece al
  offboarding con transferencia de Drive previa. En este incremento la baja es **suspensión**, que
  es reversible.
- **Asignar y revocar licencias de Google.** Ver §10: se **muestran**, no se tocan.
- **Crear grupos, alias, unidades organizativas.** Se elige una OU existente al dar de alta; no se
  administran desde el portal.
- **Sincronizar datos del empleado hacia Google** (puesto, departamento, teléfono). Tentador y
  barato, pero abre la pregunta de quién gana cuando los dos lados cambian. Otro incremento.

---

## 4. La credencial y los tenants

### 4.1 Una sola service account para todos los tenants

Con tenants separados, el instinto es una credencial por empresa. No hace falta.

Una service account vive en un proyecto de Google Cloud y **no pertenece a ningún tenant de
Workspace**. Lo que la habilita a actuar sobre un tenant es la *delegación a nivel de dominio*: el
super admin de ese tenant pega el client ID de la service account en su consola junto con la lista
de scopes. Eso se repite en cada tenant, pero la service account —y su llave— es una sola.

Al pedir el token, la service account declara a **quién se está haciendo pasar** (`subject`): un
admin de ese tenant. El token resultante solo sirve para ese dominio. Esto significa que:

- Hay **una sola llave privada** que rotar, en un solo lugar.
- Cada tenant autoriza por separado y puede revocar por separado.
- El `subject` es lo único que cambia entre un tenant y otro.

### 4.2 La tabla `google_tenants`

El portal necesita saber, dado un empleado, a qué Workspace pertenece. El empleado ya trae
`empresa_id`; falta el otro lado del puente.

```sql
create table google_tenants (
  id              uuid primary key default gen_random_uuid(),
  empresa_id      uuid not null unique references rrhh_empresas(id),
  dominio         text not null,
  admin_subject   text not null,
  ou_por_defecto  text not null default '/',
  activo          boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
```

- `empresa_id` es **unique**: una empresa tiene a lo sumo un Workspace. La inversa no se restringe
  por esquema: si mañana dos empresas comparten tenant, se cargan dos filas con el mismo dominio.
- `admin_subject` es el correo del admin que se impersona. No es una credencial —no hay
  contraseña— pero sí es el nivel de privilegio con el que actúa el portal en ese tenant. Conviene
  que sea una cuenta de servicio dedicada, no la de una persona que puede irse.
- `ou_por_defecto` es la unidad organizativa donde nacen las cuentas nuevas.
- `activo` permite apagar la integración de una empresa sin borrar la fila.

**Una empresa sin fila en `google_tenants` no rompe nada**: el portal simplemente no muestra la
sección de Google en las fichas de esa empresa. Es el estado inicial de todas.

> La migración se entrega como SQL para correr a mano en el editor de Supabase. El MCP de Supabase
> no alcanza este proyecto (`mssdtyludtbjdijexunr`).

### 4.3 Los scopes, que son el verdadero permiso

La delegación a nivel de dominio se autoriza **por scope**. Los que pide el Incremento 1:

| Scope | Para qué |
|---|---|
| `admin.directory.user` | Crear, leer, suspender, cambiar contraseña |
| `admin.directory.user.security` | Códigos de verificación y cerrar sesiones |
| `apps.licensing` | Leer qué licencia tiene cada quien (§10) |

No se piden más. En particular **no** se pide `admin.directory.group`, `admin.directory.orgunit` ni
nada de Drive o Gmail. Un scope que no se autoriza es una acción que la llave no puede hacer ni
aunque el código lo intente, y esa es la mitigación más fuerte que hay contra la propia llave.

### 4.4 Lo que hay que hacer a mano, una vez

Esto no es código y no lo puede hacer el portal. Va en el README del módulo:

1. Crear (o reusar) un proyecto en Google Cloud con la cuenta de servicios del portal.
2. Habilitar **Admin SDK API** y **Enterprise License Manager API**.
3. Crear una service account, generar una llave JSON, anotar su **client ID**.
4. En **cada** tenant: consola de admin → Seguridad → Control de API → Delegación de todo el
   dominio → agregar el client ID con los tres scopes de §4.3.
5. Cargar en Vercel `GOOGLE_SA_EMAIL` y `GOOGLE_SA_PRIVATE_KEY`.
6. Insertar la fila de `google_tenants` de cada empresa.

---

## 5. El módulo `lib/google/`

Cuatro archivos, con la misma división que el resto del repo: lo que decide es puro y tiene tests;
lo que hace IO es delgado y se mockea.

### 5.1 `cliente.ts` — el token, por tenant

Expone `tokenPara(tenant)`. Firma la aserción JWT con la llave de la service account,
la canjea en `https://oauth2.googleapis.com/token`, y **cachea el token en memoria del proceso**
hasta poco antes de que expire (Google los emite por una hora). Clave de caché: `admin_subject`.

Se usa `google-auth-library` y no el paquete `googleapis` completo: la primera trae el manejo de
JWT y la renovación, que es la parte que no conviene escribir a mano; el segundo arrastra el cliente
generado de cientos de APIs a un bundle serverless. Las llamadas HTTP se hacen con `fetch` y las
respuestas se tipan a mano, que es lo que ya hace el módulo de Reclamos.

> **La llave privada en una variable de entorno llega con los saltos de línea escapados.** Hay que
> normalizar `\n` antes de firmar, o la firma falla con un error que no dice nada. Es el tropiezo
> clásico y va resuelto en el cliente, con su test.

### 5.2 `directorio.ts` — las llamadas

Funciones finas, una por endpoint, todas recibiendo el tenant:

| Función | Método y ruta |
|---|---|
| `crearUsuario` | `POST /admin/directory/v1/users` |
| `obtenerUsuario` | `GET /admin/directory/v1/users/{correo}` |
| `listarUsuarios` | `GET /admin/directory/v1/users?customer=my_customer` (paginado) |
| `actualizarUsuario` | `PATCH /admin/directory/v1/users/{correo}` |
| `generarCodigos` | `POST /admin/directory/v1/users/{correo}/verificationCodes/generate` |
| `listarCodigos` | `GET /admin/directory/v1/users/{correo}/verificationCodes` |
| `cerrarSesiones` | `POST /admin/directory/v1/users/{correo}/signOut` |

Base: `https://admin.googleapis.com`. Se usa `customer=my_customer`, que Google resuelve a partir
del admin impersonado: así no hace falta guardar el customer ID de cada tenant, y la lista incluye
los dominios secundarios del tenant si los hubiera.

### 5.3 `errores.ts` — traducir Google al español

Google devuelve códigos y mensajes en inglés que no le dicen nada a quien está en la pantalla. Este
módulo es **puro** y tiene tests:

| Lo que llega | Lo que se muestra |
|---|---|
| 409 `duplicate` | "Ya existe una cuenta con ese correo en {dominio}" |
| 403 `unauthorized` / `forbidden` | "La cuenta de servicio no está autorizada en {dominio}. Revisá la delegación de todo el dominio." |
| 404 | "Esa cuenta no existe en {dominio}" |
| 400 `invalid` en contraseña | "La contraseña no cumple la política del dominio" |
| 412 / `2sv` | "Esa persona todavía no activó la verificación en dos pasos" |
| cualquier otro | "Google respondió {código}: {mensaje}" |

La última fila importa: **nunca se traga un error desconocido**. Mostrar el texto crudo de Google es
peor que un mensaje lindo, pero infinitamente mejor que "ocurrió un error".

### 5.4 `tenants.ts` — resolver empresa → tenant

`tenantDeEmpresa(empresaId)` lee `google_tenants` y devuelve la fila o `null`. `null` no es un
error: es "esta empresa no tiene Workspace conectado".

---

## 6. Permisos

Tres acciones de escritura fuerte (alta, suspender, reactivar) y dos de soporte (reseteo, códigos).
El reparto acordado:

| | admin | tecnico | viewer |
|---|---|---|---|
| Ver estado de la cuenta | sí | sí | no |
| Panel de huérfanos | sí | sí | no |
| Reseteo de contraseña | sí | sí | no |
| Códigos de verificación | sí | sí | no |
| Cerrar sesiones | sí | sí | no |
| Alta de usuario | sí | no | no |
| Suspender / reactivar | sí | no | no |

Se implementa como un **módulo puro** `permisosGoogle(role): PermisosGoogle` en
`lib/google/permisos.ts`, con sus tests, y **sin agregar columnas a `portal_roles`**. La
granularidad extra se agrega el día que un caso real la pida; hoy el rol alcanza para expresar la
regla. Un guard `requireAccionGoogle(accion)` se apoya en `requireITManagerPerms()` y lanza con
mensaje en español.

El `viewer` no ve nada de Google, ni siquiera de lectura: saber que una cuenta existe, cuándo entró
por última vez y si tiene 2FA es información de seguridad, no de inventario.

---

## 7. Las cuatro acciones

Viven en `lib/it-manager/google-actions.ts` (Server Actions), separadas de `actions.ts` que ya tiene
755 líneas. Todas devuelven el mismo contrato `Resultado` / `ResultadoCon<T>` que el resto del
módulo, todas pasan por el guard, y **todas registran en `activity_log`**.

### 7.1 Alta de usuario

Entrada: `employeeId`, el correo propuesto (editable) y la OU.

El correo se **propone**, no se impone: `nombre.apellido@dominio`, normalizado en un módulo puro
`proponerCorreo(nombre, apellido, dominio)` que quita tildes, colapsa espacios y baja a minúsculas.
Con tests, porque los apellidos compuestos y las eñes son exactamente donde esto se rompe.

Se crea con una contraseña temporal aleatoria y `changePasswordAtNextLogin: true`.

Al volver, se escribe el correo en `employees.email` si estaba vacío. Si ya tenía otro, **no se
pisa**: se muestra la diferencia y se deja la decisión en manos de quien mira.

### 7.2 Suspender y reactivar

`PATCH` con `{ suspended: true | false }`. Reversible en un clic, que es la razón de que la
eliminación no esté en este incremento.

Suspender **no** cierra las sesiones abiertas de inmediato en todos los productos. Por eso la acción
de suspender ofrece, en el mismo paso, cerrar las sesiones activas (`signOut`). Son dos llamadas; si
la segunda falla, la suspensión ya ocurrió y el mensaje lo dice.

### 7.3 Reseteo de contraseña

`PATCH` con `{ password, changePasswordAtNextLogin: true }`. La contraseña se genera en el servidor
con `crypto.randomBytes`, en un módulo puro y testeable en cuanto a forma (largo, alfabeto, sin
caracteres ambiguos como `l`/`1`/`O`/`0`).

**La contraseña vuelve una sola vez, en la respuesta de la Server Action, y no se persiste en
ninguna parte.** No va a `activity_log` (que registra el hecho, no el secreto), no va a la base, no
va a los logs. La UI la muestra con botón de copiar y un aviso de que no se puede volver a ver. Si
se pierde, se resetea de nuevo: cuesta un clic.

### 7.4 Códigos de verificación

`generate` produce diez códigos de respaldo e **invalida los anteriores**. Eso hay que decirlo en la
pantalla antes de apretar, porque si la persona tenía códigos guardados dejan de servir.

Solo funciona si la cuenta ya tiene verificación en dos pasos activa. Si no la tiene, Google
rechaza; `errores.ts` lo traduce a algo accionable en vez de a un 412 pelado.

### 7.5 El registro

Tipos nuevos en `ActivityType`: `google_user_create`, `google_user_suspend`, `google_user_restore`,
`google_password_reset`, `google_codes_generate`, `google_signout`.

`empresa_id` del renglón sale de la **fila del empleado afectado**, no del ámbito activo de quien
opera — la misma regla que ya documenta el docstring de `logActivity`.

---

## 8. El estado vivo en la ficha

Un route handler `GET /api/it-manager/google/usuario?employeeId=…` resuelve empleado → empresa →
tenant → `obtenerUsuario(correo)` y devuelve:

```ts
{ conectado: boolean,      // la empresa tiene tenant configurado
  existe: boolean,
  suspendido: boolean,
  esAdmin: boolean,        // super admin en Google — ver §11
  tiene2FA: boolean,
  ultimoAcceso: string | null,
  ou: string,
  licencia: string | null } // ver §10
```

**Nada se guarda.** Es una consulta en vivo, y por eso la ficha tiene que seguir funcionando cuando
Google no responde: el componente carga después del render principal y, si falla, muestra "no se
pudo consultar Google" con un botón de reintentar. Una caída de Google no puede dejar sin ver la
ficha de un empleado.

> `lastLoginTime` vuelve como `1970-01-01T00:00:00.000Z` cuando la persona **nunca** inició sesión.
> Hay que tratarlo como `null`, o la pantalla va a decir que el último acceso fue en 1970. Va con
> su test.

---

## 9. El panel de huérfanos

Ruta nueva `/portales/it-manager/google`. Cruza, **por tenant del ámbito activo**, la lista de
cuentas de Google contra `employees`, uniendo por correo normalizado a minúsculas.

Tres listas, en este orden de importancia:

1. **Cuenta activa de alguien que ya no está.** Empleado `inactive` (o con `end_date` pasada) cuya
   cuenta sigue sin suspender. Es la lista que justifica el panel: son accesos vivos de gente que se
   fue, y además licencias que se siguen pagando.
2. **Cuenta sin empleado.** Existe en Google, nadie en `employees` la reclama. Suele ser cuentas de
   servicio, buzones compartidos y alias — por eso la lista permite marcar una cuenta como
   *esperada* para que deje de aparecer.
3. **Empleado activo sin cuenta.** El alta que no se hizo. Desde acá se dispara §7.1 directamente.

El cruce es un **módulo puro** `cruzarCuentas(cuentasGoogle, empleados)` con tests: recibe dos
arreglos y devuelve las tres listas. Toda la lógica que importa se prueba sin red.

La marca de "cuenta esperada" necesita persistencia: tabla chica `google_cuentas_esperadas`
(`empresa_id`, `correo`, `motivo`, `created_at`, `actor_email`).

En el ámbito consolidado ("Todas las empresas") el panel recorre los tenants de las empresas del
ámbito y muestra los resultados agrupados por empresa.

---

## 10. Licencias: lo que la API deja hacer y lo que no

Se verificó contra la documentación de la Licensing API, y hay dos límites que conviene tener
escritos porque cambian lo que se puede prometer:

- **No existe un método "licencias de este usuario".** `get` exige saber el SKU; los listados son
  por producto. La salida: **una** llamada `listForProduct(Google-Apps, my_customer)` por tenant,
  paginada y cacheada por unos minutos, que devuelve todas las asignaciones. De ahí se resuelve
  tanto la licencia de una persona como el panel completo.
- **No hay forma de saber cuántos asientos se compraron.** La API de licencias informa
  asignaciones, no inventario; el total contratado vive en Facturación y solo la Reseller API lo
  expone, que no aplica acá. Entonces **"licencias pagadas sin dueño" no se puede calcular**, y no
  se promete. Lo que sí se puede —y es lo que cuesta plata— es "licencia asignada a alguien que ya
  se fue", que sale de la lista 1 de §9.

En este incremento las licencias se **muestran**. Asignarlas y revocarlas queda para después: es
donde `apps.licensing` pasaría de lectura a escritura, y merece su propia decisión.

---

## 11. Seguridad

La llave de esta service account puede crear cuentas y cambiar contraseñas en **todos** los tenants
del grupo. Es, por lejos, la credencial más poderosa del portal. Las mitigaciones, por orden de
fuerza:

1. **Scopes mínimos (§4.3).** Lo que no se autoriza no se puede hacer. Es lo único que sigue
   valiendo aunque el código tenga un bug o la llave se filtre a alguien con acceso al repo.
2. **Las cuentas super admin de Google son intocables desde el portal.** Antes de toda escritura
   *sobre una cuenta existente* —suspender, reactivar, resetear, generar códigos, cerrar sesiones—
   se lee el usuario y, si `isAdmin` o `isDelegatedAdmin`, la acción se rechaza con un mensaje que
   manda a la consola. (El alta no aplica: crea una cuenta que todavía no existe, y nace sin
   privilegios.) Cuesta una llamada y cierra el peor escenario: que alguien con
   rol `admin` en el portal se resetee la contraseña del super admin del dominio y herede el tenant
   entero. *(Decisión agregada en el diseño, no pedida.)*
3. **El registro es obligatorio y nombra al actor.** Toda acción deja renglón con `actor_email`.
4. **La contraseña temporal no se persiste** (§7.3).
5. **La llave solo en Vercel**, nunca en la base, nunca en el repo, nunca en un log. El `.env.local`
   de desarrollo usa la misma service account; si eso incomoda, se crea una segunda para pruebas.

Lo que **no** se hace y conviene tener presente como riesgo aceptado: no hay segundo factor ni
aprobación de un tercero para una acción del portal. Quien tiene rol `admin` en IT Manager puede
suspender a cualquiera que no sea super admin. Si eso se vuelve inaceptable, la respuesta es
aprobación en dos pasos, no permisos más finos.

---

## 12. Pruebas

Nada de este módulo llama a Google en CI. La línea divisoria:

**Puro, con tests de verdad:**
- `proponerCorreo` — tildes, eñes, apellidos compuestos, colisiones de largo
- `permisosGoogle` — la tabla de §6, rol por rol
- `traducirError` — la tabla de §5.3, incluida la fila de "cualquier otro"
- `cruzarCuentas` — las tres listas, con correos en distinta capitalización
- `normalizarLlavePrivada` — los `\n` escapados
- `generarContrasena` — forma, no aleatoriedad
- `ultimoAccesoReal` — el epoch de 1970 como `null`

**Con `fetch` mockeado:**
- `cliente.ts`: pide token una vez y reusa el cacheado; renueva cuando está por vencer
- `directorio.ts`: arma bien las rutas, pagina hasta agotar `nextPageToken`
- Las Server Actions: que el guard rechace al `tecnico` en alta y lo deje pasar en reseteo

**A mano, una vez, antes de dar por cerrado:** un alta real en un tenant de prueba, un reseteo, un
juego de códigos, y una suspensión con reactivación.

---

## 13. Variables de entorno

| Variable | Dónde | Qué es |
|---|---|---|
| `GOOGLE_SA_EMAIL` | Vercel + `.env.local` | Correo de la service account |
| `GOOGLE_SA_PRIVATE_KEY` | Vercel + `.env.local` | Llave privada (PEM, con `\n` escapados) |

No hay variable por tenant: eso vive en `google_tenants`.

---

## 14. Continuación

El Incremento 2 (equipos) abre con la Cloud Identity Devices API sobre esta misma credencial,
sumando `cloud-identity.devices.readonly`, y cruza por número de serie contra `assets.serie`. El
Incremento 3 (Context-Aware Access) se apoya en que el portal ya sea la fuente de verdad de qué
equipo es de la empresa.

Cada uno con su propio ciclo de diseño, spec y plan.
