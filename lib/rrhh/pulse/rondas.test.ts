import { describe, it, expect } from 'vitest'
import {
  accionesPermitidas, copiarPreguntas, copiarPreguntasDeRonda, datosParaDuplicar, describirDestino, nombreDeCopia, paraLista, preguntaSchema, puede,
  puedeCambiarCorte, rondaEdicionSchema, rondaSchema, transicionPermitida, validarParaAbrir,
} from './rondas'
import type { PreguntaPulse, RondaPulse } from './tipos'

const P1 = '11111111-1111-4111-8111-111111111111'
const P2 = '22222222-2222-4222-8222-222222222222'
const DEP = '44444444-4444-4444-8444-444444444444'
const BASE = { nombre: '  Clima de octubre  ', abre: '', cierra: '', departamentoId: '', sede: '', corte: 'departamento', preguntaIds: [P1] }

describe('rondaSchema', () => {
  it('normaliza: vacíos a null y el nombre sin espacios', () => {
    const r = rondaSchema.safeParse(BASE)
    expect(r.success && r.data).toEqual({
      nombre: 'Clima de octubre', abre: null, cierra: null, departamentoId: null, sede: null, corte: 'departamento', preguntaIds: [P1],
    })
  })
  it('descarta lo que no declara: el estado y la empresa no se eligen en el formulario', () => {
    const r = rondaSchema.safeParse({ ...BASE, estado: 'abierta', empresa_id: 'otra' })
    expect(r.success && Object.keys(r.data).sort()).toEqual(['abre', 'cierra', 'corte', 'departamentoId', 'nombre', 'preguntaIds', 'sede'])
  })
  it('sin nombre, sin preguntas o con fechas al revés no pasa', () => {
    expect(rondaSchema.safeParse({ ...BASE, nombre: '   ' }).success).toBe(false)
    const sinPreguntas = rondaSchema.safeParse({ ...BASE, preguntaIds: [] })
    expect(sinPreguntas.success).toBe(false)
    expect(sinPreguntas.error?.issues[0]?.message).toBe('Elige al menos una pregunta')
    const alReves = rondaSchema.safeParse({ ...BASE, abre: '2026-10-20', cierra: '2026-10-10' })
    expect(alReves.error?.issues[0]?.message).toBe('La fecha de cierre no puede ser anterior a la de apertura')
  })
  it('sede y departamento válidos pasan; una sede inventada no', () => {
    expect(rondaSchema.safeParse({ ...BASE, departamentoId: DEP, sede: 'TGU' }).success).toBe(true)
    expect(rondaSchema.safeParse({ ...BASE, sede: 'MIA' }).success).toBe(false)
  })
})

describe('corte', () => {
  it('es obligatorio y solo puede ser departamento o sede (sin default en el esquema)', () => {
    const { corte: _c, ...sinCorte } = BASE
    expect(rondaSchema.safeParse(sinCorte).success).toBe(false)
    expect(rondaEdicionSchema.safeParse(sinCorte).success).toBe(false)
    expect(rondaSchema.safeParse({ ...BASE, corte: 'equipo' }).success).toBe(false)
    expect(rondaSchema.safeParse({ ...BASE, corte: 'sede' }).success).toBe(true)
    expect(rondaEdicionSchema.safeParse({ ...BASE, corte: '' }).success).toBe(false)
  })
  it('solo se cambia en borrador: abierta y cerrada lo tienen fijo', () => {
    expect(puedeCambiarCorte('borrador')).toBe(true)
    expect(puedeCambiarCorte('abierta')).toBe(false)
    expect(puedeCambiarCorte('cerrada')).toBe(false)
  })
  it('duplicar copia el corte, el destino y el nombre de copia, sin fechas', () => {
    const r = { nombre: 'Clima', departamento_id: DEP, sede: 'TGU' as const, corte: 'sede' as const }
    expect(datosParaDuplicar(r)).toEqual({
      nombre: 'Clima (copia)', abre: null, cierra: null, departamentoId: DEP, sede: 'TGU', corte: 'sede',
    })
  })
})

