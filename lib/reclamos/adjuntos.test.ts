import { describe, it, expect } from 'vitest'
import {
  validarArchivo,
  validarLote,
  rutaAdjunto,
  decidirAccionAlQuitar,
  haySubidaEnCurso,
  coincideObjetoSubido,
  perteneceAlReclamo,
  formaValidaDePath,
  MAX_ARCHIVOS,
  MAX_BYTES,
} from './adjuntos'

const UUID = '3f8b7c2e-1a4d-4c9e-8b2a-9f1e5d6c7a8b'
const UUID_2 = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'

describe('validarArchivo', () => {
  it('acepta un pdf normal', () => {
    expect(validarArchivo('factura.pdf', 'application/pdf', 1024)).toEqual({ ok: true })
  })

  it('acepta una imagen', () => {
    expect(validarArchivo('receta.jpg', 'image/jpeg', 2048)).toEqual({ ok: true })
  })

  it('acepta un archivo de exactamente 10 MB', () => {
    expect(validarArchivo('grande.pdf', 'application/pdf', MAX_BYTES)).toEqual({ ok: true })
  })

  it('rechaza un archivo de 10 MB más un byte', () => {
    const r = validarArchivo('grande.pdf', 'application/pdf', MAX_BYTES + 1)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('10 MB')
  })

  it('rechaza un archivo vacío', () => {
    const r = validarArchivo('vacio.pdf', 'application/pdf', 0)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('vacío')
  })

  it('rechaza un ejecutable', () => {
    const r = validarArchivo('virus.exe', 'application/x-msdownload', 1024)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('permitido')
  })

  it('rechaza un nombre vacío', () => {
    expect(validarArchivo('', 'application/pdf', 1024).ok).toBe(false)
  })
})

describe('validarLote', () => {
  it('acepta llegar justo al tope', () => {
    expect(validarLote(9, 1)).toEqual({ ok: true })
  })

  it('rechaza pasarse del tope', () => {
    const r = validarLote(9, 2)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain(String(MAX_ARCHIVOS))
  })

  it('rechaza cuando ya está lleno', () => {
    expect(validarLote(MAX_ARCHIVOS, 1).ok).toBe(false)
  })

  it('acepta un lote completo desde cero', () => {
    expect(validarLote(0, MAX_ARCHIVOS)).toEqual({ ok: true })
  })
})

describe('rutaAdjunto', () => {
  it('agrupa por reclamo y prefija con el uuid para no colisionar', () => {
    expect(rutaAdjunto('rec-1', 'factura.pdf', UUID)).toBe(`rec-1/${UUID}-factura.pdf`)
  })

  it('limpia caracteres problemáticos del nombre', () => {
    expect(rutaAdjunto('rec-1', 'factura final (2).pdf', UUID)).toBe(`rec-1/${UUID}-factura_final_2_.pdf`)
  })

  it('conserva la extensión al recortar un nombre larguísimo', () => {
    const largo = 'a'.repeat(200) + '.pdf'
    const ruta = rutaAdjunto('rec-1', largo, UUID)
    expect(ruta.endsWith('.pdf')).toBe(true)
    expect(ruta.length).toBeLessThan(150)
  })

  /**
   * El nombre lo manda el cliente, y todo lo que seguía al último punto se tomaba como extensión
   * SIN pasar por el saneado. Con '../../etc/passwd' el último punto está en la posición 4, así que
   * './etc/passwd' entraba crudo y la clave del objeto terminaba con barras de más.
   *
   * Lo que eso rompe hoy: la clave deja de tener dos segmentos, y `formaValidaDePath` —que el
   * borrado exige— la rechaza. O sea que el archivo se sube, se registra, y después NO se puede
   * borrar. Y cualquier consumidor que trate esa clave como ruta de disco tendría un traversal de
   * verdad. Es el mismo agujero que `lib/rrhh/documentos.ts` ya cerró.
   */
  it('no deja que el nombre inyecte barras en la clave del objeto', () => {
    const ruta = rutaAdjunto('rec-1', '../../etc/passwd', UUID)

    expect(ruta).toBe(`rec-1/${UUID}-.._.._etc_passwd`)
    expect(ruta.split('/')).toHaveLength(2)
    expect(formaValidaDePath(rutaAdjunto(UUID_2, '../../etc/passwd', UUID))).toBe(true)
  })

  it('la cola sólo es extensión si parece una extensión', () => {
    // Sin el filtro, '.de vacaciones' pasaba entero y dejaba un espacio en la clave del bucket.
    expect(rutaAdjunto('rec-1', 'foto.de vacaciones', UUID)).toBe(`rec-1/${UUID}-foto.de_vacaciones`)
  })

  it('la extensión de verdad se conserva, en minúsculas', () => {
    expect(rutaAdjunto('rec-1', 'Factura.PDF', UUID)).toBe(`rec-1/${UUID}-Factura.pdf`)
  })
})

