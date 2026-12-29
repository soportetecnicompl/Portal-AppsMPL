'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CircleCheck, SlidersHorizontal, TriangleAlert } from 'lucide-react'
import type { Politica } from '@/lib/rrhh/politicas'
import { guardarPolitica } from '@/lib/rrhh/politicas-actions'
import { CLAVE_ALERTA_JEFATURA } from '@/lib/rrhh/alerta-jefatura'
import { CLAVE_ANTICIPACION } from '@/lib/rrhh/anticipacion'
import { Button } from '@/components/ui/button'

/**
 * Las políticas internas, configurables desde la plataforma.
 *
 * ── Por qué configurables y no una constante ──
 * La anticipación mínima la decide la gerencia y la puede cambiar mañana. Una constante en el
 * código convierte ese cambio en un despliegue, y un despliegue en una conversación con quien
 * programa — así que en la práctica no se cambia, y la regla que está escrita deja de ser la que
 * MPL sigue.
 *
 * ── Qué NO se puede tocar acá ──
 * La clave, la etiqueta y la descripción. Son el catálogo de políticas que el código conoce por
 * nombre: renombrar una clave desde la pantalla rompería en silencio la consulta que la lee. Se
 * cambia el número y la unidad, que es lo que es una decisión.
 *
 * ── El vacío significa algo ──
 * Dejar el valor en blanco APAGA la política sin borrarla. Es distinto de poner cero sólo en
 * intención, y las dos formas se admiten a propósito: nadie tiene que acordarse de cuál era la
 * manera de desactivarla.
 */

const INP = 'px-2.5 py-1.5 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand'

const UNIDADES = [
  { valor: 'dias_habiles', label: 'días hábiles' },
  { valor: 'dias_calendario', label: 'días corridos' },
]

/**
 * Una política con `unidad = 'ninguna'` es un sí/no, no un número.
 *
 * Es el caso que esa columna preveía desde que se creó la tabla. Se guarda como 1 y 0 —la columna
 * es `numeric`— pero pedirle a alguien que teclee "1" para decir que sí sería trasladarle una
 * decisión del esquema. Acá se muestra como lo que es.
 */
function esSiNo(unidad: string): boolean {
  return unidad === 'ninguna'
}

