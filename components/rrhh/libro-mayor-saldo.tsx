import { ArrowDownRight, ArrowUpRight, CalendarPlus, Hourglass, Upload } from 'lucide-react'
import { PERIODOS_ACUMULABLES, type Movimiento, type TipoMovimiento } from '@/lib/rrhh/saldo'

/**
 * El libro mayor del saldo: cada movimiento, en orden, con el saldo corriente.
 *
 * ── Por qué existe ──
 * La tabla de períodos responde CUÁNTO: cuánto le corresponde, cuánto tomó, cuánto queda. No
 * responde CÓMO SE MOVIÓ. Y el día en que a alguien se le venzan días, va a ver que su saldo bajó
 * sin haber pedido nada y no va a tener dónde leer por qué — el vencimiento es la única resta que
 * ocurre sola, y era justo la que no aparecía en ninguna pantalla.
 *
 * ── No se guarda ──
 * No hay tabla de movimientos. Esto se DERIVA de los mismos períodos y ausencias de los que sale
 * el saldo; de hecho el saldo disponible ES el último renglón de esta lista, calculado por el
 * mismo recorrido. Guardar el libro sería crear una segunda versión de la verdad que un día
 * discreparía de la primera, que es exactamente lo que el motor de saldo evita al no almacenar un
 * contador.
 *
 * Componente de SERVIDOR: sin estado y sin acciones. Es un extracto, no un formulario.
 */

interface Props {
  movimientos: readonly Movimiento[]
}

const ICONO: Record<TipoMovimiento, typeof ArrowUpRight> = {
  apertura: ArrowUpRight,
  carga_inicial: Upload,
  credito: CalendarPlus,
  toma: ArrowDownRight,
  vencimiento: Hourglass,
}

export function LibroMayorSaldo({ movimientos }: Props) {
  if (movimientos.length === 0) return null

  return (
    <section className="bg-ink-0 border border-brand-10 rounded-md overflow-x-auto">
      <header className="px-4 py-3 border-b border-brand-10 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-60">
          Cómo se movió mi saldo
        </h2>
        <span className="text-xs text-ink-40">
          En orden: el último renglón es tu saldo de hoy
        </span>
      </header>

      <table className="w-full text-sm min-w-[36rem]">
        <thead>
          <tr className="text-left text-xs text-ink-40 border-b border-brand-10">
            <th className="px-4 py-2 font-medium">Fecha</th>
            <th className="px-4 py-2 font-medium">Movimiento</th>
            <th className="px-4 py-2 font-medium text-right">Días</th>
            <th className="px-4 py-2 font-medium text-right">Saldo</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-brand-10">
          {movimientos.map((m, i) => {
            const Icono = ICONO[m.tipo]
            const suma = m.dias > 0
            return (
              <tr key={`${m.fecha}-${m.tipo}-${i}`}>
                <td className="px-4 py-2 text-ink-60 tabular-nums whitespace-nowrap align-top">
                  {m.fecha}
                </td>
                <td className="px-4 py-2 align-top">
                  <span className="flex items-start gap-2">
                    <Icono
                      className={`w-4 h-4 shrink-0 mt-0.5 ${suma ? 'text-success-150' : 'text-ink-40'}`}
                      strokeWidth={2}
                      aria-hidden
                    />
                    <span className="min-w-0">
                      <span className="block text-ink-100">{titulo(m)}</span>
                      {detalle(m) && (
                        <span className="block text-xs text-ink-40">{detalle(m)}</span>
                      )}
                      {m.motivo && <span className="block text-xs text-ink-60">{m.motivo}</span>}
                    </span>
                  </span>
                </td>
                <td className={`px-4 py-2 text-right tabular-nums align-top font-medium ${
                  suma ? 'text-success-150' : m.tipo === 'vencimiento' ? 'text-warning-150' : 'text-ink-100'
                }`}>
                  {suma ? '+' : ''}{m.dias}
                </td>
                {/*
                  Un saldo corriente en negativo no es un error de la pantalla: son días tomados
                  antes de que existiera un período que los respaldara —un adelanto— y la apertura
                  siguiente los salda. Se muestra como está en vez de recortarlo a cero, porque
                  recortarlo escondería el único renglón que explica el número de la tarjeta
                  "Tomados de más".
                */}
                <td className={`px-4 py-2 text-right tabular-nums align-top ${
                  m.saldo < 0 ? 'text-error-150 font-medium' : 'text-ink-60'
                }`}>
                  {m.saldo}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}

function titulo(m: Movimiento): string {
  switch (m.tipo) {
    case 'apertura':
      return `Cumpliste tu año de servicio ${m.periodo}`
    case 'carga_inicial':
      // El ajuste de la carga inicial puede restar, y de hecho es el caso más común: el Excel dice
      // menos días que el artículo 346 porque se tomaron vacaciones antes de que existiera el
      // sistema. Un solo texto para los dos signos diría "saldo declarado" al lado de un −4.
      return m.dias >= 0
        ? 'Días que Recursos Humanos declaró en la carga inicial'
        : 'Días usados antes del portal, declarados en la carga inicial'
    case 'credito':
      return 'Días por compensación que agregó Recursos Humanos'
    case 'toma':
      return m.hasta && m.hasta !== m.fecha
        ? `Vacaciones del ${m.fecha} al ${m.hasta}`
        : 'Vacaciones de un día'
    case 'vencimiento':
      return `Se vencieron los días del período ${m.periodo}`
  }
}

function detalle(m: Movimiento): string | null {
  if (m.tipo === 'toma') return null
  if (!m.rango) return null
  if (m.tipo === 'vencimiento') {
    // El límite sale de la constante y no del texto: si un día MPL confirma con su contador que se
    // acumulan tres períodos y no dos, cambiar la constante tiene que cambiar también lo que la
    // pantalla explica, o la explicación se vuelve mentira sin que nadie lo note.
    return `Cubría del ${m.rango.desde} al ${m.rango.hasta}. Solo se acumulan `
      + `${PERIODOS_ACUMULABLES} períodos: al abrirse uno nuevo, el más viejo se cae.`
  }
  if (m.tipo === 'carga_inicial') {
    return `Ajuste sobre el período ${m.rango.desde} a ${m.rango.hasta}, tomado del Excel`
  }
  return `Devengo del período ${m.rango.desde} a ${m.rango.hasta}`
}
