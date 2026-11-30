import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'
import { almacen, doble } from './doble-supabase'
import { ANA, BETO, DOC, EMP, EMP_AISA, fila, OBJ, T1, T2 } from './fixtures'

const m = vi.hoisted(() => ({
  ErrorRrhh: class ErrorRrhh extends Error {
    constructor(public readonly motivo: string, mensaje: string) { super(mensaje) }
  },
  role: 'colaborador',
  canSeeCompensation: true,
  email: 'ana@mpl.hn',
  employeeId: '11111111-1111-4111-8111-111111111111' as string | null,
  ambito: null as unknown,
  falloGuard: null as Error | null,
  revalidatePath: vi.fn(),
  notificar: vi.fn(),
  programados: [] as Promise<unknown>[],
}))
vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('@/lib/rrhh/guard', () => ({
  ErrorRrhh: m.ErrorRrhh,
  requireRrhhPerms: async () => {
    if (m.falloGuard) throw m.falloGuard
    return {
      email: m.email, perms: { role: m.role, canSeeCompensation: m.canSeeCompensation },
      alcance: { tipo: 'propio' }, ambito: m.ambito, empresas: [], puedeVerConsolidado: false,
    }
  },
  miColaboradorId: async () => m.employeeId,
}))
vi.mock('next/cache', () => ({ revalidatePath: m.revalidatePath }))
vi.mock('@/lib/fechas', () => ({ fechaEnHonduras: () => '2026-10-17' }))
vi.mock('next/server', () => ({
  after: (fn: () => unknown) => { m.programados.push(Promise.resolve().then(fn)) },
}))
vi.mock('@/lib/rrhh/notificaciones-server', () => ({ notificar: m.notificar }))

const a = await import('./tramites-actions')
const NO_EXISTE = { ok: false, error: 'Ese trámite no existe' }
const esperarAvisos = () => Promise.allSettled(m.programados)
const PATH = `${ANA}/${OBJ}-nota.pdf`
const ADJUNTO = { storagePath: PATH, nombreOriginal: 'nota.pdf', tipoMime: 'application/pdf', bytes: 1000 }
const LIBRE = { tipo: 'libre', asunto: 'Préstamo', descripcion: 'Quiero saber cómo pedirlo' }

beforeEach(() => {
  doble.reiniciar()
  almacen.reiniciar()
  m.role = 'colaborador'
  m.canSeeCompensation = true
  m.email = 'ana@mpl.hn'
  m.employeeId = ANA
  m.ambito = ambitoUna(EMP)
  m.falloGuard = null
  m.revalidatePath.mockClear()
  m.programados.length = 0
  m.notificar.mockReset().mockResolvedValue({ filas: 0, enviados: 0, fallidos: 0, deshabilitado: false, errores: [] })
  doble.lecturas.set('employees', { data: [{ id: ANA, empresa_id: EMP }], error: null })
  almacen.listado = [{ name: `${OBJ}-nota.pdf`, metadata: { size: 1000, mimetype: 'application/pdf' } }]
})

