// Reglas puras del texto de una plantilla de firma. Módulo PURO: sin I/O ni 'server-only'.
// Las reglas de parseo viven en armarBloques; aquí solo se arma la lista de errores.
import { armarBloques, ErrorHoja, type DatosHoja } from '@/lib/firma/hoja-equipos'

export const CODIGOS_SISTEMA = ['hoja_responsabilidad_equipos', 'devolucion_equipos'] as const

const CODIGO_HOJA = 'hoja_responsabilidad_equipos'
const CODIGO_DEVOLUCION = 'devolucion_equipos'
const MAX_TEXTO = 20000
const MAX_CODIGO = 60
/** Largo máximo del título/nombre de una plantilla; lo usan la validación y los inputs del editor. */
export const MAX_TITULO = 120
/** Tope de personas por pedido de firma (lo usan el panel y el servidor). */
export const MAX_PERSONAS_POR_PEDIDO = 50

export function esDeSistema(codigo: string): boolean {
  return (CODIGOS_SISTEMA as readonly string[]).includes(codigo)
}

export function marcadoresDe(codigo: string): string[] {
  if (codigo === CODIGO_HOJA) {
    return ['fecha', 'persona_nombre', 'empresa_nombre', 'departamento_cobro', 'equipos', 'encargado_nombre']
  }
  if (codigo === CODIGO_DEVOLUCION) return ['fecha', 'persona_nombre', 'empresa_nombre', 'equipos', 'encargado_nombre']
  return ['fecha', 'persona_nombre', 'empresa_nombre']
}

export const DATOS_DE_MUESTRA: DatosHoja = {
  fecha: '09/12/2026',
  personaNombre: 'Ana López',
  empresaNombre: 'MPL Asesores',
  encargadoNombre: 'Jeff Demo',
  emitidoPor: 'Jeff Demo',
  emitidoEl: '09/12/2026 10:00',
  equipos: [{
    tipo: 'laptop', marca: 'Lenovo', modelo: 'V15 G4', serie: 'X123', etiquetaIt: 'IT-001',
    condicion: 'buena', asignadoEl: '2026-12-01', accesorios: ['Logitech M170'],
  }],
}

/** Errores en español del texto de una plantilla; lista vacía = válido. */
export function validarTexto(codigo: string, titulo: string, texto: string): string[] {
  const errores: string[] = []
  if (!titulo.trim()) errores.push('El título no puede estar vacío')
  if (titulo.trim().length > MAX_TITULO) errores.push(`El título no puede pasar de ${MAX_TITULO} caracteres`)
  if (!texto.trim()) errores.push('El texto no puede estar vacío')
  if (texto.length > MAX_TEXTO) errores.push('El texto no puede pasar de 20 000 caracteres')
  if (!texto.trim() || texto.length > MAX_TEXTO) return errores

  // La hoja acepta todos los marcadores de armarBloques; las demás se validan contra su propia lista.
  const revisaMarcadores = codigo !== CODIGO_HOJA
  // Las plantillas de sistema llevan la tabla de equipos; las libres no pueden usarla.
  const exigeEquipos = esDeSistema(codigo)
  if (revisaMarcadores) {
    const permitidos = marcadoresDe(codigo)
    const fuera = new Set<string>()
    for (const m of texto.matchAll(/\{\{\s*([^{}]*?)\s*\}\}/g)) {
      if (m[1] && m[1] !== 'equipos' && !permitidos.includes(m[1])) fuera.add(m[1])
    }
    for (const n of fuera) {
      errores.push(`El marcador {{${n}}} no existe en esta plantilla. Puedes usar: ${permitidos.map(p => `{{${p}}}`).join(', ')}`)
    }
  }

  try {
    armarBloques(texto, DATOS_DE_MUESTRA, { equipos: exigeEquipos ? 'exigido' : 'prohibido' })
  } catch (e) {
    if (!(e instanceof ErrorHoja)) throw e
    // Evita duplicar el aviso de un marcador desconocido ya listado arriba.
    if (!(revisaMarcadores && /Marcador desconocido/.test(e.message) && errores.length > 0)) {
      errores.push(traducir(e.message))
    }
  }
  return errores
}

function traducir(msg: string): string {
  return msg
    .replace('La plantilla tiene una negrita (**) sin cerrar', 'Hay una negrita (**) sin cerrar: cierra cada ** con otro **')
    .replace('La plantilla tiene un marcador vacío: {{}}', 'Hay un marcador vacío: {{}}. Escribe el nombre del dato dentro de las llaves')
    .replace('Marcador desconocido en la plantilla:', 'Marcador desconocido:')
    .replace('El texto de la hoja', 'El texto')
}

/** «libre_» + slug en minúsculas sin tildes ni símbolos (máx. 60 caracteres). */
export function codigoLibre(nombre: string): string {
  const slug = nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  if (!slug) throw new Error('El nombre no tiene letras ni números para armar un código')
  return `libre_${slug}`.slice(0, MAX_CODIGO).replace(/_+$/, '')
}
