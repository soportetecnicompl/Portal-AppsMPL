import { ErrorRrhh, miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { fechaEnHonduras } from '@/lib/fechas'
import { puedeVerAnalitica } from '@/lib/rrhh/permissions'
import { getAnalitica } from '@/lib/rrhh/analitica/analitica-server'
import { libroDeAnalitica, nombreDeLibro } from '@/lib/rrhh/analitica/libro'
import { leerParametros } from '@/lib/rrhh/analitica/parametros'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const TIPO_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/**
 * Descarga la analítica como libro de Excel. Va bajo /portales para que el proxy mande a login a
 * quien no tiene sesión, y además se guarda sola: las rutas de descarga responden con un código
 * (401/403), nunca con una redirección. Solo `admin_rrhh` y `analista_rrhh` (puedeVerAnalitica).
 * Lee con la MISMA consulta que la pantalla (`getAnalitica`), así que el archivo no puede mostrar
 * más de lo que ella muestra; las listas van completas (la pantalla es la que recorta a 1000).
 */
export async function GET(req: Request): Promise<Response> {
  let ctx
  try {
    ctx = await requireRrhhPerms()
  } catch (e) {
    if (e instanceof ErrorRrhh) {
      return e.motivo === 'no_autenticado'
        ? new Response('No autenticado', { status: 401 })
        : new Response('Sin acceso', { status: 403 })
    }
    throw e
  }
  if (!puedeVerAnalitica(ctx.perms.role)) return new Response('Sin acceso', { status: 403 })

  const hoy = fechaEnHonduras()
  const sp = Object.fromEntries(new URL(req.url).searchParams)
  const { rango, comparar } = leerParametros(sp, hoy)
  const miEmployeeId = await miColaboradorId(ctx.email)

  const datos = await getAnalitica(
    { ambito: ctx.ambito, alcance: ctx.alcance, empresas: ctx.empresas, miEmployeeId },
    { rango, comparar, hoy },
  )
  // Un libro con la hoja de Vacaciones vacía se leería como «nadie tiene saldo»: mejor no entregarlo.
  if (datos.saldosEnError) {
    return new Response('No se pudieron calcular los saldos de vacaciones; reintentá en un momento', { status: 503 })
  }
  const buffer = await libroDeAnalitica(datos)

  return new Response(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type': TIPO_XLSX,
      'Content-Disposition': `attachment; filename="${nombreDeLibro(datos)}"`,
      'Cache-Control': 'no-store',
    },
  })
}