describe('quién usa Mis trámites', () => {
  it('el auditor no crea ni cancela, y no se escribe nada', async () => {
    m.role = 'auditor'
    expect(await a.crearTramite(LIBRE, null)).toEqual({ ok: false, error: 'Tu rol no usa Mis trámites' })
    expect(await a.cancelarTramite(T1)).toEqual({ ok: false, error: 'Tu rol no usa Mis trámites' })
    expect(await a.crearUrlAdjuntoTramite('nota.pdf', 'application/pdf', 1000))
      .toEqual({ ok: false, error: 'Tu rol no usa Mis trámites' })
    expect(doble.anotaciones).toEqual([])
    expect(almacen.urlsDeSubida).toEqual([])
  })

  it('sin fila en el padrón no se crea nada', async () => {
    m.employeeId = null
    expect(await a.crearTramite(LIBRE, null)).toEqual({ ok: false, error: 'Tu usuario no está vinculado a un colaborador del padrón' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('los motivos del guard se traducen y un error ajeno al guard se relanza', async () => {
    m.falloGuard = new m.ErrorRrhh('no_autenticado', 'detalle')
    expect(await a.crearTramite(LIBRE, null)).toEqual({ ok: false, error: 'Tu sesión expiró: vuelve a iniciar sesión' })
    m.falloGuard = new Error('fetch failed')
    await expect(a.comentarTramite(T1, 'hola')).rejects.toThrow('fetch failed')
  })
})

describe('crearTramite', () => {
  it('la persona sale de la sesión: un employee_id en la entrada se ignora', async () => {
    const r = await a.crearTramite({ tipo: 'constancia_sin_sueldo', destinatario: 'Embajada', descripcion: '', employee_id: BETO }, null)
    expect(r).toEqual({ ok: true, id: 'nuevo' })
    expect(doble.de('rrhh_tramites', 'insert')[0]!.payload).toEqual({
      employee_id: ANA, tipo: 'constancia_sin_sueldo', asunto: 'Constancia de trabajo', descripcion: '',
      datos: { destinatario: 'Embajada' }, solicitante_email: 'ana@mpl.hn', estado: 'pendiente', empresa_id: EMP,
    })
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh', 'layout')
  })

  it('en consolidado no se crea: rechaza antes de leer nada', async () => {
    // Hasta el 2026-11-21 esto creaba el trámite. Con `insertarEnEmpresa` funcionaba —la empresa
    // salía de la ficha de la persona— pero la franja de arriba decía «solo lectura».
    m.ambito = ambitoVarias([EMP, EMP_AISA])
    expect(await a.crearTramite(LIBRE, null)).toEqual({ ok: false, error: 'No se puede escribir en el consolidado: elegí una empresa antes de crear o modificar' })
    expect(doble.anotaciones).toEqual([])
  })

  it('en consolidado tampoco se comprueba el adjunto: no se paga ninguna lectura', async () => {
    // El cerrojo va ANTES del bloque del adjunto, que consulta el bucket y la tabla de documentos.
    m.ambito = ambitoVarias([EMP, EMP_AISA])
    expect((await a.crearTramite(LIBRE, ADJUNTO)).ok).toBe(false)
    expect(doble.anotaciones).toEqual([])
    expect(almacen.listados).toEqual([])
  })

  it('crear un trámite avisa a RRHH sin asunto ni descripción', async () => {
    const r = await a.crearTramite({ tipo: 'libre', asunto: 'ASUNTO-X', descripcion: 'DESC-X' }, null)
    await esperarAvisos()
    expect(r).toEqual({ ok: true, id: 'nuevo' })
    expect(m.notificar).toHaveBeenCalledTimes(1)
    const evento = m.notificar.mock.calls[0][0]
    expect(evento).toEqual({
      aviso: { tipo: 'tramite_nuevo', tipoTramite: 'libre', pedidoEl: '2026-10-17', rango: null },
      referenciaId: 'nuevo', sujetoEmployeeId: ANA, actorEmail: 'ana@mpl.hn', ambito: m.ambito, empresaId: EMP,
    })
    const texto = JSON.stringify(evento)
    expect(texto).not.toContain('ASUNTO-X')
    expect(texto).not.toContain('DESC-X')
  })

  it('si el trámite no se crea, no hay aviso', async () => {
    doble.escrituras.set('rrhh_tramites', { data: null, error: { message: 'boom' } })
    const r = await a.crearTramite(LIBRE, null)
    await esperarAvisos()
    expect(r.ok).toBe(false)
    expect(m.notificar).not.toHaveBeenCalled()
  })

  it('si notificar falla, la acción igual sale bien', async () => {
    m.notificar.mockRejectedValue(new Error('correo caído'))
    const r = await a.crearTramite(LIBRE, null)
    await esperarAvisos()
    expect(r).toEqual({ ok: true, id: 'nuevo' })
    expect(m.notificar).toHaveBeenCalledTimes(1)
  })

  it('tampoco cuelan la empresa, el estado ni el correo', async () => {
    await a.crearTramite({ ...LIBRE, empresa_id: EMP_AISA, estado: 'aprobada', solicitante_email: 'otra@mpl.hn' }, null)
    expect(doble.de('rrhh_tramites', 'insert')[0]!.payload).toMatchObject({
      empresa_id: EMP, estado: 'pendiente', solicitante_email: 'ana@mpl.hn', employee_id: ANA,
    })
  })

  it('si la empresa de la persona no está en la vista actual, se le pide elegirla', async () => {
    doble.lecturas.set('employees', { data: [{ id: ANA, empresa_id: EMP_AISA }], error: null })
    const r = await a.crearTramite(LIBRE, null)
    expect(r).toEqual({ ok: false, error: 'Tu empresa no está en la vista actual: elígela en la franja de arriba para crear el trámite' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('la solicitud libre con adjunto registra el documento colgado del trámite, después de crearlo', async () => {
    expect(await a.crearTramite(LIBRE, ADJUNTO)).toEqual({ ok: true, id: 'nuevo' })
    expect(doble.de('rrhh_documentos', 'insert')[0]!.payload).toMatchObject({
      storage_path: PATH, tramite_id: 'nuevo', tipo: 'otro', employee_id: ANA, subido_por_email: 'ana@mpl.hn',
    })
    const ops = doble.escriturasHechas().map(x => x.tabla)
    expect(ops).toEqual(['rrhh_tramites', 'rrhh_documentos'])
    // El objeto real se miró en el bucket, en la carpeta de la persona.
    expect(almacen.listados).toEqual([{ bucket: 'rrhh-documentos', carpeta: ANA, search: `${OBJ}-nota.pdf` }])
  })

  it('el nombre que se guarda del adjunto sale saneado: sin rutas, sin caracteres de control y acotado', async () => {
    const nombreOriginal = `../../${BETO}/\u0007` + 'x'.repeat(150) + '.pdf'
    expect((await a.crearTramite(LIBRE, { ...ADJUNTO, nombreOriginal })).ok).toBe(true)
    const guardado = (doble.de('rrhh_documentos', 'insert')[0]!.payload as { nombre_original: string }).nombre_original
    expect(guardado).toMatch(/^[a-zA-Z0-9._-]+$/)
    expect(guardado).not.toContain('/')
    expect(guardado).not.toContain('..')
    expect(guardado.length).toBeLessThanOrEqual(70)
    expect(guardado.endsWith('.pdf')).toBe(true)
  })

  it('si el adjunto no se puede registrar, el trámite queda y la respuesta lleva un aviso', async () => {
    doble.escrituras.set('rrhh_documentos', { data: null, error: { message: 'duplicate key' } })
    const r = await a.crearTramite(LIBRE, ADJUNTO)
    expect(r).toEqual({
      ok: true, id: 'nuevo',
      aviso: 'El trámite se creó, pero el adjunto no se pudo guardar. Escríbele a RRHH en el hilo del trámite.',
    })
  })

  it('un adjunto en la carpeta de otra persona, o en una constancia, se rechaza antes de escribir', async () => {
    expect(await a.crearTramite(LIBRE, { ...ADJUNTO, storagePath: `${BETO}/${OBJ}-nota.pdf` }))
      .toEqual({ ok: false, error: 'La ruta del adjunto no es válida' })
    expect(await a.crearTramite(LIBRE, { ...ADJUNTO, storagePath: `${ANA}/../${BETO}/${OBJ}-nota.pdf` }))
      .toEqual({ ok: false, error: 'La ruta del adjunto no es válida' })
    expect(await a.crearTramite({ tipo: 'constancia_sin_sueldo', destinatario: '', descripcion: '' }, ADJUNTO))
      .toEqual({ ok: false, error: 'Solo una solicitud a RRHH lleva adjunto' })
    expect(doble.escriturasHechas()).toEqual([])
    expect(almacen.listados).toEqual([])
  })

  it('un archivo YA registrado (p. ej. la propia constancia con sueldo) no se adjunta: se rechaza antes de crear nada', async () => {
    const CONSTANCIA = `${ANA}/${OBJ}-constancia-CT-2026-0001.pdf`
    almacen.listado = [{ name: `${OBJ}-constancia-CT-2026-0001.pdf`, metadata: { size: 1000, mimetype: 'application/pdf' } }]
    doble.lecturas.set('rrhh_documentos', { data: [{ id: DOC, storage_path: CONSTANCIA }], error: null })
    const r = await a.crearTramite(LIBRE, { ...ADJUNTO, storagePath: CONSTANCIA })
    expect(r).toEqual({ ok: false, error: 'Ese archivo no se puede adjuntar: súbelo de nuevo' })
    expect(doble.escriturasHechas()).toEqual([])
    // Se buscó por la ruta exacta.
    expect(doble.de('rrhh_documentos', 'select')[0]!.filtros).toContain(`eq:storage_path=${CONSTANCIA}`)
  })

  it('un archivo recién subido (sin registro) se adjunta: otro documento de la persona no lo bloquea', async () => {
    doble.lecturas.set('rrhh_documentos', { data: [{ id: DOC, storage_path: `${ANA}/${OBJ}-otro.pdf` }], error: null })
    expect(await a.crearTramite(LIBRE, ADJUNTO)).toEqual({ ok: true, id: 'nuevo' })
  })

  it('si no se puede comprobar el registro, no se crea nada', async () => {
    doble.lecturas.set('rrhh_documentos', { data: null, error: { message: 'timeout' } })
    const r = await a.crearTramite(LIBRE, ADJUNTO)
    expect(r.ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('un adjunto que no está en el bucket con ese tamaño se rechaza', async () => {
    almacen.listado = [{ name: `${OBJ}-nota.pdf`, metadata: { size: 999999, mimetype: 'application/pdf' } }]
    const r = await a.crearTramite(LIBRE, ADJUNTO)
    expect(r.ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('un adjunto que no está en el bucket, o con otro tipo, se rechaza', async () => {
    almacen.listado = []
    expect((await a.crearTramite(LIBRE, ADJUNTO)).ok).toBe(false)
    almacen.listado = [{ name: `${OBJ}-nota.pdf`, metadata: { size: 1000, mimetype: 'application/x-msdownload' } }]
    expect((await a.crearTramite(LIBRE, ADJUNTO)).ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('una entrada inválida no escribe nada', async () => {
    expect((await a.crearTramite({ tipo: 'libre', asunto: '', descripcion: 'x' }, null))).toEqual({ ok: false, error: 'Escribe el asunto' })
    expect((await a.crearTramite({ tipo: 'cambio_de_datos' }, null)).ok).toBe(false)
    expect((await a.crearTramite(null, null)).ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('un permiso especial sin política cargada no se pide (los tipos salen de rrhh_politicas)', async () => {
    doble.lecturas.set('rrhh_politicas', {
      data: [{ clave: 'permiso_especial.matrimonio.dias', valor: null, unidad: 'dias_habiles', etiqueta: 'Matrimonio' }], error: null,
    })
    const r = await a.crearTramite({ tipo: 'permiso_especial', permiso: 'matrimonio', desde: '2026-11-02' }, null)
    expect(r).toEqual({ ok: false, error: 'Ese permiso especial no está disponible' })
    expect(doble.escriturasHechas()).toEqual([])
  })
})

describe('crearUrlAdjuntoTramite', () => {
  it('el path lo decide el servidor, en la carpeta de la persona de la sesión', async () => {
    const r = await a.crearUrlAdjuntoTramite('nota.pdf', 'application/pdf', 1000)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.path.startsWith(`${ANA}/`)).toBe(true)
      expect(r.path.endsWith('-nota.pdf')).toBe(true)
      expect(r.url).toBe(`https://subida.test/${r.path}`)
    }
  })

  it('en consolidado no se prepara la subida: el bucket no se toca', async () => {
    // Es el primer paso de crear un trámite. Dejar subir el archivo para rechazar el trámite
    // después deja basura en el bucket y hace creer que faltó poco.
    m.ambito = ambitoVarias([EMP, EMP_AISA])
    expect(await a.crearUrlAdjuntoTramite('nota.pdf', 'application/pdf', 1000)).toEqual({
      ok: false, error: 'No se puede escribir en el consolidado: elegí una empresa antes de crear o modificar',
    })
    expect(almacen.urlsDeSubida).toEqual([])
  })

  it('un nombre con barras no cambia la carpeta', async () => {
    const r = await a.crearUrlAdjuntoTramite(`../${BETO}/nota.pdf`, 'application/pdf', 1000)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.path.split('/')).toHaveLength(2)
      expect(r.path.startsWith(`${ANA}/`)).toBe(true)
    }
  })

  it('un archivo de 20 MB, un ejecutable o un tamaño que no es número se rechazan', async () => {
    expect((await a.crearUrlAdjuntoTramite('x.pdf', 'application/pdf', 20 * 1024 * 1024)).ok).toBe(false)
    expect((await a.crearUrlAdjuntoTramite('x.exe', 'application/x-msdownload', 10)).ok).toBe(false)
    expect((await a.crearUrlAdjuntoTramite('x.pdf', 'application/pdf', '10' as unknown as number)).ok).toBe(false)
    expect(almacen.urlsDeSubida).toEqual([])
  })

  it('si el bucket no da la URL, un mensaje en limpio', async () => {
    almacen.errorUrlSubida = { message: 'bucket caído' }
    expect(await a.crearUrlAdjuntoTramite('nota.pdf', 'application/pdf', 1000))
      .toEqual({ ok: false, error: 'No se pudo preparar la subida del archivo' })
  })
})

describe('cancelarTramite', () => {
  it('ajeno e inexistente dan el mismo mensaje y no escriben', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila({ employee_id: BETO })], error: null })
    expect(await a.cancelarTramite(T1)).toEqual(NO_EXISTE)
    doble.lecturas.set('rrhh_tramites', { data: [], error: null })
    expect(await a.cancelarTramite(T1)).toEqual(NO_EXISTE)
    expect(await a.cancelarTramite('no-es-uuid')).toEqual(NO_EXISTE)
    expect(doble.escriturasHechas()).toEqual([])
    expect(almacen.borrados).toEqual([])
  })

  it('en consolidado no se cancela: rechaza antes de leer nada', async () => {
    m.ambito = ambitoVarias([EMP, EMP_AISA])
    doble.lecturas.set('rrhh_tramites', { data: [fila()], error: null })
    expect(await a.cancelarTramite(T1)).toEqual({ ok: false, error: 'No se puede escribir en el consolidado: elegí una empresa antes de crear o modificar' })
    expect(doble.anotaciones).toEqual([])
  })

  it('ajeno e inexistente hacen la misma única lectura', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila({ employee_id: BETO })], error: null })
    await a.cancelarTramite(T1)
    const ajeno = doble.anotaciones.length
    doble.reiniciar()
    await a.cancelarTramite(T1)
    expect(doble.anotaciones.length).toBe(ajeno)
    expect(ajeno).toBe(1)
  })

  it('uno de otra empresa tampoco existe', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila({ empresa_id: EMP_AISA })], error: null })
    expect(await a.cancelarTramite(T1)).toEqual(NO_EXISTE)
  })

  it('el propio pendiente se cancela; uno ya resuelto no', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila()], error: null })
    expect(await a.cancelarTramite(T1)).toEqual({ ok: true })
    expect(doble.de('rrhh_tramites', 'update')[0]!.payload).toMatchObject({ estado: 'cancelada', resuelto_por_email: 'ana@mpl.hn' })
    doble.lecturas.set('rrhh_tramites', { data: [fila({ estado: 'aprobada' })], error: null })
    expect(await a.cancelarTramite(T1)).toEqual({ ok: false, error: 'Este trámite ya está aprobado: no cambia de estado.' })
    expect(doble.de('rrhh_tramites', 'update')).toHaveLength(1)
  })

  it('con adjunto: se cancela sin tocar el adjunto (queda congelado como parte del registro)', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila()], error: null })
    doble.lecturas.set('rrhh_documentos', { data: [{ id: DOC, storage_path: PATH, tramite_id: T1 }], error: null })
    expect(await a.cancelarTramite(T1)).toEqual({ ok: true })
    const escrituras = doble.escriturasHechas()
    expect(escrituras.map(x => `${x.tabla}:${x.op}`)).toEqual(['rrhh_tramites:update'])
    expect(escrituras[0]!.filtros).toEqual(expect.arrayContaining(['eq:estado=pendiente', `eq:employee_id=${ANA}`]))
    expect(doble.de('rrhh_documentos')).toEqual([])
    expect(almacen.borrados).toEqual([])
  })

  it('si la cancelación falla, el adjunto tampoco se toca', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila()], error: null })
    doble.escrituras.set('rrhh_tramites', { data: null, error: { message: 'Un trámite resuelto no cambia de estado' } })
    expect(await a.cancelarTramite(T1)).toEqual({ ok: false, error: 'Un trámite resuelto no cambia de estado' })
    expect(doble.de('rrhh_documentos')).toEqual([])
    expect(almacen.borrados).toEqual([])
  })

  it('un permiso especial cancelado borra sus días sobrantes, solo por su tramite_id', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila({ tipo: 'permiso_especial' })], error: null })
    expect(await a.cancelarTramite(T1)).toEqual({ ok: true })
    expect(doble.escriturasHechas().map(x => `${x.tabla}:${x.op}`)).toEqual(['rrhh_tramites:update', 'rrhh_ausencias:delete'])
    expect(doble.de('rrhh_ausencias', 'delete')[0]!.filtros).toEqual([`eq:tramite_id=${T1}`, `eq:empresa_id=${EMP}`])
  })

  it('si la cancelación del permiso no se aplicó, no se borra nada; si el borrado falla, la cancelación igual vale', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila({ tipo: 'permiso_especial' })], error: null })
    doble.escrituras.set('rrhh_tramites', { data: [], error: null })
    expect((await a.cancelarTramite(T1)).ok).toBe(false)
    expect(doble.de('rrhh_ausencias')).toEqual([])

    const consola = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      doble.escrituras.delete('rrhh_tramites')
      doble.escrituras.set('rrhh_ausencias', { data: null, error: { message: 'La ausencia de un trámite resuelto no se borra' } })
      expect(await a.cancelarTramite(T1)).toEqual({ ok: true })
      expect(JSON.stringify(consola.mock.calls)).not.toContain(T1)
    } finally {
      consola.mockRestore()
    }
  })

  it('cancelar una solicitud libre no toca el calendario', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila()], error: null })
    expect(await a.cancelarTramite(T1)).toEqual({ ok: true })
    expect(doble.de('rrhh_ausencias')).toEqual([])
  })

  it('RRHH no cancela el trámite de otra persona por esta vía', async () => {
    m.role = 'admin_rrhh'; m.email = 'rrhh@mpl.hn'; m.employeeId = BETO
    doble.lecturas.set('rrhh_tramites', { data: [fila()], error: null })
    expect(await a.cancelarTramite(T1)).toEqual(NO_EXISTE)
    expect(doble.escriturasHechas()).toEqual([])
  })
})

