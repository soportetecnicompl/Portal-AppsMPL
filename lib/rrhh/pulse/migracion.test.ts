import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * La migración del Pulse, leída como texto.
 *
 * Lo que hace anónima una respuesta no lo sostiene ningún tipo de TypeScript: lo sostiene el
 * esquema. Una columna `employee_id` o un `created_at` agregados a `rrhh_pulse_respuestas` en una
 * migración futura romperían el anonimato sin tocar una línea de código. Por eso se fija acá, contra
 * el SQL, y además se prueba en Docker (Task 2).
 *
 * Se quitan los comentarios `--` antes de buscar: el encabezado explica justamente que NO hay
 * `employee_id`, y esa frase no puede contar como columna.
 */
const SQL = readFileSync('supabase/migrations/20261012000000_rrhh_pulse.sql', 'utf8')
const sinComentarios = (s: string) => s.replace(/--.*$/gm, '')
const codigo = sinComentarios(SQL)

/** El cuerpo de un `create table if not exists <nombre> (...)`, hasta el `);` al inicio de línea. */
function tabla(nombre: string): string {
  const m = codigo.match(new RegExp(`create table if not exists ${nombre} \\(([\\s\\S]*?)\\r?\\n\\);`))
  expect(m, `no se encontró la tabla ${nombre}`).not.toBeNull()
  return m![1]!
}

