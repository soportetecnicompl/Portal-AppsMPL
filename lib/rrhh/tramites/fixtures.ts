/** Filas e ids de prueba de Trámites. SOLO lo importan tests. uuids v4 válidos (zod 4 los comprueba). */
import type { FilaTramite } from './tipos'

export const EMP = 'emp-mpl'
export const EMP_AISA = 'emp-aisa'
export const ANA = '11111111-1111-4111-8111-111111111111'
export const BETO = '22222222-2222-4222-8222-222222222222'
export const T1 = '33333333-3333-4333-8333-333333333333'
export const DOC = '44444444-4444-4444-8444-444444444444'
export const OBJ = '55555555-5555-4555-8555-555555555555'
export const RRHH_ID = '66666666-6666-4666-8666-666666666666'
export const T2 = '77777777-7777-4777-8777-777777777777'

export function fila(extra: Partial<FilaTramite> = {}): FilaTramite {
  return {
    id: T1, empresa_id: EMP, employee_id: ANA, tipo: 'libre', estado: 'pendiente',
    asunto: 'Consulta', descripcion: 'Necesito saber mi fecha de ingreso', datos: {},
    solicitante_email: 'ana@mpl.hn', resuelto_por_email: '', resolucion: '', resuelto_el: null,
    documento_id: null, ausencia_id: null, numero: null,
    created_at: '2026-10-10T15:00:00Z', updated_at: '2026-10-10T15:00:00Z',
    ...extra,
  }
}
