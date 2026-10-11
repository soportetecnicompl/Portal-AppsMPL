import { redirect } from 'next/navigation'
import { miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { alcanceVe } from '@/lib/rrhh/menu'
import { fechaEnHonduras } from '@/lib/it-manager/fechas'
import { getAnalitica } from '@/lib/rrhh/analitica/analitica-server'
import { leerParametros } from '@/lib/rrhh/analitica/parametros'
import { AnaliticaView } from '@/components/rrhh/analitica/analitica-view'
import { Migaja } from '@/components/migaja'

/**
 * El tablero de analítica. Quien no ve la entrada en el menú (p. ej. quien se alcanza solo a sí
 * mismo) no tiene nada que agregar: se le manda a su inicio. La misma `alcanceVe` decide el menú y
 * el acceso. El cálculo está en `getAnalitica`, que filtra por el conjunto de personas del usuario.
 */
export default async function AnaliticaPage({
  searchParams,
}: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { email, alcance, ambito, empresas } = await requireRrhhPerms()
  if (!alcanceVe(alcance.tipo, 'analitica')) redirect('/portales/rrhh/inicio')

  const hoy = fechaEnHonduras()
  const { rango, comparar, pestana, aviso } = leerParametros(await searchParams, hoy)
  const miEmployeeId = await miColaboradorId(email)

  const datos = await getAnalitica({ ambito, alcance, empresas, miEmployeeId }, { rango, comparar, hoy })

  return (
    <div>
      <div className="px-6 pt-6"><Migaja /></div>
      <h1 className="px-6 pt-2 text-title text-brand-100">Analítica</h1>
      <AnaliticaView datos={datos} pestanaInicial={pestana} aviso={aviso} />
    </div>
  )
}
