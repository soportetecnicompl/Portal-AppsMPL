'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { PortalUser } from '@/lib/portal-admin/types'
import {
  createPortalUser, updatePortalUser, deletePortalUser,
  grantPortalAccess, revokePortalAccess, enviarCorreoBienvenida, setUserEmpresas,
} from '@/lib/portal-admin/actions'
import { esUltimoSuperAdminActivo } from '@/lib/portal-admin/super-admin'
import type { Portal } from '@/lib/portales'
import type { Empresa } from '@/lib/empresas/types'
import { PortalIcon } from '@/components/portal-icon'
import { fechaCorta } from '@/lib/formato'
import { X, Check, Pencil, Zap, CircleCheck, CircleX, Search, Plus, User, AlertCircle, Mail } from 'lucide-react'
import { Button } from '@/components/ui/button'

type RoleOption = { value: string; label: string; desc: string }

// ─── Toast ────────────────────────────────────────────────────
function useToast() {
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null)
  function show(msg: string, ok = true) {
    setToast({ msg, ok })
    setTimeout(() => setToast(null), 3000)
  }
  return { toast, show }
}

// ─── Avatar ───────────────────────────────────────────────────
function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' }) {
  const initials = name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase() || '?'
  const sz = size === 'sm' ? 'w-7 h-7 text-[10px]' : size === 'lg' ? 'w-12 h-12 text-base' : 'w-9 h-9 text-xs'
  return (
    <div className={`${sz} rounded-full bg-gradient-to-br from-brand to-brand-hover flex items-center justify-center text-ink-0 font-bold flex-shrink-0`}>
      {initials}
    </div>
  )
}

