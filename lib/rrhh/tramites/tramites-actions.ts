'use server'
import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { motivoSinEmpresaActiva } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { getSupabase } from '@/lib/supabase/server'
import { miColaboradorId, requireRrhhPerms, type ContextoRrhh } from '@/lib/rrhh/guard'
import { puedePedirTramites } from '@/lib/rrhh/permissions'
import { validarComentario } from '@/lib/rrhh/edicion'
import { formaValidaDePath, perteneceAlColaborador, rutaDocumento, validarDocumento } from '@/lib/rrhh/documentos'
import { BUCKET, urlDeDescarga, verificarObjetoSubido } from '@/lib/rrhh/documentos-server'
import { fechaEnHonduras } from '@/lib/fechas'
import { notificar } from '@/lib/rrhh/notificaciones-server'
import { puedeCancelar, puedeVerTramite, type ActorTramite } from './estados'
import { adjuntoSchema, archivoLibreSchema, filaDeNuevo, nuevoTramiteSchema, type Adjunto } from './esquemas'
import { esUuid, falloDelGuard, NO_EXISTE, primerError, type Fallo } from './guard-tramites'
import { asuntoDelPermiso, datosDelPermiso, motivoInicioInvalido } from './permiso-especial'
import { borrarDiasDePermiso, calcularRango, getTiposPermisoEspecial } from './permiso-server'
import { leerPermiso } from './tipos'
import {
  adjuntoYaRegistrado, cancelarTramiteEn, crearTramiteEn, getEmpresaDePersona, getTramite, getTramiteDe, registrarAdjuntoEn,
} from './tramites-server'

/**
 * Trámites del lado de quien pide (Mis trámites) y lo que comparte con RRHH: el hilo y la descarga.
 *
 * ── Quién ──
 * Pedir y cancelar: quien `puedePedirTramites` (todos menos el auditor) y está en el padrón. La persona
 * sale SIEMPRE de la sesión (`miColaboradorId`), nunca de un parámetro: la entrada no trae
 * `employee_id`, empresa ni estado (el esquema los descarta). Comentar y descargar: la persona dueña o
 * RRHH (`puedeVerTramite`); la jefatura, no. Cada acción empieza por `exigirSesion()` o
 * `exigirPersona()` —lo fija un test que lee este archivo—: una Server Action es un endpoint público,
 * la llame o no la pantalla.
 *
 * ── Ajeno = inexistente ──
 * Un trámite de otra persona o de otra empresa da "Ese trámite no existe", igual que uno que no
 * existe y con la misma única lectura: distinguirlos confirmaría que existe.
 *
 * ── El adjunto de una solicitud libre ──
 * 1. `crearUrlAdjuntoTramite`: URL firmada de subida para un path que decide el SERVIDOR, en la
 *    carpeta de la persona de la sesión.
 * 2. El navegador sube el archivo directo al bucket.
 * 3. `crearTramite` recibe ese path de vuelta y lo comprueba como el expediente (forma, carpeta de la
 *    persona, que no sea ya un documento registrado, objeto real con su tamaño y tipo) ANTES de escribir nada; crea el trámite y recién
 *    entonces registra el documento con `tramite_id` (la base solo deja enlazar a un pendiente). Si
 *    el registro falla, el trámite queda y la respuesta lleva un `aviso`.
 *
 * ── Cancelar con adjunto ──
 * Cancelar NO borra nada: solo marca el trámite `cancelada` (con `estado = 'pendiente'` y la persona en
 * el WHERE). El adjunto queda como parte del registro, congelado por la base y privado en la carpeta
 * de la persona. Borrarlo antes abría una carrera (RRHH aprueba en el medio y la solicitud aprobada
 * pierde su adjunto) y un fallo a medias dejaba un pendiente sin adjunto.
 * La única limpieza es DESPUÉS de cancelar y solo en un permiso especial: los días que hayan quedado
 * de una aprobación que no llegó (`borrarDiasDePermiso`); un permiso cancelado nunca tuvo días legítimos.
 *
 * ── En consolidado NINGUNA de estas acciones escribe ──
 * Ni crear, ni preparar la subida de un adjunto, ni cancelar, ni comentar: la franja del consolidado
 * dice «solo lectura» y es la misma que ven IT Manager y RRHH. Cada acción que escribe llama a
 * `motivoSinEmpresaActiva` después del guard y de las validaciones puras, y ANTES de leer o escribir
 * nada — la misma regla y la misma posición que solicitudes, incapacidades, comentarios, etapas y
 * permisos guiados.
 *
 * Hasta el 2026-11-21 Trámites era el único módulo de RRHH a medias: de sus cinco escrituras solo
 * `comentarTramite` tenía el cerrojo, así que en consolidado se podía APROBAR un trámite —irreversible:
 * materializa días en `rrhh_ausencias` y emite una constancia con número y PDF— y no se podía
 * COMENTARLO. La franja decía una cosa y el módulo hacía otra.
 *
 * El cerrojo va en la ACCIÓN y no en la capa server, y eso es deliberado: `aprobarPermisoEn`,
 * `borrarDiasDePermiso` y `emitirConstanciaEn` siguen aceptando un ámbito consolidado y funcionando
 * bien, porque sacan la empresa de la fila del trámite ya leída con ámbito. Ponerlo abajo las dejaría
 * lanzando a mitad de camino sobre un trámite ya tocado. La puerta es la acción.
 *
 * Las LECTURAS no llevan cerrojo, y tampoco es un olvido: `descargarDocumentoTramite` es una lectura
 * y el consolidado es de lectura.
 *
 * ── Consola ──
 * Solo el mensaje de la base: ni ids, ni correos, ni el texto del trámite.
 *
 * Este archivo solo exporta acciones async: los helpers exportables viven en guard-tramites.ts y
 * tramites-server.ts.
 */

