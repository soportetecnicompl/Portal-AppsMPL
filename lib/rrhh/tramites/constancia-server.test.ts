import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'
import { montoDeContrato } from '../contrato-documento'
import { almacen, doble } from './doble-supabase'
import { ANA, EMP, EMP_AISA, fila, T1 } from './fixtures'
import { textoDelPdf } from './leer-pdf'
import { NUMERO_AL_EMITIR, SUELDO_OCULTO } from './marcadores'

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./doble-supabase')
  return { getSupabase: () => supabaseFalso }
})

const s = await import('./constancia-server')
const AMBITO = ambitoUna(EMP)
const SUELDO = `HNL ${montoDeContrato(25000)}`
const CUERPO = 'Hacemos constar que {{nombre}}, identidad {{identidad}}, es {{puesto}} de {{departamento}} en {{empresa}} desde el {{fecha_ingreso}}. Constancia {{numero}} del {{fecha_emision}}.'
const PERSONA = {
  id: ANA, first_name: 'Ana', last_name: 'Pérez', start_date: '2021-03-03', empresa_id: EMP, puesto_id: 'pu1', departamento_id: 'de1',
  status: 'active', end_date: null as string | null,
}
const OTRA_EMPRESA = { ok: false, error: 'La persona ya no es de la empresa de este trámite: recházalo y que lo vuelva a pedir.' }
const INACTIVA = {
  ok: false,
  error: 'La persona ya no está activa: rechaza el trámite o aclara con ella su situación antes de emitir una constancia.',
}
const CONTRATO_TERMINADO = {
  ok: false,
  error: 'No se puede emitir la constancia: el contrato vigente ya terminó. Actualiza el contrato o rechaza el trámite.',
}
const PLANTILLA = { id: 'pl1', nombre: 'v1' }

function cargar(cuerpo = CUERPO, modelo = 'constancia_sin_sueldo', extra: { identidad?: string; contrato?: unknown[]; persona?: unknown } = {}) {
  doble.lecturas.set('rrhh_tramite_plantillas', { data: [{ id: 'pl1', modelo, nombre: 'v1', cuerpo, activa: true, creada_por_email: '', created_at: '' }], error: null })
  doble.colas.set('employees', [
    { data: [extra.persona ?? PERSONA], error: null },
    { data: [{ first_name: 'Marta', last_name: 'Rivera', email: 'rrhh@mpl.hn' }], error: null },
  ])
  doble.lecturas.set('rrhh_expediente', { data: [{ identidad: extra.identidad ?? '0801-1990-12345' }], error: null })
  doble.lecturas.set('rrhh_empresas', { data: [{ id: EMP, nombre: 'MPL', razon_social: 'Mercadeo y Publicidad Latina, S.A.' }], error: null })
  doble.lecturas.set('rrhh_puestos', { data: [{ nombre: 'Analista' }], error: null })
  doble.lecturas.set('rrhh_departamentos', { data: [{ nombre: 'Operaciones' }], error: null })
  doble.lecturas.set('rrhh_contratos', { data: extra.contrato ?? [{ salario_base: 25000, moneda: 'HNL' }], error: null })
  doble.rpcRespuesta = { data: '2026-0007', error: null }
  almacen.listarSubidas = true
}

const AHORA = new Date(Date.UTC(2026, 9, 15, 16))
const emitir = (tipo: 'constancia_sin_sueldo' | 'constancia_con_sueldo' = 'constancia_sin_sueldo') =>
  s.emitirConstanciaEn({ ambito: AMBITO, tramite: fila({ tipo, datos: { destinatario: 'Embajada' } }), email: 'rrhh@mpl.hn', hoy: '2026-10-15', resolucion: '', ahora: AHORA })

/** Las líneas del PDF unidas por espacio: una frase partida al final de una línea se vuelve a juntar. */
const textoPlano = async (bytes: Uint8Array) => (await textoDelPdf(bytes)).replace(/\n/g, ' ')

