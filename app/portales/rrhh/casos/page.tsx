import { requireCasos } from '@/lib/rrhh/casos/guard-casos'
import { getBandeja, getMisCasos } from '@/lib/rrhh/casos/casos-server'
import { CasosInicio } from '@/components/rrhh/casos/casos-inicio'
import { Migaja } from '@/components/migaja'

/**
 * Casos: la entrada es la misma para todos (estar en el menú no dice nada). La puerta es
 * `requireCasos`, no el rol ni `alcanceVe` (que aquí es true siempre): quién ve un caso lo decide su
 * relación con el caso. Aquí se lee lo que la sesión reportó CON SU NOMBRE y su bandeja de RRHH (los
 * casos con los que tiene relación de receptor, gestor, respaldo o designado); a la vista llegan las
 * proyecciones `MiCasoEnLista` y `FilaBandeja`, nunca una fila del servidor. Leer la bandeja no abre
 * ningún caso ni deja rastro: eso pasa solo con el clic en "Abrir".
 */
export default async function CasosPage() {
  const ctx = await requireCasos()
  const [misCasos, bandeja] = await Promise.all([getMisCasos(ctx), getBandeja(ctx)])

  return (
    <div className="p-4 sm:p-6 space-y-5">
      <Migaja />
      <header>
        <h1 className="text-title text-brand-100">Casos</h1>
        <p className="text-sm text-ink-60 mt-1 max-w-2xl">
          Reporta una queja, un conflicto o un acoso a Recursos Humanos, con tu nombre o de forma anónima, y sigue lo que pasa con él.
        </p>
      </header>
      <CasosInicio misCasos={misCasos} bandeja={bandeja} />
    </div>
  )
}
