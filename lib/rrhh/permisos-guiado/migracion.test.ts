import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { TABLAS_CON_EMPRESA } from '@/lib/empresas/tablas'

/**
 * La migración de los permisos guiados, leída como texto (además se prueba en Docker Postgres). Lo que
 * impide horas en unas vacaciones, un sueldo inventado o una etapa desconocida no lo sostiene
 * TypeScript: lo sostiene el esquema. Los comentarios `--` se quitan antes de buscar y ninguna
 * búsqueda depende del fin de línea (CRLF o LF).
 */
const SQL = readFileSync('supabase/migrations/20261023000000_rrhh_permisos_guiado.sql', 'utf8')
const VERIFICADOR = readFileSync('supabase/migrations/verificar-20261023-permisos.sql', 'utf8')
const codigo = SQL.replace(/--.*$/gm, '')

/** Los valores de un CHECK `<columna> in (...)` con nombre, recreado con drop + add. */
function valoresDelCheck(tabla: string, nombre: string, columna: string): string[] {
  expect(codigo, `${nombre} no se borra antes de recrearse`).toContain(
    `alter table ${tabla} drop constraint if exists ${nombre};`,
  )
  const m = codigo.match(
    new RegExp(`alter table ${tabla} add constraint ${nombre} check \\(\\s*${columna} in \\(([^)]*)\\)\\s*\\);`),
  )
  expect(m, `no se encontró el CHECK ${nombre}`).not.toBeNull()
  return [...m![1]!.matchAll(/'([^']+)'/g)].map((x) => x[1]!).sort()
}

/** El texto de un CHECK con nombre, hasta el `);` que lo cierra. */
function check(tabla: string, nombre: string): string {
  expect(codigo, `${nombre} no se borra antes de recrearse`).toContain(
    `alter table ${tabla} drop constraint if exists ${nombre};`,
  )
  const m = codigo.match(new RegExp(`alter table ${tabla} add constraint ${nombre} check \\(([\\s\\S]*?)\\);`))
  expect(m, `no se encontró el CHECK ${nombre}`).not.toBeNull()
  return m![1]!.replace(/\s+/g, ' ')
}

function tabla(nombre: string): string {
  const m = codigo.match(new RegExp(`create table if not exists ${nombre} \\(([\\s\\S]*?)\\r?\\n\\);`))
  expect(m, `no se encontró la tabla ${nombre}`).not.toBeNull()
  return m![1]!
}

const NUEVAS = ['rrhh_eventos_calendario', 'google_calendarios'] as const

