import { Columns2, EyeOff } from 'lucide-react'
import type { FilaComparada } from '@/lib/rrhh/autoevaluacion'

/**
 * Las dos columnas —lo que puso la jefatura y lo que puso la persona— renglón por renglón.
 *
 * ── Lo que hace útil esta pantalla no son los números, son las diferencias ──
 * Doce renglones con dos cifras cada uno no se leen. Lo que hace productiva la reunión son las dos
 * o tres competencias donde no coinciden, así que van arriba y con nombre propio. El resto queda
 * abajo, completo, para quien quiera mirarlo.
 *
 * ── Cuándo NO se muestra ──
 * Cuando la política dice que la jefatura no ve la autoevaluación hasta enviar la suya. Y ahí no
 * se dibuja un bloque vacío: se dice que existe y que se va a ver al enviar. Saber que la persona
 * ya se autoevaluó es un dato útil —significa que se puede avanzar— y no revela ninguna nota.
 *
 * Componente de SERVIDOR: no tiene estado ni acciones. Es una lectura.
 */

export function ComparacionEvaluacion({
  filas, mayores, velada, autoevaluacionEnviada, soloLectura = false,
}: {
  filas: readonly FilaComparada[]
  /** Las competencias donde más difieren. Sale de `mayoresDiferencias`. */
  mayores: readonly FilaComparada[]
  /** True cuando la política esconde las notas de la persona hasta enviar la evaluación. */
  velada: boolean
  autoevaluacionEnviada: boolean
  /** Flujo anterior solo para consulta: «cuando envíes la tuya» ya no es posible. */
  soloLectura?: boolean
}) {
  if (velada) {
    return (
      <div className="bg-page border border-brand-10 rounded-sm px-3 py-2.5 flex items-start gap-2">
        <EyeOff className="w-4 h-4 text-ink-40 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
        <p className="text-xs text-ink-60 leading-relaxed">
          {autoevaluacionEnviada && soloLectura
            ? 'La autoevaluación de esta persona no se muestra porque la evaluación no se completó en el flujo anterior.'
            : autoevaluacionEnviada
            ? 'Esta persona ya envió su autoevaluación. Vas a poder verla cuando envíes la tuya: ' +
              'así tu criterio no queda anclado por el de ella.'
            : 'Esta persona todavía no envió su autoevaluación.'}
        </p>
      </div>
    )
  }

  if (filas.length === 0) return null

  return (
    <div className="space-y-3">
      {mayores.length > 0 && (
        <div className="bg-info-10 border border-info-150/25 rounded-sm px-3 py-2.5">
          <p className="text-xs font-semibold text-ink-100 mb-1.5 flex items-center gap-1.5">
            <Columns2 className="w-3.5 h-3.5 text-info-150" strokeWidth={2} aria-hidden />
            Donde más difieren
          </p>
          <ul className="space-y-1">
            {mayores.map(f => (
              <li key={f.competencia} className="text-xs text-ink-60 leading-relaxed">
                <strong className="text-ink-100">{f.competencia}</strong>:{' '}
                {/*
                  Se dice en palabras y no sólo con el signo. "+2" obliga a recordar cuál lado es
                  cuál; "se puso 2 puntos más" se entiende sin pensarlo.
                */}
                la persona se puso{' '}
                <strong className="text-ink-100">
                  {Math.abs(f.diferencia!)} {Math.abs(f.diferencia!) === 1 ? 'punto' : 'puntos'}{' '}
                  {f.diferencia! > 0 ? 'más' : 'menos'}
                </strong>{' '}
                ({f.colaborador} contra {f.evaluador})
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm min-w-[30rem]">
          <thead>
            <tr className="text-left text-[10px] uppercase tracking-wide text-brand-60 border-b border-brand-10">
              <th className="py-2 font-semibold">Competencia</th>
              <th className="py-2 font-semibold text-center w-24">Jefatura</th>
              <th className="py-2 font-semibold text-center w-24">La persona</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-brand-10">
            {filas.map(f => (
              <tr key={f.competencia}>
                <td className="py-2 pr-3 text-ink-100 align-top">
                  {f.competencia}
                  {(f.comentarioEvaluador || f.comentarioColaborador) && (
                    <span className="block text-xs text-ink-40 mt-0.5">
                      {f.comentarioEvaluador && <span className="block">Jefatura: {f.comentarioEvaluador}</span>}
                      {f.comentarioColaborador && <span className="block">La persona: {f.comentarioColaborador}</span>}
                    </span>
                  )}
                </td>
                <td className="py-2 text-center tabular-nums text-ink-100">{f.evaluador ?? '—'}</td>
                {/*
                  La celda se destaca sólo cuando hay diferencia. Colorear las coincidencias también
                  haría que el ojo dejara de distinguir dónde mirar, que es para lo único que sirve
                  esta tabla.
                */}
                <td className={`py-2 text-center tabular-nums ${
                  f.diferencia !== null && f.diferencia !== 0
                    ? 'text-warning-200 font-semibold bg-warning-10'
                    : 'text-ink-100'
                }`}>
                  {f.colaborador ?? '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
