import { redirect } from 'next/navigation'
import { miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { puedeVerAnalitica } from '@/lib/rrhh/permissions'
import { destinoDePortada } from '@/lib/rrhh/portada'
import { fechaEnHonduras } from '@/lib/fechas'
import { getAnalitica } from '@/lib/rrhh/analitica/analitica-server'
import { leerParametros } from '@/lib/rrhh/analitica/parametros'
import { recortarDetalle } from '@/lib/rrhh/analitica/recorte'
import { AnaliticaView } from '@/components/rrhh/analitica/analitica-view'
import { Migaja } from '@/components/migaja'

/**
 * El tablero de analítica. Solo lo ven los roles que `puedeVerAnalitica` admite (la misma función
 * que decide la entrada del menú); al resto se le manda a su primera pantalla con
 * `destinoDePortada`. El cálculo está en `getAnalitica`, que filtra por el conjunto de personas
 * del usuario.
 */
export default async function AnaliticaPage({
  searchParams,
}: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { email, perms, alcance, ambito, empresas } = await requireRrhhPerms()
  if (!puedeVerAnalitica(perms.role)) redirect(destinoDePortada(perms.role, alcance.tipo))

  const hoy = fechaEnHonduras()
  const { rango, comparar, pestana, aviso } = leerParametros(await searchParams, hoy)
  const miEmployeeId = await miColaboradorId(email)

  const { detalle: completo, saldosEnError, ...datos } = await getAnalitica({ ambito, alcance, empresas, miEmployeeId }, { rango, comparar, hoy })
  // A la pantalla viaja el detalle recortado (con el total real de cada lista), nunca el completo.
  const { detalle, totales } = recortarDetalle(completo)

  return (
    <div>
      <div className="px-6 pt-6"><Migaja /></div>
      <h1 className="px-6 pt-2 text-title text-brand-100">Analítica</h1>
      <AnaliticaView datos={datos} pestanaInicial={pestana} aviso={aviso} detalle={detalle} totales={totales} saldosEnError={saldosEnError} />
    </div>
  )
}
