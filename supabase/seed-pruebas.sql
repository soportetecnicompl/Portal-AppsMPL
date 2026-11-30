-- ============================================================
-- Seed del ACCESO DE PRUEBAS SOLO LOCAL
-- ============================================================
-- Lo aplica `npm run pruebas:db` contra la base de Supabase que corre en Docker en esta máquina
-- (contenedor supabase_db_portal-pruebas-local). NUNCA se corre en producción: la primera
-- sentencia aborta si la base tiene empleados reales.
--
-- IDEMPOTENTE: se puede correr las veces que haga falta. Las filas de prueba llevan ids fijos y se
-- insertan con `on conflict do nothing` / `do update`; lo que ya existe no se duplica.
--
-- Todo lo que se ve en pantalla dice PRUEBA. Ningún dato es de una persona real.
--
-- Usuarios del portal (todos @prueba.local; la lista cerrada está en lib/auth/acceso-pruebas.ts):
--   admin@prueba.local     admin_rrhh     MPL + ACC + AISA, con "Todas las empresas"
--   analista@prueba.local  analista_rrhh  MPL + AISA, sin consolidado
--   jefatura@prueba.local  jefatura       MPL; jefe de colab1 y colab2 (alcance equipo)
--   colab1@prueba.local    colaborador    MPL; contrato vigente, saldos, jefe = jefatura
--   colab2@prueba.local    colaborador    MPL; contrato vigente, saldos, jefe = jefatura
--   auditor@prueba.local   auditor        MPL + ACC + AISA, con consolidado; SIN fila en employees
--                                         (un rol de alcance 'todos' no la necesita: ver guard.ts)
--   superadmin@prueba.local  is_super_admin  SIN fila en employees y SIN acceso a RRHH: edita los
--                                         receptores de casos en Catálogos
--   receptor@prueba.local  colaborador    MPL; jefe = admin; receptor de casos de MPL
--
-- Casos de RRHH: con receptor, MPL queda con 6 personas activas (alcanza el umbral del reporte
-- anónimo, 5) y AISA y ACC con 1 (no lo alcanzan). Solo se siembra QUIÉN recibe; ningún caso de
-- ejemplo: las demás tablas rrhh_caso* quedan vacías.

begin;

-- ──────────────────────────────────────────────────────────────
-- 0. Cable trampa: esto es la base de pruebas, o no se toca nada.
-- ──────────────────────────────────────────────────────────────
-- Un correo NULL cuenta como real: `null not like ...` es NULL, no true, y sin el `is null` una
-- fila sin correo pasaría el cable sin tocarlo.
-- En portal_users se tolera UNA sola fila ajena: soportetecnico@mpl.hn, que la crean las propias
-- migraciones (20240110000000_portal_users y 20260821000000_super_admin_guardrail). Cualquier otra
-- persona real es señal de que esto es una base de verdad.
do $$
begin
  if exists (select 1 from employees where email is null or email not like '%@prueba.local') then
    raise exception 'seed-pruebas: hay empleados que no son @prueba.local. Esta NO es la base local de pruebas: no se aplica nada.';
  end if;
  if exists (
    select 1 from portal_users
     where email is null
        or (email not like '%@prueba.local' and lower(btrim(email)) <> 'soportetecnico@mpl.hn')
  ) then
    raise exception 'seed-pruebas: hay usuarios del portal que no son @prueba.local. Esta NO es la base local de pruebas: no se aplica nada.';
  end if;
end $$;


-- ──────────────────────────────────────────────────────────────
-- 1. Las tres empresas, como en producción. La migración multiempresa deja 'MPL Asesores' como
--    principal y dos filas de relleno ('Empresa 2', 'Empresa 3'); acá se les pone nombre y código.
-- ──────────────────────────────────────────────────────────────
update rrhh_empresas set nombre = 'ACC', codigo = 'ACC', razon_social = 'ACC, S. de R.L. (PRUEBA)'
 where nombre = 'Empresa 2' and not exists (select 1 from rrhh_empresas where upper(codigo) = 'ACC');