describe('decidirAccionAlQuitar', () => {
  it('cancela una subida en curso, sin importar si ya tiene path', () => {
    expect(decidirAccionAlQuitar({ estado: 'subiendo' })).toBe('cancelar_subida')
    expect(decidirAccionAlQuitar({ estado: 'subiendo', path: 'rec-1/x-a.pdf' })).toBe('cancelar_subida')
  })

  it('borra en BD y bucket cuando ya está registrada (modo inmediato)', () => {
    expect(decidirAccionAlQuitar({ estado: 'listo', id: 'adj-1' })).toBe('eliminar_registrado')
  })

  it('borra solo del bucket cuando está subida pero no registrada (modo diferido)', () => {
    expect(decidirAccionAlQuitar({ estado: 'listo', path: 'rec-1/x-a.pdf' })).toBe('eliminar_no_registrado')
  })

  it('prioriza el id sobre el path si por algún motivo tuviera ambos', () => {
    expect(decidirAccionAlQuitar({ estado: 'listo', id: 'adj-1', path: 'rec-1/x-a.pdf' })).toBe('eliminar_registrado')
  })

  it('no hace ninguna llamada al servidor cuando la fila quedó en error', () => {
    expect(decidirAccionAlQuitar({ estado: 'error' })).toBe('quitar_local')
  })
})

describe('haySubidaEnCurso', () => {
  it('detecta una fila subiendo entre otras', () => {
    expect(haySubidaEnCurso([{ estado: 'listo' }, { estado: 'subiendo' }, { estado: 'error' }])).toBe(true)
  })

  it('no cuenta las filas listas ni las que quedaron en error', () => {
    expect(haySubidaEnCurso([{ estado: 'listo' }, { estado: 'error' }])).toBe(false)
  })

  it('es false con la lista vacía', () => {
    expect(haySubidaEnCurso([])).toBe(false)
  })
})

describe('coincideObjetoSubido', () => {
  const REPORTADO = { tamano_bytes: 1024, tipo_mime: 'application/pdf' }

  it('acepta cuando el tamaño y el tipo coinciden', () => {
    expect(coincideObjetoSubido(REPORTADO, { size: 1024, mimetype: 'application/pdf' })).toEqual({ ok: true })
  })

  it('acepta cuando el objeto no expone mimetype (solo compara tamaño)', () => {
    expect(coincideObjetoSubido(REPORTADO, { size: 1024 })).toEqual({ ok: true })
  })

  it('rechaza cuando el objeto no existe en el bucket', () => {
    const r = coincideObjetoSubido(REPORTADO, null)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('no existe')
  })

  it('rechaza cuando el tamaño real no coincide con el reportado', () => {
    const r = coincideObjetoSubido(REPORTADO, { size: 999, mimetype: 'application/pdf' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('tamaño')
  })

  it('rechaza cuando el tipo real no coincide con el reportado', () => {
    const r = coincideObjetoSubido(REPORTADO, { size: 1024, mimetype: 'image/png' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('tipo')
  })
})

describe('perteneceAlReclamo', () => {
  it('acepta un path bajo la carpeta del reclamo', () => {
    expect(perteneceAlReclamo(`${UUID}/${UUID_2}-factura.pdf`, UUID)).toBe(true)
  })

  it('rechaza el path de otro reclamo', () => {
    expect(perteneceAlReclamo(`${UUID_2}/${UUID}-factura.pdf`, UUID)).toBe(false)
  })

  it('rechaza un prefijo parcial que no sea la carpeta completa', () => {
    // Un id que es prefijo de otro no debe pasar por un match parcial de string
    expect(perteneceAlReclamo(`${UUID}extra/${UUID_2}-factura.pdf`, UUID)).toBe(false)
  })
})

describe('formaValidaDePath', () => {
  it('acepta la forma que produce rutaAdjunto', () => {
    expect(formaValidaDePath(rutaAdjunto(UUID, 'factura.pdf', UUID_2))).toBe(true)
  })

  it('rechaza un path sin carpeta', () => {
    expect(formaValidaDePath('factura.pdf')).toBe(false)
  })

  it('rechaza un path con más de un nivel de carpeta', () => {
    expect(formaValidaDePath(`${UUID}/sub/${UUID_2}-factura.pdf`)).toBe(false)
  })

  it('rechaza cuando la carpeta no es un uuid', () => {
    expect(formaValidaDePath(`no-es-uuid/${UUID_2}-factura.pdf`)).toBe(false)
  })

  it('rechaza cuando el nombre de archivo no empieza con un uuid seguido de guion', () => {
    expect(formaValidaDePath(`${UUID}/factura.pdf`)).toBe(false)
  })
})
