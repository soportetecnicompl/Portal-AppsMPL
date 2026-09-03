import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  LIMITE_COMENTARIO, puedeEditarIncapacidad, puedeEditarSolicitud, validarComentario,
  type QuienEdita,
} from './edicion'
import { ESTADO_SOLICITUD_META } from './estados-solicitud'
import type { EstadoSolicitud } from './estados-solicitud'
import { ESTADOS_INCAPACIDAD } from './incapacidades'

const DUENO: QuienEdita = { esPropia: true, canEdit: false }
const AJENO: QuienEdita = { esPropia: false, canEdit: false }
const RRHH: QuienEdita = { esPropia: false, canEdit: true }
const RRHH_DUENO: QuienEdita = { esPropia: true, canEdit: true }

describe('puedeEditarSolicitud', () => {
  it('el dueño edita la suya mientras está pendiente, sin justificar', () => {
    expect(puedeEditarSolicitud('pendiente', DUENO)).toEqual({ ok: true, requiereJustificacion: false })
  })

  it('un borrador se trata como pendiente: tampoco comprometió nada', () => {
    expect(puedeEditarSolicitud('borrador', DUENO)).toEqual({ ok: true, requiereJustificacion: false })
  })

  it('nadie más edita la pendiente ajena', () => {
    const r = puedeEditarSolicitud('pendiente', AJENO)
    expect(r.ok).toBe(false)
    expect(r.ok === false && r.motivo).toBe('ajena')
  })

  it('RRHH sí edita la pendiente ajena, y tampoco justifica', () => {
    expect(puedeEditarSolicitud('pendiente', RRHH)).toEqual({ ok: true, requiereJustificacion: false })
  })

  it('una aprobada la corrige SÓLO RRHH, y con motivo', () => {
    expect(puedeEditarSolicitud('aprobada', RRHH)).toEqual({ ok: true, requiereJustificacion: true })
  })

  it('el dueño NO edita su propia aprobada: sus días ya están en la planilla', () => {
    // Es el caso que más se pide y el que hay que negar: aprobada significa que
    // `rrhh_ausencias` ya tiene los días y que el saldo ya se descontó.
    const r = puedeEditarSolicitud('aprobada', DUENO)
    expect(r.ok).toBe(false)
    expect(r.ok === false && r.motivo).toBe('requiere_rrhh')
  })

  it('alguien de RRHH que además es el dueño sigue teniendo que justificar', () => {
    // Ser el dueño no exime: lo que obliga a justificar es que los días ya se movieron, no
    // quién los mueve.
    expect(puedeEditarSolicitud('aprobada', RRHH_DUENO)).toEqual({ ok: true, requiereJustificacion: true })
  })

  it.each(['rechazada', 'cancelada'] as const)('una %s es terminal, ni para RRHH', estado => {
    for (const quien of [DUENO, AJENO, RRHH]) {
      const r = puedeEditarSolicitud(estado, quien)
      expect(r.ok).toBe(false)
      expect(r.ok === false && r.motivo).toBe('terminal')
    }
  })

  it('cubre TODOS los estados de solicitud: ninguno cae por descarte', () => {
    // Si mañana se agrega un estado, el `switch` deja de compilar. Este test cuida lo otro: que
    // la lista de estados y este módulo no se hayan separado en silencio.
    for (const estado of Object.keys(ESTADO_SOLICITUD_META) as EstadoSolicitud[]) {
      expect(() => puedeEditarSolicitud(estado, RRHH)).not.toThrow()
      expect(puedeEditarSolicitud(estado, RRHH)).toHaveProperty('ok')
    }
  })

  it('todo rechazo trae una explicación en prosa, no sólo un código', () => {
    const r = puedeEditarSolicitud('aprobada', DUENO)
    expect(r.ok === false && r.explicacion.length).toBeGreaterThan(20)
  })
})

describe('puedeEditarIncapacidad', () => {
  it('quien la reportó la edita mientras no esté confirmada, sin justificar', () => {
    expect(puedeEditarIncapacidad('reportada', DUENO)).toEqual({ ok: true, requiereJustificacion: false })
  })

  it('un tercero no toca la reportada ajena', () => {
    expect(puedeEditarIncapacidad('reportada', AJENO).ok).toBe(false)
  })

  it('una registrada la corrige SÓLO RRHH, y con motivo', () => {
    expect(puedeEditarIncapacidad('registrada', RRHH)).toEqual({ ok: true, requiereJustificacion: true })
    expect(puedeEditarIncapacidad('registrada', DUENO).ok).toBe(false)
  })

  it('una anulada es terminal', () => {
    const r = puedeEditarIncapacidad('anulada', RRHH)
    expect(r.ok === false && r.motivo).toBe('terminal')
  })

  it('cubre TODOS los estados de incapacidad', () => {
    for (const estado of ESTADOS_INCAPACIDAD) {
      expect(puedeEditarIncapacidad(estado, RRHH)).toHaveProperty('ok')
    }
  })
})

