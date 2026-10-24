import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * La migración de Trámites, leída como texto. Lo que impide aprobar sin documento, reabrir un
 * trámite resuelto o repetir un número no lo sostiene TypeScript: lo sostiene el esquema. Se fija acá
 * y además se prueba en Docker (Task 2). Los comentarios `--` se quitan antes de buscar.
 */
const SQL = readFileSync('supabase/migrations/20261015000000_rrhh_tramites.sql', 'utf8')
const codigo = SQL.replace(/--.*$/gm, '')

function tabla(nombre: string): string {
  const m = codigo.match(new RegExp(`create table if not exists ${nombre} \\(([\\s\\S]*?)\\r?\\n\\);`))
  expect(m, `no se encontró la tabla ${nombre}`).not.toBeNull()
  return m![1]!
}

function funcion(nombre: string): string {
  const m = codigo.match(new RegExp(`create or replace function ${nombre}\\(([\\s\\S]*?)\\$\\$;`))
  expect(m, `no se encontró la función ${nombre}`).not.toBeNull()
  return m![1]!
}

const NUEVAS = ['rrhh_tramite_plantillas', 'rrhh_tramites', 'rrhh_tramite_numeracion']

describe('la migración de Trámites', () => {
  it('es una sola transacción', () => {
    expect(codigo.trim().startsWith('begin;')).toBe(true)
    expect(codigo.trim().endsWith('commit;')).toBe(true)
  })

  it('las tres tablas nuevas tienen RLS y solo service_role tiene permisos', () => {
    for (const t of NUEVAS) {
      expect(codigo, t).toContain(`alter table ${t} enable row level security;`)
      expect(codigo, t).toContain(`revoke all on ${t} from anon, authenticated;`)
      expect(codigo, t).toContain(`grant select, insert, update, delete on ${t} to service_role;`)
    }
    expect(codigo).not.toMatch(/grant [^;]* to (anon|authenticated|public)/)
  })

  it('rrhh_tramites tiene las columnas del spec, con la empresa obligatoria', () => {
    const t = tabla('rrhh_tramites')
    for (const c of [
      'empresa_id', 'employee_id', 'tipo', 'estado', 'asunto', 'descripcion', 'datos', 'solicitante_email',
      'resuelto_por_email', 'resolucion', 'resuelto_el', 'documento_id', 'ausencia_id', 'numero',
      'created_at', 'updated_at',
    ]) expect(t, c).toMatch(new RegExp(`^\\s+${c}\\s`, 'm'))
    expect(t).toMatch(/empresa_id\s+uuid not null references rrhh_empresas\(id\)/)
    expect(t).toContain("'constancia_sin_sueldo', 'constancia_con_sueldo', 'libre', 'permiso_especial'")
    expect(t).toContain("'pendiente', 'aprobada', 'rechazada', 'cancelada'")
  })

  it('datos acotados, resolución completa y rechazo con motivo', () => {
    const t = tabla('rrhh_tramites')
    expect(t).toMatch(/constraint rrhh_tramites_datos_acotados check \(\s*jsonb_typeof\(datos\) = 'object' and octet_length\(datos::text\) <= 65536/)
    expect(t).toMatch(/constraint rrhh_tramites_resolucion_completa check/)
    expect(t).toMatch(/constraint rrhh_tramites_rechazo_con_motivo check \(estado <> 'rechazada' or btrim\(resolucion\) <> ''\)/)
  })

  it('nunca una constancia aprobada sin documento ni un permiso aprobado sin ausencia', () => {
    const t = tabla('rrhh_tramites')
    expect(t).toMatch(/constraint rrhh_tramites_constancia_con_documento check/)
    expect(t).toMatch(/documento_id is not null and numero is not null/)
    expect(t).toMatch(/constraint rrhh_tramites_permiso_con_ausencia check \(\s*estado <> 'aprobada' or tipo <> 'permiso_especial' or ausencia_id is not null/)
    expect(t).toMatch(/constraint rrhh_tramites_documento check/)
    expect(t).toMatch(/constraint rrhh_tramites_ausencia check/)
  })

  it('el número es único por empresa', () => {
    expect(codigo).toMatch(/create unique index if not exists rrhh_tramites_numero_unico\s+on rrhh_tramites \(empresa_id, numero\) where numero is not null;/)
  })

  it('un resuelto no se reabre y el trámite es de la empresa de la persona (trigger)', () => {
    const f = funcion('rrhh_tramites_reglas')
    expect(f).toContain("raise exception 'Un trámite resuelto no cambia de estado'")
    expect(f).toContain("raise exception 'El trámite tiene que ser de la empresa de la persona'")
    expect(f).toContain("raise exception 'Un trámite nace pendiente'")
    expect(codigo).toMatch(/create trigger rrhh_tramites_reglas before insert or update on rrhh_tramites/)
  })

  it('un trámite resuelto no cambia en NINGUNA columna salvo updated_at', () => {
    const f = funcion('rrhh_tramites_reglas')
    expect(f).toMatch(/if old\.estado <> 'pendiente' then/)
    expect(f).toMatch(/\(to_jsonb\(new\) - 'updated_at'\) is distinct from \(to_jsonb\(old\) - 'updated_at'\)/)
    expect(f).toContain("raise exception 'Un trámite resuelto no se modifica'")
  })

  it('el documento y la ausencia de un trámite son de esa persona, de ese trámite y del tipo esperado', () => {
    const f = funcion('rrhh_tramites_reglas')
    expect(f).toMatch(/d\.employee_id = new\.employee_id and d\.tramite_id = new\.id and d\.tipo = 'constancia'/)
    expect(f).toMatch(/a\.employee_id = new\.employee_id and a\.tramite_id = new\.id\s+and a\.tipo = 'permiso_con_sueldo' and a\.origen = 'directa'/)
    expect(f).toContain("raise exception 'El documento del trámite tiene que ser de la persona y del trámite'")
    expect(f).toContain("raise exception 'La ausencia del trámite tiene que ser de la persona y del trámite'")
  })

  it('documentos y ausencias: tramite_id solo de la misma persona y empresa, y nunca cambia ni se borra', () => {
    for (const [fn, tabla_, msg] of [
      ['rrhh_documentos_tramite_guard', 'rrhh_documentos', 'El trámite de un documento no cambia'],
      ['rrhh_ausencias_tramite_guard', 'rrhh_ausencias', 'El trámite de una ausencia no cambia'],
    ] as const) {
      const f = funcion(fn)
      expect(f, fn).toContain(`raise exception '${msg}'`)
      expect(f, fn).toContain("raise exception 'El trámite tiene que estar pendiente y ser de la misma persona y empresa'")
      expect(f, fn).toMatch(/old\.tramite_id is not null and new\.tramite_id is distinct from old\.tramite_id/)
      expect(codigo, fn).toMatch(new RegExp(`create trigger ${fn} before insert or update on ${tabla_}`))
    }
  })

  it('un trámite no se borra salvo que se esté borrando a la persona', () => {
    const f = funcion('rrhh_tramites_no_borrar')
    expect(f).toMatch(/exists \(select 1 from employees e where e\.id = old\.employee_id\)/)
    expect(f).toContain("raise exception 'Un trámite no se borra: se cancela'")
    expect(codigo).toMatch(/create trigger rrhh_tramites_no_borrar before delete on rrhh_tramites/)
  })

  it('el trámite solo se enlaza mientras está pendiente', () => {
    for (const fn of ['rrhh_documentos_tramite_guard', 'rrhh_ausencias_tramite_guard']) {
      expect(funcion(fn), fn).toMatch(/t\.id = new\.tramite_id and t\.estado = 'pendiente'/)
    }
  })

  it('solicitante_email y created_at no cambian nunca, ni pendiente', () => {
    const f = funcion('rrhh_tramites_reglas')
    expect(f).toMatch(/new\.solicitante_email is distinct from old\.solicitante_email\s+or new\.created_at is distinct from old\.created_at/)
    expect(f).toContain("raise exception 'El solicitante y la fecha de creación de un trámite no cambian'")
  })

  it('lo emitido de un trámite resuelto no se modifica ni se borra, salvo al borrar a la persona', () => {
    const doc = funcion('rrhh_documentos_tramite_guard')
    expect(doc).toMatch(/new\.storage_path is distinct from old\.storage_path[\s\S]*new\.tipo is distinct from old\.tipo[\s\S]*new\.employee_id is distinct from old\.employee_id[\s\S]*new\.nombre_original is distinct from old\.nombre_original[\s\S]*new\.tamano_bytes is distinct from old\.tamano_bytes/)
    expect(doc).toContain("raise exception 'El documento de un trámite resuelto no se modifica'")
    const aus = funcion('rrhh_ausencias_tramite_guard')
    expect(aus).toMatch(/new\.employee_id is distinct from old\.employee_id[\s\S]*new\.fecha is distinct from old\.fecha[\s\S]*new\.tipo is distinct from old\.tipo[\s\S]*new\.origen is distinct from old\.origen/)
    expect(aus).toContain("raise exception 'La ausencia de un trámite resuelto no se modifica'")
    for (const [fn, tabla_, msg] of [
      ['rrhh_documentos_tramite_no_borrar', 'rrhh_documentos', 'El documento de un trámite resuelto no se borra'],
      ['rrhh_ausencias_tramite_no_borrar', 'rrhh_ausencias', 'La ausencia de un trámite resuelto no se borra'],
    ] as const) {
      const f = funcion(fn)
      expect(f, fn).toMatch(/exists \(select 1 from employees e where e\.id = old\.employee_id\)/)
      expect(f, fn).toMatch(/t\.estado <> 'pendiente'/)
      expect(f, fn).toContain(`raise exception '${msg}'`)
      expect(codigo, fn).toMatch(new RegExp(`create trigger ${fn} before delete on ${tabla_}`))
    }
  })

  it('service_role no tiene truncate, trigger ni references sobre las tablas nuevas', () => {
    for (const t of NUEVAS) {
      expect(codigo, t).toContain(`revoke truncate, trigger, references on ${t} from service_role;`)
    }
  })

  it('el encabezado dice lo que la base hace cumplir', () => {
    expect(SQL).toMatch(/mientras el trámite está resuelto/)
    expect(SQL).toMatch(/solo hacia un trámite PENDIENTE/)
  })

  it('todas las funciones de trigger fijan el search_path y ninguna es security definer', () => {
    const fns = codigo.match(/create or replace function [\s\S]*?\$\$;/g) ?? []
    expect(fns).toHaveLength(9)
    for (const f of fns) {
      expect(f).toContain('set search_path = public')
      expect(f).not.toMatch(/security definer/)
    }
  })

  it('el encabezado documenta el cambio de empresa y los huecos de numeración', () => {
    expect(SQL).toMatch(/cambia de empresa/)
    expect(SQL).toMatch(/nunca se reutiliza/)
  })

  it('la numeración usa insert … on conflict do update … returning, con el año de Honduras', () => {
    const f = funcion('rrhh_tramite_siguiente_numero')
    expect(f).toMatch(/on conflict \(empresa_id, anio\) do update set ultimo = n\.ultimo \+ 1/)
    expect(f).toMatch(/returning n\.ultimo into v_numero/)
    expect(f).toContain("(now() at time zone 'America/Tegucigalpa')")
    expect(f).not.toMatch(/current_date/)
    // lpad recorta: pasado 9999 tiene que seguir creciendo, no volver a "1000".
    expect(f).toMatch(/case when v_numero < 10000 then lpad\(v_numero::text, 4, '0'\) else v_numero::text end/)
  })

  it('las dos funciones no se pueden llamar con la clave anon ni la de un usuario', () => {
    for (const firma of ['rrhh_tramite_siguiente_numero(uuid)', 'rrhh_tramite_plantilla_activar(uuid)']) {
      expect(codigo).toContain(`revoke all on function ${firma} from public, anon, authenticated;`)
      expect(codigo).toContain(`grant execute on function ${firma} to service_role;`)
    }
  })

  it('una sola plantilla activa por modelo, y las plantillas no se editan', () => {
    expect(codigo).toMatch(/create unique index if not exists rrhh_tramite_plantillas_una_activa\s+on rrhh_tramite_plantillas \(modelo\) where activa;/)
    expect(funcion('rrhh_tramite_plantillas_inmutable')).toContain("raise exception 'Una plantilla no se edita: crea una versión nueva'")
  })

  it('el comentario tiene un solo dueño entre tres', () => {
    expect(codigo).toContain('alter table rrhh_comentarios drop constraint if exists rrhh_comentarios_un_solo_dueno;')
    expect(codigo).toMatch(/\(solicitud_id is not null\)::int \+ \(incapacidad_id is not null\)::int \+ \(tramite_id is not null\)::int = 1/)
  })

  it('documentos y ausencias saben de qué trámite salieron', () => {
    expect(codigo).toMatch(/alter table rrhh_documentos\s+add column if not exists tramite_id uuid references rrhh_tramites\(id\);/)
    expect(codigo).toMatch(/alter table rrhh_ausencias\s+add column if not exists tramite_id uuid references rrhh_tramites\(id\);/)
  })

  it('las políticas de permiso especial se siembran SIN valor y sin pisar lo cargado', () => {
    const m = codigo.match(/insert into rrhh_politicas \(clave, valor, unidad, etiqueta, descripcion\) values([\s\S]*?)on conflict \(clave\) do nothing;/)
    expect(m).not.toBeNull()
    const filas = m![1]!.match(/\('permiso_especial\.[a-z_]+\.dias', null,/g)
    expect(filas).toHaveLength(3)
  })

  it('no toca employees', () => {
    expect(codigo).not.toMatch(/alter table (only )?employees/)
  })
})
