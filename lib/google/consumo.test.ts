import { describe, it, expect } from 'vitest'
import { contarPorSku, consumoDeLicencia, unirSkus, usoDeLicencia, puestosDeLicencia, FUENTE_EN_LINEA, FUENTE_DE_PUESTOS_EN_LINEA } from './consumo'
import type { SkuAsignado } from './licencias'

const asignado = (skuId: string | null): SkuAsignado => ({ skuId, skuName: 'X' })

describe('contarPorSku', () => {
  it('cuenta una por persona', () => {
    const r = contarPorSku(new Map([
      ['a@mpl.hn', asignado('SKU-1')],
      ['b@mpl.hn', asignado('SKU-1')],
      ['c@mpl.hn', asignado('SKU-2')],
    ]))

    expect(r.get('SKU-1')).toBe(2)
    expect(r.get('SKU-2')).toBe(1)
  })

  // La mayoría de las licencias no son de Google, y un SKU que nadie tiene no aparece en el
  // conteo: pedirlo da `undefined`, no 0.
  it('un SKU que nadie tiene no aparece, y pedirlo da undefined', () => {
    const r = contarPorSku(new Map())
    expect(r.get('SKU-1')).toBeUndefined()
    expect(r.size).toBe(0)
  })

  // `null` es el caso real: es lo que `asignacionesDeTenant` guarda cuando Google no manda el id.
  it('ignora las asignaciones con skuId null', () => {
    const r = contarPorSku(new Map([['a@mpl.hn', asignado(null)]]))
    expect(r.size).toBe(0)
  })

  // Cadena vacía no debería llegar nunca (el tipo no la produce), pero si llegara no puede
  // contarse como un SKU llamado ''.
  it('ignora también un skuId vacío', () => {
    const r = contarPorSku(new Map([['a@mpl.hn', { skuId: '', skuName: 'X' } as unknown as SkuAsignado]]))
    expect(r.size).toBe(0)
  })

  it('las que no tienen id no restan ni suman a las que sí', () => {
    const r = contarPorSku(new Map([
      ['a@mpl.hn', asignado(null)],
      ['b@mpl.hn', asignado('SKU-1')],
    ]))
    expect(r.get('SKU-1')).toBe(1)
    expect(r.size).toBe(1)
  })
})

describe('unirSkus', () => {
  it('une las dos fuentes: un SKU que sólo está en el portal también se ofrece', () => {
    // El caso normal: la empresa compró 10 puestos de un plan nuevo y todavía no se los dio a
    // nadie. Google no lo reporta (no hay asignaciones), pero el operador ya lo declaró.
    const r = unirSkus(
      [{ skuId: '1010020020', skuName: 'Enterprise Plus' }],
      [{ skuId: '1010020027', skuName: 'Workspace Business Standard' }],
    )

    expect(r).toEqual([
      { skuId: '1010020020', skuName: 'Enterprise Plus' },
      { skuId: '1010020027', skuName: 'Workspace Business Standard' },
    ])
  })

  it('deduplica por skuId', () => {
    const r = unirSkus(
      [{ skuId: '1', skuName: 'A' }, { skuId: '1', skuName: 'A' }],
      [{ skuId: '1', skuName: 'a mano' }, { skuId: '1', skuName: 'a mano' }],
    )
    expect(r).toHaveLength(1)
  })

  it('si Google conoce el SKU, usa el nombre de Google', () => {
    const r = unirSkus(
      [{ skuId: '1', skuName: 'Nombre de Google' }],
      [{ skuId: '1', skuName: 'Lo que escribió el operador' }],
    )
    expect(r).toEqual([{ skuId: '1', skuName: 'Nombre de Google' }])
  })

  // Google a veces manda el id sin el nombre (`skuName` cae a ''): ahí el del portal es mejor.
  it('si Google no trae el nombre, cae al del portal', () => {
    const r = unirSkus(
      [{ skuId: '1', skuName: '' }],
      [{ skuId: '1', skuName: 'Lo que escribió el operador' }],
    )
    expect(r).toEqual([{ skuId: '1', skuName: 'Lo que escribió el operador' }])
  })

  it('descarta lo que no tiene skuId, venga de donde venga', () => {
    const r = unirSkus(
      [{ skuId: null, skuName: 'Sin id' }],
      [{ skuId: '', skuName: 'Vacío' }, { skuId: null, skuName: 'Adobe' }],
    )
    expect(r).toEqual([])
  })

  it('sin ninguna fuente, lista vacía', () => {
    expect(unirSkus([], [])).toEqual([])
  })
})

