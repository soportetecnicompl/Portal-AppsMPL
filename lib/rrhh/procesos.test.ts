import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  CLAVES_DERIVADAS, ETIQUETA_FILTRO, FILTROS_PROCESO, agruparAltas, agruparProcesos, avance, bloqueos,
  comprobarDerivada, diasHastaObjetivo, esClaveDerivada, esFiltroProceso, estadoDerivado, faltanPorCarril,
  montoBloqueado, puedeCerrar, resolverTareas,
  ETIQUETA_PESTANA_ALTA, PESTANAS_ALTA, esPestanaAlta, resolverVista,
  type EstadoProceso, type Realidad, type TareaProceso, type TareaResuelta,
} from './procesos'

const VACIA: Realidad = { equipos: [], licencias: [], tareasConDocumento: [], tareasFirmadas: [], expedienteCompleto: false, contrato: 'sin_contrato' }

const CON_EQUIPO: Realidad = {
  equipos: [
    { id: 'a1', descripcion: 'Dell Latitude 5420', serie: 'SN-001', valor_compra: 32000 },
    { id: 'a2', descripcion: 'Monitor Dell 24"', serie: '', valor_compra: 4500 },
  ],
  licencias: [],
  tareasConDocumento: [],
  tareasFirmadas: [],
  expedienteCompleto: false,
  contrato: 'sin_contrato',
}

const CON_LICENCIAS: Realidad = {
  equipos: [],
  licencias: [
    { id: 'l1', nombre: 'Microsoft 365 E3', costo_anual: 8400 },
    { id: 'l2', nombre: 'Salesforce Sales Cloud', costo_anual: 18000 },
  ],
  tareasConDocumento: [],
  tareasFirmadas: [],
  expedienteCompleto: false,
  contrato: 'sin_contrato',
}

const CON_TODO: Realidad = { ...CON_EQUIPO, licencias: CON_LICENCIAS.licencias }

let n = 0
function tarea(cambios: Partial<TareaProceso> = {}): TareaProceso {
  n++
  return {
    id: `t${n}`,
    carril: 'rrhh',
    clase: 'declarativa',
    clave: `clave_${n}`,
    titulo: `Tarea ${n}`,
    orden: n * 10,
    obligatoria: true,
    bloquea_cierre: false,
    completada: false,
    completada_el: null,
    completada_por_email: '',
    ticket_id: null,
    tipoDocumento: '',
    ...cambios,
  }
}

/** Las dos tareas que bloquean una baja, tal como las siembra la migración. */
function tareasDeBaja(): TareaProceso[] {
  return [
    tarea({ carril: 'it', clase: 'derivada', clave: 'equipos_devueltos', titulo: 'Equipos devueltos', bloquea_cierre: true }),
    tarea({ carril: 'it', clase: 'derivada', clave: 'licencias_revocadas', titulo: 'Licencias revocadas', bloquea_cierre: true }),
  ]
}

describe('comprobarDerivada', () => {
  it('el onboarding pregunta si YA tiene', () => {
    expect(comprobarDerivada('equipo_asignado', CON_EQUIPO)).toBe('completada')
    expect(comprobarDerivada('equipo_asignado', VACIA)).toBe('pendiente')
    expect(comprobarDerivada('licencias_asignadas', CON_LICENCIAS)).toBe('completada')
    expect(comprobarDerivada('licencias_asignadas', VACIA)).toBe('pendiente')
  })

  it('la baja pregunta si YA NO tiene', () => {
    expect(comprobarDerivada('equipos_devueltos', VACIA)).toBe('completada')
    expect(comprobarDerivada('equipos_devueltos', CON_EQUIPO)).toBe('pendiente')
    expect(comprobarDerivada('licencias_revocadas', VACIA)).toBe('completada')
    expect(comprobarDerivada('licencias_revocadas', CON_LICENCIAS)).toBe('pendiente')
  })

  /**
   * La distinción que evita el fallo silencioso: una clave que el motor no conoce NO se da por
   * cumplida. "Pendiente" dice que falta trabajo; "no comprobable" dice que el sistema no sabe
   * cómo averiguarlo, y eso se arregla en la plantilla.
   */
  it('una clave que el motor no conoce es no_comprobable, nunca completada', () => {
    expect(comprobarDerivada('suspension_temporal', VACIA)).toBe('no_comprobable')
    expect(comprobarDerivada('', VACIA)).toBe('no_comprobable')
    expect(comprobarDerivada('contrato_vigente', VACIA)).toBe('no_comprobable')
  })

  it('esClaveDerivada reconoce exactamente las seis', () => {
    for (const c of CLAVES_DERIVADAS) expect(esClaveDerivada(c)).toBe(true)
    expect(esClaveDerivada('otra')).toBe(false)
    expect(CLAVES_DERIVADAS).toHaveLength(6)
  })

  /** La ficha completa es del carril de RRHH: se comprueba contra `expedienteCompleto`, no contra el inventario. */
  it('expediente_completo sigue a la ficha: pendiente si falta algo, completada si está todo', () => {
    expect(comprobarDerivada('expediente_completo', VACIA)).toBe('pendiente')
    expect(comprobarDerivada('expediente_completo', { ...VACIA, expedienteCompleto: true })).toBe('completada')
  })

  it('expediente_completo no depende del inventario', () => {
    expect(comprobarDerivada('expediente_completo', CON_TODO)).toBe('pendiente')
    expect(comprobarDerivada('expediente_completo', { ...CON_TODO, expedienteCompleto: true })).toBe('completada')
  })

  it('el texto de la comprobación dice «Faltan datos en la ficha» o «Ficha completa»', () => {
    const t = tarea({ carril: 'rrhh', clase: 'derivada', clave: 'expediente_completo', titulo: 'Expediente completo' })
    const [falta] = resolverTareas([t], VACIA)
    expect(falta!.estado).toBe('pendiente')
    expect(falta!.comprobacion).toBe('Faltan datos en la ficha')
    const [lista] = resolverTareas([t], { ...VACIA, expedienteCompleto: true })
    expect(lista!.estado).toBe('completada')
    expect(lista!.comprobacion).toBe('Ficha completa')
  })
})

