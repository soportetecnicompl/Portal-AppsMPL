'use server'
import { fechaEnHonduras } from '@/lib/fechas'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { requireRrhhPerms } from './guard'
import { validarAlta, type DatosAlta } from './padron'
import { COLUMNAS_COLABORADOR, type Colaborador } from './types'
import { alcanzaAEmpresa, empresaParaEscribir } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'

const RUTA = '/portales/rrhh'
const revalidar = () => revalidatePath(RUTA, 'layout')

/**
 * El alta del colaborador. La escritura que le faltaba a RRHH.
 *
 * ── Por qué esta acción es el prerrequisito del Incremento 3 ──
 * Hasta acá, `lib/rrhh/` no tenía un solo `insert` sobre `employees`: el padrón que RRHH
 * administra solo se podía alimentar desde IT Manager. MPL decidió invertirlo — *"IT debe
 * alimentarse de los empleados de RRHH"* — y esta acción es la que lo hace posible. Hasta que
 * exista y esté verificada, no se le puede quitar a IT su formulario de alta, o el portal se queda
 * sin ninguna forma de contratar a nadie.
 *
 * ── La validación NO vive acá ──
 * Vive en `lib/rrhh/padron.ts`, que es puro y está probado. Acá queda solo lo que necesita la base:
 * el permiso, el correo duplicado y el insert.
 */

type Resultado =
  | { ok: true; colaborador: Colaborador }
  /** Un alta que choca con alguien que ya existe. Lleva a quién, para poder ofrecer su ficha. */
  | { ok: false; error: string; duplicado: { id: string; nombre: string; activo: boolean } }
  | { ok: false; error: string; duplicado?: undefined }

/**
 * Que el departamento, el puesto y la jefatura del alta existan, sean de la empresa del alta y estén
 * activos. Devuelve el mensaje, o null si está todo bien. Lee por el ámbito: lo de otra empresa no se ve.
 */
async function validarReferenciasDelAlta(
  ambito: Parameters<typeof clienteConAmbito>[0],
  empresaId: string,
  fila: { departamento_id: string | null; puesto_id: string | null; jefe_id: string | null },
): Promise<string | null> {
  const db = clienteConAmbito(ambito)

  for (const [tabla, id, nombre] of [
    ['rrhh_departamentos', fila.departamento_id, 'departamento'],
    ['rrhh_puestos', fila.puesto_id, 'puesto'],
  ] as const) {
    if (!id) continue
    const { data, error } = await db.tabla(tabla, 'empresa_id,activo').eq('id', id).maybeSingle()
    if (error) return `No se pudo comprobar el ${nombre}: ${error.message}`
    const f = data as { empresa_id: string | null; activo: boolean } | null
    if (!f) return `El ${nombre} elegido no existe o está fuera de tu ámbito`
    if (f.empresa_id !== empresaId) return `El ${nombre} tiene que ser de la misma empresa del alta`
    if (!f.activo) return `El ${nombre} elegido está desactivado: reactívalo en Catálogos o elige otro`
  }

  if (fila.jefe_id) {
    const { data, error } = await db.tabla('employees', 'empresa_id,status').eq('id', fila.jefe_id).maybeSingle()
    if (error) return `No se pudo comprobar la jefatura: ${error.message}`
    const j = data as { empresa_id: string | null; status: string } | null
    if (!j) return 'La jefatura elegida no existe o está fuera de tu ámbito'
    if (j.empresa_id !== empresaId) return 'La jefatura tiene que ser de la misma empresa del alta'
    if (j.status !== 'active') return 'La jefatura elegida está dada de baja'
  }

  return null
}

