import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * Reglas de la revisión de RRHH sobre altas, jefaturas y procesos cerrados. Son estructurales a
 * propósito: lo que importa es que cada puerta mantenga su comprobación, y ninguna prueba de
 * comportamiento se queja si un refactor la quita.
 */
const leer = (ruta: string) => readFileSync(ruta, 'utf8').replace(/\r\n/g, '\n')
const bloque = (t: string, nombre: string) => {
  const i = t.indexOf(`export async function ${nombre}`)
  expect(i, `no existe ${nombre}`).toBeGreaterThan(-1)
  const j = t.indexOf('\nexport async function ', i + 1)
  return t.slice(i, j === -1 ? undefined : j)
}

describe('el alta de un colaborador', () => {
  const t = leer('lib/rrhh/padron-actions.ts')

  it('comprueba departamento, puesto y jefatura contra el ámbito antes de insertar', () => {
    const c = bloque(t, 'crearColaborador')
    expect(c).toContain('validarReferenciasDelAlta(ambito, empresaId, fila)')
    expect(c.indexOf('validarReferenciasDelAlta(')).toBeLessThan(c.indexOf(".from('employees')\n    .insert"))
  })

  it('las referencias tienen que ser de la empresa del alta y estar activas', () => {
    expect(t).toContain('f.empresa_id !== empresaId')
    expect(t).toContain('!f.activo')
    expect(t).toContain("j.status !== 'active'")
  })

  it('la casilla de onboarding no promete lo que el alta no hace', () => {
    const c = leer('components/rrhh/alta-colaborador.tsx')
    expect(c).not.toContain('genera la\n              checklist')
    expect(c).toContain('Recordarme iniciar el onboarding')
  })
})

describe('jefaturas', () => {
  it('una persona dada de baja no puede ser jefatura de una persona ni de un departamento', () => {
    expect(bloque(leer('lib/rrhh/expediente-actions.ts'), 'asignarJefe')).toContain("jefe.status !== 'active'")
    const d = bloque(leer('lib/rrhh/actions.ts'), 'actualizarDepartamento')
    expect(d).toContain("j.status !== 'active'")
    expect(d).toContain('(depto as { empresa_id: string | null }).empresa_id')
  })
})

describe('procesos cerrados', () => {
  const t = leer('lib/rrhh/procesos-actions.ts')

  it('marcar o desmarcar tareas se rechaza si el proceso está cerrado o cancelado', () => {
    const i = t.indexOf('async function tareaDelAlcance')
    const c = t.slice(i, t.indexOf('\n}\n', i))
    expect(c).toContain("proceso.estado === 'completado'")
    expect(c).toContain("proceso.estado === 'cancelado'")
  })

  it('cancelar un proceso ya cancelado se rechaza', () => {
    expect(bloque(t, 'cancelarProceso')).toContain("proceso.estado === 'cancelado'")
  })
})
