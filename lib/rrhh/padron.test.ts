import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { debeIniciarOnboarding, validarAlta, type DatosAlta } from './padron'
import { ESTADOS_LABORALES, ETIQUETA_ESTADO_LABORAL } from './types'

const HOY = '2026-08-23'

/** Un alta mínima válida. Cada test cambia solo lo que está probando. */
function alta(cambios: Partial<DatosAlta> = {}): Partial<DatosAlta> {
  return {
    first_name: 'Ana',
    last_name: 'Cruz',
    email: 'ana.cruz@mpl.hn',
    sede: 'TGU',
    start_date: '2026-09-01',
    ...cambios,
  }
}

function ok(r: ReturnType<typeof validarAlta>) {
  if (!r.ok) throw new Error(`se esperaba un alta válida y falló: ${r.error}`)
  return r.fila
}

describe('validarAlta — lo obligatorio', () => {
  it('un alta mínima es válida', () => {
    const fila = ok(validarAlta(alta(), HOY))
    expect(fila.first_name).toBe('Ana')
    expect(fila.email).toBe('ana.cruz@mpl.hn')
    expect(fila.start_date).toBe('2026-09-01')
  })

  it('sin nombre o sin apellido no pasa', () => {
    expect(validarAlta(alta({ first_name: '' }), HOY).ok).toBe(false)
    expect(validarAlta(alta({ first_name: '   ' }), HOY).ok).toBe(false)
    expect(validarAlta(alta({ last_name: '' }), HOY).ok).toBe(false)
  })

  it('recorta y colapsa los espacios del nombre', () => {
    const fila = ok(validarAlta(alta({ first_name: '  Ana   María  ', last_name: ' Cruz ' }), HOY))
    expect(fila.first_name).toBe('Ana María')
    expect(fila.last_name).toBe('Cruz')
  })

  /**
   * LA razón de que el alta viva en RRHH. La columna es nulable en la base, pero un colaborador
   * sin fecha de ingreso no tiene antigüedad ni derecho a vacaciones calculable, y el carril de
   * IT no tiene contra qué prepararse.
   */
  it('sin fecha de ingreso no pasa, y el mensaje dice por qué', () => {
    const r = validarAlta(alta({ start_date: '' }), HOY)
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.error).toContain('346')
  })

  it('una fecha con formato inválido no pasa', () => {
    for (const f of ['01/09/2026', '2026-9-1', 'mañana', '2026-13-01']) {
      expect(validarAlta(alta({ start_date: f }), HOY).ok, f).toBe(false)
    }
  })
})

describe('validarAlta — el correo es el vínculo con el portal', () => {
  /**
   * El guard resuelve el vínculo con `portal_users` normalizando el correo a minúsculas. Si el
   * alta guardara mayúsculas, esa persona nunca podría entrar al portal y nada explicaría por qué.
   */
  it('se normaliza igual que en el guard: minúsculas y sin espacios', () => {
    const fila = ok(validarAlta(alta({ email: '  Ana.Cruz@MPL.HN  ' }), HOY))
    expect(fila.email).toBe('ana.cruz@mpl.hn')
  })

  it('sin correo no pasa', () => {
    expect(validarAlta(alta({ email: '' }), HOY).ok).toBe(false)
    expect(validarAlta(alta({ email: '   ' }), HOY).ok).toBe(false)
  })

  it('lo que no tiene forma de correo no pasa', () => {
    for (const e of ['ana', 'ana@', '@mpl.hn', 'ana@mpl', 'ana cruz@mpl.hn', 'a@b@c.hn']) {
      expect(validarAlta(alta({ email: e }), HOY).ok, e).toBe(false)
    }
  })

  it('un correo que no es de MPL sí pasa: el dominio no es asunto del sistema', () => {
    expect(validarAlta(alta({ email: 'contador@externo.com' }), HOY).ok).toBe(true)
  })
})

