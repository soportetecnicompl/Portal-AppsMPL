/**
 * Las pestañas de la ficha del colaborador: sus nombres, su orden y cuándo existen.
 *
 * Módulo PURO. Para quien abre SU propia ficha («Mi expediente») las pestañas dicen «Mis datos»,
 * «Mi contrato»…; para RRHH y las jefaturas, los nombres neutros. Es el mismo contenido y los mismos
 * permisos: solo cambia el rótulo.
 */
export type Pestania = 'datos' | 'contrato' | 'ausencias' | 'desempeno' | 'documentos' | 'equipos' | 'historial'

const NOMBRES: Record<Pestania, { ajena: string; propia: string }> = {
  datos: { ajena: 'Datos', propia: 'Mis datos' },
  contrato: { ajena: 'Contrato', propia: 'Mi contrato' },
  ausencias: { ajena: 'Ausencias', propia: 'Mis ausencias' },
  desempeno: { ajena: 'Desempeño', propia: 'Mi desempeño' },
  documentos: { ajena: 'Documentos', propia: 'Mis documentos' },
  equipos: { ajena: 'Equipos', propia: 'Mis equipos' },
  historial: { ajena: 'Historial', propia: 'Mi historial' },
}

const ORDEN: Pestania[] = ['datos', 'contrato', 'ausencias', 'desempeno', 'documentos', 'equipos', 'historial']

export function pestaniasDeLaFicha(e: {
  esPropio: boolean
  puedeVerCompensacion: boolean
}): { k: Pestania; label: string }[] {
  return ORDEN
    // El contrato lleva el salario: sin el permiso la pestaña no existe.
    .filter(k => k !== 'contrato' || e.puedeVerCompensacion)
    .map(k => ({ k, label: e.esPropio ? NOMBRES[k].propia : NOMBRES[k].ajena }))
}

/**
 * La pestaña con la que abre la ficha. Viene de `?pestania=` y es texto de la URL: solo vale si es
 * una de las pestañas que ESTA persona ve (la de contrato no existe sin permiso de compensación).
 * Cualquier otra cosa —inválida, ausente o de una pestaña que no ve— abre en «datos».
 */
export function pestaniaInicial(valor: string | undefined, visibles: Pestania[]): Pestania {
  const p = visibles.find(k => k === valor)
  return p ?? 'datos'
}
