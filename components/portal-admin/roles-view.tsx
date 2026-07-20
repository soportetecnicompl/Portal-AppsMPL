'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { PortalRoleDB } from '@/lib/portal-admin/types'
import { ROLE_COLORS } from '@/lib/portal-admin/types'
import { createPortalRole, updatePortalRole, deletePortalRole } from '@/lib/portal-admin/actions'
import type { Portal } from '@/lib/portales'

// ─── Toast ─────────────────────────────────────────────────────
function useToast() {
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null)
  function show(msg: string, ok = true) {
    setToast({ msg, ok })
    setTimeout(() => setToast(null), 3500)
  }
  return { toast, show }
}

// ─── Color Dot ─────────────────────────────────────────────────
function ColorDot({ color, size = 'md' }: { color: string; size?: 'sm' | 'md' }) {
  const dot = ROLE_COLORS[color]?.dot ?? ROLE_COLORS.gray.dot
  const sz = size === 'sm' ? 'w-2.5 h-2.5' : 'w-3.5 h-3.5'
  return <span className={`${sz} rounded-full flex-shrink-0 ${dot}`} />
}

// ─── Permission chips ─────────────────────────────────────────
function PermChips({ role }: { role: PortalRoleDB }) {
  const perms = [
    { key: 'can_create', label: 'Crear',    val: role.can_create },
    { key: 'can_edit',   label: 'Editar',   val: role.can_edit   },
    { key: 'can_delete', label: 'Eliminar', val: role.can_delete  },
    { key: 'can_ticket', label: 'Tickets',  val: role.can_ticket  },
  ]
  return (
    <div className="flex flex-wrap gap-1 mt-2">
      {perms.map(p => (
        <span key={p.key} className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
          p.val
            ? 'bg-green-50 text-green-700 border-green-200'
            : 'bg-gray-50 text-gray-400 border-gray-200 line-through'
        }`}>
          {p.label}
        </span>
      ))}
    </div>
  )
}

// ─── Modal crear / editar rol ─────────────────────────────────
const COLORS = ['red', 'blue', 'green', 'amber', 'gray', 'purple', 'orange', 'pink'] as const

function RoleModal({
  portalId,
  editing,
  onClose,
  onSaved,
}: {
  portalId: string
  editing?: PortalRoleDB
  onClose: () => void
  onSaved: () => void
}) {
  const [isPending, startTransition] = useTransition()
  const [label, setLabel] = useState(editing?.label ?? '')
  const [key, setKey]     = useState(editing?.key ?? '')
  const [desc, setDesc]   = useState(editing?.description ?? '')
  const [color, setColor] = useState(editing?.color ?? 'gray')
  const [perms, setPerms] = useState({
    can_create: editing?.can_create ?? false,
    can_edit:   editing?.can_edit   ?? false,
    can_delete: editing?.can_delete ?? false,
    can_ticket: editing?.can_ticket ?? false,
  })
  const [error, setError] = useState('')

  function slugify(v: string) {
    return v.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_-]/g, '')
  }

  function handleLabelChange(v: string) {
    setLabel(v)
    if (!editing) setKey(slugify(v))
  }

  function toggle(k: keyof typeof perms) {
    setPerms(p => ({ ...p, [k]: !p[k] }))
  }

  function handleSubmit() {
    if (!label.trim()) { setError('El nombre del rol es requerido'); return }
    if (!key.trim())   { setError('El identificador es requerido'); return }
    if (!key.match(/^[a-z0-9_-]+$/)) { setError('El identificador solo puede tener letras minúsculas, números, _ y -'); return }
    setError('')

    startTransition(async () => {
      if (editing) {
        const res = await updatePortalRole(editing.id, { label, description: desc, color, ...perms })
        if (res.error) { setError(res.error); return }
      } else {
        const res = await createPortalRole({ portal_id: portalId, key, label, description: desc, color, ...perms })
        if (res.error) { setError(res.error); return }
      }
      onSaved()
      onClose()
    })
  }

  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-[520px] max-w-full">
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
          <h3 className="font-bold text-gray-900">{editing ? 'Editar rol' : 'Nuevo rol'}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none">✕</button>
        </div>

        <div className="px-6 py-5 space-y-4">
          {error && <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">❌ {error}</p>}

          {/* Nombre */}
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-gray-500 block mb-1.5">Nombre del rol</label>
            <input
              className="border border-gray-200 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 w-full"
              placeholder="Ej: Supervisor, Auditor..."
              value={label}
              onChange={e => handleLabelChange(e.target.value)}
              autoFocus
            />
          </div>

          {/* Key */}
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-gray-500 block mb-1.5">
              Identificador{editing && <span className="ml-1 font-normal normal-case text-gray-400">(no editable)</span>}
            </label>
            <input
              className={`border border-gray-200 rounded-lg px-3 py-2.5 text-sm font-mono outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 w-full ${editing ? 'bg-gray-50 text-gray-400' : ''}`}
              placeholder="ej: supervisor"
              value={key}
              onChange={e => !editing && setKey(slugify(e.target.value))}
              readOnly={!!editing}
            />
            <p className="text-[10px] text-gray-400 mt-1">Identificador único, solo minúsculas, números, _ y -</p>
          </div>

          {/* Descripción */}
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-gray-500 block mb-1.5">Descripción</label>
            <input
              className="border border-gray-200 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 w-full"
              placeholder="Qué puede hacer este rol..."
              value={desc}
              onChange={e => setDesc(e.target.value)}
            />
          </div>

          {/* Color */}
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-gray-500 block mb-2">Color</label>
            <div className="flex flex-wrap gap-2">
              {COLORS.map(c => {
                const cls = ROLE_COLORS[c]
                return (
                  <button
                    key={c}
                    onClick={() => setColor(c)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-all ${
                      color === c ? `${cls.bg} ${cls.text} ${cls.border} ring-2 ring-offset-1 ring-current` : 'bg-white border-gray-200 text-gray-500 hover:border-gray-300'
                    }`}
                  >
                    <ColorDot color={c} size="sm" />
                    {c.charAt(0).toUpperCase() + c.slice(1)}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Permisos */}
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-gray-500 block mb-2">Permisos</label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { k: 'can_create' as const, label: 'Crear registros',    icon: '➕', desc: 'Crear empleados, equipos, licencias, tickets' },
                { k: 'can_edit'   as const, label: 'Editar y asignar',   icon: '✏️', desc: 'Editar datos y asignar equipos/licencias'      },
                { k: 'can_delete' as const, label: 'Eliminar registros', icon: '🗑️', desc: 'Eliminar permanentemente cualquier registro'    },
                { k: 'can_ticket' as const, label: 'Gestionar tickets',  icon: '🎫', desc: 'Crear tickets, cambiar estado, comentar'        },
              ].map(p => (
                <button
                  key={p.k}
                  onClick={() => toggle(p.k)}
                  className={`flex items-start gap-2.5 p-3 rounded-xl border text-left transition-all ${
                    perms[p.k]
                      ? 'bg-blue-50 border-blue-200 text-blue-700'
                      : 'bg-white border-gray-200 text-gray-400 hover:border-gray-300'
                  }`}
                >
                  <span className="text-base flex-shrink-0 mt-0.5">{p.icon}</span>
                  <div>
                    <p className={`text-xs font-semibold ${perms[p.k] ? 'text-blue-700' : 'text-gray-500'}`}>{p.label}</p>
                    <p className="text-[10px] text-gray-400 mt-0.5 leading-relaxed">{p.desc}</p>
                  </div>
                  <span className={`ml-auto flex-shrink-0 w-4 h-4 rounded-full border-2 mt-0.5 transition-colors ${
                    perms[p.k] ? 'bg-blue-600 border-blue-600' : 'border-gray-300'
                  }`} />
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-gray-100 bg-gray-50 rounded-b-2xl flex justify-end gap-2">
          <button onClick={onClose} className="border border-gray-200 text-gray-500 text-sm px-4 py-2 rounded-lg bg-white hover:bg-gray-50">Cancelar</button>
          <button
            onClick={handleSubmit}
            disabled={isPending}
            className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-5 py-2 rounded-lg disabled:opacity-50 transition-colors"
          >
            {isPending ? 'Guardando...' : editing ? 'Guardar cambios' : 'Crear rol'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Tarjeta de rol ────────────────────────────────────────────
function RoleCard({
  role,
  onEdit,
  onDelete,
}: {
  role: PortalRoleDB
  onEdit: () => void
  onDelete: () => void
}) {
  const cls = ROLE_COLORS[role.color] ?? ROLE_COLORS.gray
  return (
    <div className={`rounded-xl border p-4 ${cls.bg} ${cls.border}`}>
      <div className="flex items-start gap-3">
        <ColorDot color={role.color} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className={`font-bold text-sm ${cls.text}`}>{role.label}</p>
            <span className="text-[10px] font-mono bg-white/70 border border-current/20 px-1.5 py-0.5 rounded text-gray-500">{role.key}</span>
          </div>
          {role.description && (
            <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">{role.description}</p>
          )}
          <PermChips role={role} />
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          <button
            onClick={onEdit}
            className="text-gray-400 hover:text-gray-700 text-xs px-2 py-1 rounded-lg hover:bg-white/60 transition-colors"
            title="Editar rol"
          >
            ✏️
          </button>
          <button
            onClick={onDelete}
            className="text-gray-400 hover:text-red-500 text-xs px-2 py-1 rounded-lg hover:bg-white/60 transition-colors"
            title="Eliminar rol"
          >
            🗑
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Componente principal ──────────────────────────────────────
export function RolesPortalView({
  roles,
  portals,
}: {
  roles: PortalRoleDB[]
  portals: Portal[]
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const { toast, show } = useToast()

  // Select first available portal
  const availablePortals = portals.filter(p => p.id && p.id !== '')
  const [selectedPortalId, setSelectedPortalId] = useState(availablePortals[0]?.id ?? '')
  const [showModal, setShowModal] = useState(false)
  const [editingRole, setEditingRole] = useState<PortalRoleDB | undefined>()

  const portalRoles = roles.filter(r => r.portal_id === selectedPortalId)
  const selectedPortal = portals.find(p => p.id === selectedPortalId)

  function handleDelete(role: PortalRoleDB) {
    if (!window.confirm(`¿Eliminar el rol "${role.label}"? Esta acción no se puede deshacer.`)) return
    startTransition(async () => {
      const res = await deletePortalRole(role.id, role.portal_id, role.key)
      if (res.error) { show(res.error, false); return }
      show(`Rol "${role.label}" eliminado`)
      router.refresh()
    })
  }

  function openCreate() {
    setEditingRole(undefined)
    setShowModal(true)
  }

  function openEdit(role: PortalRoleDB) {
    setEditingRole(role)
    setShowModal(true)
  }

  return (
    <div className="flex rounded-2xl border border-gray-200 shadow-sm overflow-hidden bg-white" style={{ height: 'calc(100vh - 220px)', minHeight: '520px' }}>

      {/* ── Panel izquierdo: portales ── */}
      <div className="w-56 flex-shrink-0 border-r border-gray-200 flex flex-col bg-gray-50/50">
        <div className="px-4 py-3 border-b border-gray-100">
          <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400">Portales</p>
        </div>
        <nav className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {availablePortals.map(portal => {
            const count = roles.filter(r => r.portal_id === portal.id).length
            const isSelected = portal.id === selectedPortalId
            return (
              <button
                key={portal.id}
                onClick={() => setSelectedPortalId(portal.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left transition-all ${
                  isSelected
                    ? 'bg-white shadow-sm border border-gray-200 text-gray-900'
                    : 'text-gray-500 hover:bg-white/70 hover:text-gray-700'
                }`}
              >
                <span className="text-base flex-shrink-0">{portal.emoji}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate leading-tight">{portal.nombre}</p>
                  <p className="text-[10px] text-gray-400">{count} rol{count !== 1 ? 'es' : ''}</p>
                </div>
              </button>
            )
          })}
        </nav>
      </div>

      {/* ── Panel derecho: roles ── */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between flex-shrink-0">
          <div>
            <h2 className="font-bold text-gray-900 flex items-center gap-2">
              <span>{selectedPortal?.emoji}</span>
              <span>{selectedPortal?.nombre}</span>
            </h2>
            <p className="text-xs text-gray-400 mt-0.5">
              {portalRoles.length} rol{portalRoles.length !== 1 ? 'es' : ''} definido{portalRoles.length !== 1 ? 's' : ''}
            </p>
          </div>
          <button
            onClick={openCreate}
            className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors flex items-center gap-1.5"
          >
            <span>+</span> Nuevo rol
          </button>
        </div>

        {/* Lista de roles */}
        <div className="flex-1 overflow-y-auto p-6">
          {portalRoles.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-gray-300 gap-3 select-none">
              <span className="text-5xl opacity-30">🛡️</span>
              <p className="text-sm text-gray-400">No hay roles definidos para este portal</p>
              <button onClick={openCreate} className="text-blue-600 text-sm underline underline-offset-2 hover:text-blue-700">
                Crear el primer rol
              </button>
            </div>
          ) : (
            <div className="space-y-3 max-w-2xl">
              {portalRoles.map(role => (
                <RoleCard
                  key={role.id}
                  role={role}
                  onEdit={() => openEdit(role)}
                  onDelete={() => handleDelete(role)}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Modal */}
      {showModal && (
        <RoleModal
          portalId={selectedPortalId}
          editing={editingRole}
          onClose={() => setShowModal(false)}
          onSaved={() => router.refresh()}
        />
      )}

      {/* Toast */}
      {toast && (
        <div className={`fixed bottom-5 right-5 z-[100] flex items-center gap-2 px-4 py-2.5 rounded-xl shadow-lg border text-sm font-medium ${toast.ok ? 'bg-white border-green-300 text-green-700' : 'bg-white border-red-300 text-red-700'}`}>
          {toast.ok ? '✅' : '❌'} {toast.msg}
        </div>
      )}
    </div>
  )
}
