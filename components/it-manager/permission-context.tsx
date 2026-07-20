'use client'

import { createContext, useContext } from 'react'
import { buildPerms, type Perms } from '@/lib/it-manager/permissions'

const PermissionContext = createContext<Perms>(buildPerms('viewer'))

export function PermissionProvider({
  perms,
  children,
}: {
  perms: Perms
  children: React.ReactNode
}) {
  return (
    <PermissionContext.Provider value={perms}>
      {children}
    </PermissionContext.Provider>
  )
}

export function usePerms(): Perms {
  return useContext(PermissionContext)
}
