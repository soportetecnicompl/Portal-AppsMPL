import { describe, it, expect } from 'vitest'
import { PASOS_SOLICITUD, seguimientoDe } from './seguimiento-solicitud'
import { ESTADO_SOLICITUD_META, type EstadoSolicitud } from './estados-solicitud'

describe('seguimientoDe', () => {
  it('son los cuatro pasos de siempre, en este orden', () => {
    expect(PASOS_SOLICITUD).toEqual(['Enviada', 'Con tu jefe', 'Con RRHH', 'Lista'])
  })

  it.each([
    ['borrador', 0], ['pendiente', 1], ['pendiente_rrhh', 2], ['aprobada', 3], ['registrada', 3],
  ] as const)('%s está en el paso %i y no es rechazada', (estado, paso) => {
    expect(seguimientoDe(estado)).toMatchObject({ paso, rechazada: false })
  })

  it('aprobada y registrada ya no esperan a nadie; pendiente sí', () => {
    expect(seguimientoDe('aprobada')?.terminada).toBe(true)
    expect(seguimientoDe('registrada')?.terminada).toBe(true)
    expect(seguimientoDe('pendiente')?.terminada).toBe(false)
    expect(seguimientoDe('pendiente_rrhh')?.terminada).toBe(false)
  })

  it('una rechazada termina sin llegar a "Lista"', () => {
    const s = seguimientoDe('rechazada')
    expect(s).toMatchObject({ terminada: true, rechazada: true })
    expect(s!.paso).toBeLessThan(PASOS_SOLICITUD.length - 1)
  })

  it('una cancelada no tiene recorrido que mostrar', () => {
    expect(seguimientoDe('cancelada')).toBeNull()
  })

  it('cubre todos los estados que existen (si aparece uno nuevo, este test avisa)', () => {
    for (const estado of Object.keys(ESTADO_SOLICITUD_META) as EstadoSolicitud[]) {
      expect(() => seguimientoDe(estado)).not.toThrow()
    }
  })
})
