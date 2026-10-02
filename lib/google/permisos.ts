import type { ITManagerRole } from '@/lib/it-manager/permissions'
import type { AccionGoogle } from './tipos'

/**
 * Qué puede hacer cada rol sobre Google. Ver §6 del diseño.
 *
 * Se deriva del rol y NO agrega columnas a `portal_roles`: hoy el rol alcanza para expresar la
 * regla acordada. La granularidad extra se agrega el día que un caso real la pida.
 *
 * El `viewer` no ve nada, a diferencia del resto del portal donde sí lee: cuándo entró alguien por
 * última vez y si tiene 2FA es información de seguridad, no de inventario.
 */
const PERMITIDO: Record<ITManagerRole, readonly AccionGoogle[]> = {
  admin: [
    'ver', 'alta', 'suspender', 'reactivar', 'resetear', 'codigos', 'cerrar_sesiones',
    // Quitar una licencia deja a alguien sin servicio y asignarla es gasto: las dos son escritura
    // fuerte, del mismo peso que suspender. El `tecnico` las ve en la ficha, no las ejecuta.
    'asignar_licencia', 'quitar_licencia',
  ],
  tecnico: ['ver', 'resetear', 'codigos', 'cerrar_sesiones'],
  viewer: [],
}

export function puedeGoogle(rol: ITManagerRole, accion: AccionGoogle): boolean {
  return PERMITIDO[rol].includes(accion)
}
