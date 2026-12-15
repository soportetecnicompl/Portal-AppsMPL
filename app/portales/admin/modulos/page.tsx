import { modulosConmutables } from '@/lib/portal-admin/modulos'
import { getEstadosDeModulos } from '@/lib/portal-admin/modulos-server'
import { ModulosView, type FilaVista } from '@/components/admin/modulos-view'

/**
 * Administración → Módulos: habilitar o deshabilitar un módulo para todo el portal.
 * El layout de /portales/admin ya exige super administrador; la acción lo vuelve a exigir.
 */
export default async function AdminModulosPage() {
  const estados = await getEstadosDeModulos()
  const filas: FilaVista[] = modulosConmutables().map(p => {
    const e = estados.get(p.id)
    return {
      id: p.id,
      nombre: p.nombre,
      descripcion: p.descripcion,
      icon: p.icon,
      habilitado: e?.habilitado !== false,
      actualizadoPor: e?.actualizado_por ?? null,
      actualizadoEl: e?.actualizado_el ?? null,
    }
  })

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-xl font-bold text-brand-100">Módulos</h1>
        <p className="text-sm text-ink-60 mt-0.5 max-w-2xl">
          Un módulo deshabilitado no abre para nadie, ni siquiera para un super administrador: su tarjeta
          se apaga y su ruta y sus acciones quedan cerradas. Los datos y los accesos de las personas no
          se tocan, y al volver a habilitarlo todo está como se dejó.
        </p>
      </div>
      <ModulosView filas={filas} />
    </div>
  )
}
