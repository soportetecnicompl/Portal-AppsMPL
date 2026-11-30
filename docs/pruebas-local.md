# Acceso de pruebas SOLO LOCAL

Entrar al portal de RRHH sin Google, como uno de ocho usuarios ficticios, contra una base de
Supabase que corre en Docker en tu máquina. Sirve para probar flujos que necesitan VARIAS personas
(un colaborador pide, la jefatura aprueba, RRHH emite) sin tener ocho cuentas de Google.

> **Qué NO es.** No es un modo del portal en producción, ni en Vercel, ni contra la base real. No
> hay forma de encenderlo ahí: ver [Garantías de seguridad](#garantías-de-seguridad). No es tampoco
> una copia de producción: los datos son inventados y todos dicen PRUEBA.

> ### ⚠️ `pruebas:db:reiniciar` probablemente esté roto desde el 2026-11-21
>
> Dos migraciones llevan un **freno deliberado** que las hace abortar salvo que se descomente una
> línea: `20261121000002` (PR 2A, desde el commit `717684d`) y `20261130000001` (PR 2B). El freno
> existe porque la primera se corrió por error en producción y rompió las altas del expediente.
>
> La CLI aplica TODAS las migraciones al reconstruir, así que se topa con los dos frenos. Medido:
> aplicadas en orden contra un Postgres 16 limpio dan 65 OK y esos 2 abortos. Lo que NO está medido
> —no hay Docker en el entorno donde se escribió esto— es que `supabase db reset` aborte la
> reconstrucción entera, que es lo que hace con cualquier migración que falle.
>
> **Lo mismo vale para la receta de «Empezar de cero del todo»** de más abajo (`pruebas:db:parar` y
> después `pruebas:db`): después de `parar` no queda pila levantada, así que `pruebas:db` entra por
> la rama que llama a `supabase start` y aplica todas las migraciones, frenos incluidos. Y
> `pruebas:db:parar` es lo que la tabla de comandos manda correr al terminar de probar, así que al
> día siguiente se entra por ahí sin haber hecho nada raro.
>
> **Si te pasa:** no le quites el freno a los archivos. El arreglo propuesto está en `PENDIENTES.md`
> (que `planDeMigraciones` descomente la línea al copiar cada migración a `.pruebas/`, porque la
> pila local sí corre el código nuevo). Mientras tanto, `npm run pruebas:db` sobre una pila **ya
> levantada** no reconstruye y sigue sirviendo: mientras esto esté roto, conviene NO correr
> `pruebas:db:parar` al terminar.

## Requisitos

- Docker Desktop corriendo (probado con Docker 29; la pila usa ~2 GB de RAM y ~6 GB de imágenes).
- Node y `node_modules` instalados (`npm ci` la primera vez).
- La CLI de Supabase **no** hace falta instalarla: los scripts la corren con
  `npx supabase@2.121.0` (versión fija). La primera vez la descarga npm, y la CLI descarga las
  imágenes de Docker que falten (varios minutos).
- Puertos libres: `3100` (Next) y `55320`–`55329` (Supabase). Están fuera de los rangos que Windows
  reserva (`netsh interface ipv4 show excludedportrange protocol=tcp`).

## Comandos

| Comando | Qué hace |
| --- | --- |
| `npm run pruebas:db` | Levanta (o reutiliza) la base local, aplica las migraciones y el seed de pruebas, y escribe `.env.pruebas.local`. |
| `npm run pruebas:dev` | Arranca `next dev` en **http://localhost:3100** (solo en `127.0.0.1`) contra esa base. |
| `npm run pruebas:db:reiniciar` | Borra la base local y la reconstruye desde cero (migraciones + seed). **Ver el aviso de abajo.** |
| `npm run pruebas:db:parar` | Apaga la pila de Docker y borra sus volúmenes. **Correlo al terminar de probar.** |
| `npm run pruebas:db:cerrar-red` | (Opcional, PowerShell **como administrador**) Crea una regla del firewall de Windows que bloquea la entrada desde otros equipos a `55320`–`55329`. |
| `npm run pruebas:db:abrir-red` | (PowerShell **como administrador**) Quita esa regla, y solo esa. |
| `node scripts/pruebas/verificar.mjs --modo activo` | Con `pruebas:dev` corriendo: comprueba de punta a punta que cada usuario entra y ve lo de su rol. |

Uso normal:

```bash
npm run pruebas:db      # una vez (o cuando cambien las migraciones: pruebas:db:reiniciar)
npm run pruebas:dev     # y abrir http://localhost:3100
```

En la pantalla de entrada aparece, debajo del botón de Google, la sección **"Acceso de pruebas
(solo local)"** con un botón por usuario. La lista tiene su propio scroll, así que en pantallas
bajas se llega a todos los usuarios sin que cambie el layout del login. Para cambiar de usuario: cerrar sesión y elegir otro, o
usar otra ventana de incógnito por usuario para tener varios a la vez.

Supabase Studio (para mirar las tablas) queda en http://127.0.0.1:55323.

### La base queda abierta a la red local

`pruebas:db` termina siempre con un recuadro de aviso, y no es ruido: la CLI de Supabase publica
los puertos de la pila en **todas** las interfaces de la máquina, no solo en `127.0.0.1`. Mientras
la pila corre, otro equipo de la red puede llegar a la API (`55321`), a Postgres (`55322`, con la
clave conocida `postgres/postgres`) y a Studio (`55323`). Por eso:

- Es **solo para datos falsos**. Nunca cargues datos reales en esta base.
- Al terminar: `npm run pruebas:db:parar`.
- Si vas a dejarla corriendo en una red en la que no confiás del todo, bloqueá la entrada:
  abrí **Windows PowerShell como administrador** (clic derecho → "Ejecutar como administrador"),
  andá a la carpeta del repo y corré `npm run pruebas:db:cerrar-red`. Crea una sola regla,
  "MPL Portal - pruebas locales - bloquear Supabase 55320-55329", que bloquea la entrada TCP a esos
  puertos. Windows no filtra el loopback, así que desde tu máquina todo sigue andando. Para quitarla:
  `npm run pruebas:db:abrir-red` (también como administrador). Sin permisos de administrador los dos
  scripts no hacen nada y lo dicen. Ningún otro script los llama.

## Usuarios

| Correo | Rol de RRHH | Empresas | Qué debería ver |
| --- | --- | --- | --- |
| `admin@prueba.local` | `admin_rrhh` | MPL, ACC, AISA + "Todas las empresas" | Todo: padrón, bandeja de trámites, analítica, aprobar. |
| `analista@prueba.local` | `analista_rrhh` | MPL y AISA, sin consolidado | Todo menos aprobar y borrar. Entra viendo **AISA** (el ámbito por defecto es la primera empresa por nombre). |
| `jefatura@prueba.local` | `jefatura` | MPL | Su equipo: ella, `colab1` y `colab2`. Aprueba sus vacaciones. Sin salarios. |
| `colab1@prueba.local` | `colaborador` | MPL | Solo lo suyo. Contrato vigente (HNL 25,000), 3 períodos de vacaciones. |
| `colab2@prueba.local` | `colaborador` | MPL | Solo lo suyo. Contrato vigente (HNL 22,000), 2 períodos y un ajuste de carga de −2 días. |
| `auditor@prueba.local` | `auditor` | MPL, ACC, AISA + consolidado | Todo, solo lectura. **No** tiene fila en `employees` (un rol de alcance "todos" no la necesita). |
| `superadmin@prueba.local` | ninguno (`is_super_admin`) | todas (por ser super admin) | Entra a RRHH solo por `is_super_admin`: **sin** ficha en `employees` y **sin** fila en `user_portal_access`. Edita los receptores de casos en Catálogos; no ve ninguna bandeja de casos. |
| `receptor@prueba.local` | `colaborador` | MPL | Lo suyo, y además es el **receptor de casos de MPL** (fila en `rrhh_caso_receptores`). Jefe: `admin`. |

Además hay dos personas sin usuario del portal (`persona.aisa@prueba.local` en AISA y
`persona.acc@prueba.local` en ACC) para ver el recorte por empresa.

Para casos de RRHH, MPL tiene **6** personas activas (admin, analista, jefatura, colab1, colab2 y
receptor): alcanza el umbral de 5 y deja reportar anónimo. AISA y ACC tienen **1** cada una: el
anónimo no se ofrece ahí.

El seed (`supabase/seed-pruebas.sql`) también carga:

- Las tres empresas como en producción: **MPL Asesores** (principal), **ACC** y **AISA Asistencias**.
- Departamentos, puestos, expedientes con identidades ficticias (`0000-…`) y contratos vigentes.
- Los feriados básicos de 2026 (las migraciones ya traen 2026–2030).
- Políticas de permiso especial: duelo 3 días **corridos**, matrimonio 5 **hábiles**, nacimiento
  3 **hábiles** (valores de PRUEBA; en producción los decide RRHH).
- Una plantilla **activa** por modelo de constancia: sin sueldo, y con sueldo (usa `{{sueldo}}`).
  Ambas dicen "DOCUMENTO DE PRUEBA — SIN VALOR LEGAL".
- Pendientes de ejemplo: 3 solicitudes (vacaciones, permiso, home office) y 4 trámites
  (constancia con sueldo, constancia sin sueldo, permiso por matrimonio, solicitud libre).
- Casos de RRHH: solo `receptor@` como receptor de MPL. **Ningún caso de ejemplo**: las demás
  tablas `rrhh_caso*` empiezan vacías y se llenan probando.

El seed es idempotente: `pruebas:db` lo vuelve a aplicar sin duplicar nada. Lo que cambies probando
se conserva hasta `pruebas:db:reiniciar`.

## Probar casos

Recorrido de punta a punta de los casos de RRHH (quejas y denuncias), en este orden y a 375 px de
ancho. Parte de una base recién reiniciada (`npm run pruebas:db:reiniciar`): sin ningún caso y con
`receptor@` como único receptor de MPL. Las rutas cuelgan de `/portales/rrhh/casos`.

1. **`colab2`** reporta **anónimo** involucrando a `colab1`, con un PDF adjunto → ve el código de
   seguimiento **una sola vez**.
2. **`colab1`** reporta **con nombre** → el caso aparece en "Mis casos".
3. **`receptor`** ve dos tarjetas con la semana y sin el día; abre el anónimo (declara "no" tener
   conflicto) y en Designar **no aparece `jefatura`** (es jefa de `colab1`, la persona involucrada);
   designa a `analista`.
4. **`analista`** tiene en la campana "Tienes una novedad en un caso"; en Atender escribe una nota
   interna y un mensaje a quien reportó.
5. **`colab2`** en Seguimiento, con el código, ve "Recursos Humanos" y el mensaje (no la nota), y
   responde. Con un código inventado ve el error.
6. **`admin`** (`admin_rrhh`) en `/casos` no ve "Casos que atiendes"; `/casos/atender/<id>` da 404.
7. **`superadmin`** en Catálogos ve y quita a `receptor`; en `/casos` no ve ninguna bandeja. Con
   `receptor` quitado, el caso de `colab1` (sin designar) queda en hueco: `admin` lo ve como
   respaldo, sin Abrir, y designa.
8. **`auditor`**: `/casos` sin bandeja; Ctrl+K "casos" no trae la pantalla; Pendientes no cambió.
9. **En la base de Docker** (Studio en http://127.0.0.1:55323 o `psql` a `55322`):
   - `select table_name, column_name, data_type from information_schema.columns where table_name like 'rrhh_caso%' and data_type like 'timestamp%'`
     solo devuelve `rrhh_caso_accesos` y `rrhh_caso_receptores_cambios`.
   - Ninguna fila de `rrhh_caso*` contiene el id ni el correo de `colab2`: sobre cada tabla,
     `select count(*) from <tabla> t where to_jsonb(t)::text like '%e0000000-0000-4000-8000-000000000005%' or to_jsonb(t)::text like '%colab2@prueba.local%'`
     da 0.
   - El objeto de Storage del PDF no lleva el nombre de `colab2` (ni el nombre original del
     archivo).

Para repetirlo: `npm run pruebas:db:reiniciar` deja otra vez a `receptor@` como receptor y ningún
caso.

## Cómo reiniciar

- **Volver a los datos del seed:** `npm run pruebas:db:reiniciar`.
- **Empezar de cero del todo** (por ejemplo, si una migración nueva rompe): `npm run pruebas:db:parar`
  y después `npm run pruebas:db`. **Ojo:** este es el camino que choca con los dos frenos de
  migración — ver el aviso del principio.
- **Si `pruebas:dev` dice que la base no está corriendo:** abrir Docker Desktop y `npm run pruebas:db`.

## Cómo está armado

- `lib/auth/acceso-pruebas.ts` — el guard puro y la lista cerrada de usuarios. Tests con tabla de
  verdad en `acceso-pruebas.test.ts`.
- `lib/auth/proveedores.ts` — devuelve `[Google]` o `[Google, Credentials]` según el guard.
  `auth.ts` usa solo esto (lo fija un test estructural).
- `components/auth/acceso-pruebas.tsx` — la sección de la pantalla de entrada; `app/page.tsx`
  le pasa el guard evaluado en el servidor.
- `scripts/pruebas/` — `db.mjs`, `dev.mjs`, `verificar.mjs` y sus tests.
- `.pruebas/` (generada, git-ignorada) — la carpeta de trabajo de la CLI de Supabase.

### Por qué las migraciones se copian a `.pruebas/`

Varias migraciones del repo comparten versión (`20260821000000_*` son tres; `20260822000000_*` y
`20260823000000_*`, dos cada una). En producción se corrieron a mano y no importa, pero la CLI de
Supabase usa la versión como clave primaria y la segunda revienta. Las migraciones no se tocan:
`pruebas:db` las copia a `.pruebas/supabase/migrations/` con un prefijo secuencial que conserva el
orden (`0001_20240101000000_init.sql`, …). Con eso las 54 migraciones con versión se aplican
limpias sobre Postgres 15; los `verificar-*.sql` se omiten.

El `config.toml` de `.pruebas/` sale del de `supabase/` con otro `project_id`
(`portal-pruebas-local`), los puertos corridos de `543xx` a `553xx` y sin seed automático.

## Garantías de seguridad

Un login sin Google que se encendiera en producción sería una puerta trasera al portal. Por eso:

1. **Cuatro condiciones, todas a la vez** (`accesoPruebasActivo`): `ACCESO_PRUEBAS` exactamente
   `"1"`; `NODE_ENV` distinto de `production`; `VERCEL` y `VERCEL_ENV` **no definidas** (con
   cualquier valor, incluso vacío); y la URL de Supabase con host exactamente `localhost`,
   `127.0.0.1` o `[::1]`, parseada con `new URL`, sin usuario/clave y solo `http`/`https`. Así
   `localhost.evil.com`, `127.0.0.1.evil.com` y `http://localhost@evil.com` no pasan.
2. **Sin el guard el provider no existe.** `auth.ts` recibe exactamente `[Google]`; la pantalla no
   renderiza nada (ni el título, ni los correos); `/api/auth/providers` lista solo Google; y un POST
   a `/api/auth/callback/credentials` termina en `302 → /?error=Configuration` sin sesión.
3. **`next build` lo apaga para siempre.** `NODE_ENV` queda fijo en `"production"` dentro del bundle
   de un build, así que ni `next start` ni Vercel pueden encenderlo, aunque tengan las otras tres.
4. **Lista cerrada.** `authorize` vuelve a evaluar el guard, acepta solo los ocho correos de
   `USUARIOS_PRUEBA` (dominio `@prueba.local`) y exige que existan como usuario activo del portal en
   la base, que por la condición 1 es la local, **con el UUID fijo con que los crea el seed**
   (`90000000-…-00000000000N`). Una fila con el mismo correo creada por otro camino (a mano, por
   una invitación) no entra. Cualquier otro correo → no entra.
5. **`@prueba.local` nunca entra con Google**, ni en local ni en producción (`rechazarPorProveedor`).
   `decidirIngreso` y `dominiosPermitidos` de producción no cambiaron: el dominio de pruebas no se
   agregó a ninguna lista.
6. **La server action del botón vuelve a evaluar el guard**: es un endpoint invocable por POST
   aunque el botón no se muestre.
7. **El seed tiene un cable trampa**: aborta sin tocar nada si la base tiene empleados que no son
   `@prueba.local`, o usuarios del portal que no lo son (salvo `soportetecnico@mpl.hn`, que lo crean
   las propias migraciones). Un correo NULL cuenta como real. Probado contra la base local con filas
   reales falsas temporales.
8. **`pruebas:dev` no usa claves de producción.** Next carga solo `.env`, `.env.local`,
   `.env.development` y `.env.development.local`; si existen, el script toma solo los NOMBRES de sus
   variables (nunca los valores, que tampoco imprime) y se las pasa a Next vacías, con lo que Next
   no las carga. Las de efecto externo (Resend, n8n, la cuenta de servicio de Google, webhooks) se
   vacían siempre. Si `VERCEL`/`VERCEL_ENV` están definidas (aunque sea vacías) en el shell o en
   un `.env*` (lo hace `vercel env pull`), no arranca y dice por qué: abrí una terminal sin esas
   variables o usá un worktree sin `.env.local`.
9. **`next dev` escucha solo en `127.0.0.1`**, no en la red de la oficina.
10. **`next.config.ts` no puede usar `allowDevelopmentBuild`** (un test lo fija): con esa opción un
    build podría correr con `NODE_ENV=development` y la condición 3 dejaría de valer. Además lleva
    `agentRules: false`, para que `next dev` no deje `AGENTS.md`/`CLAUDE.md` en la raíz (la opción
    solo la lee el servidor de desarrollo; el build no cambia).
11. **Nada de claves en el repo.** `.env.pruebas.local` (claves de la pila local, que son las de
    demostración públicas de Supabase) y `.pruebas/` están git-ignorados. Los scripts nunca corren
    `supabase link`, `db push` ni nada con `--linked`: la carpeta `.pruebas/` no está enlazada a
    ningún proyecto y los comandos de base van con `--local`.

### Lo que queda fuera de estas garantías

- Los contenedores de Supabase local publican sus puertos en todas las interfaces (es el
  comportamiento de la CLI). Ver [La base queda abierta a la red local](#la-base-queda-abierta-a-la-red-local):
  apagá la pila al terminar o corré `pruebas:db:cerrar-red`.
- Producción no impide invitar un correo `@prueba.local` desde Administración → Usuarios. No da
  acceso (Google lo rechaza siempre y las credenciales no existen ahí), pero bloquearlo está
  anotado como pendiente.
- El código del acceso de pruebas está en el bundle del servidor de producción (inerte por la
  condición 3). Si algún día se quisiera que ni siquiera esté, habría que excluirlo en el build.
