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
