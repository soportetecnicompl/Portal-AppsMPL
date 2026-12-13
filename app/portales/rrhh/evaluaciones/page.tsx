import Link from 'next/link'
import { redirect } from 'next/navigation'
import { alcanzaAEmpresa, esConsolidado } from '@/lib/empresas/ambito'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { puedeAdministrarEvaluaciones } from '@/lib/rrhh/permissions'
import { destinoDePortada } from '@/lib/rrhh/portada'
import { getCiclos } from '@/lib/rrhh/evaluaciones/ciclos-server'
import { CiclosView } from '@/components/rrhh/evaluaciones/ciclos-view'
import { Migaja } from '@/components/migaja'
import { clasesBoton } from '@/components/ui/button'

/**
 * Evaluaciones 360, ciclos: solo para quien las administra (admin_rrhh). Quien no, va a su primera
 * pantalla ANTES de que se lea nada, igual que en Pulse. El consolidado sí se muestra: sirve para
 * elegir en qué empresas crear un ciclo; abrir y cerrar piden una sola empresa y la acción lo avisa.
 */
export default async function EvaluacionesPage() {
  const { perms, alcance, ambito, empresas } = await requireRrhhPerms()
  if (!puedeAdministrarEvaluaciones(perms.role)) redirect(destinoDePortada(perms.role, alcance.tipo))

  const ciclos = await getCiclos(ambito)
  const delAmbito = empresas.filter(e => alcanzaAEmpresa(ambito, e.id)).map(e => ({ id: e.id, nombre: e.nombre }))

  return (
    <div className="p-6 space-y-5">
      <Migaja />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-title text-brand-100">Evaluaciones</h1>
          <p className="text-sm text-ink-60 mt-1 max-w-2xl">
            Evaluaciones 360: autoevaluación, evaluación al líder y al equipo.
          </p>
        </div>
        <Link href="/portales/rrhh/evaluaciones/banco" className={clasesBoton({ variante: 'secundario', tamano: 'sm' })}>
          Banco de preguntas
        </Link>
      </header>
      <CiclosView ciclos={ciclos} empresas={delAmbito} consolidado={esConsolidado(ambito)} />
    </div>
  )
}
