import { describe, it, expect } from 'vitest'
import { debeNotificar } from './notificaciones'

describe('debeNotificar', () => {
  it('notifica la creación de tickets críticos y altos', () => {
    expect(debeNotificar('critica', 'ticket_creado')).toBe(true)
    expect(debeNotificar('alta', 'ticket_creado')).toBe(true)
  })

  it('no notifica la creación de tickets medios ni bajos', () => {
    expect(debeNotificar('media', 'ticket_creado')).toBe(false)
    expect(debeNotificar('baja', 'ticket_creado')).toBe(false)
  })

  it('notifica cualquier escalado, sin importar la prioridad', () => {
    expect(debeNotificar('baja', 'ticket_escalado')).toBe(true)
    expect(debeNotificar('media', 'ticket_escalado')).toBe(true)
  })

  it('tolera una prioridad desconocida sin notificar', () => {
    expect(debeNotificar('inventada', 'ticket_creado')).toBe(false)
  })
})