/** El cuerpo de la función, de su `create or replace` al `$$;` que la cierra. */
function funcion(): string {
  const m = codigo.match(/create or replace function rrhh_pulse_responder\(([\s\S]*?)\$\$;/)
  expect(m, 'no se encontró rrhh_pulse_responder').not.toBeNull()
  return m![1]!
}

/** El cuerpo de rrhh_pulse_mezclar, de su `create or replace` al `$$;` que la cierra. */
function funcionMezclar(): string {
  const m = codigo.match(/create or replace function rrhh_pulse_mezclar\(([\s\S]*?)\$\$;/)
  expect(m, 'no se encontró rrhh_pulse_mezclar').not.toBeNull()
  return m![1]!
}

/** Un `create trigger` sobre las respuestas (con o sin esquema, con o sin comillas), acotado a su sentencia. */
const TRIGGER_EN_RESPUESTAS =
  /create\s+(or replace\s+)?(constraint\s+)?trigger[^;]*\bon\s+(only\s+)?(public\.)?"?rrhh_pulse_respuestas"?\b/i

const TABLAS = [
  'rrhh_pulse_preguntas', 'rrhh_pulse_rondas', 'rrhh_pulse_ronda_preguntas',
  'rrhh_pulse_participacion', 'rrhh_pulse_respuestas', 'rrhh_pulse_contactos',
]

describe('la migración del Pulse', () => {
  it('las respuestas no guardan quién respondió', () => {
    expect(tabla('rrhh_pulse_respuestas')).not.toMatch(/employee/i)
  })

  it('las respuestas no guardan ni la hora ni el día', () => {
    const t = tabla('rrhh_pulse_respuestas')
    expect(t).not.toMatch(/created_at|updated_at|timestamp|\bhora\b|\btime\b|\bfecha\b|\bdate\b/i)
  })

  it('una instalación de la primera versión pierde la columna fecha de las respuestas', () => {
    expect(codigo).toMatch(/alter table rrhh_pulse_respuestas\s+drop column if exists fecha;/)
  })

  it('ninguna sentencia agrega a las respuestas una columna que identifique o fije la hora', () => {
    const sentencias = codigo.split(';').filter(s => /alter table\s+(if exists\s+)?(only\s+)?rrhh_pulse_respuestas/i.test(s))
    expect(sentencias.length).toBeGreaterThan(0)
    for (const s of sentencias) {
      expect(s).not.toMatch(/add column[\s\S]*(employee|created_at|updated_at|timestamp|\bfecha\b|\bhora\b|\btime|serial|nextval|generated)/i)
    }
  })

  it('el detector de triggers sobre las respuestas atrapa el esquema calificado y los identificadores con comillas', () => {
    for (const s of [
      'create trigger t before insert on rrhh_pulse_respuestas for each row execute function f()',
      'create trigger t before insert on public.rrhh_pulse_respuestas for each row execute function f()',
      'create trigger t before insert on "rrhh_pulse_respuestas" for each row execute function f()',
      'create or replace trigger t after insert on only public."rrhh_pulse_respuestas" execute function f()',
    ]) expect(s, s).toMatch(TRIGGER_EN_RESPUESTAS)
    expect('create trigger t before update on rrhh_pulse_rondas for each row execute function f();\ncreate index i on rrhh_pulse_respuestas (x)')
      .not.toMatch(TRIGGER_EN_RESPUESTAS)
  })

  it('nada crea triggers ni secuencias sobre las respuestas', () => {
    expect(codigo).not.toMatch(TRIGGER_EN_RESPUESTAS)
    expect(codigo).not.toMatch(/create\s+(temp\w*\s+|unlogged\s+)?sequence/i)
    expect(codigo).not.toMatch(/\b(big|small)?serial\b|nextval/i)
  })

  it('el responder lee la ronda con for share y rechaza una ronda ya mezclada', () => {
    const f = funcion()
    expect(f).toMatch(/select \* into v_ronda from rrhh_pulse_rondas where id = p_ronda_id for share;/)
    expect(f).toMatch(/v_ronda\.mezclada_el is not null/)
    expect(f).toMatch(/v_ronda\.mezclada_el is not null[\s\S]*?raise exception 'La encuesta no está abierta'/)
  })

  it('mezclar no acepta un borrador', () => {
    expect(funcionMezclar()).toMatch(/v_ronda\.estado = 'borrador'/)
  })

  it('la participación sí guarda el día, y borrar a una persona no la borra de la tasa', () => {
    const t = tabla('rrhh_pulse_participacion')
    expect(t).toMatch(/fecha\s+date not null/)
    expect(t).toMatch(/references employees\(id\) on delete restrict/)
    expect(t).not.toMatch(/on delete cascade/)
  })

  it('las respuestas guardan el grupo de quien respondió, incluida su jefatura directa', () => {
    const t = tabla('rrhh_pulse_respuestas')
    for (const c of ['empresa_id', 'departamento_id', 'sede', 'jefe_id']) expect(t).toMatch(new RegExp(`\\b${c}\\b`))
  })

  it('escala de 1 a 5 y eNPS de 0 a 10, con un check por tipo', () => {
    const t = tabla('rrhh_pulse_respuestas')
    expect(t).toMatch(/constraint rrhh_pulse_respuestas_valor_por_tipo check/)
    expect(t).toMatch(/tipo = 'escala'\s+and valor between 1 and 5/)
    expect(t).toMatch(/tipo = 'enps'\s+and valor between 0 and 10/)
    expect(t).toMatch(/between 1 and 2000/)
  })

  it('la participación no guarda qué se respondió, y una persona participa una sola vez por ronda', () => {
    const t = tabla('rrhh_pulse_participacion')
    expect(t).not.toMatch(/valor|texto|orden/)
    expect(t).toMatch(/constraint rrhh_pulse_participacion_una_vez primary key \(ronda_id, employee_id\)/)
  })

  it('la solicitud de contacto tiene su propia tabla, con la persona y sin respuestas', () => {
    const t = tabla('rrhh_pulse_contactos')
    expect(t).toMatch(/employee_id/)
    expect(t).not.toMatch(/valor|orden_pregunta/)
  })

  it('las seis tablas tienen RLS y solo service_role tiene permisos, quitando anon y authenticated explícitamente', () => {
    for (const t of TABLAS) {
      expect(codigo, t).toContain(`alter table ${t} enable row level security;`)
      expect(codigo, t).toContain(`revoke all on ${t} from anon, authenticated;`)
      expect(codigo, t).toContain(`grant all on ${t} to service_role;`)
    }
    expect(codigo).not.toMatch(/grant [^;]* to (anon|authenticated)/)
  })

  it('participación, respuestas y contacto se escriben en UNA función, con la participación primero', () => {
    const f = funcion()
    const participacion = f.indexOf('insert into rrhh_pulse_participacion')
    const respuestas = f.indexOf('insert into rrhh_pulse_respuestas')
    const contacto = f.indexOf('insert into rrhh_pulse_contactos')
    expect(participacion).toBeGreaterThan(-1)
    expect(respuestas).toBeGreaterThan(participacion)
    expect(contacto).toBeGreaterThan(respuestas)
  })

  it('las filas de una persona entran en orden aleatorio y sin la persona', () => {
    const f = funcion()
    expect(f).toContain('order by random()')
    const columnas = f.match(/insert into rrhh_pulse_respuestas\s*\(([^)]*)\)/)
    expect(columnas).not.toBeNull()
    expect(columnas![1]).not.toMatch(/employee/)
  })

  it('una segunda vez se rechaza con un mensaje propio', () => {
    expect(funcion()).toMatch(/when unique_violation then\s+raise exception 'Ya respondiste esta encuesta'/)
  })

  it('usa la fecha de Honduras, nunca la del servidor', () => {
    const f = funcion()
    expect(f).toContain("(now() at time zone 'America/Tegucigalpa')::date")
    expect(f).not.toMatch(/current_date/)
  })

  it('la función no se puede llamar con la clave anon ni la de un usuario', () => {
    expect(codigo).toContain('revoke all on function rrhh_pulse_responder(uuid, uuid, jsonb, text) from public, anon, authenticated;')
    expect(codigo).toContain('grant execute on function rrhh_pulse_responder(uuid, uuid, jsonb, text) to service_role;')
  })

  it('las dos funciones fijan el search_path', () => {
    expect(funcion()).toMatch(/set search_path = public/)
    expect(funcionMezclar()).toMatch(/set search_path = public/)
  })

  it('mezclar reescribe solo las respuestas, en otra transacción, mezcladas y con id nuevo', () => {
    const f = funcionMezclar()
    expect(f).toMatch(/with borradas as \(\s*delete from rrhh_pulse_respuestas where ronda_id = p_ronda\s+returning/)
    expect(f).toMatch(/insert into rrhh_pulse_respuestas\s*\(/)
    expect(f).toContain('gen_random_uuid()')
    expect(f).toContain('order by random()')
    // Ni participación ni contactos se tocan: conservan su xmin, y por eso el cruce deja de funcionar.
    expect(f).not.toMatch(/(insert into|update|delete from) rrhh_pulse_(participacion|contactos)/)
    const columnas = f.match(/insert into rrhh_pulse_respuestas\s*\(([^)]*)\)/)
    expect(columnas![1]).not.toMatch(/employee/)
  })

  it('mezclar solo corre con la ronda terminada, con el día de Honduras, y una sola vez', () => {
    const f = funcionMezclar()
    expect(f).toContain("(now() at time zone 'America/Tegucigalpa')::date")
    expect(f).not.toMatch(/current_date/)
    expect(f).toMatch(/estado = 'cerrada'/)
    expect(f).toMatch(/cierra < v_hoy/)
    expect(f).toMatch(/mezclada_el is not null/)
    expect(f).toMatch(/mezclada_el = now\(\)/)
    expect(f).toMatch(/for update/)
  })

  it('mezclada_el existe en las rondas nuevas y en las ya instaladas', () => {
    expect(tabla('rrhh_pulse_rondas')).toMatch(/mezclada_el\s+timestamptz/)
    expect(codigo).toMatch(/alter table rrhh_pulse_rondas\s+add column if not exists mezclada_el timestamptz;/)
  })

  it('el corte de la ronda es departamento o sede, por defecto departamento, en instalaciones nuevas y viejas', () => {
    expect(tabla('rrhh_pulse_rondas')).toMatch(/corte\s+text not null default 'departamento'/)
    expect(codigo).toMatch(/alter table rrhh_pulse_rondas\s+add column if not exists corte text not null default 'departamento';/)
    expect(codigo).toMatch(/drop constraint if exists rrhh_pulse_rondas_corte_check;/)
    expect(codigo).toMatch(/add constraint rrhh_pulse_rondas_corte_check\s+check \(corte in \('departamento', 'sede'\)\);/)
  })

  it('el corte no cambia una vez que la ronda sale de borrador (trigger idempotente)', () => {
    expect(codigo).toMatch(/create or replace function rrhh_pulse_rondas_corte_fijo\(\)/)
    expect(codigo).toMatch(/new\.corte <> old\.corte and old\.estado <> 'borrador'/)
    // Sin volver a borrador: si no, el corte se podría cambiar en el borrador y republicar.
    expect(codigo).toMatch(/old\.estado <> 'borrador' and new\.estado = 'borrador'/)
    expect(codigo).toMatch(/raise exception 'Una encuesta publicada no vuelve a borrador'/)
    expect(codigo).toMatch(/drop trigger if exists rrhh_pulse_rondas_corte_fijo on rrhh_pulse_rondas;/)
    expect(codigo).toMatch(/create trigger rrhh_pulse_rondas_corte_fijo\s+before update on rrhh_pulse_rondas/)
  })

  it('mezclar no se puede llamar con la clave anon ni la de un usuario', () => {
    expect(codigo).toContain('revoke all on function rrhh_pulse_mezclar(uuid) from public, anon, authenticated;')
    expect(codigo).toContain('grant execute on function rrhh_pulse_mezclar(uuid) to service_role;')
  })

  it('el SQL documenta el riesgo residual de la mezcla', () => {
    expect(SQL).toMatch(/VACUUM/)
    expect(SQL).toMatch(/PITR/)
    expect(SQL).toMatch(/vacuum full rrhh_pulse_respuestas/i)
    expect(SQL).toMatch(/una ronda mezclada es definitiva/i)
    expect(SQL).toMatch(/dos niveles de las mismas respuestas permitiría restar un nivel del otro/i)
  })

  it('no toca employees ni ninguna tabla existente', () => {
    expect(codigo).not.toMatch(/alter table (only )?employees/)
    expect(codigo).not.toMatch(/alter table (?!rrhh_pulse_)/)
  })
})
