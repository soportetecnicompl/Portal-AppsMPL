'use server'
import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { fechaEnHonduras } from '@/lib/fechas'
import { motivoSinEmpresaActiva } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { alcanzaA, normalizarEmail } from './alcance'
import {
  errorDeDias, errorDeTexto, estadoInicial, puedeRegistrarCreditos, puedeResolverCreditos, puedeResolverEste,
  validarCredito, type Credito, type DatosCredito,
} from './creditos'
import { getCredito } from './creditos-server'
import { miColaboradorId, requireRrhhPerms, type ContextoRrhh } from './guard'
import { notificar } from './notificaciones-server'
import { getSaldo } from './saldo-server'

/**
 * Las escrituras de los días por compensación. Cada una llama al guard antes de tocar la base, y las
 * reglas de quién puede qué son las de `creditos.ts`.
 *
 * El cambio de estado va condicionado al estado que se leyó (`escribir(…, { estado })`): si dos personas
 * resuelven a la vez, la segunda no toca ninguna fila y recibe un error en vez de pisar a la primera.
 */

type Resultado<T = unknown> = ({ ok: true } & T) | { ok: false; error: string }

const TABLA = 'rrhh_creditos_vacaciones'

function mensajeDe(e: unknown, respaldo: string): string {
  return e instanceof Error ? e.message : respaldo
}

/** El correo de la persona, para avisarle. Sin correo no hay aviso, y no es un error. */
async function correoDe(ctx: ContextoRrhh, employeeId: string): Promise<string> {
  const { data } = await clienteConAmbito(ctx.ambito).tabla('employees', 'email').eq('id', employeeId).maybeSingle()
  return normalizarEmail((data as { email: string | null } | null)?.email ?? '')
}

/** Avisa a quien la pidió y a la persona, una vez a cada quien. `notificar` nunca lanza. */
function avisarResolucion(
  ctx: ContextoRrhh,
  c: Pick<Credito, 'id' | 'employee_id' | 'solicitado_por_email'>,
  resultado: 'aprobada' | 'rechazada',
  dias: number,
) {
  after(async () => {
    const comun = { referenciaId: c.id, sujetoEmployeeId: c.employee_id, actorEmail: ctx.email, ambito: ctx.ambito }
    const solicitante = normalizarEmail(c.solicitado_por_email)
    const persona = await correoDe(ctx, c.employee_id).catch(() => '')
    if (solicitante && solicitante !== persona) {
      await notificar({ ...comun, aviso: { tipo: 'credito_resuelto', resultado, dias }, solicitanteEmail: solicitante })
    }
    if (persona) {
      await notificar({ ...comun, aviso: { tipo: 'credito_propio', resultado, dias }, solicitanteEmail: persona })
    }
  })
}

/** Agregar (RRHH, para otra persona) o pedir (jefatura, o RRHH para sí). El estado lo decide `estadoInicial`. */
export async function registrarCredito(
  datos: DatosCredito,
): Promise<Resultado<{ estado: 'aprobada' | 'pendiente' }>> {
  const ctx = await requireRrhhPerms()
  const { email, perms, alcance, ambito } = ctx
  if (!puedeRegistrarCreditos(perms.role)) return { ok: false, error: 'No tenés permiso para registrar días por compensación' }
  if (!datos.employeeId) return { ok: false, error: 'Elegí a la persona' }
  if (!alcanzaA(alcance, datos.employeeId)) return { ok: false, error: 'Esa persona está fuera de tu alcance' }
  const sinEmpresa = motivoSinEmpresaActiva(ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }

  const db = clienteConAmbito(ambito)
  const { data, error } = await db.tabla('employees', 'empresa_id,status,start_date').eq('id', datos.employeeId).maybeSingle()
  if (error) return { ok: false, error: error.message }
  const emp = data as { empresa_id: string | null; status: string; start_date: string | null } | null
  if (!emp?.empresa_id) return { ok: false, error: 'Esa persona no existe o está fuera de tu ámbito' }
  if (emp.status !== 'active') return { ok: false, error: 'Esa persona está inactiva: no se le agregan días' }

  const invalido = validarCredito(datos, fechaEnHonduras(), emp.start_date)
  if (invalido) return { ok: false, error: invalido }

  const estado = estadoInicial(perms.role, await miColaboradorId(email), datos.employeeId)
  const alta = await db.insertarEnEmpresa(TABLA, emp.empresa_id, {
    employee_id: datos.employeeId,
    fecha: datos.fecha,
    horas: datos.horas,
    dias_solicitados: datos.dias,
    dias: datos.dias,
    motivo: datos.motivo.trim(),
    estado,
    solicitado_por_email: normalizarEmail(email),
    ...(estado === 'aprobada'
      ? { resuelto_por_email: normalizarEmail(email), resuelto_el: new Date().toISOString() }
      : {}),
  })
  if (alta.codigo === '23505') {
    return { ok: false, error: `Ya hay un registro pendiente o aprobado por el ${datos.fecha} para esa persona` }
  }
  const id = (alta.data[0] as { id?: string } | undefined)?.id
  if (alta.error || !id) return { ok: false, error: alta.error ?? 'No se pudo guardar el registro' }

  if (estado === 'aprobada') {
    avisarResolucion(ctx, { id, employee_id: datos.employeeId, solicitado_por_email: email }, 'aprobada', datos.dias)
  } else {
    after(() => notificar({
      aviso: { tipo: 'credito_nuevo', dias: datos.dias, fecha: datos.fecha },
      referenciaId: id, sujetoEmployeeId: datos.employeeId, actorEmail: email, ambito,
    }))
  }
  revalidatePath('/portales/rrhh', 'layout')
  return { ok: true, estado }
}

