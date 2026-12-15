import { modulosConmutables } from '@/lib/portal-admin/modulos'
import { getEstadosDeModulos } from '@/lib/portal-admin/modulos-server'
import { ModulosView, type FilaVista } from '@/components/admin/modulos-view'
import { portalesDeSeguros, GRUPO_SEGUROS } from '@/lib/portales'

/**
 * Administración → Módulos: habilitar o deshabilitar un módulo para todo el portal.
 * El layout de /portales/admin ya exige super administrador; la acción lo vuelve a exigir.
 */
export default async function AdminModulosPage() {
  const estados = await getEstadosDeModulos()
  const segurosApagado = estados.get(GRUPO_SEGUROS.id)?.habilitado === false
  const hijosDeSeguros = new Set(portalesDeSeguros().map(p => p.id))
  const filas: FilaVista[] = modulosConmutables().map(p => {
    const e = estados.get(p.id)
    return {
      id: p.id,
      nombre: p.nombre,
      descripcion: p.descripcion,
      icon: p.icon,
      habilitado: e?.habilitado !== false,
      sinConstruir: p.url === '#',
      apagadoPorSeguros: segurosApagado && hijosDeSeguros.has(p.id),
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
          se apaga y su ruta y sus acciones quedan cerradas. Apagar Seguros apaga también Reclamos, Pólizas y
          Órdenes de Trabajo. Un módulo que todavía no existe (Nómina, Inventario), si lo apaga, deja de
          verse en la pantalla principal. Los datos y los accesos de las personas no
          se tocan, y al volver a habilitarlo todo está como se dejó.
        </p>
      </div>
      <ModulosView filas={filas} />
    </div>
  )
}
