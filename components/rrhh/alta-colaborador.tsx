'use client'
import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CircleCheck, Info, TriangleAlert, UserPlus, X } from 'lucide-react'
import type { Colaborador, Departamento, Puesto } from '@/lib/rrhh/types'

import { debeIniciarOnboarding, type DatosAlta } from '@/lib/rrhh/padron'
import { crearColaborador } from '@/lib/rrhh/padron-actions'
import { Button } from '@/components/ui/button'

/**
 * El alta no pide la banda salarial del puesto, así que el tipo tampoco la admite: es la misma
 * regla del cortafuegos de compensación —lo que no se pide, no viaja— aplicada al catálogo.
 */
type PuestoParaElAlta = Pick<Puesto, 'id' | 'nombre' | 'departamento_id'>

const INP = 'px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand transition-colors w-full'
const LBL = 'block text-xs font-medium text-ink-60 mb-1'

const SEDES = ['TGU', 'SPS', 'OS', 'CHL'] as const

const TIPOS_CONTRATO = [
  { v: '', l: 'Sin definir' },
  { v: 'permanente', l: 'Permanente' },
  { v: 'temporal', l: 'Temporal' },
  { v: 'por_obra', l: 'Por obra' },
  { v: 'servicios_profesionales', l: 'Servicios profesionales' },
] as const

interface Props {
  /** Abre el formulario al entrar (el botón «Nuevo ingreso» de Ingresos y salidas lo pide con `?nuevo=1`). */
  abiertoInicial?: boolean
  /**
   * El NOMBRE de la empresa donde va a quedar la persona, o `null` si quien mira está en el
   * consolidado. No es una lista para elegir: es el dato que decide el ámbito, mostrado.
   */
  empresaActiva: string | null
  departamentos: Departamento[]
  puestos: PuestoParaElAlta[]
  /** Candidatos a jefatura: el padrón activo. */
  jefaturas: Pick<Colaborador, 'id' | 'first_name' | 'last_name'>[]
  hoy: string
}

// Sin `empresa_id`: la empresa la decide el ámbito en el servidor (§8.1 del diseño del
// multiempresa). Mandarla desde acá era mandar un dato que `crearColaborador` pisa.
const VACIO: Partial<DatosAlta> = {
  first_name: '', last_name: '', email: '', sede: 'TGU', start_date: '',
  departamento_id: null, puesto_id: null, jefe_id: null,
  tipo_contrato: '', id_usuario: '', notes: '',
}

/**
 * El alta de un colaborador. La escritura que le faltaba a RRHH.
 *
 * Pide lo que RRHH sabe y el wizard de IT nunca supo: la **fecha de ingreso**, el departamento, el
 * puesto y la jefatura. Es la razón de fondo de que el alta se haya movido acá — el alta la hacía
 * el portal que no tenía el dato del que dependen la antigüedad, el derecho a vacaciones y la
 * preparación del equipo.
 *
 * ── La empresa NO se elige: se muestra ──
 * El §8.1 del diseño del multiempresa la saca del formulario, y `crearColaborador` ya la resuelve
 * con `empresaParaEscribir(ambito)`. El desplegable que había acá quedó mudo el día que el
 * servidor dejó de leerlo: elegir "MPL Asesores" daba de alta en la empresa de la franja sin
 * decir nada. Un dato silenciosamente equivocado es peor que uno que no se puede tocar, así que
 * ahora se muestra como texto el lugar donde la persona va a quedar.
 */
