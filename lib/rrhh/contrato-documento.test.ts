import { describe, it, expect } from 'vitest'
import {
  MARCADORES, listoParaEnviar, marcaDeFaltante, montoDeContrato, puedeFirmar, resolverPlantilla,
} from './contrato-documento'

const COMPLETOS = {
  colaborador: 'Ana María Pérez',
  identidad: '0801-1990-12345',
  empresa: 'MPL Asesores',
  puesto: 'Ejecutiva de Cuenta',
  salario: '25,000.00',
  moneda: 'HNL',
  fecha_inicio: '2026-10-01',
}

describe('resolverPlantilla', () => {
  it('reemplaza los marcadores por su valor', () => {
    const r = resolverPlantilla('{{colaborador}} ocupa el puesto de {{puesto}}.', COMPLETOS)
    expect(r.cuerpo).toBe('Ana María Pérez ocupa el puesto de Ejecutiva de Cuenta.')
    expect(r.faltantes).toEqual([])
    expect(r.desconocidos).toEqual([])
  })

  it('tolera espacios adentro del marcador', () => {
    expect(resolverPlantilla('{{ colaborador }}', COMPLETOS).cuerpo).toBe('Ana María Pérez')
  })

  it('no distingue mayúsculas en la clave', () => {
    expect(resolverPlantilla('{{COLABORADOR}}', COMPLETOS).cuerpo).toBe('Ana María Pérez')
  })

  it('reemplaza todas las apariciones, no sólo la primera', () => {
    const r = resolverPlantilla('{{puesto}} y otra vez {{puesto}}', COMPLETOS)
    expect(r.cuerpo).toBe('Ejecutiva de Cuenta y otra vez Ejecutiva de Cuenta')
  })

  /**
   * ── La regla que sostiene todo lo demás ──
   * Un `{{identidad}}` sin cargar que se resolviera a cadena vacía haría que el contrato dijera
   * "con identidad número " y alguien lo firmaría sin notarlo.
   */
  it('un dato faltante deja una marca VISIBLE, nunca un blanco', () => {
    const r = resolverPlantilla('Identidad: {{identidad}}.', { colaborador: 'Ana' })
    expect(r.cuerpo).toBe(`Identidad: ${marcaDeFaltante('identidad')}.`)
    expect(r.cuerpo).not.toBe('Identidad: .')
    expect(r.faltantes).toEqual(['identidad'])
  })

  it('un dato vacío, en blanco o nulo cuenta como faltante', () => {
    for (const valor of ['', '   ', null, undefined]) {
      const r = resolverPlantilla('{{identidad}}', { identidad: valor })
      expect(r.faltantes, `con ${JSON.stringify(valor)}`).toEqual(['identidad'])
    }
  })

  /** Un contrato firmado con `{{colaboradr}}` impreso en el medio es peor que uno no generado. */
  it('un marcador mal tecleado se reporta, no se deja pasar como literal', () => {
    const r = resolverPlantilla('{{colaboradr}} firma', COMPLETOS)
    expect(r.desconocidos).toEqual(['colaboradr'])
    expect(r.cuerpo).not.toContain('{{colaboradr}}')
    expect(r.cuerpo).toContain('DESCONOCIDO')
  })

  it('reporta cada marcador una sola vez aunque aparezca varias', () => {
    const r = resolverPlantilla('{{identidad}} {{identidad}} {{xyz}} {{xyz}}', {})
    expect(r.faltantes).toEqual(['identidad'])
    expect(r.desconocidos).toEqual(['xyz'])
  })

  it('lista los marcadores que sí resolvió, para la vista previa', () => {
    const r = resolverPlantilla('{{colaborador}} · {{puesto}} · {{identidad}}', {
      colaborador: 'Ana', puesto: 'Ejecutiva',
    })
    expect(r.usados).toEqual(['colaborador', 'puesto'])
    expect(r.faltantes).toEqual(['identidad'])
  })

  it('un texto sin marcadores pasa igual', () => {
    expect(resolverPlantilla('Texto plano.', {}).cuerpo).toBe('Texto plano.')
  })

  /** Los datos son texto libre: si trajeran llaves, no se pueden reinterpretar como marcador. */
  it('un valor que contiene llaves no vuelve a resolverse', () => {
    const r = resolverPlantilla('{{colaborador}}', { colaborador: '{{identidad}}', identidad: 'X' })
    expect(r.cuerpo).toBe('{{identidad}}')
    expect(r.faltantes).toEqual([])
  })

  it('cada marcador del catálogo se resuelve de verdad', () => {
    const todos = Object.fromEntries(MARCADORES.map(m => [m.clave, `valor-${m.clave}`]))
    const plantilla = MARCADORES.map(m => `{{${m.clave}}}`).join(' ')
    const r = resolverPlantilla(plantilla, todos)
    expect(r.faltantes).toEqual([])
    expect(r.desconocidos).toEqual([])
    expect(r.usados).toHaveLength(MARCADORES.length)
  })
})

