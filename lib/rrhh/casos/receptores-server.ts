import 'server-only'
import { z } from 'zod'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { alcanzaAEmpresa, type Ambito } from '@/lib/empresas/ambito'
import { requireSuperAdmin } from '@/lib/portal-admin/guard'
import { getPortalUserByEmail } from '@/lib/portal-admin/queries'
import { normalizarEmail } from '@/lib/rrhh/alcance'
import { correosConAccesoARrhh, filasDe } from './casos-server'

/**
 * La lista de receptores de casos por empresa (Ruling 5), para la pantalla del super admin y sus
 * acciones (receptores-actions.ts).
 *
 * ── Lo que esta lista NO da ──
 * Editarla no da visibilidad de ningún caso: quién ve qué lo sigue decidiendo `relacionCon`, y el
 * super admin sin fila explícita no es receptor, ni designado, ni respaldo. Aquí solo hay personas,
 * nunca un dato de casos.
 *
 * ── Vigente ──
 * Un receptor cuenta si tiene ficha ACTIVA en la empresa de la fila y usuario del portal activo con
 * acceso a RRHH: la misma regla que `getReceptoresPorEmpresa` (casos-server.ts). Quien deja de
 * cumplirla sigue en la lista, marcado, para que el super admin lo quite o lo deje.
 *
 * ── Solo el super admin ──
 * `getReceptores` y `getCandidatosReceptor` llaman a `requireSuperAdmin()` antes de leer: si la
 * pantalla que las llama se equivoca, fallan cerrado (lanzan) en vez de mostrar la lista.
 *
 * `employees` y `rrhh_caso_receptores` se leen solo con `clienteConAmbito` y cada fila se vuelve a
 * comprobar con `alcanzaAEmpresa`. Toda lectura que falla lanza (vacío ≠ falló).
 */

export interface ReceptorVisible { id: string; empresaId: string; employeeId: string; nombre: string; vigente: boolean }

/** La ficha que se va a agregar como receptora: su empresa es la de la ficha. */
export interface FichaReceptora { employeeId: string; email: string; empresaId: string; habilitada: boolean }

const SIN_FICHA = 'Persona que ya no está en el padrón'
/** El `max_rows` de PostgREST: las fichas se leen por páginas de este tamaño. */
const PAGINA = 1000
/** Un `in()` con cientos de uuids pasa el largo de URL que acepta la API: se lee por trozos. */
const TROZO_IDS = 80

export const MENSAJE_NO_CANDIDATA = 'Esa persona no puede ser receptora'
export const MENSAJE_NO_EXISTE = 'Ese receptor no existe'
export const personaReceptoraSchema = z.uuid({ error: MENSAJE_NO_CANDIDATA })
export const receptorIdSchema = z.uuid({ error: MENSAJE_NO_EXISTE })

interface FilaFicha {
  id: string
  email: string | null
  empresa_id: string | null
  first_name: string | null
  last_name: string | null
  status: string
}

const COLUMNAS_FICHA = 'id,email,empresa_id,first_name,last_name,status'

const nombreDe = (f: FilaFicha) => `${f.first_name ?? ''} ${f.last_name ?? ''}`.trim()

