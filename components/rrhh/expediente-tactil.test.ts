import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const leer = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

describe('expediente: formularios y botones cómodos en celular', () => {
  const detalle = leer('./detalle-view.tsx')
  const procesos = leer('./procesos-de-la-ficha.tsx')

  it('los campos de agregar dependientes, estudios y empleos miden 44 px y 16 px', () => {
    expect(detalle).toMatch(/const INP = '[^']*min-h-11[^']*text-base md:text-sm/)
  })

  it('los botones Agregar son táctiles y los tres formularios los usan', () => {
    expect(detalle.match(/tamano="tactil"/g)?.length).toBe(3)
  })

  it('«Iniciar baja» se ve en rojo y se toca bien', () => {
    const linea = procesos.split('\n').find(l => l.includes('border-error-100'))
    expect(linea).toContain('min-h-11')
    expect(procesos).toContain('Iniciar baja')
  })
})