update rrhh_empresas set nombre = 'AISA Asistencias', codigo = 'AISA', razon_social = 'AISA Asistencias, S.A. (PRUEBA)'
 where nombre = 'Empresa 3' and not exists (select 1 from rrhh_empresas where upper(codigo) = 'AISA');

insert into rrhh_empresas (nombre, codigo, razon_social)
select 'ACC', 'ACC', 'ACC, S. de R.L. (PRUEBA)'
 where not exists (select 1 from rrhh_empresas where upper(codigo) = 'ACC');
insert into rrhh_empresas (nombre, codigo, razon_social)
select 'AISA Asistencias', 'AISA', 'AISA Asistencias, S.A. (PRUEBA)'
 where not exists (select 1 from rrhh_empresas where upper(codigo) = 'AISA');

update rrhh_empresas set razon_social = 'MPL Asesores, S.A. (PRUEBA)', rtn = '00000000000000'
 where es_principal and razon_social in ('', 'MPL Asesores');


-- ──────────────────────────────────────────────────────────────
-- 2. Organigrama: departamentos y puestos.
-- ──────────────────────────────────────────────────────────────
insert into rrhh_departamentos (id, empresa_id, nombre, sede) values
  ('d0000000-0000-4000-8000-000000000001', (select id from rrhh_empresas where es_principal), 'Recursos Humanos (PRUEBA)', 'TGU'),
  ('d0000000-0000-4000-8000-000000000002', (select id from rrhh_empresas where es_principal), 'Operaciones (PRUEBA)', 'TGU'),
  ('d0000000-0000-4000-8000-000000000003', (select id from rrhh_empresas where codigo = 'AISA'), 'Asistencias (PRUEBA)', 'SPS'),
  ('d0000000-0000-4000-8000-000000000004', (select id from rrhh_empresas where codigo = 'ACC'), 'Administración (PRUEBA)', 'TGU')
on conflict (id) do nothing;

insert into rrhh_puestos (id, empresa_id, departamento_id, nombre, salario_min, salario_max) values
  ('b0000000-0000-4000-8000-000000000001', (select id from rrhh_empresas where es_principal), 'd0000000-0000-4000-8000-000000000001', 'Gerente de RRHH (PRUEBA)', 50000, 80000),
  ('b0000000-0000-4000-8000-000000000002', (select id from rrhh_empresas where es_principal), 'd0000000-0000-4000-8000-000000000001', 'Analista de RRHH (PRUEBA)', 25000, 40000),
  ('b0000000-0000-4000-8000-000000000003', (select id from rrhh_empresas where es_principal), 'd0000000-0000-4000-8000-000000000002', 'Jefe de Operaciones (PRUEBA)', 40000, 60000),
  ('b0000000-0000-4000-8000-000000000004', (select id from rrhh_empresas where es_principal), 'd0000000-0000-4000-8000-000000000002', 'Analista de Operaciones (PRUEBA)', 18000, 30000),
  ('b0000000-0000-4000-8000-000000000005', (select id from rrhh_empresas where codigo = 'AISA'), 'd0000000-0000-4000-8000-000000000003', 'Coordinador de Asistencias (PRUEBA)', 20000, 35000),
  ('b0000000-0000-4000-8000-000000000006', (select id from rrhh_empresas where codigo = 'ACC'), 'd0000000-0000-4000-8000-000000000004', 'Asistente Administrativo (PRUEBA)', 15000, 25000)
on conflict (id) do nothing;


-- ──────────────────────────────────────────────────────────────
-- 3. Colaboradores. El vínculo con el usuario del portal es el CORREO (guard.ts).
--    Primero sin jefe; los jefes se ponen después, cuando las filas ya existen.
-- ──────────────────────────────────────────────────────────────
insert into employees
  (id, first_name, last_name, email, sede, status, start_date, id_usuario, notes,
   empresa_id, departamento_id, puesto_id, tipo_contrato, estado_laboral)