/** Correos que `in()` de postgrest-js no rompe (comillas o barra invertida): el resto falla cerrado. */
const correosConsultables = (correos: Iterable<string>) => [...new Set(correos)].filter(c => c && !/["\\]/.test(c))

/** Las fichas de esos ids dentro del ámbito, con cualquier estado. */
async function fichasPorId(ambito: Ambito, ids: readonly string[]): Promise<Map<string, FilaFicha>> {
  const fichas = new Map<string, FilaFicha>()
  const db = clienteConAmbito(ambito)
  const pedidos = [...new Set(ids.map(i => i.toLowerCase()))]
  for (let i = 0; i < pedidos.length; i += TROZO_IDS) {
    const trozo = pedidos.slice(i, i + TROZO_IDS)
    const delTrozo = new Set(trozo)
    const r = await db.tabla('employees', COLUMNAS_FICHA).in('id', trozo).order('id')
    for (const f of filasDe<FilaFicha>(r, 'las fichas de los receptores')) {
      if (delTrozo.has(f.id) && f.empresa_id && alcanzaAEmpresa(ambito, f.empresa_id)) fichas.set(f.id, f)
    }
  }
  return fichas
}

/** La lista del ámbito, por empresa y nombre; quien ya no cumple sale con `vigente: false`. */
export async function getReceptores(ambito: Ambito): Promise<ReceptorVisible[]> {
  await requireSuperAdmin()
  const r = await clienteConAmbito(ambito).tabla('rrhh_caso_receptores', 'id,empresa_id,employee_id').order('id')
  const filas = filasDe<{ id: string; empresa_id: string; employee_id: string }>(r, 'los receptores')
    .filter(f => alcanzaAEmpresa(ambito, f.empresa_id))
  const fichas = await fichasPorId(ambito, filas.map(f => f.employee_id))
  const habilitados = await correosConAccesoARrhh(
    correosConsultables([...fichas.values()].map(f => normalizarEmail(f.email ?? ''))),
  )
  return filas
    .map((fila): ReceptorVisible => {
      const ficha = fichas.get(fila.employee_id)
      const vigente = !!ficha
        && ficha.status === 'active'
        && ficha.empresa_id === fila.empresa_id
        && habilitados.has(normalizarEmail(ficha.email ?? ''))
      return {
        id: fila.id,
        empresaId: fila.empresa_id,
        employeeId: fila.employee_id,
        nombre: ficha ? nombreDe(ficha) || SIN_FICHA : SIN_FICHA,
        vigente,
      }
    })
    .sort((a, b) => a.empresaId === b.empresaId
      ? a.nombre.localeCompare(b.nombre, 'es') || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
      : a.empresaId < b.empresaId ? -1 : 1)
}

/**
 * Quienes se pueden agregar: ficha activa en el ámbito y usuario del portal activo con acceso a
 * RRHH, menos quien edita (nadie se agrega a sí mismo). Solo ficha, nombre y empresa: el correo no sale.
 */
export async function getCandidatosReceptor(
  ambito: Ambito, excluirEmail: string,
): Promise<{ employeeId: string; nombre: string; empresaId: string }[]> {
  await requireSuperAdmin()
  const excluido = normalizarEmail(excluirEmail)
  const db = clienteConAmbito(ambito)
  const activas = new Map<string, FilaFicha & { correo: string }>()
  for (let desde = 0; ; desde += PAGINA) {
    const r = await db.tabla('employees', COLUMNAS_FICHA).eq('status', 'active').order('id').range(desde, desde + PAGINA - 1)
    if (r.error) throw new Error('No se pudieron leer las personas candidatas')
    const pagina = (r.data ?? []) as FilaFicha[]
    for (const f of pagina) {
      const correo = normalizarEmail(f.email ?? '')
      if (f.status !== 'active' || !correo || correo === excluido || !f.empresa_id || !alcanzaAEmpresa(ambito, f.empresa_id)) continue
      activas.set(f.id, { ...f, correo })
    }
    if (pagina.length < PAGINA) break
  }
  const habilitados = await correosConAccesoARrhh(correosConsultables([...activas.values()].map(f => f.correo)))
  return [...activas.values()]
    .filter(f => habilitados.has(f.correo))
    .map(f => ({ employeeId: f.id, nombre: nombreDe(f), empresaId: f.empresa_id! }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es') || (a.employeeId < b.employeeId ? -1 : 1))
}

/** La ficha activa de esa persona dentro del ámbito (null si no la tiene), y si puede entrar a RRHH. */
export async function fichaReceptora(ambito: Ambito, employeeId: string): Promise<FichaReceptora | null> {
  const ficha = (await fichasPorId(ambito, [employeeId])).get(employeeId.toLowerCase())
  const email = normalizarEmail(ficha?.email ?? '')
  if (!ficha || ficha.status !== 'active' || !email || !ficha.empresa_id) return null
  const habilitados = await correosConAccesoARrhh(correosConsultables([email]))
  return { employeeId: ficha.id, email, empresaId: ficha.empresa_id, habilitada: habilitados.has(email) }
}

/** Una fila de la lista, dentro del ámbito (null si no existe para ese ámbito). */
export async function receptorPorId(
  ambito: Ambito, receptorId: string,
): Promise<{ id: string; empresaId: string; employeeId: string } | null> {
  const id = receptorId.toLowerCase()
  const r = await clienteConAmbito(ambito).tabla('rrhh_caso_receptores', 'id,empresa_id,employee_id').eq('id', id).order('id')
  const fila = filasDe<{ id: string; empresa_id: string; employee_id: string }>(r, 'el receptor')
    .find(f => f.id === id && alcanzaAEmpresa(ambito, f.empresa_id))
  return fila ? { id: fila.id, empresaId: fila.empresa_id, employeeId: fila.employee_id } : null
}

/** ¿Es super admin y está activo? Para que la pantalla decida si lee y muestra la lista. */
export async function esSuperAdminActivo(email: string): Promise<boolean> {
  const correo = normalizarEmail(email)
  if (!correo) return false
  const usuario = await getPortalUserByEmail(correo)
  return !!usuario && usuario.is_super_admin === true && usuario.active === true
}
