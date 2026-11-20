// El ÚNICO `console` del módulo de reclamos.
//
// Calcado de `lib/rrhh/casos/registro.ts`, que es el compromiso que este repositorio ya tomó una
// vez y por las mismas razones. Recibe solo la etapa, de una lista cerrada: nunca el error, ni un
// id, ni un nombre de archivo.
//
// Acá el motivo es más fuerte todavía que en casos, porque el módulo maneja información de salud:
//
//  - `error.message` de PostgREST puede traer la fila entera. El texto «Failing row contains (...)»
//    incluye los valores que se intentaron escribir: en este módulo, el diagnóstico, la identidad
//    del paciente y el número de póliza.
//  - El NOMBRE ORIGINAL de un adjunto médico es dato de salud por sí mismo. Nadie sube
//    «documento.pdf»: sube «ExamenesJuanPerez.pdf» o «ResultadoBiopsia.pdf». Hasta el 2026-11-20
//    ese nombre se imprimía entero en dos `console.error` de `actions.ts`, y de ahí iba a los logs
//    de Vercel, con la retención y el acceso que esos logs tengan.
//
// Lo que se pierde con esto es poder diagnosticar desde el log cuál reclamo falló. Es el mismo
// precio que ya pagó el módulo de casos. Si alguna vez hace falta más detalle, va a una tabla con
// control de acceso —que es lo que `audit_log` tendría que estar siendo— y no al log.

const ETAPAS_RECLAMO = [
  // La nota de creación del reclamo no se pudo registrar.
  'nota-creacion',
  // Un adjunto venía con un path que no pertenece a ese reclamo: se omitió.
  'adjunto-ajeno',
  // Un adjunto no pasó la validación: se omitió.
  'adjunto-invalido',
  // Las filas de adjuntos no se pudieron registrar.
  'adjuntos',
  // La nota de cambio de estado no se pudo registrar.
  'nota-estado',
  // La bitácora de auditoría no se pudo escribir. Ver el comentario de `audit.ts`.
  'auditoria',
  // La búsqueda no se pudo registrar.
  'busqueda',
] as const

export type EtapaReclamo = (typeof ETAPAS_RECLAMO)[number]

const ETAPAS: ReadonlySet<string> = new Set(ETAPAS_RECLAMO)

export function registrarFallo(etapa: EtapaReclamo): void {
  console.error(`[reclamos] falló: ${ETAPAS.has(etapa) ? etapa : 'desconocida'}`)
}

/**
 * Las formas en que puede fallar el envío a Salesforce.
 *
 * Es lo que se guarda en la bitácora de auditoría, en vez del texto del error. Cada sitio de
 * `sync-sf.ts` declara la suya: una lista cerrada no se desfasa, un clasificador que adivina por
 * texto sí. El texto completo sigue disponible donde tiene control de acceso —`reclamos.sf_sync_error`
 * y la nota del reclamo—, no en la bitácora ni en el log.
 */
export const CLASES_FALLO_ENVIO = [
  'configuracion',
  'reclamo-inexistente',
  'sin-poliza',
  'adjunto-ilegible',
  'rechazo-remoto',
  'respuesta-invalida',
  'tiempo-agotado',
  'sin-conexion',
] as const

export type ClaseFalloEnvio = (typeof CLASES_FALLO_ENVIO)[number]
