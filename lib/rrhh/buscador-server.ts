import 'server-only'
import { alcanzaAEmpresa } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { getSupabase } from '@/lib/supabase/server'
import { fechaEnHonduras } from '@/lib/fechas'
import { aplicarAlcance, alcanzaA } from './alcance'
import {
  coincide, pantallasQueCoinciden, topar,
  type ResultadoBusqueda, type ResultadosBusqueda,
} from './buscador'
import { getDirectorio } from './directorio-server'
import { ESTADO_SOLICITUD_META, metaTipoAusencia, type EstadoSolicitud } from './estados-solicitud'
import type { ContextoRrhh } from './guard'
import { menuDeAlcance, opcionesDeRol } from './menu'
import { leerPadronVisible } from './padron-visible-server'
import { puedeResolverTramites } from './permissions'
import { puedeVerTramite } from './tramites/estados'
import { ESTADO_TRAMITE_META, TIPO_TRAMITE_META, type EstadoTramite, type TipoTramite } from './tramites/tipos'

/**
 * El buscador de RRHH. Lo que lo hace seguro es lo que NO lee: cada lista de columnas de abajo es
 * explícita y no incluye sueldo, diagnóstico, motivo, resolución ni texto libre alguno. Y lo que
 * devuelve pasa por dos puertas —ámbito de empresa y alcance de personas— en la consulta y otra vez
 * en memoria. Un grupo que falla se devuelve vacío y se registra: no tumba a los demás.
 */
const COL_SOLICITUDES = 'id,employee_id,tipo,estado,desde,hasta'
const COL_INCAPACIDADES = 'id,employee_id,estado,desde,hasta'
const COL_TRAMITES = 'id,empresa_id,employee_id,tipo,estado,numero,created_at'
const TOPE_LECTURA = 1000

/** Lo que se usa de un builder de PostgREST: estructural, porque el tipo real de supabase-js es demasiado profundo. */
interface Consulta extends PromiseLike<{ data: unknown[] | null; error: { message: string } | null }> {
  eq(columna: string, valor: string): Consulta
  in(columna: string, valores: string[]): Consulta
  order(columna: string, opciones?: { ascending?: boolean }): Consulta
  limit(n: number): Consulta
}
function leerSatelite(tabla: string, columnas: string): Consulta {
  return (getSupabase() as unknown as { from(t: string): { select(c: string): Consulta } }).from(tabla).select(columnas)
}

type Contexto = Pick<ContextoRrhh, 'email' | 'perms' | 'alcance' | 'ambito'>
type Padron = Map<string, { nombre: string; empresaId: string }>

async function grupo(nombre: string, leer: () => Promise<ResultadoBusqueda[]>): Promise<ResultadoBusqueda[]> {
  try {
    return await leer()
  } catch (e) {
    console.error(`[buscador] falló el grupo ${nombre}`, e)
    return []
  }
}