export function PoliticasView({
  politicas, puedeEditar,
}: {
  politicas: Politica[]
  puedeEditar: boolean
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [aviso, setAviso] = useState<{ msg: string; ok: boolean } | null>(null)
  const [borrador, setBorrador] = useState<Record<string, { valor: string; unidad: string }>>({})

  if (politicas.length === 0) return null

  function valorDe(p: Politica) {
    return borrador[p.clave]?.valor ?? (p.valor === null ? '' : String(p.valor))
  }
  function unidadDe(p: Politica) {
    return borrador[p.clave]?.unidad ?? p.unidad
  }
  function tocar(p: Politica, campo: 'valor' | 'unidad', v: string) {
    setBorrador(b => ({
      ...b,
      [p.clave]: { valor: valorDe(p), unidad: unidadDe(p), ...{ [campo]: v } },
    }))
  }

  function guardar(p: Politica) {
    const texto = valorDe(p).trim()
    setAviso(null)
    startTransition(async () => {
      const r = await guardarPolitica(p.clave, {
        // Vacío es `null`, que es "sin configurar": la política deja de exigirse sin desaparecer.
        valor: texto === '' ? null : Number(texto),
        unidad: unidadDe(p),
      })
      if ('error' in r) { setAviso({ msg: r.error, ok: false }); return }
      setAviso({ msg: 'Política guardada', ok: true })
      setBorrador(b => {
        const { [p.clave]: _, ...resto } = b
        return resto
      })
      router.refresh()
    })
  }

  return (
    <section className="bg-ink-0 border border-brand-10 rounded-md overflow-hidden">
      <div className="px-4 py-3 border-b border-brand-10">
        <h2 className="text-subtitle text-brand-100 flex items-center gap-1.5">
          <SlidersHorizontal className="w-4 h-4 text-brand-60" strokeWidth={2} aria-hidden />
          Políticas
        </h2>
        <p className="text-xs text-ink-60 mt-0.5">
          Las reglas que decide MPL, no las que manda la ley. Los parámetros legales —IHSS, RAP,
          días de incapacidad— viven aparte y los confirma Recursos Humanos con la norma en la mano.
        </p>
      </div>

      {aviso && (
        <div className={`flex items-center gap-2 px-4 py-2.5 text-sm border-b ${
          aviso.ok ? 'bg-success-10 text-success-200 border-success-150/25'
                   : 'bg-error-10 text-error-150 border-error-150/25'
        }`} role="status">
          {aviso.ok ? <CircleCheck className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />
                    : <TriangleAlert className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />}
          {aviso.msg}
        </div>
      )}

      <ul className="divide-y divide-brand-10">
        {politicas.map(p => {
          const sucia = borrador[p.clave] !== undefined
          const apagada = valorDe(p).trim() === '' || Number(valorDe(p)) === 0
          return (
            <li key={p.clave} className="px-4 py-3.5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 basis-60">
                  <p className="text-sm text-ink-100 font-medium">{p.etiqueta || p.clave}</p>
                  {p.descripcion && (
                    <p className="text-xs text-ink-60 mt-1 leading-relaxed max-w-2xl">{p.descripcion}</p>
                  )}
                  {p.actualizado_por_email && (
                    <p className="text-[10px] text-ink-40 mt-1">
                      Última vez guardada por {p.actualizado_por_email}
                    </p>
                  )}
                </div>

                {puedeEditar ? (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {esSiNo(p.unidad) ? (
                      <select
                        className={INP}
                        aria-label={p.etiqueta || p.clave}
                        value={Number(valorDe(p) || 0) === 0 ? '0' : '1'}
                        onChange={e => tocar(p, 'valor', e.target.value)}
                      >
                        <option value="1">Sí</option>
                        <option value="0">No</option>
                      </select>
                    ) : (
                      <>
                        <input
                          type="number" min={0} max={365} className={`${INP} w-20`}
                          placeholder={esAlerta(p) ? '—' : 'Sin exigir'}
                          aria-label={`Valor de ${p.etiqueta || p.clave}`}
                          value={valorDe(p)}
                          onChange={e => tocar(p, 'valor', e.target.value)}
                        />
                        {/* El saldo se cuenta siempre en días hábiles: esa unidad no se elige. */}
                        {esAlerta(p) ? (
                          <span className="text-sm text-ink-60">días hábiles</span>
                        ) : (
                          <select
                            className={INP} value={unidadDe(p)}
                            aria-label={`Unidad de ${p.etiqueta || p.clave}`}
                            onChange={e => tocar(p, 'unidad', e.target.value)}
                          >
                            {UNIDADES.map(u => <option key={u.valor} value={u.valor}>{u.label}</option>)}
                          </select>
                        )}
                      </>
                    )}
                    <Button tamano="sm" disabled={!sucia || isPending} onClick={() => guardar(p)}
                    >
                      Guardar
                    </Button>
                  </div>
                ) : (
                  <span className="text-sm text-ink-60 tabular-nums shrink-0">
                    {esSiNo(p.unidad)
                      ? (Number(p.valor ?? 0) === 0 ? 'No' : 'Sí')
                      : p.valor === null ? (esAlerta(p) ? 'Apagada' : 'Sin exigir') : `${p.valor} ${etiquetaUnidad(p.unidad)}`}
                  </span>
                )}
              </div>

              {/*
                Lo que la pantalla no puede callar: en cero o en blanco la política existe pero no
                exige nada. Sin decirlo, un campo vacío se lee como "todavía no lo configuré" y no
                como "está apagada".
              */}
              {/*
                Sólo para las políticas NUMÉRICAS: en un sí/no, el cero significa "no" y ya lo dice
                el selector. Repetirlo como advertencia haría que la respuesta legítima "no" se
                leyera como un error.
              */}
              {puedeEditar && apagada && !esSiNo(p.unidad) && p.clave === CLAVE_ANTICIPACION && (
                <p className="text-xs text-warning-150 mt-2">
                  Así configurada no se exige nada: cualquiera puede pedir vacaciones para hoy.
                </p>
              )}
              {puedeEditar && apagada && esAlerta(p) && (
                <p className="text-xs text-warning-150 mt-2">Apagada: no se le avisa a ninguna jefatura.</p>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function esAlerta(p: Politica): boolean {
  return p.clave === CLAVE_ALERTA_JEFATURA
}

function etiquetaUnidad(unidad: string): string {
  return UNIDADES.find(u => u.valor === unidad)?.label ?? ''
}
