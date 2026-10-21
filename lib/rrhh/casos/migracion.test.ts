import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { TABLAS_CON_EMPRESA } from '@/lib/empresas/tablas'

/**
 * La migración de Casos, leída como texto (además se prueba en Docker, Task 2).
 *
 * El anonimato de un reporte no lo sostiene ningún tipo de TypeScript: lo sostiene el esquema. Una
 * columna con hora, un id secuencial o una FK a `employees` agregados en una migración futura
 * permitirían ligar un reporte anónimo con quien lo hizo sin tocar una línea de código. Por eso se
 * fija acá, contra el SQL.
 *
 * Se quitan los comentarios `--` antes de buscar (el encabezado explica justamente lo que NO hay).
 * Ninguna búsqueda depende del fin de línea: los helpers toleran CRLF.
 */
const SQL = readFileSync('supabase/migrations/20261022000000_rrhh_casos.sql', 'utf8')
const VERIFICADOR = readFileSync('supabase/migrations/verificar-20261022-casos.sql', 'utf8')
const codigo = SQL.replace(/--.*$/gm, '')

/** El cuerpo de un `create table if not exists <nombre> (...)`, hasta el `);` al inicio de línea. */
function tabla(nombre: string): string {
  const m = codigo.match(new RegExp(`create table if not exists ${nombre} \\(([\\s\\S]*?)\\r?\\n\\);`))
  expect(m, `no se encontró la tabla ${nombre}`).not.toBeNull()
  return m![1]!
}

/** El cuerpo de una función, de su `create or replace` al `$$;` que la cierra. */
function funcion(nombre: string): string {
  const m = codigo.match(new RegExp(`create or replace function ${nombre}\\(([\\s\\S]*?)\\$\\$;`))
  expect(m, `no se encontró la función ${nombre}`).not.toBeNull()
  return m![1]!
}

const DEL_REPORTANTE = [
  'rrhh_casos', 'rrhh_caso_involucrados', 'rrhh_caso_designados', 'rrhh_caso_mensajes', 'rrhh_caso_documentos',
]

/** Las nueve tablas y lo que service_role puede hacer en cada una (Ruling 3: nada se borra). */
const PERMISOS: Record<string, string> = {
  rrhh_casos: 'select, insert, update',
  rrhh_caso_involucrados: 'select, insert',
  rrhh_caso_designados: 'select, insert, update',
  rrhh_caso_mensajes: 'select, insert',
  rrhh_caso_documentos: 'select, insert',
  rrhh_caso_accesos: 'select, insert',
  rrhh_caso_receptores: 'select, insert, delete',
  rrhh_caso_receptores_cambios: 'select, insert',
  rrhh_caso_intentos: 'select, insert, update, delete',
}
const TABLAS = Object.keys(PERMISOS)

const FIRMAS = [
  'rrhh_casos_crear(uuid, text, text, date, uuid, text, jsonb)',
  'rrhh_casos_mensaje(uuid, text, text, uuid)',
  'rrhh_casos_tomar_avisos()',
  'rrhh_caso_intento_fallido(text)',
  'rrhh_casos_por_codigo(text)',
  'rrhh_caso_mensajes_para_reportante(uuid)',
  'rrhh_caso_documentos_registrados(text[])',
  'rrhh_fichas_de_empresa(uuid[], uuid)',
]

