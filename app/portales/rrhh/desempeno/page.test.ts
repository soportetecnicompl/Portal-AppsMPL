import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const fuente = readFileSync(join(__dirname, 'page.tsx'), 'utf8').replace(/\s+/g, ' ')

describe('página de Desempeño', () => {
  it('la página muestra el aviso, no renderiza la autoevaluación y solo ofrece el enlace de administración a quien administra', () => {
    expect(fuente).toContain(
      'Las evaluaciones anteriores se conservan solo para consulta. Para evaluar, firmar o hacer tu autoevaluación usa',
    )
    expect(fuente).toContain('/portales/rrhh/mis-evaluaciones')
    // El enlace de administración va dentro de la condición del permiso.
    expect(fuente).toMatch(/puedeAdministrarEvaluaciones\(perms\.role\)\s*&&[\s\S]{0,400}\/portales\/rrhh\/evaluaciones['"]/)
    expect(fuente.match(/href="\/portales\/rrhh\/evaluaciones"/g)).toHaveLength(1)

    // Con el flujo anterior en solo lectura no se renderiza ni se consulta la autoevaluación.
    expect(fuente).toMatch(/!EVALUACIONES_ANTERIORES_SOLO_LECTURA && <MiAutoevaluacionView abiertas=\{mias\} \/>/)
    expect(fuente).toMatch(/mias = !EVALUACIONES_ANTERIORES_SOLO_LECTURA && miEmployeeId \? \(await getMisAutoevaluaciones\(ambito, miEmployeeId\)\)\.abiertas : \[\]/)
    // La consulta solo aparece una vez y detrás de esa condición.
    expect(fuente.match(/getMisAutoevaluaciones\(/g)).toHaveLength(1)

    expect(fuente).toContain('soloLectura={EVALUACIONES_ANTERIORES_SOLO_LECTURA}')
    expect(fuente).toMatch(/puedeCrearEvaluaciones\s*=\s*!EVALUACIONES_ANTERIORES_SOLO_LECTURA/)
    expect(fuente).toContain("EVALUACIONES_ANTERIORES_SOLO_LECTURA ? 'Evaluaciones anteriores' : 'Evaluaciones'")
    expect(fuente).toMatch(/<h1[^>]*>\{?[^<]*Desempeño/)
    // Nadie puede firmar ya: la pestaña de evaluaciones no lleva el punto de «N pendientes».
    expect(fuente).toMatch(/sinFirmar\s*=\s*EVALUACIONES_ANTERIORES_SOLO_LECTURA\s*\?\s*0\s*:/)
    // Las amonestaciones no cambian.
    expect(fuente).toContain("label: 'Amonestaciones'")
  })
})
