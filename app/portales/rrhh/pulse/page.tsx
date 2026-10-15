import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Activity } from 'lucide-react'
import { miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { puedeAdministrarPulse, puedeVerResultadosPulse } from '@/lib/rrhh/permissions'
import { destinoDePortada } from '@/lib/rrhh/portada'
import { esConsolidado } from '@/lib/empresas/ambito'
import { fechaEnHonduras } from '@/lib/fechas'
import { getDepartamentos } from '@/lib/rrhh/catalogos'
import { getPreguntasCatalogo, getRondas, mezclarTerminadasDelAmbito } from '@/lib/rrhh/pulse/admin-server'
import { getRondasPendientes } from '@/lib/rrhh/pulse/pulse-server'
import { getContactos } from '@/lib/rrhh/pulse/resultados-server'
import { paraLista } from '@/lib/rrhh/pulse/rondas'
import { RondasView } from '@/components/rrhh/pulse/rondas-view'
import { ContactosView } from '@/components/rrhh/pulse/contactos-view'
import { Migaja } from '@/components/migaja'
import { clasesBoton } from '@/components/ui/button'

/**
 * El Pulse para quien ve resultados: RRHH (administra rondas, ve la participación y la bandeja de
 * contactos) y la jefatura (ve las rondas publicadas y entra a los resultados de su equipo).
 * Colaborador y auditor van a su primera pantalla ANTES de que se lea nada. Las dos decisiones
 * salen de lib/rrhh/permissions.ts, la misma fuente que el menú; el guard es propio porque el
 * layout no es una puerta.
 *
 * Como RRHH y las jefaturas también responden, y su menú no tiene Inicio, el aviso de una encuesta
 * pendiente se repite acá. La persona sale de la sesión (nunca de la URL), y una falla de esa
 * lectura no tumba la página: es un aviso opcional, igual que en Inicio.
 */
export default async function PulsePage() {
  const { email, perms, alcance, ambito } = await requireRrhhPerms()
  if (!puedeVerResultadosPulse(perms.role)) redirect(destinoDePortada(perms.role, alcance.tipo))

  const administrar = puedeAdministrarPulse(perms.role)
  const hoy = fechaEnHonduras()
  const employeeId = await miColaboradorId(email)

  // Una ronda que terminó por fecha no pasa por "Cerrar": se mezcla acá, antes de leer la lista, para
  // que la lista ya diga si quedó mezclada. No lanza (ver admin-server.ts).
  if (administrar) await mezclarTerminadasDelAmbito(ambito, hoy)

  const [rondas, pendientes, contactos, departamentos, catalogo] = await Promise.all([
    getRondas(ambito),
    employeeId
      ? getRondasPendientes(ambito, employeeId, hoy).catch((e: unknown) => {
        console.error('Pulse: no se pudieron leer las encuestas pendientes:', e instanceof Error ? e.message : 'error desconocido')
        return [] as Awaited<ReturnType<typeof getRondasPendientes>>
      })
      : Promise.resolve([]),
    // La bandeja y el catálogo solo se leen para quien administra: a una jefatura no le llegan.
    administrar ? getContactos({ ambito, role: perms.role }) : Promise.resolve([]),
    getDepartamentos(ambito, { incluirInactivos: true }),
    administrar ? getPreguntasCatalogo() : Promise.resolve([]),
  ])

  const nombresDepartamento = new Map(departamentos.map(d => [d.id, d.nombre]))
  // La jefatura no ve borradores ni cuánta gente respondió en toda la empresa.
  const lista = rondas
    .filter(r => administrar || r.estado !== 'borrador')
    .map(r => paraLista(r, nombresDepartamento, administrar))

  return (
    <div className="p-6 space-y-5">
      <Migaja />
      <header>
        <h1 className="text-title text-brand-100">Pulse</h1>
        <p className="text-sm text-ink-60 mt-1 max-w-2xl">
          Encuestas cortas de clima, anónimas, que se leen solo en grupos de 5 personas o más.
        </p>
      </header>

      {pendientes.length > 0 && (
        <div className="bg-brand-10 border border-brand-20 rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink-100 flex items-center gap-2">
            <Activity className="w-4 h-4 text-brand-60" strokeWidth={2} aria-hidden />
            Tienes una encuesta Pulse abierta
          </p>
          <Link href="/portales/rrhh/pulse/responder" className={clasesBoton({ tamano: 'sm' })}>Responder</Link>
        </div>
      )}

      <RondasView
        rondas={lista}
        administrar={administrar}
        departamentos={administrar ? departamentos.map(d => ({ id: d.id, nombre: d.nombre, activo: d.activo })) : []}
        catalogo={catalogo.filter(p => p.activo)}
        consolidado={esConsolidado(ambito)}
        hoy={hoy}
      />
      {administrar && <ContactosView contactos={contactos} />}
    </div>
  )
}
