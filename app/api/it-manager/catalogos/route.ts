import { NextResponse } from 'next/server'
import { auth } from '@/auth'
import { getSupabase } from '@/lib/supabase/server'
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

  const sb = getSupabase()
  const db = clienteConAmbito(ambito)

  const qEmpleados = db.tabla('employees', 'id,first_name,last_name,email,sede,dept,status')
    .eq('status', 'active')

  // assets y licenses todavía no tienen empresa_id: los migra el Incremento 2 del multiempresa.
  // Filtrarlos acá haría fallar la consulta por una columna que no existe.
  const [empRes, astRes, licRes] = await Promise.all([
    qEmpleados.order('first_name'),
    sb.from('assets').select('id,brand,model,serie,type').order('brand'),
    sb.from('licenses').select('id,name,plan').order('name'),
  ])

  return NextResponse.json({
    employees: empRes.data ?? [],
    assets:    astRes.data ?? [],
    licenses:  licRes.data ?? [],
  })
}
