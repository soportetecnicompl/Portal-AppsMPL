'use server'
import { fechaEnHonduras } from '@/lib/fechas'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { miColaboradorId, requireRrhhPerms } from './guard'
import { listoParaEnviar, puedeFirmar, resolverPlantilla } from './contrato-documento'
import {
  getDatosDelContrato, getPlantillaActiva, hashDeContrato,
} from './contratos-documento-server'
import { clienteConAmbito } from '@/lib/empresas/cliente'

/**
 * Generar el contrato y firmarlo.
 *
 * ── Dos permisos muy distintos ──
 * GENERAR es un acto del patrono: exige `canEdit` y `canSeeCompensation` —el texto lleva el
 * salario— más el alcance. FIRMAR es un acto de la persona: no lo habilita ningún permiso, lo
 * habilita SER quien figura en el contrato. Es la misma decisión que en `firmarEvaluacion`: si un
 * permiso pudiera firmar por alguien, "firmado" sería un campo que el jefe se pone a sí mismo.
 *
 * ── La firma del patrono es la emisión ──
 * No hay una segunda firma para MPL. Generar y enviar el contrato ES el acto de la empresa, y
 * queda con el correo de quien lo hizo en `enviado_por_email`. Agregar un botón "firmar como
 * empresa" sugeriría una ceremonia que el portal no puede sostener: quien lo apretara sería quien
 * tuviera la sesión abierta, exactamente igual que ahora, pero con la apariencia de algo más.
 */

const RUTA = '/portales/rrhh'
const revalidar = () => revalidatePath(RUTA, 'layout')

type Resultado<T = unknown> = ({ ok: true } & T) | { ok: false; error: string }

/**
 * Genera —o regenera— el documento de un contrato y lo deja listo para firmar.
 *
 * Es idempotente sobre un contrato NO firmado: volver a llamarla reemplaza el texto con el de la
 * plantilla y los datos de hoy. Es lo que permite corregir una identidad mal cargada y rehacer el
 * documento sin acumular versiones sueltas que nadie sabría cuál es la buena.
 *
 * Sobre uno FIRMADO se niega. El trigger de la base dice lo mismo, y la redundancia es a propósito:
 * acá se puede explicar por qué, allá se protege también a quien escriba desde el SQL Editor.
 */
export async function generarContratoDocumento(contratoId: string): Promise<Resultado> {
  const { email, perms, alcance, ambito } = await requireRrhhPerms()

  if (!perms.canEdit) return { ok: false, error: 'No tenés permiso para generar contratos' }
  if (!perms.canSeeCompensation) {
    return {
      ok: false,
      error: 'El contrato lleva el salario, así que generarlo necesita permiso de compensación',
    }
  }

  const hoy = fechaEnHonduras()
  const [contexto, plantilla] = await Promise.all([
    // El alcance y el ámbito se comprueban adentro, contra el dueño del contrato.
    getDatosDelContrato(ambito, alcance, contratoId, hoy),
    getPlantillaActiva(),
  ])
  if (!contexto) return { ok: false, error: 'Ese contrato no existe o está fuera de tu alcance' }

  if (!plantilla || plantilla.cuerpo.trim() === '') {
    return {
      ok: false,
      error: 'Todavía no hay una plantilla de contrato cargada. Se carga en Catálogos, pegando el ' +
        'texto que MPL ya tenga aprobado y marcando los datos variables con {{marcadores}}.',
    }
  }

  const resolucion = resolverPlantilla(plantilla.cuerpo, contexto.datos)

  // Acá es donde la regla del módulo puro se vuelve una barrera: un contrato con un dato sin
  // resolver NO se envía a firmar. La vista previa ya mostró cuál falta.
  if (!listoParaEnviar(resolucion)) {
    const problemas = [
      resolucion.faltantes.length > 0 ? `faltan datos: ${resolucion.faltantes.join(', ')}` : '',
      resolucion.desconocidos.length > 0
        ? `la plantilla usa marcadores que no existen: ${resolucion.desconocidos.join(', ')}`
        : '',
    ].filter(Boolean).join('; ')
    return { ok: false, error: `El contrato no se puede generar porque ${problemas}.` }
  }

  const sb = getSupabase()

  const { data: existente } = await sb
    .from('rrhh_contratos_documento')
    .select('id,estado')
    .eq('contrato_id', contratoId)
    .maybeSingle()

  const previo = existente as { id: string; estado: string } | null
  if (previo?.estado === 'firmado') {
    return {
      ok: false,
      error: 'Este contrato ya está firmado: su texto no se puede cambiar. Si los términos ' +
        'cambiaron, lo que corresponde es abrir un contrato nuevo.',
    }
  }

  const fila = {
    contrato_id: contratoId,
    plantilla_id: plantilla.id,
    cuerpo: resolucion.cuerpo,
    hash: hashDeContrato(resolucion.cuerpo),
    estado: 'enviado' as const,
    enviado_el: new Date().toISOString(),
    enviado_por_email: email,
  }

  const { error } = previo
    ? await sb.from('rrhh_contratos_documento').update(fila).eq('id', previo.id)
    : await sb.from('rrhh_contratos_documento').insert(fila)

  if (error) return { ok: false, error: `No se pudo generar el contrato: ${error.message}` }

  revalidar()
  return { ok: true }
}

