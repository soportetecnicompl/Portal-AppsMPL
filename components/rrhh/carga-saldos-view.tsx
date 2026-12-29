'use client'
import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CircleCheck, Info, Save, TriangleAlert } from 'lucide-react'
import { conciliar, resumirConciliacion, type EstadoConciliacion } from '@/lib/rrhh/carga-saldos'
import { cargarSaldoInicial } from '@/lib/rrhh/solicitudes-actions'
import { Button } from '@/components/ui/button'

const INP = 'px-2 py-1.5 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand transition-colors tabular-nums'

const COLOR: Record<EstadoConciliacion, string> = {
  coincide: 'bg-success-10 text-success-150',
  difiere: 'bg-warning-10 text-warning-150',
  sin_declarar: 'bg-ink-10 text-ink-40',
  sin_ingreso: 'bg-error-10 text-error-150',
}
const ETIQUETA: Record<EstadoConciliacion, string> = {
  coincide: 'Coincide',
  difiere: 'Difiere',
  sin_declarar: 'Sin declarar',
  sin_ingreso: 'Falta ingreso',
}

interface Fila {
  id: string
  nombre: string
  start_date: string | null
  yaCargado: boolean
  /** Tiene días por compensación aprobados: se suman aparte y no van en el saldo declarado. */
  tieneCreditos?: boolean
}

