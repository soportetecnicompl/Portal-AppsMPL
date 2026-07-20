'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { PortalUser } from '@/lib/portal-admin/types'
import {
  createPortalUser, updatePortalUser, deletePortalUser,
  grantPortalAccess, revokePortalAccess,
} from '@/lib/portal-admin/actions'
import type { Portal } from '@/lib/portales'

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
    <div className={`${sz} rounded-full bg-gradient-to-br from-blue-600 to-indigo-700 flex items-center justify-center text-white font-bold flex-shrink-0`}>
      {initials}
    </div>
  )
}

// ─── Role Badge ───────────────────────────────────────────────
function RoleBadge({ role }: { role: string }) {
  const cls =
    role === 'admin'   ? 'bg-red-50 text-red-700 border-red-200' :
    role === 'tecnico' ? 'bg-blue-50 text-blue-700 border-blue-200' :
                         'bg-gray-100 text-gray-600 border-gray-200'
  const label =
    role === 'admin'   ? 'Admin' :
    role === 'tecnico' ? 'Técnico' : 'Lectura'
  return <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${cls}`}>{label}</span>
}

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
      <div className="bg-white rounded-2xl shadow-2xl w-[420px] max-w-full">
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
          <h3 className="font-bold text-gray-900">Añadir usuario</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none">✕</button>
        </div>
        <div className="px-6 py-5 space-y-4">
          {error && <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">❌ {error}</p>}
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-gray-500 block mb-1.5">Nombre completo</label>
            <input
              className="border border-gray-200 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 w-full"
              placeholder="Ej: Juan Pérez"
              value={full_name}
              onChange={e => setFullName(e.target.value)}
              autoFocus
            />
          </div>
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-gray-500 block mb-1.5">Correo electrónico</label>
            <input
              className="border border-gray-200 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 w-full"
              placeholder="usuario@mpl.hn"
              value={email}
              onChange={e => setEmail(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleSubmit()}
            />
            <p className="text-[10px] text-gray-400 mt-1">Solo cuentas @mpl.hn</p>
          </div>
        </div>
        <div className="px-6 py-4 border-t border-gray-100 bg-gray-50 rounded-b-2xl flex justify-end gap-2">
          <button onClick={onClose} className="border border-gray-200 text-gray-500 text-sm px-4 py-2 rounded-lg bg-white">Cancelar</button>
          <button onClick={handleSubmit} disabled={isPending} className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-5 py-2 rounded-lg disabled:opacity-50">
            {isPending ? 'Creando...' : 'Crear usuario'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Panel derecho: detalle del usuario ──────────────────────
function UserDetailPanel({
  user, portals, rolesByPortal, onUpdated,
}: {
  user: PortalUser
  portals: Portal[]
  rolesByPortal: Record<string, RoleOption[]>
  onUpdated: () => void
}) {
  const [isPending, startTransition] = useTransition()
  const { toast, show } = useToast()
  const [editName, setEditName] = useState(user.full_name)
  const [editingName, setEditingName] = useState(false)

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
      <div className="px-6 py-5 border-b border-gray-100 flex-shrink-0">
        <div className="flex items-center gap-4 mb-4">
          <Avatar name={user.full_name || user.email} size="lg" />
          <div className="flex-1 min-w-0">
            {editingName ? (
              <div className="flex gap-2 items-center">
                <input
                  className="border border-gray-200 rounded-lg px-2 py-1.5 text-sm outline-none focus:border-blue-500 flex-1"
                  value={editName}
                  onChange={e => setEditName(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') handleSaveName(); if (e.key === 'Escape') setEditingName(false) }}
                  autoFocus
                />
                <button onClick={handleSaveName} disabled={isPending} className="text-xs bg-blue-600 text-white px-2.5 py-1.5 rounded-lg font-semibold">✓</button>
                <button onClick={() => setEditingName(false)} className="text-xs text-gray-400 px-1.5 py-1.5 hover:text-gray-600">✕</button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <p className="font-bold text-gray-900 text-base truncate">{user.full_name || '(sin nombre)'}</p>
                <button onClick={() => { setEditName(user.full_name); setEditingName(true) }} className="text-gray-300 hover:text-gray-500 text-xs flex-shrink-0">✏️</button>
              </div>
            )}
            <p className="text-sm text-gray-400 truncate">{user.email}</p>
          </div>
        </div>

        {/* Toggles */}
        <div className="flex gap-3">
          <Toggle
            label="Activo"
            value={user.active}
            onClick={() => handleToggleProp('active', user.active)}
            disabled={isPending}
            onColor="bg-green-500"
          />
          <Toggle
            label="Super Admin"
            value={user.is_super_admin}
            onClick={() => handleToggleProp('is_super_admin', user.is_super_admin)}
            disabled={isPending}
            onColor="bg-red-500"
          />
        </div>
      </div>

      {/* Acceso a portales */}
      <div className="flex-1 overflow-y-auto">
        <div className="px-6 py-4">
          <p className="text-xs font-bold uppercase tracking-widest text-gray-400 mb-3">Acceso a Portales</p>

          {user.is_super_admin && (
            <div className="mb-4 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5 text-xs text-amber-700 font-medium">
              ⚡ Super admin — tiene acceso total a todos los portales sin restricción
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
      </div>

      {/* Toast */}
      {toast && (
        <div className={`fixed bottom-5 right-5 z-[200] flex items-center gap-2 px-4 py-2.5 rounded-xl shadow-lg border text-sm font-medium ${toast.ok ? 'bg-white border-green-300 text-green-700' : 'bg-white border-red-300 text-red-700'}`}>
          {toast.ok ? '✅' : '❌'} {toast.msg}
        </div>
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
      className={`flex items-center gap-2 text-xs font-medium px-3 py-1.5 rounded-lg border transition-colors ${
        value ? `${onColor ?? 'bg-blue-500'} border-transparent text-white` : 'bg-gray-50 border-gray-200 text-gray-500'
      } disabled:opacity-50`}
    >
      <span className={`w-3.5 h-3.5 rounded-full border-2 flex-shrink-0 ${value ? 'bg-white border-white' : 'border-gray-400'}`} />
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
    <div className={`rounded-xl border p-3 transition-all ${
      hasAccess ? 'border-blue-200 bg-blue-50/50' : 'border-gray-100 bg-white'
    } ${comingSoon ? 'opacity-50' : ''}`}>
      <div className="flex items-center gap-3">
        {/* Toggle */}
        <button
          onClick={onToggle}
          disabled={disabled || comingSoon}
          className={`w-9 h-5 rounded-full transition-colors relative flex-shrink-0 ${hasAccess ? 'bg-blue-600' : 'bg-gray-200'} disabled:opacity-50`}
          aria-label={hasAccess ? 'Revocar acceso' : 'Dar acceso'}
        >
          <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${hasAccess ? 'translate-x-4' : 'translate-x-0'}`} />
        </button>

        {/* Icono y nombre */}
        <span className="text-lg flex-shrink-0">{portal.emoji}</span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-gray-900 leading-none">{portal.nombre}</p>
          <p className="text-[10px] text-gray-400 mt-0.5">{portal.categoria}{comingSoon ? ' · Próximamente' : ''}</p>
        </div>

        {/* Role selector */}
        {hasAccess && !comingSoon && (
          <select
            value={currentRole ?? roles[roles.length - 1].value}
            onChange={e => onRoleChange(e.target.value)}
            disabled={disabled}
            className="text-xs border border-blue-200 rounded-lg px-2 py-1 outline-none focus:border-blue-500 bg-white text-blue-700 font-medium cursor-pointer flex-shrink-0"
          >
            {roles.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        )}
      </div>

      {/* Descripción del rol seleccionado */}
      {hasAccess && currentRole && !comingSoon && (
        <p className="text-[10px] text-gray-400 mt-2 ml-8 pl-3 border-l-2 border-blue-200">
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
}: {
  users: PortalUser[]
  portals: Portal[]
  rolesByPortal: Record<string, RoleOption[]>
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

  function refresh() {
    router.refresh()
    // Keep selected user updated after refresh
    const updated = users.find(u => u.id === selected?.id)
    if (updated) setSelected(updated)
  }

  return (
    <div className="flex rounded-2xl border border-gray-200 shadow-sm overflow-hidden bg-white" style={{ height: 'calc(100vh - 220px)', minHeight: '520px' }}>

      {/* ── Panel izquierdo: lista de usuarios ── */}
      <div className="w-80 flex-shrink-0 border-r border-gray-200 flex flex-col">
        {/* Toolbar */}
        <div className="px-4 py-3 border-b border-gray-100 space-y-2">
          <input
            className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 bg-white w-full"
            placeholder="🔍 Buscar usuario..."
            value={q}
            onChange={e => setQ(e.target.value)}
          />
          <button
            onClick={() => setShowCreate(true)}
            className="w-full bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold py-2 rounded-lg transition-colors text-center"
          >
            + Añadir usuario
          </button>
        </div>

        {/* Lista */}
        <div className="overflow-y-auto flex-1">
          {filtered.length === 0 ? (
            <p className="text-center text-sm text-gray-400 py-12">Sin usuarios</p>
          ) : filtered.map(u => {
            const isSelected = selected?.id === u.id
            const accessCount = u.access?.length ?? 0
            return (
              <button
                key={u.id}
                onClick={() => setSelected(u)}
                className={`w-full flex items-center gap-3 px-4 py-3 border-b border-gray-50 text-left transition-colors ${
                  isSelected
                    ? 'bg-blue-50 border-l-[3px] border-l-blue-600 pl-[13px]'
                    : 'hover:bg-gray-50 border-l-[3px] border-l-transparent'
                }`}
              >
                <Avatar name={u.full_name || u.email} size="sm" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate leading-tight">
                      {u.full_name || <span className="text-gray-400 italic">(sin nombre)</span>}
                    </p>
                    {u.is_super_admin && <span className="text-[9px] px-1 py-0.5 rounded bg-red-100 text-red-600 font-bold flex-shrink-0">SA</span>}
                  </div>
                  <p className="text-xs text-gray-400 truncate">{u.email}</p>
                  <p className="text-[10px] text-gray-300 mt-0.5">
                    {u.is_super_admin ? 'Todos los portales' : accessCount === 0 ? 'Sin acceso' : `${accessCount} portal${accessCount !== 1 ? 'es' : ''}`}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1 flex-shrink-0">
                  <span className={`w-2 h-2 rounded-full ${u.active ? 'bg-green-400' : 'bg-gray-300'}`} />
                  <button
                    onClick={e => { e.stopPropagation(); handleDelete(u) }}
                    disabled={isPending}
                    className="text-gray-300 hover:text-red-400 text-[10px] transition-colors"
                    title="Eliminar usuario"
                  >
                    ✕
                  </button>
                </div>
              </button>
            )
          })}
        </div>

        {/* Footer count */}
        <div className="px-4 py-2.5 border-t border-gray-100 bg-gray-50">
          <p className="text-xs text-gray-400">{filtered.length} usuario{filtered.length !== 1 ? 's' : ''} · {users.filter(u => u.active).length} activos</p>
        </div>
      </div>

      {/* ── Panel derecho: detalle ── */}
      <div className="flex-1 overflow-hidden">
        {!selected ? (
          <div className="flex flex-col items-center justify-center h-full text-gray-300 gap-3 select-none">
            <span className="text-6xl opacity-30">👤</span>
            <p className="text-sm text-gray-400">Selecciona un usuario para gestionar sus permisos</p>
          </div>
        ) : (
          <UserDetailPanel
            key={selected.id}
            user={users.find(u => u.id === selected.id) ?? selected}
            portals={portals}
            rolesByPortal={rolesByPortal}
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
        <div className={`fixed bottom-5 right-5 z-[100] flex items-center gap-2 px-4 py-2.5 rounded-xl shadow-lg border text-sm font-medium ${toast.ok ? 'bg-white border-green-300 text-green-700' : 'bg-white border-red-300 text-red-700'}`}>
          {toast.ok ? '✅' : '❌'} {toast.msg}
        </div>
      )}
    </div>
  )
}
