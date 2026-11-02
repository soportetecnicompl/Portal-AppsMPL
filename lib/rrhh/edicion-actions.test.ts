import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * Propiedades ESTRUCTURALES de las acciones de edición y de comentarios.
 *
 * Son decisiones que un refactor bienintencionado podría invertir sin que ningún test de
 * comportamiento se queje, porque el resultado seguiría "funcionando" — sólo que mintiendo, o
 * dejando el saldo mal. Cada una dice qué se rompe si se invierte, y qué NO cubre.
 */

function bloque(archivo: string, nombre: string): string {
  const fuente = readFileSync(archivo, 'utf8')
  const i = fuente.indexOf(`export async function ${nombre}`)
  expect(i, `no existe la acción ${nombre} en ${archivo}`).toBeGreaterThan(-1)
  const j = fuente.indexOf('\nexport async function ', i + 1)
  return fuente.slice(i, j === -1 ? undefined : j)
}

/** Sólo el código: los comentarios explican las decisiones y no cuentan como implementación. */
function codigo(texto: string): string {
  return texto.split('\n')
    .filter(l => {
      const t = l.trimStart()
      return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
    })
    .join('\n')
}

const SOLICITUDES = 'lib/rrhh/solicitudes-actions.ts'
const INCAPACIDADES = 'lib/rrhh/incapacidades-actions.ts'
const COMENTARIOS = 'lib/rrhh/comentarios-actions.ts'

