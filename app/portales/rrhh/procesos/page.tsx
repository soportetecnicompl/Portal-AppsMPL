import { fechaEnHonduras } from '@/lib/fechas'
import { redirect } from 'next/navigation'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { alcanceVe } from '@/lib/rrhh/menu'
import { getProcesos } from '@/lib/rrhh/procesos-server'
import {
  ETIQUETA_FILTRO, ETIQUETA_PESTANA_ALTA, agruparAltas, agruparProcesos, esFiltroProceso, esPestanaAlta,
  type PestanaAlta,
} from '@/lib/rrhh/procesos'
import { describirAlcance } from '@/lib/rrhh/alcance'
import { getColaboradores } from '@/lib/rrhh/queries'
import { clasesBoton } from '@/components/ui/button'
import { ProcesosView } from '@/components/rrhh/procesos-view'
import { AltasPestanas } from '@/components/rrhh/altas-pestanas'
import { IniciarBaja } from '@/components/rrhh/iniciar-baja'
import { UserPlus } from 'lucide-react'
import Link from 'next/link'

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
  // días). Las bajas siguen en su filtro, `?ver=salidas`. Los demás `?ver=` heredados se siguen
  // mostrando como lista, sin pestaña resaltada, para que los enlaces viejos no se rompan.
  const altas = agruparAltas(todos, hoy, ver === 'todas')
  const cuentas = {
    entra_pronto: altas.entra_pronto.length,
    en_curso: altas.en_curso.length,
    cerradas: altas.cerradas.length,
  }
  const heredado = !esPestanaAlta(pestana) && esFiltroProceso(ver) ? ver : null
  let activa: PestanaAlta | 'bajas' | null
  let procesos
  let etiqueta: string
  if (heredado) {
    activa = heredado === 'salidas' ? 'bajas' : null
    procesos = grupos[heredado]
    etiqueta = ETIQUETA_FILTRO[heredado]
  } else {
    const pestanaAlta: PestanaAlta = esPestanaAlta(pestana)
      ? pestana
      : cuentas.entra_pronto > 0 ? 'entra_pronto' : 'en_curso'
    activa = pestanaAlta
    procesos = altas[pestanaAlta]
    etiqueta = ETIQUETA_PESTANA_ALTA[pestanaAlta]
  }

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
    </div>
  )
}
