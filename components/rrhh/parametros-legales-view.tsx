'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CircleCheck, Scale, TriangleAlert } from 'lucide-react'
import type { ParametroLegal } from '@/lib/rrhh/incapacidades'
import {
  ETIQUETA_UNIDAD_PARAMETRO, UNIDADES_PARAMETRO, loQueFalta, type Intencion,
} from '@/lib/rrhh/parametros'
import { cargarParametroLegal } from '@/lib/rrhh/parametros-actions'
import { Button } from '@/components/ui/button'

/**
 * Los parámetros legales, cargables desde el portal.
 *
 * ── Qué cambia y qué NO ──
 * Esta pantalla saca el SQL Editor del medio. No cambia de dónde salen los números: los sigue
 * diciendo quien tiene la norma (Recursos Humanos), y queda citada. Por eso la fuente es un campo obligatorio y no un
 * comentario opcional — un parámetro legal sin la norma de la que sale no se puede revisar después,
 * y si no se sabe de dónde viene, lo correcto es dejarlo sin confirmar.
 *
 * ── La pregunta que la pantalla obliga a contestar ──
 * Cuando el parámetro ya tiene valor, cambiarlo puede ser dos cosas muy distintas: se tecleó mal
 * (nunca rigió el número viejo) o la norma cambió (rigió de verdad hasta cierta fecha). Ninguna
 * pantalla puede adivinar cuál; sólo lo sabe quien carga el dato. Elegir mal corrompe el cálculo
 * de un período pasado, así que se pregunta en vez de suponer.
 */

const INP = 'px-2.5 py-1.5 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand'

const ETIQUETAS: Record<string, string> = {
  'incapacidad.enfermedad.dias_patrono': 'Enfermedad — días que paga el patrono',
  'incapacidad.maternidad.dias_patrono': 'Maternidad (casos anteriores) — días que paga el patrono',
  'incapacidad.prenatal.dias_patrono': 'Prenatal — días que paga el patrono',
  'incapacidad.postnatal.dias_patrono': 'Postnatal — días que paga el patrono',
  'incapacidad.riesgo_profesional.dias_patrono': 'Riesgo profesional — días que paga el patrono',
}

interface Borrador {
  valor: string
  unidad: string
  fuente: string
  nota: string
  intencion: Intencion
  vigenteDesde: string
}

