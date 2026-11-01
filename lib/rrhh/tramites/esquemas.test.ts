import { describe, it, expect } from 'vitest'
import {
  adjuntoSchema, archivoLibreSchema, filaDeNuevo, motivoRechazoSchema, nuevoTramiteSchema, resolucionSchema,
} from './esquemas'
import { MAX_BYTES, TIPOS_PERMITIDOS } from '../documentos'

const UUID = '11111111-1111-4111-8111-111111111111'

describe('nuevoTramiteSchema', () => {
  it('una constancia: destinatario y detalle opcionales, recortados; lo que no está en el esquema se descarta', () => {
    const r = nuevoTramiteSchema.safeParse({
      tipo: 'constancia_con_sueldo', destinatario: '  Banco Atlántida ', descripcion: '',
      employee_id: '22222222-2222-4222-8222-222222222222', estado: 'aprobada',
    })
    expect(r.success).toBe(true)
    expect(r.data).toEqual({ tipo: 'constancia_con_sueldo', destinatario: 'Banco Atlántida', descripcion: '' })
  })

  it('una constancia sin destinatario ni detalle es válida', () => {
    expect(nuevoTramiteSchema.safeParse({ tipo: 'constancia_sin_sueldo' }).success).toBe(true)
  })

  it('un cliente no puede colar persona, empresa, estado, número, documento ni correos, en ningún tipo', () => {
    const colados = {
      employee_id: UUID, empresa_id: UUID, estado: 'aprobada', numero: '2026-0001', documento_id: UUID,
      resuelto_por_email: 'x@mpl.hn', solicitante_email: 'y@mpl.hn', hasta: '2026-12-31', dias: 99,
      unidad: 'dias_calendario', etiqueta: 'Permiso inventado',
    }
    const entradas = [
      { tipo: 'constancia_sin_sueldo', destinatario: 'a', descripcion: '' },
      { tipo: 'libre', asunto: 'a', descripcion: 'b' },
      { tipo: 'permiso_especial', permiso: 'matrimonio', desde: '2026-11-02' },
    ]
    for (const e of entradas) {
      const r = nuevoTramiteSchema.safeParse({ ...e, ...colados })
      expect(r.success, e.tipo).toBe(true)
      for (const k of Object.keys(colados)) expect(Object.keys(r.data!), `${e.tipo}:${k}`).not.toContain(k)
    }
  })

  it('el destinatario acepta 120 y rechaza 121 (no hay CHECK en SQL: lo impone este esquema)', () => {
    const base = { tipo: 'constancia_sin_sueldo', descripcion: '' }
    expect(nuevoTramiteSchema.safeParse({ ...base, destinatario: 'x'.repeat(120) }).success).toBe(true)
    expect(nuevoTramiteSchema.safeParse({ ...base, destinatario: 'x'.repeat(121) }).success).toBe(false)
    // el recorte va antes del tope: 120 letras con espacios alrededor pasan
    expect(nuevoTramiteSchema.safeParse({ ...base, destinatario: `  ${'x'.repeat(120)}  ` }).success).toBe(true)
  })

  it('una solicitud libre exige asunto y descripción', () => {
    const r = nuevoTramiteSchema.safeParse({ tipo: 'libre', asunto: '  ', descripcion: 'x' })
    expect(r.success).toBe(false)
    expect(r.error!.issues[0]!.message).toBe('Escribe el asunto')
    expect(nuevoTramiteSchema.safeParse({ tipo: 'libre', asunto: 'Préstamo', descripcion: '' }).error!.issues[0]!.message)
      .toBe('Cuéntale a RRHH qué necesitas')
  })

  it('los topes de asunto (150) y descripción (4000) son los del SQL', () => {
    expect(nuevoTramiteSchema.safeParse({ tipo: 'libre', asunto: 'x'.repeat(150), descripcion: 'y'.repeat(4000) }).success).toBe(true)
    expect(nuevoTramiteSchema.safeParse({ tipo: 'libre', asunto: 'x'.repeat(151), descripcion: 'y' }).success).toBe(false)
    expect(nuevoTramiteSchema.safeParse({ tipo: 'libre', asunto: 'x', descripcion: 'y'.repeat(4001) }).success).toBe(false)
  })

  it('un tipo que no existe no pasa', () => {
    expect(nuevoTramiteSchema.safeParse({ tipo: 'cambio_de_datos' }).success).toBe(false)
  })

  it('sin tipo, o con un tipo que no es texto, no pasa', () => {
    for (const e of [{}, { tipo: 1 }, { tipo: null }, { tipo: ['libre'] }]) {
      expect(nuevoTramiteSchema.safeParse(e).success, JSON.stringify(e)).toBe(false)
    }
  })

  it('el recorte va antes del tope: asunto y descripción con espacios alrededor pasan', () => {
    expect(nuevoTramiteSchema.safeParse({ tipo: 'libre', asunto: `  ${'x'.repeat(150)}`, descripcion: 'y' }).success).toBe(true)
    expect(nuevoTramiteSchema.safeParse({ tipo: 'libre', asunto: 'x', descripcion: ` \n ${'y'.repeat(4000)}\t ` }).success).toBe(true)
  })

  it('el detalle de una constancia o de un permiso acepta 1000 y rechaza 1001 (más corto que el CHECK de 4000)', () => {
    const entradas = [
      { tipo: 'constancia_sin_sueldo' },
      { tipo: 'constancia_con_sueldo' },
      { tipo: 'permiso_especial', permiso: 'duelo', desde: '2026-11-02' },
    ]
    for (const e of entradas) {
      expect(nuevoTramiteSchema.safeParse({ ...e, descripcion: 'x'.repeat(1000) }).success, e.tipo).toBe(true)
      const r = nuevoTramiteSchema.safeParse({ ...e, descripcion: 'x'.repeat(1001) })
      expect(r.success, e.tipo).toBe(false)
      expect(r.error!.issues[0]!.message).toBe('El detalle no puede pasar de 1000 caracteres')
    }
  })

  it('la clave del permiso acepta 60 caracteres y rechaza 61', () => {
    const base = { tipo: 'permiso_especial', desde: '2026-11-02' }
    expect(nuevoTramiteSchema.safeParse({ ...base, permiso: 'a'.repeat(60) }).success).toBe(true)
    expect(nuevoTramiteSchema.safeParse({ ...base, permiso: 'a'.repeat(61) }).success).toBe(false)
  })

  it('un `desde` que no es texto no pasa', () => {
    const base = { tipo: 'permiso_especial', permiso: 'duelo' }
    for (const desde of [20261102, null, undefined, {}, new Date('2026-11-02T00:00:00Z')]) {
      expect(nuevoTramiteSchema.safeParse({ ...base, desde }).success, String(desde)).toBe(false)
    }
  })

  it('los campos de un tipo no se cuelan en otro: una constancia con permiso y desde los pierde', () => {
    const r = nuevoTramiteSchema.safeParse({ tipo: 'constancia_con_sueldo', permiso: 'duelo', desde: '2026-11-02' })
    expect(r.success).toBe(true)
    expect(r.data).not.toHaveProperty('permiso')
    expect(r.data).not.toHaveProperty('desde')
  })

  it('un permiso especial: clave y fecha de inicio, y nada más del cliente', () => {
    const r = nuevoTramiteSchema.safeParse({ tipo: 'permiso_especial', permiso: ' matrimonio ', desde: '2026-11-02', descripcion: ' boda ' })
    expect(r.data).toEqual({ tipo: 'permiso_especial', permiso: 'matrimonio', desde: '2026-11-02', descripcion: 'boda' })
  })

  it('el permiso exige clave y una fecha ISO que exista en el calendario', () => {
    const ok = { tipo: 'permiso_especial', permiso: 'duelo' }
    expect(nuevoTramiteSchema.safeParse({ ...ok, desde: '2028-02-29' }).success).toBe(true)
    for (const desde of ['2026-02-30', '2026-13-01', '2026-00-10', '2027-02-29', '2026-1-5', '02/11/2026', '', '2026-11-02T00:00:00Z']) {
      expect(nuevoTramiteSchema.safeParse({ ...ok, desde }).success, desde).toBe(false)
    }
    expect(nuevoTramiteSchema.safeParse({ tipo: 'permiso_especial', permiso: '', desde: '2026-11-02' }).error!.issues[0]!.message)
      .toBe('Elige el permiso')
    expect(nuevoTramiteSchema.safeParse({ tipo: 'permiso_especial', permiso: 'a b', desde: '2026-11-02' }).success).toBe(false)
    expect(nuevoTramiteSchema.safeParse({ tipo: 'permiso_especial', permiso: 'duelo', desde: '2026-02-30' }).error!.issues[0]!.message)
      .toBe('Elige una fecha de inicio válida')
  })
})

