# Entrega del módulo de Reclamos a un desarrollador externo — diseño

Fecha: 2026-09-04
Estado: diseño aprobado en conversación; pendiente el plan de implementación

## Contexto

Una empresa de desarrollo está construyendo un *core* propio para sustituir a
Salesforce como sistema de registro. Salesforce es hoy la fuente de verdad
detrás del portal de reclamos: el portal consulta pólizas y crea Cases a
través de dos webhooks de n8n.

Su desarrollador (usuario de GitHub `GarsHn`) pidió acceso al repositorio. El
repositorio `soportetecnicompl/Portal-AppsMPL` contiene mucho más que
reclamos: RRHH con trece módulos, IT-Manager, soporte, administración, el
mini-portal legado y el historial completo de git. Darle acceso tal cual
entrega todo eso.

En esta primera etapa el equipo externo solo quiere **ver qué existe hoy sobre
reclamos** para proponer cómo lo modelan en su core. No necesitan operarlo, no
necesitan credenciales y no van a escribir contra nuestra base.

Los acuerdos de confidencialidad ya están firmados (confirmado 2026-09-04).

## Objetivo

Producir un repositorio privado nuevo, autocontenido y saneado, que le permita
al equipo externo entender el dominio de reclamos de punta a punta y diseñar
contra él, sin exponer el resto del portal, el historial de git, secretos ni
datos personales.

## Qué es y qué no es

**Es** un paquete de descubrimiento: código real que compila y cuyos tests
corren, más un documento de entrada escrito para ellos.

**No es** una integración, ni un contrato cerrado, ni una migración. Las
decisiones sobre cómo se conecta el portal a su core se toman después, con
este material sobre la mesa.

## Decisiones tomadas

| Decisión | Elegido | Descartado y por qué |
|---|---|---|
| Vehículo | Repositorio privado nuevo, un solo commit, sin historial | Acceso al repo actual: expone RRHH, IT-Manager, legado e historial completo |
| Alcance de código | Recorte que compila y cuyos tests corren | Copia sin compilar: se lee peor y no pueden ejecutar los tests, que son la mejor documentación del comportamiento |
| Integraciones | Contrato escrito + flujo n8n sanitizado + catálogo de campos de Salesforce | Solo el contrato: les esconde justo el mapeo que tienen que reemplazar |
| Documentación | Un documento nuevo, curado, escrito para ellos | Specs históricos: hablan de sprints, pendientes y decisiones descartadas que no les sirven y generan ruido |

## Precondición: partir de `origin/main`

La copia local del repositorio estaba quince commits atrás de `origin/main`.
Entre esos commits está `f692036`, que corrige un *path traversal* en
`lib/reclamos/adjuntos.ts`: el nombre de un adjunto podía introducir barras en
la clave del objeto almacenado.

**El paquete se construye desde `origin/main` o desde un commit posterior.
Nunca desde la copia atrasada.** Entregarle a un tercero una versión con una
vulnerabilidad ya corregida sería un error grave y difícil de explicar.

Antes de copiar cualquier archivo, el árbol de origen debe estar en
`origin/main` y `git status` limpio.

## Repositorio destino

Nombre: `mpl-reclamos-handoff`. Privado. Un único commit inicial. Sin historial
heredado, sin ramas adicionales.

El repositorio actual **no se modifica**: la construcción es una copia hacia un
directorio nuevo, fuera del árbol del portal.

## Manifiesto de archivos

### Dominio

`lib/reclamos/` completo: los treinta y cuatro archivos, incluidos los trece de
test. Contiene la máquina de estados, los esquemas de validación zod, los
permisos, la vigencia de póliza, la deduplicación y el contrato con Salesforce.

### Interfaz

- `components/reclamos/` — los seis componentes.
- `app/portales/seguros/` completo: el landing del grupo, reclamos, pólizas y
  órdenes de trabajo.

Pólizas y órdenes de trabajo se incluyen aunque no sean reclamos: son los
módulos hermanos del grupo Seguros y sus archivos de permisos ya son
dependencia del landing. Sacarlos obligaría a editar código que hoy funciona, y
editar código al recortarlo es la forma más fácil de entregar algo que no
corresponde a lo que está en producción.

### Infraestructura compartida mínima

Lo estrictamente necesario para que el árbol compile:

- `auth.ts` — NextAuth con Google OAuth, restringido al dominio `mpl.hn`.
- `lib/supabase/` — cliente y servidor.
- `lib/portal-admin/` — roles y permisos.
- `lib/portales.ts` — **recortado** al grupo Seguros; los demás portales se
  eliminan del catálogo.
- `lib/formato.ts` y los componentes de layout que el árbol requiera.
- `app/layout.tsx`, `app/globals.css`, la ruta de NextAuth.
- `app/page.tsx` reemplazado por una redirección a reclamos.

### Configuración

`package.json` sin la dependencia `resend`, que pertenece a otro portal; más
tsconfig, next.config, tailwind, postcss, eslint y vitest sin cambios.
`.env.local.example` recortado a las variables que reclamos usa, con valores de
ejemplo evidentes.

### Base de datos