export function AltaColaborador({ empresaActiva, departamentos, puestos, jefaturas, hoy, abiertoInicial = false }: Props) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [abierto, setAbierto] = useState(abiertoInicial)
  const [datos, setDatos] = useState<Partial<DatosAlta>>(VACIO)
  const [conOnboarding, setConOnboarding] = useState(true)
  const [aviso, setAviso] = useState<{ msg: string; ok: boolean; ficha?: string } | null>(null)

  function set<K extends keyof DatosAlta>(clave: K, valor: DatosAlta[K]) {
    setDatos(d => ({ ...d, [clave]: valor }))
  }

  // La casilla de onboarding sigue a la fecha mientras nadie la toque a mano. Un ingreso con fecha
  // pasada es RRHH poniendo al día el padrón, y no debería arrancar un proceso.
  function setFecha(valor: string) {
    setDatos(d => ({ ...d, start_date: valor }))
    setConOnboarding(debeIniciarOnboarding(valor, hoy))
  }

  // Los puestos del departamento elegido. Sin departamento se muestran todos: el catálogo tiene
  // puestos sin departamento asignado y esconderlos los volvería inalcanzables.
  const puestosVisibles = datos.departamento_id
    ? puestos.filter(p => p.departamento_id === datos.departamento_id || p.departamento_id === null)
    : puestos

  function guardar() {
    setAviso(null)
    startTransition(async () => {
      const r = await crearColaborador(datos)
      if (!r.ok) {
        setAviso({ msg: r.error, ok: false, ficha: r.duplicado?.id })
        return
      }
      const nombre = `${r.colaborador.first_name} ${r.colaborador.last_name}`
      setAviso({
        msg: conOnboarding
          ? `${nombre} quedó en el padrón. Falta iniciar su onboarding: se hace desde su ficha, donde se pide su correo personal.`
          : `${nombre} quedó en el padrón.`,
        ok: true,
        ficha: r.colaborador.id,
      })
      setDatos(VACIO)
      setAbierto(false)
      router.refresh()
    })
  }

  // Sin empresa activa (consolidado) el botón queda desactivado: `crearColaborador` lo rechaza
  // igual —`empresaParaEscribir` lanza—, pero enterarse al apretar es peor que verlo antes.
  const listo = Boolean(datos.first_name?.trim() && datos.last_name?.trim() &&
    datos.email?.trim() && datos.start_date && empresaActiva)

  return (
    <div className="space-y-3">
      {aviso && (
        <div className={`flex items-start gap-2 px-4 py-2.5 rounded-sm text-sm border ${
          aviso.ok ? 'bg-success-10 text-success-200 border-success-150/25'
                   : 'bg-error-10 text-error-150 border-error-150/25'
        }`} role="status">
          {aviso.ok ? <CircleCheck className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
                    : <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />}
          <span className="leading-relaxed flex-1">
            {aviso.msg}
            {/*
              El duplicado lleva a la ficha de quien ya existe. Es el caso real: alguien
              recontratado, o alguien que IT ya había creado antes de este incremento. Crearle una
              segunda fila le partiría la antigüedad y el expediente en dos.
            */}
            {aviso.ficha && (
              <>
                {' '}
                <Link href={`/portales/rrhh/colaboradores/${aviso.ficha}`}
                      className="font-medium underline decoration-current/40">
                  Ver su ficha
                </Link>
              </>
            )}
          </span>
        </div>
      )}

      {!abierto ? (
        <Button
          onClick={() => setAbierto(true)}
        >
          <UserPlus className="w-4 h-4" strokeWidth={2.5} aria-hidden /> Nuevo colaborador
        </Button>
      ) : (
        <section className="bg-ink-0 border border-brand-10 rounded-md p-4 space-y-4">
          <header className="flex items-start justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-60">
              Nuevo colaborador
            </h2>
            <button onClick={() => { setAbierto(false); setDatos(VACIO) }}
                    className="text-ink-40 hover:text-ink-100" aria-label="Cerrar el formulario">
              <X className="w-4 h-4" strokeWidth={2} aria-hidden />
            </button>
          </header>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className={LBL} htmlFor="alta-nombre">Nombre</label>
              <input id="alta-nombre" className={INP} value={datos.first_name ?? ''}
                     onChange={e => set('first_name', e.target.value)} />
            </div>
            <div>
              <label className={LBL} htmlFor="alta-apellido">Apellido</label>
              <input id="alta-apellido" className={INP} value={datos.last_name ?? ''}
                     onChange={e => set('last_name', e.target.value)} />
            </div>
            <div>
              <label className={LBL} htmlFor="alta-email">Correo</label>
              <input id="alta-email" type="email" className={INP} value={datos.email ?? ''}
                     onChange={e => set('email', e.target.value)} />
              <p className="text-[11px] text-ink-40 mt-1 leading-snug">
                Es la llave con la que la persona entra al portal. Se guarda en minúsculas.
              </p>
            </div>
            <div>
              <label className={LBL} htmlFor="alta-ingreso">Fecha de ingreso</label>
              <input id="alta-ingreso" type="date" className={INP} value={datos.start_date ?? ''}
                     onChange={e => setFecha(e.target.value)} />
              <p className="text-[11px] text-ink-40 mt-1 leading-snug">
                De ella dependen la antigüedad y los días del artículo 346.
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className={LBL} htmlFor="alta-sede">Sede</label>
              <select id="alta-sede" className={INP} value={datos.sede ?? 'TGU'}
                      onChange={e => set('sede', e.target.value as DatosAlta['sede'])}>
                {SEDES.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            {/*
              La empresa, como TEXTO. Sale del ámbito —la franja de arriba es donde se cambia— y
              se muestra porque quien da de alta tiene que ver dónde va a quedar la persona antes
              de guardar, no enterarse después.
            */}
            <div>
              <span className={LBL}>Empresa</span>
              <p className="px-3 py-2 rounded-sm border border-brand-10 bg-page text-sm text-ink-100">
                {empresaActiva ?? 'Sin definir'}
              </p>
              <p className="text-[11px] text-ink-40 mt-1 leading-snug">
                {empresaActiva
                  ? 'La de la franja de arriba. Para dar de alta en otra, cambiá de empresa ahí.'
                  : 'Estás viendo el consolidado: elegí una empresa en la franja de arriba antes de dar de alta.'}
              </p>
            </div>
            <div>
              <label className={LBL} htmlFor="alta-depto">Departamento</label>
              <select id="alta-depto" className={INP} value={datos.departamento_id ?? ''}
                      onChange={e => { set('departamento_id', e.target.value || null); set('puesto_id', null) }}>
                <option value="">Sin asignar</option>
                {departamentos.map(d => <option key={d.id} value={d.id}>{d.nombre}</option>)}
              </select>
            </div>
            <div>
              <label className={LBL} htmlFor="alta-puesto">Puesto</label>
              <select id="alta-puesto" className={INP} value={datos.puesto_id ?? ''}
                      onChange={e => set('puesto_id', e.target.value || null)}>
                <option value="">Sin asignar</option>
                {puestosVisibles.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
            </div>
            <div>
              <label className={LBL} htmlFor="alta-jefe">Jefatura</label>
              <select id="alta-jefe" className={INP} value={datos.jefe_id ?? ''}
                      onChange={e => set('jefe_id', e.target.value || null)}>
                <option value="">Sin asignar</option>
                {jefaturas.map(j => (
                  <option key={j.id} value={j.id}>{j.first_name} {j.last_name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={LBL} htmlFor="alta-contrato">Tipo de contrato</label>
              <select id="alta-contrato" className={INP} value={datos.tipo_contrato ?? ''}
                      onChange={e => set('tipo_contrato', e.target.value)}>
                {TIPOS_CONTRATO.map(t => <option key={t.v} value={t.v}>{t.l}</option>)}
              </select>
            </div>
          </div>

          {/*
            La casilla del onboarding. Viene marcada solo si el ingreso es hoy o futuro: un ingreso
            con fecha pasada suele ser el padrón poniéndose al día, y arrancarle un proceso a quien
            entró en 2019 llenaría la pantalla de trabajo que nadie va a cerrar.
          */}
          <label className="flex items-start gap-2 bg-info-10 border border-info-150/25 rounded-sm px-3 py-2.5 cursor-pointer">
            <input type="checkbox" className="mt-0.5 accent-brand" checked={conOnboarding}
                   onChange={e => setConOnboarding(e.target.checked)} />
            <span className="text-sm text-ink-60 leading-relaxed">
              <strong className="text-ink-100">Recordarme iniciar el onboarding</strong> — el alta solo
              registra a la persona. El proceso (la checklist de los dos carriles y la solicitud a IT
              para equipo y licencias) se inicia desde su ficha, donde se pide su correo personal.
              {datos.start_date && !debeIniciarOnboarding(datos.start_date, hoy) && (
                <span className="block text-xs text-ink-40 mt-0.5">
                  La fecha de ingreso es anterior a hoy, así que viene desmarcada: si estás
                  registrando a alguien que ya trabaja acá, dejala así.
                </span>
              )}
            </span>
          </label>

          <div className="flex items-start gap-2 text-xs text-ink-40">
            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
            <p className="leading-relaxed">
              El expediente —identidad, RTN, datos bancarios— y el contrato con su salario se cargan
              después, en la ficha. Acá va solo lo que define a la persona en el padrón.
            </p>
          </div>

          <div className="flex gap-2 justify-end">
            <button onClick={() => { setAbierto(false); setDatos(VACIO) }}
                    className="px-3 py-2 text-sm text-ink-60 hover:text-ink-100">
              Cancelar
            </button>
            <Button
              disabled={isPending || !listo}
              onClick={guardar}
            >
              <UserPlus className="w-4 h-4" strokeWidth={2.5} aria-hidden />
              {isPending ? 'Guardando…' : 'Dar de alta'}
            </Button>
          </div>
        </section>
      )}
    </div>
  )
}