const RUTA = '/portales/rrhh'
type Resultado<T = object> = ({ ok: true } & T) | Fallo
const SIN_PERMISO = 'Tu rol no usa Mis trámites'

interface Sesion {
  ctx: ContextoRrhh
  actor: ActorTramite
}

async function exigirSesion(): Promise<({ ok: true } & Sesion) | Fallo> {
  let ctx: ContextoRrhh
  try {
    ctx = await requireRrhhPerms()
  } catch (e) {
    return falloDelGuard(e, SIN_PERMISO)
  }
  const employeeId = await miColaboradorId(ctx.email)
  return {
    ok: true,
    ctx,
    actor: { email: ctx.email, employeeId, role: ctx.perms.role, canSeeCompensation: ctx.perms.canSeeCompensation },
  }
}

async function exigirPersona(): Promise<({ ok: true; employeeId: string } & Sesion) | Fallo> {
  const s = await exigirSesion()
  if (!s.ok) return s
  if (!puedePedirTramites(s.ctx.perms.role)) return { ok: false, error: SIN_PERMISO }
  if (s.actor.employeeId === null) {
    return { ok: false, error: 'Tu usuario no está vinculado a un colaborador del padrón' }
  }
  return { ...s, employeeId: s.actor.employeeId }
}

/**
 * La fila de un permiso especial que se pide. Del cliente solo entran la clave y el inicio (el esquema
 * descarta `hasta`, `dias` y lo demás): el tipo tiene que estar ofrecido por la política, el inicio
 * entre `MAX_RETROACTIVO_PERMISO` días atrás y `MAX_ANTICIPACION_PERMISO` días adelante de hoy (Honduras;
 * un duelo se avisa después), y el rango se calcula con los
 * feriados (sin los móviles del año no se calcula). No exportada: este archivo solo exporta acciones.
 */
