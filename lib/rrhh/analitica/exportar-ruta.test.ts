import { describe, it, expect, vi, beforeEach } from 'vitest'

const requireRrhhPerms = vi.fn()
const miColaboradorId = vi.fn()
vi.mock('@/lib/rrhh/guard', () => {
  class ErrorRrhh extends Error {
    constructor(public motivo: string, mensaje: string) { super(mensaje) }
  }
  return { ErrorRrhh, requireRrhhPerms: () => requireRrhhPerms(), miColaboradorId: (e: string) => miColaboradorId(e) }
})
const getAnalitica = vi.fn()
vi.mock('@/lib/rrhh/analitica/analitica-server', () => ({ getAnalitica: (...a: unknown[]) => getAnalitica(...a) }))
const libroDeAnalitica = vi.fn()
vi.mock('@/lib/rrhh/analitica/libro', () => ({
  libroDeAnalitica: (...a: unknown[]) => libroDeAnalitica(...a),
  nombreDeLibro: () => 'analitica-rrhh-2026-03-01-a-2026-03-31.xlsx',
}))
vi.mock('@/lib/fechas', () => ({ fechaEnHonduras: () => '2026-03-20' }))

import { GET } from '@/app/portales/rrhh/analitica/exportar/route'
import { ErrorRrhh } from '@/lib/rrhh/guard'

const contexto = (role: string) => ({
  email: 'ana@mpl.hn', perms: { role },
  alcance: { tipo: 'todos' }, ambito: { tipo: 'una', empresaId: 'e1' }, empresas: [{ id: 'e1' }],
})
const pedir = (consulta = '') => GET(new Request(`http://localhost/portales/rrhh/analitica/exportar${consulta}`))
const MES = { desde: '2026-03-01', hasta: '2026-03-31' }

beforeEach(() => {
  vi.clearAllMocks()
  miColaboradorId.mockResolvedValue('emp1')
  getAnalitica.mockResolvedValue({ rango: MES })
  libroDeAnalitica.mockResolvedValue(Buffer.from('xlsx'))
})

describe('GET /portales/rrhh/analitica/exportar', () => {
  it('sin sesión: 401 y no consulta nada', async () => {
    requireRrhhPerms.mockRejectedValue(new ErrorRrhh('no_autenticado', 'No autenticado'))
    const r = await pedir()
    expect(r.status).toBe(401)
    expect(getAnalitica).not.toHaveBeenCalled()
  })

  it('sin acceso al portal: 403 y no consulta nada', async () => {
    requireRrhhPerms.mockRejectedValue(new ErrorRrhh('sin_acceso', 'Sin acceso'))
    const r = await pedir()
    expect(r.status).toBe(403)
    expect(getAnalitica).not.toHaveBeenCalled()
  })

  it.each(['jefatura', 'colaborador', 'auditor'])('el rol %s recibe 403 y no se consulta ni se genera nada', async role => {
    requireRrhhPerms.mockResolvedValue(contexto(role))
    const r = await pedir()
    expect(r.status).toBe(403)
    expect(getAnalitica).not.toHaveBeenCalled()
    expect(libroDeAnalitica).not.toHaveBeenCalled()
  })

  it.each(['admin_rrhh', 'analista_rrhh'])('el rol %s recibe el archivo con las cabeceras correctas', async role => {
    requireRrhhPerms.mockResolvedValue(contexto(role))
    const r = await pedir('?desde=2026-03-01&hasta=2026-03-31&comparar=1')
    expect(r.status).toBe(200)
    expect(r.headers.get('Content-Type')).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    expect(r.headers.get('Content-Disposition')).toBe('attachment; filename="analitica-rrhh-2026-03-01-a-2026-03-31.xlsx"')
    expect(r.headers.get('Cache-Control')).toBe('no-store')
    expect(Buffer.from(await r.arrayBuffer()).toString()).toBe('xlsx')
  })

  it('si no se pudieron calcular los saldos, no entrega un libro con la hoja de Vacaciones vacía: 503', async () => {
    requireRrhhPerms.mockResolvedValue(contexto('admin_rrhh'))
    getAnalitica.mockResolvedValue({ rango: MES, saldosEnError: true })
    const r = await pedir()
    expect(r.status).toBe(503)
    expect(libroDeAnalitica).not.toHaveBeenCalled()
  })

  it('consulta con el contexto del usuario (ámbito, alcance, empresas) y su id de colaborador', async () => {
    requireRrhhPerms.mockResolvedValue(contexto('admin_rrhh'))
    await pedir('?desde=2026-03-01&hasta=2026-03-31&comparar=0')
    const [ctx, params] = getAnalitica.mock.calls[0]!
    expect(ctx).toEqual({ ambito: { tipo: 'una', empresaId: 'e1' }, alcance: { tipo: 'todos' }, empresas: [{ id: 'e1' }], miEmployeeId: 'emp1' })
    expect(params).toEqual({ rango: MES, comparar: false, hoy: '2026-03-20' })
    expect(miColaboradorId).toHaveBeenCalledWith('ana@mpl.hn')
  })

  it('un rango invertido cae al mes en curso, igual que la pantalla', async () => {
    requireRrhhPerms.mockResolvedValue(contexto('admin_rrhh'))
    await pedir('?desde=2026-04-10&hasta=2026-04-01')
    expect(getAnalitica.mock.calls[0]![1].rango).toEqual(MES)
  })

  it('una fecha absurda (9999-12-31) cae al mes en curso y no cuelga', async () => {
    requireRrhhPerms.mockResolvedValue(contexto('admin_rrhh'))
    await pedir('?desde=2026-01-01&hasta=9999-12-31')
    expect(getAnalitica.mock.calls[0]![1].rango).toEqual(MES)
  })

  it('un error inesperado al consultar no se convierte en un archivo vacío', async () => {
    requireRrhhPerms.mockResolvedValue(contexto('admin_rrhh'))
    getAnalitica.mockRejectedValue(new Error('la base falló'))
    await expect(pedir()).rejects.toThrow('la base falló')
    expect(libroDeAnalitica).not.toHaveBeenCalled()
  })
})
