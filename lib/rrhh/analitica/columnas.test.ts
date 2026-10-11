import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it, expect } from 'vitest'
import {
  COLUMNAS_CONTRATO, COLUMNAS_EVALUACION, COLUMNAS_INCAPACIDAD, COLUMNAS_PROCESO, COLUMNAS_PROHIBIDAS,
} from './columnas'

const TODAS = { COLUMNAS_INCAPACIDAD, COLUMNAS_CONTRATO, COLUMNAS_EVALUACION, COLUMNAS_PROCESO }

describe('las columnas que la analítica pide', () => {
  for (const [nombre, lista] of Object.entries(TODAS)) {
    it(`${nombre} es una lista explícita, sin comodín`, () => {
      expect(lista).not.toContain('*')
      expect(lista.split(',').length).toBeGreaterThan(2)
    })
    it(`${nombre} no incluye salario, diagnóstico ni texto libre`, () => {
      for (const columna of lista.split(',')) {
        for (const prohibida of COLUMNAS_PROHIBIDAS) expect(columna).not.toContain(prohibida)
      }
    })
  }

  it('la lista de prohibidas cubre compensación, datos clínicos y texto libre', () => {
    for (const p of ['salario', 'moneda', 'diagnostico', 'medico', 'centro_medico', 'notas', 'motivo', 'comentario']) {
      expect(COLUMNAS_PROHIBIDAS).toContain(p)
    }
  })

  it('el servidor no menciona ninguna columna prohibida ni pide select(*)', () => {
    const fuente = readFileSync(path.join(process.cwd(), 'lib/rrhh/analitica/analitica-server.ts'), 'utf8')
    for (const p of COLUMNAS_PROHIBIDAS) expect(fuente).not.toContain(p)
    expect(fuente).not.toMatch(/select\(\s*['"`]\*['"`]/)
  })
})
