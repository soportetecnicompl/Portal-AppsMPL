import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * Propiedades estructurales de las acciones de solicitudes.
 *
 * La más importante es el ORDEN de las dos escrituras al aprobar. Es una decisión razonada que un
 * refactor bienintencionado podría invertir —"primero marco aprobada, después materializo"— y esa
 * inversión no rompe ningún test de comportamiento: produce el fallo silencioso de una solicitud
 * aprobada que la planilla no ve.
 */
describe('las acciones de solicitudes', () => {
  const fuente = readFileSync('lib/rrhh/solicitudes-actions.ts', 'utf8')

  function bloque(nombre: string): string {
    const i = fuente.indexOf(`export async function ${nombre}`)
    expect(i, `no existe la acción ${nombre}`).toBeGreaterThan(-1)
    const j = fuente.indexOf('\nexport async function ', i + 1)
    return fuente.slice(i, j === -1 ? undefined : j)
  }

  /** Solo el código: los comentarios explican el orden y no cuentan como implementación. */
  function codigo(texto: string): string {
    return texto.split('\n')
      .filter(l => {
        const t = l.trimStart()
        return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
      })
      .join('\n')
  }

  /**
   * La lista explícita obliga a que agregar una acción sea un acto consciente: cuando este test
   * falla por una acción nueva, la pregunta a responder es si llama al guard antes de escribir.
   */
  it('encuentra las cuatro acciones', () => {
    for (const n of ['crearSolicitud', 'resolverSolicitud', 'registrarAusenciaDirecta', 'cargarSaldoInicial']) {
      expect(fuente).toContain(`export async function ${n}`)
    }
  })

  it('toda acción llama al guard antes de escribir', () => {
    for (const n of ['crearSolicitud', 'resolverSolicitud', 'registrarAusenciaDirecta', 'cargarSaldoInicial']) {
      const c = codigo(bloque(n))
      const guard = c.indexOf('await requireRrhhPerms()')
      expect(guard, `${n} no llama al guard`).toBeGreaterThan(-1)
      for (const efecto of ['.insert(', '.upsert(', '.update(', '.delete(']) {
        const pos = c.indexOf(efecto)
        if (pos === -1) continue
        expect(guard, `${n}: ${efecto} aparece antes del guard`).toBeLessThan(pos)
      }
    }
  })

  /**
   * EL ORDEN. Las ausencias van ANTES del cambio de estado.
   *
   * Al revés, un fallo en medio deja una solicitud aprobada sin ausencias: la planilla no ve la
   * falta y el saldo no la descuenta, sin ningún error. Así, un fallo deja ausencias con la
   * solicitud pendiente, que el saldo ya cuenta y que reintentar completa.
   */
  it('resolverSolicitud materializa las ausencias ANTES de cambiar el estado', () => {
    const c = codigo(bloque('resolverSolicitud'))

    // Se busca el `.upsert(` y no `.from('rrhh_ausencias')`: la tabla se menciona DOS veces en
    // esta acción —el upsert que materializa y el delete que revierte al cancelar— y un
    // `indexOf` de la tabla encontraría el delete, que va antes del update de la solicitud.
    // Con eso, el test pasaba incluso con el orden invertido. Se comprobó rompiéndolo.
    const materializa = c.indexOf('.upsert(')
    const cambiaEstado = c.indexOf('.update(')

    expect(c.split('.upsert(').length - 1, 'se esperaba un solo upsert en esta acción').toBe(1)
    expect(materializa, 'no materializa ausencias').toBeGreaterThan(-1)
    expect(cambiaEstado, 'no actualiza la solicitud').toBeGreaterThan(-1)
    expect(materializa, 'el estado se cambia antes de materializar').toBeLessThan(cambiaEstado)
  })

  /**
   * El upsert con ignoreDuplicates es lo que hace idempotente el reintento. Sin él, reintentar una
   * aprobación que falló a mitad de camino daría error de unique y quedaría trabada.
   */
  it('la materialización es idempotente', () => {
    const c = codigo(bloque('resolverSolicitud'))
    expect(c).toContain('ignoreDuplicates: true')
    expect(c).toContain("onConflict: 'employee_id,fecha,tipo'")
  })

  it('cancelar una aprobada revierte sus ausencias', () => {
    const c = codigo(bloque('resolverSolicitud'))
    expect(c).toContain(".delete()")
    expect(c).toContain("eq('solicitud_id'")
  })

  /**
   * Revalidar al aprobar y no solo al solicitar: entre las dos cosas puede haberse aprobado otra
   * solicitud de la misma persona, y la aprobación es el momento en que el saldo se compromete.
   */
  it('la aprobación revalida el saldo', () => {
    const c = codigo(bloque('resolverSolicitud'))
    expect(c).toContain('saldoDisponible(')
  })

  it('crear y aprobar rechazan el rango si faltan feriados del año', () => {
    for (const n of ['crearSolicitud', 'resolverSolicitud', 'registrarAusenciaDirecta']) {
      expect(codigo(bloque(n)), `${n} no valida el rango`).toContain('diasDelRango(')
    }
  })

  /** La decisión de derivar: no se guarda la atribución a período, se calcula al leer. */
  it('no guarda periodo_id: el motor lo atribuye FIFO al leer', () => {
    expect(codigo(bloque('resolverSolicitud'))).toContain('periodo_id: null')
  })
})
