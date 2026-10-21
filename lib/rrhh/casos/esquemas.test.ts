import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MAX_BYTES } from '@/lib/rrhh/documentos'
import { MAX_ADJUNTOS } from './tipos'
import { adjuntoSchema, archivoSchema, mensajeSchema, reporteSchemaPara, resolucionSchema } from './esquemas'

const HOY = '2026-10-21'
const UUID = 'e0000000-0000-4000-8000-000000000001'
const descripcion = 'Describo lo que pasó con suficiente detalle.'
const adj = { path: `casos/${UUID}`, nombre: 'prueba.pdf', tipoMime: 'application/pdf', bytes: 1024 }
const base = {
  tipo: 'queja',
  descripcion,
  fechaHechos: null,
  involucrados: [],
  anonimo: false,
  adjuntos: [],
}
const s = reporteSchemaPara(HOY)

function mensajes(r: { success: boolean; error?: { issues: { message: string }[] } }): string[] {
  return r.success ? [] : (r.error?.issues.map((i) => i.message) ?? [])
}

describe('reporteSchemaPara', () => {
  it('acepta un reporte mínimo válido', () => {
    expect(s.safeParse(base).success).toBe(true)
  })

  it('la descripción va de 20 a 5000 caracteres, recortada', () => {
    const corta = s.safeParse({ ...base, descripcion: 'a'.repeat(19) })
    expect(corta.success).toBe(false)
    expect(mensajes(corta)).toContain('Cuenta un poco más qué pasó (al menos 20 caracteres)')
    expect(s.safeParse({ ...base, descripcion: 'a'.repeat(20) }).success).toBe(true)
    expect(s.safeParse({ ...base, descripcion: 'a'.repeat(5000) }).success).toBe(true)
    expect(s.safeParse({ ...base, descripcion: 'a'.repeat(5001) }).success).toBe(false)
    // Los espacios de los extremos no cuentan.
    expect(s.safeParse({ ...base, descripcion: `  ${'a'.repeat(19)}  ` }).success).toBe(false)
    const ok = s.safeParse({ ...base, descripcion: `  ${'a'.repeat(20)}  ` })
    expect(ok.success && ok.data.descripcion).toBe('a'.repeat(20))
  })

  it('el tipo es uno de los cuatro', () => {
    expect(s.safeParse({ ...base, tipo: 'acoso' }).success).toBe(true)
    expect(s.safeParse({ ...base, tipo: 'denuncia' }).success).toBe(false)
  })

  it('la fecha de los hechos es opcional, YYYY-MM-DD válida y no posterior a hoy', () => {
    expect(s.safeParse({ ...base, fechaHechos: null }).success).toBe(true)
    expect(s.safeParse({ ...base, fechaHechos: '2026-10-21' }).success).toBe(true)
    expect(s.safeParse({ ...base, fechaHechos: '2026-02-30' }).success).toBe(false)
    expect(s.safeParse({ ...base, fechaHechos: '2026-10-22' }).success).toBe(false)
    expect(s.safeParse({ ...base, fechaHechos: '21/10/2026' }).success).toBe(false)
  })

  it('hasta 10 involucrados; nombre libre de 1 a 120; employeeId uuid', () => {
    const libre = { nombreLibre: 'Alguien' }
    expect(s.safeParse({ ...base, involucrados: [{ employeeId: UUID }, libre] }).success).toBe(true)
    expect(s.safeParse({ ...base, involucrados: Array(10).fill(libre) }).success).toBe(true)
    expect(s.safeParse({ ...base, involucrados: Array(11).fill(libre) }).success).toBe(false)
    expect(s.safeParse({ ...base, involucrados: [{ nombreLibre: '   ' }] }).success).toBe(false)
    expect(s.safeParse({ ...base, involucrados: [{ nombreLibre: 'a'.repeat(120) }] }).success).toBe(true)
    expect(s.safeParse({ ...base, involucrados: [{ nombreLibre: 'a'.repeat(121) }] }).success).toBe(false)
    expect(s.safeParse({ ...base, involucrados: [{ employeeId: 'no-es-uuid' }] }).success).toBe(false)
    // Uno u otro, nunca los dos ni ninguno.
    expect(s.safeParse({ ...base, involucrados: [{ employeeId: UUID, nombreLibre: 'x' }] }).success).toBe(false)
    expect(s.safeParse({ ...base, involucrados: [{}] }).success).toBe(false)
  })

  it('hasta MAX_ADJUNTOS adjuntos', () => {
    expect(s.safeParse({ ...base, adjuntos: Array(MAX_ADJUNTOS).fill(adj) }).success).toBe(true)
    expect(s.safeParse({ ...base, adjuntos: Array(MAX_ADJUNTOS + 1).fill(adj) }).success).toBe(false)
  })

  it('anonimo es booleano obligatorio: no se asume ninguno de los dos', () => {
    expect(s.safeParse({ ...base, anonimo: undefined }).success).toBe(false)
    expect(s.safeParse({ ...base, anonimo: 'si' }).success).toBe(false)
    expect(s.safeParse({ ...base, anonimo: true }).success).toBe(true)
  })

  it.each(['reportado_por', 'employee_id', 'correo', 'email'])(
    'rechaza el campo %s: quien reporta sale de la sesión, nunca de la entrada',
    (campo) => {
      expect(s.safeParse({ ...base, [campo]: 'x@mpl.hn' }).success).toBe(false)
    },
  )

  it('rechaza también campos identificadores dentro de involucrados y adjuntos', () => {
    expect(s.safeParse({ ...base, involucrados: [{ nombreLibre: 'x', email: 'a@b.c' }] }).success).toBe(false)
    expect(s.safeParse({ ...base, adjuntos: [{ ...adj, correo: 'a@b.c' }] }).success).toBe(false)
  })

  it('los errores no repiten lo que escribió la persona', () => {
    const marca = 'SECRETO-XYZ'
    const r = s.safeParse({
      ...base,
      tipo: marca,
      descripcion: marca,
      fechaHechos: marca,
      involucrados: [{ employeeId: marca }],
      adjuntos: [{ ...adj, path: marca }],
      [marca]: marca,
    })
    expect(r.success).toBe(false)
    expect(mensajes(r).join(' | ')).not.toContain(marca)
  })
})

