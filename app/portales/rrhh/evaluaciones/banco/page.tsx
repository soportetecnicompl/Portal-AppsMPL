import Link from 'next/link'
import { redirect } from 'next/navigation'
import { esConsolidado } from '@/lib/empresas/ambito'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { puedeAdministrarEvaluaciones } from '@/lib/rrhh/permissions'
import { destinoDePortada } from '@/lib/rrhh/portada'
import { getBanco } from '@/lib/rrhh/evaluaciones/banco-server'
import { BancoView } from '@/components/rrhh/evaluaciones/banco-view'
import { Migaja } from '@/components/migaja'
import { clasesBoton } from '@/components/ui/button'

/**
 * El banco de preguntas de las evaluaciones 360. Mismo guard que la página de ciclos. El banco es
 * de UNA empresa: en el consolidado no hay dónde escribir (las acciones también lo rechazan), así
 * que se pide elegir empresa en vez de leer ni mostrar nada.
 */
export default async function BancoEvaluacionesPage() {
  const { perms, alcance, ambito } = await requireRrhhPerms()
  if (!puedeAdministrarEvaluaciones(perms.role)) redirect(destinoDePortada(perms.role, alcance.tipo))

  const consolidado = esConsolidado(ambito)
  const secciones = consolidado ? [] : await getBanco(ambito)

  return (
    <div className="p-6 space-y-5">
      <Migaja />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-title text-brand-100">Banco de preguntas</h1>
          <p className="text-sm text-ink-60 mt-1 max-w-2xl">Las preguntas de las evaluaciones 360, por sección.</p>
        </div>
        <Link href="/portales/rrhh/evaluaciones" className={clasesBoton({ variante: 'secundario', tamano: 'sm' })}>
          Ciclos
        </Link>
      </header>
      {consolidado ? (
        <p role="status" className="bg-brand-10 border border-brand-20 rounded-md px-4 py-3 text-sm text-ink-100">
          Elige una empresa para ver y editar su banco de preguntas.
        </p>
      ) : (
        <BancoView secciones={secciones} />
      )}
    </div>
  )
}
