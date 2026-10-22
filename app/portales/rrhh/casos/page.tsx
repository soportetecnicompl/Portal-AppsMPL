import { requireCasos, type ContextoCasos } from '@/lib/rrhh/casos/guard-casos'
import { getBandeja, getMisCasos } from '@/lib/rrhh/casos/casos-server'
import { registrarFallo } from '@/lib/rrhh/casos/registro'
import type { FilaBandeja } from '@/lib/rrhh/casos/tipos'
import { CasosInicio } from '@/components/rrhh/casos/casos-inicio'
import { Migaja } from '@/components/migaja'

/**
 * Casos: la entrada es la misma para todos (estar en el menú no dice nada). La puerta es
 * `requireCasos`, no el rol ni `alcanceVe` (que aquí es true siempre): quién ve un caso lo decide su
 * relación con el caso. Aquí se lee lo que la sesión reportó CON SU NOMBRE y su bandeja de RRHH (los
 * casos con los que tiene relación de receptor, gestor, respaldo o designado); a la vista llegan las
 * proyecciones `MiCasoEnLista` y `FilaBandeja`, nunca una fila del servidor. Leer la bandeja no abre
 * ningún caso ni deja rastro: eso pasa solo con el clic en "Abrir".
 *
 * Si la bandeja no se puede leer (p. ej. el organigrama llega vacío), la portada sigue para quien
 * solo quiere reportar: aviso genérico en su lugar y solo la etapa en el registro, nunca el error.
 */
export default async function CasosPage() {
  const ctx = await requireCasos()
  const [misCasos, bandeja] = await Promise.all([getMisCasos(ctx), bandejaOFallo(ctx)])

  return (
    <div className="p-4 sm:p-6 space-y-5">
      <Migaja />
      <header>
        <h1 className="text-title text-brand-100">Casos</h1>
        <p className="text-sm text-ink-60 mt-1 max-w-2xl">
          Reporta una queja, un conflicto o un acoso a Recursos Humanos, con tu nombre o de forma anónima, y sigue lo que pasa con él.
        </p>
      </header>
      <CasosInicio misCasos={misCasos} bandeja={bandeja ?? []} bandejaFallo={bandeja === null} />
    </div>
  )
}

/** La bandeja, o null si no se pudo leer (queda solo la etapa). */
async function bandejaOFallo(ctx: ContextoCasos): Promise<FilaBandeja[] | null> {
  try {
    return await getBandeja(ctx)
  } catch {
    registrarFallo('bandeja')
    return null
  }
}
