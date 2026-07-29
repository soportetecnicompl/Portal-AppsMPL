'use client'

import { useState, useTransition } from 'react'
import { CircleCheck, AlertCircle, ArrowRight, Ticket, Wrench, KeyRound, Laptop, ShieldAlert, type LucideIcon } from 'lucide-react'
import { createTicketPublic } from '@/lib/it-manager/ticket-actions'
import type { TicketType } from '@/lib/it-manager/types'

const SEDES = ['TGU', 'SPS', 'OS', 'CHL']

const TIPOS: { value: TicketType; label: string; icon: LucideIcon; desc: string }[] = [
  { value: 'soporte',   label: 'Soporte técnico',        icon: Wrench,      desc: 'PC lenta, internet, impresora, software...' },
  { value: 'acceso',    label: 'Solicitud de acceso',    icon: KeyRound,    desc: 'Permisos, credenciales, sistemas...' },
  { value: 'equipo',    label: 'Solicitud de equipo',    icon: Laptop,      desc: 'Laptop, monitor, teclado, mouse...' },
  { value: 'incidente', label: 'Incidente de seguridad', icon: ShieldAlert, desc: 'Virus, phishing, acceso sospechoso...' },
]

const INP = 'border border-brand-10 rounded-sm px-4 py-3 text-sm text-brand-100 outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 w-full bg-ink-0 transition-colors placeholder-ink-40'

