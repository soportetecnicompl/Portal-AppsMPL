import type { ResultadosVista } from '@/lib/rrhh/evaluaciones/resultados-server'
import type { ResultadoPregunta } from '@/lib/rrhh/evaluaciones/resultados-lider'

/**
 * Resultados anónimos de la evaluación al líder. Compartida por el propio líder y por RRHH.
 *
 * Del servidor solo se importan TIPOS (los módulos son `server-only`). La vista pinta únicamente lo
 * que se le dio: con un resultado insuficiente o no disponible muestra el aviso y nada más (ni
 * números ni comentarios). No existe ningún dato de autoría que mostrar.
 */

const SIN_DATOS = 'Sin datos suficientes'
const NOTA_COMENTARIOS = 'Se muestran sin nombre y en orden aleatorio'

const fmt = (n: number) => String(n)

function Barras({ distribucion }: { distribucion: NonNullable<ResultadoPregunta['distribucion']> }) {
  const total = distribucion.reduce((a, d) => a + d.cantidad, 0)
  return (
    <ul className="space-y-1.5">
      {distribucion.map(d => {
        const pct = total > 0 ? Math.round((d.cantidad / total) * 100) : 0
        return (
          <li key={d.valor} className="space-y-0.5">
            <p className="text-xs text-ink-100">{`Nivel ${d.etiqueta}: ${d.cantidad}`}</p>
            <div aria-hidden className="h-2 w-full rounded-full bg-ink-10">
              <div className="h-2 rounded-full bg-brand-100" style={{ width: `${pct}%` }} />
            </div>
          </li>
        )
      })}
    </ul>
  )
}

function Tarjeta({ p }: { p: ResultadoPregunta }) {
  return (
    <article aria-label={p.texto} className="bg-ink-0 border border-brand-10 rounded-md p-4 space-y-3">
      <p className="text-sm font-medium text-ink-100">{p.texto}</p>
      {p.tipo === 'texto' ? (
        <p className="text-xs text-ink-60">Las respuestas escritas están en Comentarios</p>
      ) : p.promedio === null || p.distribucion === null ? (
        <p className="text-sm text-ink-60">{SIN_DATOS}</p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-brand-100">{`Promedio: ${fmt(p.promedio)}`}</p>
          <Barras distribucion={p.distribucion} />
        </div>
      )}
    </article>
  )
}

export function ResultadosLiderView({ datos, titulo }: { datos: ResultadosVista; titulo?: string }) {
  const { ciclo, lider, resultado } = datos
  const encabezado = (
    <header className="space-y-1">
      <h1 className="text-title text-brand-100">{titulo ?? `Resultados de ${lider.nombre}`}</h1>
      <p className="text-sm text-ink-60">{lider.nombre}</p>
      <p className="text-sm text-ink-60">{ciclo.nombre}</p>
    </header>
  )

  if ('disponible' in resultado || !resultado.suficiente) {
    return (
      <div className="max-w-3xl mx-auto space-y-6">
        {encabezado}
        <p role="status" className="text-sm text-ink-100 bg-ink-10 rounded-md px-4 py-3">{resultado.mensaje}</p>
      </div>
    )
  }

  const conComentarios = resultado.secciones
    .flatMap(s => s.preguntas)
    .filter(p => p.comentarios.length > 0)
  const hayOcultos = resultado.secciones.some(s => s.preguntas.some(p => p.comentariosOcultos > 0))

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {encabezado}
      <p className="text-sm font-medium text-ink-100">
        {resultado.respondieron === 1 ? '1 persona respondió' : `${resultado.respondieron} personas respondieron`}
      </p>

      {resultado.secciones.map((s, i) => (
        <section key={s.seccion} aria-labelledby={`res-sec-${i}`} className="space-y-3">
          <div className="space-y-0.5">
            <h2 id={`res-sec-${i}`} className="text-subtitle text-brand-100">{s.seccion}</h2>
            {!s.preguntas.every(p => p.tipo === 'texto') && (
              <p className="text-sm text-ink-60">
                {s.promedio === null ? `Promedio de la sección: ${SIN_DATOS.toLowerCase()}` : `Promedio de la sección: ${fmt(s.promedio)}`}
              </p>
            )}
          </div>
          {s.preguntas.map(p => <Tarjeta key={p.preguntaId} p={p} />)}
        </section>
      ))}

      {hayOcultos && (
        <p role="note" className="text-xs text-ink-60 bg-ink-10 rounded-md px-4 py-3">
          Algunos comentarios no se muestran: una pregunta se enseña con sus comentarios solo si al menos 3
          personas la contestaron. Así nadie se reconoce por su forma de escribir.
        </p>
      )}

      {conComentarios.length > 0 && (
        <section aria-labelledby="res-comentarios" className="space-y-3">
          <div className="space-y-0.5">
            <h2 id="res-comentarios" className="text-subtitle text-brand-100">Comentarios</h2>
            <p className="text-xs text-ink-60">{NOTA_COMENTARIOS}</p>
          </div>
          {conComentarios.map(p => (
            <div key={p.preguntaId} className="space-y-1.5">
              <h3 className="text-sm font-medium text-ink-100">{p.texto}</h3>
              <ul className="space-y-1.5">
                {p.comentarios.map((c, i) => (
                  <li key={i} className="text-sm text-ink-100 whitespace-pre-wrap bg-ink-0 border border-brand-10 rounded-md px-4 py-3">{c}</li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}
    </div>
  )
}
