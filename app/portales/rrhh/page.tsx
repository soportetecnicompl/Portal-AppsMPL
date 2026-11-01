import { redirect } from 'next/navigation'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { destinoDePortada } from '@/lib/rrhh/portada'

/**
 * La raíz del portal no tiene pantalla: manda a cada rol a su primera pantalla. Admin y analista
 * aterrizan en el tablero de analítica; el auditor en catálogos (donde aterrizaba); la jefatura en
 * su equipo y el colaborador en su inicio. Los catálogos viven ahora en /portales/rrhh/catalogos.
 */
export default async function RrhhPage() {
  const { perms, alcance } = await requireRrhhPerms()
  redirect(destinoDePortada(perms.role, alcance.tipo))
}
