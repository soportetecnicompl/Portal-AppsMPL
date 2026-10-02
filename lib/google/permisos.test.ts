import { describe, it, expect } from 'vitest'
import { puedeGoogle } from './permisos'
import type { AccionGoogle } from './tipos'

/**
 * Cada acción de Google, clasificada por quién la puede ejecutar.
 *
 * El `satisfies Record<AccionGoogle, ...>` es lo que hace exhaustiva a esta suite: agregar una
 * acción a la unión sin clasificarla acá es un error de compilación. Sin eso, los recorridos de
 * abajo sólo prueban lo que alguien se acordó de escribir, y una acción nueva quedaría sin
 * ninguna regla de permisos que la vigile — justo el agujero que un tipo nuevo abre en silencio.
 */
const CATEGORIA = {
  ver: 'soporte',
  resetear: 'soporte',
  codigos: 'soporte',
  cerrar_sesiones: 'soporte',
  alta: 'fuerte',
  suspender: 'fuerte',
  reactivar: 'fuerte',
  asignar_licencia: 'licencia',
  quitar_licencia: 'licencia',
} satisfies Record<AccionGoogle, 'soporte' | 'fuerte' | 'licencia'>

const acciones = Object.keys(CATEGORIA) as AccionGoogle[]
const de = (cat: 'soporte' | 'fuerte' | 'licencia') => acciones.filter(a => CATEGORIA[a] === cat)

const SOPORTE = de('soporte')
const FUERTES = de('fuerte')
const LICENCIAS = de('licencia')

describe('puedeGoogle', () => {
  it('el admin puede todo', () => {
    for (const a of acciones) expect(puedeGoogle('admin', a)).toBe(true)
  })

  it('el técnico hace el soporte diario', () => {
    for (const a of SOPORTE) expect(puedeGoogle('tecnico', a)).toBe(true)
  })

  it('el técnico NO da de alta, ni suspende, ni reactiva', () => {
    for (const a of FUERTES) expect(puedeGoogle('tecnico', a)).toBe(false)
  })

  // Quitar una licencia deja a alguien sin servicio y asignarla es gasto: las dos pesan lo mismo
  // que suspender, así que el técnico las ve en la ficha pero no las ejecuta.
  it('solo el admin toca licencias', () => {
    for (const a of LICENCIAS) {
      expect(puedeGoogle('admin', a)).toBe(true)
      expect(puedeGoogle('tecnico', a)).toBe(false)
      expect(puedeGoogle('viewer', a)).toBe(false)
    }
  })

  // Saber que una cuenta existe, cuándo entró y si tiene 2FA es información de seguridad.
  it('el viewer no ve nada de Google, ni siquiera de lectura', () => {
    for (const a of acciones) expect(puedeGoogle('viewer', a)).toBe(false)
  })
})