export async function buscarEnRrhh(
  ctx: Contexto,
  miEmployeeId: string | null,
  consulta: string,
): Promise<ResultadosBusqueda> {
  const { alcance, ambito, perms, email } = ctx

  const pantallas = pantallasQueCoinciden(menuDeAlcance(alcance.tipo, opcionesDeRol(perms.role)), consulta)

  // El padrón lo piden las personas (salvo en alcance propio) y las tres clases de solicitudes: se
  // lee una vez y, si falla, falla para todas ellas sin tumbar las pantallas.
  const padron: Promise<Padron> = leerPadronVisible(ambito, alcance)
  padron.catch(() => {})

  const [personas, solicitudes, incapacidades, tramites] = await Promise.all([
    grupo('personas', async () => {
      if (alcance.tipo === 'propio') {
        const directorio = await getDirectorio(ambito, email)
        return directorio
          .filter(p => coincide(p.nombre, consulta))
          .map(p => ({
            grupo: 'personas' as const, clave: p.id, titulo: p.nombre, detalle: '',
            href: '/portales/rrhh/directorio',
          }))
      }
      return [...(await padron)]
        .filter(([, p]) => coincide(p.nombre, consulta))
        .map(([id, p]) => ({
          grupo: 'personas' as const, clave: id, titulo: p.nombre, detalle: '',
          href: `/portales/rrhh/colaboradores/${id}`,
        }))
    }),
    grupo('solicitudes', async () => {
      const { data, error } = await aplicarAlcance(
        leerSatelite('rrhh_solicitudes', COL_SOLICITUDES), alcance, 'employee_id',
      ).order('created_at', { ascending: false }).limit(TOPE_LECTURA)
      if (error) throw new Error(error.message)
      const visibles = await padron
      const href = alcance.tipo === 'propio' ? '/portales/rrhh/mis-vacaciones' : '/portales/rrhh/vacaciones'
      const filas = (data ?? []) as { id: string; employee_id: string; tipo: string; estado: string; desde: string; hasta: string }[]
      return filas.flatMap(s => {
        const persona = visibles.get(s.employee_id)
        if (!persona || !alcanzaA(alcance, s.employee_id)) return []
        const etiqueta = metaTipoAusencia(s.tipo).label
        if (!coincide(`${persona.nombre} ${etiqueta}`, consulta)) return []
        const estado = ESTADO_SOLICITUD_META[s.estado as EstadoSolicitud]?.label ?? s.estado
        return [{
          grupo: 'solicitudes' as const, clave: `solicitud-${s.id}`, titulo: `${persona.nombre} · ${etiqueta}`,
          detalle: `${estado} · ${s.desde} al ${s.hasta}`, href,
        }]
      })
    }),
    grupo('incapacidades', async () => {
      const { data, error } = await aplicarAlcance(
        leerSatelite('rrhh_incapacidades', COL_INCAPACIDADES), alcance, 'employee_id',
      ).order('created_at', { ascending: false }).limit(TOPE_LECTURA)
      if (error) throw new Error(error.message)
      const visibles = await padron
      const filas = (data ?? []) as { id: string; employee_id: string; estado: string; desde: string; hasta: string }[]
      return filas.flatMap(i => {
        const persona = visibles.get(i.employee_id)
        if (!persona || !alcanzaA(alcance, i.employee_id)) return []
        if (!coincide(`${persona.nombre} Incapacidad`, consulta)) return []
        return [{
          grupo: 'solicitudes' as const, clave: `incapacidad-${i.id}`, titulo: `${persona.nombre} · Incapacidad`,
          detalle: `${i.estado} · ${i.desde} al ${i.hasta}`, href: '/portales/rrhh/incapacidades',
        }]
      })
    }),
    grupo('tramites', async () => {
      const { data, error } = await clienteConAmbito(ambito).tabla('rrhh_tramites', COL_TRAMITES)
        .order('created_at', { ascending: false }).limit(TOPE_LECTURA)
      if (error) throw new Error(error.message)
      const visibles = await padron
      const href = puedeResolverTramites(perms.role) ? '/portales/rrhh/tramites' : '/portales/rrhh/mis-tramites'
      const filas = (data ?? []) as {
        id: string; empresa_id: string; employee_id: string; tipo: string; estado: string
        numero: string | null; created_at: string
      }[]
      return filas.flatMap(t => {
        if (!alcanzaAEmpresa(ambito, t.empresa_id)) return []
        if (!puedeVerTramite(t, { employeeId: miEmployeeId, role: perms.role })) return []
        const persona = visibles.get(t.employee_id)
        if (!persona) return []
        const etiqueta = TIPO_TRAMITE_META[t.tipo as TipoTramite]?.label ?? t.tipo
        if (!coincide(`${persona.nombre} ${etiqueta} ${t.numero ?? ''}`, consulta)) return []
        const estado = ESTADO_TRAMITE_META[t.estado as EstadoTramite]?.label ?? t.estado
        return [{
          grupo: 'solicitudes' as const, clave: `tramite-${t.id}`, titulo: `${persona.nombre} · ${etiqueta}`,
          detalle: `${estado} · ${t.numero ?? 's/n'} · pedido el ${fechaEnHonduras(new Date(t.created_at))}`, href,
        }]
      })
    }),
  ])

  return {
    pantallas,
    personas: topar(personas),
    solicitudes: topar([...solicitudes, ...incapacidades, ...tramites]),
  }
}