export function CargaSaldosView({ colaboradores, hoy }: { colaboradores: Fila[]; hoy: string }) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [declarados, setDeclarados] = useState<Record<string, string>>({})
  const [aviso, setAviso] = useState<{ msg: string; ok: boolean } | null>(null)
  const [cargando, setCargando] = useState<string | null>(null)

  const filas = useMemo(
    () => conciliar(
      colaboradores.map(c => {
        const v = declarados[c.id]
        return {
          id: c.id, nombre: c.nombre, start_date: c.start_date,
          declarado: v === undefined || v === '' ? null : Number(v),
        }
      }),
      hoy,
    ),
    [colaboradores, declarados, hoy],
  )
  const resumen = resumirConciliacion(filas)
  const porId = useMemo(() => new Map(colaboradores.map(c => [c.id, c])), [colaboradores])

  function mostrar(msg: string, ok = true) {
    setAviso({ msg, ok })
    setTimeout(() => setAviso(null), 7000)
  }

  function cargar(id: string, ajuste: number, nombre: string) {
    setCargando(id)
    startTransition(async () => {
      const r = await cargarSaldoInicial(id, ajuste)
      setCargando(null)
      if (!r.ok) { mostrar(r.error, false); return }
      mostrar(`${nombre}: ${r.periodos} períodos cargados con un ajuste de ${ajuste}`)
      router.refresh()
    })
  }

  return (
    <div className="space-y-4">
      {aviso && (
        <div className={`flex items-start gap-2 px-4 py-2.5 rounded-sm text-sm border ${
          aviso.ok ? 'bg-success-10 text-success-200 border-success-150/25' : 'bg-error-10 text-error-150 border-error-150/25'
        }`} role="status">
          {aviso.ok ? <CircleCheck className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
                    : <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />}
          <span className="leading-relaxed">{aviso.msg}</span>
        </div>
      )}

      <div className="bg-info-10 border border-info-150/25 rounded-md px-4 py-3 flex items-start gap-2">
        <Info className="w-4 h-4 text-info-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
        <div className="text-sm text-ink-60 leading-relaxed space-y-1">
          <p>
            Poné en <strong>Excel</strong> el saldo que RRHH tiene hoy para cada persona. La columna{' '}
            <strong>Sistema</strong> es lo que otorga el artículo 346 según su antigüedad, y{' '}
            <strong>Ajuste</strong> es lo que hace falta para que coincidan.
          </p>
          <p className="text-xs text-ink-40">
            Un ajuste negativo es normal y no es un error: significa que se tomaron días antes de
            que existiera el sistema y no hay ausencias que los registren. Se guarda como ajuste en
            vez de inventar ausencias con fechas que nadie recuerda.
          </p>
        </div>
      </div>

      {/*
        La señal que habría cachado el problema de días hábiles contra corridos. Si TODAS las
        diferencias son el mismo número no son 44 errores individuales: es un desajuste de criterio
        y hay que resolverlo una vez, antes de cargar, no fila por fila.
      */}
      {resumen.desajusteSistematico !== null && (
        <div className="bg-warning-10 border border-warning-150/25 rounded-md px-4 py-3 flex items-start gap-2">
          <TriangleAlert className="w-4 h-4 text-warning-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          <p className="text-sm text-ink-60 leading-relaxed">
            <strong className="text-warning-200">Todas las diferencias son de {resumen.desajusteSistematico} días.</strong>{' '}
            Eso no son {resumen.difieren} errores individuales: es un desajuste de criterio, y el
            más común es llevar el Excel en días corridos cuando el artículo 346 habla de hábiles.
            Conviene resolverlo antes de cargar, no fila por fila.
          </p>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tarjeta etiqueta="Coinciden" valor={resumen.coinciden} />
        <Tarjeta etiqueta="Difieren" valor={resumen.difieren} alerta={resumen.difieren > 0} />
        <Tarjeta etiqueta="Sin declarar" valor={resumen.sinDeclarar} />
        <Tarjeta etiqueta="Sin fecha de ingreso" valor={resumen.sinIngreso} alerta={resumen.sinIngreso > 0} />
      </div>

      <div className="bg-ink-0 border border-brand-10 rounded-md overflow-x-auto">
        <table className="w-full text-sm min-w-[44rem]">
          <thead>
            <tr className="bg-page text-left text-[10px] uppercase tracking-wide text-brand-60">
              <th className="px-4 py-2 font-semibold">Colaborador</th>
              <th className="px-4 py-2 font-semibold">Ingreso</th>
              <th className="px-4 py-2 font-semibold text-right">Sistema</th>
              <th className="px-4 py-2 font-semibold text-right">Excel</th>
              <th className="px-4 py-2 font-semibold text-right">Ajuste</th>
              <th className="px-4 py-2 font-semibold">Estado</th>
              <th className="px-4 py-2 font-semibold"></th>
            </tr>
          </thead>
          <tbody>
            {filas.map(f => {
              const info = porId.get(f.id)
              const puede = f.estado === 'coincide' || f.estado === 'difiere'
              return (
                <tr key={f.id} className="border-t border-brand-10">
                  <td className="px-4 py-2 text-ink-100">{f.nombre}</td>
                  <td className="px-4 py-2 text-ink-60 tabular-nums">{f.start_date ?? '—'}</td>
                  <td className="px-4 py-2 text-right tabular-nums text-ink-60">
                    {f.calculado ?? '—'}
                  </td>
                  <td className="px-4 py-2 text-right">
                    <input
                      type="number" step="0.5" min="0"
                      className={`${INP} w-20 text-right`}
                      value={declarados[f.id] ?? ''}
                      disabled={f.estado === 'sin_ingreso'}
                      onChange={e => setDeclarados(d => ({ ...d, [f.id]: e.target.value }))}
                      aria-label={`Saldo del Excel de ${f.nombre}`}
                    />
                  </td>
                  <td className={`px-4 py-2 text-right tabular-nums font-medium ${
                    f.diferencia === 0 ? 'text-ink-40'
                      : f.diferencia > 0 ? 'text-success-150' : 'text-warning-150'
                  }`}>
                    {f.estado === 'sin_declarar' || f.estado === 'sin_ingreso'
                      ? '—'
                      : f.diferencia > 0 ? `+${f.diferencia}` : f.diferencia}
                  </td>
                  <td className="px-4 py-2">
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${COLOR[f.estado]}`}>
                      {ETIQUETA[f.estado]}
                    </span>
                    {info?.yaCargado && (
                      <span className="ml-1.5 text-[10px] text-ink-40">ya cargado</span>
                    )}
                    {info?.tieneCreditos && (
                      <span className="block mt-1 text-xs text-warning-150">
                        Tiene días por compensación: se suman aparte, no los incluyas en el saldo.
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2 text-right">
                    <Button tamano="sm"
                      disabled={!puede || isPending}
                      onClick={() => cargar(f.id, f.diferencia, f.nombre)}
                    >
                      <Save className="w-3 h-3" strokeWidth={2.5} aria-hidden />
                      {cargando === f.id ? '…' : info?.yaCargado ? 'Recargar' : 'Cargar'}
                    </Button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {resumen.sinIngreso > 0 && (
        <p className="text-xs text-ink-60 leading-relaxed flex items-start gap-1.5">
          <TriangleAlert className="w-3.5 h-3.5 text-error-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          <span>
            {resumen.sinIngreso} {resumen.sinIngreso === 1 ? 'persona no tiene' : 'personas no tienen'}{' '}
            fecha de ingreso. Sin ella no se puede calcular a qué períodos tiene derecho, así que su
            carga está bloqueada: cargala en su expediente primero.
          </span>
        </p>
      )}
    </div>
  )
}

function Tarjeta({ etiqueta, valor, alerta }: { etiqueta: string; valor: number; alerta?: boolean }) {
  return (
    <div className={`bg-ink-0 border rounded-md p-4 ${alerta ? 'border-warning-150/30' : 'border-brand-10'}`}>
      <p className={`text-xs font-semibold ${alerta ? 'text-warning-150' : 'text-brand-60'}`}>{etiqueta}</p>
      <p className={`text-2xl font-semibold mt-1 tabular-nums ${alerta ? 'text-warning-200' : 'text-brand-100'}`}>
        {valor}
      </p>
    </div>
  )
}