export async function crearColaborador(datos: Partial<DatosAlta>): Promise<Resultado> {
  const { perms, alcance, ambito } = await requireRrhhPerms()

  if (!perms.canCreate) return { ok: false, error: 'No tenés permiso para dar de alta colaboradores' }

  // El alta toca el padrón completo, no una fila que ya exista, así que el alcance no se puede
  // aplicar como filtro: hay que exigirlo entero. Una jefatura tiene canCreate para registrar
  // SOLICITUDES de su equipo (Incremento 2), no para incorporar gente nueva a la empresa.
  if (alcance.tipo !== 'todos') {
    return {
      ok: false,
      error: 'Dar de alta a un colaborador es una operación de Recursos Humanos: incorpora a ' +
        'alguien al padrón de toda la empresa, no a un equipo.',
    }
  }

  // La empresa del alta la decide el ÁMBITO, no el formulario: `empresaParaEscribir` lanza en
  // consolidado (no se puede adivinar en cuál de las empresas nace la persona) y, con una sola,
  // la fuerza — así el trigger `a_rrhh_empresa_por_defecto` (que pone la empresa PRINCIPAL cuando
  // llega null) nunca decide por nosotros: un admin de AISA que da de alta a alguien lo da de alta
  // en AISA, no en la principal por default.
  let empresaId: string
  try {
    empresaId = empresaParaEscribir(ambito)
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error
        ? e.message
        : 'Elegí una empresa antes de dar de alta a un colaborador',
    }
  }

  const hoy = fechaEnHonduras()
  const validacion = validarAlta({ ...datos, empresa_id: empresaId }, hoy)
  if (!validacion.ok) return { ok: false, error: validacion.error }
  const fila = validacion.fila

  // ── Puesto, departamento y jefatura: del navegador, así que se comprueban ──
  // Llegaban sin validar y el insert usa el cliente sin ámbito: se podía dar de alta a alguien con la
  // jefatura, el puesto o el departamento de OTRA empresa (o con ids que no existen). `asignarJefe`
  // ya lo exigía al editar; el alta tenía el mismo hueco por la puerta de al lado.
  const referencias = await validarReferenciasDelAlta(ambito, empresaId, fila)
  if (referencias) return { ok: false, error: referencias }

  const sb = getSupabase()

  // ── El correo duplicado, comprobado ANTES, y SIN ámbito ──
  //
  // `employees.email` es UNIQUE de verdad, sobre TODO el grupo: una persona es una sola fila
  // aunque cambie de empresa (ver §8 del diseño del multiempresa — un traslado reutiliza la
  // misma fila). Filtrar esta búsqueda por ámbito dejaría pasar un alta duplicada de alguien que
  // ya está en OTRA empresa del grupo, y el `insert` de abajo fallaría igual, pero con un 23505 de
  // PostgREST que en pantalla no dice nada útil — que es exactamente lo que este chequeo existe
  // para evitar.
  //
  // Lo que SÍ se acota por ámbito es el DETALLE de la respuesta: si la persona ya existe en una
  // empresa fuera de tu ámbito, no se le muestra su nombre a quien no debería verlo — un caso raro
  // (alguien tipeando el correo de una persona de otra empresa del grupo) pero es exactamente la
  // fuga que esta tarea existe para cerrar.
  const { data: existente, error: errorBusqueda } = await sb
    .from('employees')
    .select('id,first_name,last_name,status,empresa_id')
    .eq('email', fila.email)
    .maybeSingle()

  // Un fallo de la BÚSQUEDA no se puede confundir con "no existe": seguir adelante convertiría un
  // error de red en un intento de insert que la base rechazaría con un mensaje peor.
  if (errorBusqueda) {
    return { ok: false, error: `No se pudo comprobar si el correo ya existe: ${errorBusqueda.message}` }
  }

  if (existente) {
    const e = existente as unknown as {
      id: string; first_name: string; last_name: string; status: string; empresa_id: string | null
    }

    if (e.empresa_id === null || !alcanzaAEmpresa(ambito, e.empresa_id)) {
      return {
        ok: false,
        error: 'Ese correo ya está en uso por otra persona del grupo, en una empresa fuera de tu ' +
          'ámbito. Si se trata de un traslado, contactá a Recursos Humanos para resolverlo desde ' +
          'la ficha existente.',
      }
    }

    const nombre = `${e.first_name} ${e.last_name}`
    const activo = e.status === 'active'
    return {
      ok: false,
      error: activo
        ? `${nombre} ya está en el padrón con ese correo.`
        : `${nombre} ya está en el padrón con ese correo, como inactivo. Si vuelve a la empresa, ` +
          `reactivá su ficha en vez de crear una segunda: así conserva su antigüedad y su expediente.`,
      duplicado: { id: e.id, nombre, activo },
    }
  }

  // `dept` NO se manda: la sincroniza el trigger `b_rrhh_sincronizar_dept` desde
  // `departamento_id`. `empresa_id` ya viene resuelto por el ámbito, no por
  // `a_rrhh_empresa_por_defecto` (que solo actúa si llega null, y acá nunca llega null).
  const { data, error } = await sb
    .from('employees')
    .insert(fila)
    .select(COLUMNAS_COLABORADOR)
    .maybeSingle()

  if (error || !data) {
    return { ok: false, error: `No se pudo dar de alta: ${error?.message ?? 'sin datos'}` }
  }

  // La bitácora unificada de §4.5 del spec: la historia de una persona empieza acá.
  //
  // `empresa_id` es la MISMA que la del alta —la fila afectada es esta persona— y va explícito:
  // `activity_log.empresa_id` es NOT NULL desde la Task 3, así que sin él este insert lo rechazaba
  // Postgres con un 23502 y, como tampoco se miraba el error, cada alta de colaborador perdía su
  // renglón de bitácora EN SILENCIO. Best-effort igual que en IT Manager: la persona ya está dada
  // de alta, un fallo acá se loguea y no tumba el alta, pero no desaparece.
  const { error: errorLog } = await sb.from('activity_log').insert({
    type: 'onboarding',
    description: `Alta de ${fila.first_name} ${fila.last_name} en el padrón — ingreso ${fila.start_date}`,
    employee_id: (data as unknown as Colaborador).id,
    empresa_id: empresaId,
  })
  if (errorLog) console.error('[rrhh] no se pudo registrar el alta en la bitácora', errorLog)

  revalidar()
  // También la vista de empleados de IT Manager, que lee el mismo padrón.
  revalidatePath('/portales/it-manager', 'layout')
  return { ok: true, colaborador: data as unknown as Colaborador }
}