describe('el archivo de una solicitud libre (lo que manda el cliente: sin ruta)', () => {
  const base = { nombre: 'nota.pdf', tipoMime: 'application/pdf', bytes: 10 }

  it('acepta PDF e imágenes hasta el tope y nunca devuelve una ruta', () => {
    for (const tipoMime of TIPOS_PERMITIDOS) expect(archivoLibreSchema.safeParse({ ...base, tipoMime }).success, tipoMime).toBe(true)
    const r = archivoLibreSchema.safeParse({ ...base, storagePath: '../../otro/x', path: 'a/b' })
    expect(r.data).toEqual(base)
    expect(archivoLibreSchema.safeParse({ ...base, bytes: MAX_BYTES }).success).toBe(true)
    expect(archivoLibreSchema.safeParse({ ...base, bytes: MAX_BYTES + 1 }).error!.issues[0]!.message)
      .toBe('El archivo pesa más de 10 MB. Reduce el archivo e intenta de nuevo.')
  })

  it('rechaza otros tipos, vacíos y tamaños que no son enteros', () => {
    expect(archivoLibreSchema.safeParse({ ...base, tipoMime: 'application/x-msdownload' }).error!.issues[0]!.message)
      .toBe('Solo se aceptan PDF e imágenes')
    for (const bytes of [0, -1, 1.5, '10']) expect(archivoLibreSchema.safeParse({ ...base, bytes }).success, String(bytes)).toBe(false)
    expect(archivoLibreSchema.safeParse({ ...base, nombre: '   ' }).success).toBe(false)
  })

  it('el nombre se recorta, se sanea (sin barras ni ..) y tiene tope', () => {
    const r = archivoLibreSchema.safeParse({ ...base, nombre: '  ../../etc/pasa wd.pdf ' })
    expect(r.success).toBe(true)
    expect(r.data!.nombre).not.toMatch(/[\\/]/)
    expect(r.data!.nombre).not.toContain('..')
    expect(r.data!.nombre.endsWith('.pdf')).toBe(true)
    expect(archivoLibreSchema.safeParse({ ...base, nombre: 'x'.repeat(201) + '.pdf' }).success).toBe(false)
  })

  it.each([
    // Doble extensión: el nombre es solo una etiqueta; lo que se acepta lo decide el tipo MIME.
    ['nota.pdf.exe', 'nota.pdf.exe'],
    // Un carácter de control no llega al nombre.
    ['a\u0000b.pdf', 'a_b.pdf'],
    // Una ruta absoluta queda sin barras.
    ['/etc/passwd', '_etc_passwd'],
    // Un nombre que es solo una extensión no deja un archivo oculto.
    ['.pdf', 'pdf'],
  ])('el nombre %j queda %j', (nombre, esperado) => {
    const r = archivoLibreSchema.safeParse({ ...base, nombre })
    expect(r.success).toBe(true)
    expect(r.data!.nombre).toBe(esperado)
    expect(r.data!.nombre).not.toMatch(/[\\/\u0000-\u001f]/)
    expect(r.data!.nombre.startsWith('.')).toBe(false)
  })

  it('con doble extensión, un tipo que no es PDF ni imagen igual se rechaza', () => {
    expect(archivoLibreSchema.safeParse({ ...base, nombre: 'nota.pdf.exe', tipoMime: 'application/x-msdownload' }).success).toBe(false)
  })
})