describe('comentarTramite', () => {
  it('la persona comenta el suyo; RRHH cualquiera de su ámbito', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila()], error: null })
    expect(await a.comentarTramite(T1, ' hola ')).toEqual({ ok: true, id: 'nuevo' })
    expect(doble.de('rrhh_comentarios', 'insert')[0]!.payload).toEqual({ tramite_id: T1, autor_email: 'ana@mpl.hn', texto: 'hola', empresa_id: EMP })

    m.role = 'analista_rrhh'; m.email = 'rrhh@mpl.hn'; m.employeeId = null
    expect(await a.comentarTramite(T1, 'te respondo')).toEqual({ ok: true, id: 'nuevo' })
    expect(doble.de('rrhh_comentarios', 'insert')[1]!.payload).toMatchObject({ autor_email: 'rrhh@mpl.hn' })
  })

  it('un colaborador no comenta el de otro, y la jefatura no comenta el de su equipo', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila({ employee_id: BETO })], error: null })
    expect(await a.comentarTramite(T1, 'hola')).toEqual(NO_EXISTE)
    m.role = 'jefatura'
    expect(await a.comentarTramite(T1, 'hola')).toEqual(NO_EXISTE)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('uno de otra empresa, o un id que no es uuid, tampoco existe', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila({ empresa_id: EMP_AISA })], error: null })
    expect(await a.comentarTramite(T1, 'hola')).toEqual(NO_EXISTE)
    expect(await a.comentarTramite('x', 'hola')).toEqual(NO_EXISTE)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('en consolidado no se comenta: rechaza antes de leer nada', async () => {
    m.ambito = ambitoVarias([EMP, EMP_AISA])
    doble.lecturas.set('rrhh_tramites', { data: [fila()], error: null })
    expect(await a.comentarTramite(T1, 'hola')).toEqual({
      ok: false, error: 'No se puede escribir en el consolidado: elegí una empresa antes de crear o modificar',
    })
    expect(doble.anotaciones).toEqual([])
  })

  it('un comentario vacío o demasiado largo no se guarda', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila()], error: null })
    expect(await a.comentarTramite(T1, '   ')).toEqual({ ok: false, error: 'El comentario está vacío' })
    expect((await a.comentarTramite(T1, 'x'.repeat(2001))).ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('el hilo sigue abierto en un trámite resuelto (como en las solicitudes)', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila({ estado: 'rechazada' })], error: null })
    expect(await a.comentarTramite(T1, '¿por qué?')).toEqual({ ok: true, id: 'nuevo' })
  })

  it('si la base no guarda, un mensaje en limpio', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila()], error: null })
    doble.escrituras.set('rrhh_comentarios', { data: null, error: { message: 'boom' } })
    expect(await a.comentarTramite(T1, 'hola')).toEqual({ ok: false, error: 'No se pudo guardar el comentario' })
  })
})