describe('adjuntoSchema', () => {
  it('acepta casos/<uuid v4> y un tipo permitido', () => {
    expect(adjuntoSchema.safeParse(adj).success).toBe(true)
  })

  it('el path es casos/<uuid>: sin nombre ni extensión ni otra carpeta', () => {
    expect(adjuntoSchema.safeParse({ ...adj, path: `${UUID}/x.pdf` }).success).toBe(false)
    expect(adjuntoSchema.safeParse({ ...adj, path: `casos/${UUID}.pdf` }).success).toBe(false)
    expect(adjuntoSchema.safeParse({ ...adj, path: `casos/${UUID}/x` }).success).toBe(false)
    expect(adjuntoSchema.safeParse({ ...adj, path: 'casos/no-uuid' }).success).toBe(false)
    expect(adjuntoSchema.safeParse({ ...adj, path: `otra/${UUID}` }).success).toBe(false)
  })

  it('tipo permitido y tamaño entre 1 byte y MAX_BYTES', () => {
    expect(adjuntoSchema.safeParse({ ...adj, tipoMime: 'application/zip' }).success).toBe(false)
    expect(adjuntoSchema.safeParse({ ...adj, bytes: MAX_BYTES }).success).toBe(true)
    expect(adjuntoSchema.safeParse({ ...adj, bytes: MAX_BYTES + 1 }).success).toBe(false)
    expect(adjuntoSchema.safeParse({ ...adj, bytes: 0 }).success).toBe(false)
    expect(adjuntoSchema.safeParse({ ...adj, bytes: 1.5 }).success).toBe(false)
  })

  it('el nombre no puede quedar vacío', () => {
    expect(adjuntoSchema.safeParse({ ...adj, nombre: '  ' }).success).toBe(false)
  })
})

describe('archivoSchema', () => {
  const archivo = { nombre: 'a.png', tipoMime: 'image/png', bytes: 10 }
  it('valida nombre, tipo y tamaño, y nada más', () => {
    expect(archivoSchema.safeParse(archivo).success).toBe(true)
    expect(archivoSchema.safeParse({ ...archivo, tipoMime: 'text/html' }).success).toBe(false)
    expect(archivoSchema.safeParse({ ...archivo, bytes: MAX_BYTES + 1 }).success).toBe(false)
    expect(archivoSchema.safeParse({ ...archivo, path: `casos/${UUID}` }).success).toBe(false)
  })
})

describe('mensajeSchema', () => {
  it('texto de 1 a 5000 tras recortar', () => {
    expect(mensajeSchema.safeParse({ texto: '   ' }).success).toBe(false)
    expect(mensajeSchema.safeParse({ texto: 'a'.repeat(5001) }).success).toBe(false)
    const r = mensajeSchema.safeParse({ texto: '  hola  ' })
    expect(r.success && r.data.texto).toBe('hola')
    expect(mensajeSchema.safeParse({ texto: 'a'.repeat(5000) }).success).toBe(true)
  })
})

describe('resolucionSchema', () => {
  it('la resolución es obligatoria y el mensaje puede ser null', () => {
    expect(resolucionSchema.safeParse({ resolucion: 'Se habló con las partes', mensaje: null }).success).toBe(true)
    expect(resolucionSchema.safeParse({ resolucion: '   ', mensaje: null }).success).toBe(false)
    expect(resolucionSchema.safeParse({ resolucion: 'ok' }).success).toBe(false)
    expect(resolucionSchema.safeParse({ resolucion: 'ok', mensaje: '   ' }).success).toBe(false)
    const r = resolucionSchema.safeParse({ resolucion: '  ok  ', mensaje: '  gracias  ' })
    expect(r.success && r.data).toEqual({ resolucion: 'ok', mensaje: 'gracias' })
  })
})

describe('reglas del archivo', () => {
  it('ningún esquema usa default ni partial', () => {
    const fuente = readFileSync('lib/rrhh/casos/esquemas.ts', 'utf8')
    const sinComentarios = fuente
      .split(/\r?\n/)
      .filter((l) => !l.trim().startsWith('//'))
      .join('\n')
    expect(sinComentarios).not.toMatch(/\.default\(|\.partial\(/)
  })
})
