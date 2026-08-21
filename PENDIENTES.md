# Pendientes Fase 0 — todo en un solo documento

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
- [ ] Crear la fila de `portal_users` para **`rrhh@mpl.hn` (Michelle Ruiz)**. Ya está en
      `employees` (`seed.sql:36`) pero **no** en `portal_users`, así que hoy el módulo no tiene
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
