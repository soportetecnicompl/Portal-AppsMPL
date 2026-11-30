import { CheckCircle2, XCircle, MinusCircle } from 'lucide-react'
import { estadoDeVariables, VARIABLES } from '@/lib/operacion/variables'

/**
 * Qué variables de entorno le faltan a ESTE despliegue.
 *
 * Esta página no muestra NI UN VALOR, y no es un descuido de alcance: es exactamente la lista de
 * dónde están las llaves del sistema. `SUPABASE_SERVICE_ROLE_KEY`, `AUTH_SECRET`,
 * `GOOGLE_SA_PRIVATE_KEY`, `N8N_WEBHOOK_SECRET`, `CRON_SECRET`. Solo sí o no.
 *
 * Vive bajo `/portales/admin`, cuyo layout ya exige `is_super_admin`.
 *
 * ── Por qué hace falta ──
 *
 * Todas las variables de este portal fallan en silencio. Sin `RESEND_API_KEY` no sale un correo y
 * nada se queja; sin `CRON_SECRET` los dos cron devuelven 503 todos los días y eso solo se ve en
 * los logs de Vercel. Hasta ahora no había ninguna forma de preguntarle al portal qué le falta.
 */
export default function AdminSaludPage() {
  const estado = estadoDeVariables()
  const faltanReclamables = estado.filter(e => e.reclamable && !e.puesta)
  const plataforma = VARIABLES.filter(v => v.origen === 'plataforma')

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-xl font-bold text-brand-100">Salud de la configuración</h1>
        <p className="text-sm text-ink-40 mt-0.5">
          {estado.length} variables que pone una persona ·{' '}
          {faltanReclamables.length === 0
            ? 'no falta ninguna de las que hacen falta'
            : `${faltanReclamables.length} sin poner`}
          {' — '}acá no se muestra ningún valor, solo si está o no
        </p>
      </div>

      {faltanReclamables.length > 0 && (
        <div className="mb-6 rounded-md border border-error-100 bg-error-10 p-4">
          <p className="text-sm font-semibold text-error-150">
            Faltan {faltanReclamables.length}, y ninguna de estas avisa sola cuando falta
          </p>
          <ul className="mt-2 space-y-1">
            {faltanReclamables.map(({ variable }) => (
              <li key={variable.nombre} className="text-sm text-ink-70">
                <span className="font-mono text-xs">{variable.nombre}</span> — {variable.rompe}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="rounded-md border border-brand-10 bg-ink-0 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-page text-left">
            <tr>
              <th className="px-4 py-2 font-semibold text-ink-70">Variable</th>
              <th className="px-4 py-2 font-semibold text-ink-70 w-28">Estado</th>
              <th className="px-4 py-2 font-semibold text-ink-70">Qué se rompe si falta</th>
            </tr>
          </thead>
          <tbody>
            {estado.map(({ variable, puesta, reclamable }) => (
              <tr key={variable.nombre} className="border-t border-brand-10 align-top">
                <td className="px-4 py-2.5">
                  <span className="font-mono text-xs text-ink-100">{variable.nombre}</span>
                  <p className="text-xs text-ink-40 mt-0.5">La lee: {variable.lee}</p>
                </td>
                <td className="px-4 py-2.5">
                  {puesta ? (
                    <span className="inline-flex items-center gap-1.5 text-xs text-success-150">
                      <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Puesta
                    </span>
                  ) : reclamable ? (
                    <span className="inline-flex items-center gap-1.5 text-xs text-error-150">
                      <XCircle className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Falta
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs text-ink-40">
                      <MinusCircle className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Sin poner
                    </span>
                  )}
                </td>
                <td className="px-4 py-2.5 text-xs text-ink-70">{variable.rompe}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-ink-40 mt-4">
        Las que pone la plataforma no se listan arriba porque nunca faltan:{' '}
        {plataforma.map(v => v.nombre).join(', ')}. El catálogo completo vive en{' '}
        <span className="font-mono">lib/operacion/variables.ts</span>, y un guardián impide que se
        atrase respecto de lo que el código lee.
      </p>
    </div>
  )
}