describe('contrato_firmado — paso derivado del carril de RRHH', () => {
  const t = tarea({ carril: 'rrhh', clase: 'derivada', clave: 'contrato_firmado', titulo: 'Contrato firmado' })
  const CASOS = [
    ['sin_contrato', 'pendiente', 'Falta registrar el contrato'],
    ['sin_documento', 'pendiente', 'Falta generar el documento del contrato'],
    ['sin_firmar', 'pendiente', 'Falta que la persona lo firme'],
    ['firmado', 'completada', 'Contrato firmado'],
  ] as const

  for (const [contrato, estado, texto] of CASOS) {
    it(`con contrato «${contrato}» la tarea está ${estado}: «${texto}»`, () => {
      const [r] = resolverTareas([t], { ...VACIA, contrato })
      expect(r!.estado).toBe(estado)
      expect(r!.comprobacion).toBe(texto)
      expect(comprobarDerivada('contrato_firmado', { ...VACIA, contrato })).toBe(estado)
    })
  }

  it('faltanPorCarril lo cuenta en RRHH mientras no esté firmado', () => {
    for (const [contrato, estado] of CASOS) {
      const resueltas = resolverTareas([t], { ...VACIA, contrato })
      expect(resueltas[0]!.estado).toBe(estado)
      expect(faltanPorCarril(resueltas)).toEqual({ rrhh: contrato === 'firmado' ? 0 : 1, it: 0 })
    }
  })
})

describe('resolverTareas — cada clase se resuelve como debe', () => {
  it('una derivada se resuelve contra el inventario y su casilla se ignora', () => {
    // `completada: true` en una derivada es imposible en la base (hay un CHECK), pero si llegara
    // no debe cambiar nada: manda el inventario.
    const [t] = resolverTareas(
      [tarea({ clase: 'derivada', clave: 'equipos_devueltos', carril: 'it', completada: true })],
      CON_EQUIPO,
    )
    expect(t!.estado).toBe('pendiente')
    expect(t!.comprobacion).toContain('2 equipos siguen')
  })

  it('una declarativa se resuelve por su casilla, y dice quién la marcó', () => {
    const [t] = resolverTareas(
      [tarea({ completada: true, completada_por_email: 'rrhh@mpl.hn', completada_el: '2026-08-23T10:00:00Z' })],
      VACIA,
    )
    expect(t!.estado).toBe('completada')
    expect(t!.comprobacion).toContain('rrhh@mpl.hn')
    expect(t!.comprobacion).toContain('2026-08-23')
  })

  it('una de ticket sin ticket está pendiente y lo dice', () => {
    const [t] = resolverTareas([tarea({ clase: 'ticket', carril: 'it', ticket_id: null })], VACIA)
    expect(t!.estado).toBe('pendiente')
    expect(t!.comprobacion).toBe('Sin ticket todavía')
  })

  /**
   * El estado del ticket NO se guarda en la tarea: viene del join. Por eso reabrir un ticket
   * reabre la tarea sola, sin que nadie tenga que acordarse de sincronizar nada.
   */
  it('una de ticket se resuelve por el ESTADO del ticket', () => {
    const base = { clase: 'ticket' as const, carril: 'it' as const, ticket_id: 'tk-1' }
    const resuelto = resolverTareas([tarea({ ...base, ticket_estado: 'resuelto' })], VACIA)[0]!
    const abierto = resolverTareas([tarea({ ...base, ticket_estado: 'abierto' })], VACIA)[0]!
    const enProgreso = resolverTareas([tarea({ ...base, ticket_estado: 'en_progreso' })], VACIA)[0]!
    expect(resuelto.estado).toBe('completada')
    expect(abierto.estado).toBe('pendiente')
    expect(enProgreso.estado).toBe('pendiente')
  })

  /** IT decidió no hacerla, pero la tarea sigue haciendo falta. Cerrar sería mentir. */
  it('un ticket CANCELADO no cierra la tarea', () => {
    const [t] = resolverTareas(
      [tarea({ clase: 'ticket', carril: 'it', ticket_id: 'tk-1', ticket_estado: 'cancelado' })],
      VACIA,
    )
    expect(t!.estado).toBe('pendiente')
    expect(t!.comprobacion).toContain('cancelado')
  })

  /**
   * Con `ticket_id` pero sin estado, no se asume nada: asumir resuelto cerraría una tarea por un
   * dato ausente, y asumir abierto esconderían el problema de la consulta.
   */
  it('un ticket cuyo estado no llegó es no_comprobable', () => {
    const [t] = resolverTareas(
      [tarea({ clase: 'ticket', carril: 'it', ticket_id: 'tk-1' })],
      VACIA,
    )
    expect(t!.estado).toBe('no_comprobable')
  })

  it('una derivada con clave desconocida explica qué revisar', () => {
    const [t] = resolverTareas(
      [tarea({ clase: 'derivada', carril: 'it', clave: 'inventada' })],
      VACIA,
    )
    expect(t!.estado).toBe('no_comprobable')
    expect(t!.comprobacion).toContain('plantilla')
  })

  it('devuelve las tareas ordenadas por orden', () => {
    const salida = resolverTareas(
      [tarea({ orden: 30 }), tarea({ orden: 10 }), tarea({ orden: 20 })],
      VACIA,
    )
    expect(salida.map(t => t.orden)).toEqual([10, 20, 30])
  })

  it('no pierde ni duplica tareas', () => {
    const entrada = [tarea(), tarea(), tarea({ clase: 'derivada', carril: 'it', clave: 'equipo_asignado' })]
    const salida = resolverTareas(entrada, CON_EQUIPO)
    expect(salida).toHaveLength(3)
    expect(new Set(salida.map(t => t.id)).size).toBe(3)
  })
})

