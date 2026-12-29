import { fechaEnHonduras } from '@/lib/fechas'
import { redirect } from 'next/navigation'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { getColaboradores } from '@/lib/rrhh/queries'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { CargaSaldosView } from '@/components/rrhh/carga-saldos-view'

/**
 * La carga inicial de saldos de vacaciones.
 *
 * Es el hueco que reveló el demo de Legadmi: el motor de devengo estaba diseñado, pero el saldo
 * con el que arranca no. Sin esta pantalla, el día uno el saldo está mal para las 45 personas.
 */
export default async function CargaSaldosPage() {
  const { perms, alcance, ambito } = await requireRrhhPerms()
  // Cargar saldos es una operación de RRHH, no de una jefatura: toca la base del cálculo de todos.
  if (!perms.canEdit) redirect('/portales/rrhh/vacaciones')

  const hoy = fechaEnHonduras()

  const [colaboradores, { data: yaCargados }, creditos] = await Promise.all([
    getColaboradores(ambito, alcance),
    // Los períodos de la empresa del ámbito: en la carga de saldos, «ya cargado» es un dato de ESTA empresa.
    clienteConAmbito(ambito)
      .tabla('rrhh_periodos_vacaciones', 'employee_id,dias_iniciales')
      .eq('numero', '1'),
    clienteConAmbito(ambito).tabla('rrhh_creditos_vacaciones', 'employee_id').eq('estado', 'aprobada'),
  ])

  if (creditos.error) throw new Error(`No se pudieron leer los días por compensación: ${creditos.error.message}`)
  const conCreditos = new Set(((creditos.data ?? []) as unknown as { employee_id: string }[]).map(c => c.employee_id))

  // Quiénes ya tienen períodos escritos, para no re-cargar sin darse cuenta.
  const cargados = new Set(
    ((yaCargados ?? []) as unknown as { employee_id: string }[]).map(p => p.employee_id),
  )

  return (
    <div className="p-6 space-y-5">
      <header>
        <h1 className="text-title text-brand-100">Carga inicial de saldos</h1>
        <p className="text-sm text-ink-60 mt-1">
          {colaboradores.length} colaboradores · {cargados.size} ya cargados
        </p>
      </header>
      <CargaSaldosView
        colaboradores={colaboradores.map(c => ({
          id: c.id,
          nombre: `${c.first_name} ${c.last_name}`,
          start_date: c.start_date,
          yaCargado: cargados.has(c.id),
          tieneCreditos: conCreditos.has(c.id),
        }))}
        hoy={hoy}
      />
    </div>
  )
}
