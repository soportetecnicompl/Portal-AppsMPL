import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'
import { doble } from './doble-supabase'
import { ANA, BETO, DOC, EMP, EMP_AISA, fila, T1, T2 } from './fixtures'

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./doble-supabase')
  return { getSupabase: () => supabaseFalso }
})

const s = await import('./tramites-server')
const c = await import('@/lib/rrhh/comentarios-server')
const AMBITO = ambitoUna(EMP)

const SUELDO = 'L 45,678.90'
const PLANTILLA = '88888888-8888-4888-8888-888888888888'
/** Una constancia con sueldo aprobada: `datos` lleva el texto resuelto con el sueldo y la plantilla. */
const CON_SUELDO = fila({
  tipo: 'constancia_con_sueldo', estado: 'aprobada', asunto: 'Constancia de trabajo con sueldo',
  datos: { destinatario: 'Embajada', texto: `Ana devenga un sueldo mensual de ${SUELDO}.`, sueldo: SUELDO, plantilla_id: PLANTILLA },
  resuelto_por_email: 'rrhh@mpl.hn', resuelto_el: '2026-10-11T15:00:00Z', documento_id: DOC, numero: '2026-0001',
})

let consola: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  doble.reiniciar()
  consola = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => consola.mockRestore())

describe('leer trámites', () => {
  it('getTramite pide con ámbito y devuelve null para uno de otra empresa', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila()], error: null })
    expect(await s.getTramite(AMBITO, T1)).toEqual(fila())
    // El ámbito lo pone `tabla()` antes del id: los dos filtros, en ese orden.
    expect(doble.de('rrhh_tramites', 'select')[0]!.filtros).toEqual([`eq:empresa_id=${EMP}`, `eq:id=${T1}`])

    doble.lecturas.set('rrhh_tramites', { data: [fila({ empresa_id: EMP_AISA })], error: null })
    expect(await s.getTramite(AMBITO, T1)).toBeNull()
  })

  it('uno de otra empresa y uno inexistente dan lo MISMO, con la misma única consulta', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila({ empresa_id: EMP_AISA })], error: null })
    const ajeno = await s.getTramite(AMBITO, T1)
    const consultasAjeno = doble.anotaciones.length
    doble.reiniciar()
    doble.lecturas.set('rrhh_tramites', { data: [], error: null })
    const inexistente = await s.getTramite(AMBITO, T1)
    expect(ajeno).toBeNull()
    expect(inexistente).toBeNull()
    expect(consultasAjeno).toBe(1)
    expect(doble.anotaciones).toHaveLength(1)
  })

  it('una fila con otro id (el doble ignora el filtro) no pasa', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila({ id: T2 })], error: null })
    expect(await s.getTramite(AMBITO, T1)).toBeNull()
  })

  it('un id que no es uuid es null sin consultar (la base lo rechazaría con otro error)', async () => {
    expect(await s.getTramite(AMBITO, 'no-es-uuid')).toBeNull()
    expect(await s.getTramite(AMBITO, `${T1}' or 1=1`)).toBeNull()
    expect(doble.anotaciones).toEqual([])
  })

  it('un error de lectura se lanza: no se disfraza de inexistente', async () => {
    doble.lecturas.set('rrhh_tramites', { data: null, error: { message: 'fetch failed' } })
    await expect(s.getTramite(AMBITO, T1)).rejects.toThrow('fetch failed')
  })

  it('getTramiteDe: el de otra persona es null, igual que uno que no existe', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila({ employee_id: BETO })], error: null })
    expect(await s.getTramiteDe(AMBITO, T1, ANA)).toBeNull()
    doble.lecturas.set('rrhh_tramites', { data: [], error: null })
    expect(await s.getTramiteDe(AMBITO, T1, ANA)).toBeNull()
    doble.lecturas.set('rrhh_tramites', { data: [fila()], error: null })
    expect(await s.getTramiteDe(AMBITO, T1, ANA)).toEqual(fila())
  })

  it('getMisTramites filtra por la persona en la consulta Y en memoria', async () => {
    doble.lecturas.set('rrhh_tramites', {
      data: [fila(), fila({ id: T2, employee_id: BETO }), fila({ id: DOC, empresa_id: EMP_AISA })], error: null,
    })
    expect((await s.getMisTramites(AMBITO, ANA)).map(t => t.id)).toEqual([T1])
    const filtros = doble.de('rrhh_tramites', 'select')[0]!.filtros
    expect(filtros).toContain(`eq:employee_id=${ANA}`)
    expect(filtros).toContain(`eq:empresa_id=${EMP}`)
  })

  it('getMisTramites en el consolidado alcanza a las empresas del ámbito, no a otras', async () => {
    doble.lecturas.set('rrhh_tramites', {
      data: [fila(), fila({ id: T2, empresa_id: EMP_AISA }), fila({ id: DOC, empresa_id: 'emp-otra' })], error: null,
    })
    const r = await s.getMisTramites(ambitoVarias([EMP, EMP_AISA]), ANA)
    expect(r.map(t => t.id)).toEqual([T1, T2])
    expect(doble.de('rrhh_tramites', 'select')[0]!.filtros).toContain(`in:empresa_id=[${EMP}|${EMP_AISA}]`)
  })

  it('getEmpresaDePersona: null si la empresa de la persona no está en el ámbito', async () => {
    doble.lecturas.set('employees', { data: [{ id: ANA, empresa_id: EMP }], error: null })
    expect(await s.getEmpresaDePersona(AMBITO, ANA)).toBe(EMP)
    doble.lecturas.set('employees', { data: [{ id: ANA, empresa_id: EMP_AISA }], error: null })
    expect(await s.getEmpresaDePersona(AMBITO, ANA)).toBeNull()
    doble.lecturas.set('employees', { data: [{ id: BETO, empresa_id: EMP }], error: null })
    expect(await s.getEmpresaDePersona(AMBITO, ANA)).toBeNull()
  })
})