values
  ('e0000000-0000-4000-8000-000000000001', 'Admin', 'Prueba RRHH', 'admin@prueba.local', 'TGU', 'active', '2021-01-11', 'PRB-0001', 'Usuario de PRUEBA',
   (select id from rrhh_empresas where es_principal), 'd0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'permanente', 'activo'),
  ('e0000000-0000-4000-8000-000000000002', 'Analista', 'Prueba RRHH', 'analista@prueba.local', 'TGU', 'active', '2022-05-02', 'PRB-0002', 'Usuario de PRUEBA',
   (select id from rrhh_empresas where es_principal), 'd0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', 'permanente', 'activo'),
  ('e0000000-0000-4000-8000-000000000003', 'Jefatura', 'Prueba Operaciones', 'jefatura@prueba.local', 'TGU', 'active', '2021-08-16', 'PRB-0003', 'Usuario de PRUEBA',
   (select id from rrhh_empresas where es_principal), 'd0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000003', 'permanente', 'activo'),
  ('e0000000-0000-4000-8000-000000000004', 'Colaborador Uno', 'Prueba', 'colab1@prueba.local', 'TGU', 'active', '2023-03-01', 'PRB-0004', 'Usuario de PRUEBA',
   (select id from rrhh_empresas where es_principal), 'd0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000004', 'permanente', 'activo'),
  ('e0000000-0000-4000-8000-000000000005', 'Colaborador Dos', 'Prueba', 'colab2@prueba.local', 'TGU', 'active', '2024-06-17', 'PRB-0005', 'Usuario de PRUEBA',
   (select id from rrhh_empresas where es_principal), 'd0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000004', 'permanente', 'activo'),
  ('e0000000-0000-4000-8000-000000000008', 'Receptor', 'Prueba Casos', 'receptor@prueba.local', 'TGU', 'active', '2022-09-05', 'PRB-0008', 'Usuario de PRUEBA',
   (select id from rrhh_empresas where es_principal), 'd0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', 'permanente', 'activo'),
  -- Personas de las otras dos empresas, SIN usuario del portal: para ver el ámbito por empresa.
  ('e0000000-0000-4000-8000-000000000006', 'Persona', 'Prueba AISA', 'persona.aisa@prueba.local', 'SPS', 'active', '2022-02-01', 'PRB-0006', 'Persona de PRUEBA sin usuario del portal',
   (select id from rrhh_empresas where codigo = 'AISA'), 'd0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000005', 'permanente', 'activo'),
  ('e0000000-0000-4000-8000-000000000007', 'Persona', 'Prueba ACC', 'persona.acc@prueba.local', 'TGU', 'active', '2025-01-06', 'PRB-0007', 'Persona de PRUEBA sin usuario del portal',
   (select id from rrhh_empresas where codigo = 'ACC'), 'd0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000006', 'permanente', 'activo')
on conflict (id) do nothing;

-- Cadena de mando: jefatura → colab1, colab2; admin → jefatura, analista y receptor.
update employees set jefe_id = 'e0000000-0000-4000-8000-000000000003'
 where id in ('e0000000-0000-4000-8000-000000000004', 'e0000000-0000-4000-8000-000000000005')
   and jefe_id is distinct from 'e0000000-0000-4000-8000-000000000003';
update employees set jefe_id = 'e0000000-0000-4000-8000-000000000001'
 where id in ('e0000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-000000000008')
   and jefe_id is distinct from 'e0000000-0000-4000-8000-000000000001';

update rrhh_departamentos set jefe_id = 'e0000000-0000-4000-8000-000000000001'
 where id = 'd0000000-0000-4000-8000-000000000001' and jefe_id is null;
update rrhh_departamentos set jefe_id = 'e0000000-0000-4000-8000-000000000003'
 where id = 'd0000000-0000-4000-8000-000000000002' and jefe_id is null;


-- ──────────────────────────────────────────────────────────────
-- 4. Expediente (identidades FICTICIAS, con el prefijo 0000 que no existe) y contrato vigente.
-- ──────────────────────────────────────────────────────────────
insert into rrhh_expediente (employee_id, identidad, fecha_nacimiento, genero, estado_civil, direccion, telefono_personal) values
  ('e0000000-0000-4000-8000-000000000001', '0000-1985-00001', '1985-04-10', 'F', 'casado',  'Dirección de PRUEBA', '0000-0001'),
  ('e0000000-0000-4000-8000-000000000002', '0000-1992-00002', '1992-09-23', 'M', 'soltero', 'Dirección de PRUEBA', '0000-0002'),
  ('e0000000-0000-4000-8000-000000000003', '0000-1988-00003', '1988-01-15', 'M', 'casado',  'Dirección de PRUEBA', '0000-0003'),
  ('e0000000-0000-4000-8000-000000000004', '0000-1996-00004', '1996-06-30', 'F', 'soltero', 'Dirección de PRUEBA', '0000-0004'),
  ('e0000000-0000-4000-8000-000000000005', '0000-1999-00005', '1999-11-05', 'M', 'union_libre', 'Dirección de PRUEBA', '0000-0005'),
  ('e0000000-0000-4000-8000-000000000006', '0000-1990-00006', '1990-03-12', 'F', 'soltero', 'Dirección de PRUEBA', '0000-0006'),
  ('e0000000-0000-4000-8000-000000000007', '0000-1994-00007', '1994-07-19', 'M', 'soltero', 'Dirección de PRUEBA', '0000-0007'),
  ('e0000000-0000-4000-8000-000000000008', '0000-1991-00008', '1991-02-21', 'F', 'casado',  'Dirección de PRUEBA', '0000-0008')
on conflict (employee_id) do nothing;

-- `empresa_id` se escribe explícitamente y se saca de la PERSONA, no de la empresa principal: es
-- la invariante que comprueba el chequeo 4 de `verificar-20261121-rrhh-expediente.sql` (la fila
-- contra la empresa de su persona). Apoyarse en el DEFAULT temporal metía los contratos de las
-- personas de AISA y de ACC en MPL, justo en el fixture que existe para ver el ámbito por empresa.
insert into rrhh_contratos (id, empresa_id, employee_id, tipo, jornada, salario_base, moneda, fecha_inicio, vigente, notas) values
  ('c0000000-0000-4000-8000-000000000001', (select empresa_id from employees where id = 'e0000000-0000-4000-8000-000000000001'), 'e0000000-0000-4000-8000-000000000001', 'permanente', 'completa', 65000.00, 'HNL', '2021-01-11', true, 'Contrato de PRUEBA'),
  ('c0000000-0000-4000-8000-000000000002', (select empresa_id from employees where id = 'e0000000-0000-4000-8000-000000000002'), 'e0000000-0000-4000-8000-000000000002', 'permanente', 'completa', 32000.00, 'HNL', '2022-05-02', true, 'Contrato de PRUEBA'),
  ('c0000000-0000-4000-8000-000000000003', (select empresa_id from employees where id = 'e0000000-0000-4000-8000-000000000003'), 'e0000000-0000-4000-8000-000000000003', 'permanente', 'completa', 48000.00, 'HNL', '2021-08-16', true, 'Contrato de PRUEBA'),
  ('c0000000-0000-4000-8000-000000000004', (select empresa_id from employees where id = 'e0000000-0000-4000-8000-000000000004'), 'e0000000-0000-4000-8000-000000000004', 'permanente', 'completa', 25000.00, 'HNL', '2023-03-01', true, 'Contrato de PRUEBA'),
  ('c0000000-0000-4000-8000-000000000005', (select empresa_id from employees where id = 'e0000000-0000-4000-8000-000000000005'), 'e0000000-0000-4000-8000-000000000005', 'permanente', 'completa', 22000.00, 'HNL', '2024-06-17', true, 'Contrato de PRUEBA'),
  ('c0000000-0000-4000-8000-000000000006', (select empresa_id from employees where id = 'e0000000-0000-4000-8000-000000000006'), 'e0000000-0000-4000-8000-000000000006', 'permanente', 'completa', 27000.00, 'HNL', '2022-02-01', true, 'Contrato de PRUEBA'),
  ('c0000000-0000-4000-8000-000000000007', (select empresa_id from employees where id = 'e0000000-0000-4000-8000-000000000007'), 'e0000000-0000-4000-8000-000000000007', 'permanente', 'completa', 18000.00, 'HNL', '2025-01-06', true, 'Contrato de PRUEBA'),
  ('c0000000-0000-4000-8000-000000000008', (select empresa_id from employees where id = 'e0000000-0000-4000-8000-000000000008'), 'e0000000-0000-4000-8000-000000000008', 'permanente', 'completa', 30000.00, 'HNL', '2022-09-05', true, 'Contrato de PRUEBA')
on conflict (id) do nothing;


-- ──────────────────────────────────────────────────────────────
-- 5. Saldos de vacaciones: los mismos períodos que calcula `periodosDe` (lib/rrhh/saldo.ts) al
--    17-10-2026. colab2 trae además un ajuste de carga inicial de -2 días para ver ese renglón.
-- ──────────────────────────────────────────────────────────────
insert into rrhh_periodos_vacaciones (empresa_id, employee_id, numero, desde, hasta, dias_derecho, dias_iniciales) values
  ((select empresa_id from employees where id = 'e0000000-0000-4000-8000-000000000004'), 'e0000000-0000-4000-8000-000000000004', 1, '2023-03-01', '2024-02-29', 10, 0),
  ((select empresa_id from employees where id = 'e0000000-0000-4000-8000-000000000004'), 'e0000000-0000-4000-8000-000000000004', 2, '2024-03-01', '2025-02-28', 12, 0),
  ((select empresa_id from employees where id = 'e0000000-0000-4000-8000-000000000004'), 'e0000000-0000-4000-8000-000000000004', 3, '2025-03-01', '2026-02-28', 15, 0),
  ((select empresa_id from employees where id = 'e0000000-0000-4000-8000-000000000005'), 'e0000000-0000-4000-8000-000000000005', 1, '2024-06-17', '2025-06-16', 10, -2),
  ((select empresa_id from employees where id = 'e0000000-0000-4000-8000-000000000005'), 'e0000000-0000-4000-8000-000000000005', 2, '2025-06-17', '2026-06-16', 12, 0)
on conflict (employee_id, numero) do nothing;


-- ──────────────────────────────────────────────────────────────
-- 6. Usuarios del portal y su acceso a RRHH y a las empresas.
-- ──────────────────────────────────────────────────────────────
insert into portal_users (id, email, full_name, is_super_admin, active, puede_ver_consolidado) values
  ('90000000-0000-4000-8000-000000000001', 'admin@prueba.local',    'Admin RRHH (PRUEBA)',    false, true, true),
  ('90000000-0000-4000-8000-000000000002', 'analista@prueba.local', 'Analista RRHH (PRUEBA)', false, true, false),
  ('90000000-0000-4000-8000-000000000003', 'jefatura@prueba.local', 'Jefatura (PRUEBA)',      false, true, false),
  ('90000000-0000-4000-8000-000000000004', 'colab1@prueba.local',   'Colaborador 1 (PRUEBA)', false, true, false),
  ('90000000-0000-4000-8000-000000000005', 'colab2@prueba.local',   'Colaborador 2 (PRUEBA)', false, true, false),
  ('90000000-0000-4000-8000-000000000006', 'auditor@prueba.local',  'Auditor (PRUEBA)',       false, true, true),
  ('90000000-0000-4000-8000-000000000007', 'superadmin@prueba.local', 'Super admin (PRUEBA)', true, true, false),
  ('90000000-0000-4000-8000-000000000008', 'receptor@prueba.local', 'Receptor de casos (PRUEBA)', false, true, false)
on conflict (id) do update
  set full_name = excluded.full_name, active = true, puede_ver_consolidado = excluded.puede_ver_consolidado;

insert into user_portal_access (user_id, portal_id, role) values
  ('90000000-0000-4000-8000-000000000001', 'rrhh', 'admin_rrhh'),
  ('90000000-0000-4000-8000-000000000002', 'rrhh', 'analista_rrhh'),
  ('90000000-0000-4000-8000-000000000003', 'rrhh', 'jefatura'),
  ('90000000-0000-4000-8000-000000000004', 'rrhh', 'colaborador'),
  ('90000000-0000-4000-8000-000000000005', 'rrhh', 'colaborador'),
  ('90000000-0000-4000-8000-000000000006', 'rrhh', 'auditor'),
  ('90000000-0000-4000-8000-000000000008', 'rrhh', 'colaborador')
on conflict (user_id, portal_id) do update set role = excluded.role;
-- superadmin (…07) va sin fila aquí a propósito: entra a RRHH por is_super_admin.

insert into user_empresa_access (user_id, empresa_id)
select u.id, e.id
  from (values
    ('90000000-0000-4000-8000-000000000001'::uuid, 'MPL'), ('90000000-0000-4000-8000-000000000001'::uuid, 'ACC'),
    ('90000000-0000-4000-8000-000000000001'::uuid, 'AISA'),
    ('90000000-0000-4000-8000-000000000002'::uuid, 'MPL'), ('90000000-0000-4000-8000-000000000002'::uuid, 'AISA'),
    ('90000000-0000-4000-8000-000000000003'::uuid, 'MPL'),
    ('90000000-0000-4000-8000-000000000004'::uuid, 'MPL'),
    ('90000000-0000-4000-8000-000000000005'::uuid, 'MPL'),
    ('90000000-0000-4000-8000-000000000006'::uuid, 'MPL'), ('90000000-0000-4000-8000-000000000006'::uuid, 'ACC'),
    ('90000000-0000-4000-8000-000000000006'::uuid, 'AISA'),
    ('90000000-0000-4000-8000-000000000008'::uuid, 'MPL')
  ) as u(id, codigo)
  join rrhh_empresas e on upper(e.codigo) = u.codigo
on conflict (user_id, empresa_id) do nothing;

-- Casos de RRHH: receptor@ recibe los de MPL. Solo esta fila; ningún caso, mensaje ni acceso de
-- ejemplo. Sin fila en rrhh_caso_receptores_cambios: ese registro es de los cambios hechos en
-- Catálogos, y este no lo es.
insert into rrhh_caso_receptores (empresa_id, employee_id)
select e.empresa_id, e.id
  from employees e
 where e.id = 'e0000000-0000-4000-8000-000000000008' and e.empresa_id is not null
on conflict (empresa_id, employee_id) do nothing;


-- ──────────────────────────────────────────────────────────────
-- 7. Feriados básicos de 2026. Las migraciones ya cargan los fijos y los móviles; esto solo
--    garantiza que estén aunque alguien los haya borrado a mano.
-- ──────────────────────────────────────────────────────────────
insert into rrhh_feriados (fecha, nombre, tipo) values
  ('2026-01-01', 'Año Nuevo', 'fijo'),
  ('2026-04-02', 'Jueves Santo', 'movil'),
  ('2026-04-03', 'Viernes Santo', 'movil'),
  ('2026-04-14', 'Día de las Américas', 'fijo'),
  ('2026-05-01', 'Día del Trabajo', 'fijo'),
  ('2026-09-15', 'Día de la Independencia', 'fijo'),
  ('2026-10-07', 'Semana Morazánica', 'movil'),
  ('2026-10-08', 'Semana Morazánica', 'movil'),
  ('2026-10-09', 'Semana Morazánica', 'movil'),
  ('2026-12-25', 'Navidad', 'fijo')
on conflict (fecha) do nothing;


-- ──────────────────────────────────────────────────────────────
-- 8. Políticas de permiso especial con días (la migración las deja en null = "no se ofrece").
--    Duelo en días CORRIDOS y los otros dos en HÁBILES, para probar las dos unidades.
--    Son valores de PRUEBA: en producción los decide RRHH.
-- ──────────────────────────────────────────────────────────────
update rrhh_politicas set valor = 3, unidad = 'dias_calendario', actualizado_por_email = 'seed-pruebas'
 where clave = 'permiso_especial.duelo.dias';
update rrhh_politicas set valor = 5, unidad = 'dias_habiles', actualizado_por_email = 'seed-pruebas'
 where clave = 'permiso_especial.matrimonio.dias';
update rrhh_politicas set valor = 3, unidad = 'dias_habiles', actualizado_por_email = 'seed-pruebas'
 where clave = 'permiso_especial.nacimiento.dias';


-- ──────────────────────────────────────────────────────────────
-- 9. Una plantilla ACTIVA por modelo de constancia. Las plantillas son inmutables: si ya existe
--    la de prueba, no se reescribe; la activación usa la función de la migración.
-- ──────────────────────────────────────────────────────────────
-- El texto va entre $t$ con saltos de línea reales; `replace(..., chr(13), '')` porque con
-- core.autocrlf=true Git puede entregar este archivo con CRLF en Windows.
insert into rrhh_tramite_plantillas (id, modelo, nombre, cuerpo, creada_por_email) values
  ('a0000000-0000-4000-8000-000000000001', 'constancia_sin_sueldo', 'Constancia de trabajo (PRUEBA)',
   replace($t$DOCUMENTO DE PRUEBA — SIN VALOR LEGAL

A quien interese:

Por este medio se hace constar que {{nombre}}, con identidad {{identidad}}, labora en {{empresa}} desde el {{fecha_ingreso}}, desempeñando el puesto de {{puesto}} en el departamento de {{departamento}}.

Se extiende la presente a solicitud de la persona interesada, el {{fecha_emision}}.

Constancia No. {{numero}}

Recursos Humanos (PRUEBA)$t$, chr(13), ''),
   'seed-pruebas'),
  ('a0000000-0000-4000-8000-000000000002', 'constancia_con_sueldo', 'Constancia de trabajo con sueldo (PRUEBA)',
   replace($t$DOCUMENTO DE PRUEBA — SIN VALOR LEGAL

A quien interese:

Por este medio se hace constar que {{nombre}}, con identidad {{identidad}}, labora en {{empresa}} desde el {{fecha_ingreso}}, desempeñando el puesto de {{puesto}} en el departamento de {{departamento}}, con un sueldo mensual de {{sueldo}}.

Se extiende la presente a solicitud de la persona interesada, el {{fecha_emision}}.

Constancia No. {{numero}}

Recursos Humanos (PRUEBA)$t$, chr(13), ''),
   'seed-pruebas')
on conflict (id) do nothing;

-- Solo si el modelo no tiene ya OTRA activa: si alguien activó una versión nueva probando, se respeta.
select rrhh_tramite_plantilla_activar(p.id)
  from rrhh_tramite_plantillas p
 where p.id in ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002')
   and not exists (select 1 from rrhh_tramite_plantillas o where o.modelo = p.modelo and o.activa);


-- ──────────────────────────────────────────────────────────────
-- 10. Pendientes de ejemplo: solicitudes (vacaciones / permiso) y trámites, para la jefatura y RRHH.
-- ──────────────────────────────────────────────────────────────
insert into rrhh_solicitudes (id, empresa_id, employee_id, tipo, estado, desde, hasta, dias_habiles, motivo, solicitante_email) values
  ('f0000000-0000-4000-8000-000000000001', (select empresa_id from employees where id = 'e0000000-0000-4000-8000-000000000004'), 'e0000000-0000-4000-8000-000000000004', 'vacaciones', 'pendiente',
   '2026-11-16', '2026-11-20', 5, 'Vacaciones de PRUEBA', 'colab1@prueba.local'),
  ('f0000000-0000-4000-8000-000000000002', (select empresa_id from employees where id = 'e0000000-0000-4000-8000-000000000005'), 'e0000000-0000-4000-8000-000000000005', 'permiso_con_sueldo', 'pendiente',
   '2026-11-03', '2026-11-03', 1, 'Cita médica (PRUEBA)', 'colab2@prueba.local'),
  ('f0000000-0000-4000-8000-000000000003', (select empresa_id from employees where id = 'e0000000-0000-4000-8000-000000000005'), 'e0000000-0000-4000-8000-000000000005', 'home_office', 'pendiente',
   '2026-11-10', '2026-11-11', 2, 'Trabajo desde casa (PRUEBA)', 'colab2@prueba.local')
on conflict (id) do nothing;

insert into rrhh_tramites (id, empresa_id, employee_id, tipo, asunto, descripcion, datos, solicitante_email) values
  ('70000000-0000-4000-8000-000000000001', (select empresa_id from employees where id = 'e0000000-0000-4000-8000-000000000004'),
   'e0000000-0000-4000-8000-000000000004', 'constancia_con_sueldo', 'Constancia de trabajo con sueldo',
   'Para trámite bancario (PRUEBA)', '{"destinatario": "Banco de PRUEBA"}', 'colab1@prueba.local'),
  ('70000000-0000-4000-8000-000000000002', (select empresa_id from employees where id = 'e0000000-0000-4000-8000-000000000005'),
   'e0000000-0000-4000-8000-000000000005', 'constancia_sin_sueldo', 'Constancia de trabajo',
   '', '{"destinatario": "A quien interese"}', 'colab2@prueba.local'),
  ('70000000-0000-4000-8000-000000000003', (select empresa_id from employees where id = 'e0000000-0000-4000-8000-000000000005'),
   'e0000000-0000-4000-8000-000000000005', 'permiso_especial', 'Permiso especial por matrimonio',
   'Me caso (PRUEBA)',
   '{"permiso": "matrimonio", "etiqueta": "Permiso especial por matrimonio", "desde": "2026-11-23", "hasta": "2026-11-27", "dias": 5, "unidad": "dias_habiles"}',
   'colab2@prueba.local'),
  ('70000000-0000-4000-8000-000000000004', (select empresa_id from employees where id = 'e0000000-0000-4000-8000-000000000004'),
   'e0000000-0000-4000-8000-000000000004', 'libre', 'Actualizar mi cuenta bancaria (PRUEBA)',
   'Quiero cambiar la cuenta donde me depositan. Texto de PRUEBA.', '{}', 'colab1@prueba.local')
on conflict (id) do nothing;

commit;

-- Resumen para la consola de `npm run pruebas:db`.
select 'usuarios de prueba' as que, count(*) as cuantos from portal_users where email like '%@prueba.local'
union all select 'colaboradores de prueba', count(*) from employees where email like '%@prueba.local'
union all select 'empresas', count(*) from rrhh_empresas
union all select 'plantillas activas', count(*) from rrhh_tramite_plantillas where activa
union all select 'solicitudes pendientes', count(*) from rrhh_solicitudes where estado = 'pendiente'
union all select 'trámites pendientes', count(*) from rrhh_tramites where estado = 'pendiente'
union all select 'receptores de casos', count(*) from rrhh_caso_receptores;
