import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * Reglas de la revisión de RRHH sobre cómo se resuelve una solicitud y cómo se cuentan los días de
 * una incapacidad. Estructurales: ninguna prueba de comportamiento se queja si un refactor las quita.
 */
const leer = (ruta: string) => readFileSync(ruta, 'utf8').replace(/\r\n/g, '\n')

describe('resolverSolicitud (vía de una etapa)', () => {
  const t = leer('lib/rrhh/solicitudes-actions.ts')
  const i = t.indexOf('export async function resolverSolicitud')
  const c = t.slice(i, t.indexOf('\nexport async function ', i + 1))

  it('escribe el estado solo si sigue en el que se leyó', () => {
    expect(c).toContain("'Esa solicitud', { estado: solicitud.estado }")
  })

  it('una pérdida de la carrera no borra las ausencias de la ganadora si quedó aprobada', () => {
    expect(c).toContain("ahora.estado !== 'aprobada'")
  })

  it('rechazar borra las ausencias aunque la solicitud siguiera pendiente', () => {
    expect(c).toMatch(/siguiente === 'rechazada' \|\| \(siguiente === 'cancelada'/)
  })

  it('el actor lleva su colaborador, para que nadie resuelva la solicitud pedida por él', () => {
    expect(c).toContain('employeeId: await miColaboradorId(email)')
  })
})

describe('contarDias de incapacidades', () => {
  const t = leer('lib/rrhh/incapacidades-server.ts')
  const i = t.indexOf('async function contarDias')
  const c = t.slice(i, t.indexOf('\n}\n', i))

  it('trocea los ids y pagina cada trozo', () => {
    expect(c).toContain('TROZO')
    expect(c).toContain('leerPaginado')
  })

  it('ya no hace un solo .in() con todos los ids', () => {
    expect(c).not.toContain(".in('incapacidad_id', ids")
  })
})