describe('lo que viaja al navegador', () => {
  it('Mis trámites: nunca `datos`, ni el texto resuelto, ni el sueldo, ni la plantilla', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [CON_SUELDO], error: null })
    const r = await s.getMisTramitesParaPantalla(AMBITO, ANA)
    expect(r.tramites).toHaveLength(1)
    expect(r.tramites[0]).toMatchObject({ id: T1, destinatario: 'Embajada', numero: '2026-0001', documento_id: DOC })
    const json = JSON.stringify(r)
    expect(json).not.toContain(SUELDO)
    expect(json).not.toContain('45,678')
    expect(json).not.toContain(PLANTILLA)
    expect(json).not.toContain('plantilla_id')
    expect(json).not.toContain('"datos"')
    expect(json).not.toContain('devenga')
    expect(json).not.toContain(EMP)
  })

  it('el detalle propio: el mismo recorte; uno ajeno es null sin leer hilo ni adjunto', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [CON_SUELDO], error: null })
    doble.lecturas.set('rrhh_comentarios', {
      data: [{ id: 'c1', autor_email: 'rrhh@mpl.hn', texto: 'listo', created_at: '2026-10-11T15:00:00Z', tramite_id: T1 }],
      error: null,
    })
    const d = await s.getMiTramiteParaPantalla(AMBITO, T1, ANA)
    expect(d?.tramite.id).toBe(T1)
    expect(d?.comentarios.map(x => x.id)).toEqual(['c1'])
    expect(d?.adjunto).toBeNull()
    expect(JSON.stringify(d)).not.toContain(SUELDO)

    doble.reiniciar()
    doble.lecturas.set('rrhh_tramites', { data: [fila({ employee_id: BETO })], error: null })
    expect(await s.getMiTramiteParaPantalla(AMBITO, T1, ANA)).toBeNull()
    expect(doble.de('rrhh_comentarios')).toEqual([])
    expect(doble.de('rrhh_documentos')).toEqual([])
  })
})

describe('el hilo de un trámite', () => {
  const COMENTARIO = { id: 'c1', autor_email: 'ana@mpl.hn', texto: 'hola', created_at: '2026-10-10T15:00:00Z', tramite_id: T1 }
  const SIN_DUENO = { id: 'c1', autor_email: 'ana@mpl.hn', texto: 'hola', created_at: '2026-10-10T15:00:00Z' }

  it('getComentariosDeTramites lee por tramite_id y agrupa', async () => {
    doble.lecturas.set('rrhh_comentarios', { data: [COMENTARIO], error: null })
    const m = await c.getComentariosDeTramites([T1])
    expect(m.get(T1)).toEqual([SIN_DUENO])
    const a = doble.de('rrhh_comentarios', 'select')[0]!
    expect(a.columnas).toBe('id,autor_email,texto,created_at,tramite_id')
    expect(a.filtros).toEqual([`in:tramite_id=[${T1}]`])
  })

  it('lo lee la persona dueña', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila()], error: null })
    doble.lecturas.set('rrhh_comentarios', { data: [COMENTARIO], error: null })
    expect(await s.getHiloDeTramite(AMBITO, T1, { employeeId: ANA, role: 'colaborador' })).toEqual([SIN_DUENO])
  })

  it('lo lee RRHH dentro del ámbito, aunque no sea suyo', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila()], error: null })
    doble.lecturas.set('rrhh_comentarios', { data: [COMENTARIO], error: null })
    expect(await s.getHiloDeTramite(AMBITO, T1, { employeeId: BETO, role: 'analista_rrhh' })).toEqual([SIN_DUENO])
    expect(await s.getHiloDeTramite(AMBITO, T1, { employeeId: null, role: 'admin_rrhh' })).toEqual([SIN_DUENO])
  })

  it('la jefatura, otra persona o un trámite de otra empresa: null, sin leer los comentarios', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila()], error: null })
    expect(await s.getHiloDeTramite(AMBITO, T1, { employeeId: BETO, role: 'jefatura' })).toBeNull()
    expect(await s.getHiloDeTramite(AMBITO, T1, { employeeId: BETO, role: 'colaborador' })).toBeNull()
    expect(await s.getHiloDeTramite(AMBITO, T1, { employeeId: null, role: 'colaborador' })).toBeNull()
    doble.lecturas.set('rrhh_tramites', { data: [fila({ empresa_id: EMP_AISA })], error: null })
    expect(await s.getHiloDeTramite(AMBITO, T1, { employeeId: BETO, role: 'admin_rrhh' })).toBeNull()
    expect(doble.de('rrhh_comentarios')).toEqual([])
  })
})