export default function SoportePage() {
  const [isPending, startTransition] = useTransition()
  const [submitted, setSubmitted] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [form, setForm] = useState({
    nombre: '',
    email: '',
    sede: '',
    tipo: '' as TicketType | '',
    titulo: '',
    descripcion: '',
  })

  function set<K extends keyof typeof form>(k: K, v: (typeof form)[K]) {
    setForm(f => ({ ...f, [k]: v }))
    setError('')
  }

  function validate() {
    if (!form.nombre.trim()) return 'Ingresa tu nombre completo'
    if (!form.email.trim() || !form.email.includes('@')) return 'Ingresa un correo válido'
    if (!form.sede) return 'Selecciona tu sede'
    if (!form.tipo) return 'Selecciona el tipo de solicitud'
    if (!form.titulo.trim()) return 'Escribe un título para tu solicitud'
    return ''
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const err = validate()
    if (err) { setError(err); return }
    startTransition(async () => {
      const res = await createTicketPublic({
        title: form.titulo.trim(),
        description: form.descripcion.trim(),
        type: form.tipo as TicketType,
        priority: form.tipo === 'incidente' ? 'alta' : 'media',
        created_by: `${form.nombre.trim()} (${form.email.trim()})`,
        sede: form.sede,
      })
      if (res.error) { setError(res.error); return }
      setSubmitted(res.number!)
    })
  }

  if (submitted !== null) {
    return (
      <div className="min-h-screen bg-page flex items-center justify-center p-4">
        <div className="bg-ink-0 rounded-md shadow-12 p-10 max-w-md w-full text-center">
          <CircleCheck className="w-16 h-16 text-success-150 mx-auto mb-4" strokeWidth={1.75} aria-hidden />
          <h2 className="text-2xl font-bold text-brand-100 mb-2">¡Solicitud enviada!</h2>
          <p className="text-ink-60 mb-6">El equipo de IT atenderá tu solicitud lo antes posible.</p>
          <div className="bg-brand-10 border border-brand-20 rounded-sm p-4 mb-6">
            <p className="text-xs text-brand font-semibold uppercase tracking-widest mb-1">Número de ticket</p>
            <p className="text-4xl font-black text-brand-hover">#{submitted}</p>
          </div>
          <p className="text-xs text-ink-60 mb-6">Guarda este número para dar seguimiento a tu solicitud con el departamento de IT.</p>
          <button
            onClick={() => { setSubmitted(null); setForm({ nombre: '', email: '', sede: '', tipo: '', titulo: '', descripcion: '' }) }}
            className="bg-brand-hover hover:bg-brand text-ink-0 font-semibold px-6 py-3 rounded-sm transition-colors w-full"
          >
            Enviar otra solicitud
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-page flex items-start justify-center p-4 py-10">
      <div className="w-full max-w-lg">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-14 h-14 mb-4">
            <Ticket className="w-11 h-11 text-brand" strokeWidth={1.75} aria-hidden />
          </div>
          <h1 className="text-2xl font-black text-brand-100">Portal de Soporte IT</h1>
          <p className="text-sm text-ink-60 mt-1">Grupo MPL — Envía tu solicitud al departamento de IT</p>
        </div>

        <form onSubmit={handleSubmit} className="bg-ink-0 rounded-md shadow-12 overflow-hidden">
          <div className="px-6 py-5 space-y-5">

            {/* Datos personales */}
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-ink-60 mb-3">Tus datos</p>
              <div className="space-y-3">
                <input
                  className={INP}
                  placeholder="Nombre completo *"
                  value={form.nombre}
                  onChange={e => set('nombre', e.target.value)}
                />
                <input
                  className={INP}
                  type="email"
                  placeholder="Correo electrónico *"
                  value={form.email}
                  onChange={e => set('email', e.target.value)}
                />
                <select
                  className={`${INP} ${!form.sede ? 'text-ink-40' : ''}`}
                  value={form.sede}
                  onChange={e => set('sede', e.target.value)}
                >
                  <option value="">Selecciona tu sede *</option>
                  {SEDES.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
            </div>

            {/* Tipo de solicitud */}
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-ink-60 mb-3">Tipo de solicitud *</p>
              <div className="grid grid-cols-2 gap-2">
                {TIPOS.map(t => {
                  const Icon = t.icon
                  const active = form.tipo === t.value
                  return (
                    <button
                      key={t.value}
                      type="button"
                      onClick={() => set('tipo', t.value)}
                      className={`text-left p-3 rounded-sm border-2 transition-all ${
                        active
                          ? 'border-brand bg-brand-10'
                          : 'border-brand-10 hover:border-brand-30 hover:bg-page'
                      }`}
                    >
                      <Icon className={`w-5 h-5 block mb-1 ${active ? 'text-brand' : 'text-ink-60'}`} strokeWidth={2} aria-hidden />
                      <p className="text-xs font-bold text-brand-100 leading-snug">{t.label}</p>
                      <p className="text-[10px] text-ink-60 mt-0.5 leading-snug">{t.desc}</p>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Descripción */}
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-ink-60 mb-3">Descripción del problema</p>
              <input
                className={INP}
                placeholder="Título breve de tu solicitud *"
                value={form.titulo}
                onChange={e => set('titulo', e.target.value)}
              />
              <textarea
                className={`${INP} mt-3 min-h-[100px] resize-y`}
                placeholder="Describe con detalle el problema o lo que necesitas..."
                value={form.descripcion}
                onChange={e => set('descripcion', e.target.value)}
              />
            </div>

            {/* Error */}
            {error && (
              <div className="bg-error-10 border border-error-100/20 rounded-sm px-4 py-3 text-sm text-error-150 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 flex-shrink-0" strokeWidth={2} aria-hidden />{error}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-6 py-4 bg-page border-t border-brand-10">
            <button
              type="submit"
              disabled={isPending}
              className="w-full flex items-center justify-center gap-2 bg-brand-hover hover:bg-brand disabled:opacity-50 text-ink-0 font-bold py-3 px-6 rounded-sm transition-colors text-sm"
            >
              {isPending ? 'Enviando solicitud...' : <>Enviar solicitud al equipo IT <ArrowRight className="w-4 h-4" strokeWidth={2} aria-hidden /></>}
            </button>
            <p className="text-center text-[10px] text-ink-60 mt-3">
              Recibirás un número de ticket para dar seguimiento a tu solicitud
            </p>
          </div>
        </form>
      </div>
    </div>
  )
}