/** El registro, ya comprobado: permiso, empresa activa, alcance y que no sea propio. */
async function paraResolver(id: string): Promise<Resultado<{ ctx: ContextoRrhh; credito: Credito }>> {
  const ctx = await requireRrhhPerms()
  if (!puedeResolverCreditos(ctx.perms.role)) return { ok: false, error: 'Solo la administración de Recursos Humanos puede resolverlo' }
  const sinEmpresa = motivoSinEmpresaActiva(ctx.ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }
  let credito: Credito | null
  try {
    credito = await getCredito(ctx.ambito, id)
  } catch (e) {
    return { ok: false, error: mensajeDe(e, 'No se pudo leer el registro') }
  }
  if (!credito || !alcanzaA(ctx.alcance, credito.employee_id)) return { ok: false, error: 'Ese registro no existe' }
  if (!puedeResolverEste(ctx.perms.role, await miColaboradorId(ctx.email), credito.employee_id)) {
    return { ok: false, error: 'Son tus propios días: los resuelve otra persona de la administración de Recursos Humanos' }
  }
  return { ok: true, ctx, credito }
}

/** Aprueba, ajustando los días si hace falta. Desde ahí cuentan en el saldo. */
export async function aprobarCredito(id: string, dias: number): Promise<Resultado> {
  const p = await paraResolver(id)
  if (!p.ok) return p
  if (p.credito.estado !== 'pendiente') return { ok: false, error: 'Ya se había resuelto' }
  const invalido = errorDeDias(dias)
  if (invalido) return { ok: false, error: invalido }

  const error = await clienteConAmbito(p.ctx.ambito).escribir(TABLA, id, {
    estado: 'aprobada', dias, resuelto_por_email: normalizarEmail(p.ctx.email), resuelto_el: new Date().toISOString(),
  }, 'La solicitud', { estado: 'pendiente' })
  if (error) return { ok: false, error }
  avisarResolucion(p.ctx, p.credito, 'aprobada', dias)
  revalidatePath('/portales/rrhh', 'layout')
  return { ok: true }
}

export async function rechazarCredito(id: string, motivo: string): Promise<Resultado> {
  const p = await paraResolver(id)
  if (!p.ok) return p
  if (p.credito.estado !== 'pendiente') return { ok: false, error: 'Ya se había resuelto' }
  const invalido = errorDeTexto(motivo, 'Escribí por qué se rechaza')
  if (invalido) return { ok: false, error: invalido }

  const error = await clienteConAmbito(p.ctx.ambito).escribir(TABLA, id, {
    estado: 'rechazada', resolucion: motivo.trim(),
    resuelto_por_email: normalizarEmail(p.ctx.email), resuelto_el: new Date().toISOString(),
  }, 'La solicitud', { estado: 'pendiente' })
  if (error) return { ok: false, error }
  avisarResolucion(p.ctx, p.credito, 'rechazada', p.credito.dias)
  revalidatePath('/portales/rrhh', 'layout')
  return { ok: true }
}

/**
 * Anula uno aprobado. Si la persona ya gastó esos días no se puede: quedaría con días tomados de más
 * por una corrección ajena. Se compara contra el saldo recalculado sin él, con el mismo motor.
 */
export async function anularCredito(id: string, motivo: string): Promise<Resultado> {
  const p = await paraResolver(id)
  if (!p.ok) return p
  const { ctx, credito } = p
  if (credito.estado !== 'aprobada') return { ok: false, error: 'Solo se anula uno aprobado' }
  const invalido = errorDeTexto(motivo, 'Escribí por qué se anula')
  if (invalido) return { ok: false, error: invalido }

  try {
    const hoy = fechaEnHonduras()
    const [con, sin] = await Promise.all([
      getSaldo(ctx.ambito, ctx.alcance, credito.employee_id, hoy),
      getSaldo(ctx.ambito, ctx.alcance, credito.employee_id, hoy, { sinCredito: id }),
    ])
    if (!con || !sin) return { ok: false, error: 'No se pudo calcular el saldo de la persona' }
    if (sin.saldo.excedido > con.saldo.excedido) {
      return {
        ok: false,
        error: 'La persona ya usó esos días: anularlos la dejaría con días tomados de más. Primero hay ' +
          'que cancelar o modificar las vacaciones que los usaron.',
      }
    }
  } catch (e) {
    return { ok: false, error: mensajeDe(e, 'No se pudo calcular el saldo de la persona') }
  }

  const error = await clienteConAmbito(ctx.ambito).escribir(TABLA, id, {
    estado: 'anulada', motivo_anulacion: motivo.trim(),
    anulado_por_email: normalizarEmail(ctx.email), anulado_el: new Date().toISOString(),
  }, 'El registro', { estado: 'aprobada' })
  if (error) return { ok: false, error }
  revalidatePath('/portales/rrhh', 'layout')
  return { ok: true }
}