describe('avance', () => {
  it('sin tareas es cero y no NaN', () => {
    const a = avance(resolverTareas([], VACIA))
    expect(a).toMatchObject({ total: 0, completadas: 0, porcentaje: 0 })
    expect(a.porCarril.rrhh.porcentaje).toBe(0)
  })

  it('todo completo es 100', () => {
    const a = avance(resolverTareas([tarea({ completada: true }), tarea({ completada: true })], VACIA))
    expect(a.porcentaje).toBe(100)
    expect(a.pendientes).toBe(0)
  })

  it('la mitad es 50', () => {
    const a = avance(resolverTareas([tarea({ completada: true }), tarea()], VACIA))
    expect(a.porcentaje).toBe(50)
  })

  /**
   * 199 de 200 redondeado daría 100 y la pantalla diría "listo" sobre algo que no lo está. Con
   * checklists de diez tareas es improbable, y aun así se escribe: cuando ocurra nadie va a estar
   * mirando.
   */
  it('nunca muestra 100 con algo pendiente', () => {
    const muchas = Array.from({ length: 200 }, (_, i) => tarea({ completada: i < 199 }))
    const a = avance(resolverTareas(muchas, VACIA))
    expect(a.completadas).toBe(199)
    expect(a.porcentaje).toBe(99)
  })

  /**
   * El porcentaje cuenta TODAS y las obligatorias son otra cuenta: juntarlas haría que agregar una
   * tarea opcional a la plantilla pareciera un retroceso.
   */
  it('una opcional pendiente baja el porcentaje pero no impide cerrar', () => {
    const resueltas = resolverTareas(
      [tarea({ completada: true }), tarea({ obligatoria: false })],
      VACIA,
    )
    const a = avance(resueltas)
    expect(a.porcentaje).toBe(50)
    expect(a.obligatoriasPendientes).toBe(0)
    expect(puedeCerrar(resueltas, []).ok).toBe(true)
  })

  it('separa los dos carriles', () => {
    const a = avance(resolverTareas([
      tarea({ carril: 'rrhh', completada: true }),
      tarea({ carril: 'rrhh' }),
      tarea({ carril: 'it', clase: 'derivada', clave: 'equipo_asignado' }),
    ], CON_EQUIPO))
    expect(a.porCarril.rrhh).toEqual({ total: 2, completadas: 1, porcentaje: 50 })
    expect(a.porCarril.it).toEqual({ total: 1, completadas: 1, porcentaje: 100 })
  })

  it('cuenta las no comprobables aparte', () => {
    const a = avance(resolverTareas([
      tarea({ completada: true }),
      tarea({ clase: 'derivada', carril: 'it', clave: 'inventada' }),
    ], VACIA))
    expect(a.noComprobables).toBe(1)
    expect(a.completadas).toBe(1)
  })
})

