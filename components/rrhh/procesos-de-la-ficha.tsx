'use client'
import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowRight, TriangleAlert, UserMinus, UserPlus, Workflow } from 'lucide-react'
import { iniciarProceso } from '@/lib/rrhh/procesos-actions'
import { Button } from '@/components/ui/button'

interface Props {
  employeeId: string
  nombre: string
  /** La fecha de ingreso del padrón: es la fecha objetivo natural de un onboarding. */
  startDate: string | null
  activo: boolean
  hoy: string
  /** Los procesos que la persona ya tiene abiertos, para enlazarlos en vez de duplicarlos. */
  abiertos: { id: string; tipo: 'onboarding' | 'offboarding' }[]
  puedeIniciar: boolean
  /** El correo personal que la persona ya tiene guardado, para precargar el campo del onboarding. */
  correoPersonal?: string
}

/**
 * Iniciar un alta o una baja desde la ficha, que es donde RRHH ya está cuando contrata o da de baja.
 *
 * Va en la página y no dentro de `FichaView`: la ficha es una pantalla de consulta con pestañas y
 * meterle un formulario de proceso la habría obligado a conocer algo que no le toca.
 */
export function ProcesosDeLaFicha({
  employeeId, nombre, startDate, activo, hoy, abiertos, puedeIniciar, correoPersonal = '',
}: Props) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [pidiendoBaja, setPidiendoBaja] = useState(false)
  const [fechaSalida, setFechaSalida] = useState('')
  const [pidiendoAlta, setPidiendoAlta] = useState(false)
  const [correo, setCorreo] = useState('')
  const [error, setError] = useState('')
  // Si el proceso se creó pero alguna firma no salió, NO se navega de inmediato: el aviso se perdería.
  const [avisos, setAvisos] = useState<string[]>([])
  const [creado, setCreado] = useState<string | null>(null)

  const alta = abiertos.find(p => p.tipo === 'onboarding')
  const baja = abiertos.find(p => p.tipo === 'offboarding')

  function iniciar(tipo: 'onboarding' | 'offboarding', fecha: string | null, correoPersonal?: string) {
    setError('')
    startTransition(async () => {
      const r = await iniciarProceso(employeeId, tipo, fecha, correoPersonal)
      if (!r.ok) { setError(r.error); return }
      setPidiendoBaja(false)
      setPidiendoAlta(false)
      if (r.avisos.length > 0) {
        setAvisos(r.avisos)
        setCreado(r.id)
        router.refresh() // la ficha pasa a mostrar el proceso en curso; el aviso se queda en pantalla
        return
      }
      router.push(`/portales/rrhh/procesos/${r.id}`)
    })
  }

  // Sin nada que ofrecer ni que mostrar, no se dibuja una tarjeta vacía.
  if (abiertos.length === 0 && !puedeIniciar) return null

  return (
    <section className="bg-ink-0 border border-brand-10 rounded-md px-4 py-3 space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Workflow className="w-4 h-4 text-brand-60 shrink-0" strokeWidth={2} aria-hidden />
        <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-60 flex-1">
          Altas y bajas
        </h2>

        {/* Lo que ya está en curso se enlaza; no se ofrece iniciarlo otra vez. */}
        {abiertos.map(p => (
          <Link key={p.id} href={`/portales/rrhh/procesos/${p.id}`}
                className="text-sm font-medium text-brand-100 hover:text-brand-hover flex items-center gap-1">
            {p.tipo === 'onboarding' ? 'Onboarding en curso' : 'Baja en curso'}
            <ArrowRight className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
          </Link>
        ))}

        {puedeIniciar && !alta && activo && !pidiendoAlta && (
          <button
            disabled={isPending}
            onClick={() => { setPidiendoAlta(true); setCorreo(correoPersonal); setError('') }}
            className="min-h-11 md:min-h-0 px-4 py-2 md:px-3 md:py-1.5 rounded-sm border border-brand-20 text-brand-100 hover:bg-brand-10 text-sm md:text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
          >
            <UserPlus className="w-3.5 h-3.5" strokeWidth={2.5} aria-hidden />
            Iniciar onboarding
          </button>
        )}

        {puedeIniciar && !baja && activo && !pidiendoBaja && (
          <button
            disabled={isPending}
            onClick={() => { setPidiendoBaja(true); setFechaSalida(hoy) }}
            className="min-h-11 md:min-h-0 w-full sm:w-auto px-4 py-2 md:px-3 md:py-1.5 rounded-sm border border-error-100 text-error-150 hover:bg-error-10 text-sm md:text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
          >
            <UserMinus className="w-3.5 h-3.5" strokeWidth={2.5} aria-hidden />
            Iniciar baja
          </button>
        )}
      </div>

      {/*
        La baja pide la fecha de salida REAL, no la de hoy. De ella depende la liquidación del
        Incremento 5, y también es lo que IT ve en su cola para saber hasta cuándo hacen falta los
        accesos.
      */}
      {/*
        El onboarding pide el correo PERSONAL: es a donde se mandan los accesos de quien todavía no
        puede abrir su buzón corporativo. El servidor lo valida; acá sólo se muestra su error.
      */}
      {pidiendoAlta && (
        <div className="flex flex-wrap items-end gap-2 bg-page border border-brand-10 rounded-sm px-3 py-2.5">
          <label className="text-xs text-ink-60 basis-full sm:basis-auto sm:min-w-72">
            <span className="block mb-1 font-medium">Correo personal de {nombre}</span>
            <input type="email" inputMode="email" autoComplete="off" required value={correo}
                   onChange={e => setCorreo(e.target.value)} placeholder="nombre@gmail.com"
                   aria-invalid={error ? true : undefined}
                   className="w-full min-h-11 px-3 py-2 rounded-sm border border-brand-20 bg-ink-0 text-sm text-ink-100 outline-none focus:border-brand" />
          </label>
          <Button
            className="min-h-11"
            disabled={isPending || !correo.trim()}
            onClick={() => iniciar('onboarding', startDate, correo)}
          >
            Iniciar el onboarding
          </Button>
          <button onClick={() => { setPidiendoAlta(false); setError('') }}
                  className="min-h-11 px-3 py-2 text-sm text-ink-60 hover:text-ink-100">
            Cancelar
          </button>
          <p className="text-xs text-ink-40 basis-full leading-relaxed">
            Los accesos del colaborador se envían a este correo, así que no puede ser el corporativo.
          </p>
        </div>
      )}

      {pidiendoBaja && (
        <div className="flex flex-wrap items-end gap-2 bg-page border border-brand-10 rounded-sm px-3 py-2.5">
          <label className="text-xs text-ink-60">
            <span className="block mb-1 font-medium">Fecha de salida de {nombre}</span>
            <input type="date" value={fechaSalida} onChange={e => setFechaSalida(e.target.value)}
                   className="min-h-11 px-3 py-2 rounded-sm border border-brand-20 bg-ink-0 text-base md:text-sm text-ink-100 outline-none focus:border-brand" />
          </label>
          <Button
            disabled={isPending || !fechaSalida}
            onClick={() => iniciar('offboarding', fechaSalida)}
          >
            Iniciar la baja
          </Button>
          <button onClick={() => { setPidiendoBaja(false); setError('') }}
                  className="px-3 py-2 text-sm text-ink-60 hover:text-ink-100">
            Cancelar
          </button>
          <p className="text-xs text-ink-40 basis-full leading-relaxed">
            La persona queda activa hasta que la baja se cierre — y no se puede cerrar mientras haya
            equipo sin devolver o licencias sin revocar.
          </p>
        </div>
      )}

      {!activo && abiertos.length === 0 && (
        <p className="text-xs text-ink-40">
          {nombre} está inactivo en el padrón, así que no hay procesos que iniciar.
        </p>
      )}

      {startDate === null && puedeIniciar && activo && !alta && (
        <p className="text-xs text-ink-40 leading-relaxed">
          Sin fecha de ingreso en el padrón, el onboarding se inicia sin fecha objetivo — y el
          carril de IT no tiene contra qué prepararse. Conviene cargarla primero.
        </p>
      )}

      {creado && avisos.length > 0 && (
        <div className="text-xs text-warning-200 bg-warning-10 border border-warning-150/25 rounded-sm px-3 py-2.5 space-y-1.5" role="alert">
          <p className="font-semibold flex items-start gap-1.5">
            <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
            El proceso se creó, pero hay firmas que no se pudieron pedir:
          </p>
          <ul className="list-disc pl-6 space-y-0.5">
            {avisos.map(a => <li key={a}>{a}</li>)}
          </ul>
          <Link href={`/portales/rrhh/procesos/${creado}`}
                className="inline-flex items-center gap-1 font-semibold text-brand-100 hover:text-brand-hover min-h-11 md:min-h-0">
            Ir al proceso y reemitirlas <ArrowRight className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
          </Link>
        </div>
      )}

      {error && (
        <p className="text-xs text-error-150 flex items-start gap-1.5">
          <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          {error}
        </p>
      )}
    </section>
  )
}