export function ParametrosLegalesView({
  parametros, puedeEditar,
}: {
  /** TODAS las vigencias, para poder mostrar la historia. La abierta es la que se edita. */
  parametros: ParametroLegal[]
  puedeEditar: boolean
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [aviso, setAviso] = useState<{ msg: string; ok: boolean } | null>(null)
  const [borradores, setBorradores] = useState<Record<string, Borrador>>({})

  const abiertas = parametros.filter(p => p.vigente_hasta === null)
  if (abiertas.length === 0) return null

  function borradorDe(p: ParametroLegal): Borrador {
    return borradores[p.clave] ?? {
      valor: p.valor === null ? '' : String(p.valor),
      unidad: p.unidad,
      fuente: p.fuente,
      nota: p.nota,
      intencion: 'corregir',
      vigenteDesde: '',
    }
  }

  function tocar(p: ParametroLegal, campo: keyof Borrador, v: string) {
    setBorradores(b => ({ ...b, [p.clave]: { ...borradorDe(p), [campo]: v } }))
  }

  function guardar(p: ParametroLegal) {
    const b = borradorDe(p)
    setAviso(null)
    startTransition(async () => {
      const r = await cargarParametroLegal(
        p.clave,
        {
          valor: b.valor.trim() === '' ? null : Number(b.valor),
          unidad: b.unidad,
          fuente: b.fuente,
          nota: b.nota,
          vigenteDesde: b.vigenteDesde,
        },
        b.intencion,
      )
      if (!r.ok) { setAviso({ msg: r.error, ok: false }); return }
      setAviso({ msg: 'Parámetro guardado', ok: true })
      setBorradores(prev => {
        const { [p.clave]: _, ...resto } = prev
        return resto
      })
      router.refresh()
    })
  }

  return (
    <section className="bg-ink-0 border border-brand-10 rounded-md overflow-hidden">
      <div className="px-4 py-3 border-b border-brand-10">
        <h2 className="text-subtitle text-brand-100 flex items-center gap-1.5">
          <Scale className="w-4 h-4 text-brand-60" strokeWidth={2} aria-hidden />
          Parámetros legales
        </h2>
        <p className="text-xs text-ink-60 mt-0.5 leading-relaxed max-w-3xl">
          Cuántos días de una incapacidad paga el patrono antes de que entre el subsidio del IHSS.
          Los confirma Recursos Humanos con la norma en la mano: acá sólo se cargan. Mientras un parámetro
          esté sin confirmar, la pantalla de incapacidades registra el caso y avisa, en vez de
          repartir con un número inventado.
        </p>
      </div>

      {aviso && (
        <div className={`flex items-start gap-2 px-4 py-2.5 text-sm border-b ${
          aviso.ok ? 'bg-success-10 text-success-200 border-success-150/25'
                   : 'bg-error-10 text-error-150 border-error-150/25'
        }`} role="status">
          {aviso.ok ? <CircleCheck className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
                    : <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />}
          <span className="leading-relaxed">{aviso.msg}</span>
        </div>
      )}

      <ul className="divide-y divide-brand-10">
        {abiertas.map(p => {
          const b = borradorDe(p)
          const sucio = borradores[p.clave] !== undefined
          const falta = loQueFalta(p)
          // La historia: las vigencias ya cerradas de esta misma clave.
          const cerradas = parametros
            .filter(x => x.clave === p.clave && x.vigente_hasta !== null)
            .sort((a, b2) => b2.vigente_desde.localeCompare(a.vigente_desde))
          // Versionar sólo tiene sentido cuando YA hay un número que rigió.
          const puedeVersionar = p.valor !== null

          return (
            <li key={p.clave} className="px-4 py-4 space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm text-ink-100 font-medium">{ETIQUETAS[p.clave] ?? p.clave}</p>
                {falta
                  ? <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-warning-10 text-warning-150">{falta}</span>
                  : <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-success-10 text-success-150">
                      {p.valor} {ETIQUETA_UNIDAD_PARAMETRO[p.unidad as 'dias_habiles'] ?? p.unidad} · rige desde {p.vigente_desde}
                    </span>}
              </div>

              {!puedeEditar ? (
                <p className="text-xs text-ink-60">{p.fuente || 'Sin fuente registrada'}</p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    <label className="text-xs text-ink-60">
                      <span className="block mb-1">Días</span>
                      <input type="number" min={0} className={`${INP} w-24`} placeholder="Sin confirmar"
                             value={b.valor} onChange={e => tocar(p, 'valor', e.target.value)} />
                    </label>
                    <label className="text-xs text-ink-60">
                      <span className="block mb-1">Contados como</span>
                      <select className={INP} value={b.unidad}
                              onChange={e => tocar(p, 'unidad', e.target.value)}>
                        {UNIDADES_PARAMETRO.map(u => (
                          <option key={u} value={u}>{ETIQUETA_UNIDAD_PARAMETRO[u]}</option>
                        ))}
                      </select>
                    </label>
                    <label className="text-xs text-ink-60 flex-1 min-w-[16rem]">
                      <span className="block mb-1">De qué norma sale</span>
                      <input className={`${INP} w-full`}
                             placeholder="Decreto, artículo o acuerdo"
                             value={b.fuente} onChange={e => tocar(p, 'fuente', e.target.value)} />
                    </label>
                  </div>

                  {/*
                    La pregunta que no se puede adivinar. Sólo aparece cuando ya hay un número
                    cargado: sobre una fila sin valor no hay nada que versionar, y ofrecerlo sería
                    invitar a crear una vigencia cerrada que nunca rigió.
                  */}
                  {puedeVersionar && (
                    <div className="bg-page border border-brand-10 rounded-sm px-3 py-2.5 space-y-2">
                      <p className="text-xs text-ink-60 leading-relaxed">
                        Este parámetro ya tiene un número cargado. ¿Qué estás haciendo?
                      </p>
                      <div className="flex flex-wrap gap-x-5 gap-y-1.5">
                        <label className="text-xs text-ink-100 flex items-start gap-1.5">
                          <input type="radio" name={`intencion-${p.clave}`} className="mt-0.5"
                                 checked={b.intencion === 'corregir'}
                                 onChange={() => tocar(p, 'intencion', 'corregir')} />
                          <span>
                            <strong>Corregir</strong> — el número estaba mal y nunca rigió.
                            <span className="block text-ink-40">No queda historia.</span>
                          </span>
                        </label>
                        <label className="text-xs text-ink-100 flex items-start gap-1.5">
                          <input type="radio" name={`intencion-${p.clave}`} className="mt-0.5"
                                 checked={b.intencion === 'versionar'}
                                 onChange={() => tocar(p, 'intencion', 'versionar')} />
                          <span>
                            <strong>Cambió la norma</strong> — el anterior rigió hasta una fecha.
                            <span className="block text-ink-40">
                              Se cierra la vigencia vieja y se abre una nueva.
                            </span>
                          </span>
                        </label>
                      </div>
                      {b.intencion === 'versionar' && (
                        <label className="text-xs text-ink-60 block">
                          <span className="block mb-1">El número nuevo rige desde</span>
                          <input type="date" className={INP} value={b.vigenteDesde}
                                 onChange={e => tocar(p, 'vigenteDesde', e.target.value)} />
                        </label>
                      )}
                    </div>
                  )}

                  <Button disabled={!sucio || isPending} onClick={() => guardar(p)}>
                    {isPending ? 'Guardando…' : 'Guardar parámetro'}
                  </Button>
                </>
              )}

              {/*
                La historia. Es la razón entera de que esta tabla esté versionada: una incapacidad
                de marzo se reparte con la regla de marzo, y quien mire un reparto viejo tiene que
                poder ver con qué número se hizo.
              */}
              {cerradas.length > 0 && (
                <details className="text-xs">
                  <summary className="text-brand-60 font-medium cursor-pointer">
                    Vigencias anteriores ({cerradas.length})
                  </summary>
                  <ul className="mt-1 space-y-0.5 pl-3">
                    {cerradas.map(v => (
                      <li key={`${v.clave}-${v.vigente_desde}`} className="text-ink-60">
                        {v.vigente_desde} a {v.vigente_hasta}:{' '}
                        <strong className="text-ink-100">
                          {v.valor ?? 'sin confirmar'}{' '}
                          {ETIQUETA_UNIDAD_PARAMETRO[v.unidad as 'dias_habiles'] ?? v.unidad}
                        </strong>
                        {v.fuente && ` · ${v.fuente}`}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