describe('la migración de los permisos guiados', () => {
  it('es una sola transacción', () => {
    expect(codigo.trim().startsWith('begin;')).toBe(true)
    expect(codigo.trim().endsWith('commit;')).toBe(true)
  })

  it('rrhh_solicitudes suma diligencia_personal y salida_trabajo sin perder los tipos de siempre', () => {
    expect(valoresDelCheck('rrhh_solicitudes', 'rrhh_solicitudes_tipo_check', 'tipo')).toEqual(
      ['diligencia_personal', 'home_office', 'permiso_con_sueldo', 'permiso_sin_sueldo', 'salida_trabajo', 'vacaciones'],
    )
  })

  it('rrhh_solicitudes suma los estados pendiente_rrhh y registrada sin perder los de siempre', () => {
    expect(valoresDelCheck('rrhh_solicitudes', 'rrhh_solicitudes_estado_check', 'estado')).toEqual(
      ['aprobada', 'borrador', 'cancelada', 'pendiente', 'pendiente_rrhh', 'rechazada', 'registrada'],
    )
  })

  it('rrhh_ausencias suma los dos tipos por horas sin perder los de siempre', () => {
    expect(valoresDelCheck('rrhh_ausencias', 'rrhh_ausencias_tipo_check', 'tipo')).toEqual([
      'diligencia_personal', 'falta_injustificada', 'home_office', 'incapacidad', 'permiso_con_sueldo',
      'permiso_sin_sueldo', 'salida_trabajo', 'vacaciones',
    ])
  })

  it('las columnas nuevas de rrhh_solicitudes y rrhh_ausencias, con su tipo', () => {
    for (const c of [
      'hora_desde time', 'hora_hasta time', 'destino text', 'sueldo_propuesto text', 'sueldo_confirmado text',
      'jefe_aprobo_email text', 'jefe_resolvio_el timestamptz',
    ]) {
      expect(codigo, c).toMatch(new RegExp(`alter table rrhh_solicitudes add column if not exists ${c};`))
    }
    for (const c of ['hora_desde time', 'hora_hasta time']) {
      expect(codigo, c).toMatch(new RegExp(`alter table rrhh_ausencias add column if not exists ${c};`))
    }
  })

  it('flujo nace en 1 para todo lo ya cargado, y una re-corrida repara el default y el NOT NULL', () => {
    expect(codigo).toContain('alter table rrhh_solicitudes add column if not exists flujo smallint not null default 1;')
    expect(codigo).toContain('alter table rrhh_solicitudes alter column flujo set default 1;')
    expect(codigo).toContain('alter table rrhh_solicitudes alter column flujo set not null;')
    expect(check('rrhh_solicitudes', 'rrhh_solicitudes_flujo_check')).toBe(' flujo in (1, 2) ')
    // Ningún update reescribe el flujo de lo ya cargado.
    expect(codigo).not.toMatch(/update rrhh_solicitudes/i)
  })

  it('el sueldo propuesto y el confirmado solo pueden ser con_sueldo o sin_sueldo', () => {
    for (const col of ['sueldo_propuesto', 'sueldo_confirmado']) {
      expect(valoresDelCheck('rrhh_solicitudes', `rrhh_solicitudes_${col}_check`, col)).toEqual(['con_sueldo', 'sin_sueldo'])
    }
  })

  it('las horas solo en los tipos por horas, fin después del inicio y un solo día', () => {
    const c = check('rrhh_solicitudes', 'rrhh_solicitudes_por_horas')
    expect(c).toContain(
      "(tipo in ('diligencia_personal', 'salida_trabajo') and hora_desde is not null and hora_hasta is not null and hora_hasta > hora_desde and hasta = desde)",
    )
    expect(c).toContain(
      "(tipo not in ('diligencia_personal', 'salida_trabajo') and hora_desde is null and hora_hasta is null)",
    )
    const a = check('rrhh_ausencias', 'rrhh_ausencias_por_horas')
    expect(a).toContain(
      "(tipo in ('diligencia_personal', 'salida_trabajo') and hora_desde is not null and hora_hasta is not null and hora_hasta > hora_desde)",
    )
    expect(a).toContain(
      "(tipo not in ('diligencia_personal', 'salida_trabajo') and hora_desde is null and hora_hasta is null)",
    )
  })

  it('rrhh_ausencias: índice único de 4 columnas nulls not distinct, recreado siempre, y el unique de 3 se conserva', () => {
    expect(codigo).toContain('drop index if exists rrhh_ausencias_una_por_dia_y_hora;')
    expect(codigo).toMatch(
      /create unique index rrhh_ausencias_una_por_dia_y_hora\s+on rrhh_ausencias \(employee_id, fecha, tipo, hora_desde\) nulls not distinct;/,
    )
    // La quita del unique de 3 columnas es de la Task 5, cuando el código ya usa las 4.
    expect(codigo).not.toMatch(/drop constraint if exists rrhh_ausencias_employee_id_fecha_tipo_key/)
    expect(codigo).not.toMatch(/rrhh_ausencias_employee_id_fecha_tipo_key/)
  })

  it('ningún upsert de rrhh_ausencias usa el onConflict de 3 columnas', () => {
    for (const ruta of ['lib/rrhh/solicitudes-actions.ts', 'lib/rrhh/incapacidades-actions.ts']) {
      const fuente = readFileSync(ruta, 'utf8')
      expect(fuente, ruta).not.toContain("onConflict: 'employee_id,fecha,tipo'")
      expect(fuente, ruta).toContain("onConflict: 'employee_id,fecha,tipo,hora_desde'")
    }
    // Las tres escrituras de ausencias de solicitudes-actions (aprobar, registrar directo, editar)
    // comparten UNA constante con la clave de 4 columnas: se cuenta definirla una vez y usarla tres.
    const fuente = readFileSync('lib/rrhh/solicitudes-actions.ts', 'utf8')
    expect(fuente.split("onConflict: 'employee_id,fecha,tipo,hora_desde'").length - 1).toBe(1)
    expect(fuente.split('AUSENCIA_CONFLICTO,').length - 1).toBe(3)
  })

  it('el destino solo en una salida por trabajo', () => {
    expect(check('rrhh_solicitudes', 'rrhh_solicitudes_destino')).toBe(" destino is null or tipo = 'salida_trabajo' ")
  })

  it('rrhh_eventos_calendario: columnas, empresa obligatoria, estados y un evento por destino', () => {
    const t = tabla('rrhh_eventos_calendario')
    expect(t).toMatch(/^\s+id\s+uuid primary key default gen_random_uuid\(\),\r?$/m)
    expect(t).toMatch(/^\s+solicitud_id\s+uuid not null references rrhh_solicitudes\(id\) on delete cascade,\r?$/m)
    expect(t).toMatch(/^\s+empresa_id\s+uuid not null references rrhh_empresas\(id\),\r?$/m)
    expect(t).toMatch(/^\s+destino\s+text not null check \(destino in \('personal', 'compartido'\)\),\r?$/m)
    expect(t).toMatch(/^\s+google_event_id\s+text,\r?$/m)
    expect(t).toMatch(/^\s+calendar_id\s+text,\r?$/m)
    expect(t).toMatch(
      /^\s+estado\s+text not null default 'pendiente'\s+check \(estado in \('pendiente', 'creado', 'borrar', 'borrado', 'error'\)\),\r?$/m,
    )
    expect(t).toMatch(/^\s+intentos\s+integer not null default 0 check \(intentos >= 0\),\r?$/m)
    expect(t).toMatch(/^\s+ultimo_error\s+text check \(char_length\(ultimo_error\) <= 500\),\r?$/m)
    expect(t).toMatch(/^\s+creado_el\s+timestamptz not null default now\(\),\r?$/m)
    expect(t).toMatch(/^\s+actualizado_el\s+timestamptz not null default now\(\),\r?$/m)
    expect(t).toMatch(/constraint rrhh_eventos_calendario_uno_por_destino unique \(solicitud_id, destino\)/)
  })

  it('google_calendarios: un calendario por empresa, activo por defecto', () => {
    const t = tabla('google_calendarios')
    expect(t).toMatch(/^\s+empresa_id\s+uuid primary key references rrhh_empresas\(id\),\r?$/m)
    expect(t).toMatch(/^\s+calendar_id\s+text not null check \(btrim\(calendar_id\) <> ''\),\r?$/m)
    expect(t).toMatch(/^\s+activo\s+boolean not null default true\r?$/m)
  })

  it('las dos tablas nuevas: RLS sin políticas y solo service_role, sin truncate, trigger ni references', () => {
    for (const t of NUEVAS) {
      expect(codigo, t).toContain(`alter table ${t} enable row level security;`)
      expect(codigo, t).toContain(`revoke all on ${t} from anon, authenticated;`)
      expect(codigo, t).toContain(`grant select, insert, update, delete on ${t} to service_role;`)
      expect(codigo, t).toContain(`revoke truncate, trigger, references on ${t} from service_role;`)
    }
    expect(codigo).not.toMatch(/create policy/i)
    expect(codigo).not.toMatch(/grant[^;]*\bto\b[^;]*\b(anon|authenticated|public)\b/i)
  })

  it('las dos tablas nuevas son de tenant', () => {
    for (const t of NUEVAS) expect(TABLAS_CON_EMPRESA, t).toContain(t)
  })

  it('el CHECK de rrhh_notificaciones se recrea con sus nueve tipos, caso_novedad (de la migración de casos) incluido', () => {
    // 20261022 (casos, PR #108) agrega `caso_novedad` al mismo CHECK y corre ANTES: si este no lo
    // incluyera, la campana de casos dejaría de guardar avisos. La lista es la de ESTA migración: las
    // posteriores suman tipos, y que la última coincida con TIPOS_NOTIFICACION lo mira
    // lib/rrhh/migracion-notificaciones.test.ts.
    expect(valoresDelCheck('rrhh_notificaciones', 'rrhh_notificaciones_tipo_check', 'tipo')).toEqual(
      ['caso_novedad', 'incapacidad_nueva', 'incapacidad_resuelta', 'salida_registrada', 'solicitud_nueva',
        'solicitud_paso_rrhh', 'solicitud_resuelta', 'tramite_nuevo', 'tramite_resuelto'],
    )
  })

  it('el encabezado fija el orden: 20261022 (casos) PRIMERO y esta DESPUÉS', () => {
    const encabezado = SQL.split(/\r?\n/).filter(l => l.startsWith('--')).join(' ')
    expect(encabezado).toMatch(/20261022[^.]*PRIMERO/)
    expect(encabezado).toMatch(/20261023[^.]*DESPUÉS/)
  })

  it('el chequeo 5 del verificador exige los nueve tipos, caso_novedad incluido', () => {
    const i = VERIFICADOR.indexOf('select 5,')
    const c5 = VERIFICADOR.slice(i, VERIFICADOR.indexOf('select 6,'))
    expect(c5).toContain(
      "ARRAY['solicitud_nueva'::text, 'solicitud_resuelta'::text, 'incapacidad_nueva'::text, " +
      "'incapacidad_resuelta'::text, 'tramite_nuevo'::text, 'tramite_resuelto'::text, 'caso_novedad'::text, " +
      "'solicitud_paso_rrhh'::text, 'salida_registrada'::text]",
    )
  })

  it('el máximo de horas de la diligencia no siembra una fila de política', () => {
    expect(codigo).not.toMatch(/insert into rrhh_politicas/i)
  })

  it('el verificador cubre las dieciocho filas (el 17 partido en 17a y 17b) y exige el default de flujo', () => {
    for (let n = 1; n <= 18; n++) {
      expect(VERIFICADOR, `falta el chequeo ${n}`).toMatch(new RegExp(`select ${n}(,| as orden)`))
    }
    expect(VERIFICADOR).not.toMatch(/select 19(,| as orden)/)
    expect(VERIFICADOR).toMatch(/'flujo', 'smallint', true, '1'/)
  })
})

