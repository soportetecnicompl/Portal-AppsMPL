import { describe, it, expect } from 'vitest'
import { puedeGoogle } from './permisos'
import type { AccionGoogle } from './tipos'

const SOPORTE: AccionGoogle[] = ['ver', 'resetear', 'codigos', 'cerrar_sesiones']
const FUERTES: AccionGoogle[] = ['alta', 'suspender', 'reactivar']

describe('puedeGoogle', () => {
  it('el admin puede todo', () => {
    for (const a of [...SOPORTE, ...FUERTES]) expect(puedeGoogle('admin', a)).toBe(true)
  })

  it('el técnico hace el soporte diario', () => {
    for (const a of SOPORTE) expect(puedeGoogle('tecnico', a)).toBe(true)
  })

  it('el técnico NO da de alta, ni suspende, ni reactiva', () => {
    for (const a of FUERTES) expect(puedeGoogle('tecnico', a)).toBe(false)
  })

  // Saber que una cuenta existe, cuándo entró y si tiene 2FA es información de seguridad.
  it('el viewer no ve nada de Google, ni siquiera de lectura', () => {
    for (const a of [...SOPORTE, ...FUERTES]) expect(puedeGoogle('viewer', a)).toBe(false)
  })
})