describe('bloqueos — la razón de ser del incremento', () => {
  it('sin nada asignado no hay bloqueos', () => {
    expect(bloqueos(tareasDeBaja(), VACIA)).toEqual([])
  })

  it('un equipo sin devolver bloquea, con su monto y su serie', () => {
    const b = bloqueos(tareasDeBaja(), CON_EQUIPO)
    expect(b).toHaveLength(1)
    expect(b[0]!.clave).toBe('equipos_devueltos')
    expect(b[0]!.cantidad).toBe(2)
    expect(b[0]!.monto).toBe(36500)
    expect(b[0]!.detalle).toEqual(['Dell Latitude 5420 (serie SN-001)', 'Monitor Dell 24"'])
  })

  it('una licencia sin revocar bloquea, con su costo ANUAL', () => {
    const b = bloqueos(tareasDeBaja(), CON_LICENCIAS)
    expect(b).toHaveLength(1)
    expect(b[0]!.clave).toBe('licencias_revocadas')
    expect(b[0]!.monto).toBe(26400)
    expect(b[0]!.detalle).toEqual(['Microsoft 365 E3', 'Salesforce Sales Cloud'])
  })

  it('los dos bloqueos a la vez, el más caro primero', () => {
    const b = bloqueos(tareasDeBaja(), CON_TODO)
    expect(b).toHaveLength(2)
    expect(b[0]!.clave).toBe('equipos_devueltos') // 36 500 > 26 400
    expect(montoBloqueado(b)).toBe(62900)
  })

  it('un equipo sin precio de compra registrado cuenta pero no suma monto', () => {
    const b = bloqueos(tareasDeBaja(), {
      equipos: [{ id: 'a', descripcion: 'Teclado', serie: '', valor_compra: null }],
      licencias: [],
      tareasConDocumento: [],
      tareasFirmadas: [],
      expedienteCompleto: false,
      contrato: 'sin_contrato',
    })
    expect(b[0]!.cantidad).toBe(1)
    expect(b[0]!.monto).toBe(0)
  })

  /**
   * LA prueba del diseño. La tarea está marcada como completada —lo que en la base es imposible,
   * pero se fuerza acá— y el bloqueo sigue existiendo porque se calcula contra el inventario. Si
   * `bloqueos` leyera casillas, marcar "equipos devueltos" sin devolverlos cerraría la baja y la
   * licencia seguiría facturándose.
   */
  it('marcar la tarea NO quita el bloqueo: se calcula contra el inventario', () => {
    const marcadas = tareasDeBaja().map(t => ({ ...t, completada: true }))
    const b = bloqueos(marcadas, CON_TODO)
    expect(b).toHaveLength(2)
    expect(montoBloqueado(b)).toBe(62900)
  })

  /** Un onboarding no bloquea nada: sus tareas derivadas no llevan `bloquea_cierre`. */
  it('las tareas que no bloquean no producen bloqueos aunque estén pendientes', () => {
    const onboarding = [
      tarea({ carril: 'it', clase: 'derivada', clave: 'equipo_asignado' }),
      tarea({ carril: 'it', clase: 'derivada', clave: 'licencias_asignadas', obligatoria: false }),
    ]
    expect(bloqueos(onboarding, VACIA)).toEqual([])
  })

  /** Una casilla no es un bloqueo, aunque la plantilla la marque como bloqueante. */
  it('una declarativa marcada como bloqueante no produce un bloqueo con monto', () => {
    const t = [tarea({ clase: 'declarativa', bloquea_cierre: true, titulo: 'Constancia' })]
    expect(bloqueos(t, CON_TODO)).toEqual([])
    // Pero sigue impidiendo cerrar por ser obligatoria, con su propio mensaje.
    const r = puedeCerrar(resolverTareas(t, CON_TODO), [])
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('Constancia')
  })
})

describe('puedeCerrar — la compuerta', () => {
  it('todo hecho y sin bloqueos, se cierra', () => {
    const resueltas = resolverTareas(
      [tarea({ completada: true }), ...tareasDeBaja()],
      VACIA,
    )
    expect(puedeCerrar(resueltas, bloqueos(tareasDeBaja(), VACIA)).ok).toBe(true)
  })

  it('con bloqueos no cierra, y el mensaje lleva el monto y la salida', () => {
    const t = tareasDeBaja()
    const r = puedeCerrar(resolverTareas(t, CON_TODO), bloqueos(t, CON_TODO))
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.error).toContain('62,900')
    expect(r.error).toContain('retira del inventario')
  })

  it('una obligatoria pendiente no cierra, y el mensaje la nombra', () => {
    const t = [tarea({ titulo: 'Alta en IHSS' }), tarea({ completada: true })]
    const r = puedeCerrar(resolverTareas(t, VACIA), [])
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('Alta en IHSS')
  })

  /** No se cierra sobre algo que no se pudo verificar. */
  it('una no comprobable no cierra, y se distingue de una pendiente', () => {
    const t = [tarea({ clase: 'derivada', carril: 'it', clave: 'inventada', titulo: 'Rara' })]
    const r = puedeCerrar(resolverTareas(t, VACIA), [])
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error).toContain('no sabe comprobar')
      expect(r.error).toContain('Rara')
    }
  })

  it('un proceso sin tareas se puede cerrar', () => {
    expect(puedeCerrar([], []).ok).toBe(true)
  })
})

