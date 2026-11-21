import 'server-only'
import { alcanzaAEmpresa, type Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { alcanzaA, aplicarAlcance, type Alcance } from './alcance'
import { leerPaginado } from './paginar'

/**
 * A quién ve esta persona: la ÚNICA definición para las tablas que no llevan `empresa_id`
 * (solicitudes, incapacidades) y para cualquier lectura que necesite nombres. Las dos puertas
 * —el ámbito de empresa y el alcance de personas— se aplican en la consulta Y otra vez en memoria,
 * así una fila ajena que llegara por error no sale.
 *
 * Se lee por páginas de 1000 con un orden por la llave: el `max_rows` de PostgREST recorta una
 * lectura en silencio, y un padrón recortado deja gente sin aparecer sin decir nada.
 *
 * Trae también a los inactivos, marcados con `activo: false`: sus solicitudes e incapacidades
 * siguen viéndose (como en Vacaciones), pero quien liste PERSONAS debe dejarlos fuera.
 */
const COLUMNAS_PADRON = 'id,first_name,last_name,empresa_id,status'

export interface PersonaVisible { nombre: string; empresaId: string; activo: boolean }

export async function leerPadronVisible(
  ambito: Ambito,
  alcance: Alcance,
): Promise<Map<string, PersonaVisible>> {
  const db = clienteConAmbito(ambito)
  const filas = await leerPaginado<
    { id: string; first_name: string; last_name: string; empresa_id: string; status: string }
  >(
    () => aplicarAlcance(db.tabla('employees', COLUMNAS_PADRON), alcance, 'id'),
    'id',
    'No se pudo leer el padrón',
  )

  const visibles = new Map<string, PersonaVisible>()
  for (const e of filas) {
    // El segundo cerrojo, en memoria: una fila ajena que llegara por error no sale igual.
    if (alcanzaAEmpresa(ambito, e.empresa_id) && alcanzaA(alcance, e.id)) {
      visibles.set(e.id, {
        nombre: `${e.first_name} ${e.last_name}`.trim(), empresaId: e.empresa_id, activo: e.status === 'active',
      })
    }
  }
  return visibles
}
