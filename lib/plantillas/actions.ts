'use server'
import { revalidatePath } from 'next/cache'
import { empresaParaEscribir, motivoSinEmpresaActiva, type Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import type { Resultado } from '@/lib/firma/emision'
import { armarBloques } from '@/lib/firma/hoja-equipos'
import { renderizarHoja } from '@/lib/firma/hoja-equipos-pdf'
import { getSupabase } from '@/lib/supabase/server'
import { exigirGestorPlantillas } from './gestores-server'
import { TABLA_PLANTILLAS } from './server'
import { codigoLibre, DATOS_DE_MUESTRA, esDeSistema, validarTexto } from './texto'

/**
 * Acciones de las plantillas de texto. El permiso se corta primero (admin o gestor habilitado) y la
 * empresa de toda escritura sale del ámbito del guard, nunca de un parámetro.
 */

/** ¿Ya hay alguna versión de este código en la empresa? `null` si la lectura falla. */
async function existeCodigo(ambito: Ambito, codigo: string): Promise<boolean | null> {
  const { data, error } = await clienteConAmbito(ambito).tabla(TABLA_PLANTILLAS, 'codigo').eq('codigo', codigo)
  if (error) return null
  // El filtro ya se pidió; el de memoria es el segundo cerrojo.
  return ((data ?? []) as { codigo: string }[]).some(f => f.codigo === codigo)
}

async function nuevaVersion(
  empresaId: string, codigo: string, titulo: string, texto: string,
): Promise<{ ok: true; version: number } | { ok: false; error: string }> {
  const { data, error } = await getSupabase().rpc('rrhh_plantilla_nueva_version', {
    p_empresa: empresaId, p_codigo: codigo, p_titulo: titulo, p_texto: texto,
  })
  if (error) {
    console.error('Plantillas: no se pudo guardar la versión:', error.message)
    return { ok: false, error: 'No se pudo guardar la plantilla; inténtalo de nuevo' }
  }
  revalidatePath('/portales/rrhh', 'layout')
  return { ok: true, version: Number(data) }
}

/** Guarda el texto como una versión nueva (queda activa) de un código de sistema o de una libre existente. */
export async function guardarVersionTexto(
  codigo: string, titulo: string, texto: string,
): Promise<Resultado<{ version: number }>> {
  const permiso = await exigirGestorPlantillas()
  if (!permiso.ok) return permiso
  const { ambito } = permiso.ctx
  const motivo = motivoSinEmpresaActiva(ambito)
  if (motivo) return { ok: false, error: motivo }
  const empresaId = empresaParaEscribir(ambito)

  const cod = String(codigo ?? '')
  const tit = typeof titulo === 'string' ? titulo.trim() : ''
  const txt = typeof texto === 'string' ? texto : ''
  const errores = validarTexto(cod, tit, txt)
  if (errores.length) return { ok: false, error: errores.join('. ') }

  if (!esDeSistema(cod)) {
    const existe = await existeCodigo(ambito, cod)
    if (existe === null) return { ok: false, error: 'No se pudo comprobar la plantilla; inténtalo de nuevo' }
    if (!existe) return { ok: false, error: 'Esa plantilla no existe en esta empresa' }
  }

  const r = await nuevaVersion(empresaId, cod, tit, txt)
  return r.ok ? { ok: true, version: r.version } : r
}

/** Crea una plantilla libre (versión 1); el código sale del nombre. */
export async function crearPlantillaLibre(
  nombre: string, texto: string,
): Promise<Resultado<{ codigo: string }>> {
  const permiso = await exigirGestorPlantillas()
  if (!permiso.ok) return permiso
  const { ambito } = permiso.ctx
  const motivo = motivoSinEmpresaActiva(ambito)
  if (motivo) return { ok: false, error: motivo }
  const empresaId = empresaParaEscribir(ambito)

  const tit = typeof nombre === 'string' ? nombre.trim() : ''
  const txt = typeof texto === 'string' ? texto : ''
  let codigo: string
  try {
    codigo = codigoLibre(tit)
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'El nombre no es válido' }
  }
  const errores = validarTexto(codigo, tit, txt)
  if (errores.length) return { ok: false, error: errores.join('. ') }

  const existe = await existeCodigo(ambito, codigo)
  if (existe === null) return { ok: false, error: 'No se pudo comprobar la plantilla; inténtalo de nuevo' }
  if (existe) return { ok: false, error: 'Ya existe una plantilla con ese nombre' }

  const r = await nuevaVersion(empresaId, codigo, tit, txt)
  return r.ok ? { ok: true, codigo } : r
}

/** Vista previa en PDF con datos de muestra. No escribe nada (sirve también en el consolidado). */
export async function vistaPreviaTexto(
  codigo: string, titulo: string, texto: string,
): Promise<Resultado<{ pdfBase64: string }>> {
  const permiso = await exigirGestorPlantillas()
  if (!permiso.ok) return permiso

  const cod = String(codigo ?? '')
  const tit = typeof titulo === 'string' ? titulo.trim() : ''
  const txt = typeof texto === 'string' ? texto : ''
  const errores = validarTexto(cod, tit, txt)
  if (errores.length) return { ok: false, error: errores.join('. ') }

  try {
    const bloques = armarBloques(txt, DATOS_DE_MUESTRA, esDeSistema(cod) ? {} : { equipos: 'prohibido' })
    const pdf = await renderizarHoja({ titulo: tit, bloques, datos: DATOS_DE_MUESTRA })
    return { ok: true, pdfBase64: Buffer.from(pdf).toString('base64') }
  } catch (e) {
    return { ok: false, error: `No se pudo generar la vista previa: ${e instanceof Error ? e.message : 'error desconocido'}` }
  }
}
