import { describe, it, expect } from 'vitest'
import { validarCorreoPersonal } from './correo-personal'

const CORP = 'ana.perez@mpl.hn'

describe('validarCorreoPersonal', () => {
  it('rechaza un correo vacío o de puros espacios', () => {
    expect(validarCorreoPersonal('', CORP).ok).toBe(false)
    const r = validarCorreoPersonal('   ', CORP)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toContain('correo personal')
  })

  it('rechaza un formato inválido', () => {
    expect(validarCorreoPersonal('sin-arroba', CORP).ok).toBe(false)
    expect(validarCorreoPersonal('a@b', CORP).ok).toBe(false)
    expect(validarCorreoPersonal('a b@c.com', CORP).ok).toBe(false)
  })

  it('rechaza dominios mal formados: punto al inicio, puntos seguidos o punto final', () => {
    for (const malo of ['a@.com', 'a@b..com', 'a@b.com.', 'a@b.', '@b.com', 'a@@b.com', 'a@b@c.com']) {
      expect(validarCorreoPersonal(malo, CORP).ok, malo).toBe(false)
    }
  })

  it('con el corporativo vacío solo aplican las demás reglas', () => {
    expect(validarCorreoPersonal('ana@gmail.com', '')).toEqual({ ok: true, correo: 'ana@gmail.com' })
    expect(validarCorreoPersonal('', '').ok).toBe(false)
  })

  it('rechaza el mismo correo corporativo, sin importar mayúsculas ni espacios', () => {
    const r = validarCorreoPersonal('  Ana.Perez@MPL.hn ', CORP)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toContain('corporativo')
  })

  it('un correo válido vuelve recortado y en minúsculas', () => {
    expect(validarCorreoPersonal('  Ana.Personal@Gmail.COM ', CORP))
      .toEqual({ ok: true, correo: 'ana.personal@gmail.com' })
  })
})
