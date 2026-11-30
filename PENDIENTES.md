# Pendientes Fase 0 — todo en un solo documento

> **Cómo volver atrás un deploy: [`ROLLBACK.md`](ROLLBACK.md), en la raíz.** Antes ese
> procedimiento vivía en la línea 1710 de este archivo, que tiene más de 1800: a las once de la
> noche no lo encontraba nadie.
>
> **Qué migraciones corrieron en la nube: [`docs/operacion/migraciones-corridas.md`](docs/operacion/migraciones-corridas.md).**
> Se llena corriendo `supabase/migrations/verificar-estado-base.sql`, que contesta las 62 de una vez.



Sigue estos pasos en orden. Los primeros 3 son rápidos (minutos), el último es más largo.

---

## 1. Rotar la API key de n8n

1. Entra a `n8n.mplasesores.com` e inicia sesión.
2. Arriba a la derecha, click en tu ícono de usuario → **Settings**.
3. Busca la sección **API**.
4. Regenera o crea una nueva API key.
5. Copia esa key nueva y guárdala (la vas a pegar en el Paso 5).

**Por qué**: la key anterior estaba escrita en texto plano dentro de varios archivos del proyecto. Ya se limpió del código, pero la key en sí sigue siendo válida hasta que la regeneres.

---

## 2. Rotar la contraseña FTP de Hostinger

1. Entra a `hpanel.hostinger.com` e inicia sesión.
2. Ve a **Archivos** → **Cuentas FTP**.
3. Busca el usuario `u270753484.localizadoc.com`.
4. Click en **Cambiar contraseña** y pon una nueva.
5. Guarda esa contraseña nueva.

**Por qué**: la contraseña estaba en texto plano en un archivo de configuración del proyecto (`.vscode/sftp.json`).

---

## 3. Correr el SQL en Supabase

1. Entra a `supabase.com` e inicia sesión.
2. Abre el proyecto de Portal-AppsMPL.
3. En el menú de la izquierda, click en **SQL Editor**.
4. Click en **New query**.
5. Copia todo el bloque de código de abajo y pégalo ahí.
6. Click en **Run**. Debe decir "Success".

```sql
-- Fase 0 / Fase 1 — Migración para Reclamos, Pólizas, Órdenes de Trabajo y Portal Cliente
-- Es seguro correr esto más de una vez, no duplica nada.

-- 1. Extender portal_roles con can_approve (para Órdenes de Trabajo)
alter table portal_roles
  add column if not exists can_approve boolean not null default false;

-- 2. Roles para los 3 portales nuevos del Hub interno
insert into portal_roles (portal_id, key, label, description, color, can_create, can_edit, can_delete, can_ticket, can_approve)
select * from (values
  ('reclamos', 'admin',  'Administrador', 'Acceso total, puede eliminar registros',            'red',   true,  true,  true,  false, false),
  ('reclamos', 'agente', 'Agente',        'Crea y edita reclamos, no elimina',                   'blue',  true,  true,  false, false, false),
  ('reclamos', 'viewer', 'Solo lectura',  'Solo puede consultar información',                    'gray',  false, false, false, false, false),

  ('polizas',  'admin',  'Administrador', 'Acceso total, puede eliminar registros',              'red',   true,  true,  true,  false, false),
  ('polizas',  'agente', 'Agente',        'Ve y edita pólizas de sus clientes, no elimina',       'green', true,  true,  false, false, false),
  ('polizas',  'viewer', 'Solo lectura',  'Solo puede consultar información',                    'gray',  false, false, false, false, false),

  ('ordenes-trabajo', 'admin',       'Administrador',        'Acceso total',                                                    'red',    true, true,  true,  false, true),
  ('ordenes-trabajo', 'aprobador',   'Aprobador/Supervisor', 'Aprueba la conversión de la OT a Endoso, Renovación o Póliza',     'purple', true, true,  false, false, true),
  ('ordenes-trabajo', 'gestor',      'Gestor/Tramitador',    'Trabaja la cola, solicita documentos, avanza el estado',           'blue',   true, true,  false, false, false),
  ('ordenes-trabajo', 'solicitante', 'Solicitante',          'Crea la OT y ve solo las suyas',                                   'gray',   true, false, false, false, false)
) as v(portal_id, key, label, description, color, can_create, can_edit, can_delete, can_ticket, can_approve)
where not exists (
  select 1 from portal_roles pr where pr.portal_id = v.portal_id and pr.key = v.key
);

-- 3. Catálogo de tipos de endoso
create table if not exists tipo_endoso (
  id                     uuid primary key default gen_random_uuid(),
  nombre                 text not null unique,
  requiere_aprobacion    boolean not null default true,
  rol_minimo_aprobacion  text not null default 'gestor' check (rol_minimo_aprobacion in ('gestor', 'aprobador', 'admin')),
  activo                 boolean not null default true,
  created_at             timestamptz not null default now()
);

insert into tipo_endoso (nombre, requiere_aprobacion, rol_minimo_aprobacion) values
  ('Actualización de datos personales', false, 'gestor'),
  ('Inclusión de dependiente',          true,  'gestor'),
  ('Exclusión de dependiente',          true,  'aprobador'),
  ('Cambio de cobertura',               true,  'aprobador'),
  ('Cambio de beneficiario',            true,  'aprobador'),
  ('Cancelación de póliza',             true,  'admin')
on conflict (nombre) do nothing;

-- 4. Usuarios del Portal Cliente
create table if not exists usuarios (
  id                uuid primary key references auth.users(id) on delete cascade,
  email             text not null unique,
  nombre_completo   text not null,
  identidad         text unique,
  telefono          text,
  sf_account_id     text,
  estado            text not null default 'pendiente' check (estado in ('pendiente', 'verificado', 'bloqueado')),
  rol               text not null default 'titular' check (rol in ('titular', 'dependiente', 'gestor_corporativo')),
  canal_preferido   text not null default 'email' check (canal_preferido in ('email', 'whatsapp', 'ambos')),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  last_login        timestamptz
);

alter table usuarios enable row level security;

drop policy if exists "usuarios_ven_su_perfil" on usuarios;
create policy "usuarios_ven_su_perfil" on usuarios
  for select using (auth.uid() = id);

drop policy if exists "usuarios_editan_su_perfil" on usuarios;
create policy "usuarios_editan_su_perfil" on usuarios
  for update using (auth.uid() = id)
  with check (
    auth.uid() = id
    and rol    = (select rol    from usuarios where id = auth.uid())
    and estado = (select estado from usuarios where id = auth.uid())
  );

-- 5. Adjuntos temporales
create table if not exists adjuntos_temporales (
  id            uuid primary key default gen_random_uuid(),
  modulo        text not null check (modulo in ('reclamo', 'orden_trabajo')),
  registro_ref  text,
  archivo_url   text not null,
  estado        text not null default 'pendiente' check (estado in ('pendiente', 'subido', 'fallido')),
  created_at    timestamptz not null default now()
);

-- 6. Auditoría
create table if not exists audit_log (
  id            uuid primary key default gen_random_uuid(),
  usuario_email text not null,
  modulo        text not null check (modulo in ('reclamos', 'polizas', 'endosos', 'ordenes_trabajo', 'cobros')),
  accion        text not null,
  registro_ref  text,
  metadata      jsonb,
  created_at    timestamptz not null default now()
);
```

---

## 4. Pegar la nueva API key de n8n en el proyecto

1. En la carpeta `Portal-AppsMPL`, busca el archivo `.env.local` (si no existe, copia `.env.local.example` y renómbralo a `.env.local`).
2. Agrega o edita la línea: `N8N_API_KEY=` seguida de la key nueva del Paso 1.
3. Guarda el archivo.

---

## 5. Crear el Connected App en Salesforce (el más largo — hazlo con calma)

Esto reemplaza la forma en que n8n se conecta a Salesforce, porque Salesforce está retirando el método viejo (usuario/contraseña) y ya empezó a restringirlo desde 2025.

1. **Generar un certificado** (una sola vez, alguien con conocimiento técnico o puedo ayudarte a correrlo):
   ```
   openssl req -x509 -sha256 -nodes -days 3650 -newkey rsa:2048 -keyout mpl_jwt.key -out mpl_jwt.crt
   ```
   Esto genera dos archivos: `mpl_jwt.key` (privado, nunca lo compartas) y `mpl_jwt.crt` (público).

2. **En Salesforce**: Setup → busca "App Manager" → **New Connected App**.
   - Activa "Enable OAuth Settings".
   - Marca "Use digital signatures" y sube el archivo `mpl_jwt.crt`.
   - En "Callback URL" pon cualquier URL válida (no se usa realmente), por ejemplo: `https://login.salesforce.com/services/oauth2/callback`.
   - En "Selected OAuth Scopes" agrega: `api`, `refresh_token`, `offline_access`.
   - Guarda. Te va a mostrar un **Consumer Key** — cópialo.

3. **Crea un usuario de integración** en Salesforce, dedicado solo para esto (no el usuario personal de nadie), con acceso limitado solo a los objetos que el portal necesita.

4. En el Connected App que creaste → **Manage** → en la política de acceso, selecciona "Admin approved users are pre-authorized" y asigna el perfil del usuario de integración.

5. **En n8n**: Credentials → **New** → busca "Salesforce JWT" (no "Salesforce OAuth2").
   - Client ID: el Consumer Key del paso 2.
   - Private Key: el contenido completo de `mpl_jwt.key`.
   - Username: el correo del usuario de integración del paso 3.
   - Environment: **Production** (no Sandbox).

6. Reemplaza la credencial vieja por esta nueva en estos workflows de n8n: `Buscar Poliza Detalle1`, `Obtener Datos de Poliza`, `Crear Reclamo Final`, `Datos del Reclamo`.

7. Corre cada workflow una vez a mano para confirmar que responde bien.

---

## Checklist