describe('descargarDocumentoTramite', () => {
  it('la persona baja el documento de su trámite con una URL de 60 segundos', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila()], error: null })
    doble.lecturas.set('rrhh_documentos', { data: [{ id: DOC, storage_path: PATH, tramite_id: T1 }], error: null })
    expect(await a.descargarDocumentoTramite(T1, DOC)).toEqual({ ok: true, url: `https://firmada.test/${PATH}` })
    expect(almacen.firmadas).toEqual([{ path: PATH, segundos: 60, opciones: undefined }])
  })

  it('descargar uno ajeno, o un documento de otro trámite, es "no existe" y no firma nada', async () => {
    doble.lecturas.set('rrhh_tramites', { data: [fila({ employee_id: BETO })], error: null })
    expect(await a.descargarDocumentoTramite(T1, DOC)).toEqual(NO_EXISTE)
    doble.lecturas.set('rrhh_tramites', { data: [fila()], error: null })
    doble.lecturas.set('rrhh_documentos', { data: [{ id: DOC, storage_path: PATH, tramite_id: T2 }], error: null })
    expect(await a.descargarDocumentoTramite(T1, DOC)).toEqual(NO_EXISTE)
    doble.lecturas.set('rrhh_documentos', { data: [], error: null })
    expect(await a.descargarDocumentoTramite(T1, DOC)).toEqual(NO_EXISTE)
    expect(await a.descargarDocumentoTramite(T1, 'x')).toEqual(NO_EXISTE)
    expect(almacen.firmadas).toEqual([])
  })

  it('la jefatura no baja el del trámite de alguien de su equipo', async () => {
    m.role = 'jefatura'; m.employeeId = BETO
    doble.lecturas.set('rrhh_tramites', { data: [fila()], error: null })
    doble.lecturas.set('rrhh_documentos', { data: [{ id: DOC, storage_path: PATH, tramite_id: T1 }], error: null })
    expect(await a.descargarDocumentoTramite(T1, DOC)).toEqual(NO_EXISTE)
    expect(almacen.firmadas).toEqual([])
  })

  it('RRHH sin compensación no baja la constancia con sueldo de otra persona', async () => {
    m.role = 'analista_rrhh'; m.email = 'rrhh@mpl.hn'; m.employeeId = null; m.canSeeCompensation = false
    doble.lecturas.set('rrhh_tramites', { data: [fila({ tipo: 'constancia_con_sueldo' })], error: null })
    doble.lecturas.set('rrhh_documentos', { data: [{ id: DOC, storage_path: PATH, tramite_id: T1 }], error: null })
    expect(await a.descargarDocumentoTramite(T1, DOC)).toEqual(NO_EXISTE)
    expect(almacen.firmadas).toEqual([])
  })

  it('la persona dueña sí baja su constancia con sueldo aunque su rol no vea compensación', async () => {
    m.canSeeCompensation = false
    doble.lecturas.set('rrhh_tramites', { data: [fila({ tipo: 'constancia_con_sueldo' })], error: null })
    doble.lecturas.set('rrhh_documentos', { data: [{ id: DOC, storage_path: PATH, tramite_id: T1 }], error: null })
    expect((await a.descargarDocumentoTramite(T1, DOC)).ok).toBe(true)
  })
})

describe('el archivo de acciones', () => {
  const fuente = readFileSync('lib/rrhh/tramites/tramites-actions.ts', 'utf8')

  it("es 'use server' y solo exporta funciones async", () => {
    expect(fuente.trimStart().startsWith("'use server'")).toBe(true)
    const exportadas = fuente.split(/\r?\n/).filter(l => l.startsWith('export '))
    expect(exportadas.length).toBeGreaterThan(0)
    for (const l of exportadas) expect(l).toMatch(/^export (async function|type|interface) /)
  })

  it('cada acción empieza por exigirSesion o exigirPersona', () => {
    const bloques = fuente.split(/\r?\nexport async function /).slice(1)
    expect(bloques.length).toBeGreaterThanOrEqual(5)
    for (const b of bloques) {
      const nombre = b.slice(0, b.indexOf('('))
      expect(b.indexOf('await '), nombre).toBe(b.search(/await exigir(Sesion|Persona)\(\)/))
    }
  })

  it('no registra en consola datos de la persona ni del trámite', () => {
    for (const l of fuente.split(/\r?\n/).filter(x => x.includes('console.'))) {
      expect(l).not.toMatch(/email|employeeId|texto|asunto|descripcion|storage_?[pP]ath|\bid\b/)
    }
  })
})