describe('validarAlta — el filtro de dedo en la fecha', () => {
  it('una fecha futura razonable pasa: se contrata para el mes que viene', () => {
    expect(validarAlta(alta({ start_date: '2026-11-01' }), HOY).ok).toBe(true)
    expect(validarAlta(alta({ start_date: '2027-06-01' }), HOY).ok).toBe(true)
  })

  /**
   * `2036` escrito donde iba `2026`. No se ve: la persona queda sin antigüedad y sin períodos de
   * vacaciones, y eso es indistinguible de un ingreso reciente porque `periodosDe` devuelve una
   * lista vacía en los dos casos.
   */
  it('una fecha a más de un año no pasa', () => {
    const r = validarAlta(alta({ start_date: '2036-09-01' }), HOY)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('revisá el año')
  })

  it('una fecha pasada pasa: es RRHH poniendo al día el padrón', () => {
    expect(validarAlta(alta({ start_date: '2019-03-15' }), HOY).ok).toBe(true)
    expect(validarAlta(alta({ start_date: '1995-01-02' }), HOY).ok).toBe(true)
  })

  it('un año absurdamente viejo no pasa', () => {
    expect(validarAlta(alta({ start_date: '1930-01-01' }), HOY).ok).toBe(false)
    expect(validarAlta(alta({ start_date: '0202-01-01' }), HOY).ok).toBe(false)
  })

  it('hoy mismo pasa', () => {
    expect(validarAlta(alta({ start_date: HOY }), HOY).ok).toBe(true)
  })
})

describe('validarAlta — lo que la función NO deja decidir', () => {
  /** Dar de alta a alguien inactivo no significa nada. */
  it('status y estado_laboral son fijos y no vienen de la entrada', () => {
    const fila = ok(validarAlta(
      { ...alta(), ...({ status: 'inactive', estado_laboral: 'suspendido' } as Partial<DatosAlta>) },
      HOY,
    ))
    expect(fila.status).toBe('active')
    expect(fila.estado_laboral).toBe('activo')
    expect(fila.end_date).toBeNull()
  })

  /**
   * `dept` la mantiene el trigger `b_rrhh_sincronizar_dept` desde `departamento_id`. Escribirla
   * acá sería un segundo autor sobre la misma columna.
   */
  it('no escribe dept: la sincroniza el trigger desde departamento_id', () => {
    const fila = ok(validarAlta(alta({ departamento_id: 'dep-1' }), HOY))
    expect('dept' in fila).toBe(false)
    expect(fila.departamento_id).toBe('dep-1')
  })

  it('una sede inventada no pasa', () => {
    expect(validarAlta(alta({ sede: 'MIAMI' as never }), HOY).ok).toBe(false)
  })

  it('la sede vacía pasa: el padrón real tiene filas sin sede', () => {
    expect(validarAlta(alta({ sede: '' }), HOY).ok).toBe(true)
  })
})

describe('validarAlta — los ids de la capa organizacional', () => {
  /**
   * Las cuatro columnas son `uuid` nulables. Una cadena vacía no es un uuid: mandarla produciría
   * un error de tipo de PostgREST en vez de dejar el campo sin asignar.
   */
  it('los ids vacíos viajan como null, nunca como cadena vacía', () => {
    const fila = ok(validarAlta(
      alta({ empresa_id: '', departamento_id: '   ', puesto_id: undefined, jefe_id: null }),
      HOY,
    ))
    expect(fila.empresa_id).toBeNull()
    expect(fila.departamento_id).toBeNull()
    expect(fila.puesto_id).toBeNull()
    expect(fila.jefe_id).toBeNull()
  })

  it('los ids presentes se conservan', () => {
    const fila = ok(validarAlta(
      alta({ empresa_id: 'e-1', departamento_id: 'd-1', puesto_id: 'p-1', jefe_id: 'j-1' }),
      HOY,
    ))
    expect([fila.empresa_id, fila.departamento_id, fila.puesto_id, fila.jefe_id])
      .toEqual(['e-1', 'd-1', 'p-1', 'j-1'])
  })

  /** Sin empresa, el trigger `a_rrhh_empresa_por_defecto` pone la principal. Probado en la base. */
  it('sin empresa el alta es válida: la pone el trigger', () => {
    expect(ok(validarAlta(alta({ empresa_id: null }), HOY)).empresa_id).toBeNull()
  })

  it('los textos opcionales quedan en cadena vacía, no en undefined', () => {
    const fila = ok(validarAlta(alta(), HOY))
    expect(fila.tipo_contrato).toBe('')
    expect(fila.id_usuario).toBe('')
    expect(fila.notes).toBe('')
  })
})