/**
 * Firma el contrato. Sólo la persona que figura en él.
 *
 * ── Por qué no mira ningún permiso ──
 * Un colaborador tiene alcance 'propio', así que `alcanzaA` bastaría para su propio contrato — pero
 * RRHH tiene alcance 'todos' y le alcanzaría el de cualquiera. Lo que decide acá es la IDENTIDAD:
 * el correo de la sesión resuelto contra el padrón, comparado con el dueño del contrato. Un
 * administrador no puede firmar por nadie, y eso es lo único que hace que la firma valga algo.
 *
 * El nombre tecleado se valida con `puedeFirmar`, la misma función pura que usa la pantalla.
 */
export async function firmarContrato(
  contratoId: string,
  nombreTecleado: string,
): Promise<Resultado> {
  const { email, ambito } = await requireRrhhPerms()

  const sb = getSupabase()
  const { data: doc, error: errorDoc } = await sb
    .from('rrhh_contratos_documento')
    .select('id,contrato_id,estado')
    .eq('contrato_id', contratoId)
    .maybeSingle()

  if (errorDoc) return { ok: false, error: `No se pudo leer el contrato: ${errorDoc.message}` }
  const documento = doc as { id: string; estado: 'enviado' | 'firmado' } | null
  if (!documento) return { ok: false, error: 'Ese contrato todavía no tiene documento generado' }

  const { data: c } = await sb
    .from('rrhh_contratos').select('employee_id').eq('id', contratoId).maybeSingle()
  const dueno = (c as { employee_id: string } | null)?.employee_id
  if (!dueno) return { ok: false, error: 'Ese contrato no existe' }

  const db = clienteConAmbito(ambito)
  const { data: emp } = await db.tabla('employees', 'first_name,last_name').eq('id', dueno).maybeSingle()
  const persona = emp as { first_name: string; last_name: string } | null
  if (!persona) return { ok: false, error: 'El colaborador del contrato no está en el padrón' }

  const mio = await miColaboradorId(email)

  const decision = puedeFirmar({
    estado: documento.estado,
    esElTitular: mio !== null && mio === dueno,
    nombreDelContrato: `${persona.first_name} ${persona.last_name}`.trim(),
    nombreTecleado,
  })
  if (!decision.ok) return { ok: false, error: decision.explicacion }

  // `.eq('estado', 'enviado')` además de la comprobación de arriba: entre leer y escribir alguien
  // pudo firmarlo, y sin esto la segunda firma pisaría la fecha de la primera.
  const { data: firmado, error } = await sb
    .from('rrhh_contratos_documento')
    .update({
      estado: 'firmado',
      firmado_el: new Date().toISOString(),
      firmado_por_email: email,
      nombre_firmante: nombreTecleado.trim(),
    })
    .eq('id', documento.id)
    .eq('estado', 'enviado')
    .select('id')
    .maybeSingle()

  if (error) return { ok: false, error: `No se pudo firmar: ${error.message}` }
  if (!firmado) return { ok: false, error: 'El contrato ya había sido firmado' }

  revalidar()
  return { ok: true }
}

/**
 * Guarda el texto de la plantilla.
 *
 * `canEdit` **y** alcance 'todos', el mismo par que las políticas y los catálogos: la plantilla no
 * es de nadie en particular, es el contrato que va a firmar todo el mundo.
 *
 * No valida los marcadores acá: `resolverPlantilla` ya reporta los desconocidos y
 * `generarContratoDocumento` se niega a enviar un contrato que los tenga. Rechazar al GUARDAR
 * impediría dejar el texto a medio escribir, que es como se escribe un texto largo.
 */
export async function guardarPlantillaContrato(
  plantillaId: string,
  cuerpo: string,
): Promise<Resultado> {
  const { email, perms, alcance } = await requireRrhhPerms()

  if (!perms.canEdit || alcance.tipo !== 'todos') {
    return { ok: false, error: 'No tenés permiso para editar la plantilla del contrato' }
  }

  const { data, error } = await getSupabase()
    .from('rrhh_plantillas_contrato')
    .update({ cuerpo, actualizado_por_email: email })
    .eq('id', plantillaId)
    .select('id')
    .maybeSingle()

  if (error) return { ok: false, error: error.message }
  if (!data) return { ok: false, error: 'Esa plantilla no existe' }

  revalidar()
  return { ok: true }
}