describe('estadoDerivado', () => {
  it('con bloqueos, bloqueado', () => {
    const t = tareasDeBaja()
    expect(estadoDerivado(resolverTareas(t, CON_TODO), bloqueos(t, CON_TODO))).toBe('bloqueado')
  })

  it('todo hecho, completado', () => {
    const t = [tarea({ completada: true })]
    expect(estadoDerivado(resolverTareas(t, VACIA), [])).toBe('completado')
  })

  it('algo obligatorio pendiente, abierto', () => {
    expect(estadoDerivado(resolverTareas([tarea()], VACIA), [])).toBe('abierto')
  })

  it('una no comprobable deja el proceso abierto, no completado', () => {
    const t = [tarea({ clase: 'derivada', carril: 'it', clave: 'inventada' })]
    expect(estadoDerivado(resolverTareas(t, VACIA), [])).toBe('abierto')
  })

  /** Solo faltan opcionales: el proceso está hecho aunque el porcentaje no llegue a 100. */
  it('solo con opcionales pendientes, completado', () => {
    const t = [tarea({ completada: true }), tarea({ obligatoria: false })]
    const resueltas = resolverTareas(t, VACIA)
    expect(avance(resueltas).porcentaje).toBe(50)
    expect(estadoDerivado(resueltas, [])).toBe('completado')
  })
})

describe('diasHastaObjetivo', () => {
  it('cuenta hacia adelante y hacia atrás', () => {
    expect(diasHastaObjetivo('2026-09-01', '2026-08-23')).toBe(9)
    expect(diasHastaObjetivo('2026-08-23', '2026-08-23')).toBe(0)
    expect(diasHastaObjetivo('2026-08-20', '2026-08-23')).toBe(-3)
  })

  it('sin fecha objetivo no hay número', () => {
    expect(diasHastaObjetivo(null, '2026-08-23')).toBeNull()
    expect(diasHastaObjetivo('mañana', '2026-08-23')).toBeNull()
  })

  it('cruza el fin de mes y el año', () => {
    expect(diasHastaObjetivo('2027-01-01', '2026-12-31')).toBe(1)
  })
})

/**
 * ESTRUCTURAL: las claves derivadas del motor y las de la migración son las MISMAS.
 *
 * Es el desfase que el compilador no ve, y su modo de fallo es una tarea que no se puede cerrar
 * nunca. Si alguien siembra `clase = 'derivada'` con una clave que el motor no conoce, el proceso
 * queda abierto para siempre y el mensaje habla de "revisar la plantilla" — mejor que se sepa acá.
 */
describe('el motor y la migración conocen las mismas claves derivadas', () => {
  /**
   * El seed se acota al `insert`, no a todo el archivo: más abajo `rrhh_proceso_tareas` repite el
   * mismo CHECK `clase in ('derivada','ticket','declarativa')`, y leer de ahí colaba 'ticket' como
   * si fuera una clave derivada. Lo cazó este test la primera vez que corrió.
   */
  function seedDeLaPlantilla(): string {
    const sql = readFileSync('supabase/migrations/20260823000000_rrhh_procesos.sql', 'utf8')
    const ini = sql.indexOf('insert into rrhh_plantilla_tareas')
    expect(ini).toBeGreaterThan(-1)
    const fin = sql.indexOf(';', ini)
    return sql.slice(ini, fin)
  }

  /**
   * La migración de onboarding (20261216) resiembra pasos y agrega `expediente_completo` como derivada
   * del carril de RRHH. Se acota igual: solo el `insert … select … from (values …)`.
   */
  function seedDeOnboarding(): string {
    const sql = readFileSync('supabase/migrations/20261216000000_rrhh_onboarding_soportes.sql', 'utf8')
    const ini = sql.indexOf('insert into rrhh_plantilla_tareas')
    expect(ini).toBeGreaterThan(-1)
    const fin = sql.indexOf('on conflict', ini)
    expect(fin).toBeGreaterThan(ini)
    return sql.slice(ini, fin)
  }

  /**
   * La migración 20261222 no inserta: hace un `update … set clase = 'derivada' … where … clave = '…'`
   * sobre `contrato_firmado`. Se acota a esa sentencia (del `update` al `;`) y las claves se leen de su
   * `where`, pero SOLO si la sentencia de verdad deja la clase en 'derivada'.
   */
  function clavesDeContratoDerivado(): string[] {
    const sql = readFileSync('supabase/migrations/20261222000000_rrhh_onboarding_contrato_derivado.sql', 'utf8')
    const ini = sql.indexOf('update rrhh_plantilla_tareas')
    expect(ini).toBeGreaterThan(-1)
    const fin = sql.indexOf(';', ini)
    expect(fin).toBeGreaterThan(ini)
    const update = sql.slice(ini, fin)
    expect(update).toMatch(/set\s+clase\s*=\s*'derivada'/)
    return [...update.matchAll(/clave\s*=\s*'([a-z_]+)'/g)].map(m => m[1])
  }

  it('coinciden exactamente', () => {
    const enSql = new Set([
      ...[...(seedDeLaPlantilla() + seedDeOnboarding()).matchAll(/'derivada',\s*'([a-z_]+)'/g)].map(m => m[1]),
      ...clavesDeContratoDerivado(),
    ])
    expect(enSql.size).toBeGreaterThan(0)
    expect([...enSql].sort()).toEqual([...CLAVES_DERIVADAS].sort())
  })

  /** Y las dos que bloquean una baja son derivadas, no casillas. */
  it('las dos tareas que bloquean el cierre son derivadas', () => {
    // Las filas del seed con `true, true` al final del par (obligatoria, bloquea_cierre).
    const bloqueantes = [...seedDeLaPlantilla().matchAll(/'(derivada|ticket|declarativa)',\s*'([a-z_]+)'[^\n]*true,\s*true,/g)]
    expect(bloqueantes.map(m => m[2]).sort()).toEqual(['equipos_devueltos', 'licencias_revocadas'])
    expect(bloqueantes.every(m => m[1] === 'derivada')).toBe(true)
  })
})

