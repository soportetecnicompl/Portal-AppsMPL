import { Lock, MessageSquareText } from 'lucide-react'
import { EstadoVacio } from '@/components/ui/estado-vacio'
import { fechaCorta } from '@/lib/formato'
import {
  CLAVE_OTROS,
  type ComentariosPregunta, type ResultadoCorte, type ResultadoEquipo, type ResultadosPulse, type ResumenPregunta,
} from '@/lib/rrhh/pulse/agregados'
import type { VistaResultados } from '@/lib/rrhh/pulse/resultados-server'
import { ETIQUETA_ESTADO } from '@/lib/rrhh/pulse/rondas'

/**
 * Los resultados de una ronda del Pulse. No decide nada: pinta lo que `VistaResultados` trae, que
 * ya pasó por el umbral y la supresión en el servidor. Un corte oculto no trae cifras, así que acá
 * no hay ninguna que esconder: solo se dice "Grupo menor al mínimo", sin número, barra ni pista del
 * tamaño. Los grupos ocultos de un nivel llegan juntos en UNA entrada sin nombre ("Otros grupos
 * (menores al mínimo)"), al final. Con la ronda abierta o sin mezclar no se pinta ninguna cifra.
 */
export function ResultadosPulseView({ vista }: { vista: VistaResultados }) {
  const { ronda } = vista
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-title text-brand-100">{ronda.nombre}</h1>
        <p className="text-sm text-ink-60 mt-1">
          {fecha(ronda.abre)} al {fecha(ronda.cierra)} · {ETIQUETA_ESTADO[ronda.estado]}
        </p>
      </header>
      <Cuerpo vista={vista} />
    </div>
  )
}

/** Una fecha ISO del día (sin hora) en formato corto; al mediodía UTC para no correrse de día. */
function fecha(iso: string | null): string {
  return iso ? fechaCorta(`${iso}T12:00:00Z`) : '—'
}

function Cuerpo({ vista }: { vista: VistaResultados }) {
  if (!vista.terminada) {
    return (
      <div className="space-y-3">
        <p data-estado="abierta" className="bg-ink-0 border border-brand-10 rounded-md px-4 py-3 text-sm text-ink-100 max-w-2xl flex items-start gap-2">
          <Lock className="w-4 h-4 mt-0.5 shrink-0 text-ink-40" strokeWidth={2} aria-hidden />
          <span>
            Esta encuesta sigue abierta. Los resultados se muestran cuando termina para que nadie pueda deducir qué respondió quien llegó último.
          </span>
        </p>
        {vista.tipo === 'empresa' && (
          <p className="text-sm text-ink-60">
            Participación hasta ahora: {vista.participaciones} {vista.participaciones === 1 ? 'respuesta' : 'respuestas'}.
          </p>
        )}
      </div>
    )
  }
  if (vista.preparando) {
    return (
      <EstadoVacio
        icono={Lock}
        titulo="Las respuestas se están preparando. Vuelve a intentarlo en unos minutos."
      />
    )
  }
  if (vista.tipo === 'empresa') return vista.resultados && <ResultadosEmpresa r={vista.resultados} />
  return vista.resultado && <ResultadosEquipo r={vista.resultado} />
}

function ResultadosEmpresa({ r }: { r: ResultadosPulse }) {
  const nivel = r.corte === 'departamento' ? 'departamento' : 'sede'
  return (
    <div className="space-y-5">
      <TarjetaCorte corte={r.total} nivel={2} id="corte-total" />
      {r.cortes.length > 0 && (
        <section aria-labelledby="resultados-por-corte" className="space-y-2">
          <h2 id="resultados-por-corte" className="text-subtitle text-brand-100">Resultados por {nivel}</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {r.cortes.map((c, i) => <TarjetaCorte key={c.clave} corte={c} nivel={3} id={`corte-${enLetras(i)}`} />)}
          </div>
        </section>
      )}
      <Comentarios comentarios={r.comentarios} />
    </div>
  )
}

function ResultadosEquipo({ r }: { r: ResultadoEquipo }) {
  return (
    <div className="space-y-5">
      <TarjetaCorte corte={r.equipo} nivel={2} id="corte-equipo" />
      <Comentarios comentarios={r.comentarios} />
    </div>
  )
}

function Titulo({ nivel, id, children }: { nivel: 2 | 3; id: string; children: string }) {
  const clases = 'text-subtitle text-brand-100'
  return nivel === 2
    ? <h2 id={id} className={clases}>{children}</h2>
    : <h3 id={id} className={clases}>{children}</h3>
}

/** El índice en letras: el id del DOM no lleva dato alguno del corte, ni siquiera un dígito. */
function enLetras(i: number): string {
  return String(i).replace(/\d/g, d => 'abcdefghij'[Number(d)] ?? 'x')
}