describe('consumoDeLicencia', () => {
  const consumo = { 'emp-1': { 'SKU-1': 7 }, 'emp-2': { 'SKU-1': 2 } }

  it('devuelve lo contado para el SKU de esa licencia', () => {
    expect(consumoDeLicencia(consumo, { empresa_id: 'emp-1', google_sku_id: 'SKU-1' })).toBe(7)
  })

  // Dos empresas pueden tener el mismo SKU (los ids de producto son de Google, no de una
  // empresa). Cada una cuenta sobre SU tenant: nunca se mezclan.
  it('dos empresas con el mismo SKU no comparten conteo', () => {
    expect(consumoDeLicencia(consumo, { empresa_id: 'emp-2', google_sku_id: 'SKU-1' })).toBe(2)
  })

  it('una licencia sin SKU (Adobe) no tiene consumo: null, no 0', () => {
    expect(consumoDeLicencia(consumo, { empresa_id: 'emp-1', google_sku_id: null })).toBeNull()
  })

  it('un SKU que nadie tiene todavía no tiene consumo: null, no 0', () => {
    expect(consumoDeLicencia(consumo, { empresa_id: 'emp-1', google_sku_id: 'SKU-9' })).toBeNull()
  })

  it('una empresa sin dato (Google no contestó, o sin tenant) no tiene consumo', () => {
    expect(consumoDeLicencia(consumo, { empresa_id: 'emp-3', google_sku_id: 'SKU-1' })).toBeNull()
    expect(consumoDeLicencia({}, { empresa_id: 'emp-1', google_sku_id: 'SKU-1' })).toBeNull()
  })

  // El campo "Otro (escribirlo)" deja escribir cualquier cosa como SKU, así que `google_sku_id` es
  // texto libre. Con un objeto plano, `consumo[emp]['constructor']` devuelve la función `Object`
  // heredada del prototipo, no un conteo: la vista pintaba su texto donde iba un número.
  it.each(['constructor', 'toString', 'hasOwnProperty', '__proto__', 'valueOf'])(
    'un SKU llamado %s no tiene consumo (no se lee del prototipo)',
    sku => {
      expect(consumoDeLicencia(consumo, { empresa_id: 'emp-1', google_sku_id: sku })).toBeNull()
    },
  )

  it('una empresa llamada como una propiedad del prototipo no tiene consumo', () => {
    expect(consumoDeLicencia({}, { empresa_id: 'constructor', google_sku_id: 'SKU-1' })).toBeNull()
  })

  it('un conteo propio con ese mismo nombre sí se devuelve', () => {
    expect(consumoDeLicencia({ 'emp-1': { constructor: 3 } }, { empresa_id: 'emp-1', google_sku_id: 'constructor' })).toBe(3)
  })
})

const lic = (extra: Partial<{ empresa_id: string; google_sku_id: string | null; assigned_count: number; total_units: number }> = {}) => ({
  empresa_id: 'emp-1', google_sku_id: 'SKU-1', assigned_count: 0, total_units: 10, ...extra,
})

describe('usoDeLicencia', () => {
  it('con SKU y dato de Google, manda Google y reemplaza al registro del portal', () => {
    expect(usoDeLicencia(lic({ assigned_count: 0 }), { 'emp-1': { 'SKU-1': 10 } }))
      .toEqual({ usadas: 10, fuente: 'google' })
  })

  it('con SKU pero sin dato de Google, cae al portal y lo dice', () => {
    expect(usoDeLicencia(lic({ assigned_count: 3 }), { 'emp-1': {} }))
      .toEqual({ usadas: 3, fuente: 'portal-sin-google' })
    expect(usoDeLicencia(lic({ assigned_count: 3 }), {}))
      .toEqual({ usadas: 3, fuente: 'portal-sin-google' })
  })

  it('sin SKU (Adobe y compañía), el portal es la única fuente', () => {
    expect(usoDeLicencia(lic({ google_sku_id: null, assigned_count: 4 }), { 'emp-1': { 'SKU-1': 9 } }))
      .toEqual({ usadas: 4, fuente: 'portal' })
  })

  it('el consumo es por empresa: el mismo SKU en otra empresa no cuenta', () => {
    expect(usoDeLicencia(lic({ empresa_id: 'emp-2' }), { 'emp-1': { 'SKU-1': 10 } }).fuente)
      .toBe('portal-sin-google')
  })
})