describe('listoParaEnviar', () => {
  it('sí cuando no falta nada', () => {
    expect(listoParaEnviar(resolverPlantilla('{{colaborador}}', COMPLETOS))).toBe(true)
  })

  it('no mientras falte un dato', () => {
    expect(listoParaEnviar(resolverPlantilla('{{identidad}}', {}))).toBe(false)
  })

  it('no con un marcador desconocido', () => {
    expect(listoParaEnviar(resolverPlantilla('{{inventado}}', COMPLETOS))).toBe(false)
  })

  /** La plantilla se siembra vacía: sin texto no hay contrato que firmar, hay un papel en blanco. */
  it('no con la plantilla vacía', () => {
    expect(listoParaEnviar(resolverPlantilla('', COMPLETOS))).toBe(false)
    expect(listoParaEnviar(resolverPlantilla('   \n  ', COMPLETOS))).toBe(false)
  })
})

describe('montoDeContrato', () => {
  it('formatea con separador de miles y dos decimales', () => {
    expect(montoDeContrato(25000)).toBe('25,000.00')
    expect(montoDeContrato(1234.5)).toBe('1,234.50')
  })

  it('sin salario devuelve vacío, que el resolvedor cuenta como faltante', () => {
    for (const v of [null, undefined, NaN]) {
      expect(montoDeContrato(v)).toBe('')
    }
    expect(resolverPlantilla('{{salario}}', { salario: montoDeContrato(null) }).faltantes)
      .toEqual(['salario'])
  })

  it('el cero es un monto, no una ausencia', () => {
    expect(montoDeContrato(0)).toBe('0.00')
  })
})

describe('puedeFirmar', () => {
  const base = {
    estado: 'enviado' as const,
    esElTitular: true,
    nombreDelContrato: 'Ana María Pérez',
    nombreTecleado: 'Ana María Pérez',
  }

  it('el titular firma escribiendo su nombre', () => {
    expect(puedeFirmar(base)).toEqual({ ok: true })
  })

  /** Quién firma lo prueba la sesión, no el texto tecleado. */
  it('nadie firma el contrato de otro', () => {
    const r = puedeFirmar({ ...base, esElTitular: false })
    expect(r).toMatchObject({ ok: false, motivo: 'no_es_el_titular' })
  })

  it('un contrato ya firmado no se vuelve a firmar', () => {
    expect(puedeFirmar({ ...base, estado: 'firmado' })).toMatchObject({ ok: false, motivo: 'ya_firmado' })
  })

  /**
   * El nombre no agrega prueba, agrega INTENCIÓN: la diferencia entre un clic distraído y el gesto
   * de firmar. Por eso se compara con tolerancia — rechazar "jose perez" por la tilde convertiría
   * el gesto en un trámite.
   */
  it('tolera mayúsculas, tildes y espacios de más', () => {
    for (const tecleado of ['ANA MARIA PEREZ', '  ana   maria   perez  ', 'Ana Maria Pérez']) {
      expect(puedeFirmar({ ...base, nombreTecleado: tecleado }), tecleado).toEqual({ ok: true })
    }
  })

  it('no tolera un nombre distinto', () => {
    expect(puedeFirmar({ ...base, nombreTecleado: 'Ana Pérez' }))
      .toMatchObject({ ok: false, motivo: 'nombre_no_coincide' })
  })

  it('un nombre en blanco no es una firma', () => {
    for (const vacio of ['', '   ']) {
      expect(puedeFirmar({ ...base, nombreTecleado: vacio })).toMatchObject({ ok: false, motivo: 'sin_nombre' })
    }
  })

  /** El orden importa: a quien no es el titular se le dice eso, no que le falta el nombre. */
  it('la razón que se da es la primera que aplica', () => {
    expect(puedeFirmar({ ...base, esElTitular: false, nombreTecleado: '' }))
      .toMatchObject({ motivo: 'no_es_el_titular' })
  })

  it('cada rechazo trae una explicación en palabras', () => {
    const r = puedeFirmar({ ...base, nombreTecleado: 'otro' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.explicacion.length).toBeGreaterThan(10)
  })
})
