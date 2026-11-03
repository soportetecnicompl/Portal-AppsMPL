'use server'
import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { motivoSinEmpresaActiva } from '@/lib/empresas/ambito'
import { empresaDelColaborador } from '@/lib/rrhh/empresa-del-colaborador'
import { miColaboradorId, requireRrhhPerms, type ContextoRrhh } from '@/lib/rrhh/guard'
import { notificar } from '@/lib/rrhh/notificaciones-server'
import { getDisponible } from '@/lib/rrhh/saldo-server'
import { falloDelGuard } from '../tramites/guard-tramites'
import { TIPOS_GUIADOS, type TipoGuiado } from './etapas'
import { leerSolicitudGuiada } from './esquemas'
import { hoyYMañana } from './horas'
import { leerMaxHorasDiligencia, prepararSolicitudGuiada, tieneJefeVigente } from './guiadas-server'
import { escribirAusenciasPorHoras } from './ausencias-server'
import { sincronizarEventos } from './eventos-server'

/**
 * Vacaciones y permisos guiados: crear la solicitud y leer lo que el formulario necesita.
 *
 * ── La persona es SIEMPRE la de la sesión ──
 * `miColaboradorId(email)`, nunca un parámetro: el esquema es estricto y una entrada con
 * `employeeId`, sueldo, estado o flujo se rechaza entera. Una Server Action es un endpoint público,
 * la llame o no la pantalla.
 *
 * ── La empresa ──
 * La solicitud (y la ausencia de una salida) es de la empresa de LA FICHA de la persona, leída por el
 * ámbito: si su ficha no es de la empresa activa, no se crea. Crear escribe, así que en el consolidado
 * se rechaza con `motivoSinEmpresaActiva` antes de leer nada; `opcionesGuiadas` solo lee y sigue ahí.
 *
 * ── Lo que no sale ──
 * Ni el mensaje de la base al cliente ni a la consola; ni el motivo ni el destino en los avisos.
 *
 * Este archivo solo exporta acciones async.
 */

const RUTA = '/portales/rrhh'
const SIN_PERMISO = 'Tu rol no puede pedir vacaciones ni permisos'
const SIN_FICHA = 'Tu usuario no está vinculado a un colaborador del padrón'
const FICHA_OTRA_EMPRESA =
  'Tu ficha no es de la empresa que estás viendo: elígela en la franja de arriba e inténtalo de nuevo.'

type Fallo = { ok: false; error: string }

/**
 * El guard y la persona de la sesión. Con `escribe`, rechaza el consolidado ANTES de leer la ficha:
 * lo único que se lee antes es el guard mismo.
 */
async function exigirPersona(
  escribe: boolean,
): Promise<{ ok: true; ctx: ContextoRrhh; employeeId: string } | Fallo> {
  let ctx: ContextoRrhh
  try {
    ctx = await requireRrhhPerms()
  } catch (e) {
    return falloDelGuard(e, SIN_PERMISO)
  }
  if (!ctx.perms.canCreate) return { ok: false, error: SIN_PERMISO }
  if (escribe) {
    const sinEmpresa = motivoSinEmpresaActiva(ctx.ambito)
    if (sinEmpresa) return { ok: false, error: sinEmpresa }
  }
  const employeeId = await miColaboradorId(ctx.email)
  if (!employeeId) return { ok: false, error: SIN_FICHA }
  return { ok: true, ctx, employeeId }
}