// ── Los filtros de la bandeja ──────────────────────────────────────────────────

describe('agruparProcesos', () => {
  const p = (estadoReal: EstadoProceso) => ({ estadoReal })
  const LISTA = [
    p('abierto'), p('abierto'), p('bloqueado'), p('completado'), p('cancelado'),
  ]

  it('"en curso" son los abiertos MÁS los bloqueados', () => {
    expect(agruparProcesos(LISTA).en_curso).toHaveLength(3)
  })

  it('"bloqueados" es un subconjunto de "en curso", no una partición aparte', () => {
    // Son preguntas distintas: "¿qué está abierto?" y "¿qué está trabado?". Sacar los bloqueados
    // de "en curso" haría que la primera pestaña mienta sobre cuánto trabajo hay.
    const g = agruparProcesos(LISTA)
    expect(g.bloqueados).toHaveLength(1)
    expect(g.en_curso.length).toBeGreaterThan(g.bloqueados.length)
  })

  it('"ingresos" y "salidas" reparten por tipo, en cualquier estado', () => {
    const t = (tipo: 'onboarding' | 'offboarding', estadoReal: EstadoProceso) => ({ tipo, estadoReal })
    const g = agruparProcesos([
      t('onboarding', 'abierto'), t('onboarding', 'completado'), t('offboarding', 'bloqueado'), t('offboarding', 'cancelado'),
    ])
    expect(g.ingresos).toHaveLength(2)
    expect(g.salidas).toHaveLength(2)
    expect(g.todos).toHaveLength(4)
  })

  it('"cerrados" son los completados y los cancelados', () => {
    expect(agruparProcesos(LISTA).cerrados).toHaveLength(2)
  })

  it('"en curso" y "cerrados" sí parten la lista sin solaparse', () => {
    const g = agruparProcesos(LISTA)
    expect(g.en_curso.length + g.cerrados.length).toBe(LISTA.length)
  })

  it('"todos" son todos', () => {
    expect(agruparProcesos(LISTA).todos).toHaveLength(LISTA.length)
  })

  it('"todos" es una COPIA: mutarla no toca la lista original', () => {
    const original = [p('abierto')]
    agruparProcesos(original).todos.push(p('cancelado'))
    expect(original).toHaveLength(1)
  })

  it('con la lista vacía los cuatro filtros están vacíos', () => {
    const g = agruparProcesos([])
    for (const f of FILTROS_PROCESO) expect(g[f]).toEqual([])
  })

  it('devuelve una entrada por cada filtro declarado', () => {
    // Si mañana se agrega un filtro y no se agrupa, la pestaña quedaría con `undefined.length`.
    const g = agruparProcesos(LISTA)
    for (const f of FILTROS_PROCESO) expect(Array.isArray(g[f])).toBe(true)
  })
})

describe('esFiltroProceso', () => {
  it('acepta los cuatro declarados', () => {
    for (const f of FILTROS_PROCESO) expect(esFiltroProceso(f)).toBe(true)
  })

  it('rechaza cualquier otra cosa, incluido undefined', () => {
    // Es lo que impide que `?ver=<cualquier cosa>` deje la pantalla sin lista.
    expect(esFiltroProceso('todas')).toBe(false)
    expect(esFiltroProceso(undefined)).toBe(false)
    expect(esFiltroProceso('')).toBe(false)
  })
})

