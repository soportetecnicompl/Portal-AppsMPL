import { fechaEnHonduras } from '@/lib/fechas'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { alcanceVe } from '@/lib/rrhh/menu'
import { getProcesos, type ProcesoEnLista } from '@/lib/rrhh/procesos-server'
import {
  agruparAltas, agruparProcesos, resolverVista, type PestanaAlta,
} from '@/lib/rrhh/procesos'
import { describirAlcance } from '@/lib/rrhh/alcance'
import { getColaboradores } from '@/lib/rrhh/queries'
import { clasesBoton } from '@/components/ui/button'
import { ProcesosView } from '@/components/rrhh/procesos-view'
import { AltasPestanas, VerTodasCerradas } from '@/components/rrhh/altas-pestanas'
import { IniciarBaja } from '@/components/rrhh/iniciar-baja'
import { UserPlus } from 'lucide-react'

/**
 * Los procesos de alta y baja. Es el semáforo compartido de §4.2 del spec.
 *
 * El estado que se muestra es el DERIVADO, no la columna `estado`: si alguien le reasignó una
 * licencia a una persona después de cerrar su baja, esta lista lo dice, porque pregunta al
 * inventario y no a un campo guardado.
 */
export default async function ProcesosPage({
  searchParams,
}: {
  searchParams: Promise<{ ver?: string; pestana?: string }>
}) {
  const { perms, alcance, ambito } = await requireRrhhPerms()

  // Un colaborador no tiene procesos de alta y baja que mirar: el suyo lo lleva RRHH con IT, y el
  // de los demás no le corresponde. Con alcance 'propio' esta pantalla mostraba, en el mejor caso,
  // su propio onboarding cerrado — una entrada de menú que no le sirve para nada.
  if (!alcanceVe(alcance.tipo, 'procesos')) redirect('/portales/rrhh/inicio')

  const { ver, pestana } = await searchParams
  const hoy = fechaEnHonduras()

  // ── Se traen TODOS y se filtra en memoria ──
  //
  // Antes la consulta filtraba, y por eso las dos pestañas —"En curso" y "Todos"— no podían decir
  // cuántos había detrás de cada una sin hacer clic: la pantalla sólo conocía el conjunto que
  // estaba mostrando. Una pestaña sin número obliga a probar las dos para saber si hay algo.
  //
  // Con todo en memoria cada filtro lleva su cuenta, y el precio es leer unas decenas de filas de
  // más — los procesos son un puñado por año, no una tabla de movimientos.
  const todos = await getProcesos(alcance, ambito, hoy)

  // Iniciar un alta o una baja mueve la cola de IT: exige el mismo alcance total que el alta, igual
  // que en la ficha. Una jefatura tiene `canCreate` para las solicitudes de su equipo, no para esto.
  const puedeIniciar = perms.canCreate && alcance.tipo === 'todos'
  const personas = puedeIniciar
    ? await getColaboradores(ambito, alcance)
    : []
  const conBajaAbierta = new Set(
    todos
      .filter(p => p.tipo === 'offboarding' && (p.estadoReal === 'abierto' || p.estadoReal === 'bloqueado'))
      .map(p => p.employee_id),
  )
  const paraBaja = personas
    .filter(c => c.status === 'active' && !conBajaAbierta.has(c.id))
    .map(c => ({ id: c.id, nombre: `${c.first_name} ${c.last_name}` }))

  const grupos = agruparProcesos(todos)
  const bloqueados = grupos.bloqueados.length

  // Las altas van en tres pestañas (`?pestana=`; `?ver=todas` suma las cerradas de hace más de 90
  // días). Las bajas y los demás `?ver=` heredados siguen resolviendo: ver `resolverVista`.
  const base = agruparAltas(todos, hoy)
  const vista = resolverVista({ ver, pestana, entraProntoCuenta: base.entra_pronto.length })
  const altas = vista.verTodas ? agruparAltas(todos, hoy, true) : base
  const cuentas = {
    entra_pronto: altas.entra_pronto.length,
    en_curso: altas.en_curso.length,
    cerradas: altas.cerradas.length,
  }
  const { activa, etiqueta } = vista
  const procesos: ProcesoEnLista[] = vista.filtro
    ? grupos[vista.filtro]
    : altas[activa as PestanaAlta]

  return (
    <div className="p-4 md:p-6 space-y-4 md:space-y-5">
      <header className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-title text-brand-100">Ingresos y salidas</h1>
            <p className="text-sm text-ink-60 mt-1">
              {procesos.length} {procesos.length === 1 ? 'proceso' : 'procesos'}
              {' · '}{etiqueta.toLowerCase()}
              {' · '}{describirAlcance(alcance).toLowerCase()}
              {bloqueados > 0 && ` · ${bloqueados} ${bloqueados === 1 ? 'bloqueado' : 'bloqueados'}`}
            </p>
          </div>
          {perms.role === 'admin_rrhh' && (
            <Link href="/portales/rrhh/procesos/checklist"
                  className="text-xs font-medium text-brand-100 underline underline-offset-2 hover:text-brand">
              Checklist de firmas
            </Link>
          )}
          {puedeIniciar && (
            <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
              <Link href="/portales/rrhh/colaboradores?nuevo=1"
                    className={clasesBoton({ className: 'w-full md:w-auto min-h-11 md:min-h-0' })}>
                <UserPlus className="w-4 h-4" strokeWidth={2.5} aria-hidden /> Nuevo ingreso
              </Link>
              <IniciarBaja personas={paraBaja} hoy={hoy} />
            </div>
          )}
        </div>
        <AltasPestanas activa={activa} cuentas={cuentas} bajas={grupos.salidas.length} />
      </header>
      <ProcesosView procesos={procesos} hoy={hoy} />
      {activa === 'cerradas' && <VerTodasCerradas verTodas={vista.verTodas} />}
    </div>
  )
}