export async function crearSolicitudGuiada(
  entrada: unknown,
): Promise<{ ok: true; id: string; estado: 'pendiente' | 'registrada' } | Fallo> {
  const g = await exigirPersona(true)
  if (!g.ok) return g
  const leida = leerSolicitudGuiada(entrada)
  if (!leida.ok) return leida
  const datos = leida.datos

  // La empresa es la de la ficha, leída POR el ámbito: una ficha de otra empresa no alcanza.
  const db = clienteConAmbito(g.ctx.ambito)
  const colaborador = await empresaDelColaborador(db, g.employeeId)
  if (!colaborador.ok) return { ok: false, error: FICHA_OTRA_EMPRESA }

  const preparada = await prepararSolicitudGuiada(
    datos,
    { employeeId: g.employeeId, ambito: g.ctx.ambito, alcance: g.ctx.alcance },
    new Date(),
  )
  if (!preparada.ok) return preparada

  // La empresa la pone el ámbito, no la fila: `insertar` pisa cualquier `empresa_id` que viniera.
  const { data, error } = await db.insertar('rrhh_solicitudes', {
    employee_id: g.employeeId,
    solicitante_email: g.ctx.email,
    flujo: 2,
    ...preparada.fila,
  })
  const id = (data[0] as { id: string } | undefined)?.id
  if (error || !id) {
    console.error('[permisos-guiados] no se pudo crear la solicitud')
    return { ok: false, error: 'No se pudo crear la solicitud. Inténtalo de nuevo.' }
  }
  const fila = preparada.fila as { desde: string; hasta: string }

  // La salida nace `registrada`, sin aprobación: su ausencia se escribe ya. Si no se puede, la
  // solicitud se borra (por id) para no dejar una salida registrada que la planilla no ve; sin aviso.
  if (datos.tipo === 'salida_trabajo') {
    const escrita = await escribirAusenciasPorHoras({
      ambito: g.ctx.ambito, empresaId: colaborador.empresaId,
      solicitudId: id, employeeId: g.employeeId, tipo: datos.tipo, fecha: fila.desde,
      horaDesde: datos.horaDesde, horaHasta: datos.horaHasta, registradoPorEmail: g.ctx.email,
    })
    if (!escrita) {
      const errorBorrado = await db.borrar('rrhh_solicitudes', id, 'La solicitud')
      console.error(
        '[permisos-guiados] la ausencia de una salida no se escribió',
        errorBorrado ? 'y la solicitud no se pudo revertir' : 'y la solicitud se revirtió',
      )
      return { ok: false, error: 'No se pudo registrar la salida. Inténtalo de nuevo.' }
    }
    // Registrada al instante: va a Google Calendar después de responder (nunca lanza ni se espera).
    after(() => sincronizarEventos(id))
  }

  // Después de responder y sin texto libre: ni el motivo ni el destino. `notificar` nunca lanza.
  after(() => notificar({
    aviso: datos.tipo === 'salida_trabajo'
      ? { tipo: 'salida_registrada', dia: fila.desde }
      : { tipo: 'solicitud_nueva', tipoAusencia: datos.tipo, desde: fila.desde, hasta: fila.hasta },
    referenciaId: id,
    sujetoEmployeeId: g.employeeId,
    actorEmail: g.ctx.email,
    ambito: g.ctx.ambito,
  }))
  revalidatePath(RUTA, 'layout')
  return { ok: true, id, estado: preparada.estado }
}

export type OpcionesGuiadas = {
  ok: true
  saldo: number
  tiposDisponibles: TipoGuiado[]
  maxHorasDiligencia: number
  hoy: string
  manana: string
  tieneJefe: boolean
}

export async function opcionesGuiadas(): Promise<OpcionesGuiadas | Fallo> {
  const g = await exigirPersona(false)
  if (!g.ok) return g

  const { hoy, manana } = hoyYMañana(new Date())
  const sinOpciones: Fallo = { ok: false, error: 'No se pudieron cargar las opciones. Inténtalo de nuevo.' }
  let leido: [number, number | null, boolean]
  try {
    leido = await Promise.all([
      getDisponible(g.ctx.ambito, g.ctx.alcance, g.employeeId, hoy),
      leerMaxHorasDiligencia(),
      tieneJefeVigente(g.employeeId, g.ctx.email),
    ])
  } catch {
    // Sin el texto de la excepción: puede traer el mensaje de la base.
    console.error('[permisos-guiados] no se pudieron leer las opciones')
    return sinOpciones
  }
  const [saldo, maxHoras, tieneJefe] = leido
  if (maxHoras === null) return sinOpciones

  return {
    ok: true,
    saldo,
    tiposDisponibles: [...TIPOS_GUIADOS],
    maxHorasDiligencia: maxHoras,
    hoy,
    manana,
    tieneJefe,
  }
}