describe('escribir', () => {
  it('crearTramiteEn escribe pendiente en la empresa de la persona', async () => {
    const r = await s.crearTramiteEn(AMBITO, EMP, {
      employee_id: ANA, tipo: 'libre', asunto: 'Consulta', descripcion: 'x', datos: {}, solicitante_email: 'ana@mpl.hn',
    })
    expect(r).toEqual({ ok: true, id: 'nuevo' })
    expect(doble.de('rrhh_tramites', 'insert')[0]!.payload).toEqual({
      employee_id: ANA, tipo: 'libre', asunto: 'Consulta', descripcion: 'x', datos: {}, solicitante_email: 'ana@mpl.hn',
      estado: 'pendiente', empresa_id: EMP,
    })
  })

  it('crearTramiteEn en una empresa fuera del ámbito no escribe, y el mensaje no lleva el id', async () => {
    const r = await s.crearTramiteEn(AMBITO, EMP_AISA, {
      employee_id: ANA, tipo: 'libre', asunto: 'Consulta', descripcion: 'x', datos: {}, solicitante_email: 'ana@mpl.hn',
    })
    expect(r.ok).toBe(false)
    expect(JSON.stringify(r)).not.toContain(EMP_AISA)
    expect(JSON.stringify(consola.mock.calls)).not.toContain(EMP_AISA)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('crearTramiteEn: un error del trigger pasa en limpio', async () => {
    doble.escrituras.set('rrhh_tramites', { data: null, error: { message: 'El trámite tiene que ser de la empresa de la persona' } })
    const r = await s.crearTramiteEn(AMBITO, EMP, {
      employee_id: ANA, tipo: 'libre', asunto: 'Consulta', descripcion: 'x', datos: {}, solicitante_email: 'ana@mpl.hn',
    })
    expect(r).toEqual({ ok: false, error: 'El trámite tiene que ser de la empresa de la persona' })
  })

  it('cancelarTramiteEn lleva el estado y la persona en el WHERE; cero filas es error', async () => {
    expect(await s.cancelarTramiteEn(AMBITO, T1, ANA, 'ana@mpl.hn')).toBeNull()
    const u = doble.de('rrhh_tramites', 'update')[0]!
    expect(u.payload).toMatchObject({ estado: 'cancelada', resuelto_por_email: 'ana@mpl.hn' })
    expect(Object.keys(u.payload as object).sort()).toEqual(['estado', 'resuelto_el', 'resuelto_por_email'])
    expect(u.filtros).toEqual(expect.arrayContaining([`eq:id=${T1}`, 'eq:estado=pendiente', `eq:employee_id=${ANA}`, `eq:empresa_id=${EMP}`]))

    doble.escrituras.set('rrhh_tramites', { data: [], error: null })
    expect(await s.cancelarTramiteEn(AMBITO, T1, ANA, 'ana@mpl.hn')).toBe('El trámite cambió mientras tanto: recarga la página')
  })

  it('traducirError deja pasar los mensajes del trigger y oculta lo demás', () => {
    expect(s.traducirError('Un trámite resuelto no cambia de estado')).toBe('Un trámite resuelto no cambia de estado')
    expect(s.traducirError('Un trámite resuelto no se modifica')).toBe('Un trámite resuelto no se modifica')
    expect(s.traducirError('new row violates check constraint "rrhh_tramites_datos_acotados"')).toBe('Algún dato del trámite no es válido')
    expect(s.traducirError('fetch failed')).toBe(s.ERROR_GENERICO)
    expect(consola).toHaveBeenCalledWith('Trámites: una escritura falló:', 'fetch failed')
  })

  it('registrarAdjuntoEn guarda el adjunto como documento "otro" colgado del trámite', async () => {
    const adjunto = { storagePath: `${ANA}/x-nota.pdf`, nombreOriginal: 'nota.pdf', tipoMime: 'application/pdf', bytes: 1000 }
    expect(await s.registrarAdjuntoEn({ tramiteId: T1, employeeId: ANA, email: 'ana@mpl.hn', adjunto })).toBeNull()
    expect(doble.de('rrhh_documentos', 'insert')[0]!.payload).toMatchObject({
      employee_id: ANA, tipo: 'otro', storage_path: adjunto.storagePath, tramite_id: T1, subido_por_email: 'ana@mpl.hn',
      nombre_original: 'nota.pdf', tipo_mime: 'application/pdf', tamano_bytes: 1000,
    })
  })

  it('registrarAdjuntoEn: si falla devuelve un aviso, y la consola no lleva ids ni correos', async () => {
    doble.escrituras.set('rrhh_documentos', { data: null, error: { message: 'El trámite tiene que estar pendiente y ser de la misma persona y empresa' } })
    const adjunto = { storagePath: `${ANA}/x-nota.pdf`, nombreOriginal: 'nota.pdf', tipoMime: 'application/pdf', bytes: 1000 }
    const aviso = await s.registrarAdjuntoEn({ tramiteId: T1, employeeId: ANA, email: 'ana@mpl.hn', adjunto })
    expect(aviso).toMatch(/el adjunto no se pudo guardar/)
    const logs = JSON.stringify(consola.mock.calls)
    expect(logs).not.toContain(ANA)
    expect(logs).not.toContain(T1)
    expect(logs).not.toContain('ana@mpl.hn')
  })
})

describe('getHilosYAdjuntos', () => {
  const ids = Array.from({ length: 170 }, (_, i) => `${String(i).padStart(8, '0')}-0000-4000-8000-000000000000`)

  it('lee por trozos de 80 ids y descarta lo que no es de esos trámites', async () => {
    doble.lecturas.set('rrhh_comentarios', {
      data: [{ id: 'c1', autor_email: 'ana@mpl.hn', texto: 'hola', created_at: '2026-10-10T15:00:00Z', tramite_id: ids[0] }],
      error: null,
    })
    doble.lecturas.set('rrhh_documentos', {
      data: [
        { id: DOC, tramite_id: ids[1], nombre_original: 'nota.pdf' },
        { id: 'ajeno', tramite_id: T2, nombre_original: 'otro.pdf' },
      ],
      error: null,
    })
    const r = await s.getHilosYAdjuntos(ids)
    expect(doble.de('rrhh_documentos', 'select')).toHaveLength(3)
    expect(doble.de('rrhh_comentarios', 'select')).toHaveLength(3)
    expect(r.comentarios[ids[0]!]).toEqual([{ id: 'c1', autor_email: 'ana@mpl.hn', texto: 'hola', created_at: '2026-10-10T15:00:00Z' }])
    expect(r.adjuntos).toEqual({ [ids[1]!]: { id: DOC, nombre: 'nota.pdf' } })
  })

  it('cada trozo pide sus 80 ids (o menos), y solo adjuntos tipo "otro"', async () => {
    await s.getHilosYAdjuntos(ids)
    const docs = doble.de('rrhh_documentos', 'select')
    const largos = docs.map(d => d.filtros.find(f => f.startsWith('in:tramite_id='))!.split('|').length)
    expect(largos).toEqual([80, 80, 10])
    for (const d of docs) expect(d.filtros).toContain('eq:tipo=otro')
    // Ni el path ni el dueño del documento: solo lo que pinta el botón.
    expect(docs[0]!.columnas).not.toContain('storage_path')
  })

  it('los ids repetidos no repiten consultas', async () => {
    await s.getHilosYAdjuntos([T1, T1, T2])
    expect(doble.de('rrhh_documentos', 'select')).toHaveLength(1)
    expect(doble.de('rrhh_documentos', 'select')[0]!.filtros).toContain(`in:tramite_id=[${T1}|${T2}]`)
  })

  it('un error de lectura se lanza', async () => {
    doble.lecturas.set('rrhh_documentos', { data: null, error: { message: 'fetch failed' } })
    await expect(s.getHilosYAdjuntos([T1])).rejects.toThrow('fetch failed')
  })

  it('sin ids no consulta nada', async () => {
    expect(await s.getHilosYAdjuntos([])).toEqual({ comentarios: {}, adjuntos: {} })
    expect(doble.anotaciones).toEqual([])
  })
})