describe('la migración que quita el unique de 3 columnas de rrhh_ausencias (20261023000001)', () => {
  const RUTA = 'supabase/migrations/20261023000001_rrhh_ausencias_quita_unique3.sql'
  const fuente = readFileSync(RUTA, 'utf8')
  const sql = fuente.replace(/--.*$/gm, '')

  it('es una sola transacción que solo quita el unique de 3 columnas', () => {
    expect(sql.trim().startsWith('begin;')).toBe(true)
    expect(sql.trim().endsWith('commit;')).toBe(true)
    expect(sql).toContain('alter table rrhh_ausencias drop constraint if exists rrhh_ausencias_employee_id_fecha_tipo_key;')
    // Las únicas sentencias: begin, el drop y commit. El índice de 4 columnas no se toca.
    const sentencias = sql.split(';').map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean)
    expect(sentencias).toEqual([
      'begin',
      'alter table rrhh_ausencias drop constraint if exists rrhh_ausencias_employee_id_fecha_tipo_key',
      'commit',
    ])
  })

  it('su encabezado: corre con el despliegue del PR 2, DESPUÉS del código de 4 columnas, y sin rollback de código', () => {
    const encabezado = fuente.split(/\r?\n/).filter(l => l.startsWith('--')).join(' ')
    expect(encabezado).toMatch(/DESPUÉS de desplegar/)
    expect(encabezado).toContain('employee_id,fecha,tipo,hora_desde')
    expect(encabezado).toContain('42P10')
    expect(encabezado).toMatch(/NO se corre con el PR 1/)
    expect(encabezado).toMatch(/despliegue del PR 2/)
    expect(encabezado).toMatch(/rollback de código[^.]*recrear el unique de 3 columnas/)
  })

  /** El texto de la fila `select n,` del verificador, hasta la siguiente. */
  const fila = (n: number) => {
    const i = VERIFICADOR.indexOf(`select ${n},`)
    expect(i, `no está el chequeo ${n}`).toBeGreaterThan(-1)
    const fin = VERIFICADOR.indexOf('union all', i)
    return VERIFICADOR.slice(i, fin === -1 ? VERIFICADOR.indexOf('select orden', i) : fin).replace(/\s+/g, ' ')
  }

  it('17a (fila 17): el índice único de 4 columnas, OK antes de desplegar; no mira el unique de 3', () => {
    const c = fila(17)
    expect(c).toContain("'17a")
    expect(c).toContain(
      "= 'CREATE UNIQUE INDEX rrhh_ausencias_una_por_dia_y_hora ON public.rrhh_ausencias USING btree (employee_id, fecha, tipo, hora_desde) NULLS NOT DISTINCT'",
    )
    expect(c).toContain('i.indisunique and i.indnullsnotdistinct and i.indisvalid and i.indisready')
    expect(c).not.toContain("array['employee_id', 'fecha', 'tipo']")
    expect(c).toMatch(/\), 1, '/)
  })

  it('17b (fila 18): ningún índice único sobre exactamente (employee_id, fecha, tipo), OK solo tras 20261023000001', () => {
    const c = fila(18)
    expect(c).toContain("'17b")
    expect(c).toContain('from pg_index u')
    expect(c).toContain('u.indisunique')
    expect(c).toContain("array['employee_id', 'fecha', 'tipo']::name[]")
    expect(c).toContain('u.indnatts = 3')
    expect(c).toMatch(/\), 0, '/)
  })
})