describe('debeIniciarOnboarding', () => {
  it('un ingreso hoy o futuro sí', () => {
    expect(debeIniciarOnboarding(HOY, HOY)).toBe(true)
    expect(debeIniciarOnboarding('2026-09-01', HOY)).toBe(true)
  })

  /**
   * Un ingreso con fecha pasada suele ser RRHH poniendo al día el padrón. Arrancarle un onboarding
   * a alguien que entró en 2019 llenaría la pantalla de procesos que nadie va a cerrar — y una
   * pantalla llena de trabajo falso es una que se deja de mirar.
   */
  it('un ingreso pasado no', () => {
    expect(debeIniciarOnboarding('2026-08-22', HOY)).toBe(false)
    expect(debeIniciarOnboarding('2019-03-15', HOY)).toBe(false)
  })

  it('una fecha inválida no', () => {
    expect(debeIniciarOnboarding('', HOY)).toBe(false)
    expect(debeIniciarOnboarding('mañana', HOY)).toBe(false)
  })
})


// ── El vocabulario de estado_laboral ──────────────────────────────────────────
//
// Esta lista vive en dos lugares que TIENEN que decir lo mismo: la constante de TypeScript y el
// CHECK de la base. Ya se habían separado una vez —el CHECK de 20260821000001 decía 'licencia'
// donde RRHH dice 'permiso_sin_sueldo'— y nadie se enteró hasta que alguien fue a buscar la lista.
// Estas pruebas son el detector: si vuelve a pasar, fallan acá y no en producción.

describe('ESTADOS_LABORALES', () => {
  const MIGRACION = 'supabase/migrations/20260910000000_employees_estado_laboral.sql'

  /**
   * La migración repite la lista cuatro veces —el conteo previo, las dos ramas del CHECK (valid y
   * not valid) y el informe final— y se comprueban TODAS. Es justo el archivo donde alguien
   * agrega un estado en una rama y se olvida de la otra: el CHECK quedaría más flojo que el
   * conteo que decide si validarlo, o el informe mostraría como inválido algo que la base acepta.
   */
  it('es el espejo exacto de cada lista de la migración', () => {
    const sql = readFileSync(MIGRACION, 'utf8')
    const listas = [...sql.matchAll(/estado_laboral\s+(?:not\s+)?in\s*\(([^)]*)\)/g)]
      .map(m => [...m[1]!.matchAll(/'([a-z_]+)'/g)].map(x => x[1]))

    expect(listas.length, 'la migración no declara ninguna lista de estado_laboral').toBe(4)
    for (const lista of listas) {
      expect([...lista].sort()).toEqual([...ESTADOS_LABORALES].sort())
    }
  })

  it('el CHECK se agrega después de soltar el viejo, no con un if not exists', () => {
    // El CHECK viejo ya existe con este mismo nombre. Un `if not exists` sobre el nombre no haría
    // nada y la migración dejaría el vocabulario equivocado, en silencio y pareciendo exitosa.
    const sql = readFileSync(MIGRACION, 'utf8')
    expect(sql).toContain('drop constraint if exists employees_estado_laboral_valido')
    const soltar = sql.indexOf('drop constraint if exists employees_estado_laboral_valido')
    const agregar = sql.indexOf('add constraint employees_estado_laboral_valido')
    expect(soltar).toBeGreaterThan(-1)
    expect(agregar).toBeGreaterThan(soltar)
  })

  it('el orden es el del ciclo de vida: empieza en activo y termina en inactivo', () => {
    // El orden es lo que se muestra en los <select>, así que es comportamiento, no formato.
    expect(ESTADOS_LABORALES[0]).toBe('activo')
    expect(ESTADOS_LABORALES[ESTADOS_LABORALES.length - 1]).toBe('inactivo')
    expect(ESTADOS_LABORALES).toEqual(
      ['activo', 'periodo_prueba', 'suspendido', 'permiso_sin_sueldo', 'inactivo'])
  })

  it('cada estado tiene etiqueta en pantalla', () => {
    for (const e of ESTADOS_LABORALES) expect(ETIQUETA_ESTADO_LABORAL[e]).toBeTruthy()
  })

  it('el alta usa el primero de la lista y la baja el último', () => {
    // Que los literales de padron.ts y procesos-actions.ts sigan siendo estados existentes lo
    // impone el compilador con `satisfies`; que sean ESTOS dos lo impone esta prueba.
    const fila = ok(validarAlta(alta(), HOY))
    expect(fila.estado_laboral).toBe(ESTADOS_LABORALES[0])
    const fuente = readFileSync('lib/rrhh/procesos-actions.ts', 'utf8')
    expect(fuente).toContain(
      `const ESTADO_DE_BAJA = '${ESTADOS_LABORALES[ESTADOS_LABORALES.length - 1]}' satisfies EstadoLaboral`)
  })
})
