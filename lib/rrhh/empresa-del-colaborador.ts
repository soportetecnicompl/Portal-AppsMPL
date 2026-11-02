import type { ClienteConAmbito } from '@/lib/empresas/cliente'

/**
 * La empresa de un colaborador, leída POR el ámbito: error si no existe o es de otra empresa.
 *
 * El alcance (`alcanzaA`) recorta de qué PERSONAS, no de qué EMPRESAS: un admin de AISA con alcance
 * 'todos' pasa ese corte con el id de alguien de MPL. Sin esta lectura la solicitud, la ausencia o
 * la incapacidad se escribiría con la empresa activa (AISA) para una persona de otra, y ninguna de
 * las dos empresas la vería bien.
 *
 * Vive en su propio módulo y NO dentro de un archivo `'use server'`: exportar una función de uno de
 * esos archivos la vuelve una Server Action invocable por POST, y esta lee datos de una persona por
 * el id que le pasen.
 */
export async function empresaDelColaborador(
  db: ClienteConAmbito,
  employeeId: string,
): Promise<{ ok: true; empresaId: string } | { ok: false; error: string }> {
  const { data, error } = await db.tabla('employees', 'empresa_id').eq('id', employeeId).maybeSingle()
  if (error) return { ok: false, error: error.message }
  const empresaId = (data as { empresa_id: string | null } | null)?.empresa_id ?? null
  if (!empresaId) return { ok: false, error: 'Ese colaborador no existe o está fuera de tu ámbito' }
  return { ok: true, empresaId }
}