describe('el adjunto ya subido (lo arma el servidor, con la ruta que él decidió) y la resolución', () => {
  const base = { storagePath: 'a/b', nombreOriginal: 'nota.pdf', tipoMime: 'application/pdf' }

  it('exige un tamaño entero positivo, dentro del tope, y un tipo permitido', () => {
    expect(adjuntoSchema.safeParse({ ...base, bytes: 10 }).success).toBe(true)
    for (const bytes of [0, -1, 1.5, '10', MAX_BYTES + 1]) expect(adjuntoSchema.safeParse({ ...base, bytes }).success, String(bytes)).toBe(false)
    expect(adjuntoSchema.safeParse({ ...base, bytes: 10, tipoMime: 'text/html' }).success).toBe(false)
  })

  it('rechazar exige motivo; aprobar admite respuesta vacía', () => {
    expect(motivoRechazoSchema.safeParse('   ').error!.issues[0]!.message).toBe('Escribe el motivo del rechazo: la persona lo va a leer')
    expect(motivoRechazoSchema.safeParse('x'.repeat(1000)).success).toBe(true)
    expect(motivoRechazoSchema.safeParse('x'.repeat(1001)).success).toBe(false)
    expect(resolucionSchema.safeParse('').success).toBe(true)
    expect(resolucionSchema.safeParse('  ok ').data).toBe('ok')
    expect(resolucionSchema.safeParse('x'.repeat(1000)).success).toBe(true)
    expect(resolucionSchema.safeParse('x'.repeat(1001)).success).toBe(false)
  })
})

describe('filaDeNuevo', () => {
  it('la constancia toma el asunto de su tipo y guarda solo el destinatario en datos', () => {
    expect(filaDeNuevo({ tipo: 'constancia_sin_sueldo', destinatario: 'Embajada', descripcion: 'Para la visa' })).toEqual({
      tipo: 'constancia_sin_sueldo', asunto: 'Constancia de trabajo', descripcion: 'Para la visa', datos: { destinatario: 'Embajada' },
    })
  })

  it('sin destinatario ni detalle: cadenas vacías, nunca undefined', () => {
    expect(filaDeNuevo({ tipo: 'constancia_con_sueldo' })).toEqual({
      tipo: 'constancia_con_sueldo', asunto: 'Constancia de trabajo con sueldo', descripcion: '', datos: { destinatario: '' },
    })
  })

  it('la libre usa su asunto y no lleva datos', () => {
    expect(filaDeNuevo({ tipo: 'libre', asunto: 'Préstamo', descripcion: 'Quiero saber…' })).toEqual({
      tipo: 'libre', asunto: 'Préstamo', descripcion: 'Quiero saber…', datos: {},
    })
  })
})
