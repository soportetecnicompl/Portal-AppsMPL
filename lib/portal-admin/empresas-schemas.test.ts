import { describe, it, expect } from 'vitest'
import { empresaCrearSchema, empresaEditarSchema, normalizarCodigo } from './empresas-schemas'

describe('normalizarCodigo', () => {
  it('mayusculas y sin espacios', () => {
    expect(normalizarCodigo(' aisa ')).toBe('AISA')
  })

  it('vacio se queda vacio', () => {
    expect(normalizarCodigo('   ')).toBe('')
  })
})

describe('empresaCrearSchema', () => {
  it('el nombre es obligatorio', () => {
    const r = empresaCrearSchema.safeParse({ nombre: '  ' })
    expect(r.success).toBe(false)
  })

  it('con solo el nombre alcanza, el resto tiene default', () => {
    const r = empresaCrearSchema.parse({ nombre: 'AISA Asistencias' })
    expect(r).toEqual({
      nombre: 'AISA Asistencias',
      razon_social: '',
      rtn: '',
      codigo: '',
      activo: true,
      direccion: '',
      ciudad: '',
      telefono: '',
      correo: '',
      representante_nombre: '',
      representante_identidad: '',
      representante_cargo: '',
    })
  })

  it('normaliza el codigo', () => {
    expect(empresaCrearSchema.parse({ nombre: 'x', codigo: ' aisa ' }).codigo).toBe('AISA')
  })

  it('el codigo no admite mas de 8 caracteres', () => {
    const r = empresaCrearSchema.safeParse({ nombre: 'x', codigo: 'DEMASIADOLARGO' })
    expect(r.success).toBe(false)
  })

  it('es_principal NO se puede fijar al crear', () => {
    // Es un invariante del grupo, no un campo de formulario: solo puede haber una principal y hoy
    // es MPL Asesores. zod descarta lo que no declara.
    const r = empresaCrearSchema.parse({ nombre: 'x', es_principal: true } as never)
    expect('es_principal' in r).toBe(false)
  })
})

describe('datos legales y de contacto', () => {
  it('el correo, si se escribe, tiene que ser un correo', () => {
    expect(empresaCrearSchema.safeParse({ nombre: 'x', correo: 'no-es' }).success).toBe(false)
    expect(empresaEditarSchema.safeParse({ correo: 'no-es' }).success).toBe(false)
    expect(empresaEditarSchema.parse({ correo: ' a@b.hn ' })).toEqual({ correo: 'a@b.hn' })
  })

  it('el correo vacío queda pendiente, no es un error', () => {
    expect(empresaEditarSchema.parse({ correo: '' })).toEqual({ correo: '' })
  })
})

describe('empresaEditarSchema', () => {
  it('acepta cambios parciales', () => {
    expect(empresaEditarSchema.parse({ rtn: '0801-1990-123456' }))
      .toEqual({ rtn: '0801-1990-123456' })
  })

  it('NO reintroduce los defaults del esquema de creacion', () => {
    // zod 4: `.partial()` conserva los `.default()`, asi que un esquema de edicion derivado con
    // .partial() sobrescribiria la fila entera con los defaults. Por eso este esquema se declara
    // aparte y no como `empresaCrearSchema.partial()`.
    const r = empresaEditarSchema.parse({ nombre: 'Nuevo' })
    expect(r).toEqual({ nombre: 'Nuevo' })
    expect('activo' in r).toBe(false)
    expect('codigo' in r).toBe(false)
  })

  it('un nombre en blanco sigue siendo invalido', () => {
    expect(empresaEditarSchema.safeParse({ nombre: '   ' }).success).toBe(false)
  })
})
