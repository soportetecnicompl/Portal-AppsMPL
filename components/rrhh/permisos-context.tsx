'use client'
import { createContext, useContext } from 'react'
import type { Perms } from '@/lib/rrhh/permissions'

/**
 * Los permisos resueltos por el guard, disponibles en los componentes cliente.
 *
 * Es solo para decidir qué se MUESTRA (un botón deshabilitado, una columna oculta). La
 * autorización real vive en el servidor: cada server action de lib/rrhh/actions.ts vuelve a
 * llamar al guard, porque una server action es un endpoint HTTP y no se puede confiar en que
 * el cliente haya ocultado el botón.
 */
const Ctx = createContext<Perms | null>(null)

export function PermisosProvider({ perms, children }: { perms: Perms; children: React.ReactNode }) {
  return <Ctx.Provider value={perms}>{children}</Ctx.Provider>
}

export function usePermisos(): Perms {
  const p = useContext(Ctx)
  if (!p) throw new Error('usePermisos se usó fuera de PermisosProvider')
  return p
}
