import { describe, it, expect } from 'vitest'
import { claveDeTitulo, claveUnica, validarTareaPlantilla, type EntradaTarea } from './plantilla-proceso'

const BASE: EntradaTarea = {
  tipo_proceso: 'onboarding', clave: 'x', titulo: 'Un paso', carril: 'rrhh', clase: 'declarativa', orden: 10,
  obligatoria: true, ticket_type: '', tipo_documento: '', dato_requerido: '', activo: true,
}

describe('validarTareaPlantilla', () => {
  it('acepta una declarativa y recorta el título', () => {
    const r = validarTareaPlantilla({ ...BASE, titulo: '  Hola  ' })
    expect(r).toMatchObject({ ok: true, valores: { titulo: 'Hola' } })
  })
  it('rechaza título vacío y orden inválido', () => {
    expect(validarTareaPlantilla({ ...BASE, titulo: '   ' }).ok).toBe(false)
    expect(validarTareaPlantilla({ ...BASE, orden: 1.5 }).ok).toBe(false)
    expect(validarTareaPlantilla({ ...BASE, orden: NaN }).ok).toBe(false)
  })
  it('acepta derivada solo con una clave conocida', () => {
    expect(validarTareaPlantilla({ ...BASE, clase: 'derivada', clave: 'equipo_asignado', carril: 'it' }).ok).toBe(true)
    expect(validarTareaPlantilla({ ...BASE, clase: 'derivada', clave: 'inventada' }).ok).toBe(false)
    expect(validarTareaPlantilla({ ...BASE, clase: 'derivada', clave: 'contrato_firmado', carril: 'rrhh' }).ok).toBe(true)
  })
  it('un dato requerido desconocido se rechaza en una subida', () => {
    const subida = { ...BASE, clase: 'subida' as const, tipo_documento: 'carnet_ihss' }
    expect(validarTareaPlantilla({ ...subida, dato_requerido: 'num_ihss' }).ok).toBe(true)
    expect(validarTareaPlantilla({ ...subida, dato_requerido: 'cualquier' }).ok).toBe(false)
  })
  it('una clave mal formada se rechaza', () => {
    expect(validarTareaPlantilla({ ...BASE, clave: 'Con Espacio' }).ok).toBe(false)
  })
})

describe('claves', () => {
  it('quita tildes y arma guiones bajos', () => {
    expect(claveDeTitulo('Entregar  carné de empleado!')).toBe('entregar_carne_de_empleado')
    expect(claveDeTitulo('¡¡')).toBe('paso')
  })
  it('agrega sufijo si la clave ya existe', () => {
    expect(claveUnica('Alta IHSS', ['alta_ihss'])).toBe('alta_ihss_2')
    expect(claveUnica('Alta IHSS', ['alta_ihss', 'alta_ihss_2'])).toBe('alta_ihss_3')
    expect(claveUnica('Otro', ['alta_ihss'])).toBe('otro')
  })
})
