import { Dashboard } from '@/components/dashboard-dev/Dashboard'
import { hayToken, repoPorDefecto } from '@/lib/dashboard-dev/servicio'
import { llmConfigFromEnv } from '@/lib/dashboard-dev/report/llm'

export const dynamic = 'force-dynamic'

/**
 * Dashboard de desarrollo: estado del repositorio del portal, calculado en vivo desde GitHub.
 *
 * Vive bajo `/portales/admin`, cuyo layout ya exige `is_super_admin`; las APIs que consume
 * (`/api/admin/dashboard/*`) repiten esa exigencia porque `proxy.ts` no cubre `/api`.
 * Al navegador solo llegan banderas (hay token / hay IA), nunca los valores.
 */
export default function AdminDashboardPage() {
  return <Dashboard defaultRepo={repoPorDefecto()} hasToken={hayToken()} hasAi={Boolean(llmConfigFromEnv())} />
}
