import { redirect } from 'next/navigation'
import { fechaEnHonduras } from '@/lib/fechas'
import { miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { puedeResolverTramites } from '@/lib/rrhh/permissions'
import { destinoDePortada } from '@/lib/rrhh/portada'
import { getBandeja } from '@/lib/rrhh/tramites/admin-server'
import { getHilosYAdjuntos } from '@/lib/rrhh/tramites/tramites-server'
import { BandejaTramitesView } from '@/components/rrhh/tramites/bandeja-tramites-view'
import { Migaja } from '@/components/migaja'

/**
 * La bandeja de RRHH (spec §8). Guard propio (el layout no es la puerta): quien no
 * `puedeResolverTramites` —jefatura, auditor, colaborador— va a su primera pantalla antes de que se
 * lea nada, y esa pantalla nunca es esta, así que no hay bucle. Quien actúa (correo, persona, rol,
 * compensación) sale de la sesión, nunca de la URL. Todo se lee con el ámbito de la franja; a la vista
 * solo llegan los renglones de `getBandeja` (cada uno pasó por `aVisible`: ni `datos` ni el sueldo),
 * los hilos y el nombre del adjunto. Los hilos fallan fuerte: una bandeja con conversaciones a medias
 * no se muestra como si estuviera completa.
 */
export default async function TramitesPage() {
  const { email, perms, alcance, ambito } = await requireRrhhPerms()
  if (!puedeResolverTramites(perms.role)) redirect(destinoDePortada(perms.role, alcance.tipo))

  const hoy = fechaEnHonduras()
  const employeeId = await miColaboradorId(email)
  const actor = { email, employeeId, role: perms.role, canSeeCompensation: perms.canSeeCompensation }
  const { tramites, truncada } = await getBandeja(ambito, actor, hoy)
  const { comentarios, adjuntos } = await getHilosYAdjuntos(ambito, tramites.map(t => t.id))

  return (
    <div className="p-4 sm:p-6 space-y-5">
      <Migaja />
      <header>
        <h1 className="text-title text-brand-100">Trámites</h1>
        <p className="text-sm text-ink-60 mt-1 max-w-2xl">Lo que las personas le piden a RRHH. Nadie resuelve su propio trámite.</p>
      </header>
      <BandejaTramitesView tramites={tramites} comentarios={comentarios} adjuntos={adjuntos} miEmail={email} truncada={truncada} />
    </div>
  )
}