describe('ETIQUETA_FILTRO', () => {
  it('nombra los cuatro: una pestaña sin etiqueta saldría vacía', () => {
    for (const f of FILTROS_PROCESO) expect(ETIQUETA_FILTRO[f]).toBeTruthy()
  })
})

describe('subida y firma — el documento y la firma son la realidad', () => {
  const subida = (cambios: Partial<TareaProceso> = {}) =>
    tarea({ clase: 'subida', clave: 'dni', tipoDocumento: 'dni', ...cambios })
  const firma = (cambios: Partial<TareaProceso> = {}) =>
    tarea({ clase: 'firma', clave: 'contrato', tipoDocumento: 'contrato', ...cambios })

  it('una tarea de subida sin documento está pendiente', () => {
    const t = subida()
    const [r] = resolverTareas([t], VACIA)
    expect(r!.estado).toBe('pendiente')
  })

  it('una tarea de subida con documento está completada', () => {
    const t = subida()
    const [r] = resolverTareas([t], { ...VACIA, tareasConDocumento: [t.id] })
    expect(r!.estado).toBe('completada')
  })

  it('una de firma sin solicitud firmada está pendiente', () => {
    const t = firma()
    // Un documento subido NO firma: solo cuenta la solicitud firmada.
    const [r] = resolverTareas([t], { ...VACIA, tareasConDocumento: [t.id] })
    expect(r!.estado).toBe('pendiente')
  })

  it('una de firma con solicitud firmada está completada', () => {
    const t = firma()
    const [r] = resolverTareas([t], { ...VACIA, tareasFirmadas: [t.id] })
    expect(r!.estado).toBe('completada')
  })

  it('las de subida y firma no cuentan como no_comprobable', () => {
    const ts = [subida(), firma()]
    const rs = resolverTareas(ts, VACIA)
    expect(rs.every(r => r.estado !== 'no_comprobable')).toBe(true)
    expect(avance(rs).noComprobables).toBe(0)
  })

  it('su casilla completada se ignora: solo manda el documento o la firma', () => {
    const rs = resolverTareas([subida({ completada: true }), firma({ completada: true })], VACIA)
    expect(rs.map(r => r.estado)).toEqual(['pendiente', 'pendiente'])
  })

  it('puedeCerrar bloquea si queda una subida obligatoria pendiente', () => {
    const t = subida({ titulo: 'Copia del DNI' })
    const r = puedeCerrar(resolverTareas([t], VACIA), [])
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('Copia del DNI')
    const ok = puedeCerrar(resolverTareas([t], { ...VACIA, tareasConDocumento: [t.id] }), [])
    expect(ok.ok).toBe(true)
  })
})

describe('agruparAltas', () => {
  const HOY = '2026-12-15'
  const alta = (id: string, estadoReal: EstadoProceso, diasRestantes: number | null, cerrado_el: string | null = null, tipo: 'onboarding' | 'offboarding' = 'onboarding') =>
    ({ id, tipo, estadoReal, diasRestantes, cerrado_el })
  const ids = (l: { id: string }[]) => l.map(x => x.id)

  it('expone las pestañas, sus etiquetas y su guarda', () => {
    expect([...PESTANAS_ALTA]).toEqual(['entra_pronto', 'en_curso', 'cerradas'])
    expect(ETIQUETA_PESTANA_ALTA).toEqual({ entra_pronto: 'Entra pronto', en_curso: 'En curso', cerradas: 'Cerradas' })
    expect(esPestanaAlta('cerradas')).toBe(true)
    expect(esPestanaAlta('todos')).toBe(false)
    expect(esPestanaAlta(undefined)).toBe(false)
  })

  it('ignora las bajas', () => {
    const g = agruparAltas([alta('b', 'abierto', 1, null, 'offboarding'), alta('c', 'completado', null, '2026-12-01', 'offboarding')], HOY)
    expect(PESTANAS_ALTA.flatMap(p => g[p])).toEqual([])
  })

  it('entra_pronto: abierto o bloqueado a 14 días o menos, incluidos los vencidos', () => {
    const g = agruparAltas([
      alta('a', 'abierto', 14), alta('b', 'bloqueado', -3), alta('c', 'abierto', 15), alta('d', 'abierto', 0),
    ], HOY)
    expect(ids(g.entra_pronto)).toEqual(['b', 'd', 'a'])
    expect(ids(g.en_curso)).toEqual(['c'])
  })

  it('en_curso: más de 14 días o sin fecha, con la sin fecha al final', () => {
    const g = agruparAltas([alta('n', 'abierto', null), alta('z', 'bloqueado', 40), alta('y', 'abierto', 20)], HOY)
    expect(ids(g.en_curso)).toEqual(['y', 'z', 'n'])
    expect(g.entra_pronto).toEqual([])
  })

  it('cerradas: completadas o canceladas dentro de 90 días; verTodas incluye las viejas', () => {
    const lista = [
      alta('r', 'completado', null, '2026-12-01T10:00:00Z'),
      alta('l', 'cancelado', null, '2026-09-16'),
      alta('v', 'completado', null, '2026-09-15'),
      alta('s', 'cancelado', null, null),
    ]
    expect(ids(agruparAltas(lista, HOY).cerradas)).toEqual(['r', 'l'])
    expect(ids(agruparAltas(lista, HOY, true).cerradas)).toEqual(['r', 'l', 'v', 's'])
  })

  it('una alta con todo listo pero sin cerrar sigue abierta: espera el botón Cerrar de RRHH', () => {
    const g = agruparAltas([
      alta('vencida', 'completado', -2),
      alta('lejana', 'completado', 30),
      alta('sinfecha', 'completado', null),
      alta('cerrada', 'completado', 5, '2026-12-10'),
    ], HOY)
    expect(ids(g.entra_pronto)).toEqual(['vencida'])
    expect(ids(g.en_curso)).toEqual(['lejana', 'sinfecha'])
    expect(ids(g.cerradas)).toEqual(['cerrada'])
    expect(ids(agruparAltas([alta('vencida', 'completado', -2)], HOY, true).cerradas)).toEqual([])
  })

  it('una cancelada sin fecha de cierre no aparece como abierta', () => {
    const g = agruparAltas([alta('x', 'cancelado', -2, null)], HOY)
    expect(PESTANAS_ALTA.flatMap(p => g[p])).toEqual([])
  })

  it('cerradas: la más reciente primero', () => {
    const g = agruparAltas([alta('a', 'completado', null, '2026-10-01'), alta('b', 'completado', null, '2026-12-10')], HOY)
    expect(ids(g.cerradas)).toEqual(['b', 'a'])
  })
})