describe('rondaEdicionSchema', () => {
  it('no trae preguntas: una ronda guarda las que tenía al crearse', () => {
    const r = rondaEdicionSchema.safeParse(BASE)
    expect(r.success && Object.keys(r.data).sort()).toEqual(['abre', 'cierra', 'corte', 'departamentoId', 'nombre', 'sede'])
  })
  it('sin defaults: un campo ausente es un error, no un valor inventado', () => {
    expect(rondaEdicionSchema.safeParse({ nombre: 'Clima' }).success).toBe(false)
  })
})

describe('preguntaSchema', () => {
  it('acepta los cuatro tipos y rechaza uno inventado', () => {
    for (const tipo of ['escala', 'abierta', 'enps', 'contacto']) {
      expect(preguntaSchema.safeParse({ texto: 'x', tipo, categoria: '', orden: 1 }).success).toBe(true)
    }
    const r = preguntaSchema.safeParse({ texto: 'x', tipo: 'multiple', categoria: '', orden: 1 })
    expect(r.error?.issues[0]?.message).toBe('El tipo de pregunta no es válido')
  })
  it('un texto de más de 300 caracteres no pasa', () => {
    expect(preguntaSchema.safeParse({ texto: 'x'.repeat(301), tipo: 'escala', categoria: '', orden: 1 }).success).toBe(false)
  })
})

describe('transiciones', () => {
  it('un borrador se edita, se abre o se elimina; una abierta solo se cierra; una cerrada ya no cambia', () => {
    expect(accionesPermitidas('borrador')).toEqual(['editar', 'abrir', 'eliminar'])
    expect(accionesPermitidas('abierta')).toEqual(['cerrar'])
    expect(accionesPermitidas('cerrada')).toEqual([])
  })
  it('no se reabre una cerrada ni se elimina una abierta', () => {
    expect(puede('cerrada', 'abrir')).toBe(false)
    expect(puede('abierta', 'eliminar')).toBe(false)
    expect(puede('borrador', 'abrir')).toBe(true)
  })
})

describe('tabla de transiciones', () => {
  const ESTADOS = ['borrador', 'abierta', 'cerrada'] as const
  const PERMITIDAS = new Set(['borrador>abierta', 'abierta>cerrada'])
  it('solo borrador>abierta y abierta>cerrada; nunca de vuelta a borrador ni cerrada>abierta (los 9 pares)', () => {
    for (const de of ESTADOS) for (const a of ESTADOS) {
      expect(transicionPermitida(de, a), `${de}>${a}`).toBe(PERMITIDAS.has(`${de}>${a}`))
    }
  })
  it('coincide con las acciones: abrir y cerrar son exactamente esas dos aristas', () => {
    expect(puede('borrador', 'abrir')).toBe(transicionPermitida('borrador', 'abierta'))
    expect(puede('abierta', 'cerrar')).toBe(transicionPermitida('abierta', 'cerrada'))
    expect(puede('cerrada', 'abrir')).toBe(false)
  })
})

describe('validarParaAbrir', () => {
  const FECHAS = { abre: '2026-10-16', cierra: '2026-10-31' }
  const escala = [{ tipo: 'escala' as const }]
  it('con fechas y una pregunta de escala, sí', () => {
    expect(validarParaAbrir(FECHAS, escala, '2026-10-15')).toEqual({ ok: true })
  })
  it('sin fechas no', () => {
    expect(validarParaAbrir({ abre: null, cierra: null }, escala, '2026-10-15')).toEqual({
      ok: false, error: 'Pon las fechas de apertura y de cierre antes de abrir la ronda',
    })
  })
  it('el día de cierre todavía cuenta (inclusivo), el siguiente no', () => {
    expect(validarParaAbrir(FECHAS, escala, '2026-10-31')).toEqual({ ok: true })
    expect(validarParaAbrir(FECHAS, escala, '2026-11-01').ok).toBe(false)
  })
  it('con eNPS alcanza; fechas al revés no', () => {
    expect(validarParaAbrir(FECHAS, [{ tipo: 'enps' }], '2026-10-15')).toEqual({ ok: true })
    expect(validarParaAbrir({ abre: '2026-10-31', cierra: '2026-10-16' }, escala, '2026-10-15').ok).toBe(false)
  })
  it('con la fecha de cierre ya pasada no', () => {
    expect(validarParaAbrir(FECHAS, escala, '2026-11-01').ok).toBe(false)
  })
  it('sin preguntas no: una ronda abierta sin preguntas no es válida', () => {
    expect(validarParaAbrir(FECHAS, [], '2026-10-15')).toEqual({ ok: false, error: 'Una ronda sin preguntas no se puede abrir' })
  })
  it('solo con comentarios no: sin escala ni eNPS no hay con qué contar personas', () => {
    expect(validarParaAbrir(FECHAS, [{ tipo: 'abierta' }, { tipo: 'contacto' }], '2026-10-15')).toEqual({
      ok: false, error: 'La ronda necesita al menos una pregunta de escala o de eNPS',
    })
  })
})

