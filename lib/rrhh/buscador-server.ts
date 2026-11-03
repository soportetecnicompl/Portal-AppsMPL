import 'server-only'
import { alcanzaAEmpresa, type Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import type { TablaConEmpresa } from '@/lib/empresas/tablas'
import { fechaEnHonduras } from '@/lib/fechas'
import { aplicarAlcance, alcanzaA, type Alcance } from './alcance'
import {
  coincide, mezclarPorFecha, pantallasQueCoinciden, pareceNumeroDeTramite, topar, TOPE_POR_GRUPO,
  type ResultadoBusqueda, type ResultadosBusqueda,
} from './buscador'
import { getDirectorio } from './directorio-server'
import {
  ESTADO_SOLICITUD_META, TIPO_AUSENCIA_META, TIPOS_AUSENCIA, metaTipoAusencia, type EstadoSolicitud,
} from './estados-solicitud'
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
 *
 * Lo que lo hace liviano es que no lee historiales enteros: del padrón visible (ya leído) se decide
 * QUÉ pedir —los ids cuyo nombre coincide, los tipos cuya etiqueta coincide, un número de trámite—
 * y cada lectura viaja con esos filtros y topada en lo que cabe en el grupo. Si nada puede
 * coincidir, no se lee nada.
 */
const COL_SOLICITUDES = 'id,employee_id,tipo,estado,desde,hasta,created_at'
const COL_INCAPACIDADES = 'id,employee_id,estado,desde,hasta,created_at'
const COL_TRAMITES = 'id,empresa_id,employee_id,tipo,estado,numero,created_at'
const LOTE_IDS = 200
/** Ninguna clase muestra más que el tope del grupo: más filas por lectura no se verían nunca. */
const POR_LECTURA = TOPE_POR_GRUPO

/** Lo que se usa de un builder de PostgREST: estructural, porque el tipo real de supabase-js es demasiado profundo. */
interface Consulta extends PromiseLike<{ data: unknown[] | null; error: { message: string } | null }> {
  eq(columna: string, valor: string): Consulta
  in(columna: string, valores: string[]): Consulta
  order(columna: string, opciones?: { ascending?: boolean }): Consulta
  range(desde: number, hasta: number): Consulta
}

// Las dos son de tenant: el filtro de empresa viaja en la consulta (`clienteConAmbito`). Lo que ve que
// pidan solo sus columnas es el test de columnas exactas de buscador-server.test.ts.
const leerTabla = (ambito: Ambito, tabla: TablaConEmpresa, columnas: string) =>
  clienteConAmbito(ambito).tabla(tabla, columnas) as unknown as Consulta
const leerSolicitudes = (ambito: Ambito) => leerTabla(ambito, 'rrhh_solicitudes', COL_SOLICITUDES)
const leerIncapacidades = (ambito: Ambito) => leerTabla(ambito, 'rrhh_incapacidades', COL_INCAPACIDADES)

type Contexto = Pick<ContextoRrhh, 'email' | 'perms' | 'alcance' | 'ambito'>
type Padron = Awaited<ReturnType<typeof leerPadronVisible>>

/**
 * Una lectura a hacer. `ids: 'padron'` es todo el padrón visible (la consulta apunta a un tipo);
 * `tipos: null`, cualquier tipo (la consulta apunta a nombres). Cada fila que devuelve ya coincide
 * por construcción; el filtro en memoria de cada grupo lo vuelve a comprobar igual.
 */
interface Pedido { ids: string[] | 'padron'; tipos: string[] | null; numero?: string }

/** Los ids del padrón cuyo nombre, junto a esta etiqueta, coincide; o todo el padrón si basta la etiqueta. */
function idsQueCoinciden(padron: Padron, consulta: string, etiqueta: string, excluir?: ReadonlySet<string>): string[] | 'padron' {
  if (coincide(etiqueta, consulta)) return 'padron'
  return [...padron]
    .filter(([id, p]) => !excluir?.has(id) && coincide(`${p.nombre} ${etiqueta}`, consulta))
    .map(([id]) => id)
}

/**
 * Qué pedir de una tabla con `tipo`: los ids cuyo nombre coincide (cualquier tipo, también uno que
 * el catálogo no conozca) y, por cada tipo del catálogo, quiénes coinciden con su etiqueta. Los tipos
 * que piden a la misma gente van en una sola lectura.
 */
function planear(padron: Padron, consulta: string, catalogo: readonly { tipo: string; etiqueta: string }[]): Pedido[] {
  const nombres = new Set([...padron].filter(([, p]) => coincide(p.nombre, consulta)).map(([id]) => id))
  const pedidos: Pedido[] = nombres.size > 0 ? [{ ids: [...nombres], tipos: null }] : []
  const porGente = new Map<string, Pedido & { tipos: string[] }>()
  for (const { tipo, etiqueta } of catalogo) {
    const ids = idsQueCoinciden(padron, consulta, etiqueta, nombres)
    if (ids !== 'padron' && ids.length === 0) continue
    const clave = ids === 'padron' ? 'padron' : ids.join('|')
    const previo = porGente.get(clave)
    if (previo) previo.tipos.push(tipo)
    else {
      const nuevo = { ids, tipos: [tipo] }
      porGente.set(clave, nuevo)
      pedidos.push(nuevo)
    }
  }
  return pedidos
}

/**
 * Hace los pedidos: por lotes de ids (un `in` con miles de uuids no cabe en la URL), cada lectura con
 * la más nueva primero y topada. `padronIds: null` es que la tabla ya va acotada por empresa en la
 * consulta y `'padron'` no necesita filtrar por id. Si falla UNA lectura, lanza: el grupo queda vacío
 * entero, nunca a medias.
 */
async function leerPedidos<T extends { id: string }>(
  pedidos: readonly Pedido[],
  padronIds: string[] | null,
  armar: (pedido: Pedido, lote: string[] | null) => Consulta,
): Promise<T[]> {
  const porId = new Map<string, T>()
  for (const pedido of pedidos) {
    const ids = pedido.ids === 'padron' ? padronIds : pedido.ids
    const lotes: (string[] | null)[] = []
    if (ids === null) lotes.push(null)
    else for (let i = 0; i < ids.length; i += LOTE_IDS) lotes.push(ids.slice(i, i + LOTE_IDS))
    for (const lote of lotes) {
      const { data, error } = await armar(pedido, lote)
        .order('created_at', { ascending: false }).order('id').range(0, POR_LECTURA - 1)
      if (error) throw new Error(error.message)
      for (const f of (data ?? []) as T[]) porId.set(f.id, f)
    }
  }
  return [...porId.values()]
}

/**
 * Una tabla de personas (solicitudes, incapacidades): ya viene acotada por empresa; acá se acota además
 * por personas con el lote de ids del padrón visible (que ya está acotado por empresa y por alcance).
 * En alcance 'propio' el padrón es solo la persona: se pide con su `eq`, que es lo mismo.
 */
function satelite(base: () => Consulta, alcance: Alcance) {
  return (pedido: Pedido, lote: string[] | null): Consulta => {
    // Sin lote no hay lectura: estas tablas nunca se piden sin acotar por personas.
    if (!lote) throw new Error('Lectura de una tabla de personas sin lote de ids')
    const q = alcance.tipo === 'propio' ? aplicarAlcance(base(), alcance, 'employee_id') : base().in('employee_id', lote)
    return pedido.tipos ? q.in('tipo', pedido.tipos) : q
  }
}

const CATALOGO_AUSENCIAS = TIPOS_AUSENCIA.map(tipo => ({ tipo, etiqueta: TIPO_AUSENCIA_META[tipo].label }))
const CATALOGO_TRAMITES = (Object.keys(TIPO_TRAMITE_META) as TipoTramite[])
  .map(tipo => ({ tipo, etiqueta: TIPO_TRAMITE_META[tipo].label }))

/** Un resultado con la fecha por la que se ordena la mezcla (no sale de este módulo). */
interface ConFecha { r: ResultadoBusqueda; fecha: string }

async function grupo<T>(nombre: string, leer: () => Promise<T[]>): Promise<T[]> {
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
    grupo('personas', async (): Promise<ResultadoBusqueda[]> => {
      if (alcance.tipo === 'propio') {
        const directorio = await getDirectorio(ambito, email)
        return directorio
          .filter(p => coincide(p.nombre, consulta))
          .map(p => ({
            grupo: 'personas' as const, clave: p.id, titulo: p.nombre, detalle: '',
            href: '/portales/rrhh/directorio',
          }))
      }
      // Como Colaboradores y el Directorio: Personas lista solo a los activos.
      return [...(await padron)]
        .filter(([, p]) => p.activo && coincide(p.nombre, consulta))
        .map(([id, p]) => ({
          grupo: 'personas' as const, clave: id, titulo: p.nombre, detalle: '',
          href: `/portales/rrhh/colaboradores/${id}`,
        }))
    }),
    grupo('solicitudes', async (): Promise<ConFecha[]> => {
      const visibles = await padron
      const href = alcance.tipo === 'propio' ? '/portales/rrhh/mis-vacaciones' : '/portales/rrhh/vacaciones'
      const filas = await leerPedidos<{
        id: string; employee_id: string; tipo: string; estado: string; desde: string; hasta: string; created_at: string
      }>(planear(visibles, consulta, CATALOGO_AUSENCIAS), [...visibles.keys()], satelite(() => leerSolicitudes(ambito), alcance))
      return filas.flatMap(s => {
        const persona = visibles.get(s.employee_id)
        if (!persona || !alcanzaA(alcance, s.employee_id)) return []
        const etiqueta = metaTipoAusencia(s.tipo).label
        if (!coincide(`${persona.nombre} ${etiqueta}`, consulta)) return []
        const estado = ESTADO_SOLICITUD_META[s.estado as EstadoSolicitud]?.label ?? s.estado
        return [{ fecha: s.created_at, r: {
          grupo: 'solicitudes' as const, clave: `solicitud-${s.id}`, titulo: `${persona.nombre} · ${etiqueta}`,
          detalle: `${estado} · ${s.desde} al ${s.hasta}`, href,
        } }]
      })
    }),
    grupo('incapacidades', async (): Promise<ConFecha[]> => {
      const visibles = await padron
      const ids = idsQueCoinciden(visibles, consulta, 'Incapacidad')
      const filas = await leerPedidos<{ id: string; employee_id: string; estado: string; desde: string; hasta: string; created_at: string }>(
        [{ ids, tipos: null }], [...visibles.keys()], satelite(() => leerIncapacidades(ambito), alcance))
      return filas.flatMap(i => {
        const persona = visibles.get(i.employee_id)
        if (!persona || !alcanzaA(alcance, i.employee_id)) return []
        if (!coincide(`${persona.nombre} Incapacidad`, consulta)) return []
        return [{ fecha: i.created_at, r: {
          grupo: 'solicitudes' as const, clave: `incapacidad-${i.id}`, titulo: `${persona.nombre} · Incapacidad`,
          detalle: `${i.estado} · ${i.desde} al ${i.hasta}`, href: '/portales/rrhh/incapacidades',
        } }]
      })
    }),
    grupo('tramites', async (): Promise<ConFecha[]> => {
      const resuelve = puedeResolverTramites(perms.role)
      // Quien no resuelve solo ve los suyos: se pide ya acotado, para que el tope no los deje fuera.
      if (!resuelve && miEmployeeId === null) return []
      const visibles = await padron
      const href = resuelve ? '/portales/rrhh/tramites' : '/portales/rrhh/mis-tramites'
      // Quien no resuelve planea solo sobre sí misma; si no está en el padrón visible, no hay nada.
      const yo = miEmployeeId === null ? undefined : visibles.get(miEmployeeId)
      const candidatos: Padron = resuelve ? visibles : new Map(yo ? [[miEmployeeId as string, yo]] : [])
      const pedidos = planear(candidatos, consulta, CATALOGO_TRAMITES)
      const numero = consulta.split(' ').find(pareceNumeroDeTramite)
      if (numero) pedidos.push({ ids: 'padron', tipos: null, numero })
      const filas = await leerPedidos<{
        id: string; empresa_id: string; employee_id: string; tipo: string; estado: string
        numero: string | null; created_at: string
      }>(pedidos, null, (pedido, lote) => {
        let q = clienteConAmbito(ambito).tabla('rrhh_tramites', COL_TRAMITES) as unknown as Consulta
        if (!resuelve) q = q.eq('employee_id', miEmployeeId as string)
        else if (lote) q = q.in('employee_id', lote)
        if (pedido.tipos) q = q.in('tipo', pedido.tipos)
        if (pedido.numero) q = q.eq('numero', pedido.numero)
        return q
      })
      return filas.flatMap(t => {
        if (!alcanzaAEmpresa(ambito, t.empresa_id)) return []
        if (!puedeVerTramite(t, { employeeId: miEmployeeId, role: perms.role })) return []
        const persona = visibles.get(t.employee_id)
        if (!persona) return []
        const etiqueta = TIPO_TRAMITE_META[t.tipo as TipoTramite]?.label ?? t.tipo
        if (!coincide(`${persona.nombre} ${etiqueta} ${t.numero ?? ''}`, consulta)) return []
        const estado = ESTADO_TRAMITE_META[t.estado as EstadoTramite]?.label ?? t.estado
        return [{ fecha: t.created_at, r: {
          grupo: 'solicitudes' as const, clave: `tramite-${t.id}`, titulo: `${persona.nombre} · ${etiqueta}`,
          detalle: `${estado} · ${t.numero ?? 's/n'} · pedido el ${fechaEnHonduras(new Date(t.created_at))}`, href,
        } }]
      })
    }),
  ])

  return {
    pantallas,
    personas: topar(personas),
    solicitudes: mezclarPorFecha([solicitudes, incapacidades, tramites], c => c.fecha, c => c.r.clave).map(c => c.r),
  }
}