describe('la migración de Casos', () => {
  it('las cinco tablas que tocan al reportante no tienen columnas con hora', () => {
    for (const t of DEL_REPORTANTE)
      expect(tabla(t), t).not.toMatch(
        /\btimestamp(tz)?\b|\bnow\(\)|current_timestamp|clock_timestamp|statement_timestamp|localtimestamp|localtime|current_time|current_date|uuid_generate_v1|uuidv7/i,
      )
  })

  it('el id de las ocho tablas con id es un uuid aleatorio (v4)', () => {
    for (const t of TABLAS.filter((t) => t !== 'rrhh_caso_intentos'))
      expect(tabla(t), t).toMatch(/^\s*id uuid primary key default gen_random_uuid\(\),/)
  })

  it('la migración no crea otros triggers ni reglas', () => {
    expect([...codigo.matchAll(/create\s+(or\s+replace\s+)?(constraint\s+)?trigger\b/gi)]).toHaveLength(2)
    expect(codigo).not.toMatch(/create\s+(or\s+replace\s+)?rule\b/i)
    expect(codigo).not.toMatch(/create\s+(or\s+replace\s+)?(materialized\s+)?view\b/i)
    expect(codigo).not.toMatch(/publication/i)
  })

  it('un documento de quien reporta no lleva autor, uno de RRHH sí', () => {
    expect(codigo).toContain(
      "rrhh_caso_documentos_autor check ((subido_por = 'quien_reporta') = (autor_employee_id is null))",
    )
  })

  it('una designación quitada lleva el día y el correo, o ninguno', () => {
    expect(codigo).toContain(
      'rrhh_caso_designados_quitado_completo check ((quitado_dia is null) = (quitado_por_email is null))',
    )
  })

  it('ninguna sentencia agrega hora a las tablas del reportante, y sus días por defecto son de Honduras', () => {
    const sentencias = codigo.split(';').filter((s) =>
      DEL_REPORTANTE.some((t) => new RegExp(`alter table\\s+(if exists\\s+)?(only\\s+)?${t}\\s`, 'i').test(s)),
    )
    expect(sentencias.length).toBeGreaterThan(0)
    // `at time zone` es la conversión al día de Honduras, no una columna con hora.
    for (const s of sentencias) expect(s).not.toMatch(/\btimestamp(tz)?\b|\btime\b(?! zone)|add column/i)
    for (const [t, c] of [
      ['rrhh_casos', 'creado_dia'], ['rrhh_casos', 'actualizado_dia'], ['rrhh_caso_designados', 'designado_dia'],
      ['rrhh_caso_mensajes', 'creado_dia'], ['rrhh_caso_documentos', 'creado_dia'],
    ]) {
      expect(codigo, `${t}.${c}`).toMatch(new RegExp(
        `alter table ${t} alter column ${c} set default \\(now\\(\\) at time zone 'America/Tegucigalpa'\\)::date;`,
      ))
    }
    expect(codigo).not.toMatch(/current_date/i)
  })

  it('ningún id es secuencial: ni serial ni identity ni sequence', () => {
    expect(codigo).not.toMatch(/\b(big)?serial\b|generated\s+(always|by default)\s+as\s+identity|create\s+sequence/i)
    expect(codigo).not.toMatch(/nextval/i)
  })

  it('ninguna tabla del caso referencia a employees', () => {
    expect(codigo).not.toMatch(/references\s+(public\.)?employees\b/i)
  })

  it('las hijas apuntan a rrhh_casos sin cascada', () => {
    for (const t of ['rrhh_caso_involucrados', 'rrhh_caso_designados', 'rrhh_caso_mensajes', 'rrhh_caso_documentos', 'rrhh_caso_accesos'])
      expect(tabla(t), t).toMatch(/caso_id\s+uuid not null references rrhh_casos\(id\) on delete restrict/)
    expect(codigo).not.toMatch(/on delete cascade/i)
  })

  it('un caso es con nombre o con código, nunca los dos ni ninguno', () => {
    expect(codigo).toMatch(/rrhh_casos_nombre_o_codigo\s+check\s*\(\s*\(reportado_por_employee_id is null\)\s*<>\s*\(codigo_hash is null\)\s*\)/i)
  })

  it('el código se guarda solo como hash sha256 y es único', () => {
    expect(codigo).toMatch(/rrhh_casos_codigo_hash_forma\s+check\s*\(\s*codigo_hash ~ '\^\[0-9a-f\]\{64\}\$'\s*\)/)
    expect(codigo).toMatch(/create unique index rrhh_casos_codigo_hash_unico\s+on rrhh_casos \(codigo_hash\);/)
  })

  it('el adjunto se guarda como casos/<uuid v4>, sin nombre ni extensión', () => {
    expect(codigo).toContain(
      "rrhh_caso_documentos_path check (storage_path ~ '^casos/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')",
    )
  })

  it('los checks y los índices se recrean siempre', () => {
    for (const [, nombre] of codigo.matchAll(/add constraint (\w+)/g))
      expect(codigo, nombre).toContain(`drop constraint if exists ${nombre};`)
    for (const [, nombre] of codigo.matchAll(/create unique index (\w+)/g))
      expect(codigo, nombre).toContain(`drop index if exists ${nombre};`)
    expect(codigo).not.toMatch(/create (unique )?index if not exists/i)
  })

  it('service_role no tiene delete en las tablas del caso', () => {
    for (const [, privs, t] of codigo.matchAll(/grant ([^;]*) on (rrhh_caso\w*) to service_role/gi))
      if (!['rrhh_caso_receptores', 'rrhh_caso_intentos'].includes(t!)) expect(privs, t).not.toMatch(/delete/i)
  })

  it('ni anon ni authenticated reciben nada y las nueve tablas tienen RLS', () => {
    for (const t of TABLAS) {
      expect(codigo, t).toContain(`alter table ${t} enable row level security;`)
      expect(codigo, t).toContain(`revoke all on ${t} from anon, authenticated;`)
      // Los permisos por defecto de Supabase dan TODO a service_role: sin este revoke, el grant no quita nada.
      expect(codigo, t).toContain(`revoke all on ${t} from service_role;`)
      expect(codigo, t).toContain(`grant ${PERMISOS[t]} on ${t} to service_role;`)
    }
    expect(codigo).not.toMatch(/grant[^;]*\bto\b[^;]*\b(anon|authenticated|public)\b/i)
    expect(codigo).not.toMatch(/create policy/i)
  })

  it('las ocho funciones y los dos triggers son security invoker con search_path fijo', () => {
    const cabeceras = [...codigo.matchAll(/create or replace function([\s\S]*?)as \$\$/gi)].map((m) => m[1]!)
    expect(cabeceras).toHaveLength(10)
    for (const c of cabeceras) {
      expect(c).toMatch(/\bsecurity invoker\b/i)
      expect(c).toMatch(/\bset search_path = public\b/i)
    }
    expect(codigo).not.toMatch(/security definer/i)
    for (const f of FIRMAS) {
      expect(codigo, f).toContain(`revoke all on function ${f} from public, anon, authenticated;`)
      expect(codigo, f).toContain(`grant execute on function ${f} to service_role;`)
    }
    for (const t of ['rrhh_casos_reglas on rrhh_casos', 'rrhh_caso_designados_reglas on rrhh_caso_designados'])
      expect(codigo, t).toContain(`drop trigger if exists ${t};`)
  })

  it('el reporte no se reescribe y el estado solo avanza', () => {
    const f = funcion('rrhh_casos_reglas')
    for (const c of ['id', 'empresa_id', 'tipo', 'descripcion', 'fecha_hechos', 'reportado_por_employee_id', 'codigo_hash', 'creado_dia'])
      expect(f, c).toContain(`new.${c} is distinct from old.${c}`)
    expect(f).toContain("old.estado = 'nuevo' and new.estado = 'en_atencion'")
    expect(f).toContain("old.estado = 'en_atencion' and new.estado = 'resuelto'")
    expect(f).toContain("old.estado = 'resuelto' and new.estado = 'archivado'")
  })

  it('un designado solo se quita, y una sola vez', () => {
    const f = funcion('rrhh_caso_designados_reglas')
    for (const c of ['id', 'caso_id', 'employee_id', 'designado_por_email', 'designado_dia'])
      expect(f, c).toContain(`new.${c} is distinct from old.${c}`)
    expect(f).toContain('old.quitado_dia is not null')
  })

  it('crear inserta el caso y sus involucrados con aviso pendiente, y rechaza involucrados mal formados', () => {
    const f = funcion('rrhh_casos_crear')
    expect(f).toMatch(/jsonb_typeof\(p_involucrados\) <> 'array'/)
    expect(f).toMatch(/insert into rrhh_casos \(/)
    expect(f).toMatch(/insert into rrhh_caso_involucrados \(/)
    expect(f).toContain('v_hoy, v_hoy, true)')
    expect(f).toMatch(/raise exception/)
  })

  it('el mensaje se numera por caso con el caso bloqueado', () => {
    expect(funcion('rrhh_casos_mensaje')).toMatch(/for update/i)
    expect(funcion('rrhh_casos_mensaje')).toMatch(/max\(n\)/i)
    expect(funcion('rrhh_casos_mensaje')).toContain("v_estado in ('resuelto', 'archivado')")
    expect(funcion('rrhh_casos_mensaje')).toContain("when p_tipo = 'de_quien_reporta' then true")
  })

  it('tomar los avisos los apaga y los devuelve en la misma sentencia', () => {
    expect(funcion('rrhh_casos_tomar_avisos')).toMatch(/update rrhh_casos c\s+set aviso_pendiente = false[\s\S]*returning c\.id, c\.empresa_id/)
  })

  it('el intento fallido borra los días anteriores y suma al de hoy', () => {
    const f = funcion('rrhh_caso_intento_fallido')
    expect(f).toContain('delete from rrhh_caso_intentos where dia < v_hoy')
    expect(f).toMatch(/on conflict \(clave\) do update/)
  })

  // I2: un GET de PostgREST deja sus filtros en la URL, y la URL queda en los registros de Supabase
  // junto a las lecturas de la sesión. Lo que liga a quien reporta con su caso va por rpc (POST).
  it('el caso por hash: solo anónimos, sin descripción ni resolución', () => {
    const f = funcion('rrhh_casos_por_codigo')
    expect(f).toMatch(/returns table \(id uuid, empresa_id uuid, tipo text, estado text, creado_dia date,\s+reportado_por_employee_id uuid, codigo_hash text\)/)
    expect(f).toContain('c.codigo_hash = p_hash')
    expect(f).toContain('c.reportado_por_employee_id is null')
    expect(f).not.toMatch(/descripcion|resolucion|aviso_pendiente/)
  })

  it('los mensajes para quien reporta: solo los dos tipos con él, en orden de n y sin autor', () => {
    const f = funcion('rrhh_caso_mensajes_para_reportante')
    expect(f).toMatch(/returns table \(caso_id uuid, n integer, tipo text, texto text, creado_dia date\)/)
    expect(f).toContain('m.caso_id = p_caso')
    expect(f).toContain("m.tipo in ('a_quien_reporta', 'de_quien_reporta')")
    expect(f).toContain('order by m.n')
    expect(f).not.toMatch(/autor|nota_interna/)
  })

  it('los paths ya registrados: solo el storage_path de los pedidos', () => {
    const f = funcion('rrhh_caso_documentos_registrados')
    expect(f).toMatch(/returns table \(storage_path text\)/)
    expect(f).toContain('d.storage_path = any (p_paths)')
  })

  it('las fichas de una empresa: solo id y empresa de los ids pedidos en esa empresa, sin nombre ni correo', () => {
    const f = funcion('rrhh_fichas_de_empresa')
    expect(f).toMatch(/returns table \(id uuid, empresa_id uuid\)/)
    expect(f).toContain('from employees e')
    expect(f).toContain('e.id = any (p_ids)')
    expect(f).toContain('e.empresa_id = p_empresa')
    expect(f).not.toMatch(/first_name|last_name|email|status|rrhh_caso/)
  })

  it('el encabezado dice el límite honesto de I2 (Ruling 20)', () => {
    const encabezado = SQL.split(/\r?\n/).filter((l) => l.startsWith('--')).join('\n')
    for (const s of ['POST', 'storage.objects.created_at', 'lastModified', 'IP'])
      expect(encabezado, s).toContain(s)
  })

  it('las tres tablas con empresa_id son de tenant', () => {
    for (const t of ['rrhh_casos', 'rrhh_caso_receptores', 'rrhh_caso_receptores_cambios'])
      expect(TABLAS_CON_EMPRESA, t).toContain(t)
  })

  it('el verificador mira defaults, triggers extra, reglas, vistas, realtime y FKs fuera de la lista blanca', () => {
    for (const s of [
      'pg_attrdef', "'gen_random_uuid()'", 'uuidv7', 'uuid_generate_v1', 'clock_', 'pg_rewrite',
      'supabase_realtime', 'pg_depend', "to_regclass('public.rrhh_empresas')",
      'rrhh_caso_documentos_autor', 'rrhh_caso_designados_quitado_completo',
      '4[0-9a-f]{3}-[89ab][0-9a-f]{3}-',
    ]) expect(VERIFICADOR, s).toContain(s)
  })

  it('el verificador trae los literales fijados en Docker (Task 2) y una lista blanca de FKs que un NULL no apaga', () => {
    const sinComentarios = VERIFICADOR.replace(/--.*$/gm, '')
    expect(VERIFICADOR).not.toMatch(/md5-pendiente|pendiente de docker/i)
    const md5s = [...sinComentarios.matchAll(/\('public\.rrhh_(?:cas|fichas_)\w+\([^)]*\)', '([^']*)'\)/g)].map((m) => m[1])
    expect(md5s).toHaveLength(10)
    for (const h of md5s) expect(h).toMatch(/^[0-9a-f]{32}$/)
    expect(new Set(md5s).size).toBe(10)
    // `x not in (oid, NULL)` nunca es verdadero: sin el coalesce, una tabla renombrada apaga la lista blanca.
    expect(sinComentarios).toContain(
      "c.confrelid not in (coalesce(to_regclass('public.rrhh_casos'), 0::regclass), coalesce(to_regclass('public.rrhh_empresas'), 0::regclass))",
    )
  })

  it('el verificador cubre los dieciséis chequeos', () => {
    for (let n = 1; n <= 16; n++)
      expect(VERIFICADOR, `falta el chequeo ${n}`).toMatch(new RegExp(`select ${n}(,| as orden)`))
    expect(VERIFICADOR).not.toMatch(/select 17(,| as orden)/)
  })

  it('el verificador conoce las diez funciones por nombre (dependencias, lista, ejecución y cuerpos ajenos)', () => {
    const sinComentarios = VERIFICADOR.replace(/--.*$/gm, '')
    for (const f of ['rrhh_casos_por_codigo', 'rrhh_caso_mensajes_para_reportante', 'rrhh_caso_documentos_registrados'])
      expect(sinComentarios.split(f).length - 1, f).toBeGreaterThanOrEqual(5)
    // Las ocho que se ejecutan por rpc van en las dos listas del chequeo 12 (service_role sí; anon,
    // authenticated y PUBLIC no) y, las que nombran rrhh_caso, en la lista blanca del chequeo 16.
    // rrhh_fichas_de_empresa lee employees y no nombra rrhh_caso: no va en esa lista.
    for (const f of FIRMAS)
      expect(sinComentarios.split(`('public.${f}')`).length - 1, f).toBe(f.startsWith('rrhh_fichas_') ? 2 : 3)
    // El chequeo 10 la cuenta por nombre: un overload suyo, o una versión security definer, da FALLA.
    expect(sinComentarios).toContain("or p.proname = 'rrhh_fichas_de_empresa'")
  })

  it('M1: el verificador cierra la lista de columnas (nombre y tipo) de las nueve tablas', () => {
    const sinComentarios = VERIFICADOR.replace(/--.*$/gm, '')
    const columnas = [...codigo.matchAll(/create table if not exists (\w+) \(([\s\S]*?)\r?\n\);/g)].flatMap(([, t, cuerpo]) =>
      cuerpo!.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
        const [col, tipo] = l.replace(/,$/, '').split(/\s+/)
        return `('${t}', '${col}', '${{ timestamptz: 'timestamp with time zone' }[tipo!] ?? tipo}')`
      }))
    expect(columnas).toHaveLength(58)
    for (const c of columnas) expect(sinComentarios, c).toContain(c)
    expect(sinComentarios).toContain('format_type(a.atttypid, a.atttypmod)')
  })

  it('M1: el verificador busca rrhh_caso en el cuerpo de toda función fuera de las nueve, también las begin atomic', () => {
    const sinComentarios = VERIFICADOR.replace(/--.*$/gm, '')
    expect(sinComentarios).toContain("position('rrhh_caso' in lower(p.prosrc || coalesce(pg_get_function_sqlbody(p.oid), ''))) > 0")
  })
})