describe('copias', () => {
  const CATALOGO: PreguntaPulse[] = [
    { id: P1, texto: 'Me siento parte de mi equipo', tipo: 'escala', categoria: 'Equipo', orden: 1, activo: true },
    { id: P2, texto: '¿Qué cambiarías?', tipo: 'abierta', categoria: '', orden: 2, activo: true },
  ]
  it('copiarPreguntas copia texto y tipo en el orden pedido, numerando desde 1', () => {
    expect(copiarPreguntas(CATALOGO, [P2, P1])).toEqual({
      ok: true,
      filas: [
        { orden: 1, texto: '¿Qué cambiarías?', tipo: 'abierta' },
        { orden: 2, texto: 'Me siento parte de mi equipo', tipo: 'escala' },
      ],
    })
  })
  it('una pregunta desactivada, inexistente o repetida no se copia', () => {
    const conInactiva = CATALOGO.map(p => (p.id === P1 ? { ...p, activo: false } : p))
    expect(copiarPreguntas(conInactiva, [P1]).ok).toBe(false)
    expect(copiarPreguntas(CATALOGO, ['33333333-3333-4333-8333-333333333333']).ok).toBe(false)
    expect(copiarPreguntas(CATALOGO, [P1, P1])).toEqual({ ok: false, error: 'Una pregunta está elegida dos veces' })
  })
  it('nombreDeCopia agrega "(copia)" sin pasar el largo máximo', () => {
    expect(nombreDeCopia('Clima de octubre')).toBe('Clima de octubre (copia)')
    expect(nombreDeCopia('x'.repeat(120)).length).toBe(120)
  })
})

describe('la lista de rondas', () => {
  const NOMBRES = new Map([[DEP, 'Operaciones']])
  it('describe el destino en palabras', () => {
    expect(describirDestino({ departamento_id: null, sede: null }, NOMBRES)).toBe('Toda la empresa')
    expect(describirDestino({ departamento_id: DEP, sede: null }, NOMBRES)).toBe('Operaciones')
    expect(describirDestino({ departamento_id: DEP, sede: 'TGU' }, NOMBRES)).toBe('Operaciones · Sede TGU')
    expect(describirDestino({ departamento_id: null, sede: 'SPS' }, NOMBRES)).toBe('Sede SPS')
  })
  it('a la pantalla no viajan la empresa ni quién la creó; la participación solo si se pide', () => {
    const r: RondaPulse & { preguntas: number; participaciones: number } = {
      id: 'r1', nombre: 'Clima', estado: 'abierta', abre: '2026-10-01', cierra: '2026-10-31', empresa_id: 'mpl',
      departamento_id: DEP, sede: null, corte: 'departamento', creada_por: 'rrhh@mpl.hn',
      created_at: '2026-10-01T12:00:00Z', mezclada_el: null,
      preguntas: 4, participaciones: 12,
    }
    const conTodo = paraLista(r, NOMBRES, true)
    expect(conTodo).toEqual({
      id: 'r1', nombre: 'Clima', estado: 'abierta', abre: '2026-10-01', cierra: '2026-10-31',
      destino: 'Operaciones', departamentoId: DEP, sede: null, corte: 'departamento', preguntas: 4, participaciones: 12,
      mezclada: false,
    })
    expect(paraLista(r, NOMBRES, false).participaciones).toBeNull()
  })
  it('dice si las respuestas ya se mezclaron, sin la fecha de la mezcla', () => {
    const r: RondaPulse & { preguntas: number; participaciones: number } = {
      id: 'r1', nombre: 'Clima', estado: 'cerrada', abre: '2026-10-01', cierra: '2026-10-31', empresa_id: 'mpl',
      departamento_id: null, sede: null, corte: 'sede', creada_por: 'rrhh@mpl.hn',
      created_at: '2026-10-01T12:00:00Z', mezclada_el: '2026-11-01T06:00:00Z',
      preguntas: 4, participaciones: 12,
    }
    const lista = paraLista(r, NOMBRES, true)
    expect(lista.mezclada).toBe(true)
    expect(JSON.stringify(lista)).not.toContain('2026-11-01')
    expect(paraLista({ ...r, mezclada_el: null }, NOMBRES, true).mezclada).toBe(false)
  })
})