async function filaDePermiso(
  clave: string, desde: string, descripcion: string,
): Promise<{ ok: true; fila: ReturnType<typeof filaDeNuevo> } | Fallo> {
  const tipo = (await getTiposPermisoEspecial()).find(x => x.clave === clave)
  if (!tipo) return { ok: false, error: 'Ese permiso especial no está disponible' }
  const inicio = motivoInicioInvalido(desde, fechaEnHonduras())
  if (inicio) return { ok: false, error: inicio }
  const calc = await calcularRango(desde, tipo.dias, tipo.unidad)
  if (!calc.ok) return calc
  return {
    ok: true,
    fila: {
      tipo: 'permiso_especial', asunto: asuntoDelPermiso(tipo), descripcion,
      datos: { ...datosDelPermiso(tipo, desde, calc.rango) },
    },
  }
}

export async function crearTramite(
  entrada: unknown, adjunto: unknown,
): Promise<Resultado<{ id: string; aviso?: string }>> {
  const g = await exigirPersona()
  if (!g.ok) return g
  const p = nuevoTramiteSchema.safeParse(entrada)
  if (!p.success) return { ok: false, error: primerError(p.error) }
  const nuevo = p.data
  // En consolidado no se crea (ver la cabecera). Va acá, después de las validaciones puras y ANTES
  // del adjunto: comprobarlo consulta el bucket y la tabla de documentos, y no se paga una lectura
  // por algo que se va a rechazar igual.
  const sinEmpresa = motivoSinEmpresaActiva(g.ctx.ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }

  // El adjunto: forma y pertenencia del path ANTES de preguntarle al bucket; después, el objeto real.
  let adj: Adjunto | null = null
  if (adjunto !== null && adjunto !== undefined) {
    if (nuevo.tipo !== 'libre') return { ok: false, error: 'Solo una solicitud a RRHH lleva adjunto' }
    const a = adjuntoSchema.safeParse(adjunto)
    if (!a.success) return { ok: false, error: 'El adjunto no es válido' }
    if (!formaValidaDePath(a.data.storagePath) || !perteneceAlColaborador(a.data.storagePath, g.employeeId)) {
      return { ok: false, error: 'La ruta del adjunto no es válida' }
    }
    const valido = validarDocumento(a.data.nombreOriginal, a.data.tipoMime, a.data.bytes)
    if (!valido.ok) return valido
    // El nombre que se guarda (y que RRHH ve) es una etiqueta: saneado como el del path, sin rutas,
    // sin caracteres de control y acotado.
    const etiqueta = archivoLibreSchema.safeParse({ nombre: a.data.nombreOriginal, tipoMime: a.data.tipoMime, bytes: a.data.bytes })
    if (!etiqueta.success) return { ok: false, error: primerError(etiqueta.error) }
    // Un documento ya registrado de la persona (su constancia, su expediente) no entra como adjunto:
    // el insert chocaría con el UNIQUE y el trámite quedaría sin él.
    const registrado = await adjuntoYaRegistrado(g.ctx.ambito, a.data.storagePath)
    if (registrado === null) return { ok: false, error: 'No se pudo comprobar el adjunto. Inténtalo de nuevo.' }
    if (registrado) return { ok: false, error: 'Ese archivo no se puede adjuntar: súbelo de nuevo' }
    const real = await verificarObjetoSubido(a.data.storagePath, a.data.bytes, a.data.tipoMime)
    if (!real.ok) return real
    adj = { ...a.data, nombreOriginal: etiqueta.data.nombre }
  }

  // El permiso especial: los días los fija la política vigente y el rango el servidor, nunca el cliente.
  let fila: ReturnType<typeof filaDeNuevo>
  if (nuevo.tipo === 'permiso_especial') {
    const permiso = await filaDePermiso(nuevo.permiso, nuevo.desde, nuevo.descripcion ?? '')
    if (!permiso.ok) return permiso
    fila = permiso.fila
  } else {
    fila = filaDeNuevo(nuevo)
  }

  const empresaId = await getEmpresaDePersona(g.ctx.ambito, g.employeeId)
  if (!empresaId) {
    return { ok: false, error: 'Tu empresa no está en la vista actual: elígela en la franja de arriba para crear el trámite' }
  }

  const r = await crearTramiteEn(g.ctx.ambito, empresaId, {
    ...fila, employee_id: g.employeeId, solicitante_email: g.ctx.email,
  })
  if (!r.ok) return r
  // Con el trámite recién creado (pendiente): la base solo deja enlazar el documento a un pendiente
  // de la misma persona y empresa.
  const aviso = adj
    ? await registrarAdjuntoEn(g.ctx.ambito, empresaId, { tramiteId: r.id, employeeId: g.employeeId, email: g.ctx.email, adjunto: adj })
    : null
  // El trámite ya existe (aunque el adjunto no se haya podido registrar). El aviso lleva solo el tipo
  // y, en un permiso especial, sus fechas: ni asunto, ni descripción. `notificar` nunca lanza.
  const permiso = fila.tipo === 'permiso_especial' ? leerPermiso(fila.datos) : null
  after(() => notificar({
    aviso: {
      tipo: 'tramite_nuevo',
      tipoTramite: fila.tipo,
      pedidoEl: fechaEnHonduras(),
      rango: permiso ? { desde: permiso.desde, hasta: permiso.hasta } : null,
    },
    referenciaId: r.id,
    sujetoEmployeeId: g.employeeId,
    actorEmail: g.ctx.email,
    ambito: g.ctx.ambito,
    empresaId,
  }))
  revalidatePath(RUTA, 'layout')
  return aviso ? { ok: true, id: r.id, aviso } : { ok: true, id: r.id }
}

