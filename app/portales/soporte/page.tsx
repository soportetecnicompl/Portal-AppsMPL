'use client'

import { useState, useTransition } from 'react'
import { createTicketPublic } from '@/lib/it-manager/ticket-actions'
import type { TicketType } from '@/lib/it-manager/types'

const SEDES = ['TGU', 'SPS', 'OS', 'CHL']

const TIPOS: { value: TicketType; label: string; icon: string; desc: string }[] = [
  { value: 'soporte',   label: 'Soporte técnico',     icon: '🔧', desc: 'PC lenta, internet, impresora, software...' },
  { value: 'acceso',    label: 'Solicitud de acceso',  icon: '🔑', desc: 'Permisos, credenciales, sistemas...' },
  { value: 'equipo',    label: 'Solicitud de equipo',  icon: '💻', desc: 'Laptop, monitor, teclado, mouse...' },
  { value: 'incidente', label: 'Incidente de seguridad', icon: '⚠️', desc: 'Virus, phishing, acceso sospechoso...' },
]

const INP = 'border border-gray-200 rounded-xl px-4 py-3 text-sm text-[#1a2035] outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 w-full bg-white transition-colors'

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
      <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-xl p-10 max-w-md w-full text-center">
          <div className="text-6xl mb-4">✅</div>
          <h2 className="text-2xl font-bold text-[#1a2035] mb-2">¡Solicitud enviada!</h2>
          <p className="text-[#6b7a99] mb-6">El equipo de IT atenderá tu solicitud lo antes posible.</p>
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 mb-6">
            <p className="text-xs text-blue-600 font-semibold uppercase tracking-widest mb-1">Número de ticket</p>
            <p className="text-4xl font-black text-blue-700">#{submitted}</p>
          </div>
          <p className="text-xs text-[#6b7a99] mb-6">Guarda este número para dar seguimiento a tu solicitud con el departamento de IT.</p>
          <button
            onClick={() => { setSubmitted(null); setForm({ nombre: '', email: '', sede: '', tipo: '', titulo: '', descripcion: '' }) }}
            className="bg-blue-600 hover:bg-blue-700 text-white font-semibold px-6 py-3 rounded-xl transition-colors w-full"
          >
            Enviar otra solicitud
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 flex items-start justify-center p-4 py-10">
      <div className="w-full max-w-lg">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-14 h-14 bg-blue-600 rounded-2xl mb-4 text-2xl shadow-lg">
            🎫
          </div>
          <h1 className="text-2xl font-black text-[#1a2035]">Portal de Soporte IT</h1>
          <p className="text-sm text-[#6b7a99] mt-1">Grupo MPL — Envía tu solicitud al departamento de IT</p>
        </div>

        <form onSubmit={handleSubmit} className="bg-white rounded-2xl shadow-xl overflow-hidden">
          <div className="px-6 py-5 space-y-5">

            {/* Datos personales */}
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-[#6b7a99] mb-3">Tus datos</p>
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
                  className={`${INP} ${!form.sede ? 'text-gray-400' : ''}`}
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
              <p className="text-xs font-bold uppercase tracking-widest text-[#6b7a99] mb-3">Tipo de solicitud *</p>
              <div className="grid grid-cols-2 gap-2">
                {TIPOS.map(t => (
                  <button
                    key={t.value}
                    type="button"
                    onClick={() => set('tipo', t.value)}
                    className={`text-left p-3 rounded-xl border-2 transition-all ${
                      form.tipo === t.value
                        ? 'border-blue-500 bg-blue-50'
                        : 'border-gray-200 hover:border-blue-200 hover:bg-gray-50'
                    }`}
                  >
                    <span className="text-xl block mb-1">{t.icon}</span>
                    <p className="text-xs font-bold text-[#1a2035] leading-snug">{t.label}</p>
                    <p className="text-[10px] text-[#6b7a99] mt-0.5 leading-snug">{t.desc}</p>
                  </button>
                ))}
              </div>
            </div>

            {/* Descripción */}
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-[#6b7a99] mb-3">Descripción del problema</p>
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
              <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-700 flex items-center gap-2">
                <span>❌</span>{error}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-6 py-4 bg-gray-50 border-t border-gray-100">
            <button
              type="submit"
              disabled={isPending}
              className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold py-3 px-6 rounded-xl transition-colors text-sm"
            >
              {isPending ? 'Enviando solicitud...' : 'Enviar solicitud al equipo IT →'}
            </button>
            <p className="text-center text-[10px] text-[#6b7a99] mt-3">
              Recibirás un número de ticket para dar seguimiento a tu solicitud
            </p>
          </div>
        </form>
      </div>
    </div>
  )
}