Una sola migración consolidada, `0001_reclamos.sql`, derivada de las cuatro
migraciones de reclamos más las tablas base de las que dependen.

Copiar las cuatro migraciones tal cual no sirve: vienen entrelazadas con RRHH e
IT-Manager y arrastran tablas que no tienen nada que ver.

Tablas, verificadas contra lo que el código realmente consulta: `reclamos`,
`reclamo_tipos`, `reclamo_notas`, `reclamo_adjuntos`, `reclamo_busquedas` y
`audit_log`, más `portal_users`, `user_portal_access` y `portal_roles` para los
permisos. Con sus índices, triggers y políticas de seguridad a nivel de fila,
y la función `set_updated_at()` de la que dependen los triggers.

Quedan fuera `usuarios`, `tipo_endoso` y `adjuntos_temporales`: son de la fase
cero del portal de clientes, que nunca se construyó, y ningún archivo del
paquete las consulta.

La migración consolidada debe aplicarse contra una base limpia y verificarse
antes de entregarla; una migración que no corre es peor que ninguna.

## El documento de entrada

`docs/RECLAMOS.md`, escrito para el lector externo, con estas secciones:

1. **Glosario del negocio** — póliza, detalle, titular, dependiente, endoso,
   reclamo, Case.
2. **Modelo de datos** — tabla por tabla, columna por columna, con el porqué de
   las que no son obvias.
3. **Máquina de estados** — estados del reclamo y transiciones permitidas.
4. **Roles y permisos** — quién ve qué y quién puede hacer qué.
5. **Flujos de usuario** — buscar póliza, crear reclamo, dar seguimiento.
6. **Contratos de integración** — los dos webhooks con sus payloads exactos, la
   cabecera `x-mpl-webhook-secret`, la deduplicación por `reclamo_id`, el
   tiempo de espera de ciento veinte segundos, y el hecho de que los adjuntos
   van a Google Drive y no a Salesforce.
7. **Qué tendría que ofrecer su core** — las capacidades requeridas, escritas
   como necesidades y no como una API concreta. Esta sección es la que abre la
   conversación siguiente.

Acompañan `docs/integraciones/` con el flujo de n8n sanitizado y el catálogo de
campos de Salesforce, y un `README.md` corto que diga qué es el paquete, cómo
ejecutarlo y **qué no incluye**, para que no pierdan tiempo buscando lo que no
está.

## Saneamiento

Paso explícito y verificado antes del commit inicial.

- Sin `.env.local` ni ningún secreto. El `.env.local.example` lleva marcadores
  de posición evidentes.
- Del flujo de n8n se eliminan: la URL de la instancia, los identificadores y
  nombres de credencial, los identificadores de carpeta de Drive, la
  organización de Salesforce y los correos reales.
- **Cero datos reales.** Reclamos maneja número de identidad nacional y
  diagnósticos médicos. Ningún nombre, identidad, diagnóstico ni número de
  reclamo real aparece en el documento, en los ejemplos ni en semillas. Los
  ejemplos van inventados y se ven inventados.
- Quedan fuera: `PENDIENTES.md`, `legado-miniportal/`, `docs/superpowers/`,
  `apps/IT-Manager/`, `.claude/`, y todo rrhh, it-manager, soporte y admin.

## Verificación antes de entregar

En un árbol limpio, no sobre el directorio de trabajo:

1. `npm ci`
2. `npm run build`
3. `npm test`
4. `npm run lint`

Los cuatro en verde. Un build sobre un árbol sucio da falsos verdes.

Después: barrido de secretos y de nombres de dominio internos sobre todo el
árbol, aplicación de la migración consolidada contra una base limpia, y lectura
a mano del diff completo del commit inicial. El commit inicial es pequeño en
número de commits pero grande en archivos: se revisa entero.

## Entrega y accesos

Repositorio privado bajo la cuenta `soportetecnicompl`, con acceso de solo
lectura para el usuario `GarsHn`.

## Puntos abiertos

- **Cuenta de GitHub.** El CLI `gh` de esta máquina está autenticado como
  `appsjeffhn`, que no tiene acceso a `soportetecnicompl/Portal-AppsMPL`; por
  eso `git fetch` falla. Para crear el repositorio y otorgar el acceso hay que
  estar autenticado como `soportetecnicompl`. No hay organización de GitHub.
- **Permiso exacto para `GarsHn`.** Lectura sin issues ni pull requests, o
  lectura con issues habilitados si se quiere usar el repositorio como canal de
  preguntas.

## Criterios de aceptación

1. El repositorio se construye desde `origin/main` o posterior, con el arreglo
   de `adjuntos.ts` incluido.
2. `npm ci`, `npm run build`, `npm test` y `npm run lint` pasan en un árbol
   limpio del repositorio nuevo.
3. La migración consolidada aplica sin errores sobre una base limpia.
4. Ningún archivo del paquete menciona rrhh, it-manager, soporte, el legado ni
   ningún otro portal.
5. Ningún archivo contiene secretos, URLs internas ni datos personales reales.
6. `docs/RECLAMOS.md` cubre las siete secciones listadas.
7. `GarsHn` tiene acceso de lectura y confirma que puede clonar.