describe('editarSolicitud', () => {
  const c = codigo(bloque(SOLICITUDES, 'editarSolicitud'))

  it('delega el permiso en el módulo puro, no lo reimplementa', () => {
    // Si acá hubiera una cadena de `if (estado === ...)`, habría dos reglas que pueden discrepar y
    // sólo una tendría tests.
    expect(c).toContain('puedeEditarSolicitud(solicitud.estado')
  })

  it('"propia" se decide por el correo del solicitante, NO por el alcance', () => {
    // Con alcance 'todos' cualquier fila "le alcanza" a quien administra RRHH. Si `esPropia`
    // saliera del alcance, un analista sería dueño de todas las solicitudes de la empresa y
    // podría editar aprobadas sin justificar.
    expect(c).toContain('esPropia: solicitud.solicitante_email === email')
  })

  it('exige la justificación cuando el permiso puro dice que hace falta', () => {
    expect(c).toContain('permiso.requiereJustificacion && !justificacion')
  })

  it('valida el saldo ANTES de borrar los días viejos', () => {
    // Al revés, un saldo insuficiente dejaría la solicitud aprobada SIN días: el saldo se infla y
    // la planilla deja de ver una ausencia que sí ocurrió.
    const validacion = c.indexOf('rango.dias > efectivo')
    const borrado = c.indexOf(".borrarDonde('rrhh_ausencias'")
    expect(validacion).toBeGreaterThan(-1)
    expect(borrado).toBeGreaterThan(-1)
    expect(validacion).toBeLessThan(borrado)
  })

  it('devuelve al saldo los días que la propia solicitud tiene tomados', () => {
    // Sin esto, mover una semana un día para adelante se rechazaría por "saldo insuficiente"
    // comparando contra un disponible que ya la había descontado.
    expect(c).toContain('const efectivo = disponible + propios')
  })

  it('sólo cuenta como propios los días de una solicitud que YA consumía saldo', () => {
    // Cambiar un home office (que no consume) a vacaciones no libera días que nunca se tomaron.
    expect(c).toMatch(/eraAprobada && CONSUME_SALDO\.has\(solicitud\.tipo\)/)
  })

  it('escribe las ausencias antes que la fila, igual que al aprobar', () => {
    const ausencias = c.indexOf(".upsertarEnEmpresa(")
    const fila = c.indexOf(".escribir('rrhh_solicitudes'")
    expect(ausencias).toBeGreaterThan(-1)
    expect(fila).toBeGreaterThan(-1)
    expect(ausencias).toBeLessThan(fila)
  })

  it('borra los días viejos por solicitud_id, no por rango de fechas', () => {
    // Por fechas borraría también los de otra solicitud, o los que RRHH registró directo.
    expect(c).toContain(".borrarDonde('rrhh_ausencias', { solicitud_id: solicitud.id })")
  })

  it('sólo toca las ausencias cuando la solicitud ya estaba aprobada', () => {
    // Una pendiente no tiene días. Materializarlos acá sería aprobarla de contrabando.
    expect(c).toMatch(/if \(eraAprobada\) \{/)
  })

  it('el rastro va completo o no va: motivo, autor y fecha juntos', () => {
    // El CHECK de la base también lo exige; acá se cuida que no se manden dos de tres.
    const rastro = c.slice(c.indexOf('justificacion\n      ? {'))
    for (const campo of ['modificado_por_email', 'modificado_en', 'motivo_modificacion']) {
      expect(rastro).toContain(campo)
    }
  })
})

describe('editarIncapacidad', () => {
  const c = codigo(bloque(INCAPACIDADES, 'editarIncapacidad'))

  it('delega el permiso en el módulo puro', () => {
    expect(c).toContain('puedeEditarIncapacidad(caso.estado')
  })

  it('"propia" es de quien la REPORTÓ, no de quien la alcanza', () => {
    expect(c).toContain('esPropia: caso.registrado_por_email === email')
  })

  it('vuelve a comprobar el traslape, excluyendo el propio id', () => {
    // Mover las fechas puede meterla encima de otro caso, y `asegurarDias` no adopta los días de otro
    // caso: sin esto esta quedaría con menos días de los que le corresponden. Sin excluir el id,
    // chocaría consigo misma.
    expect(c).toContain('choqueDeFechas(db, caso.employee_id, datos.desde, datos.hasta, id)')
  })

  it('comprueba el traslape ANTES de escribir', () => {
    const traslape = c.indexOf('choqueDeFechas(')
    const update = c.indexOf(".escribir('rrhh_incapacidades'")
    expect(update, 'no escribe el caso').toBeGreaterThan(-1)
    expect(traslape).toBeLessThan(update)
  })

  it('una reportada NO materializa días al editarse', () => {
    // Es lo que separa el aviso del hecho de planilla: si editar la materializara, el colaborador
    // podría saltarse la confirmación con sólo guardar dos veces.
    expect(c).toContain('if (!eraRegistrada)')
    const salidaTemprana = c.indexOf('if (!eraRegistrada)')
    expect(c.indexOf('asegurarDias(')).toBeGreaterThan(salidaTemprana)
  })

  it('borra los días viejos por incapacidad_id, no por rango', () => {
    expect(c).toContain(".borrarDonde('rrhh_ausencias', { incapacidad_id: id })")
  })

  it('el diagnóstico sólo se pisa si vino: undefined no borra lo que había', () => {
    expect(c).toContain('datos.diagnostico !== undefined')
  })
})

describe('las acciones de comentarios', () => {
  const fuente = readFileSync(COMENTARIOS, 'utf8')

  it('comentar NO exige permiso de escritura', () => {
    // El sentido del hilo es que pregunte la jefatura (que no tiene can_edit) y conteste el
    // colaborador (que tampoco). Exigirlo dejaría la conversación sólo entre gente de RRHH.
    const c = codigo(bloque(COMENTARIOS, 'comentarSolicitud'))
    expect(c).not.toContain('canEdit')
    expect(c).not.toContain('canCreate')
  })

  it('pero SÍ comprueba el alcance en las dos', () => {
    // Es el único control: sin él, un colaborador escribiría en el hilo de cualquier persona
    // pasando un id a la server action.
    expect(codigo(bloque(COMENTARIOS, 'comentarSolicitud'))).toContain('getSolicitud(ambito, alcance,')
    expect(codigo(bloque(COMENTARIOS, 'comentarIncapacidad'))).toContain('alcanzaA(alcance,')
  })

  it('borrar un comentario lo permite SÓLO su autor, ni siquiera RRHH', () => {
    // Un hilo donde quien administra puede borrar lo que otro escribió deja de servir como
    // registro de la conversación, que es para lo que existe.
    const c = codigo(bloque(COMENTARIOS, 'borrarComentario'))
    expect(c).toContain("fila.autor_email !== email")
    expect(c).not.toContain('canDelete')
  })

  it('borrar dos veces no es un error', () => {
    const c = codigo(bloque(COMENTARIOS, 'borrarComentario'))
    expect(c).toContain('if (!fila) return { ok: true }')
  })

  it('el texto que se guarda es el que validó validarComentario', () => {
    // `validarComentario` devuelve el texto ya recortado justo para esto: guardar el original sin
    // recortar haría que lo validado y lo guardado dejen de ser lo mismo.
    expect(codigo(fuente)).toContain('v.texto')
    expect(codigo(fuente)).not.toContain('autor_email: email, texto: texto')
  })
})