describe('duplicar copia las preguntas CONGELADAS de la ronda de origen', () => {
  const FILAS = [
    { orden: 3, texto: 'Pregunta tres', tipo: 'escala' as const },
    { orden: 7, texto: 'Otra, con "comillas"  ', tipo: 'abierta' as const },
  ]
  it('conserva orden y texto tal cual, sin renumerar ni consultar el catálogo', () => {
    expect(copiarPreguntasDeRonda(FILAS)).toEqual({ ok: true, filas: FILAS })
  })
  it('no muta la entrada y devuelve filas nuevas', () => {
    const antes = JSON.stringify(FILAS)
    const r = copiarPreguntasDeRonda(FILAS)
    expect(JSON.stringify(FILAS)).toBe(antes)
    expect(r.ok && r.filas[0]).not.toBe(FILAS[0])
  })
  it('una ronda sin preguntas no se duplica', () => {
    expect(copiarPreguntasDeRonda([])).toEqual({ ok: false, error: 'La ronda de origen no tiene preguntas que copiar' })
  })
})

describe('fechas reales', () => {
  it('rechaza días imposibles con un mensaje claro y acepta bisiestos', () => {
    for (const f of ['2026-02-31', '2026-13-01', '2026-00-10', '2026-04-31', '2027-02-29']) {
      const r = rondaEdicionSchema.safeParse({ ...BASE, abre: f })
      expect(r.success, f).toBe(false)
      expect(r.error?.issues[0]?.message).toBe('La fecha no existe en el calendario')
    }
    expect(rondaEdicionSchema.safeParse({ ...BASE, abre: '2028-02-29' }).success).toBe(true)
  })
})

describe('copias: bordes', () => {
  it('nombreDeCopia conserva el sufijo y recorta la base por puntos de código', () => {
    const largo = nombreDeCopia('x'.repeat(120))
    expect(Array.from(largo).length).toBe(120)
    expect(largo.endsWith(' (copia)')).toBe(true)
    const emoji = nombreDeCopia('x'.repeat(111) + '😀😀😀')
    expect(emoji.endsWith(' (copia)')).toBe(true)
    expect(Array.from(emoji).length).toBeLessThanOrEqual(120)
    expect(emoji).toBe('x'.repeat(111) + '😀' + ' (copia)')
    const corte = nombreDeCopia('x'.repeat(111) + '😀😀😀'.slice(0, 2))
    expect(Array.from(corte).every(c => c.length === 1 || c.codePointAt(0)! > 0xffff)).toBe(true)
  })
  it('datosParaDuplicar sin departamento pasa rondaEdicionSchema con fechas puestas', () => {
    const d = datosParaDuplicar({ nombre: 'Clima', departamento_id: null, sede: null, corte: 'sede' })
    expect(d.departamentoId).toBeNull()
    const r = rondaEdicionSchema.safeParse({ ...d, abre: '2026-11-01', cierra: '2026-11-15' })
    expect(r.success && r.data.corte).toBe('sede')
  })
  it('un departamento sin nombre conocido se dice así', () => {
    expect(describirDestino({ departamento_id: DEP, sede: null }, new Map())).toBe('Departamento sin nombre')
  })
})
