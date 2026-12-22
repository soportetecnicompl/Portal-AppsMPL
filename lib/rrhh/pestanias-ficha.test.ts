import { describe, it, expect } from 'vitest'
import { pestaniaInicial, pestaniasDeLaFicha } from './pestanias-ficha'

describe('pestaniasDeLaFicha', () => {
  it('el orden: datos, contrato, ausencias, desempeño, documentos, equipos, historial', () => {
    expect(pestaniasDeLaFicha({ esPropio: false, puedeVerCompensacion: true }).map(p => p.k))
      .toEqual(['datos', 'contrato', 'ausencias', 'desempeno', 'documentos', 'equipos', 'historial'])
  })

  it('sin permiso de compensación no existe la pestaña de contrato', () => {
    const ks = pestaniasDeLaFicha({ esPropio: false, puedeVerCompensacion: false }).map(p => p.k)
    expect(ks).not.toContain('contrato')
    expect(ks).toHaveLength(6)
  })

  it('para la ficha de otra persona los nombres son neutros', () => {
    expect(pestaniasDeLaFicha({ esPropio: false, puedeVerCompensacion: true }).map(p => p.label))
      .toEqual(['Datos', 'Contrato', 'Ausencias', 'Desempeño', 'Documentos', 'Equipos', 'Historial'])
  })

  it('para la propia ficha dicen «Mis…» y ninguno repite «Expediente»', () => {
    const labels = pestaniasDeLaFicha({ esPropio: true, puedeVerCompensacion: true }).map(p => p.label)
    expect(labels).toEqual(['Mis datos', 'Mi contrato', 'Mis ausencias', 'Mi desempeño', 'Mis documentos', 'Mis equipos', 'Mi historial'])
    expect(labels.join(' ')).not.toMatch(/xpediente/)
  })
})

describe('pestaniaInicial', () => {
  it('acepta una pestaña que la persona ve', () => {
    expect(pestaniaInicial('contrato', ['datos', 'contrato'])).toBe('contrato')
  })

  it('una pestaña que la persona no ve cae a datos', () => {
    expect(pestaniaInicial('contrato', ['datos'])).toBe('datos')
  })

  it('un valor inválido o ausente cae a datos', () => {
    expect(pestaniaInicial('xyz', ['datos', 'contrato'])).toBe('datos')
    expect(pestaniaInicial(undefined, ['datos', 'contrato'])).toBe('datos')
  })
})