describe('el corte es el mismo en las dos', () => {
  it('el estado que ya materializó días exige justificación en ambas', () => {
    // 'aprobada' y 'registrada' son el mismo momento en dos ciclos distintos: es cuando la fila
    // deja de ser un pedido y pasa a ser un hecho de planilla.
    const s = puedeEditarSolicitud('aprobada', RRHH)
    const i = puedeEditarIncapacidad('registrada', RRHH)
    expect(s).toEqual(i)
  })

  it('el estado previo NO exige justificación en ninguna', () => {
    expect(puedeEditarSolicitud('pendiente', DUENO))
      .toEqual(puedeEditarIncapacidad('reportada', DUENO))
  })
})

describe('validarComentario', () => {
  it('acepta un comentario normal y lo devuelve recortado', () => {
    expect(validarComentario('  ¿Podés mover al lunes?  '))
      .toEqual({ ok: true, texto: '¿Podés mover al lunes?' })
  })

  it('rechaza el vacío', () => {
    expect(validarComentario('').ok).toBe(false)
  })

  it('rechaza el que sólo tiene espacios', () => {
    expect(validarComentario('   \n\t ').ok).toBe(false)
  })

  it('acepta exactamente el límite y rechaza uno más', () => {
    expect(validarComentario('a'.repeat(LIMITE_COMENTARIO)).ok).toBe(true)
    expect(validarComentario('a'.repeat(LIMITE_COMENTARIO + 1)).ok).toBe(false)
  })

  it('mide DESPUÉS de recortar: los espacios de los bordes no gastan el límite', () => {
    const justo = `  ${'a'.repeat(LIMITE_COMENTARIO)}  `
    expect(validarComentario(justo).ok).toBe(true)
  })

  it('el error del límite dice cuánto se pasó y a dónde va lo largo', () => {
    const r = validarComentario('a'.repeat(LIMITE_COMENTARIO + 50))
    expect(r.ok === false && r.error).toContain(String(LIMITE_COMENTARIO))
    expect(r.ok === false && r.error).toContain('documento')
  })

  it('devuelve el texto ya normalizado, para que se guarde lo mismo que se validó', () => {
    const r = validarComentario(' hola ')
    expect(r.ok === true && r.texto).toBe('hola')
  })
})

// ── El CHECK de la base respalda lo mismo que la validación ────────────────────

describe('la migración de comentarios', () => {
  const sql = readFileSync('supabase/migrations/20260903000003_rrhh_comentarios.sql', 'utf8')
  // Sin los comentarios: el encabezado EXPLICA por qué no se usó el patrón (entidad, entidad_id),
  // así que buscar esa palabra en el archivo entero da un falso positivo. Es el mismo tropiezo que
  // ya tuvo el test de `is_super_admin`, y la misma corrección: medir el SQL, no la prosa.
  const soloSql = sql.replace(/^\s*--.*$/gm, '')

  it('obliga a exactamente un dueño: ni huérfano ni doble', () => {
    expect(sql).toContain('rrhh_comentarios_un_solo_dueno')
    expect(sql).toMatch(/\(solicitud_id is not null\)::int \+ \(incapacidad_id is not null\)::int = 1/)
  })

  it('usa DOS claves foráneas reales, no una pareja (entidad, entidad_id)', () => {
    // El patrón polimórfico no se puede verificar: Postgres no sabe a qué tabla apunta el id, así
    // que un comentario puede quedar apuntando a una fila borrada sin que nada se queje.
    expect(soloSql).toContain('references rrhh_solicitudes(id)')
    expect(soloSql).toContain('references rrhh_incapacidades(id)')
    expect(soloSql).not.toMatch(/entidad_id/)
  })

  it('arrastra el hilo cuando se borra el dueño', () => {
    const cuerpo = soloSql.slice(soloSql.indexOf('create table if not exists rrhh_comentarios'))
    expect(cuerpo.match(/on delete cascade/g)?.length).toBe(2)
  })

  it('rechaza el comentario vacío también en la base', () => {
    expect(sql).toContain('rrhh_comentarios_texto_no_vacio')
  })

  it('el rastro de modificación es todo o nada: motivo, autor y fecha juntos', () => {
    // Dos de tres es un dato a medias que después nadie puede interpretar.
    for (const tabla of ['rrhh_solicitudes', 'rrhh_incapacidades']) {
      expect(sql).toContain(`${tabla}_modificacion_completa`)
    }
  })
})