function TarjetaCorte({ corte, nivel, id }: { corte: ResultadoCorte; nivel: 2 | 3; id: string }) {
  const caja = 'bg-ink-0 border border-brand-10 rounded-md px-4 py-3'
  if (!corte.visible) {
    return (
      <section aria-labelledby={id} className={caja}>
        <Titulo nivel={nivel} id={id}>{corte.etiqueta}</Titulo>
        <p className="text-xs text-ink-60 mt-1 flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
          {corte.clave === CLAVE_OTROS ? 'Sin cifras, para que nadie pueda ser identificado' : 'Grupo menor al mínimo'}
        </p>
      </section>
    )
  }
  const detalle = corte.preguntas.filter((p): p is Extract<ResumenPregunta, { visible: true }> => p.visible)
  return (
    <section aria-labelledby={id} className={caja}>
      <Titulo nivel={nivel} id={id}>{corte.etiqueta}</Titulo>
      <p className="text-xs text-ink-60 mt-1">
        {`${corte.respuestas} respuestas${corte.tasa !== null ? ` · ${corte.tasa} % de participación` : ''}`}
      </p>
      <table className="w-full text-sm mt-3">
        <caption className="sr-only">Resultados por pregunta de {corte.etiqueta}</caption>
        <thead>
          <tr className="text-left text-xs text-ink-60 border-b border-brand-10">
            <th scope="col" className="py-1.5 font-medium">Pregunta</th>
            <th scope="col" className="py-1.5 font-medium">Resultado</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-brand-10">
          {corte.preguntas.map(p => (
            <tr key={p.orden}>
              <th scope="row" className="py-2 pr-3 text-ink-100 font-normal text-left">{p.texto}</th>
              <td className="py-2 text-ink-100">{resultadoDe(p)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {detalle.map(p => <Distribucion key={p.orden} p={p} />)}
    </section>
  )
}

function resultadoDe(p: ResumenPregunta): string {
  if (!p.visible) return 'Pocas respuestas'
  if (p.tipo === 'enps' && p.enps) {
    const signo = p.enps.valor > 0 ? '+' : ''
    return `eNPS ${signo}${p.enps.valor} (${p.enps.promotores} promotores, ${p.enps.detractores} detractores)`
  }
  return `${p.promedio.toFixed(1)} de ${p.tipo === 'enps' ? 10 : 5}`
}

/** La distribución: el número de cada valor está en el texto; la barra solo lo acompaña. */
function Distribucion({ p }: { p: Extract<ResumenPregunta, { visible: true }> }) {
  const minimo = p.tipo === 'escala' ? 1 : 0
  const mayor = Math.max(1, ...p.distribucion)
  return (
    <details className="mt-3">
      <summary className="text-xs text-ink-60 cursor-pointer">Ver distribución: {p.texto}</summary>
      <table className="w-full text-xs mt-2">
        <caption className="sr-only">Distribución de respuestas: {p.texto}</caption>
        <thead>
          <tr className="text-left text-ink-60 border-b border-brand-10">
            <th scope="col" className="py-1 font-medium">{p.tipo === 'escala' ? 'Valor (1 a 5)' : 'Valor (0 a 10)'}</th>
            <th scope="col" className="py-1 font-medium">Respuestas</th>
            <th scope="col" className="py-1 font-medium"><span className="sr-only">Proporción</span></th>
          </tr>
        </thead>
        <tbody>
          {p.distribucion.map((cantidad, i) => (
            <tr key={i}>
              <th scope="row" className="py-1 pr-2 text-ink-100 font-normal text-left">{minimo + i}</th>
              <td className="py-1 pr-2 text-ink-100">{cantidad}</td>
              <td className="py-1 w-1/2">
                <div aria-hidden className="h-2 rounded-sm bg-brand-10">
                  <div className="h-2 rounded-sm bg-brand-60" style={{ width: `${Math.round((cantidad / mayor) * 100)}%` }} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  )
}

function Comentarios({ comentarios }: { comentarios: ComentariosPregunta[] }) {
  const conAlgo = comentarios.filter(c => c.comentarios.length > 0)
  if (conAlgo.length === 0) return null
  return (
    <section aria-labelledby="comentarios-ronda" className="space-y-3">
      <h2 id="comentarios-ronda" className="text-subtitle text-brand-100 flex items-center gap-1.5">
        <MessageSquareText className="w-4 h-4 text-brand-60" strokeWidth={2} aria-hidden />
        Comentarios
      </h2>
      <p className="text-xs text-ink-60">Sin nombre ni grupo, y en orden alfabético: no en el orden en que llegaron.</p>
      {conAlgo.map(c => (
        <div key={c.orden} className="bg-ink-0 border border-brand-10 rounded-md px-4 py-3">
          <h3 className="text-sm text-ink-100 font-medium mb-2" id={`comentarios-${c.orden}`}>{c.texto}</h3>
          <ul aria-labelledby={`comentarios-${c.orden}`} className="space-y-1.5">
            {c.comentarios.map((t, i) => (
              <li key={i} className="text-sm text-ink-100 whitespace-pre-wrap">{t}</li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}