describe('faltanPorCarril', () => {
  const r = (carril: 'rrhh' | 'it', obligatoria: boolean, estado: TareaResuelta['estado']) =>
    ({ ...tarea({ carril, obligatoria }), estado }) as TareaResuelta

  it('sin tareas no falta nada', () => {
    expect(faltanPorCarril([])).toEqual({ rrhh: 0, it: 0 })
  })

  it('cuenta solo obligatorias no completadas, por carril', () => {
    const lista = [
      r('rrhh', true, 'pendiente'), r('rrhh', true, 'completada'), r('rrhh', false, 'pendiente'),
      r('it', true, 'pendiente'), r('it', true, 'pendiente'), r('it', false, 'completada'),
    ]
    expect(faltanPorCarril(lista)).toEqual({ rrhh: 1, it: 2 })
  })

  it('una tarea no comprobable cuenta como faltante', () => {
    expect(faltanPorCarril([r('it', true, 'no_comprobable')])).toEqual({ rrhh: 0, it: 1 })
  })
})

describe('resolverVista', () => {
  const r = (ver?: string, pestana?: string, n = 0) => resolverVista({ ver, pestana, entraProntoCuenta: n })

  it('por defecto abre «Entra pronto» si tiene filas, si no «En curso»', () => {
    expect(r(undefined, undefined, 2)).toMatchObject({ activa: 'entra_pronto', filtro: null, etiqueta: 'Entra pronto' })
    expect(r(undefined, undefined, 0)).toMatchObject({ activa: 'en_curso', filtro: null, etiqueta: 'En curso' })
  })

  it('pestana gana sobre ver', () => {
    expect(r('salidas', 'cerradas', 0)).toMatchObject({ activa: 'cerradas', filtro: null })
    expect(r('bloqueados', 'en_curso', 5)).toMatchObject({ activa: 'en_curso', filtro: null })
  })

  it('ver=salidas abre Bajas', () => {
    expect(r('salidas')).toMatchObject({ activa: 'bajas', filtro: 'salidas', etiqueta: 'Salidas' })
  })

  it('ver=todas no es un filtro heredado: solo ensancha Cerradas y se conserva con pestana=cerradas', () => {
    expect(r('todas', 'cerradas')).toMatchObject({ activa: 'cerradas', filtro: null, verTodas: true })
    expect(r(undefined, 'cerradas').verTodas).toBe(false)
    expect(r('todas', undefined, 0)).toMatchObject({ activa: 'en_curso', filtro: null, verTodas: true })
  })

  it.each(['bloqueados', 'cerrados', 'todos', 'ingresos', 'en_curso'] as const)('el filtro heredado %s sigue resolviendo, sin pestaña resaltada', v => {
    expect(r(v, undefined, 3)).toMatchObject({ activa: null, filtro: v, etiqueta: ETIQUETA_FILTRO[v] })
  })

  it('un valor desconocido cae en el predeterminado', () => {
    expect(r('zzz', 'yyy', 1)).toMatchObject({ activa: 'entra_pronto', filtro: null })
    expect(r('zzz', undefined, 0)).toMatchObject({ activa: 'en_curso', filtro: null })
  })
})