// ─── Role Badge ───────────────────────────────────────────────
// ─── Modal crear usuario ──────────────────────────────────────
function CreateUserModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [isPending, startTransition] = useTransition()
  const [email, setEmail] = useState('')
  const [full_name, setFullName] = useState('')
  const [error, setError] = useState('')

  function handleSubmit() {
    if (!email.trim()) { setError('El correo es requerido'); return }
    if (!full_name.trim()) { setError('El nombre es requerido'); return }
    setError('')
    startTransition(async () => {
      const res = await createPortalUser(email.trim(), full_name.trim())
      if (res.error) { setError(res.error); return }
      onCreated(); onClose()
    })
  }

  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-ink-0 rounded-md shadow-12 w-[420px] max-w-full">
        <div className="px-6 py-4 border-b border-brand-10 flex items-center justify-between">
          <h3 className="font-bold text-brand-100">Añadir usuario</h3>
          <button onClick={onClose} className="text-ink-40 hover:text-ink-60 leading-none"><X className="w-5 h-5" strokeWidth={2} aria-hidden /></button>
        </div>
        <div className="px-6 py-5 space-y-4">
          {error && <p className="text-xs text-error-100 bg-error-10 border border-error-100/20 rounded-sm px-3 py-2 flex items-center gap-1.5"><AlertCircle className="w-4 h-4 flex-shrink-0" strokeWidth={2} aria-hidden />{error}</p>}
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Nombre completo</label>
            <input
              className="border border-brand-10 rounded-sm px-3 py-2.5 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 w-full"
              placeholder="Ej: Juan Pérez"
              value={full_name}
              onChange={e => setFullName(e.target.value)}
              autoFocus
            />
          </div>
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Correo electrónico</label>
            <input
              className="border border-brand-10 rounded-sm px-3 py-2.5 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 w-full"
              placeholder="usuario@mpl.hn"
              value={email}
              onChange={e => setEmail(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleSubmit()}
            />
            {/*
              Decía "Solo cuentas @mpl.hn", y dejó de ser cierto: el alta acepta cualquier dominio
              desde que el portal permite invitar gente de las otras empresas del grupo. Lo que
              importa que se entienda acá es la consecuencia — para alguien de fuera del dominio,
              ESTA fila es lo único que lo deja iniciar sesión, y desactivarla se lo quita.
            */}
            <p className="text-[10px] text-ink-40 mt-1">
              Cualquier dominio. Fuera de @mpl.hn, esta invitación es lo único que le permite entrar.
            </p>
          </div>
        </div>
        <div className="px-6 py-4 border-t border-brand-10 bg-page rounded-b-md flex justify-end gap-2">
          <button onClick={onClose} className="border border-brand-10 text-ink-60 text-sm px-4 py-2 rounded-sm bg-ink-0">Cancelar</button>
          <button onClick={handleSubmit} disabled={isPending} className="bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-5 py-2 rounded-sm disabled:opacity-50">
            {isPending ? 'Creando...' : 'Crear usuario'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Panel derecho: detalle del usuario ──────────────────────
function UserDetailPanel({
  user, portals, rolesByPortal, empresas, esUltimoSuperAdmin, onUpdated,
}: {
  user: PortalUser
  portals: Portal[]
  rolesByPortal: Record<string, RoleOption[]>
  empresas: Empresa[]
  /** Es el único super admin activo: no se le puede quitar el flag ni desactivar. */
  esUltimoSuperAdmin: boolean
  onUpdated: () => void
}) {
  const [isPending, startTransition] = useTransition()
  const { toast, show } = useToast()
  const [editName, setEditName] = useState(user.full_name)
  const [editingName, setEditingName] = useState(false)

  // La lista de empresas llega con las inactivas incluidas (`getEmpresas({ incluirInactivas: true })`
  // en app/portales/admin/usuarios/page.tsx): esta pantalla es la que las administra.
  const empresasActivas = empresas.filter(e => e.activo)
  const sinEmpresasActivas =
    !user.is_super_admin &&
    !empresasActivas.some(e => (user.empresas ?? []).includes(e.id))

  function handleTogglePortal(portal: Portal) {
    const current = new Map((user.access ?? []).map(a => [a.portal_id, a])).get(portal.id)
    startTransition(async () => {
      if (current) {
        const res = await revokePortalAccess(user.id, portal.id)
        if (res.error) { show(res.error, false); return }
        show(`Acceso a ${portal.nombre} removido`)
      } else {
        const roles = rolesByPortal[portal.id] ?? []
        const defaultRole = roles.at(-1)?.value ?? 'viewer'
        const res = await grantPortalAccess(user.id, portal.id, defaultRole)
        if (res.error) { show(res.error, false); return }
        show(`Acceso a ${portal.nombre} otorgado`)
      }
      onUpdated()
    })
  }

  function handleRoleChange(portal: Portal, role: string) {
    startTransition(async () => {
      const res = await grantPortalAccess(user.id, portal.id, role)
      if (res.error) { show(res.error, false); return }
      show(`Rol actualizado en ${portal.nombre}`)
      onUpdated()
    })
  }

  function handleToggleEmpresa(empresa: Empresa) {
    const actuales = user.empresas ?? []
    const yaEsta = actuales.includes(empresa.id)
    const nuevaLista = yaEsta ? actuales.filter(id => id !== empresa.id) : [...actuales, empresa.id]
    startTransition(async () => {
      const res = await setUserEmpresas(user.id, nuevaLista)
      if (res.error) { show(res.error, false); return }
      show(yaEsta ? `Acceso a ${empresa.nombre} removido` : `Acceso a ${empresa.nombre} otorgado`)
      onUpdated()
    })
  }

  function handleToggleConsolidado() {
    startTransition(async () => {
      const res = await updatePortalUser(user.id, { puede_ver_consolidado: !user.puede_ver_consolidado })
      if (res.error) { show(res.error, false); return }
      show(user.puede_ver_consolidado ? 'Consolidado del grupo removido' : 'Consolidado del grupo otorgado')
      onUpdated()
    })
  }

  function handleToggleProp(prop: 'is_super_admin' | 'active', current: boolean) {
    startTransition(async () => {
      const res = await updatePortalUser(user.id, { [prop]: !current })
      if (res.error) { show(res.error, false); return }
      show(prop === 'active' ? (!current ? 'Usuario activado' : 'Usuario desactivado') : (!current ? 'Super admin activado' : 'Super admin removido'))
      onUpdated()
    })
  }

  function handleSaveName() {
    if (!editName.trim()) return
    startTransition(async () => {
      const res = await updatePortalUser(user.id, { full_name: editName.trim() })
      if (res.error) { show(res.error, false); return }
      show('Nombre actualizado')
      setEditingName(false)
      onUpdated()
    })
  }

  // Real-time access map from prop (re-renders when parent refreshes)
  const realAccessMap = new Map((user.access ?? []).map(a => [a.portal_id, a]))

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header del usuario */}
      <div className="px-6 py-5 border-b border-brand-10 flex-shrink-0">
        <div className="flex items-center gap-4 mb-4">
          <Avatar name={user.full_name || user.email} size="lg" />
          <div className="flex-1 min-w-0">
            {editingName ? (
              <div className="flex gap-2 items-center">
                <input
                  className="border border-brand-10 rounded-sm px-2 py-1.5 text-sm outline-none focus:border-brand flex-1"
                  value={editName}
                  onChange={e => setEditName(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') handleSaveName(); if (e.key === 'Escape') setEditingName(false) }}
                  autoFocus
                />
                <Button tamano="sm" onClick={handleSaveName} cargando={isPending} aria-label="Guardar nombre"
                  icono={<Check className="w-4 h-4" strokeWidth={2} aria-hidden />} />
                <button onClick={() => setEditingName(false)} className="text-ink-40 px-1.5 py-1.5 hover:text-ink-60"><X className="w-4 h-4" strokeWidth={2} aria-hidden /></button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <p className="font-bold text-brand-100 text-base truncate">{user.full_name || '(sin nombre)'}</p>
                <button onClick={() => { setEditName(user.full_name); setEditingName(true) }} className="text-ink-40 hover:text-ink-60 flex-shrink-0"><Pencil className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /></button>
              </div>
            )}
            <p className="text-sm text-ink-40 truncate">{user.email}</p>
          </div>
        </div>

        {/* Toggles */}
        <div className="flex gap-3">
          <Toggle
            label="Activo"
            value={user.active}
            onClick={() => handleToggleProp('active', user.active)}
            disabled={isPending || esUltimoSuperAdmin}
            onColor="bg-success-150"
          />
          <Toggle
            label="Super Admin"
            value={user.is_super_admin}
            onClick={() => handleToggleProp('is_super_admin', user.is_super_admin)}
            disabled={isPending || esUltimoSuperAdmin}
            onColor="bg-error-150"
          />
        </div>
        {esUltimoSuperAdmin && (
          <p className="mt-2 flex items-start gap-1.5 text-xs text-warning-150 font-medium">
            <AlertCircle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
            Es el único super administrador activo. Otorga super admin a otro
            usuario antes de quitárselo o desactivarlo.
          </p>
        )}

        <BotonBienvenida user={user} disabled={isPending} onSent={onUpdated} notificar={show} />
      </div>

      {/* Acceso a portales */}
      <div className="flex-1 overflow-y-auto">
        <div className="px-6 py-4">
          <p className="text-xs font-bold uppercase tracking-widest text-ink-40 mb-3">Acceso a Portales</p>

          {user.is_super_admin && (
            <div className="mb-4 bg-warning-10 border border-warning-150/20 rounded-md px-3 py-2.5 text-xs text-warning-150 font-medium flex items-center gap-2">
              <Zap className="w-4 h-4 flex-shrink-0" strokeWidth={2} aria-hidden />
              Super admin — tiene acceso total a todos los portales sin restricción
            </div>
          )}

          <div className="space-y-2">
            {portals.filter(p => p.url !== '#' || p.id === 'it-manager').map(portal => {
              const access = realAccessMap.get(portal.id)
              const hasAccess = !!access
              const roles = rolesByPortal[portal.id] ?? []
              return (
                <PortalAccessRow
                  key={portal.id}
                  portal={portal}
                  hasAccess={hasAccess}
                  currentRole={access?.role}
                  roles={roles}
                  disabled={isPending || user.is_super_admin}
                  onToggle={() => handleTogglePortal(portal)}
                  onRoleChange={role => handleRoleChange(portal, role)}
                />
              )
            })}
            {portals.filter(p => p.url === '#' && p.id !== 'it-manager').map(portal => {
              const access = realAccessMap.get(portal.id)
              const hasAccess = !!access
              const roles = rolesByPortal[portal.id] ?? []
              return (
                <PortalAccessRow
                  key={portal.id}
                  portal={portal}
                  hasAccess={hasAccess}
                  currentRole={access?.role}
                  roles={roles}
                  disabled={isPending || user.is_super_admin}
                  onToggle={() => handleTogglePortal(portal)}
                  onRoleChange={role => handleRoleChange(portal, role)}
                  comingSoon
                />
              )
            })}
          </div>
        </div>

        {/* Empresas */}
        <div className="px-6 py-4 border-t border-brand-10">
          <p className="text-xs font-bold uppercase tracking-widest text-ink-40 mb-3">Empresas</p>

          {user.is_super_admin ? (
            <p className="text-xs text-ink-40">
              Super administrador: ve todas las empresas activas, incluidas las que se creen después.
            </p>
          ) : (
            <>
              {/*
                Se cuentan los accesos a empresas ACTIVAS, no las filas de `user_empresa_access`.
                `getEmpresasDeUsuario` intersecta los accesos con las empresas activas: a quien le
                quede una sola empresa y esa se desactive le devuelve `[]`, y el guard lo deja
                afuera de RRHH y de IT Manager. Contando filas de acceso a secas, esta pantalla
                —que es el ÚNICO lugar donde eso se arregla— no señalaba el problema y el usuario
                quedaba bloqueado en silencio.
              */}
              {sinEmpresasActivas && (
                <p className="text-xs text-amber-700 mb-3">
                  {(user.empresas?.length ?? 0) === 0
                    ? 'Sin empresas asignadas: no puede entrar a Recursos Humanos ni a IT Manager.'
                    : 'Sus empresas asignadas están todas desactivadas: no puede entrar a Recursos Humanos ni a IT Manager.'}
                </p>
              )}
              <div className="space-y-2">
                {empresasActivas.map(empresa => {
                  const tieneAcceso = (user.empresas ?? []).includes(empresa.id)
                  return (
                    <button
                      key={empresa.id}
                      onClick={() => handleToggleEmpresa(empresa)}
                      disabled={isPending}
                      className={`w-full flex items-center gap-3 rounded-md border p-3 transition-all text-left ${
                        tieneAcceso ? 'border-brand-30 bg-brand-10/50' : 'border-brand-10 bg-ink-0'
                      } disabled:opacity-50`}
                    >
                      <span
                        className={`w-9 h-5 rounded-full transition-colors relative flex-shrink-0 ${tieneAcceso ? 'bg-brand' : 'bg-ink-10'}`}
                        aria-hidden
                      >
                        <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-ink-0 shadow-4 transition-transform ${tieneAcceso ? 'translate-x-4' : 'translate-x-0'}`} />
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-brand-100 leading-none">{empresa.nombre}</p>
                        <p className="text-[10px] text-ink-40 mt-0.5">{empresa.codigo}</p>
                      </div>
                    </button>
                  )
                })}
              </div>

              <button
                onClick={handleToggleConsolidado}
                disabled={isPending}
                className={`mt-3 w-full flex items-center gap-3 rounded-md border p-3 transition-all text-left ${
                  user.puede_ver_consolidado ? 'border-brand-30 bg-brand-10/50' : 'border-brand-10 bg-ink-0'
                } disabled:opacity-50`}
              >
                <span
                  className={`w-9 h-5 rounded-full transition-colors relative flex-shrink-0 ${user.puede_ver_consolidado ? 'bg-brand' : 'bg-ink-10'}`}
                  aria-hidden
                >
                  <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-ink-0 shadow-4 transition-transform ${user.puede_ver_consolidado ? 'translate-x-4' : 'translate-x-0'}`} />
                </span>
                <p className="text-sm font-semibold text-brand-100 leading-none">Puede ver el consolidado del grupo</p>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Toast */}
      {toast && (
        <div className={`fixed bottom-5 right-5 z-[200] flex items-center gap-2 px-4 py-2.5 rounded-md shadow-8 border text-sm font-medium ${toast.ok ? 'bg-ink-0 border-success-150/20 text-success-150' : 'bg-ink-0 border-error-100/20 text-error-150'}`}>
          {toast.ok ? <CircleCheck className="w-4 h-4 flex-shrink-0" strokeWidth={2} aria-hidden /> : <CircleX className="w-4 h-4 flex-shrink-0" strokeWidth={2} aria-hidden />}
          {toast.msg}
        </div>
      )}
    </div>
  )
}

/**
 * Manda el correo con el link al portal y los módulos asignados.
 *
 * Va aquí y no en el modal de alta porque al crear el usuario todavía no tiene
 * ningún módulo: el correo se manda cuando ya se le marcaron sus accesos. La
 * server action rechaza el envío si la lista sigue vacía.
 */
function BotonBienvenida({ user, disabled, onSent, notificar }: {
  user: PortalUser
  disabled: boolean
  onSent: () => void
  notificar: (msg: string, ok?: boolean) => void
}) {
  const [isPending, startTransition] = useTransition()
  const yaSeEnvio = !!user.welcome_sent_at

  function handleClick() {
    // Solo el reenvío pregunta: el primer envío es lo que el botón anuncia, pero
    // un segundo correo al mismo usuario casi siempre es un clic de más.
    if (yaSeEnvio && !window.confirm(`¿Reenviar el correo de bienvenida a ${user.email}?`)) return

    startTransition(async () => {
      const res = await enviarCorreoBienvenida(user.id)
      if (res.error) { notificar(res.error, false); return }
      notificar(`Correo de bienvenida enviado a ${user.email}`)
      onSent()
    })
  }

  return (
    <div className="mt-3">
      <button
        onClick={handleClick}
        disabled={disabled || isPending}
        className={`flex items-center gap-2 text-sm font-semibold px-4 py-2 rounded-sm border transition-colors disabled:opacity-50 ${
          yaSeEnvio
            ? 'bg-ink-0 border-brand-10 text-ink-60 hover:border-brand-30'
            : 'bg-brand-hover hover:bg-brand border-transparent text-ink-0'
        }`}
      >
        <Mail className="w-4 h-4 flex-shrink-0" strokeWidth={2} aria-hidden />
        {isPending ? 'Enviando...' : yaSeEnvio ? 'Reenviar bienvenida' : 'Enviar correo de bienvenida'}
      </button>
      {yaSeEnvio && (
        <p className="text-[10px] text-ink-40 mt-1.5">Enviado el {fechaCorta(user.welcome_sent_at)}</p>
      )}
    </div>
  )
}

function Toggle({ label, value, onClick, disabled, onColor }: {
  label: string; value: boolean; onClick: () => void; disabled?: boolean; onColor?: string
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`flex items-center gap-2 text-xs font-medium px-3 py-1.5 rounded-sm border transition-colors ${
        value ? `${onColor ?? 'bg-brand'} border-transparent text-ink-0` : 'bg-page border-brand-10 text-ink-60'
      } disabled:opacity-50`}
    >
      <span className={`w-3.5 h-3.5 rounded-full border-2 flex-shrink-0 ${value ? 'bg-ink-0 border-ink-0' : 'border-ink-40'}`} />
      {label}
    </button>
  )
}

function PortalAccessRow({ portal, hasAccess, currentRole, roles, disabled, onToggle, onRoleChange, comingSoon }: {
  portal: Portal
  hasAccess: boolean
  currentRole?: string
  roles: RoleOption[]
  disabled: boolean
  onToggle: () => void
  onRoleChange: (role: string) => void
  comingSoon?: boolean
}) {
  return (
    <div className={`rounded-md border p-3 transition-all ${
      hasAccess ? 'border-brand-30 bg-brand-10/50' : 'border-brand-10 bg-ink-0'
    } ${comingSoon ? 'opacity-50' : ''}`}>
      <div className="flex items-center gap-3">
        {/* Toggle */}
        <button
          onClick={onToggle}
          disabled={disabled || comingSoon}
          className={`w-9 h-5 rounded-full transition-colors relative flex-shrink-0 ${hasAccess ? 'bg-brand' : 'bg-ink-10'} disabled:opacity-50`}
          aria-label={hasAccess ? 'Revocar acceso' : 'Dar acceso'}
        >
          <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-ink-0 shadow-4 transition-transform ${hasAccess ? 'translate-x-4' : 'translate-x-0'}`} />
        </button>

        {/* Icono y nombre */}
        <PortalIcon name={portal.icon} className="w-5 h-5 flex-shrink-0 text-brand" strokeWidth={2} />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-brand-100 leading-none">{portal.nombre}</p>
          <p className="text-[10px] text-ink-40 mt-0.5">{portal.categoria}{comingSoon ? ' · Próximamente' : ''}</p>
        </div>

        {/* Role selector */}
        {hasAccess && !comingSoon && (
          <select
            // `roles.at(-1)?.value ?? ''` y no `roles[roles.length - 1].value`: el indexado
            // directo revienta el componente si el portal tiene acceso otorgado y CERO filas en
            // portal_roles. Era inalcanzable mientras rrhh estuviera en "Próximamente" (su
            // toggle estaba deshabilitado); al apuntar su url deja de estarlo, y esta pantalla
            // es justamente la que se necesitaría para arreglarlo.
            value={currentRole ?? roles.at(-1)?.value ?? ''}
            onChange={e => onRoleChange(e.target.value)}
            disabled={disabled}
            className="text-xs border border-brand-30 rounded-sm px-2 py-1 outline-none focus:border-brand bg-ink-0 text-brand font-medium cursor-pointer flex-shrink-0"
          >
            {roles.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        )}
      </div>

      {/* Descripción del rol seleccionado */}
      {hasAccess && currentRole && !comingSoon && (
        <p className="text-[10px] text-ink-40 mt-2 ml-8 pl-3 border-l-2 border-brand-30">
          {roles.find(r => r.value === currentRole)?.desc}
        </p>
      )}
    </div>
  )
}

// ─── Componente principal ─────────────────────────────────────
export function UsersPortalView({
  users,
  portals,
  rolesByPortal,
  empresas,
}: {
  users: PortalUser[]
  portals: Portal[]
  rolesByPortal: Record<string, RoleOption[]>
  empresas: Empresa[]
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const { toast, show } = useToast()
  const [q, setQ] = useState('')
  const [selected, setSelected] = useState<PortalUser | null>(null)
  const [showCreate, setShowCreate] = useState(false)

  const filtered = users.filter(u => {
    if (!q) return true
    return [u.full_name, u.email].some(v => v.toLowerCase().includes(q.toLowerCase()))
  })

  function handleDelete(u: PortalUser) {
    if (!window.confirm(`¿Eliminar al usuario ${u.full_name || u.email}?`)) return
    startTransition(async () => {
      const res = await deletePortalUser(u.id)
      if (res.error) { show(res.error, false); return }
      if (selected?.id === u.id) setSelected(null)
      show('Usuario eliminado')
      router.refresh()
    })
  }


  return (
    <div className="flex rounded-md border border-brand-10 shadow-2 overflow-hidden bg-ink-0" style={{ height: 'calc(100vh - 220px)', minHeight: '520px' }}>

      {/* ── Panel izquierdo: lista de usuarios ── */}
      <div className="w-80 flex-shrink-0 border-r border-brand-10 flex flex-col">
        {/* Toolbar */}
        <div className="px-4 py-3 border-b border-brand-10 space-y-2">
          <div className="relative">
            <Search className="w-4 h-4 text-ink-40 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" strokeWidth={2} aria-hidden />
            <input
              className="border border-brand-10 rounded-sm pl-9 pr-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 bg-ink-0 w-full"
              placeholder="Buscar usuario..."
              value={q}
              onChange={e => setQ(e.target.value)}
            />
          </div>
          <button
            onClick={() => setShowCreate(true)}
            className="w-full bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold py-2 rounded-sm transition-colors flex items-center justify-center gap-1.5"
          >
            <Plus className="w-4 h-4 flex-shrink-0" strokeWidth={2} aria-hidden />
            Añadir usuario
          </button>
        </div>

        {/* Lista */}
        <div className="overflow-y-auto flex-1">
          {filtered.length === 0 ? (
            <p className="text-center text-sm text-ink-40 py-12">Sin usuarios</p>
          ) : filtered.map(u => {
            const isSelected = selected?.id === u.id
            const accessCount = u.access?.length ?? 0
            return (
              <button
                key={u.id}
                onClick={() => setSelected(u)}
                className={`w-full flex items-center gap-3 px-4 py-3 border-b border-brand-10 text-left transition-colors ${
                  isSelected
                    ? 'bg-brand-10 border-l-[3px] border-l-brand pl-[13px]'
                    : 'hover:bg-page border-l-[3px] border-l-transparent'
                }`}
              >
                <Avatar name={u.full_name || u.email} size="sm" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <p className="text-sm font-medium text-brand-100 truncate leading-tight">
                      {u.full_name || <span className="text-ink-40 italic">(sin nombre)</span>}
                    </p>
                    {u.is_super_admin && <span className="text-[9px] px-1 py-0.5 rounded bg-error-10 text-error-100 font-bold flex-shrink-0">SA</span>}
                  </div>
                  <p className="text-xs text-ink-40 truncate">{u.email}</p>
                  <p className="text-[10px] text-ink-40 mt-0.5">
                    {u.is_super_admin ? 'Todos los portales' : accessCount === 0 ? 'Sin acceso' : `${accessCount} portal${accessCount !== 1 ? 'es' : ''}`}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1 flex-shrink-0">
                  <span className={`w-2 h-2 rounded-full ${u.active ? 'bg-success-150' : 'bg-ink-40'}`} />
                  <button
                    onClick={e => { e.stopPropagation(); handleDelete(u) }}
                    disabled={isPending || esUltimoSuperAdminActivo(users, u.id)}
                    className="text-ink-40 hover:text-error-100 transition-colors disabled:opacity-30 disabled:hover:text-ink-40"
                    title={esUltimoSuperAdminActivo(users, u.id)
                      ? 'No se puede eliminar: es el único super administrador activo'
                      : 'Eliminar usuario'}
                  >
                    <X className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
                  </button>
                </div>
              </button>
            )
          })}
        </div>

        {/* Footer count */}
        <div className="px-4 py-2.5 border-t border-brand-10 bg-page">
          <p className="text-xs text-ink-40">{filtered.length} usuario{filtered.length !== 1 ? 's' : ''} · {users.filter(u => u.active).length} activos</p>
        </div>
      </div>

      {/* ── Panel derecho: detalle ── */}
      <div className="flex-1 overflow-hidden">
        {!selected ? (
          <div className="flex flex-col items-center justify-center h-full text-ink-40 gap-3 select-none">
            <User className="w-16 h-16 opacity-30" strokeWidth={1.75} aria-hidden />
            <p className="text-sm text-ink-40">Selecciona un usuario para gestionar sus permisos</p>
          </div>
        ) : (
          <UserDetailPanel
            key={selected.id}
            user={users.find(u => u.id === selected.id) ?? selected}
            portals={portals}
            rolesByPortal={rolesByPortal}
            empresas={empresas}
            esUltimoSuperAdmin={esUltimoSuperAdminActivo(users, selected.id)}
            onUpdated={() => { router.refresh() }}
          />
        )}
      </div>

      {/* Modal crear */}
      {showCreate && (
        <CreateUserModal
          onClose={() => setShowCreate(false)}
          onCreated={() => { router.refresh(); setShowCreate(false) }}
        />
      )}

      {/* Toast global */}
      {toast && (
        <div className={`fixed bottom-5 right-5 z-[100] flex items-center gap-2 px-4 py-2.5 rounded-md shadow-8 border text-sm font-medium ${toast.ok ? 'bg-ink-0 border-success-150/20 text-success-150' : 'bg-ink-0 border-error-100/20 text-error-150'}`}>
          {toast.ok ? <CircleCheck className="w-4 h-4 flex-shrink-0" strokeWidth={2} aria-hidden /> : <CircleX className="w-4 h-4 flex-shrink-0" strokeWidth={2} aria-hidden />}
          {toast.msg}
        </div>
      )}
    </div>
  )
}