- [x] API key de n8n rotada (2026-07-20). Nota: actualizar la nueva key en `.env.local` si se usan los scripts de `legado-miniportal/scripts-n8n/`.
- [x] Contraseña FTP de Hostinger rotada (2026-07-08, cuenta `u270753484.localizadoc.com`)
- [ ] SQL corrido en Supabase (dice "Success") — la migración Fase 0 está aplicada en el stack **local**; falta confirmar que corrió en la Supabase nube (`mssdtyludtbjdijexunr`). Las migraciones de Reclamos Incremento 1 y 2 sí están aplicadas en la nube.
- [ ] Nueva API key de n8n pegada en `.env.local` (solo hace falta si se usan los scripts de `legado-miniportal/scripts-n8n/`)
- [x] Certificado digital generado (2026-07-08, 10 años, en `C:\Users\IT\.mpl-certs\` — fuera de OneDrive a propósito)
- [x] App creada en Salesforce (2026-07-08). Nota: los Connected Apps clásicos están deshabilitados en la org; se creó una **External Client App**: "n8n JWT MPL" (API `n8n_JWT_MPL`), flujo JWT Bearer, ámbitos `api` + `refresh_token/offline_access`.
- [x] Usuario de integración: se usa **marcelo@mpl.hn** (no hay licencias para un usuario dedicado), pre-autorizado por perfil Administrador del sistema.
- [x] Credencial JWT nueva en n8n ("Salesforce JWT account"), en uso por los 4 nodos Salesforce del workflow MPL-Flujo-Reclamo-Gastos-Medicos. Verificada con una ejecución real completa en el E2E del Incremento 2 (2026-08-06, creó un Case real).

---

# Pendientes del Incremento 0 de RRHH (2026-08-21)

## 1. Correr las cuatro migraciones en Supabase, EN ESTE ORDEN

Van al SQL Editor del proyecto de la nube, una por una. Las cuatro son idempotentes: se pueden
correr dos veces sin duplicar nada. Ya se probaron contra un Postgres 16 con los 44 empleados del
seed, en los dos escenarios (con la Fase 0 aplicada y sin ella).

1. `supabase/migrations/20260821000000_rrhh_permisos.sql` — las tres columnas de permiso.
2. `supabase/migrations/20260821000001_rrhh_catalogos.sql` — empresas, departamentos, puestos y la
   capa organizacional de `employees`, con el backfill.
3. `supabase/migrations/20260821000002_rrhh_roles.sql` — los cinco roles del portal.
4. `supabase/migrations/20260821000003_rrhh_sync_dept.sql` — el trigger que sincroniza `dept`.

**El orden importa.** La 3 depende de la 1 (necesita las columnas nuevas), y la 4 depende de la 2
(necesita el catálogo). Correr la 4 antes de la 2 no rompe nada, pero el trigger no tendría de
dónde leer el nombre.

### Después de la 2, correr esta auditoría y anotar el resultado

```sql
select count(*) filter (where departamento_id is not null) as ligados,
       count(*) filter (where departamento_id is null)     as sin_ligar,
       count(*) filter (where empresa_id is null)          as sin_empresa,
       count(*)                                            as total
from employees;

select nombre from rrhh_departamentos order by nombre;
```

Contra el padrón del seed daba: **13 ligados, 31 sin ligar, 0 sin empresa, 44 total**, y 10
departamentos con `Producción` y `Producción TGA` separados. Si en la nube los números difieren,
ese es el inventario real que RRHH va a limpiar desde `/portales/rrhh`.

## 1-bis. Las tres migraciones del Incremento 1

Van **después** de las cuatro del Incremento 0, en este orden. También idempotentes, y también
probadas contra un Postgres 16 con las 7 migraciones aplicadas desde cero sobre los 44 empleados
del seed.

5. `supabase/migrations/20260822000000_rrhh_expediente.sql` — expediente sensible, contratos con
   historial salarial, movimientos, y la banda salarial de los puestos.
6. `supabase/migrations/20260822000001_rrhh_documentos.sql` — documentos con vencimiento y el
   bucket privado `rrhh-documentos`.
7. `supabase/migrations/20260822000002_rrhh_expediente_detalle.sql` — dependientes, educación e
   historial laboral.

**Aviso:** de la 5 en adelante la base ya contiene salarios y cuentas bancarias. La capa de
consulta que los protege (`lib/rrhh/compensacion.ts` y el resto del Incremento 1) **todavía no
está escrita**: las tablas tienen RLS con cero políticas, así que solo entra la service role key
del servidor y nadie puede leerlas desde el navegador, pero conviene no cargar salarios reales
hasta que el cortafuegos de la aplicación esté implementado y verificado.

### Después de la 5, correr esta verificación

```sql
-- Debe dar 0 filas: ninguna columna de compensación entró a employees.
select column_name from information_schema.columns
where table_name = 'employees'
  and (column_name like '%salario%' or column_name like '%cuenta%' or column_name = 'banco');

-- Las tres tablas nuevas: rls debe ser true y politicas 0.
select c.relname, c.relrowsecurity as rls, count(p.polname) as politicas
from pg_class c left join pg_policy p on p.polrelid = c.oid
where c.relname in ('rrhh_expediente','rrhh_contratos','rrhh_movimientos')
group by 1,2;
```

## 2. Puesta en marcha (solo el super admin puede)

`app/portales/admin/*` exige `is_super_admin` estricto, así que esto solo lo puede hacer
`soportetecnico@mpl.hn`.

- [ ] Abrir `/portales/admin/roles`. Debe abrir en RRHH mostrando **5 roles**, y al editar
      cualquier rol deben verse **7 toggles de permiso, no 4**.
- [ ] Abrir `/portales/admin/usuarios`. Debe cargar sin error (es el escenario del crash que se
      blindó) y RRHH debe aparecer en el bloque activo, ya no en "Próximamente".
- [ ] Crear la fila de `portal_users` para **`rrhh@mpl.hn` (la jefatura de RRHH)**. Ya está en
      `employees` (el padrón de `supabase/seed.sql`) pero **no** en `portal_users`, así que hoy el módulo no tiene
      ni un usuario real.
- [ ] Darle acceso a RRHH y **subirla de `colaborador` a `admin_rrhh`**: el toggle asigna el
      mínimo privilegio por diseño.
- [ ] Entrar con ella y confirmar que la franja dice "Administrador RRHH" y que
      `/portales/rrhh` abre.

## 3. Recorrido de no-regresión de IT Manager

Ninguna de estas pantallas tiene tests, así que la única red es manual. El modo de fallo de este
repo es **silencioso** (una consulta que falla devuelve lista vacía), así que hay que confirmar
que cada pantalla **muestra datos**, no que "no da error":

- [ ] `/portales/it-manager/tickets` — la cola **tiene** tickets. Es el punto más delicado:
      `ticket-queries.ts:7` nombra `dept` en un select anidado y devuelve `data ?? []`.
- [ ] `/portales/it-manager/costs`, pestaña "Por Departamento" — el total **no** es `$0.00`, y
      las licencias se agrupan por los nombres del catálogo en vez de colapsar en
      "Sin departamento".
- [ ] `/portales/it-manager/employees` — editar un empleado: el campo Departamento ahora es un
      **selector**, no un campo de texto. Guardar y confirmar que la columna "Depto" muestra el
      nombre del catálogo.
- [ ] La lista lateral de Usuarios **cambia de aspecto** para los empleados recién ligados: pasa
      de mostrar la sede a mostrar el departamento. Es esperado, no una regresión.
- [ ] `/portales/it-manager/onboarding` — el paso 1 tiene selector de departamento; completar un
      onboarding entero.
- [ ] `/portales/it-manager/offboarding`, `assets`, `licenses`, `renewals`, `actividad` y el
      tablero: que muestren datos.

## 4. Datos que el sistema todavía no tiene

- [ ] **El organigrama.** Los ~60 empleados tienen `jefe_id` en NULL y no hay ninguna fuente en el
      sistema de quién reporta a quién. Mientras esté vacío, el rol `jefatura` existe pero cada
      jefatura se ve solo a sí misma — correcto y seguro, pero el rol queda inerte.
- [ ] **Las otras dos empresas.** El backfill puso las 44 filas en MPL Asesores porque el sistema
      no tiene el dato de quién pertenece a cuál. Los ~6 de las otras dos los reasigna RRHH.
      Y las empresas están sembradas como "Empresa 2" y "Empresa 3": hay que ponerles su nombre y
      su RTN reales.

## 5. Bug preexistente, ajeno a este incremento

`lib/it-manager/ticket-actions.ts:68-80` — `createTicketPublic` hace
`.insert({ ...data, ... })` y `data` incluye `sede`, pero la tabla `tickets` **no tiene** columna
`sede` (verificado: cero coincidencias en todas las migraciones). El formulario público de
`/portales/soporte` debe estar fallando con `PGRST204` en cada envío. La intención era guardarla
en `notes`. Se arregla con `const { sede, ...rest } = data` antes del insert.

---

# Pendientes del Incremento 2 de RRHH — Vacaciones y ausencias (2026-08-22)

## 1-ter. Las dos migraciones del Incremento 2

Van **después** de las siete anteriores. Ya las corriste; quedan anotadas para el registro.

8. `supabase/migrations/20260822000003_rrhh_vacaciones.sql` — feriados, períodos de vacaciones,
   solicitudes y `rrhh_ausencias` (una fila por día, que es el contrato con la planilla del
   Incremento 5).
9. `supabase/migrations/20260822000004_rrhh_colaborador_solicita.sql` — sube `can_create` del rol
   `colaborador` para que pueda pedir sus propias vacaciones.

## 2-ter. ~~LO ÚNICO QUE BLOQUEA EL USO: los feriados móviles~~ ✅ RESUELTO (2026-08-24)

Los móviles de **2026 y 2027 ya están** en la migración `20260825000001_rrhh_feriados_moviles.sql`.
Con eso se desbloquea crear y aprobar solicitudes en esos dos años.

| | Semana Santa | Semana Morazánica |
| --- | --- | --- |
| **2026** | jue 2 y vie 3 de abril | mié 7, jue 8 y vie 9 de octubre |
| **2027** | jue 25 y vie 26 de marzo | mié 6, jue 7 y vie 8 de octubre |

Las de Semana Santa salen de la Pascua (algoritmo de Meeus: 5 de abril de 2026 y 28 de marzo de
2027) y coinciden con las candidatas que estaban anotadas acá, calculadas por separado. La semana de
octubre la **confirmó MPL**: cierra miércoles, jueves y viernes completos. El decreto habla del
miércoles a partir del mediodía, pero la tabla guarda días enteros y contar ese medio día como
laborable le descontaría vacaciones a alguien que tuvo la oficina cerrada.

**No se carga el Sábado de Gloria** (ni el sábado y domingo de la Morazánica): en MPL no se trabaja
fin de semana y `esHabil` ya los excluye por día de la semana, así que esas filas no cambiarían
ningún cálculo. Si algún día hay turnos de sábado, se agregan con un insert de una línea.

### ✅ 2028, 2029 y 2030 también están cargados (2026-08-24)

Migración `20260825000002_rrhh_feriados_moviles_2028_2030.sql`. Con eso **ningún año del rango
2026-2030 queda a medias**. El punto ciego que dejaba pasar ese caso —el aviso miraba si el año
tenía ALGÚN feriado, no si tenía los móviles— se cerró aparte: ver §19-quinquies.

| | Semana Santa | Semana Morazánica |
| --- | --- | --- |
| **2028** | jue 13 de abril (ver abajo) | mié 4, jue 5 y vie 6 de octubre |
| **2029** | jue 29 y vie 30 de marzo | mié 3, jue 4 y vie 5 de octubre |
| **2030** | jue 18 y vie 19 de abril | mié 2, jue 3 y vie 4 de octubre |

**2028 queda con 4 móviles y no 5, y no es un faltante:** el Viernes Santo de 2028 cae el **14 de
abril**, que ya estaba sembrado como Día de las Américas desde el Incremento 2. La fecha es la clave
primaria, así que la fila se conserva como `fijo` y sólo se le ajustó el nombre a "Día de las
Américas y Viernes Santo". El día no es más ni menos feriado por tener dos motivos y ningún cálculo
cambia — la app sólo lee `fecha`, nunca el nombre.

**El conteo esperado**, entonces: 5 fijos y 5 móviles por año, salvo 2028 que tiene 5 y 4.

### Verificación después de cargarlos

```sql
-- Debe listar 2026 y 2027 con moviles > 0. Los años que sigan en 0 siguen bloqueados.
select substring(fecha::text,1,4) as anio,
       count(*) filter (where tipo='fijo')  as fijos,
       count(*) filter (where tipo='movil') as moviles
  from rrhh_feriados group by 1 order by 1;
```

## 3-ter. Recorrido de no-regresión y de estreno del Incremento 2

Lo que sí está automatizado son las 422 pruebas y la verificación contra un Postgres real (ver §5).
Lo que **ninguna prueba puede cubrir** es que la pantalla muestre lo que RRHH espera:

- [ ] `/portales/rrhh/vacaciones` — la bandeja abre. Con los feriados aún sin cargar debe mostrar
      el aviso amarillo arriba, y crear una solicitud de 2026 debe ser **rechazado con un mensaje
      que explique por qué**, no aceptado en silencio.
- [ ] `/portales/rrhh/vacaciones/carga` — la conciliación contra el Excel de RRHH. Es la pantalla
      que más importa: si **todas** las diferencias son el mismo número, no son 44 errores sino un
      desajuste de criterio (lo más común: el Excel en días corridos y el artículo 346 en hábiles)
      y hay que resolverlo **antes** de cargar, no fila por fila.
- [ ] `/portales/rrhh/vacaciones/calendario` — navegar entre meses. Las celdas de relleno (los días
      del mes anterior y del siguiente) deben mostrar ausencias si las hay; si aparecieran siempre
      vacías, la consulta se achicó al mes.
- [ ] `/portales/rrhh/mis-vacaciones` — con `soportetecnico@mpl.hn` debe mostrar saldo propio
      (está en `employees`). Confirmar que el aviso de vencimiento aparece solo cuando hay días que
      perder de verdad.
- [ ] **Aprobar una solicitud y verificar que la planilla la ve:**
      `select count(*) from rrhh_ausencias where solicitud_id = '<id>'` debe dar tantas filas como
      días hábiles dijo la solicitud. Si da 0, la aprobación no materializó.
- [ ] **Cancelar esa misma aprobación** y verificar que las filas se fueron. Si quedaran, el saldo
      seguiría descontando días que la persona no tomó.
- [ ] Entrar con un usuario de rol `jefatura` (cuando exista) y confirmar que el formulario de nueva
      solicitud le muestra un **selector** de colaborador, no un campo fijo. Era un bug: la jefatura
      quedaba atada al primero de su equipo por orden alfabético (corregido, con test de regresión).

## 4-ter. Hallazgos nuevos de la verificación — no bloquean, conviene decidirlos

1. **El offboarding de IT no toca `estado_laboral`.** `lib/it-manager/actions.ts:230` pone
   `status='inactive'` y `end_date`, y `estado_laboral` se queda en `'activo'`. Verificado contra la
   base. Hoy no hace daño porque el padrón de RRHH filtra por `status`, pero son dos columnas que
   dicen cosas distintas de la misma persona. **Le corresponde al Incremento 3**, que unifica
   onboarding y offboarding entre IT y RRHH.
2. **Borrar una `rrhh_solicitud` deja sus ausencias huérfanas** (`solicitud_id` queda nulo, por
   `on delete set null`). Siguen consumiendo saldo y se vuelven indistinguibles de una ausencia
   registrada directamente por RRHH. Hoy no pasa —el flujo cancela, nunca borra— y conservar el
   hecho es más seguro que borrarlo, pero conviene saberlo antes de escribir cualquier limpieza.
3. **`rrhh_puestos` tiene banda salarial y `lib/rrhh/catalogos.ts` no la expone todavía.** La
   columna existe desde el Incremento 1 y el CHECK de coherencia funciona (verificado con datos:
   rechaza `max < min` tanto en insert como en update). Falta la pantalla.

## 5-ter. Lo que YA quedó verificado contra un Postgres 16 real

Para que no haya que repetirlo: se levantó un clúster desechable, se restauró el esquema previo a
RRHH y se aplicaron **las nueve migraciones desde cero**.

- **Idempotencia:** tres pasadas completas de las nueve, cero errores.
- **14 tablas** `rrhh_*`, todas con RLS activo y **cero políticas** (solo entra la service role del
  servidor), y todas con grant a `service_role`.
- **Los 5 roles** en el orden correcto de `created_at`, con `colaborador` **último** — de eso depende
  que el `roles.at(-1)` de `/portales/admin/usuarios` asigne el mínimo privilegio.
- **La premisa del cortafuegos:** `employees` tiene 19 columnas y **ninguna** de compensación. Es lo
  que hace que el `select('*')` de IT Manager no pueda filtrar un salario. Ahora hay un test
  (`lib/rrhh/esquema.test.ts`) que falla si una migración futura agrega una columna sensible ahí.
- **Triggers sobre `employees`:** los tres conviven en el orden que dice su nombre —
  `a_rrhh_empresa_por_defecto` (BEFORE INSERT), `b_rrhh_sincronizar_dept` (BEFORE INSERT/UPDATE) y
  `employees_updated_at` (BEFORE UPDATE), que sigue reescribiendo la marca de tiempo.
- **`deleteEmployee` de IT Manager sigue funcionando:** un empleado con filas en las **diez** tablas
  satélite se borra con un `delete` plano y arrastra las 15 filas en cascada, sin un solo error de
  clave ajena.
- **Las cuatro escrituras de IT Manager sobre `employees`** (onboarding, alta desde la lista, cambio
  de estado y edición completa) pasan tal como las manda el código hoy.
- **Restricciones probadas una por una, por código de salida y no mirando la salida:** los dos
  `unique` (períodos y ausencias), que la misma fecha con **tipo distinto** sí se permite, los CHECK
  de tipo/estado/origen, que `'incapacidad'` **no** puede ser una solicitud (la base coincide con el
  `TipoSolicitable` de TypeScript), la PK de feriados, `jefe_id` apuntándose a sí mismo, `RESTRICT`
  al borrar una empresa en uso, y que al borrar a un jefe los subordinados y su departamento
  sobreviven sin jefe en vez de desaparecer.
- **La idempotencia de la aprobación:** reinsertar la misma ausencia falla, pero con
  `on conflict do nothing` no — que es exactamente de lo que depende poder reintentar una aprobación
  a medio camino.

## 6-ter. ~~Otro bug preexistente, ajeno a este incremento~~ ✅ CORREGIDO (2026-08-24, PR #41)

`lib/reclamos/adjuntos.ts` — `rutaAdjunto` tomaba como extensión **todo lo que sigue al último
punto**, sin comprobar que pareciera una extensión. En `'../../etc/passwd'` el último punto está en
la posición 4, así que `/etc/passwd` se concatenaba **sin sanear** y salía
`rec-1/<uuid>-.._../etc/passwd`.

Se corrigió portando las tres líneas de `lib/rrhh/documentos.ts`: la cola sólo se acepta como
extensión si cumple `/^\.[a-zA-Z0-9]{1,10}$/`.

**Dos cosas que se aprendieron al arreglarlo**, y que corrigen lo que decía esta nota:

- **Sí era alcanzable.** El nombre no lo pone sólo el navegador: llega por `firmarSubidaAction`, que
  es una server action, y `validarArchivo` únicamente mira tamaño y tipo MIME. Una llamada fabricada
  por alguien con permiso de adjuntar podía mandar cualquier cadena.
- **El daño no era escaparse a otro reclamo** —Supabase Storage trata la clave como texto opaco, así
  que el objeto seguía colgando de `rec-1/`— sino que la clave dejaba de tener dos segmentos y
  `formaValidaDePath` la rechazaba: el archivo se subía, se registraba y **ya no se podía borrar**.

---

# Pendientes del Incremento 3 de RRHH — Onboarding y offboarding (2026-08-23)

## 1-quater. La décima migración

`supabase/migrations/20260823000000_rrhh_procesos.sql` — la plantilla de tareas, los procesos y sus
tareas, más un índice sobre `employees` que conviene leer antes de correr (§2-quater).

Va después de las nueve anteriores. Probada contra un Postgres 16 con las nueve aplicadas desde
cero: tres pasadas sin errores, y las diez restricciones nuevas comprobadas una por una.

## 2-quater. ⚠️ ANTES DE CORRERLA: el correo del padrón

La migración crea un índice único sobre `lower(btrim(email))` en `employees`, y **puede fallar**.
Si falla, no es un error de la migración: es que el padrón ya tiene dos fichas de la misma persona
escritas con distinta capitalización.

**Correr esto primero.** Si devuelve filas, hay que resolverlas a mano antes de la migración:

```sql
-- Duplicados de capitalización. Debe dar 0 filas.
select lower(btrim(email)) as correo, count(*) as fichas, array_agg(id) as ids
from employees group by 1 having count(*) > 1;

-- Correos guardados sin normalizar. Debe dar 0 filas.
select id, first_name, last_name, email from employees where email <> lower(btrim(email));
```

**Por qué importa tanto:** `employees.email` ya tenía UNIQUE, pero **distingue mayúsculas** —
verificado contra un Postgres real: `Ana.Cruz@MPL.HN` y `ana.cruz@mpl.hn` entran como dos filas y
la base no dice nada. Y ese correo es la **única** llave entre `employees` y `portal_users`: no hay
FK. Dos fichas de la misma persona significan la antigüedad partida en dos, el expediente partido
en dos, y el vínculo del portal apuntando a una de las dos sin que nadie sepa a cuál.

Si la segunda consulta devuelve filas pero la primera no, no hay duplicado: solo hay que
normalizarlas, y entonces la migración pasa.

```sql
update employees set email = lower(btrim(email)) where email <> lower(btrim(email));
```

## 3-quater. El alta de colaborador — lo que cambia para RRHH

Decisión de MPL: **el padrón se escribe en RRHH e IT lo consume.** Hasta ahora era al revés, y el
alta la hacía el portal que no tenía la fecha de ingreso.

- [ ] `/portales/rrhh/colaboradores` tiene ahora **Nuevo colaborador**. Pide nombre, apellido,
      correo, sede y **fecha de ingreso** (obligatoria), más empresa, departamento, puesto,
      jefatura y tipo de contrato.
- [ ] El botón solo aparece con **alcance `todos`** — `admin_rrhh`, `analista_rrhh`. Una jefatura
      tiene `canCreate` para registrar solicitudes de su equipo, no para contratar; la acción lo
      rechaza además de que la pantalla no lo ofrezca.
- [ ] La casilla **iniciar onboarding** viene marcada solo si el ingreso es hoy o futuro. Para
      registrar a alguien que ya trabaja acá, dejala desmarcada.
- [ ] **El correo que ya existe** no crea una segunda ficha: avisa quién es y enlaza a su ficha. Si
      la persona está inactiva, el mensaje dice que hay que reactivarla para que conserve su
      antigüedad.
- [ ] Probar que el departamento elegido aparece en la columna "Depto" de
      `/portales/it-manager/employees`: lo sincroniza el trigger, no la aplicación.

**Todavía NO se le quitó a IT su formulario de alta.** Es la Task 6 del plan, y el orden importa:
primero esta pantalla tiene que estar probada con datos reales. Mientras las dos existan, las dos
funcionan — la de IT sigue creando gente sin fecha de ingreso, así que conviene usar la de RRHH.

## 4-quater. Lo que YA quedó verificado contra un Postgres 16 real

- **Idempotencia:** tres pasadas de la migración, cero errores.
- **El índice único parcial** (un solo proceso abierto por persona y tipo) hace exactamente lo que
  dice: rechaza dos onboardings abiertos, rechaza uno abierto más uno bloqueado, y **acepta** un
  onboarding completado más uno nuevo — que es el caso de la recontratación.
- **Una tarea derivada no se puede marcar a mano**, ni al insertarla ni con un update: lo impide un
  CHECK, no solo la acción. Es la regla que hace que el bloqueo del offboarding signifique algo.
- **`deleteEmployee` de IT Manager sigue funcionando** con las tres tablas nuevas colgando: el
  proceso y sus diez tareas se van en cascada, el **catálogo de plantillas queda intacto**, y el
  ticket sobrevive con `employee_id` nulo como siempre hizo.
- **Borrar un ticket no borra la tarea:** vuelve a estar sin materializar. Borrar el ticket no puede
  borrar el hecho de que la tarea hace falta.
- **La tabla `tickets` no cambió:** 16 columnas, ninguna de proceso.
- **El alta, con el insert exacto que manda la acción:** los dos triggers hacen su parte — la
  empresa principal se asigna sola y `dept` se sincroniza desde `departamento_id`.
- **El índice nuevo de correo** rechaza el duplicado de capitalización y el de espacios, acepta un
  correo genuinamente distinto, y acepta uno con guion bajo (que una comparación con `ilike` habría
  confundido con cualquier carácter).

## 5-quater. La checklist sembrada — es una PROPUESTA

17 tareas: onboarding 5 de RRHH + 5 de IT, offboarding 4 de RRHH + 3 de IT. Están en
`rrhh_plantilla_tareas` y **se ajustan desde la tabla, sin desplegar nada**.

- [ ] Revisarla con RRHH y corregirla. Es la pregunta abierta 2 del plan, y media hora sentados
      evita que la pantalla nazca con tareas que nadie hace y sin las que sí.

Las dos que **bloquean** el cierre de una baja son `equipos_devueltos` y `licencias_revocadas`, y
las dos son derivadas: se comprueban contra el inventario y nadie las puede marcar.

```sql
-- Ver la checklist actual
select tipo_proceso, carril, orden, clase, clave, titulo, obligatoria, bloquea_cierre
from rrhh_plantilla_tareas where activo order by tipo_proceso, carril, orden;

-- Desactivar una tarea que MPL no usa (no se borra: los procesos ya corridos la conservan)
update rrhh_plantilla_tareas set activo = false where clave = 'induccion';
```

⚠️ Si se agrega una tarea de clase `derivada`, su `clave` tiene que ser una de las cuatro que el
motor sabe comprobar (`equipo_asignado`, `licencias_asignadas`, `equipos_devueltos`,
`licencias_revocadas`). Una clave derivada que el motor no conozca es una tarea que no se va a
poder cerrar nunca.

## 7-quater. ⚠️ Recorrido de no-regresión de IT Manager — el cambio de dirección del padrón

Este es el cambio de este incremento que **toca IT Manager en producción**. Ninguna de esas
pantallas tiene tests, así que la única red es este recorrido. Hacerlo **después** de correr la
décima migración.

- [ ] `/portales/it-manager/employees` — la lista carga y muestra datos. El botón de arriba a la
      derecha ahora dice **"Dar de alta en RRHH"** y lleva a `/portales/rrhh/colaboradores`.
- [ ] **Editar** un empleado desde esa lista sigue funcionando y guarda. (Se quitó el alta, no la
      edición.)
- [ ] **Borrar** un empleado sigue funcionando. La cascada por las trece tablas satélite está
      probada contra un Postgres real, pero conviene verlo una vez en la nube.
- [ ] `/portales/it-manager/onboarding` — el paso 1 **ya no tiene formulario de alta**. Muestra los
      onboardings en curso de RRHH (si hay) y el selector del padrón. Completar un onboarding
      entero: asignar equipo y licencias, y confirmar.
- [ ] Después de ese onboarding, abrir el proceso en RRHH y confirmar que **"Equipo asignado" y
      "Licencias asignadas" aparecen cumplidas** sin que nadie las haya marcado. Es la prueba de que
      lo derivado funciona de punta a punta.
- [ ] `/portales/it-manager/offboarding` — **desmarcar** una licencia a propósito en el paso 3 y
      llegar al resumen: tiene que aparecer el aviso amarillo con lo que se queda asignado y su
      costo anual. Confirmar la baja.
- [ ] Abrir el proceso de baja en RRHH: esa licencia tiene que aparecer como **bloqueo**, con su
      monto, y el proceso no debe poder cerrarse.
- [ ] Revocar la licencia en IT y volver: el bloqueo desaparece y el cierre se habilita.
- [ ] `/portales/it-manager/tickets` — la cola sigue mostrando tickets. Los tickets creados desde un
      proceso de RRHH aparecen como `acceso` o `equipo`, con su SLA, dentro de los filtros de
      siempre.
- [ ] `costs`, `assets`, `licenses`, `renewals`, `actividad` y el tablero: que muestren datos.

**Si algo del alta hace falta con urgencia y RRHH no está disponible**, el camino no es volver a
crear desde IT: es darle acceso al portal de RRHH a quien lo necesite. Volver a abrir esa puerta es
volver a tener altas sin fecha de ingreso, que es de donde salía el problema.

## 8-quater. Las pantallas nuevas de procesos

- [ ] `/portales/rrhh/procesos` — la lista abre. Con la migración recién corrida está vacía y el
      mensaje explica desde dónde se inicia un proceso.
- [ ] Iniciar un onboarding desde la ficha de alguien: el panel "Altas y bajas" está arriba de la
      ficha. Lleva al detalle del proceso.
- [ ] En el detalle, **abrir los tickets del carril de IT** y confirmar que aparecen en
      `/portales/it-manager/tickets` con su número, su `type` (`acceso` o `equipo`) y su SLA.
- [ ] Marcar una tarea del carril de RRHH ("Contrato firmado") y confirmar que queda con tu correo
      y la fecha. Desmarcarla y confirmar que vuelve.
- [ ] Intentar marcar "Equipos devueltos": **no tiene botón**, y la línea de abajo dice contra qué
      se comprueba. Es lo esperado, no un error.
- [ ] Resolver en IT uno de los tickets creados y volver al detalle: la tarea aparece **hecha** sin
      que nadie la marque. Reabrir el ticket y confirmar que la tarea **vuelve a estar pendiente**.
- [ ] Con una baja bloqueada, comprobar que el botón de cerrar está apagado **y que el motivo está
      escrito al lado**. Es lo único de estas pantallas que ninguna prueba automática cubre: el test
      verifica que el dato llega, no que esté renderizado.
- [ ] Cancelar un proceso de prueba con un motivo y confirmar que el motivo queda visible.

## 9-quater. Cierre del Incremento 3 — lo verificado y lo que falta

**Verificado contra un Postgres 16, sobre una instalación LIMPIA de las diez migraciones:**
tres pasadas sin errores; 17 tablas `rrhh_*` con RLS y cero políticas; `employees` sigue en 19
columnas y **cero sensibles**; `tickets` sigue en 16 columnas y **ninguna de proceso**;
`deleteEmployee` arrastra en cascada las once tablas directas **y las siete tareas del proceso**,
que cuelgan de `rrhh_procesos` (cascada de dos niveles), dejando el catálogo intacto; y dieciocho
restricciones probadas una por una por código de salida.

**Las 523 pruebas y `tsc --noEmit` cubren la lógica.** Lo que NO cubren, y por qué:

1. **Que la pantalla pinte lo que el servidor calculó.** Los tests estructurales verifican que el
   dato llega a la vista, no que esté renderizado. Un caso concreto está anotado en el propio test:
   el motivo del cierre junto al botón apagado.
2. **El cruce de los dos portales sobre datos reales.** Resolver un ticket en IT y ver la tarea
   cumplida en RRHH sin que nadie la marque es la prueba de punta a punta de todo el diseño, y no
   hay forma de escribirla sin las dos aplicaciones y una base.

Los dos están en los recorridos de §7-quater y §8-quater.

**Orden para poner esto en marcha:**

1. Correr las consultas de §2-quater (duplicados de correo). Si devuelven filas, resolverlas.
2. Correr `20260823000000_rrhh_procesos.sql`.
3. Revisar la checklist sembrada con RRHH (§5-quater) y ajustarla desde la tabla.
4. Recorrido de §8-quater (las pantallas nuevas) y §7-quater (no-regresión de IT Manager).
5. Cargar los feriados móviles (§2-ter). Es lo único que sigue bloqueando el uso de vacaciones.

**Sigue abierto y no depende de código:** con cuánta antelación se inicia un onboarding. El sistema
no lo impone, pero de eso depende que el correo esté listo el primer día.

---

# Incremento 4 — Task 1 (incapacidades y parámetros legales)

## 1-quinquies. La undécima migración

`supabase/migrations/20260824000000_rrhh_incapacidades.sql`, después de las diez anteriores.

Crea `rrhh_parametros_legales` y `rrhh_incapacidades`, agrega `rrhh_ausencias.incapacidad_id`, y
extiende el CHECK de `rrhh_documentos.tipo` con tres tipos nuevos (`boleta_incapacidad`,
`amonestacion`, `evaluacion`).

**Se puede correr en cualquier momento y no rompe nada que esté funcionando hoy.** A diferencia de la
migración del Incremento 3, ninguna pantalla existente consulta estas tablas todavía: las pantallas
que las van a usar son las Tasks 3 en adelante. Aplicada tres veces contra un Postgres 16 real, sin
errores.

Una sola cosa cambia de comportamiento al aplicarla: el `select` de tipo de documento del expediente
empieza a ofrecer las tres opciones nuevas.

## 2-quinquies. ⚠️ LO QUE FALTA PARA QUE EL REPARTO FUNCIONE: los días patrono / IHSS

Es el mismo caso que los feriados móviles del Incremento 2, y se resolvió igual: **la estructura
queda cargada, el número no.**

La migración siembra tres claves con `valor` en nulo:

| Clave | Qué falta confirmar |
| --- | --- |
| `incapacidad.enfermedad.dias_patrono` | Cuántos días calendario paga el patrono antes del subsidio del IHSS |
| `incapacidad.maternidad.dias_patrono` | La maternidad tiene su propio plazo, y no es el de enfermedad |
| `incapacidad.riesgo_profesional.dias_patrono` | El riesgo profesional lo cubre el IHSS con reglas propias |

**Mientras el valor esté en nulo, la pantalla registra la incapacidad completa —los días, el tipo, la
boleta, el médico— y AVISA en lugar de mostrar un reparto.** Un reparto mal calculado es dinero mal
pagado a una persona, y sale plausible. Preferimos no tener el número y decirlo.

Hay una segunda incógnita, más chica y más fácil de pasar por alto: **si esos días se cuentan
calendario o hábiles.** Está sembrado como `dias_calendario`, que es la práctica habitual, pero
también es parámetro (columna `unidad`) y conviene confirmarlo en la misma conversación.

Para cargar uno, en el SQL Editor:

```sql
update rrhh_parametros_legales
   set valor = <dias>, fuente = '<decreto o artículo>', nota = '', updated_at = now()
 where clave = 'incapacidad.enfermedad.dias_patrono' and vigente_hasta is null;
```

Re-aplicar la migración **no** pisa un valor ya cargado: el sembrado va con `on conflict do nothing`,
y se comprobó cargando un valor y volviendo a correrla entera.

**Si el número cambia más adelante** (un decreto nuevo), no se edita la fila: se le pone
`vigente_hasta` a la vieja y se inserta la nueva con su `vigente_desde`. Así una incapacidad de marzo
se sigue recalculando con el parámetro que regía en marzo. El índice único parcial impide dejar dos
vigencias abiertas de la misma clave, que es el error que de verdad se comete.

### Verificación después de aplicar

```sql
-- Los tres parámetros. `valor` en null es lo esperado hasta que el contador lo confirme.
select clave, valor, unidad, vigente_desde, vigente_hasta, fuente
from rrhh_parametros_legales order by clave;

-- El CHECK de documentos debe listar 14 tipos.
select pg_get_constraintdef(oid) from pg_constraint
where conrelid = 'rrhh_documentos'::regclass and conname = 'rrhh_documentos_tipo_check';

-- La columna del vínculo, nullable.
select column_name, data_type, is_nullable from information_schema.columns
where table_name = 'rrhh_ausencias' and column_name = 'incapacidad_id';
```

## 3-quinquies. Lo que YA quedó verificado contra un Postgres 16 real

Sobre una copia del esquema con las diez migraciones anteriores, con **filas de verdad** — que es la
lección del Incremento 1, donde reporté un CHECK como "no dispara" cuando lo que pasaba era que la
tabla estaba vacía:

- Tres pasadas de la migración, `exit=0` y cero errores en las tres.
- Rechazan lo que deben: un `tipo` de documento inventado, `unidad = 'manzanas'`, una vigencia con
  `vigente_hasta` anterior a `vigente_desde`, una segunda vigencia abierta de la misma clave, una
  incapacidad con `hasta` anterior a `desde`, `dias_boleta = 0`, y anular sin motivo.
- Aceptan lo que deben: los tres tipos de documento nuevos, y una vigencia cerrada junto a una abierta
  de la misma clave.
- Las tres cascadas, que son las que fallan en silencio: borrar el **documento** deja la incapacidad
  viva con la boleta en null; borrar la **incapacidad** se lleva sus días de `rrhh_ausencias` y deja
  intacto el día que no le pertenecía; borrar el **empleado** limpia todo con un solo `delete`, que es
  lo único que hace `deleteEmployee` de IT Manager.

## 4-quinquies. Sigue pendiente para el resto del Incremento 4

**Un archivo de muestra del reloj marcador**, aunque sea de un solo día, y saber **qué número usa el
reloj para identificar a cada persona**. Sin eso, el importador se escribiría adivinando el formato de
las columnas, y un importador que las interpreta mal produce incidencias falsas para las 45 personas
de la planilla. Las Tasks 2 a 5 no dependen de él; la Task 6 sí.

## 5-quinquies. La pantalla de incapacidades — lo que cambia para RRHH

`/portales/rrhh/incapacidades`, nueva en el menú, y un bloque de incapacidades en la ficha de cada
persona.

**Se registra una incapacidad con:** el colaborador, el tipo (enfermedad, maternidad o riesgo
profesional), las fechas, opcionalmente los días que escribió el médico en la boleta, el médico, el
centro y el diagnóstico. La boleta escaneada se puede subir desde el mismo formulario: se guarda en el
expediente de la persona como `boleta_incapacidad` y queda enlazada al caso.

**Los días se registran automáticamente en `rrhh_ausencias`** con `tipo = 'incapacidad'`, que es lo
que la planilla ya consume desde el Incremento 2. No hay que capturarlos aparte.

**El reparto entre patrono e IHSS no se va a ver todavía**, y la pantalla dice por qué y qué clave hay
que cargar (§2-quinquies). No es un error: es la decisión de no mostrar un número que el sistema no
puede justificar.

**Una incapacidad no se borra: se anula con motivo.** El caso queda con su historia y sus días se
revierten de `rrhh_ausencias`. El motivo es obligatorio y queda con el nombre de quien anuló.

**Dos incapacidades de la misma persona no pueden solaparse.** Si hay que corregir fechas, primero se
anula la que está y después se registra la corregida.

**Los feriados sin cargar NO bloquean registrar una incapacidad**, a diferencia de las vacaciones.
Unas vacaciones consumen saldo y un conteo inflado le roba días a alguien; una incapacidad es un hecho
médico que ya ocurrió. Lo que sí se bloquea es el reparto, y sólo si el parámetro se cuenta en días
hábiles.

### El diagnóstico: quién lo ve

| Quién | Ve el diagnóstico |
| --- | --- |
| RRHH y super admin (alcance sobre todo el padrón) | Sí |
| La propia persona, sobre sí misma | Sí |
| Una jefatura, sobre su equipo | **No** — ve las fechas, el tipo y los días |

Una jefatura necesita saber que alguien está incapacitado y hasta cuándo, que es lo que le desarma el
equipo esta semana, y no necesita saber de qué. La columna no se pide en la consulta, así que no viaja
al navegador: no es un filtro de pantalla que se pueda desarmar agregando otro componente.

**Si MPL prefiere otra política** —por ejemplo que la jefatura sí vea el diagnóstico— se cambia en una
línea de `lib/rrhh/incapacidades-server.ts` (la función `columnas`). Decidilo y lo ajusto.

### Recorrido de estreno, en este orden

1. Entrar a **Incapacidades**. Debería estar vacía y mostrar el aviso amarillo de los parámetros que
   faltan sólo cuando haya casos registrados.
2. Registrar una incapacidad de prueba de tres días con una boleta en PDF. Comprobar que aparece con
   sus días calendario y hábiles, y que el clip de la boleta se ve.
3. Abrir la ficha de esa persona: el bloque de incapacidades debe mostrar el mismo caso.
4. Ir a **Vacaciones → calendario de ausencias** en el mes de la prueba: los días deben aparecer como
   ausencia por incapacidad. Es la comprobación de que la planilla los ve.
5. Poner en la boleta un número de días distinto al del rango: debe salir el aviso de discrepancia con
   los dos números. El sistema no corrige la boleta ni al revés.
6. Intentar registrar otra incapacidad que se solape: debe rechazarla nombrando la que estorba.
7. Anular la de prueba con un motivo. Volver al calendario: los días ya no deben estar.
8. Entrar con un usuario de jefatura, si hay uno, y comprobar que ve el caso de su equipo **sin** el
   diagnóstico ("Diagnóstico reservado").

---

# Incremento 4 — Task 9 (evaluaciones y disciplina)

## 6-quinquies. La duodécima migración

`supabase/migrations/20260824000001_rrhh_desempeno.sql`, después de `20260824000000`.

Crea `rrhh_competencias`, `rrhh_evaluaciones`, `rrhh_evaluacion_respuestas` y `rrhh_amonestaciones`.
**Requiere la migración anterior**, que es la que agrega `evaluacion` y `amonestacion` a los tipos de
documento. Aplicada tres veces contra un Postgres 16 real, sin errores, y las siete competencias
sembradas siguen siendo siete tras las tres pasadas.

Ninguna pantalla existente consulta estas tablas, así que se puede correr cuando quieras.

## 7-quinquies. ⚠️ Las siete competencias sembradas son una PROPUESTA

Igual que la checklist de onboarding del Incremento 3. Están para que la pantalla no salga vacía, no
porque sean las de MPL:

| Competencia | Categoría | Peso |
| --- | --- | --- |
| Cumplimiento de objetivos | general | 2 |
| Calidad del trabajo | general | 2 |
| Conocimiento técnico | técnica | 1 |
| Puntualidad y asistencia | conducta | 1 |
| Trabajo en equipo | conducta | 1 |
| Servicio al cliente | general | 1 |
| Iniciativa | general | 1 |

**Se ajustan desde la tabla, sin desplegar.** Y se pueden hacer competencias por puesto: una fila con
`puesto_id` aplica sólo a ese puesto, y se suma a las generales. Una con `puesto_id` nulo aplica a
todos.

Lo que **no** hay que hacer es borrar una competencia que ya se usó en una evaluación: se desactiva
(`activo = false`). Las evaluaciones viejas sobreviven igual —el nombre y el peso quedan copiados en
cada respuesta— pero desactivar es más limpio que borrar.

## 8-quinquies. La escala es de 1 a 5, y no hay etiquetas

La pantalla muestra la leyenda (1 = muy por debajo de lo esperado … 5 = muy por encima) y el promedio
ponderado, por ejemplo "4.2 de 5". **No dice "Destacado" ni "Insuficiente".**

Es deliberado: un rótulo así es una rúbrica, y MPL no la definió. Inventarla sería dejar en el
expediente de alguien un veredicto que el sistema se sacó de encima — el mismo criterio que con los
feriados móviles y los días del IHSS. **Si MPL quiere una rúbrica**, decime los cortes (por ejemplo
"3.5 a 4.2 = cumple") y la agrego como dato.

Lo mismo con la disciplina: la pantalla muestra cuántas amonestaciones hay en los últimos 12 meses y
cuántas en total, y ahí para. **No recomienda sanciones.** La escalada disciplinaria es política de
MPL; un umbral inventado aparecería como recomendación del sistema en un expediente que después puede
ir a un juzgado. Si MPL define la escalada, se agrega.

## 9-quinquies. Quién puede qué — confirmalo o decime

| Acción | Permiso | Quién, hoy |
| --- | --- | --- |
| Crear y llenar una evaluación | `canCreate` + alcance | RRHH y **jefatura** (sobre su equipo) |
| Enviarla al colaborador | `canCreate` + alcance | igual |
| **Firmarla** | sólo la persona evaluada | nadie más, ni un administrador |
| Borrar un borrador | `canDelete` | admin de RRHH |
| Registrar una amonestación | `canEdit` | **sólo RRHH** — la jefatura reporta, RRHH registra |
| Escribir el descargo | `canEdit` **o** la propia persona | RRHH transcribe, o la persona lo escribe |
| Borrar una amonestación | `canDelete` | admin de RRHH |

**Dos reglas que ningún permiso salta**, de la misma clase que "nadie aprueba su propia solicitud":

1. **Nadie se evalúa a sí mismo**, ni un administrador. Hacía falta: `colaborador` tiene `canCreate`
   desde el Incremento 2 para pedir sus vacaciones, así que sin esta regla podía evaluarse y firmarse
   solo. Si MPL quiere autoevaluación, va como una casilla aparte y explícita.
2. **Sólo el evaluado firma su evaluación.** Es lo único que hace que la firma signifique algo.

**Si MPL quiere que la jefatura amoneste directamente**, es un permiso nuevo en la matriz de roles —
decime y lo agrego.

## 10-quinquies. Tres decisiones de visibilidad

- **Un borrador no se le muestra al evaluado.** `borrador` significa "el evaluador la está
  escribiendo"; que el colaborador la vea a medias sería mostrarle notas que todavía pueden cambiar.
  Se filtra en la consulta, no en la pantalla.
- **Una jefatura ve las amonestaciones de su equipo.** Es el `aplicarAlcance` de siempre. Si MPL
  prefiere que la disciplina sea sólo de RRHH, se cambia en una línea de `desempeno-server.ts`.
- **La constancia de una amonestación escrita no se puede borrar** mientras la amonestación exista. El
  mensaje lo explica. Si se registró por error, primero se corrige la amonestación.

## 11-quinquies. Recorrido de estreno, en este orden

1. Entrar a **Desempeño**. Dos pestañas: Evaluaciones y Amonestaciones.
2. Revisar las siete competencias con RRHH (§7-quinquies) y ajustarlas desde la tabla si hace falta.
3. Crear una evaluación de prueba de alguien que **no** seas vos. Intentar crearla sobre vos mismo:
   debe rechazarla diciendo que nadie se evalúa a sí mismo.
4. Calificar todas las competencias tocando los números 1 a 5. Con una sin calificar, el botón de
   enviar debe estar apagado y decir cuál falta.
5. Enviarla. El promedio ponderado debe aparecer al lado — con peso 2, "Cumplimiento de objetivos"
   pesa como dos de las otras.
6. Entrar con el usuario de esa persona: debe ver la evaluación y el botón **Firmar mi evaluación**.
   Firmarla con un comentario. Con tu usuario de RRHH ese botón no debe aparecer.
7. En **Amonestaciones**, intentar registrar una **escrita sin adjuntar constancia**: debe rechazarla
   explicando que en Honduras es el documento el que la sostiene.
8. Registrarla con constancia. Agregar el descargo. Intentar borrar esa constancia desde el expediente
   de la persona: debe rechazarlo con la frase, no con un error de base.
9. Abrir la ficha de la persona: las evaluaciones y las amonestaciones deben aparecer en su bloque, con
   el conteo de los últimos 12 meses.

---

# Incremento 4 — cierre

## 12-quinquies. Lo que quedó verificado, y lo que no

**Verificado contra un Postgres 16 real, sobre una base creada DESDE CERO** (vacía más un stub de lo
que Supabase administra):

- **Las doce migraciones de RRHH son idempotentes**: tres pasadas, limpias las tres.
- **Cinco migraciones VIEJAS no son idempotentes y nunca lo fueron**: `init`, `activity_entity_ids`,
  `tickets`, `portal_users` y `portal_roles` fallan en la segunda pasada. El motivo no tiene arreglo
  bonito: Postgres no tiene `create policy if not exists`, así que `init.sql` explota al recrear la
  política `allow_all`. **No afecta a producción** —ahí se corrieron una vez, hace meses— y es de
  antes de este trabajo. Lo importante en la práctica: **no vuelvas a correr las migraciones de 2024**.
  Las de RRHH sí se pueden repetir sin miedo.
- **23 tablas `rrhh_*`** creadas desde cero, con sus datos sembrados: 3 parámetros legales sin valor,
  7 competencias, y los 17 pasos de la plantilla de procesos.
- **La cascada de borrado de un colaborador**, con todo colgando: 2 documentos, 1 incapacidad con su
  boleta, 5 días de ausencia, 1 amonestación escrita **con su constancia** (la del `restrict`, que era
  el riesgo real), 1 evaluación con sus 7 respuestas y 1 proceso abierto. Un solo `delete` y todo
  queda en cero, sin un error. Son **15 tablas satélite** en cascada sobre `employees`.
- **El reparto no muestra un número mientras el parámetro no esté cargado**, en las dos puntas: las
  tres claves están sembradas con valor nulo y el motor devuelve "sin parámetro", no cero.

**La tríada:** 646 pruebas en 36 archivos (eran 523 al cerrar el Incremento 3), `npx tsc --noEmit`
exit 0, `npm run build` exit 0.

**Lo que NO se pudo verificar acá:** el recorrido en el navegador. Hace falta la aplicación corriendo
contra una base real con sesión de Google. Los pasos están escritos en §5-quinquies (incapacidades) y
§11-quinquies (desempeño) para que alguien los haga. Las pruebas estructurales cubren que el dato
llegue a la vista, no que se pinte.

Y en particular **las dos compuertas necesitan dos sesiones distintas**: que nadie se evalúe a sí
mismo y que sólo el evaluado firme están probadas como propiedades del código —cada una con su
mutación deliberada que las rompe— pero no ejecutadas con dos usuarios. Son los pasos 3 y 6 del
recorrido de §11-quinquies.

## 13-quinquies. Orden para poner en marcha el Incremento 4

1. Correr `20260824000000_rrhh_incapacidades.sql`.
2. Correr `20260824000001_rrhh_desempeno.sql`.
3. Recorrido de §5-quinquies (incapacidades, 8 pasos).
4. Revisar las siete competencias con RRHH (§7-quinquies) y ajustarlas desde la tabla si hace falta.
5. Recorrido de §11-quinquies (desempeño, 9 pasos).
6. Cargar los tres parámetros de incapacidad cuando el contador los confirme (§2-quinquies). Hasta
   entonces la pantalla registra todo y avisa que no calcula el reparto.

## 14-quinquies. Lo que sigue abierto

**~~Bloquea el uso de vacaciones (desde el Incremento 2):~~ ✅ resuelto el 2026-08-24.** Los feriados
móviles están cargados de **2026 a 2030**, o sea todo el rango que tiene feriados fijos (§2-ter). No
queda ningún año a medias, y el punto ciego que no detectaba ese caso también se cerró (§19-quinquies).

**Bloquea el bloque de asistencia (Tasks 4 a 8, diferidas por decisión de MPL):**

- Un **archivo de muestra del reloj**, aunque sea de un solo día.
- Con qué **número identifica el reloj a cada persona** — de eso depende `employees.codigo_reloj`.
- Los **turnos reales** y la **tolerancia** de llegada tarde en minutos.

Sin esas tres cosas, `rrhh_marcajes` se diseñaría a ciegas: el particionado, la columna con la línea
cruda y el mapeo persona ↔ reloj dependen del formato real. El spec pide particionar desde el diseño
justamente porque rehacerlo después es caro.

**No bloquea nada, para decidir cuando se quiera:**

- **La rúbrica de la calificación**, si MPL quiere que un 4.2 diga algo además del número
  (§8-quinquies).
- **La escalada disciplinaria**, si MPL quiere que el sistema señale cuándo un historial amerita algo
  (§8-quinquies).
- **¿Qué se hace con las horas extra** — se pagan, se compensan con tiempo, o se registran nada más?
  Cambia lo que el Incremento 5 lee, no lo que se construyó.
- Con cuánta antelación se inicia un onboarding (abierto desde el Incremento 3).

**~~Bug preexistente, ajeno a estos incrementos:~~ ✅ corregido el 2026-08-24 (PR #41).**
`rutaAdjunto` en `lib/reclamos/adjuntos.ts` ya no toma como extensión cualquier cosa que siga al
último punto. Ver §6-ter, que además corrige dos cosas que esa nota daba por ciertas: sí era
alcanzable (el nombre viaja por una server action, no lo pone sólo el navegador) y el daño era que
el adjunto quedaba imborrable, no que se escapara a otro reclamo.

---

# Menú lateral, y el centro de costo como catálogo

## 15-quinquies. La decimotercera migración

`supabase/migrations/20260825000000_rrhh_centros_costo.sql`.

Crea `rrhh_centros_costo`, agrega `rrhh_departamentos.centro_costo_id`, **migra a la tabla nueva lo
que haya escrito a mano en la columna vieja, y sólo entonces la borra.**

### ⚠️ Correr esto ANTES de aplicar, para poder comparar después

```sql
select coalesce(nullif(btrim(centro_costo), ''), '(vacío)') as centro_costo, count(*)
from rrhh_departamentos group by 1 order by 2 desc;
```

Anotá el resultado. Lo esperado es que estén todos vacíos —el sembrado no puso ninguno— pero si
alguien tecleó centros de costo desde la pantalla, esta consulta los muestra y la de abajo comprueba
que llegaron completos al catálogo.

### Después de aplicar

```sql
-- Los centros que salieron de la migración, con sus departamentos.
-- Los conteos tienen que coincidir con la consulta de arriba.
select c.codigo, c.nombre, count(d.id) as departamentos
from rrhh_centros_costo c
left join rrhh_departamentos d on d.centro_costo_id = c.id
group by c.id, c.codigo, c.nombre order by c.codigo;

-- La columna vieja ya no está (0 filas).
select column_name from information_schema.columns
where table_name = 'rrhh_departamentos' and column_name = 'centro_costo';
```

**Probada contra un Postgres 16 real con datos sucios a propósito**: cinco departamentos con el mismo
centro escrito de tres formas (`ADM-01`, `adm 01`, ` ADM-01 `), uno distinto (`VEN-02`) y uno vacío.
Resultado: **dos** centros, con los tres primeros departamentos enganchados al mismo. Tres pasadas
seguidas, sin errores.

## 16-quinquies. Los códigos se comparan sin puntuación, y eso salió de probar

El catálogo usa un normalizador propio, `rrhh_normalizar_codigo`, distinto del de nombres.

`rrhh_normalizar_nombre` colapsa espacios y quita acentos, pero **conserva los guiones** — correcto
para un nombre, porque "Recursos Humanos" y "RecursosHumanos" no son lo mismo. Para un código es al
revés: es un identificador, y la puntuación no lo distingue.

La primera versión de la migración usaba el de nombres, y al probarla con datos sucios **'ADM-01' y
'adm 01' entraron como dos centros distintos** — justo el desorden que el catálogo vino a eliminar.
Con el normalizador de códigos, estas siete formas son el mismo centro:

`ADM-01` · `adm 01` · ` ADM-01 ` · `ADM01` · `adm.01` · `ADM_01` · `a d m 0 1`

**Consecuencia práctica:** al crear un centro, si ya existe con otra grafía la pantalla lo dice y
nombra el que ya está. Y un código de sólo puntuación (`---`) se rechaza: no identifica nada.

## 17-quinquies. Qué cambia en la pantalla de Catálogos

**Centros de costo, sección nueva**, arriba de Departamentos — un departamento elige el suyo de esa
lista, así que si está vacía hay que poder llenarla sin buscar dónde. Cada centro lleva **código**
(obligatorio, el que usa contabilidad) y **nombre** (opcional), y muestra cuántos departamentos lo
usan.

**Un centro no se borra: se desactiva.** Un centro con historia en la planilla no puede desaparecer
sin dejar sin explicación los períodos que ya se pagaron con él. Desactivarlo lo saca de las listas y
lo deja en el archivo; un departamento que ya lo tenía lo sigue mostrando, marcado como inactivo.

**Editar un departamento ahora cambia las tres cosas: nombre, sede y centro de costo.** Antes el
lápiz solo renombraba — la acción del servidor ya aceptaba sede y centro, pero la pantalla nunca los
mandaba, así que una vez creado el departamento esos dos campos eran inmutables.

## 18-quinquies. El menú lateral

Los dos portales de panel —IT Manager y RRHH— usan el mismo menú lateral contraíble, y **RRHH ya
tiene vuelta al catálogo de portales**, que era lo que le faltaba.

El estado contraído se guarda en una **cookie** (`mpl_sidebar`), no en `localStorage`. Es lo que quita
el parpadeo de la primera carga: la cookie viaja en la petición, así que el servidor ya sabe si el
menú va contraído y lo renderiza así. Con `localStorage` no podía saberlo —no existe del lado del
servidor— y el menú aparecía expandido y se corregía después de montar.

Es una preferencia de interfaz, no una credencial: la cookie lleva un `1` o un `0` y nada que
identifique a nadie.

**Nada de esto necesita migración ni configuración.** Entra con el despliegue.

---

# El punto ciego del aviso de feriados (2026-08-24)

## 19-quinquies. El aviso miraba si el año tenía feriados, no si tenía los que faltan

**No necesita migración ni configuración.** Entra con el despliegue.

Los feriados **fijos** se siembran de corrido para varios años; los **móviles** se cargan año por
año, porque dependen de la Pascua y de un decreto. La comprobación preguntaba "¿este año aparece en
`rrhh_feriados`?", así que un año con los fijos sembrados y sin los móviles **pasaba el filtro** —
teniendo cinco días de menos. No es hipotético: 2028, 2029 y 2030 estuvieron exactamente así, y el
sistema no dijo nada.

Lo que cambia:

- `getFeriados()` ahora lee la columna `tipo` y devuelve **los años que tienen al menos un móvil**,
  en lugar de los años que tienen algún feriado. El campo viejo se eliminó en vez de dejarlo al
  lado: así el compilador obliga a los seis consumidores a moverse, y el conjunto equivocado no
  queda disponible para que alguien lo use por descuido.
- `aniosSinFeriados` pasa a llamarse **`aniosIncompletos`**. El cuerpo no cambió: lo que estaba mal
  era el conjunto que se le pasaba, no cómo recorre el rango.
- Los avisos ya no dicen "no hay feriados cargados para 2031" —que sería falso si los fijos están—
  sino "faltan los feriados móviles de 2031: Semana Santa y la Semana Morazánica".

**Dónde se nota**, que son los seis lugares donde se hacía la pregunta:

| Dónde | Qué hace |
| --- | --- |
| `solicitudes-actions.ts` | **Impide crear** la solicitud de vacaciones |
| `incapacidades.ts` | **Impide calcular** el reparto patrono / IHSS |
| Vacaciones, Calendario, panel de SLA de tickets | Avisan |
| `incapacidades-server.ts` | Alimenta el conteo de cada caso |

**En producción no cambia el comportamiento de ningún año que hoy funcione:** 2026-2030 tienen sus
móviles desde ayer, y 2031 en adelante no tiene ni fijos ni móviles, así que ya estaba bloqueado. Lo
que cambia es el día que alguien siembre fijos de 2031-2035 sin los móviles: ahora el sistema lo
dice, en vez de contar de más.

### Lo que sigue sin detectar

Un año con la Semana Santa cargada y la Morazánica no: tiene móviles, así que pasa. Detectarlo
pediría saber en qué meses caen, o sea meter el calendario hondureño dentro de `habiles.ts` — lo
mismo que ese módulo prohíbe para la Pascua. **La defensa es cargar los dos grupos juntos**, como
hacen las dos migraciones de feriados móviles.

Tampoco puede exigirse un número de móviles por año: lo normal son cinco, pero 2028 tiene cuatro
porque el Viernes Santo cae sobre el Día de las Américas y esa fila se conserva como fija. Una
alarma que suena en un año legítimo enseña a ignorar la alarma.


---

# Feriados móviles — cerrado

## 19-quinquies. Los móviles de 2026 a 2030 están cargados

Tres migraciones los dejaron completos:

| Migración | Qué carga |
| --- | --- |
| `20260822000003_rrhh_vacaciones` | los 5 **fijos** de 2026 a 2030 |
| `20260825000001_rrhh_feriados_moviles` | los **móviles** de 2026 y 2027 |
| `20260825000002_rrhh_feriados_moviles_2028_2030` | los **móviles** de 2028, 2029 y 2030 |

Comprobalo con:

```sql
select substring(fecha::text,1,4) as anio,
       count(*) filter (where tipo='fijo')  as fijos,
       count(*) filter (where tipo='movil') as moviles
  from rrhh_feriados group by 1 order by 1;
```

Lo esperado: **5 fijos y 5 móviles** por año, de 2026 a 2030. La excepción legítima es **2028 con 4
móviles**: ese año el Viernes Santo cae el 14 de abril, que ya existe como feriado fijo (Día de las
Américas), así que la fecha está una sola vez y se conserva como fija.

**Si algún año da 0 móviles, esa migración no se aplicó.** Decime cuál y te paso el archivo.

## 20-quinquies. La Semana Morazánica: la fecha estaba bien, el argumento no

Al revisar las fechas encontré que el comentario de `20260825000001` afirmaba que en 2026 y 2027 las
dos lecturas del Decreto 130-2014 —"primer miércoles de octubre" y "miércoles de la semana del 3 de
octubre"— caían en el mismo día. **Es falso, y es falso precisamente en esos dos años**: son los
únicos de 2026 a 2030 en que difieren, y difieren por una semana entera.

| Año | Primer miércoles de octubre | Miércoles de la semana del 3 |
| --- | --- | --- |
| 2026 | **7 de octubre** | 30 de septiembre |
| 2027 | **6 de octubre** | 29 de septiembre |
| 2028 | 4 de octubre | 4 de octubre (coinciden) |
| 2029 | 3 de octubre | 3 de octubre (coinciden) |
| 2030 | 2 de octubre | 2 de octubre (coinciden) |

**MPL confirmó el 2026-08-25 que es el primer miércoles de octubre**, así que las fechas cargadas
eran correctas — lo que estaba mal era el razonamiento que las sostenía. Quedó escrito en la
migración, porque una fecha correcta apoyada en un argumento falso es una fecha que nadie puede
volver a verificar.

La Semana Santa de los cinco años se verificó aparte, recalculando la Pascua con el algoritmo de
Meeus/Jones/Butcher: coincide con lo cargado en los cinco.

## 21-quinquies. Lo que esto desbloquea

- **Crear y aprobar vacaciones en 2026 y 2027.** Era lo único que seguía bloqueado.
- **El conteo de días hábiles** en incapacidades, si el parámetro del reparto se cuenta en hábiles.
- **El SLA de tickets**, que corre en horario laboral.

## 22-quinquies. Lo que sigue abierto

- **Los tres parámetros de incapacidad** (§2-quinquies): días a cargo del patrono por enfermedad,
  maternidad y riesgo profesional. Hasta cargarlos, la pantalla registra la incapacidad completa y
  avisa que no calcula el reparto.
- **El archivo del reloj marcador**, si en algún momento se retoma el bloque de asistencia
  (§14-quinquies).
- **Los feriados de 2031 en adelante.** Los fijos se sembraron hasta 2030, así que 2031 no tiene
  ninguno — y eso el aviso sí lo detecta. Hay tiempo.

---

# Los tres parámetros de incapacidad — investigados, no cargados

## 23-quinquies. El resultado, en una línea

**Los tres siguen en nulo, y es el resultado correcto.** Se investigaron los tres tipos por tres
ángulos independientes —la ley, el IHSS y la práctica de planilla hondureña— y cada número que
apareció se sometió a refutación con tres lentes distintas: vigencia, ámbito, y si el modelo
"N días a cargo del patrono" siquiera describe el caso.

**Siete afirmaciones, las siete refutadas.** Ninguna sobrevivió.

| Tipo | Los ángulos dijeron | Refutación | Resultado |
| --- | --- | --- | --- |
| Enfermedad | 3 días (los tres ángulos coincidieron) | 2/3, 3/3 y 3/3 en contra | no se puede afirmar |
| Maternidad | 0 días (los tres) | 3/3 en cada uno | el modelo no encaja |
| Riesgo profesional | dos nulos y un 3 | 3/3 en contra | no se puede afirmar |

**La causa raíz:** la política de red del entorno donde se investigó deniega el acceso a
`tsc.gob.hn`, `ihss.hn`, `bvs.hn`, `trabajo.gob.hn` y `congresonacional.hn`. **No se abrió un solo
documento normativo.** Todo lo que circula viene de resúmenes de buscador y de guías de planilla que
se copian entre sí — y ocho guías que se copian no son ocho confirmaciones.

## 24-quinquies. Lo que sí cambió: la pregunta

`20260903000000_rrhh_parametros_incapacidad_nota.sql` **no carga ningún valor.** Reemplaza la nota de
las tres claves —que decía "confirmar con el contador"— por lo que hay que preguntar y dónde está la
respuesta. Sólo toca filas con `valor is null`, así que si alguien ya cargó un número, no lo pisa.

### Enfermedad: el "3" tiene un problema de fondo

El "3 días a cargo del patrono" que repite toda la literatura **no tiene artículo citable**, y
descansa en un salto lógico: el Art. 70 del Reglamento de Aplicación dice que el IHSS empieza a pagar
el **cuarto día**. Eso es el período de carencia del asegurador, no una obligación del patrono.
*"El IHSS no paga los días 1 a 3"* y *"el patrono paga los días 1 a 3"* son dos proposiciones
distintas, y de la primera no se sigue la segunda.

Y hay un origen alternativo muy plausible para ese número: el **Art. 48** del mismo reglamento de 2020
fija un umbral de "tres días calendario" para la **facultad del médico de empresa** de extender
incapacidades sin visto bueno de la jefatura médica. Nada que ver con quién paga.

### Maternidad: no cargar 0, y el modelo necesita otra forma

Un 0 en "días a cargo del patrono" **no** dice "no hay período de espera": el sistema lo lee como *el
patrono no debe nada* y **apaga el aviso**. Es exactamente lo contrario de la realidad — en maternidad
el patrono paga un **complemento todos los días**, o el 100% si la trabajadora no califica para el
subsidio.

**Nota de diseño:** para configurar maternidad correctamente hace falta una clave de otra forma
(complemento porcentual sobre todo el período) más una bandera "sin derecho a subsidio IHSS → patrono
100%". Mientras esa clave no exista, este parámetro no puede describir el caso, y dejarlo nulo es lo
honesto.

### Riesgo profesional: régimen equivocado, y puede que no esté pagando

Es un **régimen separado** del IHSS, financiado con aportación exclusivamente patronal. El 66% que
citan las fuentes queda **por debajo** del piso del 75% que el Código del Trabajo fija para la
incapacidad temporal por riesgo profesional — señal de que ese pasaje describe enfermedad común.

Y hay que **preguntarle por escrito al IHSS si hoy está pagando** estos subsidios: desde el memorando
510-RSRP-20-IHSS de agosto de 2020 el régimen dejó de pagar por déficit y devolvía las incapacidades
al patrono con reembolso posterior; en enero de 2025 se anunció la reanudación. Si sigue sin pagar, el
patrono financia el 100% del período y ningún parámetro de "días" describe la realidad.

## 25-quinquies. Dos cosas más que el contador tiene que cerrar

**La vigencia está comprometida.** El Reglamento de Incapacidad Temporal de 2020 se emitió por
resoluciones "CI IHSS-RSAS", dentro del régimen que creó el **Decreto 56-2015 — declarado
inconstitucional en su totalidad** (certificación en La Gaceta No. 36,061 del 27-10-2022). Hay que
preguntarle al IHSS bajo qué acto sigue aplicándose.

**El techo de cotización es el dato que más dinero mueve.** El subsidio del 66% se calcula sobre el
salario base **topado**, no sobre el salario real. En una correduría buena parte de la planilla está
por encima del techo, así que el complemento a cargo del patrono es mucho mayor que el "34%" que
repiten las guías. La regla correcta es *patrono = salario real del período menos el subsidio
efectivamente otorgado*, nunca un porcentaje fijo.

## 26-quinquies. Cuando lleguen los números

Una clave por vez, con el artículo exacto en `fuente`:

```sql
update rrhh_parametros_legales
   set valor = <dias>, unidad = 'dias_calendario',
       fuente = '<ley, reglamento y ARTÍCULO exacto>', nota = '', updated_at = now()
 where clave = 'incapacidad.enfermedad.dias_patrono' and vigente_hasta is null;
```

Si el número cambia después por una reforma, **no se edita la fila**: se le pone `vigente_hasta` a la
vieja y se inserta la nueva con su `vigente_desde`. Así una incapacidad de marzo se sigue
recalculando con la regla que regía en marzo.

---

# Acceso para usuarios de otros dominios

## 27-quinquies. ⚠️ ANTES de desplegar: quién quedaría fuera

`portal_users.active` **pasa a revocar el acceso de verdad**. Hasta ahora esa columna sólo servía
para no quedarse sin super admin: desactivar a alguien **no le quitaba nada** — seguía entrando y
viendo lo mismo. Ahora los tres guards (RRHH, IT Manager y Administración) la respetan.

**Corré esto antes de desplegar.** Si devuelve filas, esas personas pierden el acceso al desplegar:

```sql
select u.email, u.full_name, u.is_super_admin,
       array_agg(a.portal_id || ':' || a.role) as accesos
  from portal_users u
  left join user_portal_access a on a.user_id = u.id
 where u.active = false
 group by u.id, u.email, u.full_name, u.is_super_admin;
```

Lo esperado es cero filas. Si sale alguna y su acceso debe seguir, reactivala
(`update portal_users set active = true where email = '...'`) antes de desplegar.

## 28-quinquies. La decimoquinta migración

`20260903000001_portal_users_correo_normalizado.sql` — normaliza los correos existentes a minúsculas
y crea `portal_users_email_lower_unico`.

**Por qué ahora:** `portal_users.email` es UNIQUE, pero un UNIQUE de Postgres distingue mayúsculas, y
`getPortalUserByEmail` busca con el correo ya en minúsculas. Una fila guardada como `Ana@Mpl.hn`
queda **invisible para el portal**. Era latente mientras el único camino era la pantalla de
administración (que ya guardaba en minúsculas); deja de serlo en cuanto se creen usuarios a mano en
el SQL Editor. El síntoma sería el peor de diagnosticar: *"le creé el usuario y no puede entrar"*,
con la fila a la vista en la tabla.

Si la migración falla al crear el índice, hay dos filas que son la misma persona escrita distinto:

```sql
select lower(btrim(email)) as correo, count(*), array_agg(id)
  from portal_users group by 1 having count(*) > 1;
```

## 29-quinquies. Cómo dar acceso a alguien de otro dominio

**Desde la pantalla de Administración** (`/portales/admin`), que ya acepta cualquier dominio. Es el
camino recomendado: crea la fila, normaliza el correo y manda el correo de bienvenida.

**A mano**, si preferís SQL:

```sql
insert into portal_users (email, full_name, is_super_admin, active)
values ('juan.perez@otraempresa.hn', 'Juan Pérez', false, true)
on conflict (email) do update set active = true, full_name = excluded.full_name;

insert into user_portal_access (user_id, portal_id, role)
select u.id, 'rrhh', 'colaborador' from portal_users u
 where u.email = 'juan.perez@otraempresa.hn'
on conflict (user_id, portal_id) do update set role = excluded.role;
```

**Si el rol es `colaborador` o `jefatura`**, hace falta además una fila en `employees` con **el mismo
correo**: esos dos roles tienen alcance propio o de equipo, y sin persona en el padrón el portal
muestra *"Falta vincular tu usuario"* en lugar de las pantallas.

**Para quitarle el acceso:** `update portal_users set active = false where email = '...'`. Ahora sí
lo saca de todos los portales y le cierra el inicio de sesión.

## 30-quinquies. Variable de entorno opcional

`AUTH_DOMINIOS_PERMITIDOS` — lista separada por comas de dominios que entran **sin invitación**. Si
no se define, sólo `mpl.hn`, que es el comportamiento de siempre.

Sirve si alguna empresa del grupo tiene su propio dominio y querés que su gente entre sin invitarla
una por una. **Pensalo dos veces:** abrir un dominio deja entrar a cualquiera que hoy o mañana tenga
una dirección en él, incluida gente que ya se fue. Y no ahorra trabajo — para darle acceso a un
portal hay que crear la fila de `portal_users` de todos modos.

---

## Multiempresa — después del Incremento 2

El Incremento 2 (rama `docs/multiempresa-inc2`) aisló IT Manager por empresa. Antes de tocar
Supabase, ver el orden de despliegue abajo — tiene una trampa real, no teórica.

### Las migraciones de este incremento, en este orden

1. `supabase/migrations/20260911000000_multiempresa_it_manager.sql` — el esquema: `empresa_id`
   NOT NULL en `assets`, `licenses`, `tickets`, `activity_log`, `license_assignments` y
   `ticket_comments`, más la vista `license_assignment_counts` recreada con `empresa_id`. **Antes
   del merge.**
   **Y por eso pone un DEFAULT temporal** (paso 4b, `empresa_id` = la empresa principal) antes del
   `set not null`: entre que esta migración corre y que el deploy nuevo es el único sirviendo
   tráfico, el código que atiende es el VIEJO, y el viejo no escribe `empresa_id` en ninguna de
   las seis tablas (`lib/it-manager/actions.ts`, `lib/it-manager/ticket-actions.ts` —incluido el
   alta pública de `/portales/soporte`— y el `materializarTickets` de `lib/rrhh/procesos-actions.ts`).
   Sin el default, **toda** alta de IT Manager en esa ventana fallaría con `null value in column
   "empresa_id" violates not-null constraint` y cada renglón de bitácora se perdería en silencio.
   El default apunta a MPL, que es adonde el backfill manda todo igual, y lo quita la migración 4.
2. `supabase/migrations/20260911000002_multiempresa_fix_rpc_onboarding_empresa.sql` — recrea
   `it_onboarding_confirmar` e `it_offboarding_confirmar` para que sus inserts lleven
   `empresa_id`. **También antes del merge, junto con la 1.** Si se corre después, cualquier
   onboarding u offboarding real en la ventana intermedia falla: la migración 1 ya puso la columna
   en NOT NULL y estos dos RPC seguían insertando sin ella.
3. `supabase/migrations/verificar-20260911-it-manager.sql` — el verificador, de solo lectura.
   Correr después de la 1 y la 2, confirmar cero FALLA.
4. `supabase/migrations/20260911000001_multiempresa_drop_licenses_company.sql` — elimina
   `licenses.company` **y quita el default temporal de `empresa_id` de las seis tablas**. **Va
   DESPUÉS del merge, y solo después.** Mientras el deploy anterior siga sirviendo tráfico, sigue
   mandando `company` en cada alta o edición de licencia; borrar la columna antes de que ese
   deploy termine de apagarse rompe crear y editar licencias durante toda la ventana. Está
   separada en su propia migración exactamente para que esa ventana no exista — y el `drop
   default` va acá por el motivo simétrico: mientras el código viejo sirva tráfico, ese default es
   lo único que evita que toda alta falle, y una vez que deja de servirlo hay que sacarlo, porque
   un default permanente volvería a permitir escribir sin empresa (en MPL, en silencio) que es
   justo lo que el NOT NULL vino a cerrar.
   **Después de esta migración el verificador (3) va a marcar FALLA en su chequeo #10**, el del
   default temporal, y eso es lo correcto: ese chequeo se lee antes del merge, no después.

La plantilla de verificación (`docs/superpowers/plans/2026-09-11-multiempresa-incremento-2-verificacion.md`)
trae el detalle y los casos de prueba manual, incluido el bug de onboarding/offboarding que motivó
la migración 2.

### Lo que este incremento cerró

- **`clienteConAmbito`** (`lib/empresas/cliente.ts`) construido: es ahora la única puerta a las
  tablas de tenant, con sus tres verbos (`tabla`, `insertar`/`insertarEnEmpresa`,
  `escribir`/`borrar`).
- **`assets`, `licenses`, `tickets` y `activity_log`** ya filtran por empresa (antes se veían de
  todo el grupo).
- **Las dos derivadas** (`license_assignments`, `ticket_comments`) llevan `empresa_id` propia en
  vez de heredarla del padre por un camino especial.
- **La vista `license_assignment_counts`** recreada con `empresa_id` en el `select` y el
  `group by`; antes agregaba sobre todas las empresas y ningún filtro de tabla la alcanzaba.
- **`licenses.company`** eliminada del código (el esquema zod, el tipo, la interfaz); su `drop` en
  la base va en la migración 4, después del merge (ver arriba).
- **El guardián volvió a la regla estricta**: cero `.from()` directo sobre una tabla de tenant en
  un archivo no exento (antes bastaba con que `aplicarAmbito` apareciera EN ALGÚN LADO del
  archivo, lo que dejaba pasar consultas sin filtrar si otra función del mismo archivo sí
  filtraba). Y **ahora mira cuatro directorios** (`lib/rrhh`, `lib/it-manager`, `app/`,
  `lib/empresas`), no solo los dos primeros — encontró y cerró una fuga real en
  `app/api/it-manager/catalogos/route.ts`, que traía TODO el inventario y TODAS las licencias del
  grupo sin ningún filtro.
- **Onboarding y offboarding** (los RPC de Postgres) y **los cinco caminos de tickets** (crear,
  editar, borrar, comentar, alta pública desde `/portales/soporte`) arreglados: `logTicket`
  insertaba en `activity_log` sin `empresa_id` y quedaba roto por la columna NOT NULL.
- **No se puede asignar un equipo o una licencia de una empresa a alguien de otra**, ni reasignar
  un ticket entre empresas — tampoco en modo consolidado, donde el corte es por igualdad de
  `empresa_id` y no por pertenencia al ámbito.
- **El Reporte de Costos**: los totales son de la empresa activa, y en consolidado cada renglón de
  "Por Sede" y "Por Departamento" dice de qué empresa es (dos sedes con el mismo nombre en
  compañías distintas ya no se funden en un renglón).

### Lo que queda para el Incremento 3

- **Las 15 tablas de hecho de RRHH** (grupo 1 del diseño, §4): las 12 ligadas a una persona
  (`rrhh_ausencias`, `rrhh_incapacidades`, `rrhh_evaluaciones`, `rrhh_amonestaciones`,
  `rrhh_contratos`, `rrhh_movimientos`, `rrhh_procesos`, `rrhh_documentos`, `rrhh_solicitudes`,
  `rrhh_periodos_vacaciones`, `rrhh_historial_laboral`, `rrhh_avisos_enviados`) más las 3
  propiedad de la empresa (`rrhh_politicas`, `rrhh_plantillas_contrato`, `rrhh_carpetas_archivo`).
  Ninguna tiene `empresa_id` todavía.
- **`rrhh_comentarios`**, que es polimórfica (FK anulables a `rrhh_solicitudes` y a
  `rrhh_incapacidades`, el padre real es el que venga con valor): no se puede filtrar por "el
  padre" sin saber cuál es: hace falta una función explícita del cliente con ámbito para eso, en
  vez de que cada archivo improvise el join.
- **`asignarDepartamento`/`asignarPuesto`** (`lib/rrhh/actions.ts`) no validan que el catálogo sea
  de la empresa de la persona. El patrón ya existe: `asignarJefe`
  (`lib/rrhh/expediente-actions.ts:384`) lee las dos filas en una sola consulta acotada por ámbito
  y rechaza si `jefe.empresa_id !== colaborador.empresa_id`. Copiarlo es todo lo que hace falta.
  El motivo por el que igual se difiere: es un cruce que requiere ser super admin en consolidado y
  elegir a mano un catálogo de otra empresa; no expone datos de nadie, desordena una asignación.
- **Las cinco pantallas de RRHH que siguen mostrando al grupo entero**: incapacidades,
  solicitudes/calendario de vacaciones, desempeño, procesos, y los documentos del expediente. Las
  cinco filtran solo por Alcance (de qué personas), nunca por Ámbito (de qué empresas) — no se
  puede filtrar por una columna que no existe. Se resuelve junto con el punto anterior.
- **Las 9 entradas de `ARCHIVOS_EXENTOS`** (`lib/empresas/tablas.ts`), que tapan 18 apariciones de
  `.from()` sobre tablas de tenant (17 consultas reales más una mención en prosa dentro de
  `cliente.ts`). Son legítimas y cada una tiene su motivo escrito ahí mismo (resolución de ámbito
  antes de que exista uno, escrituras masivas/con clave compuesta que ya validaron el cruce con
  una lectura previa acotada, el envoltorio mismo). **El límite conocido sigue siendo** que la
  exención es del archivo entero y no de la consulta: no hay forma de acotarla a la línea exacta
  sin que el guardián deje de comparar texto y pase a parsear el archivo, que es la fragilidad que
  evita a propósito. Lo que **ya no** es un límite: que una consulta nueva en un archivo exento
  pase invisible. Cada entrada declara cuántas apariciones tapa y el guardián las cuenta
  (`lib/empresas/tablas.test.ts`), así que agregar una consulta a un archivo exento rompe el test
  — y quitar la última también, para que una exención sin uso se borre en vez de quedar para
  siempre.
- **El `BuilderFalso` de los tests nuevos** (`lib/it-manager/actions-consolidado.test.ts`,
  `lib/it-manager/ticket-actions.test.ts`) **ignora los filtros `.eq()`/`.in()`**: los registra
  pero no filtra ninguna lista con ellos. Un test que se apoya en ese doble prueba que la llamada
  se hizo con el filtro correcto, no que el filtrado reduzca de verdad lo que vuelve. La única red
  contra eso es la prueba manual de la plantilla de verificación.
- **`resolverContextoEmpresa` (`lib/empresas/guard.ts`) sigue sin memoización de request.** Ya
  estaba anotado después del Incremento 1 como candidato para este incremento y no se hizo: cada
  navegación sigue duplicando las mismas consultas de acceso. Sigue abierto, sin incremento
  asignado.
- **`empresa_id` en `empleadoCampos`: al alta sí, en edición no** — sigue así a propósito.
  Cambiar de empresa es un traslado, y el traslado tiene su propia acción validada en el
  Incremento 4.
- `employees.fecha_ingreso_grupo` existe y sigue vacía: la usa el Incremento 4.

### Lo que TODAVÍA se ve del grupo entero — las cinco pantallas de RRHH

Es lo mismo que el punto de arriba pero del lado de RRHH, y hay que decirlo aparte porque acá lo
que se ve son **nombres y apellidos de personas**, no números de serie de equipos.

Estas cinco consultas filtran **solo por Alcance** (de qué personas), **nunca por Ámbito** (de qué
empresas), y traen el nombre por un join embebido a `employees`:

| Archivo | Pantalla |
| --- | --- |
| `lib/rrhh/incapacidades-server.ts` | `/portales/rrhh/incapacidades` y el bloque de la ficha |
| `lib/rrhh/solicitudes.ts` (`getSolicitudes`, `getAusenciasDelRango`) | `/portales/rrhh/vacaciones` — la bandeja y el calendario |
| `lib/rrhh/desempeno-server.ts` | `/portales/rrhh/desempeno` — evaluaciones y amonestaciones |
| `lib/rrhh/procesos-server.ts` | `/portales/rrhh/procesos` — altas y bajas |
| `lib/rrhh/documentos-server.ts` | los documentos del expediente |

En concreto: un `admin_rrhh` de AISA, que tiene alcance `todos`, ve incapacidades, solicitudes,
evaluaciones, procesos y documentos de MPL Asesores **con nombre y apellido**.

**Es lo que el plan dice**, no un bug: esas cinco son tablas del grupo 1 de RRHH (§4 del diseño) y
todavía no tienen `empresa_id` — se la agrega el **Incremento 3**, que es también donde se encadena
Ámbito ∩ Alcance. No se puede filtrar por una columna que no existe.

Está anotado acá y en la sección homónima de
`docs/superpowers/plans/2026-09-10-multiempresa-incremento-1-verificacion.md` por un motivo
práctico: el §9.3 del diseño manda recorrer "las nueve pantallas de RRHH" esperando "ni una fila de
MPL Asesores", y quien corra esa prueba a mano **va a encontrar filas de MPL en estas cinco**. Sin
esto escrito, no tiene cómo saber si es el bug o es el plan.

El resto de los pendientes de este grupo (la vista, `clienteConAmbito`, el guardián sin `app/`,
las exenciones, `asignarDepartamento`/`asignarPuesto`) está en "Lo que este incremento cerró" y
"Lo que queda para el Incremento 3" arriba — se consolidó ahí para no repetirlo dos veces.

---

## `asignarEmpresa` está incapacitada — el Incremento 4 tiene que arreglarla primero

El Incremento 2 le puso un guard a `db.escribir` (`lib/empresas/cliente.ts`): lanza si los cambios
incluyen `empresa_id`. Está bien que lo haga — sin eso, cualquier `update` genérico podía sacar una
fila de su empresa, que es precisamente la fuga que el multiempresa existe para impedir.

El efecto colateral es que **`asignarEmpresa` (`lib/rrhh/actions.ts`) ahora lanza siempre**: es la
única función del repo cuyo trabajo *es* escribir esa columna. Hoy no tiene llamadores, así que no
afecta producción, y su test es textual, así que la suite no lo nota.

**Quien implemente el traslado de personas (§8.2 del diseño) se lo va a encontrar en el primer
intento.** El arreglo no es quitarle el guard a `escribir` sino darle a `clienteConAmbito` un verbo
aparte — algo tipo `trasladarEmpresa(tabla, id, empresaDestino)` — que valide que el destino está
en el ámbito y sea el único camino autorizado para tocar `empresa_id`. Y que el test deje de ser
textual: ejercitar la función, no leer el archivo.

---

# estado_laboral: los cinco estados, y el CHECK que decía otra cosa (2026-09-10)

## 31-quinquies. El hallazgo, en una línea

`employees.estado_laboral` **sí** tenía CHECK, y estaba equivocado: aceptaba `'licencia'`, un valor
que el vocabulario oficial de RRHH no tiene, y rechazaba `'permiso_sin_sueldo'`, que sí.

RRHH confirmó el 2026-09-10 que los estados son exactamente cinco, en este orden de ciclo de vida:

| Valor en la base     | En pantalla          |
|----------------------|----------------------|
| `activo`             | Activo               |
| `periodo_prueba`     | Período de prueba    |
| `suspendido`         | Suspendido           |
| `permiso_sin_sueldo` | Permiso sin sueldo   |
| `inactivo`           | Inactivo             |

El CHECK lo había puesto `20260821000001_rrhh_catalogos.sql` con el mismo nombre
(`employees_estado_laboral_valido`) y la lista `('activo', 'periodo_prueba', 'suspendido',
'licencia', 'inactivo')`. `'licencia'` no aparecía en ningún otro lugar del proyecto — ni en el
código, ni en la interfaz, ni en un comentario. Sólo ahí.

Ahora el vocabulario vive **una** vez, en `ESTADOS_LABORALES` (`lib/rrhh/types.ts`), y
`lib/rrhh/padron.test.ts` compara esa constante contra **cada una de las cuatro listas** de la
migración nueva. Si alguien agrega un estado en un lado y no en el otro, la prueba falla antes de
llegar a producción.

## 32-quinquies. Correr el SQL en Supabase

1. Entra a `supabase.com` → proyecto de Portal-AppsMPL → **SQL Editor** → **New query**.
2. Pegá el contenido completo de
   `supabase/migrations/20260910000000_employees_estado_laboral.sql`.
3. **Run**.

La migración **no puede reventar**: normaliza lo que sabe traducir y, si queda algo que no, agrega
el CHECK como `not valid` en vez de abortar. Es idempotente — se probó corriéndola tres veces
seguidas contra Postgres 15, y también sobre datos sucios a propósito.

**Lo único que hay que hacer es leer la tabla que sale al final.** Tiene una columna `checkeo`:

- **`validado`** → terminado. No hay nada más que hacer.
- **`NOT VALID`** → hay filas con un valor fuera de la lista. Son las que tienen
  `esta_en_la_lista` en **false**, y salen primero. El CHECK ya está puesto y **rechaza filas
  nuevas** con valores malos; lo único que tolera son esas viejas. Ver el paso siguiente.

## 33-quinquies. Si quedó NOT VALID

La migración normaliza sola dos casos, porque en los dos se sabe qué quiso decir el dato:

- `'licencia'` → `'permiso_sin_sueldo'`. Es el mismo cuarto lugar del ciclo de vida: la persona
  sigue en el padrón pero no está trabajando. Si RRHH quisiera distinguir una licencia **con**
  sueldo de un permiso **sin** sueldo harían falta seis estados, y dijeron cinco.
- Vacío o espacios → `'activo'`. La columna es `not null default 'activo'`, así que una cadena
  vacía no dice nada que `'activo'` no diga.

Cualquier otro valor **no se adivina**: sería inventar el estado laboral de una persona real, y eso
lo decide RRHH, no una migración. El procedimiento es:

1. Mirá los valores con `esta_en_la_lista = false` en el informe.
2. Llevalos a RRHH y que digan a cuál de los cinco corresponde cada uno.
3. Corré el `update` — por ejemplo:
   ```sql
   update employees set estado_laboral = 'permiso_sin_sueldo'
    where estado_laboral = 'el_valor_raro';
   ```
4. **Volvé a correr la migración.** Al no quedar filas afuera, el mismo paso 3 del archivo agrega
   el CHECK ya validado y el informe pasa a decir `validado`.

## 34-quinquies. El `<select>` que guardaba en silencio nada

Aparte del vocabulario, apareció un segundo problema en el camino, y este sí era un bug con
consecuencias: `empleadoCampos` de `lib/it-manager/schemas.ts` **no declaraba** `estado_laboral`.

Los esquemas de zod son listas blancas y `z.object()` descarta lo que no declara. El formulario de
IT Manager ya mandaba `estado_laboral` dentro de `form` en cada edición, y el esquema lo tiraba a
la basura sin decir nada. O sea que el campo no se podía editar desde IT Manager aunque el
formulario lo llevara. Se agregó al esquema como `z.enum(ESTADOS_LABORALES)`, así que ahora el
`<select>` nuevo guarda de verdad y un valor fuera de la lista se rechaza en el servidor, antes de
llegar al CHECK.

**Sigue abierto, y NO se tocó acá:** las otras cinco columnas de la capa organizacional
—`empresa_id`, `departamento_id`, `puesto_id`, `jefe_id`, `tipo_contrato`— tampoco están en
`empleadoCampos`, y les pasa lo mismo. La más visible es `departamento_id`: el formulario de IT
Manager tiene un `<select>` de departamento con el catálogo de RRHH, y **hoy no guarda**. Merece su
propio cambio, porque ahí hay que decidir además qué pasa con el trigger que desnormaliza `dept`.

## 35-quinquies. Los dos «Estado» del formulario

El formulario de empleados de IT Manager tenía un campo rotulado «Estado», que era `status`
(`active`/`inactive`). Ahora hay dos, uno al lado del otro y rotulados aparte:

- **Estado (acceso)** → `status`. El de IT Manager. Es el que filtra la lista y el que da o quita
  acceso.
- **Estado laboral (RRHH)** → `estado_laboral`. El fino, con las cinco opciones.

Son dos columnas distintas y **nadie deriva una de la otra**: dos escritores sobre la misma columna
se pisan. Van juntos y rotulados a propósito, porque un «Estado» solo delante de dos desplegables
es la manera de que alguien mueva el que no era.

---

## Catálogos de RRHH filtraba el registro de empresas del grupo — ARREGLADO (2026-11-01)

`app/portales/rrhh/catalogos/page.tsx:68` llama a `getEmpresas({ incluirInactivas: true })`, que lee
`rrhh_empresas` **entera, sin ámbito**, y el resultado viaja a `CatalogosView`, que es cliente.

Comprobado en la prueba de aislamiento: en el navegador de un usuario con acceso **solo a AISA**, el
HTML de esa página contiene la razón social de MPL Asesores y de ACC, y el RTN de MPL. En pantalla
solo se muestra el conteo ("Empresas 3"), pero los datos están ahí.

**Arreglado:** `CatalogosView` recibe ahora `cantidadEmpresas: number` en vez de la lista. La
vista nunca usó más que el conteo, y un número no puede filtrar nada; de paso el conteo pasa a ser
el de las empresas del usuario, que es lo que la tarjeta debería decir. Lo cierra
`lib/empresas/getempresas-sin-ambito.test.ts`.

Los otros llamadores sin ámbito están bien: `/portales/admin/empresas` y `/portales/admin/usuarios`
son de super admin, y `lib/rrhh/casos/avisos-casos-server.ts` es la corrida diaria del grupo.

---

## Multiempresa — Incremento 3, PR 1: las seis tablas de ausencias (2026-11-02)

Las seis tablas del dominio de ausencias (`rrhh_ausencias`, `rrhh_solicitudes`, `rrhh_incapacidades`,
`rrhh_periodos_vacaciones`, `rrhh_comentarios`, `rrhh_avisos_enviados`) llevan `empresa_id` y las 69
consultas que las leían o escribían pasan por `clienteConAmbito`. El guardián
(`lib/empresas/tablas.test.ts`) no tiene ya ninguna exención temporal, y
`lib/rrhh/ambito-ausencias.test.ts` fija los 20 archivos del dominio.

**Esto vuelve vieja la tabla de «las cinco pantallas» de arriba en dos de sus filas:** incapacidades
(`incapacidades-server.ts`) y solicitudes/calendario de vacaciones (`solicitudes.ts`) ya filtran por
Ámbito además de Alcance. Siguen igual desempeño, procesos y documentos (ver «Lo que falta» abajo).

### El orden de despliegue — es el riesgo operativo más grande de este PR

> **✅ Corrido entero el 2026-11-02.** Los cinco pasos están hechos: la migración, el verificador
> (nueve en OK), el merge (`f054108`, deploy de producción en verde), el verificador **otra vez**
> (nueve en OK, y los conteos informativos idénticos a la primera corrida — durante la ventana no
> nació ninguna fila, así que el `DEFAULT` no atribuyó nada) y `20261101000001`, que quitó los seis
> defaults. Desde acá el chequeo #8 dice FALLA con 0 de 6 y es lo correcto.
>
> Lo que sigue queda como registro, y por una razón viva: **el aviso de rollback de abajo rige desde
> ahora**. Pasado el paso 5, revertir el deploy rompe toda alta hasta que se reponga el default.

Respetarlo al pie de la letra. Las migraciones se corren a mano en el SQL Editor de Supabase.

> **⚠️ Si hay que volver atrás el deploy DESPUÉS del paso 5, primero reponer el default.**
> Pasado el paso 5 el `DEFAULT` ya no existe, y un rollback de Vercel deja al código VIEJO sirviendo
> tráfico: ese código no escribe `empresa_id`, así que **toda alta de vacaciones, ausencia,
> incapacidad, período, comentario y aviso falla** (`null value in column "empresa_id" violates
> not-null constraint`). Es la misma ventana que el default cubría antes del merge, recorrida al
> revés. Orden para volver atrás: (a) correr de nuevo `20261101000000` (es idempotente; su paso 6
> repone el default) **antes** de hacer el rollback del deploy; (b) hacer el rollback; (c) el día que
> el código nuevo vuelva, correr el verificador, corregir lo que marquen el #4 y el #5, y recién
> entonces correr `20261101000001` otra vez. Antes del paso 5 no hace falta nada de esto: el default
> sigue puesto.
>
> **Ojo con el bloqueo:** re-correr `20261101000000` vuelve a tomar `ACCESS EXCLUSIVE` sobre las seis
> tablas hasta que termina, unos segundos con el volumen de hoy. Lo notarás justo cuando producción
> ya anda mal: durante ese rato nadie lee ni escribe vacaciones, ausencias, incapacidades, períodos,
> comentarios ni avisos. Es el costo esperado de reponer el default; no la cortes a la mitad ni
> la dividas (ejecutarla entera de una vez, como en el paso 1).

**Aviso de bloqueo:** el paso 1 toma `ACCESS EXCLUSIVE` sobre las seis tablas hasta que termina (todo
va en una transacción). Con el volumen de hoy (unas 15 personas) son segundos, pero durante ese rato
nadie puede leer ni escribir esas tablas: conviene no correrla a media mañana.

1. `supabase/migrations/20261101000000_rrhh_ausencias_empresa.sql` — **ANTES del merge.** Agrega
   `empresa_id` a las seis, la rellena desde la persona, la pone en NOT NULL y deja un `DEFAULT`
   temporal (la empresa principal) para que el código viejo, que no escribe `empresa_id`, siga
   pudiendo dar de alta durante la ventana.

   **Pegarla y ejecutarla ENTERA, de una vez, sin seleccionar un tramo.** Deshabilita y rehabilita
   dos triggers de `updated_at` alrededor del backfill; en una corrida entera el DDL es
   transaccional y no puede quedar ninguno apagado, pero una selección parcial sí puede dejarlo así
   (el chequeo #9 del verificador lo detecta).

   **Si aborta** (el preflight del paso 4 de la migración): no cambió nada, la transacción se
   revierte. El mensaje trae los conteos por tabla de filas que quedaron sin empresa. Buscar los
   `employees` con `empresa_id` nulo (o los `employee_id` que ya no existen en `employees`),
   corregirlos y volver a correr la migración: es idempotente. Si el mensaje dice que no hay empresa
   principal, cargarla en `rrhh_empresas` (`es_principal`) y volver a correr.
2. `supabase/migrations/verificar-20261101-rrhh-ausencias.sql` — correrlo y **leer la salida**. Si
   alguna fila dice FALLA, no se mergea. Ahora debe dar OK en los nueve chequeos.
3. **Merge**, y **esperar a que el deploy nuevo sea el único sirviendo tráfico**. En Vercel se
   confirma así: el deployment de producción del commit del merge está en **Ready** y tiene el alias
   de producción asignado (el dominio ya apunta a él). Es la precondición de los pasos 4 y 5: hasta
   entonces el código viejo puede seguir escribiendo.
4. **El verificador OTRA VEZ**, después del deploy y **antes** del paso 5. Es el único control sobre
   las filas que el `DEFAULT` temporal pudo atribuir a la empresa principal durante la ventana: el
   código viejo escribía sin `empresa_id`, y si una persona de AISA o ACC pidió vacaciones en ese
   rato, su fila quedó en MPL. Va antes del 5 **por procedimiento**: lo exige la cabecera de
   `20261101000001`, y es el único momento en que medir la ventana sale barato: las filas mal
   atribuidas son pocas y recientes, y todavía se sabe a qué persona corresponde cada una. (No es que el default pueda seguir atribuyendo
   filas: con el deploy nuevo como único sirviendo, nada inserta sin `empresa_id`. Y quitarlo no
   cambia los datos: el #4 y el #5 seguirían detectando las filas mal atribuidas; lo que cambia es
   que ya no nacen más.)

   - **FALLA en el #4 o el #5**: es una fila mal atribuida. Corregirla (ponerle la empresa de su
     persona, ver la sección siguiente) y **volver a correr el verificador hasta que el #4 y el #5
     digan OK**. No pasar al paso 5 con ninguno de los dos en FALLA.
   - **FALLA en cualquier otro chequeo** (#1, #2, #3, #6, #7 o #9): no es un problema de la ventana,
     es que la migración 1 no quedó completa. **No correr el paso 5.** Volver a correr
     `20261101000000` entera (idempotente) y repetir el verificador; si sigue en FALLA, parar y
     revisar. El #8 no cuenta acá: antes del paso 5 debe dar OK.
5. `supabase/migrations/20261101000001_rrhh_ausencias_empresa_quitar_default.sql` — **DESPUÉS del
   merge**, y solo después. Quita los seis defaults. A partir de ahí un `insert` sin `empresa_id`
   falla, que es la garantía que el incremento existe para dar. Antes del merge rompe el código viejo.
   Desde acá rige el aviso de rollback de arriba.

   **⚠️ No volver a correr `20261101000000` después del paso 5, salvo para un rollback del deploy.**
   Es idempotente, pero su paso 6 REINSTALA el default: el NOT NULL sigue vigente (el default llena
   la columna), lo que se pierde es que un `insert` sin `empresa_id` falle; vuelve a caer en la
   empresa principal en silencio. Si se corrió **fuera de un rollback** (por error, o para repetir el
   paso 1 con el código nuevo ya sirviendo), correr de nuevo `20261101000001` justo después. **Dentro de
   un rollback NO**: ahí el orden es el del aviso de arriba (la `20261101000001` va recién en el paso (c),
   con el código nuevo de vuelta); quitar el default antes de revertir deja al código viejo sin poder
   escribir.

### Qué hacer con un FALLA en los chequeos #4 y #5 del verificador

La cabecera de `quitar_default` y los comentarios «CADUCA» del verificador parecen contradecirse, y no:
dicen cosas ciertas en momentos distintos.

- **Mientras nadie se haya trasladado de empresa** (el traslado es del Incremento 4): una FALLA en el
  #4 (fila cuya empresa difiere de la de su persona) o el #5 (comentario cuya empresa difiere de la de
  su padre) **es una fila mal atribuida**, casi seguro por el `DEFAULT` de la ventana. Se **corrige la
  fila** (ponerle la empresa de su persona) antes de correr el paso 5.
- **Después del primer traslado de una persona**: esos dos chequeos **caducaron**. Su historia se queda
  en la empresa donde ocurrió, por diseño (§4, grupo 1 del spec), así que dan FALLA sobre datos
  sanos. Ahí **se quitan del verificador**, no se tocan los datos.

El #8 (el default temporal) es al revés que los demás: antes del paso 5 espera el default PUESTO, y
después del paso 5 dice FALLA con 0 de 6, que es lo correcto.

### Lo que falta, con su consecuencia

- **Las lecturas de RRHH que faltan (lo que queda del PR 2 del Incremento 3).** El censo original
  eran **108 consultas**; el **PR 2A cerró 43 + la analítica**, desplegado el 2026-11-30 (`ca31a54`),
  así que **esta lista ya no incluye el expediente**: `rrhh_contratos`, `rrhh_contratos_documento`,
  `rrhh_documentos`, `rrhh_movimientos` y `rrhh_plantillas_contrato` leen por `clienteConAmbito`.
  Lo que **sigue faltando** es desempeño (`rrhh_evaluaciones`, `rrhh_evaluacion_respuestas`,
  `rrhh_amonestaciones`) y procesos (`rrhh_procesos`, `rrhh_proceso_tareas`) —**33 consultas**, las
  migran C-B2 (20) y C-B3 (13)—, más archivos (`rrhh_carpetas_archivo`, `rrhh_archivos`) y
  `rrhh_politicas`, que son el PR 2C. **Consecuencia, hoy:** `/portales/rrhh/desempeno` y
  `/portales/rrhh/procesos` siguen mostrando a todo el grupo con nombre y apellido —un `admin_rrhh`
  de AISA ve el desempeño y los procesos de MPL—, y lo mismo archivos y políticas. El expediente ya
  no: eso dejó de ser cierto el 2026-11-30.
  **La analítica tampoco:** sus tres lecturas (contratos, evaluaciones, procesos) llevan ámbito
  desde C-A6 y C-B1, y la exención de `analitica-server.ts` quedó retirada; el filtro en memoria se
  quedó como segundo cerrojo de las tres. Lo que sí sigue siendo de 2026-11-21 es que el conjunto
  va **EN LA CONSULTA** (`in('employee_id', …)`, troceado de a 200): la diferencia entre «la fila se
  descartó» y «la fila nunca salió de la base».
  `rrhh_historial_laboral` no está en ninguna de las dos listas: queda sin `empresa_id` a propósito
  (es historia anterior al grupo) y la migra Z8.
- **~~La paginación de PostgREST (`max_rows`, 1000 filas)~~ ✅ resuelta el 2026-11-21.** Las cinco
  lecturas de lote del cron van por `leerPaginado` (`lib/rrhh/paginar.ts`): las tres de
  `getSaldosDelPadron`, el padrón de `correrAvisosDeVencimiento` y el de `empresasDelPadron`, y
  `getClavesEnviadas` —esta última ordenada por `clave` y no por `id`, porque esa tabla no tiene
  columna `id`—. El orden es parámetro obligatorio: sin una columna única, dos páginas se solapan y
  el bug se invierte (contar de más) sin avisar tampoco. El doble de `saldo-server.test.ts` simula
  ahora el tope, que es lo que hace que sus tests prueben algo.
  Lo que sigue es el diagnóstico de entonces: las dos traían una tabla entera de una vez.
  - **`getSaldosDelPadron`:** el disparador no es que el grupo crezca, es el **paso del tiempo**.
    `rrhh_ausencias` se lee con `tipo = 'vacaciones'` y **sin filtro de fecha**, y guarda una fila por
    día: se acumulan año tras año, así que el techo de 1000 se alcanza por antigüedad del registro,
    no por cantidad de gente. Como la lectura no tiene `order`, el recorte sería arbitrario (no «las
    más viejas»). **Consecuencia:** una lectura recortada **infla los saldos** de los avisos y de la
    analítica (faltan ausencias que descontar) **sin que nada avise**: no es un error, es una lista
    más corta.
  - **`getClavesEnviadas`:** es leve. Aunque la lectura venga recortada, la reserva del aviso choca
    con la clave primaria y devuelve `duplicada`, así que **no hay riesgo de correo repetido**; el
    peor efecto es un omitido (`ya_avisado`) contado por la vía tardía, la de la reserva, y no por la
    temprana.
  - El cliente ya tiene `range()`, así que paginar con un `order` único es viable.
- **~~El módulo de Trámites escribe en consolidado.~~ ✅ resuelto el 2026-11-21.** `crearTramite`,
  `crearUrlAdjuntoTramite`, `cancelarTramite`, `aprobarTramite` y `rechazarTramite` llaman ahora a
  `motivoSinEmpresaActiva` después del guard y de las validaciones puras, y antes de leer nada: el
  módulo dejó de ser el único de RRHH a medias. El cerrojo va en la ACCIÓN y no en la capa server
  —`aprobarPermisoEn`, `borrarDiasDePermiso` y `emitirConstanciaEn` siguen siendo correctas con un
  ámbito consolidado, y ponerlo abajo las dejaría lanzando a mitad de camino sobre un trámite ya
  tocado—. Las lecturas (`descargarDocumentoTramite`, `vistaPreviaConstancia`) no llevan cerrojo
  porque el consolidado es de lectura, y las dos acciones de plantillas tampoco porque
  `rrhh_tramite_plantillas` es GLOBAL por diseño: no tiene `empresa_id`, así que no entra en lo que
  la franja promete. Lo que sigue abajo es el diagnóstico de entonces.
  `crearTramiteEn`, `registrarAdjuntoEn`,
  `cancelarTramite` y las acciones de resolver (`aprobarTramite` y las demás) no pedían
  `motivoSinEmpresaActiva`. En aquel PR se alineó solo `comentarTramite`, así que el módulo quedó mitad
  y mitad. **Consecuencia:** la franja del consolidado dice «solo lectura», pero en esas acciones nada
  hace cumplirlo. Y el hueco **no es solo del módulo de Trámites: alcanza a una tabla de este PR**:
  aprobar un permiso especial en consolidado materializa filas en `rrhh_ausencias` (una por día
  hábil, con la empresa del trámite). No quedan mal atribuidas, pero se escriben con la franja
  diciendo «solo lectura». Por su parte, `registrarAdjuntoEn` escribe en `rrhh_documentos`, que **no**
  es todavía una tabla con empresa (entra en el PR 2): ahí el hueco es del módulo, no de este PR.
- **El log de `app/api/rrhh/avisos-diarios/route.ts` registra los `fallidos` completos, con nombre y
  correo.** Es preexistente. **Consecuencia:** nombres y correos de colaboradores quedan en los logs
  de Vercel, con la retención y el acceso que tengan esos logs.

### Frente B — lo que se cerró el 2026-11-21, y qué queda de cada cosa

Esta sección existe porque la anterior no existía cuando hacía falta: nueve planes de septiembre y
octubre dejaron 711 casillas sin marcar, y entonces nadie podía decir qué se había hecho. Cada
entrada de acá lleva su commit.

- **✅ H2 — el contrato impreso ya no sale por URL desde otra empresa** (`3c8aacf`).
  `getContratoDocumento` comprobaba compensación y alcance y nada más, y `alcanzaA` con alcance
  `'todos'` —el de `admin_rrhh`, `analista_rrhh` y `auditor`— devuelve true para CUALQUIER id:
  recorta de qué PERSONAS, no de qué EMPRESAS. Alguien de una empresa del grupo, con permiso de
  compensación y el UUID de un contrato de otra, veía el documento entero con el sueldo. Ahora
  devuelve `null`, no un error: la página hace `notFound()`, y distinguir «no existe» de «existe y
  no podés verlo» filtra información.
  **Esto se reforzó el 2026-11-21 con el PR 2A** (`ea6a914`, Task C-A3) y conviene leerlo junto:
  B1 cerró la fuga releyendo al dueño con `empresaDelColaborador(clienteConAmbito(ámbito), dueño)`
  DESPUÉS de traer el documento —la fila con el salario salía de la base y se descartaba en el
  servidor—, que era lo único posible mientras `rrhh_contratos_documento` no tuviera columna de
  empresa. Ya la tiene, así que el corte bajó a la CONSULTA y el cuerpo ya no sale. El chequeo de
  alcance contra el dueño se quedó ADEMÁS, no en vez.
  **Lo que decía «queda» ya no queda:** `getContratosDocumentoDe` recibe `Ambito` desde C-A3 — el
  corte entró con la columna, no «cuando apareciera un llamador». `getContratosPendientesDeFirma`
  sigue sin ámbito, y ahí es definitivo: siempre recibe el employeeId de la propia sesión y no
  devuelve el cuerpo.

- **✅ H18 — los tres catálogos de RRHH entran a `TABLAS_CON_EMPRESA`** (`8dc2cba`).
  `rrhh_departamentos`, `rrhh_puestos` y `rrhh_centros_costo` tenían `empresa_id` NOT NULL desde el
  Incremento 1 y el guardián no los miraba, porque el guardián solo mira lo que está en esa lista.
  En ese hueco ya había entrado una consulta sin filtro: el directorio leía los dos catálogos
  enteros, de todas las empresas. Catorce consultas migradas, cero exenciones nuevas.
  **✅ CORRIDO el 2026-11-30:** `supabase/migrations/verificar-b3-catalogos.sql` dio
  `OK - se puede desplegar`, con 0 departamentos, 0 puestos y 0 centros de costo sin empresa, y las
  4 columnas en NOT NULL. Era el único control previo que faltaba: si `empresa_id` estuviera nulo,
  los tres catálogos aparecerían VACÍOS en producción —en SQL, ni `=` ni `in` alcanzan un NULL— y
  se vería como una caída del módulo.

- **✅ H19 — la analítica bajó el cerrojo del conjunto a la consulta** (`a2c4383`). Ver el detalle
  en la entrada del PR 2, arriba.

- **✅ H17 — las lecturas de lote del cron van paginadas** (`22346e5`). Ver su entrada arriba.

- **✅ H7 — Trámites dejó de contradecir la franja del consolidado** (`9fcf00e`). Ver su entrada
  arriba.

- **✅ H8 — las cuatro tablas del catálogo de nómina ya tienen RLS, `revoke` y `grant`**
  (`26fa051`). `20260918000000` las creó sin las tres sentencias; eran las únicas cuatro de las 78
  del esquema así. **No era una puerta abierta**: la llave `anon` no llegaba, porque el `alter
  default privileges … revoke` del 2026-08-20 cerró el camino para los objetos futuros y estas
  cuatro son futuras respecto de él. Lo que faltaba era la defensa en profundidad, y las tablas en
  cuestión son las que van a guardar las tasas y los tramos del ISR.
  **Y la otra mitad: que no vuelva a pasar.** El defecto no fue teclear mal el SQL — el plan del
  2026-09-18 dictó un SQL incompleto y el merge lo copió. `lib/empresas/rls-tablas-nuevas.test.ts`
  exige las tres sentencias para toda tabla creada desde el 2026-09-10, con las 50 anteriores
  declaradas una por una y los conteos exactos (50 y 28; el plan decía 31 viejas, y ese número
  nunca se había comprobado).
  **ANTES DE DESPLEGAR:** correr la migración y después `verificar-20261121-nomina-catalogo.sql`.
  Es de solo lectura y es una sola consulta. Su chequeo 0 comprueba que los tres roles de Supabase
  existen: sin ellos, los chequeos de `anon` darían verde por vacío.

- **✅ El defecto de método: las casillas que nadie marcaba.** Medido, no citado: **1 759 casillas
  sin marcar en los 32 planes** anteriores a este frente, y en **29 de ellos ni una sola marca**.
  No es que el marcado se atrasara: nunca ocurrió, así que un plan dejó de decir qué se hizo y
  pasó a decir qué se pensaba hacer. La regla —al mergear una tarea se marcan sus casillas en el
  mismo commit— ya se había escrito antes como recomendación en la cola de un plan, y así falló.
  Ahora está en `docs/superpowers/plans/2026-11-20-frente-b-fugas.md`, en su PRIMERA sección, y
  la hace cumplir `lib/operacion/plan-frente-b.test.ts`, que exige las dos direcciones: mergear
  sin marcar pone la suite en rojo, y marcar sin mergear también.
  **Lo que NO se hizo:** marcar hacia atrás los planes viejos. Hoy nadie puede decir qué casilla
  se cerró con qué commit, y escribirlo sería falsa precisión.

- **✅ H2bis — el censo de las lecturas comprobadas solo por alcance** (`6301231`). Son **44**
  llamadas directas a `alcanzaA(` en 22 archivos, no las 45 del plan (la 45.ª estaba dentro de un
  comentario). `lib/rrhh/alcance-sin-ambito.ts` las declara con su categoría y su motivo, y su
  guardián falla si aparece una sin clasificar.
  **Lo que queda, y es el número a mirar: `DEUDA_DEL_PR_2`.** Son las lecturas donde el
  `employeeId` viene de la petición, la función no recibe ámbito y la tabla no tiene `empresa_id`.
  Empezó en **20 de 44**; C-A3 la dejó en **16** y C-A4 en **13** (desempeño 6, expediente 2,
  expediente-actions 1, detalle 2, procesos 2). Es un PISO, no el total: el censo cuenta llamadas
  directas, así que un chequeo envuelto en un helper no aparece.
  **La línea base se queda en 44 y eso es la señal de que se hizo bien:** al migrar NO se quita el
  `alcanzaA` —sigue siendo el filtro de PERSONAS—, así que lo único que cambia es la categoría. Una
  línea base que baje junto con la deuda querría decir que alguien creyó que el ámbito reemplaza al
  alcance, que es el error que dio origen a H2.

---

# Multiempresa — Incremento 3, PR 2A: el expediente con empresa (2026-11-21)

Las cinco tablas del expediente —`rrhh_contratos`, `rrhh_contratos_documento`,
`rrhh_plantillas_contrato`, `rrhh_documentos` y `rrhh_movimientos`— reciben `empresa_id` NOT NULL y
sus consultas pasan por `clienteConAmbito`. `rrhh_historial_laboral` queda FUERA a propósito: es el
empleo que la persona tuvo ANTES de entrar al grupo, como `rrhh_expediente`, `rrhh_dependientes` y
`rrhh_educacion`.

## Lo que ya está hecho

- **✅ C-A1 — la migración** (`f43d666`). `20261121000001_rrhh_expediente_empresa.sql`: columna,
  backfill, preflight, NOT NULL, índices, y el único de plantillas pasa de global a por empresa.
  Deja un DEFAULT temporal a la empresa principal, que existe para cubrir la ventana entre la
  migración y el deploy del código nuevo. Probada contra un Postgres 16 local con las 63
  migraciones aplicadas desde cero.
- **✅ C-A2 — el guardián ve las cinco tablas** (`ddd5544`), con exenciones temporales declaradas
  con el campo `hasta`, no en prosa.
- **✅ C-A3 — contratos, su documento y la plantilla** (`ea6a914`). 24 consultas en 6 archivos.
  Cierra H2 por columna y arregla un fallo que no hacía ruido: `getPlantillaActiva` era un
  `.limit(1)` sobre todo el grupo, así que en consolidado un contrato de AISA podía imprimirse con
  la razón social y el RTN de MPL Asesores.
- **✅ C-A4 — los documentos.** Las 13 consultas de `rrhh_documentos`. Ver abajo.
- **✅ C-A5 — los movimientos, y la guarda del detalle.** Las 6 consultas de `rrhh_movimientos` y
  el `exigir()` de `detalle-actions.ts`. Ver abajo.
- **✅ C-A6 — el guardián de dominio, la analítica y el despliegue.** `ambito-expediente.test.ts`,
  la lectura de contratos de la analítica por `clienteConAmbito`, y el orden de despliegue de acá
  abajo. Ver abajo.

## Lo que C-A4 cerró, y que el plan no había visto

- **H2 otra vez, y esta vez sobre un PDF.** `obtenerUrlDescarga(employeeId, documentoId)`
  comprobaba `alcanzaA` y, sobre la fila ya leída, que el `employee_id` coincidiera. Con alcance
  `'todos'` eso pasa para cualquier id del grupo: quien conociera el par (employeeId de otra
  empresa, documentoId) recibía una **URL firmada** del PDF. Ahora el corte está en la consulta.
- **La misma fuga del lado de ESCRIBIR, que ninguna consulta podía cerrar.** `crearUrlSubida` no
  consulta ninguna tabla: solo firma una URL de subida sobre `rutaDocumento(employeeId, …)`. Un
  `admin_rrhh` de AISA con alcance `'todos'` obtenía una URL de PUT dentro de la carpeta de alguien
  de MPL, y después `registrarDocumento` le colgaba la fila. El corte vive en el helper `exigir`,
  que ahora resuelve la persona con `empresaDelColaborador` —una lectura ACOTADA de `employees`— y
  devuelve su empresa.
- **Y esa empresa es con la que nace el documento**, no la de la franja activa. El chequeo 4 del
  verificador exige que `rrhh_documentos.empresa_id` sea el de su `employee_id`, y **nada en la
  base lo sostiene**: no hay clave foránea compuesta. Con `db.insertar` (la empresa activa) una
  franja en AISA sobre una persona de MPL dejaba una fila que MPL no ve ni puede borrar y que AISA
  sí. Por eso va `insertarEnEmpresa(<empresa del colaborador>)`.
- **Un verbo nuevo en `clienteConAmbito`: `borrarConCodigo`.** `db.borrar` colapsa el SQLSTATE a un
  mensaje, y `eliminarDocumento` necesita el `23503` para explicar que un documento es la constancia
  de una amonestación. Era eso o abrir la primera exención permanente de pura conveniencia sobre una
  tabla del expediente. La carencia estaba declarada desde el Incremento 2 en la entrada de
  `lib/it-manager/actions.ts` de `ARCHIVOS_EXENTOS`; esto cierra su mitad de borrado.
  Lo único que vigilaba al verbo cuando nació eran dos `toContain` sobre el fuente del llamador, y
  no alcanzaban: devolver `codigo: null` —o sea, volver `borrarConCodigo` indistinguible de
  `borrar`— dejaba la suite ENTERA en verde. Ahora el código tiene prueba de COMPORTAMIENTO en
  `lib/empresas/cliente.test.ts` y su traducción a la frase de la amonestación en
  `lib/rrhh/documentos-server.test.ts`, con el doble devolviendo un 23503 de verdad. **La lección
  es general:** un test que lee el fuente prueba que el llamador PIDE algo, nunca que ese algo
  salga.

## Lo que queda, con su consecuencia

- **✅ `20261121000002` (quitar el default temporal) CORRIÓ el 2026-11-30**, después del merge
  (`ca31a54`) y de que su deployment de producción quedara en Ready. El control previo se hizo y
  dio limpio: corrida 2 del verificador con **10 OK de 10**, chequeos **4 y 5 en 0** e informativos
  idénticos a los del 2026-11-21, o sea que durante los nueve días en que el código viejo sirvió
  tráfico con el default puesto no nació ni una fila en esas cinco tablas y no hubo nada que
  atribuir mal. La corrida 3, después, dejó el **chequeo 8 en FALLA**, que es su prueba. Desde este
  punto un insert sin `empresa_id` en el expediente vuelve a fallar: la empresa la decide
  `clienteConAmbito`, nunca un default. **Y `ROLLBACK.md` tiene tres trampas y no dos:** volver a
  un commit anterior a `ca31a54` exige volver a correr `20261121000001`. (El 2026-11-21 este mismo
  archivo ya se había corrido POR ERROR, con el código viejo sirviendo; de ahí nació su freno.)
- **`adjuntoYaRegistrado` manda el `storage_path` en la URL de la petición** (`?storage_path=eq.…`),
  y ese path lleva el id de la persona y el nombre del archivo. Es preexistente y C-A4 no lo empeora,
  pero el repo ya tiene la invariante escrita en sentido contrario para el módulo de Casos (I2, en
  `20261022000000_rrhh_casos.sql`): ahí la misma pregunta se contesta por `rpc`, que es un POST, para
  que los paths viajen en el cuerpo y no queden en los registros de Vercel y de Supabase.
  **El arreglo, si se decide hacerlo:** clonar `rrhh_caso_documentos_registrados` como
  `rrhh_documentos_registrados(p_paths text[])`, `security invoker`, con sus `revoke`/`grant`.
  Cuesta una migración. **Consecuencia de no hacerlo:** los registros de peticiones guardan rutas
  de archivos del expediente, con la retención y el acceso que tengan esos registros.
- **`getVencimientos` no tiene ningún llamador de producción.** Se migró igual —dejarla sin ámbito
  hasta que alguien la estrene es lo que hace que el día del estreno nadie se acuerde— y hay un test
  que FALLA el día que aparezca uno, para que la pantalla que la estrene traiga su propio test.
  Borrarla es otra discusión.
- **~~Falta C-A5 (movimientos)~~ — cerrado.** Las 6 consultas de `rrhh_movimientos` migraron.
- **~~Falta C-A6~~ — cerrado.** El guardián de dominio existe (`lib/rrhh/ambito-expediente.test.ts`)
  y la lectura de contratos de la analítica pasa por `clienteConAmbito`. Lo que queda del PR 2A es
  el DESPLIEGUE, acá abajo.
- **~~`rrhh_contratos` se lee fuera de `clienteConAmbito` en la analítica~~ — cerrado por C-A6.**
  Ahora el corte de empresa viaja en la consulta (`eq:empresa_id`, o la lista explícita en
  consolidado), y lo fija una prueba de comportamiento sobre los filtros que recibe, no un conteo
  textual: ahí la tabla viaja en una variable y ningún guardián textual puede medir nada. Los dos
  cerrojos de B4 —el `in('employee_id', …)` troceado y el filtro en memoria— siguen enteros.
- **~~El `exigir()` de `lib/rrhh/detalle-actions.ts`~~ — cerrado por C-A5.** Resuelve la persona con
  `empresaDelColaborador`, como los de documentos y expediente.

## Lo que C-A5 cerró, y las cuatro cosas que el plan no había visto

- **La tarea no estaba bloqueada, y yo mismo lo había dicho al revés.** Al cerrar C-A4 escribí que
  C-A5 quedaba «bloqueada por la decisión D2 de MPL» sobre `rrhh_historial_laboral`. Falso, y era
  comprobable sin preguntarle a nadie: la migración `20261121000001` altera CINCO tablas y esa no
  está entre ellas, el plan detalle lo dice en su línea 79, y `lib/empresas/tablas.test.ts` tiene un
  test que fija que no pertenece a `TABLAS_CON_EMPRESA`. La decisión estaba tomada desde C-A1. La
  lección es la de siempre acá: antes de declarar algo bloqueado por una persona, medirlo contra el
  repo — un bloqueo inventado cuesta lo mismo que un bug y no lo caza ningún test.
- **El `exigir()` del detalle, cerrado — y ese archivo no tenía NI UN test.** Siete acciones que
  escriben dependientes, educación e historial de cualquier persona del grupo, y cero cobertura.
  Ahora resuelve la persona con `empresaDelColaborador` y hay cinco tests estructurales en
  `ambito-escrituras.test.ts`. Las tres tablas siguen SIN `empresa_id` y seguirán así (viajan con la
  persona): el corte de empresa no está en la fila, está en la persona, y por eso vive en el guard.
- **Tres tests se habrían aflojado en silencio al migrar.** En `expediente-actions.test.ts`, el
  bucle de «toda acción llama a un guard antes de escribir» hace `if (pos === -1) continue` sobre
  una lista de verbos que no incluía los del cliente con ámbito. Migrados los tres `.insert(` de
  `rrhh_movimientos`, `abrirContrato`, `registrarMovimiento` y `asignarJefe` quedaban sin NINGUNA
  escritura que mirar — tres aserciones en verde que ya no afirmaban nada; lo mismo con el
  `getSupabase()` que desaparece de `registrarMovimiento`. Es la misma familia del hallazgo de
  C-A4 (`borrarConCodigo` con un solo guardia, y de texto): **un bucle con `continue` sobre «no lo
  encontré» convierte un test en un adorno el día que lo que buscaba cambia de nombre.** La lista
  ahora cubre los once verbos del cliente, y hay un test que la compara contra la interfaz de
  `ClienteConAmbito` para que agregar un verbo sin nombrarlo acá sea rojo.
- **El quita-comentarios no era cosmético, medido en los dos sentidos.** El paso del plan mandaba
  pasar los bloques de `edicion.test.ts` por «el `codigo()` que ya existe arriba». Ese helper no
  existe: en ese archivo `codigo` es una CONSTANTE con el fuente de `boleta-actions.ts`, fuera del
  alcance de esos bloques. Se escribió uno de módulo, y se midió qué tapa: **borrando la escritura
  real y dejando sólo un comentario que la menciona, sin el filtro los 69 tests pasan en verde; con
  el filtro caen cinco.**
- **La aserción número nueve.** El plan listaba ocho literales a reponer; dos ya no existían (una la
  cerró C-A4, otra quedó muerta con `rrhh_documentos`) y faltaba una que nadie había contado:
  `edicion.test.ts:387` fija el literal del SELECT de `asignarDepartamento`, que este cambio toca
  porque la empresa del movimiento sale de esa misma lectura acotada en vez de un segundo viaje. Su
  hermana `asignarPuesto` no tenía aserción gemela; ahora la tiene.

## Lo que queda de C-A5, con su consecuencia

- **La invariante del chequeo 4 del verificador la sostiene SOLO el código.** `rrhh_movimientos`,
  `rrhh_contratos` y `rrhh_documentos` tienen `empresa_id` NOT NULL, pero nada en la base obliga a
  que coincida con la del `employee_id`: no hay FK compuesta ni trigger, a diferencia de
  `rrhh_tramites`, que sí tiene uno (`rrhh_tramites_reglas`, en `20261015000000`). Lo único que lo
  sostiene son los `insertarEnEmpresa(<empresa de la persona>)` de C-A3, C-A4 y C-A5.
  **Consecuencia:** un `insert` desde el SQL Editor, o un flujo nuevo que use `db.insertar` por
  descuido, deja filas que el verificador marca y nadie más. **El arreglo, si se decide hacerlo:**
  un trigger por tabla, calcado del de trámites. Cuesta una migración y cierra la clase entera.
- **`nombresDeCatalogo` (`lib/rrhh/actions.ts`) lee `rrhh_puestos` y `rrhh_departamentos` sin
  ámbito**, con `getSupabase().from(tabla)` donde `tabla` es una VARIABLE — el mismo punto ciego del
  guardián textual que tenía la analítica, y desde C-A6 el ÚNICO que queda: es el último sitio donde
  una tabla de `TABLAS_CON_EMPRESA` se consulta con el nombre en una variable. Sólo rotula un renglón de la bitácora con
  nombres de filas que el llamador ya pudo escribir, y es preexistente: C-A5 no lo empeora.
  **Consecuencia:** en consolidado un nombre de catálogo de otra empresa puede acabar como texto en
  un renglón de bitácora. Queda anotado donde el guardián no puede verlo, que es la única defensa
  que admite.
- **Las cuatro escrituras de `detalle-actions.ts` siguen reportando éxito sobre cero filas.** Son
  `update`/`delete` acotados por `id` + `employee_id` sin contar filas afectadas: PostgREST devuelve
  `error: null` cuando no tocó nada, así que un `dependienteId` de otra persona devuelve `{ ok:
  true }`. Es preexistente y el guard nuevo lo acota a personas del ámbito, pero el éxito silencioso
  sigue ahí. **El arreglo:** el equivalente de `db.escribir` para tablas sin `empresa_id`, o contar
  filas a mano con `.select('id')`. No es de este PR.

## Un aviso para cualquier migración que se pegue en el SQL Editor

**Un «Success» del editor no prueba que el archivo se haya corrido entero.** Pasó el 2026-11-30 con
`20261121000000_nomina_catalogo_rls.sql`: se pegó, el editor no se quejó, y el verificador propio
dio los chequeos 1 y 4 en FALLA con obtenido 0 —RLS apagada en las cuatro tablas y `service_role`
sin un solo privilegio, que es exactamente el estado de ANTES—. Se volvió a correr y quedó.

La causa más común es que el editor ejecuta **solo lo seleccionado** si quedó texto resaltado. Por
eso el procedimiento de abajo dice «pegar entera, de una vez, sin seleccionar un tramo», y por eso
cada migración de este incremento trae un verificador que se corre DESPUÉS: la única forma de saber
que una migración se aplicó es preguntárselo al catálogo.

Lo que hace fiable esa pregunta es de dónde sale el dato. El chequeo de RLS lee
`pg_class.relrowsecurity`, una columna del catálogo que ningún permiso filtra: si dice que está
apagada, está apagada. Los de privilegios salen de `information_schema.role_table_grants`, que SÍ
depende del rol que corre la consulta — por eso el chequeo 0 de ese verificador comprueba primero
que los tres roles existan, para que un cero no se lea como «está bien» cuando significa «no
encontré nada».

## El orden de despliegue del PR 2A — ✅ corrido entero el 2026-11-30

Escrito con el mismo rigor que el del PR 1 (línea 1705), y **cerrado igual que aquél**: los siete
pasos están hechos. El 1 corrió el 2026-11-21; del 3 al 7, el 2026-11-30 —merge `ca31a54`, su
deployment de producción, las corridas 2 y 3 del verificador y `20261121000002`—. Queda escrito
entero, con los números de cada corrida, porque es el molde del PR 2B.

**Lo que esto significa para un rollback, en una línea:** el default temporal de las cinco tablas
del expediente **ya no está**, así que volver a cualquier commit anterior a `ca31a54` exige correr
`20261121000001` ANTES de revertir. No es inocuo, y es la tercera trampa de `ROLLBACK.md`, caso 2.

El procedimiento de VUELTA ATRÁS no está acá: vive en **`ROLLBACK.md`**, en la raíz, y ahí tiene su
propia sección para el PR 2A («Una tercera trampa»). Está en la raíz a propósito —a las once de la
noche, con el portal caído, nadie lo busca en la línea 2100 de este archivo—. No se duplica acá
para que no haya dos versiones que puedan discrepar.

**Aviso de bloqueo:** re-correr `20261121000001` (es lo que manda el reverso) toma `ACCESS
EXCLUSIVE` sobre las cinco tablas hasta que termina: con el volumen de hoy son segundos, pero en ese
rato nadie lee ni escribe contratos, documentos del expediente, movimientos, documentos de contrato
ni plantillas. Pegarla ENTERA, de una vez, sin seleccionar un tramo: apaga y vuelve a encender tres
triggers de `updated_at` alrededor de los backfills, y una selección parcial puede dejar uno
apagado. Eso lo detecta el **chequeo 10** del verificador, que C-A6 agregó justamente para eso
(antes no existía, y el síntoma es mudo: `updated_at` deja de mantenerse, `getPlantillaActiva`
ordena por esa columna y Catálogos la muestra como «última actualización»).

1. ✅ **`supabase/migrations/20261121000001_rrhh_expediente_empresa.sql`** — corrida el 2026-11-21
   (`f43d666`, Jeffrey). Hubo que correrla dos veces: ver el registro de migraciones.
2. ✅ **`verificar-20261121-rrhh-expediente.sql`, corrida 1** — dio **9 OK de 9** el 2026-11-21. El
   chequeo 10 no existía todavía.
   ✅ **Repetida el 2026-11-30, ya con el chequeo 10: 10 OK de 10.** Contesta la pregunta que C-A6
   dejó abierta al agregarlo: **los tres triggers de `updated_at` quedaron habilitados** (obtenido
   3), así que la corrida doble del 21 no dejó ninguno apagado. Y los seis informativos dieron
   EXACTAMENTE los mismos números que el 21 —0 contratos, 1 documento del expediente, 6
   movimientos, 0 documentos de contrato, 1 plantilla, 1 empresa distinta—, o sea que en nueve días
   no nació ni una fila en esas cinco tablas: la ventana del default temporal no atribuyó nada mal,
   y los chequeos 4 y 5 en 0 no son el dato más fuerte, lo es que no hubo nada que atribuir.
3. ✅ **Merge, y esperar a que el deploy nuevo sea el ÚNICO sirviendo tráfico.** Hecho el
   2026-11-30: merge `ca31a54` (PR #119) y deployment de producción de ese commit completado.
   Era la precondición de los pasos 4 y 5: hasta ese momento el código viejo podía seguir
   escribiendo sin `empresa_id`, y el default lo mandaba a la empresa principal.
4. ✅ **El verificador OTRA VEZ**, después del deploy y **antes** del paso 5. Es el único control
   sobre las filas que el `DEFAULT` temporal pudo atribuir mal durante la ventana. Corrida el
   2026-11-30: **10 OK de 10**, chequeos 4 y 5 en 0, el 10 en 3, informativos sin cambios. El 9 dio
   OK (0) y no FALLA, que también era posible sin que nada estuviera mal. Lo que sigue es la guía
   de lectura. **Está escrita para ESE momento —la corrida 2, con el paso 5 todavía sin correr—**,
   que es cuando vale entera; para el PR 2B se lee igual, con su verificador gemelo delante. Lo que
   cambia ahora que el paso 5 ya corrió está al pie de la lista, y cambia un bullet.

   - **FALLA en el #4 o el #5**: es una fila mal atribuida (la de una persona de AISA que quedó en
     MPL, o un documento de contrato separado de su contrato). Corregirla y volver a correr el
     verificador **hasta que los dos digan OK**. No pasar al paso 5 con ninguno en FALLA.
   - **FALLA en el #10**: un trigger quedó apagado. `alter table <tabla> enable trigger <nombre>`,
     y volver a correr el verificador. Bloqueante, y no caduca.
   - **FALLA en el #1, #2, #3, #6 o #7**: no es un problema de la ventana, es que la migración no
     quedó completa. **No correr el paso 5.** Volver a correr `20261121000001` entera (es
     idempotente) y repetir el verificador; si sigue en FALLA, parar y preguntar.
   - **FALLA en el #9: NO es bloqueante acá, y es la diferencia con el PR 1.** El #9 del PR 1 mira
     el estado de los triggers —durable—; el de este verificador mira que el backfill no haya
     pisado `updated_at` en los últimos 15 minutos, y eso solo significa algo si el verificador se
     corre JUNTO con la migración. En la corrida 2, horas o días después, cualquier edición normal
     de una plantilla o un contrato lo pone en FALLA sin que nada esté mal. Su cabecera lo dice.
     Lo durable es el #10.
   - **FALLA en el #8**: el default ya no está, o sea que `20261121000002` se corrió antes de
     tiempo. Si el PR 2A todavía no está desplegado, **las altas del expediente están rotas en
     producción**: volver a correr `20261121000001`, que lo reinstala. Pasó el 2026-11-21.

   **Lo que cambió el 2026-11-30, con el paso 5 ya corrido.** Re-correr `20261121000001` dejó de
   ser gratis: su **paso 7 REINSTALA el default** en las cinco tablas (`alter table … alter column
   empresa_id set default`, línea 283 de ese archivo), y su propia cabecera lo dice en mayúsculas
   —«NO VOLVER A CORRER esta migración después de la de quitar el default, SALVO para un rollback
   del deploy»—. El PR 1 lleva ese aviso desde su día (línea 1782); esta sección no lo tenía, y su
   bullet del «FALLA en el #1, #2, #3, #6 o #7» manda exactamente eso, con un «no correr el paso 5»
   que ya no corresponde. De acá en adelante:

   - **Fuera de un rollback** (un FALLA del #1, #2, #3, #6 o #7): correr `20261121000001` entera y
     después **`20261121000002`, para volver a quitar el default**. El «No correr el paso 5» de ese
     bullet valía sólo mientras el paso 5 no había corrido.
   - **Dentro de un rollback**: el default tiene que quedarse puesto. Ahí manda `ROLLBACK.md`, y la
     de quitarlo se vuelve a correr al volver adelante, no antes.
   - **Equivocarse no hace ruido.** Con el default repuesto y el código nuevo sirviendo, este
     verificador vuelve a dar 10 OK de 10 —su chequeo 8 espera el default PUESTO—, así que nada
     avisa de que la garantía del PR 2A se perdió: toda escritura que se olvide de la empresa
     vuelve a caer en la principal en silencio. Lo que sí lo ve es `verificar-estado-base.sql`,
     cuyo testigo de `20261121000002` es «`rrhh_contratos.empresa_id` existe y YA NO tiene
     default»: diría FALTA contra un registro que dice «corrió».
5. ✅ **`supabase/migrations/20261121000002_rrhh_expediente_empresa_quitar_default.sql`** — corrida
   el 2026-11-30 descomentando `set local app.pr2a_desplegado = 'si'` DENTRO de su transacción (el
   `begin` está en el archivo; descomentarla fuera no sirve). El freno existe porque esto ya salió
   mal una vez, el 2026-11-21.
6. ✅ **El verificador por tercera vez.** El **chequeo 8 dijo FALLA** (obtenido 0, esperado 5), que
   es la prueba de que el paso 5 corrió; los otros nueve en OK e informativos sin cambios. Las tres
   corridas quedaron anotadas en el acta al pie del verificador y la migración en
   `docs/operacion/migraciones-corridas.md`, ya como «corrió».
7. ✅ **Trampa movida en `ROLLBACK.md`.** El paso 5 la armó, así que la del expediente pasó de su
   sección propia a la tabla, que ahora se llama **«Las tres trampas»**, con su caso propio en
   «Qué hacer, según hasta dónde volvés»: **volver a `b266a90`, `d221c7d` o `f054108` ya NO es
   inocuo**, que es lo que decía ese archivo hasta hoy. Y `lib/operacion/rollback.test.ts` dejó de
   creerle a un `toContain` suelto —el número aparece también en la sección de detalle— y mira la
   TABLA: exige sus tres filas, con sus nombres y en orden. Lo mismo valdrá para la cuarta, la del
   PR 2B, cuando le toque.

## Lo que el PR 2A NO cierra, con su consecuencia en una línea

- **Desempeño y procesos siguen mostrando el grupo entero.** `rrhh_evaluaciones`,
  `rrhh_evaluacion_respuestas`, `rrhh_amonestaciones`, `rrhh_procesos` y `rrhh_proceso_tareas`
  **ya tienen `empresa_id` desde C-B1**, pero sus 33 consultas todavía no lo usan: las pantallas
  `/portales/rrhh/desempeno` y `/portales/rrhh/procesos` siguen mostrando a todo el grupo con
  alcance `todos`. Las migran **C-B2** (20) y **C-B3** (13). Es H1, y se ve navegando.
- **Archivos y políticas, igual.** `rrhh_politicas` y las tablas de archivos quedan para el **PR 2C**
  (C-C1..C-C3). `getPoliticaAutoevaluacion` decide quién ve la nota que alguien se puso a sí mismo y
  hoy falla cerrado: no tocarla de paso.
- **Las dos lecturas sin ámbito que quedaban en la analítica** (`rrhh_evaluaciones` y
  `rrhh_procesos`) **ya no existen: las cerró C-B1**, y no porque alguien se acordara. El parámetro
  de la puerta sin ámbito se derivaba de `TABLAS_CON_EMPRESA`, así que en cuanto C-B1 metió las dos
  tablas en esa lista la lectura **dejó de compilar** y hubo que migrarla en el acto. Medido con
  `tsc`, no prometido: era trabajo de C-B4 y se adelantó solo.
- **`rrhh_historial_laboral`, `rrhh_dependientes` y `rrhh_educacion` quedan sin `empresa_id`** a
  propósito (es historia anterior al grupo): las migra Z8. Su lectura en `detalle-server.ts` usa el
  cliente crudo con la tabla en una variable, y por eso C-A6 le puso el mismo tipo derivado: si Z8
  les pone `empresa_id`, esa llamada deja de compilar.

## Lo que C-A6 cerró, y las seis cosas que el plan no había visto

- **El criterio de cierre del plan ya daba 0 antes de empezar.** El «Hecho cuando» de C-A6 era un
  `grep` de `.from('<tabla>')` sobre `lib/`, `app/` y `components/`, esperando 0. Medido sobre la
  serie entera: `8b727d8` (padre de C-A1) 43, `ea6a914` (C-A3) 19, `26c03b1` (C-A4) 6, `e01f1aa`
  (C-A5) **0**. O sea que daba 0 con la lectura de la analítica intacta — exactamente el agujero que
  la justificación de la tarea describe dos renglones más arriba. **La lección:** un criterio de
  cierre que no distingue «se hizo» de «no se hizo» no es un criterio, es una ceremonia. El de C-A6
  pasó a ser el test de dominio más la prueba de comportamiento de la analítica, que sí fallan si la
  tarea no se hace. (Y el número tampoco era 45 sino 44: 43 literales más la lectura por variable.)
- **La forma obvia de migrar la analítica rompía cuatro garantías que tienen test.** El plan decía
  reemplazar la lectura por `clienteConAmbito(…).tabla(…).eq('vigente', true)` a secas. Hecho así, se
  pierde el troceo de ids que B4 había puesto: cuatro `it` del describe «el conjunto va en la
  CONSULTA» se ponen rojos. Se hizo al revés: `leer()` dejó de recibir el NOMBRE de la tabla para
  recibir CÓMO se arma su consulta base, así que el troceo y los dos cerrojos quedaron intactos y
  nada en ese archivo de test cambió. Un refactor que no toca ni un test existente es la señal de que
  la costura estaba en el lugar correcto.
- **Un test que no puede fallar no prueba nada, dicho en voz alta.** La aserción del guardián de
  dominio sobre `analitica-server.ts` pasa por construcción: ahí la tabla nunca estuvo escrita, así
  que pasaba igual ANTES de C-A6. En vez de sumarla a la lista y contarla como trece, quedó aparte,
  con el porqué escrito y un puntero a la prueba que sí distingue: la que mira los filtros que
  recibió la consulta. (Y los archivos del dominio son DOCE, no trece: el treceavo del `git grep`
  del plan era un archivo de test.)
- **Tres entradas muertas en el test del consolidado, y el bucle que las escondía.** La lista
  `EFECTOS` de `solicitudes-actions.test.ts` se recorre con `if (pos === -1) continue`: una entrada
  que ya no existe no falla, deja de mirar en silencio. Estaban muertas `".from('rrhh_documentos')"`
  (C-A3/C-A4 la cambiaron por `.insertar(`), `getDisponible(` (las acciones ahora llaman a
  `disponibleParaValidar(`) y `getIncapacidad` (se mudó dentro de `exigirBoleta(`). El paso del plan
  de C-A5 que mandaba reponer la primera estaba marcado como hecho **sin hacerse**. Ahora hay una
  aserción que falla si cualquier entrada queda sin aparecer en ninguna acción.
- **El verificador del PR 2A no tenía el chequeo de triggers que el del PR 1 sí tiene.** La
  migración apaga TRES triggers de `updated_at` alrededor de sus backfills; una selección parcial en
  el SQL Editor puede dejar uno apagado, y el síntoma es mudo. El PR 1 tiene un chequeo durable para
  eso (su #9) y este no tenía ninguno: su #9 mira una fecha, no un estado, y caduca a los 15 minutos.
  Se agregó como **chequeo 10**, calibrado en los dos sentidos contra un Postgres 16 (3 con los tres
  encendidos, 2 con uno apagado). Los informativos pasaron a 11-16.
- **Cuatro sitios citaban mal los chequeos del verificador.** «Los chequeos 3 y 4» en
  `20261121000002`, en este archivo y en `constancia-server.ts`; y «el chequeo 4» en la propia
  migración de ida, hablando de lo que mira el 5. Las descripciones eran correctas y los números no,
  que es la peor combinación: quien lee la descripción no sospecha, y quien va a mirar el número se
  encuentra con otra cosa.

# Multiempresa — Incremento 3, PR 2B: desempeño y procesos con empresa (2026-11-30)

Las cinco tablas detrás de las DOS pantallas que H1 dice que se ven navegando
—`/portales/rrhh/desempeno` y `/portales/rrhh/procesos`— reciben `empresa_id` NOT NULL y sus
consultas pasarán por `clienteConAmbito`. Con alcance `todos` en una sola empresa esas pantallas
muestran hoy al grupo entero: la calificación y el plan de acción de gente de otra empresa, y el
motivo de sus amonestaciones.

## Lo que ya está hecho

- **✅ La migración está CORRIDA en producción** (2026-11-30, `b1ca599`). El verificador dio **11 OK
  de 11**. Informativos: 2 evaluaciones, 7 respuestas, 0 amonestaciones, 4 procesos, 40 tareas, **1
  empresa distinta** y 7 competencias generales. Dos cosas que conviene no perder de vista: el
  backfill que de verdad se ejercitó fue el de 53 filas —la parte de `rrhh_amonestaciones` pasó en
  vacío, como les pasó a los chequeos 4 y 5 del PR 2A—, y el informativo 17 dio **1**.
- **Lo que ese 1 dice, y lo que NO dice.** El informativo 17 cuenta empresas distintas **entre las
  filas que ya existen** en las cinco tablas. Una empresa cuyos empleados todavía no tienen ni una
  evaluación, ni una amonestación, ni un proceso es exactamente la que ese número no puede ver, y
  es exactamente la empresa cuya PRIMERA alta se atribuiría mal mientras el default esté puesto. El
  chequeo 4 tiene el mismo punto ciego por la misma razón: compara filas existentes contra la
  empresa de su persona, y sin filas da 0. La pregunta que de verdad cierra el riesgo se contesta
  con **otra** consulta, que todavía no se corrió:

  ```sql
  select count(distinct empresa_id) as empresas_con_empleados from employees;
  ```

  Si da **1**, la ventana del default es inocua y no hay nada más que hacer. Si da **más de 1**, hay
  una consecuencia que corre desde el deploy de C-B1 hasta que C-B2 y C-B3 estén desplegadas: una
  evaluación o un proceso creado para una persona de una empresa que no es la principal nace con el
  `empresa_id` del default —la principal—, y **la analítica de su empresa deja de verlo**, porque
  desde C-B1 esa lectura sí filtra por `empresa_id`. No lanza error: muestra menos. En las dos
  pantallas de desempeño y procesos la fila sigue a la vista, porque sus 33 consultas tampoco
  filtran todavía; el que resta es el tablero. Quien corra esa consulta: anotar el número acá.
- **✅ C-B1 — la migración, el verificador y el guardián.**
  `20261130000000_rrhh_desempeno_procesos_empresa.sql`: columna, backfill, preflight, NOT NULL,
  default temporal e índices en las cinco. Las cinco entran a `TABLAS_CON_EMPRESA` con sus siete
  exenciones temporales declaradas con `hasta`. Probada contra un Postgres 16 local con las 65
  migraciones anteriores aplicadas desde cero.

## Lo que falta del PR 2B, con su consecuencia

- **Las 33 consultas siguen sin ámbito**, por diseño del incremento: la migración entra antes del
  merge y las consultas se migran después. Las 20 de desempeño y autoevaluación las migra **C-B2**;
  las 13 de procesos, **C-B3**. **Consecuencia hasta entonces:** las dos pantallas siguen mostrando
  al grupo entero. La columna ya está, el filtro todavía no.
- **El orden de despliegue del PR 2B lo escribe C-B4**, con el mismo rigor que el del PR 2A. Lo que
  no puede esperar a C-B4, porque ya es cierto: **`20261130000000` va en el SQL Editor ANTES del
  merge.** Al revés, lo PRIMERO que se rompe es la analítica —no las dos pantallas—, porque desde
  C-B1 su lectura de evaluaciones y procesos filtra por una columna que todavía no existiría.
- **`20261130000001` (quitar el default) NO está aplicada.** Su precondición NO es este merge: es
  que **C-B2 y C-B3 estén desplegadas**, porque son las que ponen `empresa_id` en las 33 consultas.
  «PR 2B» en este repositorio son las cuatro tareas C-B1..C-B4, y C-B1 sola deja los seis sitios de
  escritura (`desempeno-actions.ts`, `autoevaluacion-actions.ts`, `procesos-actions.ts`) tal como
  estaban: sin la columna en el insert. Correrla antes deja al grupo entero sin poder crear
  evaluaciones, respuestas de autoevaluación, amonestaciones, procesos ni tareas. Trae el freno de
  fábrica: aborta salvo que se descomente `set local app.pr2b_desplegado = 'si'` DENTRO de su
  transacción.
- **`rrhh_competencias` y `rrhh_plantilla_tareas` se quedan globales.** Son catálogos, no filas
  sobre una persona, y lo que se ve de ellas son nombres. Pero no es un caso cerrado y conviene no
  olvidarlo: `rrhh_plantillas_contrato` también era un catálogo global y el PR 2A tuvo que darle
  columna. `rrhh_competencias` tiene además un único GLOBAL sobre el nombre de las generales
  (`rrhh_competencias_general_unica`), que es exactamente la forma del
  `rrhh_plantillas_contrato_nombre_uq` que el PR 2A tuvo que cambiar: con él, si MPL define la
  competencia «Puntualidad», AISA no puede tener la suya. **Consecuencia:** el catálogo de
  competencias y la checklist de onboarding son uno solo para todo el grupo, y el día que una
  empresa quiera el suyo hace falta otra migración. El informativo 17 del verificador cuenta las
  competencias generales para que el número esté a la vista.
- **El `documentoId` de una amonestación llega desde el llamador, no se deriva de la persona**
  (`lib/rrhh/desempeno-actions.ts:335`), y apunta a `rrhh_documentos`, que lleva `empresa_id` desde
  el PR 2A. Hoy no hay desfase porque el documento y la amonestación nacen del mismo flujo, pero
  **nada lo impide**: a diferencia de la respuesta y de la tarea, que heredan la empresa de su padre
  dentro de la misma migración, este vínculo cruza de PR. **C-B2 tiene que validarlo contra el
  ámbito al escribir**, y el **chequeo 11** del verificador es lo que avisa si no se hizo. Vale lo
  mismo para `rrhh_evaluaciones.documento_id`.
- **`rrhh_evaluaciones.updated_at` existe y no tiene trigger**, a diferencia de `rrhh_procesos` y
  `rrhh_proceso_tareas`. La escribe la aplicación a mano, en dos sitios
  (`lib/rrhh/desempeno-actions.ts:219` y `:279`). Es preexistente y C-B1 no lo empeora —el backfill
  no la toca justamente porque no hay trigger— pero **consecuencia:** cualquier escritura futura que
  se olvide del campo deja la columna mintiendo, y no hay nada que avise. El arreglo es una
  migración de tres líneas (`create trigger … execute function set_updated_at()`); no es de este PR
  porque cambiaría el valor de filas existentes al primer update.

## Lo que C-B1 cerró, y las seis cosas que el plan no había visto

- **El disparador que C-A6 dejó armado se disparó, y movió trabajo de C-B4 a C-B1.** C-A6 había
  dejado el parámetro de la puerta sin ámbito de la analítica DERIVADO de `TABLAS_CON_EMPRESA`
  (`Exclude<TablaDeLaFoto, TablaConEmpresa>`) en vez de escrito a mano, con esta promesa: «el día
  que el PR 2B meta `rrhh_evaluaciones` o `rrhh_procesos` en esa lista, la llamada deja de
  compilar». Ese día fue C-B1 y la promesa se cumplió al pie de la letra: `tsc` cortó con *Argument
  of type `"rrhh_evaluaciones"` is not assignable to parameter of type `never`*, en el sitio de
  llamada. El plan le daba ese trabajo a C-B4, pero no era postergable **ni convenía que lo fuera**:
  con la columna puesta y la lectura sin migrar, la analítica habría seguido contando evaluaciones y
  procesos de otras empresas con el tablero ya «migrado». Las tres tablas de la foto pasan ahora por
  `clienteConAmbito`, con prueba de comportamiento sobre los filtros de cada consulta y cuatro
  mutaciones que la matan.
- **Al quedarse sin la última lectura cruda, el `getSupabase()` de la analítica quedó sin un solo
  llamador.** Lo denunció eslint. Se borró en vez de silenciarlo con un `_`: una variable que abre
  la puerta cruda y que nadie usa es la puerta que la próxima consulta va a encontrar abierta. Y se
  dejó en su lugar la mitad que faltaba del guardián —`[] as TablaSinAmbito[] satisfies never[]`—,
  que ahora falla si alguna tabla de la foto VUELVE a leerse sin ámbito, nombrándola.
- **Dos registros estructurales que el plan de C-B1 no nombra, y sin los cuales la suite queda
  roja.** `lib/operacion/verificador-estado.test.ts` exige un testigo por migración en
  `verificar-estado-base.sql`, y `lib/operacion/registro-migraciones.test.ts` una fila por migración
  en `docs/operacion/migraciones-corridas.md`. Los dos testigos nuevos se calibraron en los tres
  sentidos que la cabecera de ese archivo exige: con la ida corrida dicen CORRIO/FALTA, tras quitar
  el default los dos dicen CORRIO, y con `rrhh_evaluaciones` fuera de su nombre los dos dicen FALTA
  **sin abortar la consulta** —las 68 filas salen igual—.
- **El nombre que el plan daba a la migración ya estaba tomado.** El plan pedía
  `20261122000000_rrhh_desempeno_procesos_empresa.sql`, y `20261122000000` es también el número que
  el propio plan le reserva a la migración de parámetros de maternidad de la tarea G8. Dos archivos
  con la misma versión rompen la CLI de Supabase, que la usa como llave primaria de
  `supabase_migrations.schema_migrations` — lo dice la cabecera de `scripts/pruebas/db.mjs`. Se usó
  `20261130`, que además es la fecha real en que se escribió.
- **El índice único que el plan manda no tocar ya no es el que el plan nombra.** Dice «el unique
  `(evaluacion_id, competencia_nombre)`»; `20260909000000_rrhh_autoevaluacion.sql` lo reemplazó al
  abrir la autoevaluación por `rrhh_evaluacion_respuestas_uq (evaluacion_id, competencia_nombre,
  origen)`. El de dos columnas no existe. La instrucción —no tocarlo— sigue siendo correcta; el
  nombre, no.
- **El verificador nace con el chequeo que al del PR 2A hubo que agregarle después.** El 10 mira el
  ESTADO de los dos triggers de `updated_at`, no una fecha: una selección parcial en el SQL Editor
  que deje uno apagado es muda, y el chequeo 9 (el de la fecha) caduca a los 15 minutos. Lo mismo
  con el freno de la migración de quitar el default: en el PR 2A se agregó después de que el archivo
  se corriera por error; acá viene de fábrica.

### El freno rompe `npm run pruebas:db:reiniciar`, y eso ya era cierto antes de este PR

**Medido:** aplicadas las 67 migraciones en orden contra un Postgres 16 limpio, con el mismo
criterio de archivos que usa `scripts/pruebas/db.mjs` (`/^\d+_.+\.sql$/`, orden lexicográfico), dan
**65 OK y 2 abortos**, y los dos abortos son los frenos de `20261121000002` (PR 2A) y
`20261130000001` (PR 2B) haciendo exactamente lo suyo.

**Lo que NO está medido**, porque no hay demonio de Docker en este entorno: que `supabase db reset
--local` aborte la reconstrucción entera al toparse con uno. Es lo que hace la CLI con cualquier
migración que falle, y `scripts/pruebas/db.mjs:200-208` reintenta una vez y después llama a
`fallar`. Si es así, **`npm run pruebas:db:reiniciar` está roto desde el 2026-11-21** (`717684d`, el
commit que le puso el freno al archivo del PR 2A), y este PR agrega el segundo. Nadie lo reportó,
que es coherente con que la pila local se levante poco.

**Consecuencia:** quien quiera probar el portal en local no puede reconstruir la base, y el camino
documentado en `docs/pruebas-local.md` no funciona. **El arreglo propuesto, que no es de este PR
porque no se puede probar sin Docker:** `planDeMigraciones` ya copia cada migración a
`.pruebas/supabase/migrations/` con otro nombre; que de paso DESCOMENTE la línea
`set local app.pr*_desplegado = 'si'` al copiar. La pila local sí corre el código nuevo, así que
declarar el deploy ahí es cierto, no un bypass. Es una transformación de dos líneas, verificable
con los tests que `scripts/pruebas/scripts-pruebas.test.ts` ya tiene para esa función, y hay que
correr `npm run pruebas:db:reiniciar` una vez con Docker para confirmarlo.

**Lo que NO hay que hacer:** quitarle el freno a ninguno de los dos archivos. El freno existe porque
uno de ellos ya se corrió por error en producción.

### Cómo se probó, porque no hay Docker en el entorno del agente

Un Postgres 16 local con las **65 migraciones anteriores corridas desde cero** —64 aplican sin un
solo fallo y la 65.ª, `20261121000002`, aborta por su propio freno, que es lo correcto—
(hace falta `create publication supabase_realtime` y stubs de `auth.users`/`storage.buckets`, que es
lo que el entorno de Supabase pone y un Postgres pelado no). Sobre esa base, con datos sembrados en
DOS empresas:

1. **Tres corridas seguidas** de la migración de ida: sin error (solo los NOTICE de `if not exists`).
2. **El preflight aborta** nombrando la tabla y el conteo, y la base queda INTACTA: cero columnas
   creadas. Para conseguir una fila huérfana hubo que soltar la clave foránea a mano —con ella
   puesta, el caso no es alcanzable—, y eso también es un dato: el preflight es la red de abajo.
3. **Con el default puesto**, un insert sin `empresa_id` de una persona de AISA cae en la principal.
   Es exactamente la fila mal atribuida que el chequeo 4 existe para encontrar, y el verificador la
   encontró: FALLA, obtenido 1.
4. **Tras quitar el default**, el mismo insert falla con `null value in column "empresa_id"`.
5. **El chequeo 8 se da vuelta a FALLA**, que es la prueba de que ese archivo se corrió.
6. El backfill **respeta la empresa de CADA persona** (AISA 1 / MPL 1, no todo a la principal), la
   respuesta sigue a su evaluación y la tarea a su proceso, y `updated_at` queda en 2024 en las
   tres tablas que lo tienen.
7. **El freno funciona**: correr la de quitar el default sin descomentar la línea aborta y deja los
   cinco defaults puestos.
8. **El rollback funciona**: volver a correr la de ida tras haber quitado el default lo reinstala, y
   el insert del código viejo vuelve a pasar.
9. El verificador sobre datos sanos: **11 OK de 11** más 8 informativos. **Cinco** chequeos se
   calibraron además en el sentido «detecta», con **seis** escenarios: una fila atribuida a otra
   empresa (4), una respuesta separada de su evaluación (5), una tarea separada de su proceso (6),
   un trigger apagado a mano (10) y —los dos términos del 11— una amonestación de AISA colgada de
   un documento de MPL y una tarea de AISA colgada de un ticket de MPL. Los seis se vieron en FALLA
   con el número exacto. **El chequeo 9 NO se ejercitó en ese sentido:** de él solo se vio el lado
   OK (`updated_at` en 2024 tras el backfill), así que está comprobado que no da falso positivo y
   no está comprobado que distinga un backfill que pisó `updated_at` de uno que no. Es, además, el
   que caduca a los 15 minutos; lo durable de esa pregunta la contesta el 10, que mira el ESTADO
   del trigger.
10. **El informativo 19, agregado el 2026-11-30 al revisar el PR**, medido en los dos sentidos: con
   ninguna fila vinculada da 0 —y entonces el chequeo 11 imprime un OK que no miró nada—, y en
   cuanto existe una amonestación con su documento da 1, con el 11 en 0 si está sana y en 1 si se
   le cambia la empresa al documento. Es el denominador sin el cual el OK del 11 no se puede leer.

## La auditoría de después del despliegue (2026-11-30), y lo que encontró

Con `20261121000002` ya corrida, se barrió el repositorio entero buscando una sola cosa: **frases
que el cambio de estado hubiera vuelto falsas**. Cinco lentes en paralelo —`ROLLBACK.md`, el
registro de migraciones, este archivo, el código y los guardianes—, cada hallazgo con dos escépticos
encima cuyo trabajo era refutarlo. De 21 hallazgos, 9 sobrevivieron; de los 12 descartados, 3 eran
igualmente falsos aunque no los hubiera causado este despliegue, y se arreglaron también.

No es una lista de prolijidad. **Tres de los nueve se cobraban en un rollback a las once de la
noche**, que es el único momento en que alguien abre estos archivos.

### Lo que estaba mal, y por qué importaba

1. **`ROLLBACK.md`, «Al volver adelante», mandaba pegar dos migraciones y hoy son tres.** La lista
   nació con dos trampas y no se tocó el día que se armó la tercera. Quien volviera adelante dejaba
   las cinco tablas del expediente **con el default puesto para siempre**: toda escritura que se
   olvidara de la empresa dejaba de fallar y caía en la principal en silencio, que es exactamente
   la puerta que el NOT NULL vino a cerrar. Ahora es una tabla de «si pegaste X, pegá Y», y hay un
   guardián por cada dirección.
2. **La tarea E5 seguía diciendo que el corte era `f054108`.** Hacerla con ese corte borraba de
   Vercel lo anterior al 2026-11-02 y dejaba vivos `f054108`, `d221c7d`, `b266a90` y `e676d53` —los
   cuatro peligrosos desde hoy— con la tarea marcada como cerrada y la promesa «ya nadie puede
   revertir a uno peligroso por accidente» escrita al lado. El corte es `ca31a54`.
3. **La guía de lectura del verificador del PR 2A mandaba re-correr `20261121000001`** ante un FALLA
   del #1, #2, #3, #6 o #7, y además «no correr el paso 5». Eso era correcto antes del paso 5 y hoy
   repone los cinco defaults con el código nuevo sirviendo. **El síntoma es mudo:** el verificador
   vuelve a dar 10 OK de 10, porque su chequeo 8 espera el default PUESTO. El PR 1 tenía ese aviso
   desde su día; esta sección no.
4. **El control de «lo que se creó durante la ventana» sólo cubría ausencias.** Las cinco del
   expediente no estaban, pese a que desde hoy todo rollback repone su default. Ahora apunta a los
   chequeos 4 y 5 del verificador, que es donde esa consulta ya está escrita.
5. **El seed de pruebas no escribía `empresa_id` en `rrhh_contratos`** — la única tabla de tenant
   del archivo que no lo hacía. Los ocho contratos caían en la empresa principal por el default,
   **incluidos los de las personas de AISA y de ACC que el propio seed crea «para ver el ámbito por
   empresa»**: el fixture con el que alguien comprueba a mano que el expediente corta por empresa
   traía dos contratos mal atribuidos de fábrica. Y en cuanto alguien reprodujera en local el estado
   real de producción, `pruebas:db` moría en el seed con un 23502 y se llevaba la base entera. Ya
   había pasado idéntico con ausencias en `dd41439`; a contratos se le pasó.
6. **El testigo de `20260903000005` en `verificar-estado-base.sql` no podía dar FALTA nunca.** Decía
   «la tabla de movimientos existe y se puede leer (>= 0)», y `count(*) >= 0` es verdadero siempre
   —además esa tabla la crea una migración diecisiete lugares antes—. O sea que esa fila venía
   diciendo «corrió» sin que nadie hubiera comprobado nada, y el registro se llena copiando lo que
   el verificador dice. **La fila bajó a «sin confirmar»**, que es su estado honesto hasta la
   próxima corrida.
7. **El guardián de `ROLLBACK.md` no podía fallar por la trampa de hoy.** Miraba sólo nombres
   `reverso-*.sql`, y el archivo de vuelta del expediente no es uno: es la migración de ida. Medido:
   escribir mal esa ruta, apuntar al archivo OPUESTO, o reescribir el caso 2 para que volviera a
   decir «no hay que hacer nada» — las tres mutaciones quedaban en VERDE.
8. **El censo de «lecturas de RRHH que faltan»** seguía contando las 43 del expediente y la
   analítica, y describía una fuga que hoy no existe.
9. **El título del orden de despliegue del PR 2A decía «lo que falta»** con sus siete pasos en ✅.

Y de los descartados, tres que eran falsos igual: el comentario de `lib/empresas/tablas.ts` que
decía que `rrhh_documentos` «todavía no tiene `empresa_id`» mientras la lista de 60 líneas más abajo
lo incluye; el «el repo no tiene ni un `.rpc()`» que justifica dos decisiones de diseño (hay ~19);
y que el caso de la TABLA de trampas miraba sólo la primera columna, así que el **commit pivote** se
podía cambiar sin que nada se pusiera rojo.

### Los cuatro guardianes nuevos, y qué mutación mata a cada uno

Ninguno se escribió sin verlo fallar primero.

- **«`ROLLBACK.md` no manda a pegar NINGÚN `.sql` que ya no está»** (antes: sólo `reverso-*.sql`).
  Muere con un nombre mal escrito en cualquier parte del procedimiento.
- **«"Qué hacer" nombra el archivo de VUELTA de cada trampa armada»**. Muere al apuntar al archivo
  opuesto y al reescribir el caso 2 como «no hay que hacer nada».
- **«"Al volver adelante" nombra el archivo de IDA de cada trampa armada»**. Muere al borrar
  cualquiera de las tres filas de la tabla nueva. Es el que no existía y por eso esto pasó.
- **«el seed escribe `empresa_id` en toda tabla de tenant»**. La lista sale de `TABLAS_CON_EMPRESA`,
  no se escribe a mano: una tabla que entre al ámbito mañana queda vigilada en el seed ese mismo
  día. Se vio rojo sobre `rrhh_contratos` antes de arreglarlo.
- Y dos más sobre el verificador de estado: **ningún testigo puede comparar un conteo con «>= 0»**
  (mata la tautología de arriba), y **cada consulta dinámica lleva un `to_regclass` por CADA tabla
  que lee** —antes contaba guardas una a una, y el testigo nuevo lee dos tablas—.

El caso de la tabla de trampas ahora exige también el **commit pivote** de cada fila, que es el dato
con el que alguien decide un rollback y el corte que usa E5.

### Comprobado contra Postgres 16, no prometido

- El insert de contratos del seed, con el default YA QUITADO (el estado de producción): las ocho
  filas caen en la empresa de su persona, AISA y ACC incluidas. Con el insert viejo, el mismo
  escenario muere con `null value in column "empresa_id" violates not-null constraint`.
- El testigo nuevo de `20260903000005`, en tres sentidos: con una fila `cambio_jefatura` sin reparar
  dice **FALTA** (y el testigo viejo decía CORRIO); tras correr el `update` de la migración dice
  **CORRIO**; y con un uuid que ya no resuelve contra `employees` —las filas que la migración deja a
  propósito— sigue diciendo **CORRIO**.
- **Su punto ciego, dicho entero:** sobre una base donde nunca hubo una fila que reparar, dice
  CORRIO haya corrido o no. Es inevitable en una reparación de datos y es el único testigo del
  archivo del que eso es cierto; está escrito en la cabecera del `.sql`.

### Lo que queda abierto

- **Correr `verificar-estado-base.sql` otra vez.** Es de solo lectura y contesta las 67 de una vez.
  Lo que interesa es la fila de `20260903000005`, que con el testigo nuevo por primera vez puede
  decir FALTA. Si lo dice, la reparación nunca corrió y la trayectoria de los expedientes muestra
  uuid crudos donde debería ir un nombre.
- **`select count(distinct empresa_id) as empresas_con_empleados from employees;`** sigue sin
  respuesta. Decide si la ventana de la analítica está viva: si da 1, no hay nada que mirar; si da
  más, las cinco tablas del PR 2B tienen filas que se están escribiendo sin `empresa_id` mientras la
  analítica ya filtra por ella.
