import { redirect } from 'next/navigation'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { alcanceVe } from '@/lib/rrhh/menu'
import { getProcesos } from '@/lib/rrhh/procesos-server'
import { describirAlcance } from '@/lib/rrhh/alcance'
import { ProcesosView } from '@/components/rrhh/procesos-view'
import { Migaja } from '@/components/migaja'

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
  searchParams: Promise<{ ver?: string }>
}) {
  const { alcance } = await requireRrhhPerms()

  // Un colaborador no tiene procesos de alta y baja que mirar: el suyo lo lleva RRHH con IT, y el
  // de los demás no le corresponde. Con alcance 'propio' esta pantalla mostraba, en el mejor caso,
  // su propio onboarding cerrado — una entrada de menú que no le sirve para nada.
  if (!alcanceVe(alcance.tipo, 'procesos')) redirect('/portales/rrhh/mis-vacaciones')

  const { ver } = await searchParams
  const hoy = new Date().toISOString().slice(0, 10)

  // Por defecto solo los que están en curso: los cerrados son historia y se piden.
  const soloAbiertos = ver !== 'todos'
  const procesos = await getProcesos(alcance, hoy, { abiertos: soloAbiertos })

  const enCurso = procesos.filter(p => p.estadoReal === 'abierto' || p.estadoReal === 'bloqueado').length

  return (
    <div className="p-6 space-y-5">
      <Migaja />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-title text-brand-100">Altas y bajas</h1>
          <p className="text-sm text-ink-60 mt-1">
            {soloAbiertos
              ? `${enCurso} ${enCurso === 1 ? 'proceso en curso' : 'procesos en curso'}`
              : `${procesos.length} ${procesos.length === 1 ? 'proceso' : 'procesos'} en total`}
            {' · '}{describirAlcance(alcance).toLowerCase()}
          </p>
        </div>
        <div className="flex gap-1 border border-brand-10 rounded-sm overflow-hidden">
          {([['', 'En curso'], ['todos', 'Todos']] as const).map(([v, l]) => (
            <a key={l} href={v ? `/portales/rrhh/procesos?ver=${v}` : '/portales/rrhh/procesos'}
               aria-current={(v === 'todos') === !soloAbiertos ? 'page' : undefined}
               className={`px-3 py-1.5 text-xs font-medium transition-colors ${
                 (v === 'todos') === !soloAbiertos
                   ? 'bg-brand-10 text-brand-100' : 'text-ink-60 hover:text-ink-100'
               }`}>
              {l}
            </a>
          ))}
        </div>
      </header>
      <ProcesosView procesos={procesos} hoy={hoy} />
    </div>
  )
}