export async function crearUrlAdjuntoTramite(
  nombre: string, tipoMime: string, bytes: number,
): Promise<Resultado<{ path: string; url: string }>> {
  const g = await exigirPersona()
  if (!g.ok) return g
  const a = archivoLibreSchema.safeParse({ nombre, tipoMime, bytes })
  if (!a.success) return { ok: false, error: primerError(a.error) }
  // En consolidado tampoco se prepara la subida: es el primer paso de crear un trámite, y dejar
  // subir el archivo para después rechazar el trámite deja basura en el bucket y hace creer que
  // faltó poco. Se rechaza en la puerta, con el mismo mensaje.
  const sinEmpresa = motivoSinEmpresaActiva(g.ctx.ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }
  // El path lo decide el SERVIDOR, en la carpeta de la persona de la sesión: si lo propusiera el
  // cliente, la comprobación de pertenencia de `crearTramite` sería teatro.
  const path = rutaDocumento(g.employeeId, a.data.nombre, randomUUID())
  const { data, error } = await getSupabase().storage.from(BUCKET).createSignedUploadUrl(path)
  if (error || !data) {
    console.error('Trámites: no se pudo preparar una subida:', error?.message ?? 'sin datos')
    return { ok: false, error: 'No se pudo preparar la subida del archivo' }
  }
  return { ok: true, path, url: data.signedUrl }
}

export async function cancelarTramite(id: string): Promise<Resultado> {
  const g = await exigirPersona()
  if (!g.ok) return g
  if (!esUuid(id)) return NO_EXISTE
  // Cancelar es un update, y en consolidado no se escribe. Antes de leer nada.
  const sinEmpresa = motivoSinEmpresaActiva(g.ctx.ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }
  const t = await getTramiteDe(g.ctx.ambito, id, g.employeeId)
  if (!t) return NO_EXISTE
  const d = puedeCancelar(t, g.actor)
  if (!d.ok) return d
  // Nada se borra: el adjunto queda como parte del registro (ver la cabecera).
  const error = await cancelarTramiteEn(g.ctx.ambito, t.id, g.employeeId, g.ctx.email)
  // Ya cancelado: un permiso que nunca se aprobó no conserva días en el calendario (los sobrantes de
  // una aprobación que no llegó). Best-effort, y solo si la cancelación se aplicó.
  if (!error && t.tipo === 'permiso_especial') await borrarDiasDePermiso(g.ctx.ambito, t)
  revalidatePath(RUTA, 'layout')
  if (error) return { ok: false, error }
  return { ok: true }
}