const nadaEscrito = () => {
  expect(doble.rpcs).toEqual([])
  expect(almacen.subidas).toEqual([])
  expect(doble.escriturasHechas()).toEqual([])
}

beforeEach(() => {
  doble.reiniciar()
  almacen.reiniciar()
})

describe('emitirConstanciaEn', () => {
  it('sin sueldo: no lee rrhh_contratos, numera, sube el PDF, lo verifica, lo registra y recién entonces aprueba', async () => {
    cargar()
    expect(await emitir()).toEqual({ ok: true, numero: '2026-0007' })
    expect(doble.de('rrhh_contratos')).toEqual([])
    expect(doble.rpcs).toEqual([{ nombre: 'rrhh_tramite_siguiente_numero', params: { p_empresa_id: EMP } }])
    // La plantilla se lee UNA vez: la misma fila sirve para la comprobación y para el PDF.
    expect(doble.de('rrhh_tramite_plantillas')).toHaveLength(1)

    const texto = await textoPlano(almacen.subidas[0]!.bytes)
    for (const parte of ['Ana Pérez', '0801-1990-12345', 'Analista', 'Operaciones', 'Mercadeo y Publicidad Latina, S.A.', '3 de marzo de 2021', '2026-0007', '15 de octubre de 2026', 'Marta Rivera']) {
      expect(texto, parte).toContain(parte)
    }
    expect(texto).not.toContain(montoDeContrato(25000))
    expect(texto).not.toMatch(/\{|\}|undefined|null|«/)

    const subida = almacen.subidas[0]!
    expect(subida.path.startsWith(`${ANA}/`)).toBe(true)
    expect(subida.contentType).toBe('application/pdf')
    expect(subida.upsert).toBe(false)
    expect(almacen.listados).toHaveLength(1)
    expect(doble.de('rrhh_documentos', 'insert')[0]!.payload).toMatchObject({
      employee_id: ANA, tipo: 'constancia', tramite_id: fila().id, subido_por_email: 'rrhh@mpl.hn',
      fecha_emision: '2026-10-15', storage_path: subida.path, tipo_mime: 'application/pdf', tamano_bytes: subida.tamano,
    })
    const u = doble.de('rrhh_tramites', 'update')
    expect(u).toHaveLength(1)
    expect(u[0]!.payload).toMatchObject({
      estado: 'aprobada', documento_id: 'nuevo', numero: '2026-0007', resuelto_por_email: 'rrhh@mpl.hn',
      resuelto_el: AHORA.toISOString(), resolucion: '',
      datos: { destinatario: 'Embajada', plantilla: PLANTILLA },
    })
    const datos = (u[0]!.payload as { datos: { texto: string } }).datos
    expect(datos.texto).toContain('Constancia 2026-0007 del 15 de octubre de 2026')
    expect(u[0]!.filtros).toEqual(expect.arrayContaining(['eq:estado=pendiente', `eq:empresa_id=${EMP}`]))
    expect(doble.anotaciones.findIndex(a => a.tabla === 'rrhh_documentos')).toBeLessThan(doble.anotaciones.findIndex(a => a.tabla === 'rrhh_tramites' && a.op === 'update'))
    expect(almacen.borrados).toEqual([])
  })

  it('quien emite es de otra empresa (RRHH de MPL emite para AISA): igual sale su NOMBRE, leído sin el ámbito', async () => {
    cargar()
    doble.colas.set('employees', [
      { data: [PERSONA], error: null },
      { data: [{ first_name: 'Marta', last_name: 'Rivera', email: 'RRHH@mpl.hn', empresa_id: EMP_AISA }], error: null },
    ])
    expect((await emitir()).ok).toBe(true)
    const texto = await textoPlano(almacen.subidas[0]!.bytes)
    expect(texto).toContain('Marta Rivera')
    expect(texto).not.toContain('rrhh@mpl.hn')
    const lectura = doble.de('employees')[1]!
    expect(lectura.filtros).toContain('eq:email=rrhh@mpl.hn')
    expect(lectura.filtros.some(f => f.startsWith('eq:empresa_id') || f.startsWith('in:empresa_id'))).toBe(false)
    // Solo el nombre (y el correo para confirmar la fila): nada más de la persona.
    expect(lectura.columnas).toBe('first_name,last_name,email')
  })

  it('quien emite no está en el padrón (o la lectura falla): sale su correo', async () => {
    cargar()
    doble.colas.set('employees', [{ data: [PERSONA], error: null }, { data: [], error: null }])
    expect((await emitir()).ok).toBe(true)
    expect(await textoPlano(almacen.subidas[0]!.bytes)).toContain('rrhh@mpl.hn')
    doble.reiniciar(); almacen.reiniciar()
    cargar()
    doble.colas.set('employees', [{ data: [PERSONA], error: null }, { data: null, error: { message: 'timeout' } }])
    expect((await emitir()).ok).toBe(true)
    expect(await textoPlano(almacen.subidas[0]!.bytes)).toContain('rrhh@mpl.hn')
  })

  it('con sueldo: el sueldo está en el PDF', async () => {
    cargar(`${CUERPO} Gana {{sueldo}}.`, 'constancia_con_sueldo')
    expect((await emitir('constancia_con_sueldo')).ok).toBe(true)
    expect(await textoPlano(almacen.subidas[0]!.bytes)).toContain(SUELDO)
    expect(doble.de('rrhh_contratos')[0]!.filtros).toEqual(expect.arrayContaining([`eq:employee_id=${ANA}`, 'eq:vigente=true']))
  })

  it('un dato faltante no pide número ni sube nada: sin contrato vigente o sin identidad', async () => {
    cargar(`${CUERPO} Gana {{sueldo}}.`, 'constancia_con_sueldo', { contrato: [] })
    expect(await emitir('constancia_con_sueldo')).toEqual({ ok: false, error: 'No se puede emitir la constancia: faltan datos: sueldo.' })
    nadaEscrito()
    doble.reiniciar()
    cargar(CUERPO, 'constancia_sin_sueldo', { identidad: '' })
    expect(await emitir()).toEqual({ ok: false, error: 'No se puede emitir la constancia: faltan datos: identidad.' })
    nadaEscrito()
  })

  it('un marcador desconocido tampoco', async () => {
    cargar('{{colaboradr}} trabaja aquí')
    expect(await emitir()).toEqual({ ok: false, error: 'No se puede emitir la constancia: la plantilla usa marcadores que no existen: colaboradr.' })
    nadaEscrito()
  })

  it.each(['Hacemos constar que {{nombre} trabaja aquí', 'Hacemos constar que {{{nombre}}} trabaja aquí', 'Llave suelta } en {{nombre}}'])(
    'una llave suelta en el texto resuelto (%s) no se imprime: se niega sin número', async cuerpo => {
      cargar(cuerpo)
      const r = await emitir()
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.error).toMatch(/^No se puede emitir la constancia: .*llaves/)
      nadaEscrito()
    })

  it('la llave de la plantilla se cita; la que viene en un dato de la persona, no', async () => {
    cargar('Hacemos constar que {{nombre} trabaja aquí')
    const r = await emitir()
    expect(r.ok === false && r.error).toMatch(/cerca de «.*\{\{nombre\}/)
    nadaEscrito()
    doble.reiniciar()
    almacen.reiniciar()
    cargar(CUERPO, 'constancia_sin_sueldo', { identidad: '0801-{1990' })
    const r2 = await emitir()
    expect(r2.ok).toBe(false)
    if (!r2.ok) {
      expect(r2.error).toMatch(/^No se puede emitir la constancia: el texto resuelto tiene llaves sueltas/)
      expect(r2.error).not.toContain('0801')
    }
    nadaEscrito()
  })

  it('un carácter que el PDF no escribe se niega ANTES del número', async () => {
    cargar(`${CUERPO} → listo`)
    const r = await emitir()
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toMatch(/^El texto tiene caracteres que el PDF no puede escribir: «→»/)
    nadaEscrito()
  })

  it('un texto demasiado largo se niega ANTES del número', async () => {
    cargar(`${CUERPO}\n${'línea\n'.repeat(2000)}`)
    const r = await emitir()
    expect(r).toEqual({ ok: false, error: 'El texto es demasiado largo: la constancia no puede pasar de 20 páginas.' })
    nadaEscrito()
  })

  it('sin plantilla activa lo dice y no hace nada', async () => {
    cargar()
    doble.lecturas.set('rrhh_tramite_plantillas', { data: [], error: null })
    expect(await emitir()).toEqual({
      ok: false, error: 'No hay una plantilla activa de «Constancia de trabajo». Cárgala en Catálogos > Plantillas de constancia.',
    })
    nadaEscrito()
  })

  it('una persona que se fue a una empresa fuera del ámbito: lo dice, sin número', async () => {
    // El trámite ya se leyó con ámbito (quien resuelve lo ve), y la persona existe (un borrado haría
    // cascada al trámite): decir que cambió de empresa no revela nada que no viera ya.
    cargar(CUERPO, 'constancia_sin_sueldo', { persona: { ...PERSONA, empresa_id: EMP_AISA } })
    expect(await emitir()).toEqual(OTRA_EMPRESA)
    nadaEscrito()
    doble.reiniciar()
    cargar()
    doble.colas.set('employees', [{ data: [], error: null }])
    expect(await emitir()).toEqual(OTRA_EMPRESA)
    nadaEscrito()
  })

  /**
   * El documento de la constancia nace en la empresa DEL TRÁMITE, y por `insertarEnEmpresa`.
   *
   * Con `insertar` habría dos problemas, y el segundo es el caro: la empresa sería la de la franja
   * (que en consolidado no existe) y el verbo LANZARÍA — con el PDF ya subido al bucket y el número
   * ya consumido, o sea un hueco en la numeración y un objeto huérfano. Por eso el cerrojo del
   * consolidado vive en `aprobarTramite` y esta capa sigue siendo correcta sin él.
   */
  it('el documento se registra en la empresa del trámite, también con ámbito consolidado', async () => {
    cargar()
    const r = await s.emitirConstanciaEn({
      ambito: ambitoVarias([EMP, EMP_AISA]), tramite: fila({ tipo: 'constancia_sin_sueldo' }), email: 'rrhh@mpl.hn',
      hoy: '2026-10-15', resolucion: '', ahora: AHORA,
    })
    expect(r).toEqual({ ok: true, numero: '2026-0007' })
    const [alta] = doble.de('rrhh_documentos', 'insert')
    expect(alta!.payload).toMatchObject({ tipo: 'constancia', tramite_id: T1, empresa_id: EMP })
  })

  it('una persona que se fue a otra empresa DENTRO del ámbito: lo mismo', async () => {
    cargar(CUERPO, 'constancia_sin_sueldo', { persona: { ...PERSONA, empresa_id: EMP_AISA } })
    expect(await s.emitirConstanciaEn({
      ambito: ambitoVarias([EMP, EMP_AISA]), tramite: fila({ tipo: 'constancia_sin_sueldo' }), email: 'rrhh@mpl.hn',
      hoy: '2026-10-15', resolucion: '', ahora: AHORA,
    })).toEqual(OTRA_EMPRESA)
    nadaEscrito()
  })

  it.each([
    ['inactiva', { status: 'inactive' }],
    ['sin estado', { status: null }],
    ['con fecha de salida ya pasada', { end_date: '2026-10-14' }],
  ])('una persona %s no recibe constancia: sin número ni escritura', async (_, cambio) => {
    cargar(CUERPO, 'constancia_sin_sueldo', { persona: { ...PERSONA, ...cambio } })
    expect(await emitir()).toEqual(INACTIVA)
    nadaEscrito()
    expect(doble.de('rrhh_expediente')).toEqual([])
  })

  it('con la salida hoy o más adelante, todavía está activa y se emite', async () => {
    cargar(CUERPO, 'constancia_sin_sueldo', { persona: { ...PERSONA, end_date: '2026-10-15' } })
    expect((await emitir()).ok).toBe(true)
    expect(doble.de('employees')[0]!.columnas).toMatch(/status/)
    expect(doble.de('employees')[0]!.columnas).toMatch(/end_date/)
  })

  it('con sueldo y el contrato vigente ya terminado: se niega sin número', async () => {
    cargar(`${CUERPO} Gana {{sueldo}}.`, 'constancia_con_sueldo', { contrato: [{ salario_base: 25000, moneda: 'HNL', fecha_fin: '2026-09-30' }] })
    expect(await emitir('constancia_con_sueldo')).toEqual(CONTRATO_TERMINADO)
    nadaEscrito()
    expect(doble.de('rrhh_contratos')).toHaveLength(1)
    expect(doble.de('rrhh_contratos')[0]!.columnas).toMatch(/fecha_fin/)
  })

  it('con sueldo y el contrato que termina hoy o más adelante: se emite', async () => {
    cargar(`${CUERPO} Gana {{sueldo}}.`, 'constancia_con_sueldo', { contrato: [{ salario_base: 25000, moneda: 'HNL', fecha_fin: '2026-10-15' }] })
    expect((await emitir('constancia_con_sueldo')).ok).toBe(true)
  })

  it('sin sueldo, un contrato terminado no importa: ni se lee', async () => {
    cargar(CUERPO, 'constancia_sin_sueldo', { contrato: [{ salario_base: 25000, moneda: 'HNL', fecha_fin: '2020-01-01' }] })
    expect((await emitir()).ok).toBe(true)
    expect(doble.de('rrhh_contratos')).toEqual([])
  })

  it('un trámite de otra empresa o ya resuelto no se emite', async () => {
    cargar()
    const base = { ambito: AMBITO, email: 'rrhh@mpl.hn', hoy: '2026-10-15', resolucion: '', ahora: AHORA }
    expect(await s.emitirConstanciaEn({ ...base, tramite: fila({ tipo: 'constancia_sin_sueldo', empresa_id: EMP_AISA }) }))
      .toEqual({ ok: false, error: 'Ese trámite no existe' })
    expect((await s.emitirConstanciaEn({ ...base, tramite: fila({ tipo: 'constancia_sin_sueldo', estado: 'aprobada' }) })).ok).toBe(false)
    expect(await s.emitirConstanciaEn({ ...base, tramite: fila() })).toEqual({ ok: false, error: 'Ese trámite no es una constancia' })
    nadaEscrito()
  })

  it('si la numeración falla no se sube nada', async () => {
    cargar()
    doble.rpcRespuesta = { data: null, error: { message: 'deadlock' } }
    expect(await emitir()).toEqual({ ok: false, error: 'No se pudo asignar el número de la constancia. Inténtalo de nuevo.' })
    expect(almacen.subidas).toEqual([])
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('si la subida falla, no se registra ni se aprueba', async () => {
    cargar()
    almacen.errorSubida = { message: 'bucket caído' }
    expect(await emitir()).toEqual({ ok: false, error: 'No se pudo guardar el PDF de la constancia. Inténtalo de nuevo.' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('si el objeto subido no se puede verificar, se borra y no se registra', async () => {
    cargar()
    almacen.listarSubidas = false
    expect((await emitir()).ok).toBe(false)
    expect(almacen.borrados).toEqual([almacen.subidas[0]!.path])
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('si la fila del documento no se inserta, se borra el objeto y no se aprueba', async () => {
    cargar()
    doble.escrituras.set('rrhh_documentos', { data: null, error: { message: 'El trámite tiene que estar pendiente y ser de la misma persona y empresa' } })
    expect(await emitir()).toEqual({ ok: false, error: 'No se pudo guardar el PDF de la constancia. Inténtalo de nuevo.' })
    expect(almacen.borrados).toEqual([almacen.subidas[0]!.path])
    expect(doble.de('rrhh_tramites', 'update')).toEqual([])
  })

  it('si la aprobación final no toca la fila se borran el documento y el objeto', async () => {
    cargar()
    doble.escrituras.set('rrhh_tramites', { data: [], error: null })
    expect(await emitir()).toEqual({ ok: false, error: 'El trámite cambió mientras tanto: recarga la página' })
    const borrado = doble.de('rrhh_documentos', 'delete')
    expect(borrado).toHaveLength(1)
    expect(borrado[0]!.filtros).toEqual(expect.arrayContaining(['eq:id=nuevo', `eq:tramite_id=${fila().id}`]))
    expect(almacen.borrados).toEqual([almacen.subidas[0]!.path])
  })

  /**
   * La base rechaza el DELETE de la fila del documento (el trigger, o la FK de un trámite que de verdad
   * quedó aprobado con ese documento aunque la respuesta se perdió). El doble anota antes de resolver,
   * así que la última anotación es la operación en curso.
   */
  const rechazarBorradoDeDocumento = () => {
    const original = doble.escrituras.get.bind(doble.escrituras)
    return vi.spyOn(doble.escrituras, 'get').mockImplementation(t =>
      t === 'rrhh_documentos' && doble.anotaciones.at(-1)?.op === 'delete'
        ? { data: null, error: { message: 'El documento de un trámite resuelto no se borra' } }
        : original(t))
  }

  it('si la base no deja borrar la fila del documento, el objeto se CONSERVA', async () => {
    cargar()
    doble.escrituras.set('rrhh_tramites', { data: null, error: { message: 'timeout de la respuesta' } })
    const espia = rechazarBorradoDeDocumento()
    try {
      expect((await emitir()).ok).toBe(false)
    } finally {
      espia.mockRestore()
    }
    expect(doble.de('rrhh_documentos', 'delete')).toHaveLength(1)
    expect(almacen.borrados).toEqual([])
  })

  it('un error real del update final (no cero filas) deshace y da un mensaje limpio', async () => {
    cargar()
    doble.escrituras.set('rrhh_tramites', { data: null, error: { message: 'new row violates check constraint "rrhh_tramites_documento"' } })
    expect(await emitir()).toEqual({ ok: false, error: 'Algún dato del trámite no es válido' })
    expect(doble.de('rrhh_documentos', 'delete')).toHaveLength(1)
    expect(almacen.borrados).toEqual([almacen.subidas[0]!.path])
  })

  it('una excepción entre la subida y la aprobación deshace y se relanza', async () => {
    cargar()
    const original = doble.escrituras.get.bind(doble.escrituras)
    const espia = vi.spyOn(doble.escrituras, 'get').mockImplementation(t => {
      if (t === 'rrhh_tramites') throw new Error('se cayó la conexión')
      return original(t)
    })
    try {
      await expect(emitir()).rejects.toThrow('se cayó la conexión')
    } finally {
      espia.mockRestore()
    }
    expect(doble.de('rrhh_documentos', 'delete')).toHaveLength(1)
    expect(almacen.borrados).toEqual([almacen.subidas[0]!.path])
  })

  it('una excepción al registrar el documento borra el objeto (no había fila) y se relanza', async () => {
    cargar()
    const original = doble.escrituras.get.bind(doble.escrituras)
    const espia = vi.spyOn(doble.escrituras, 'get').mockImplementation(t => {
      if (t === 'rrhh_documentos') throw new Error('se cayó la conexión')
      return original(t)
    })
    try {
      await expect(emitir()).rejects.toThrow('se cayó la conexión')
    } finally {
      espia.mockRestore()
    }
    expect(almacen.borrados).toEqual([almacen.subidas[0]!.path])
    expect(doble.de('rrhh_tramites', 'update')).toEqual([])
  })

  it('el que pierde la carrera y no puede borrar su fila conserva su objeto', async () => {
    cargar()
    doble.colas.set('employees', [
      { data: [PERSONA], error: null }, { data: [PERSONA], error: null },
      { data: [{ first_name: 'Marta', last_name: 'Rivera', email: 'rrhh@mpl.hn' }], error: null },
      { data: [{ first_name: 'Marta', last_name: 'Rivera', email: 'rrhh@mpl.hn' }], error: null },
    ])
    let tocadas = 0
    const original = doble.escrituras.get.bind(doble.escrituras)
    const espia = vi.spyOn(doble.escrituras, 'get').mockImplementation(t => {
      if (t === 'rrhh_tramites') return { data: tocadas++ === 0 ? [{ id: fila().id }] : [], error: null }
      if (t === 'rrhh_documentos' && doble.anotaciones.at(-1)?.op === 'delete') {
        return { data: null, error: { message: 'El documento de un trámite resuelto no se borra' } }
      }
      return original(t)
    })
    let r: unknown[]
    try {
      r = await Promise.all([emitir(), emitir()])
    } finally {
      espia.mockRestore()
    }
    expect(r.filter(x => (x as { ok: boolean }).ok)).toHaveLength(1)
    expect(doble.de('rrhh_documentos', 'delete')).toHaveLength(1)
    expect(almacen.subidas).toHaveLength(2)
    expect(almacen.borrados).toEqual([])
  })

  it('dos de RRHH aprueban a la vez: gana uno y el otro no deja documento ni objeto', async () => {
    cargar()
    doble.colas.set('employees', [
      { data: [PERSONA], error: null }, { data: [PERSONA], error: null },
      { data: [{ first_name: 'Marta', last_name: 'Rivera', email: 'rrhh@mpl.hn' }], error: null },
      { data: [{ first_name: 'Marta', last_name: 'Rivera', email: 'rrhh@mpl.hn' }], error: null },
    ])
    // Como la base: el primer UPDATE con estado = 'pendiente' en el WHERE toca la fila; el segundo, cero.
    let tocadas = 0
    const original = doble.escrituras.get.bind(doble.escrituras)
    const espia = vi.spyOn(doble.escrituras, 'get').mockImplementation(t => {
      if (t !== 'rrhh_tramites') return original(t)
      return { data: tocadas++ === 0 ? [{ id: fila().id }] : [], error: null }
    })
    let r: unknown[]
    try {
      r = await Promise.all([emitir(), emitir()])
    } finally {
      espia.mockRestore()
    }
    expect(r).toEqual(expect.arrayContaining([
      { ok: true, numero: '2026-0007' }, { ok: false, error: 'El trámite cambió mientras tanto: recarga la página' },
    ]))
    expect(almacen.subidas).toHaveLength(2)
    expect(almacen.borrados).toHaveLength(1)
    expect(doble.de('rrhh_documentos', 'insert')).toHaveLength(2)
    expect(doble.de('rrhh_documentos', 'delete')).toHaveLength(1)
    const quedan = almacen.subidas.map(x => x.path).filter(p => !almacen.borrados.includes(p))
    expect(quedan).toHaveLength(1)
  })
})

describe('getVistaPreviaConstancia', () => {
  it('enmascara el sueldo y el número: el dato real nunca sale', async () => {
    cargar(`${CUERPO} Gana {{sueldo}}.`, 'constancia_con_sueldo')
    const r = await s.getVistaPreviaConstancia(AMBITO, fila({ tipo: 'constancia_con_sueldo' }), '2026-10-15')
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.plantilla).toBe('v1')
      expect(r.cuerpo).toContain(SUELDO_OCULTO)
      expect(r.cuerpo).toContain(NUMERO_AL_EMITIR)
      expect(r.cuerpo).not.toContain(montoDeContrato(25000))
      expect(r.cuerpo).not.toContain('2026-0007')
      expect(r.faltantes).toEqual([])
      expect(r.desconocidos).toEqual([])
    }
    nadaEscrito()
  })

  it('dice lo que falta y lo desconocido, sin escribir nada', async () => {
    cargar(`${CUERPO} {{colaboradr}}`, 'constancia_sin_sueldo', { identidad: '' })
    const r = await s.getVistaPreviaConstancia(AMBITO, fila({ tipo: 'constancia_sin_sueldo' }), '2026-10-15')
    expect(r).toMatchObject({ ok: true, faltantes: ['identidad'], desconocidos: ['colaboradr'] })
    expect(doble.de('rrhh_contratos')).toEqual([])
    nadaEscrito()
  })

  it('sin sueldo cargado, la vista previa lo marca como faltante en vez de enmascararlo', async () => {
    cargar(`${CUERPO} Gana {{sueldo}}.`, 'constancia_con_sueldo', { contrato: [] })
    const r = await s.getVistaPreviaConstancia(AMBITO, fila({ tipo: 'constancia_con_sueldo' }), '2026-10-15')
    expect(r).toMatchObject({ ok: true, faltantes: ['sueldo'] })
  })

  it('una persona que cambió de empresa o ya no está activa: la vista previa lo dice', async () => {
    cargar(CUERPO, 'constancia_sin_sueldo', { persona: { ...PERSONA, empresa_id: EMP_AISA } })
    expect(await s.getVistaPreviaConstancia(AMBITO, fila({ tipo: 'constancia_sin_sueldo' }), '2026-10-15')).toEqual(OTRA_EMPRESA)
    doble.reiniciar()
    cargar(CUERPO, 'constancia_sin_sueldo', { persona: { ...PERSONA, status: 'inactive' } })
    expect(await s.getVistaPreviaConstancia(AMBITO, fila({ tipo: 'constancia_sin_sueldo' }), '2026-10-15')).toEqual(INACTIVA)
  })

  it('un trámite fuera del ámbito sí es "no existe"', async () => {
    cargar()
    expect(await s.getVistaPreviaConstancia(AMBITO, fila({ tipo: 'constancia_sin_sueldo', empresa_id: EMP_AISA }), '2026-10-15'))
      .toEqual({ ok: false, error: 'Ese trámite no existe' })
  })
})

describe('el módulo', () => {
  /**
   * A la consola va el HECHO y, como mucho, el texto del error. Nunca una ruta del bucket, un id de
   * trámite ni un correo: los registros de Vercel tienen otra retención y otro acceso.
   *
   * La regla se afloja un poco con el PR 2A y conviene decir por qué: `db.borrar` y
   * `insertarEnEmpresa` devuelven el error como CADENA, no como objeto, así que la segunda mitad ya
   * no siempre termina en `.message`. Lo que se sigue exigiendo es que el segundo argumento sea un
   * texto de error —algo que se llame `error`/`Error` o que termine en `.message`, con un literal
   * de respaldo opcional—, que es la propiedad que importa. `path`, `t.id` o `p.email` no pasan.
   */
  it('la consola solo recibe mensajes', async () => {
    const { readFileSync } = await import('node:fs')
    const fuente = readFileSync('lib/rrhh/tramites/constancia-server.ts', 'utf8')
    const lineas = fuente.split(/\r?\n/).filter(x => x.includes('console.'))
    expect(lineas.length, 'el barrido no encontró ninguna línea de consola').toBeGreaterThan(0)
    for (const l of lineas) {
      const m = l.match(/console\.error\('[^']*'(?:, (.+))?\)\s*$/)
      expect(m, l).not.toBeNull()
      const segundo = m![1]
      if (segundo === undefined) continue
      expect(segundo, l).toMatch(/^(?:[A-Za-z_$][\w$]*\??\.)*(?:message|[Ee]rror)(?: \?\? '[^']*')?$/)
    }
  })
})
