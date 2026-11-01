import { NextResponse } from 'next/server'
import { auth } from '@/auth'
import { ensureITManagerAccess } from '@/lib/it-manager/guard'
import { resolverContextoEmpresa, ErrorEmpresa } from '@/lib/empresas/guard'
import type { Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'

/**
 * Catálogos mínimos para poblar los `<select>` de los modales de tickets. La
 * página de tickets cargaba empleados, equipos y licencias COMPLETOS en el
 * servidor solo para esto; aquí se piden al abrir el modal y con los campos
 * justos.
 */

/**
 * La respuesta de error.
 *
 * Lleva las tres listas vacías además del motivo porque `useCatalogos` hace `r.json()` sin mirar
 * el status y guarda lo que venga: sin las listas, el `.map` de un `<select>` recibiría
 * `undefined` y el modal reventaría en el navegador. Vacío es lo mismo que se ve cuando la
 * petición falla por red, que es el modo de fallo que ese hook ya contempla.
 */
function errorCatalogos(mensaje: string, status: number) {
  return NextResponse.json(
    { error: mensaje, employees: [], assets: [], licenses: [] },
    { status },
  )
}

export async function GET() {
  if (!(await ensureITManagerAccess())) {
    return errorCatalogos('No autorizado', 401)
  }

  // `ensureITManagerAccess` solo dice si tiene acceso al portal, no de qué empresa son las filas:
  // el ámbito se resuelve acá.
  const session = await auth()
  const email = session?.user?.email
  if (!email) return errorCatalogos('No autenticado', 401)

  // `resolverContextoEmpresa` LANZA: un usuario sin ninguna empresa asignada es una configuración
  // incompleta legítima, y sin este catch se lleva un 500 crudo por una causa que el mensaje del
  // propio error ya explica (es lo que muestran los layouts de RRHH y de IT Manager). 403 y no
  // 401: el usuario está autenticado y tiene acceso al portal — lo que le falta es una empresa.
  let ambito: Ambito
  try {
    ;({ ambito } = await resolverContextoEmpresa(email))
  } catch (err) {
    if (err instanceof ErrorEmpresa) {
      return errorCatalogos(err.message, err.motivo === 'no_encontrado' ? 401 : 403)
    }
    throw err
  }

  const db = clienteConAmbito(ambito)

  const qEmpleados = db.tabla('employees', 'id,first_name,last_name,email,sede,dept,status')
    .eq('status', 'active')

  // assets y licenses ya llevan empresa_id (Incremento 2, Task 3): las tres listas pasan por el
  // mismo ámbito que employees, así que el modal de tickets no ofrece equipos ni licencias de otra
  // empresa en el <select>.
  const [empRes, astRes, licRes] = await Promise.all([
    qEmpleados.order('first_name'),
    db.tabla('assets', 'id,brand,model,serie,type').order('brand'),
    db.tabla('licenses', 'id,name,plan').order('name'),
  ])

  return NextResponse.json({
    employees: empRes.data ?? [],
    assets:    astRes.data ?? [],
    licenses:  licRes.data ?? [],
  })
}