export async function comentarTramite(id: string, texto: string): Promise<Resultado<{ id: string }>> {
  const s = await exigirSesion()
  if (!s.ok) return s
  if (!esUuid(id) || typeof texto !== 'string') return NO_EXISTE
  // En consolidado NO se comenta, como en las solicitudes y las incapacidades: la franja dice «solo
  // lectura» y `borrarComentario` también rechaza ahí, así que dejar comentar sería poder escribir
  // algo que después no se puede borrar. Va antes de leer nada.
  const sinEmpresa = motivoSinEmpresaActiva(s.ctx.ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }
  const t = await getTramite(s.ctx.ambito, id)
  if (!t || !puedeVerTramite(t, s.actor)) return NO_EXISTE
  // El hilo sigue abierto en un trámite resuelto, como en las solicitudes: es donde se pregunta el
  // porqué de un rechazo. La base no congela los comentarios.
  const v = validarComentario(texto)
  if (!v.ok) return v
  // La empresa del comentario la pone el ámbito (`insertar`), no el trámite: con una empresa activa
  // las dos coinciden, porque el trámite se leyó con ese mismo ámbito.
  const r = await clienteConAmbito(s.ctx.ambito).insertar('rrhh_comentarios', {
    tramite_id: t.id, autor_email: s.ctx.email, texto: v.texto,
  })
  const creado = r.data[0] as { id: string } | undefined
  if (r.error || !creado) {
    console.error('Trámites: no se pudo guardar un comentario:', r.error ?? 'sin datos')
    return { ok: false, error: 'No se pudo guardar el comentario' }
  }
  revalidatePath(RUTA, 'layout')
  return { ok: true, id: creado.id }
}

/** El adjunto o la constancia de un trámite: URL firmada de 60 segundos, el bucket sigue privado. */
export async function descargarDocumentoTramite(
  tramiteId: string, documentoId: string,
): Promise<Resultado<{ url: string }>> {
  const s = await exigirSesion()
  if (!s.ok) return s
  if (!esUuid(tramiteId) || !esUuid(documentoId)) return NO_EXISTE
  const t = await getTramite(s.ctx.ambito, tramiteId)
  if (!t || !puedeVerTramite(t, s.actor)) return NO_EXISTE
  // La constancia con sueldo: la persona dueña sí; alguien de RRHH, solo con compensación.
  const propio = s.actor.employeeId !== null && s.actor.employeeId === t.employee_id
  if (!propio && t.tipo === 'constancia_con_sueldo' && !s.actor.canSeeCompensation) return NO_EXISTE

  // Postgres devuelve el uuid en minúsculas: se compara así.
  const docId = documentoId.toLowerCase()
  // Con ámbito desde el PR 2A: el trámite ya se leyó acotado, y ahora el documento también. Sigue
  // yendo el `.eq('tramite_id', t.id)` —y la comprobación en memoria— porque son cortes distintos:
  // uno dice de qué empresa, el otro de qué trámite.
  const { data, error } = await clienteConAmbito(s.ctx.ambito)
    .tabla('rrhh_documentos', 'id,storage_path,tramite_id')
    .eq('id', docId)
    .eq('tramite_id', t.id)
    .maybeSingle()
  if (error) throw new Error(`No se pudo leer el documento: ${error.message}`)
  const doc = data as { id: string; storage_path: string; tramite_id: string | null } | null
  if (!doc || doc.id !== docId || doc.tramite_id !== t.id) return NO_EXISTE

  const url = await urlDeDescarga(doc.storage_path)
  return url ? { ok: true, url } : { ok: false, error: 'No se pudo generar el enlace de descarga' }
}