describe('puestosDeLicencia', () => {
  // El caso que motivó todo: el padrón interno dice que sobran 7, Google dice que está llena.
  it('Google dice llena y el portal dice que sobran: está llena', () => {
    const p = puestosDeLicencia(lic({ assigned_count: 3, total_units: 10 }), { 'emp-1': { 'SKU-1': 10 } })
    expect(p).toEqual({ usadas: 10, disponibles: 0, llena: true, fuente: 'google' })
  })

  // El servidor cuenta el cupo contra el padrón (`assignLicense` y el trigger
  // `license_assignments_cupo`), no contra Google. Ofrecer lo que el servidor va a rechazar es
  // prometer algo falso: se ofrece sólo si las DOS fuentes tienen lugar.
  it('Google dice que sobran y el portal dice que está llena: NO se ofrece, y lo limita el portal', () => {
    const p = puestosDeLicencia(lic({ assigned_count: 10, total_units: 10 }), { 'emp-1': { 'SKU-1': 4 } })
    expect(p).toMatchObject({ disponibles: 0, llena: true, fuente: 'portal-limita' })
  })

  it('las dos tienen lugar: lo que queda es lo de la que tiene MENOS, y se etiqueta con ésa', () => {
    // Google: 4 usadas -> 6 libres. Portal: 8 anotadas -> 2 libres. Quien limita es el portal.
    expect(puestosDeLicencia(lic({ assigned_count: 8, total_units: 10 }), { 'emp-1': { 'SKU-1': 4 } }))
      .toMatchObject({ disponibles: 2, llena: false, fuente: 'portal-limita' })
    // Al revés: Google 9 usadas -> 1 libre; portal 3 -> 7 libres. Limita Google.
    expect(puestosDeLicencia(lic({ assigned_count: 3, total_units: 10 }), { 'emp-1': { 'SKU-1': 9 } }))
      .toMatchObject({ disponibles: 1, llena: false, fuente: 'google' })
  })

  it('empate: se etiqueta con Google', () => {
    expect(puestosDeLicencia(lic({ assigned_count: 4, total_units: 10 }), { 'emp-1': { 'SKU-1': 4 } }))
      .toMatchObject({ disponibles: 6, llena: false, fuente: 'google' })
  })

  it('las dos dicen llena: se etiqueta con Google', () => {
    expect(puestosDeLicencia(lic({ assigned_count: 10, total_units: 10 }), { 'emp-1': { 'SKU-1': 10 } }))
      .toMatchObject({ disponibles: 0, llena: true, fuente: 'google' })
  })

  // Nunca se bloquea por no haber podido leer Google: sin dato se usa el conteo interno, tal cual.
  it('sin dato de Google usa el conteo interno y lo marca', () => {
    expect(puestosDeLicencia(lic({ assigned_count: 3 }), {}))
      .toEqual({ usadas: 3, disponibles: 7, llena: false, fuente: 'portal-sin-google' })
  })

  it('más asignadas que compradas no da disponibles negativos', () => {
    const p = puestosDeLicencia(lic({ total_units: 10 }), { 'emp-1': { 'SKU-1': 12 } })
    expect(p.disponibles).toBe(0)
    expect(p.llena).toBe(true)
  })

  it('tolera assigned_count ausente (el campo es opcional)', () => {
    const { assigned_count: _omitido, ...sinConteo } = lic()
    expect(puestosDeLicencia(sinConteo, {})).toMatchObject({ usadas: 0, disponibles: 10, llena: false })
  })
})

describe('FUENTE_EN_LINEA', () => {
  it('nombra la fuente salvo en el caso sin otra con la que confundirla', () => {
    expect(FUENTE_EN_LINEA.google).toMatch(/Google/)
    expect(FUENTE_EN_LINEA['portal-sin-google']).toMatch(/portal.*sin dato de Google/)
    expect(FUENTE_EN_LINEA.portal).toBeNull()
  })
})

describe('FUENTE_DE_PUESTOS_EN_LINEA', () => {
  it('repite las de uso y suma la del portal cuando es el que limita', () => {
    expect(FUENTE_DE_PUESTOS_EN_LINEA.google).toBe(FUENTE_EN_LINEA.google)
    expect(FUENTE_DE_PUESTOS_EN_LINEA['portal-sin-google']).toBe(FUENTE_EN_LINEA['portal-sin-google'])
    expect(FUENTE_DE_PUESTOS_EN_LINEA.portal).toBeNull()
    expect(FUENTE_DE_PUESTOS_EN_LINEA['portal-limita']).toMatch(/registro del portal/)
  })
})
