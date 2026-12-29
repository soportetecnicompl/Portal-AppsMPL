import { redirect } from 'next/navigation'
import { fechaEnHonduras } from '@/lib/fechas'
import { miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { getColaboradores } from '@/lib/rrhh/queries'
import { leerPadronVisible } from '@/lib/rrhh/padron-visible-server'
import { destinoDePortada } from '@/lib/rrhh/portada'
import { getCreditos } from '@/lib/rrhh/creditos-server'
import { estadoInicial, puedeRegistrarCreditos, puedeResolverCreditos, puedeResolverEste, type Credito } from '@/lib/rrhh/creditos'
import { CreditoFormulario } from '@/components/rrhh/credito-formulario'
import { CreditosLista, type CreditoEnPantalla } from '@/components/rrhh/creditos-lista'

/**
 * Días de vacaciones por horas o días extra trabajados. RRHH los agrega y resuelve lo que piden las
 * jefaturas; la jefatura los pide para su equipo o para sí. El resto de la gestión solo mira, y el
 * colaborador ve los suyos en su saldo.
 */
export default async function CompensacionPage() {
  const { email, perms, alcance, ambito } = await requireRrhhPerms()
  if (alcance.tipo === 'propio') redirect(destinoDePortada(perms.role, alcance.tipo))

  const registra = puedeRegistrarCreditos(perms.role)
  const resuelve = puedeResolverCreditos(perms.role)
  const [miId, creditos, padron, activos] = await Promise.all([
    miColaboradorId(email),
    getCreditos(ambito, alcance),
    leerPadronVisible(ambito, alcance),
    registra ? getColaboradores(ambito, alcance) : [],
  ])

  const enPantalla = (c: Credito): CreditoEnPantalla => ({
    ...c,
    persona: padron.get(c.employee_id)?.nombre || 'Sin nombre',
    puedeResolver: puedeResolverEste(perms.role, miId, c.employee_id),
  })

  return (
    <div className="p-6 space-y-5">
      <header>
        <h1 className="text-title text-brand-100">Días por compensación</h1>
        <p className="text-sm text-ink-60 mt-1 max-w-3xl">
          Días de vacaciones que se suman por horas o días extra trabajados. No se vencen y se usan
          después de los días de cada período.
          {registra && !resuelve && ' Tu solicitud se suma al saldo cuando Recursos Humanos la aprueba.'}
        </p>
      </header>

      {registra && (
        <section className="bg-ink-0 border border-brand-10 rounded-md">
          <h2 className="px-4 py-3 text-sm font-medium text-ink-100 border-b border-brand-10">
            {resuelve ? 'Agregar días' : 'Pedir días para mi equipo o para mí'}
          </h2>
          <CreditoFormulario
            personas={activos.map(c => ({
              id: c.id,
              nombre: `${c.first_name} ${c.last_name}`.trim(),
              directo: estadoInicial(perms.role, miId, c.id) === 'aprobada',
            }))}
            hoy={fechaEnHonduras()}
          />
        </section>
      )}

      <section className="bg-ink-0 border border-brand-10 rounded-md">
        <h2 className="px-4 py-3 text-sm font-medium text-ink-100 border-b border-brand-10">
          Por aprobar{creditos.pendientes.length > 0 && ` (${creditos.pendientes.length})`}
        </h2>
        <CreditosLista creditos={creditos.pendientes.map(enPantalla)} vacio="No hay solicitudes por aprobar." etiqueta="Por aprobar" />
      </section>

      <section className="bg-ink-0 border border-brand-10 rounded-md">
        <h2 className="px-4 py-3 text-sm font-medium text-ink-100 border-b border-brand-10">Historial</h2>
        <CreditosLista creditos={creditos.historial.map(enPantalla)} vacio="Todavía no hay días registrados." etiqueta="Historial" />
      </section>
    </div>
  )
}
