import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

type Fila = Record<string, unknown>
const bd = vi.hoisted(() => ({
  filas: {} as Record<string, Record<string, unknown>[]>,
  error: null as string | null,
  lanza: false,
}))

vi.mock('@/lib/supabase/server', () => {
  class Builder {
    private filtros: Array<(f: Fila) => boolean> = []
    constructor(private readonly tabla: string) {}
    select() { return this }
    eq(c: string, v: unknown) { this.filtros.push(f => f[c] === v); return this }
    like(c: string, v: string) {
      const pre = v.replace(/%$/, '')
      this.filtros.push(f => String(f[c] ?? '').startsWith(pre)); return this
    }
    order() { return this }
    then(res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) {
      const out = bd.error
        ? { data: null, error: { message: bd.error } }
        : { data: (bd.filas[this.tabla] ?? []).filter(f => this.filtros.every(fn => fn(f))), error: null }
      return Promise.resolve(out).then(res, rej)
    }
  }
  return { getSupabase: () => {
    if (bd.lanza) throw new Error('sin env')
    return { from: (t: string) => new Builder(t) }
  } }
})

import { getCatalogoNombres, getCatalogoTextos, getTareasFirmaChecklist } from './checklist-firmas-server'

beforeEach(() => {
  bd.error = null
  bd.lanza = false
  bd.filas = {
    rrhh_empresas: [
      { id: 'e1', nombre: 'Alfa', activo: true },
      { id: 'e2', nombre: 'Beta', activo: true },
      { id: 'e3', nombre: 'Gamma', activo: false },
    ],
    rrhh_plantillas_firma: [
      { empresa_id: 'e1', nombre: 'Reglamento', activa: true },
      { empresa_id: 'e1', nombre: 'Confidencialidad', activa: true },
      { empresa_id: 'e2', nombre: 'Confidencialidad', activa: true },
      { empresa_id: 'e2', nombre: 'Vieja', activa: false },
    ],
    rrhh_plantillas_documento: [
      { empresa_id: 'e1', codigo: 'libre_politica_ti', titulo: 'Política de TI', activa: true },
      { empresa_id: 'e2', codigo: 'libre_politica_ti', titulo: 'Politica TI Beta', activa: true },
      { empresa_id: 'e1', codigo: 'libre_acuerdo', titulo: 'Acuerdo', activa: true },
      { empresa_id: 'e1', codigo: 'libre_vieja', titulo: 'Vieja', activa: false },
      { empresa_id: 'e1', codigo: 'hoja_responsabilidad_equipos', titulo: 'Hoja', activa: true },
    ],
    rrhh_plantilla_tareas: [
      { id: 't1', tipo_proceso: 'onboarding', carril: 'rrhh', clase: 'firma', clave: 'k', titulo: 'T', descripcion: null, orden: 1, obligatoria: true, bloquea_cierre: false, activo: true, plantilla_firma_nombre: 'Reglamento' },
      { id: 't3', tipo_proceso: 'offboarding', carril: 'rrhh', clase: 'firma', clave: 'kt', titulo: 'TT', descripcion: '', orden: 3, obligatoria: false, bloquea_cierre: false, activo: true, plantilla_firma_nombre: null, plantilla_firma_tipo: 'texto', plantilla_firma_codigo: 'libre_politica_ti' },
      { id: 't2', tipo_proceso: 'onboarding', carril: 'it', clase: 'ticket', clave: 'x', titulo: 'X', descripcion: '', orden: 2, obligatoria: true, bloquea_cierre: false, activo: true, plantilla_firma_nombre: null },
    ],
  }
})

describe('getCatalogoNombres', () => {
  it('calcula faltaEn contra empresas activas y omite plantillas inactivas', async () => {
    const r = await getCatalogoNombres()
    expect(r).toEqual({
      ok: true,
      nombres: [
        { nombre: 'Confidencialidad', empresas: ['Alfa', 'Beta'], faltaEn: [] },
        { nombre: 'Reglamento', empresas: ['Alfa'], faltaEn: ['Beta'] },
      ],
    })
  })
  it('devuelve error si Supabase falla', async () => {
    bd.error = 'boom'
    expect(await getCatalogoNombres()).toEqual({ ok: false, error: 'boom' })
  })
})

describe('excepciones', () => {
  it('getCatalogoNombres devuelve error si getSupabase lanza', async () => {
    bd.lanza = true
    expect(await getCatalogoNombres()).toEqual({ ok: false, error: 'sin env' })
  })
  it('getTareasFirmaChecklist devuelve error si getSupabase lanza', async () => {
    bd.lanza = true
    expect(await getTareasFirmaChecklist()).toEqual({ ok: false, error: 'sin env' })
  })
})

describe('getTareasFirmaChecklist', () => {
  it('trae solo tareas de firma, mapeadas', async () => {
    const r = await getTareasFirmaChecklist()
    expect(r).toEqual({
      ok: true,
      tareas: [
        {
          id: 't1', tipo: 'onboarding', carril: 'rrhh', clave: 'k', titulo: 'T', descripcion: '', orden: 1,
          obligatoria: true, bloqueaCierre: false, activo: true, plantillaTipo: 'pdf', plantillaNombre: 'Reglamento',
          plantillaCodigo: '',
        },
        {
          id: 't3', tipo: 'offboarding', carril: 'rrhh', clave: 'kt', titulo: 'TT', descripcion: '', orden: 3,
          obligatoria: false, bloqueaCierre: false, activo: true, plantillaTipo: 'texto', plantillaNombre: '',
          plantillaCodigo: 'libre_politica_ti',
        },
      ],
    })
  })
  it('devuelve error si Supabase falla', async () => {
    bd.error = 'boom'
    expect(await getTareasFirmaChecklist()).toEqual({ ok: false, error: 'boom' })
  })
})

describe('getCatalogoTextos', () => {
  it('agrupa por código, marca faltaEn, ignora inactivas y códigos de sistema, ordena por título', async () => {
    const r = await getCatalogoTextos()
    expect(r).toEqual({
      ok: true,
      textos: [
        { codigo: 'libre_acuerdo', titulo: 'Acuerdo', empresas: ['Alfa'], faltaEn: ['Beta'] },
        { codigo: 'libre_politica_ti', titulo: 'Política de TI', empresas: ['Alfa', 'Beta'], faltaEn: [] },
      ],
    })
  })
  it('devuelve error si Supabase falla o lanza', async () => {
    bd.error = 'boom'
    expect(await getCatalogoTextos()).toEqual({ ok: false, error: 'boom' })
    bd.error = null
    bd.lanza = true
    expect(await getCatalogoTextos()).toEqual({ ok: false, error: 'sin env' })
  })
})
