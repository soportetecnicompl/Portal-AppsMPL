import { describe, it, expect } from 'vitest'
import { ultimoAccesoReal, cruzarCuentas } from './cruce'
import type { UsuarioGoogle } from './tipos'

describe('ultimoAccesoReal', () => {
  // Google devuelve el epoch cuando la persona NUNCA entró. Sin esto la pantalla
  // diría que el último acceso fue en 1970.
  it('el epoch de Google significa "nunca entró"', () => {
    expect(ultimoAccesoReal('1970-01-01T00:00:00.000Z')).toBeNull()
  })

  it('cualquier fecha del epoch cuenta como nunca', () => {
    expect(ultimoAccesoReal('1970-01-01T00:00:00Z')).toBeNull()
  })

  it('una fecha real se devuelve tal cual', () => {
    expect(ultimoAccesoReal('2026-09-01T12:00:00.000Z')).toBe('2026-09-01T12:00:00.000Z')
  })

  it('la cadena vacía es nunca', () => {
    expect(ultimoAccesoReal('')).toBeNull()
  })
})

const cuenta = (correo: string, extra: Partial<UsuarioGoogle> = {}): UsuarioGoogle => ({
  primaryEmail: correo,
  name: { givenName: 'X', familyName: 'Y' },
  suspended: false, isAdmin: false, isDelegatedAdmin: false, isEnrolledIn2Sv: true,
  lastLoginTime: '2026-09-01T12:00:00.000Z', orgUnitPath: '/', creationTime: '2025-01-01T00:00:00.000Z',
  ...extra,
})

const emp = (id: string, email: string, status: 'active' | 'inactive') =>
  ({ id, email, status, first_name: 'A', last_name: 'B', empresa_id: 'e1' })

describe('cruzarCuentas', () => {
  it('cuenta activa de alguien que ya salió: la lista que justifica el panel', () => {
    const r = cruzarCuentas([cuenta('ana@mpl.hn')], [emp('1', 'ana@mpl.hn', 'inactive')], [])
    expect(r.activasDeSalidos.map(x => x.correo)).toEqual(['ana@mpl.hn'])
    expect(r.sinEmpleado).toEqual([])
    expect(r.sinCuenta).toEqual([])
  })

  it('una cuenta ya suspendida de alguien que salió NO aparece: está resuelta', () => {
    const r = cruzarCuentas([cuenta('ana@mpl.hn', { suspended: true })], [emp('1', 'ana@mpl.hn', 'inactive')], [])
    expect(r.activasDeSalidos).toEqual([])
  })

  it('cuenta que nadie reclama', () => {
    const r = cruzarCuentas([cuenta('info@mpl.hn')], [], [])
    expect(r.sinEmpleado.map(x => x.correo)).toEqual(['info@mpl.hn'])
  })

  it('una cuenta marcada como esperada deja de aparecer', () => {
    const r = cruzarCuentas([cuenta('info@mpl.hn')], [], ['info@mpl.hn'])
    expect(r.sinEmpleado).toEqual([])
  })

  it('la marca de esperada también ignora la capitalización', () => {
    const r = cruzarCuentas([cuenta('Info@MPL.hn')], [], ['info@mpl.hn'])
    expect(r.sinEmpleado).toEqual([])
  })

  it('empleado activo sin cuenta: el alta que falta', () => {
    const r = cruzarCuentas([], [emp('1', 'nuevo@mpl.hn', 'active')], [])
    expect(r.sinCuenta.map(x => x.email)).toEqual(['nuevo@mpl.hn'])
  })

  // Sin esto, media plantilla aparecería como "sin cuenta".
  it('cruza sin importar mayúsculas ni espacios', () => {
    const r = cruzarCuentas([cuenta('Ana.Paz@MPL.hn')], [emp('1', '  ana.paz@mpl.hn  ', 'active')], [])
    expect(r.sinCuenta).toEqual([])
    expect(r.sinEmpleado).toEqual([])
    expect(r.activasDeSalidos).toEqual([])
  })

  it('un empleado activo sin correo cargado no cuenta como "sin cuenta"', () => {
    const r = cruzarCuentas([], [emp('1', '', 'active')], [])
    expect(r.sinCuenta).toEqual([])
  })

  it('un empleado inactivo sin cuenta no aparece en ninguna lista', () => {
    const r = cruzarCuentas([], [emp('1', 'viejo@mpl.hn', 'inactive')], [])
    expect(r.sinCuenta).toEqual([])
    expect(r.activasDeSalidos).toEqual([])
  })
})
