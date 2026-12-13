'use server'
import { revalidatePath } from 'next/cache'
import { requireAccionGoogle } from './google-guard'
import { logActivity } from './activity'
import { notifyITManagerChange } from './realtime'
import { tenantDeEmpresa } from '@/lib/google/tenants'
import { type Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito, type ClienteConAmbito } from '@/lib/empresas/cliente'
import {
  crearUsuario, obtenerUsuario, actualizarUsuario,
  cerrarSesiones as cerrarSesionesApi, generarCodigos as generarCodigosApi,
} from '@/lib/google/directorio'
import { asignarLicencia, quitarLicencia } from '@/lib/google/licencias-escritura'
import { leerAsignacionesOFallar, invalidarCacheDeLicencias } from '@/lib/google/licencias'
import { proponerCorreo } from '@/lib/google/correo'
import { enviarCorreo } from '@/lib/correo'
import { validarCorreoPersonal } from '@/lib/rrhh/correo-personal'
import { armarCorreoAccesos, enlacePortalAccesos, enmascararCorreo } from './correo-accesos'
import { generarContrasena } from '@/lib/google/contrasena'
import { LARGO_MAXIMO_NOTA, type TenantGoogle, type UsuarioGoogle } from '@/lib/google/tipos'

// Se REUSAN los contratos de actions.ts en vez de redeclararlos: dos definiciones del mismo tipo
// en el mismo módulo divergen en cuanto alguien toque una.
import type { Resultado, ResultadoCon } from './actions'

const PATH = '/portales/it-manager'

const revalidate = async () => {
  revalidatePath(PATH, 'layout')
  await notifyITManagerChange()
}

/** El mensaje cuando la empresa todavía no tiene Workspace conectado. No es un error de sistema. */
const SIN_TENANT =
  'Esa empresa no tiene Google Workspace conectado. Cargá su tenant en google_tenants para habilitar estas acciones.'

interface FilaEmpleado {
  id: string
  first_name: string
  last_name: string
  email: string
  empresa_id: string | null
}

/**
 * Lee el empleado y su tenant, o devuelve el error que corresponde.
 *
 * Devuelve TAMBIÉN el `db` que usó. No es comodidad: es para que la acción que sigue escriba con
 * el MISMO cliente con el que leyó —la bitácora, el relleno del correo— en vez de armar un segundo
 * `clienteConAmbito` sobre el mismo ámbito.
 */
async function empleadoYTenant(
  employeeId: string,
  ambito: Ambito,
): Promise<
  { error: string } | { empleado: FilaEmpleado; tenant: TenantGoogle; db: ClienteConAmbito }
> {
  // El filtro de empresa lo aplica `db.tabla(...)` adentro del envoltorio, no esta función: es la
  // regla estricta del guardián (`lib/empresas/tablas.test.ts`), que no admite un `.from()` directo
  // sobre una tabla de tenant. Antes acá había un `getSupabase()` crudo sobre el padrón seguido de
  // `aplicarAmbito` a mano — filtraba igual, pero dejaba la garantía en manos de quien escribiera
  // la próxima consulta. (El comentario tampoco puede NOMBRAR la tabla junto al método: el guardián
  // compara texto, no código, y una mención en prosa cuenta igual que una consulta.)
  const db = clienteConAmbito(ambito)
  const { data } = await db
    .tabla('employees', 'id,first_name,last_name,email,empresa_id')
    .eq('id', employeeId)
    .maybeSingle()

  const empleado = data as FilaEmpleado | null
  if (!empleado) return { error: 'Ese empleado no existe' }

  // Un empleado sin empresa asignada no tiene de dónde sacar un tenant: mismo mensaje que
  // "esta empresa no tiene Workspace conectado", porque para quien opera la pantalla es el
  // mismo bloqueo.
  if (!empleado.empresa_id) return { error: SIN_TENANT }

  const tenant = await tenantDeEmpresa(empleado.empresa_id)
  if (!tenant) return { error: SIN_TENANT }

  return { empleado, tenant, db }
}

/**
 * Resuelve la contraseña y describe el modo elegido.
 *
 * Los dos valores por defecto los pone ACÁ, no el formulario: un cliente que omita el dato
 * obtiene el camino seguro, y para aflojarlo hay que pedirlo explícito.
 *
 * El texto no es decoración: es lo único que queda en la bitácora sobre una elección que puede
 * dejar al operador conociendo una contraseña que la persona va a seguir usando.
 */
function resolverContrasena(
  escrita: string | undefined,
  cambiarAlIngresar: boolean | undefined,
): { error: string } | { contrasena: string; generada: boolean; cambiar: boolean; modo: string } {
  const cambiar = cambiarAlIngresar ?? true
  const limpia = escrita?.trim()

  if (escrita !== undefined && !limpia) {
    return { error: 'La contraseña no puede estar vacía. Dejá el campo sin tocar si querés que se genere una.' }
  }

  const generada = !limpia
  const contrasena = limpia ?? generarContrasena()
  const modo =
    `${generada ? 'generada' : 'escrita a mano'}, ` +
    `${cambiar ? 'con cambio obligatorio' : 'sin cambio obligatorio'}`

  return { contrasena, generada, cambiar, modo }
}

/** Lo que hay que mostrar en el formulario de alta antes de que el admin confirme. */
export async function correoSugerido(
  employeeId: string,
): Promise<ResultadoCon<{ correo: string; dominio: string; ou: string }>> {
  try {
    const { ambito } = await requireAccionGoogle('alta')
    const ctx = await empleadoYTenant(employeeId, ambito)
    if ('error' in ctx) return { error: ctx.error }

    return {
      data: {
        correo: proponerCorreo(ctx.empleado.first_name, ctx.empleado.last_name, ctx.tenant.dominio),
        dominio: ctx.tenant.dominio,
        ou: ctx.tenant.ou_por_defecto,
      },
    }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

/**
 * Manda los accesos (usuario + contraseña temporal) al correo PERSONAL del empleado.
 *
 * `correo_personal` se lee ACÁ, en el servidor y con una consulta propia: la lectura de IT
 * (`COLUMNAS_EMPLEADO_IT`) no lo trae a propósito, y este valor no sale de esta función —al cliente
 * llega solo `enviadoA`, enmascarado—. La consulta va acotada por id y por empresa (`db.tabla`).
 *
 * Nunca lanza: la cuenta de Google YA existe y la contraseña ya está en la mano, así que cualquier
 * fallo (sin correo personal, correo inválido, lectura caída, envío rechazado) se devuelve como
 * `aviso` y quien llama muestra la contraseña en pantalla. Ni la contraseña ni el correo personal
 * entran en ningún mensaje de error ni log.
 */
async function enviarAccesos(p: {
  db: ClienteConAmbito
  empleado: FilaEmpleado
  correoGoogle: string
  contrasena: string
}): Promise<{ enviadoA: string } | { aviso: string }> {
  const SIN_CORREO =
    'El empleado no tiene un correo personal válido cargado en su ficha, así que los accesos no se enviaron.'

  let crudo = ''
  try {
    const { data } = await p.db
      .tabla('employees', 'correo_personal')
      .eq('id', p.empleado.id)
      .maybeSingle()
    crudo = ((data as { correo_personal?: string | null } | null)?.correo_personal ?? '')
  } catch {
    // Sin el mensaje de la excepción: no hace falta para decidir y no hay por qué arriesgar un dato.
    return { aviso: 'No se pudo leer el correo personal del empleado, así que los accesos no se enviaron.' }
  }

  const valido = validarCorreoPersonal(crudo, p.correoGoogle)
  if (!valido.ok) return { aviso: SIN_CORREO }

  try {
    const correo = armarCorreoAccesos({
      nombre: p.empleado.first_name,
      correoGoogle: p.correoGoogle,
      contrasena: p.contrasena,
      enlacePortal: enlacePortalAccesos(),
    })
    const r = await enviarCorreo({ ...correo, to: valido.correo })
    if ('error' in r) {
      // Texto FIJO por `motivo` (vocabulario cerrado): `r.error` puede traer la dirección de destino.
      const causa = r.motivo === 'configuracion'
        ? 'el servicio de correo no está configurado en el portal'
        : 'el servicio de correo no lo aceptó'
      return { aviso: `No se pudo enviar el correo con los accesos: ${causa}.` }
    }
  } catch {
    return { aviso: 'No se pudo enviar el correo con los accesos.' }
  }
  return { enviadoA: enmascararCorreo(valido.correo) }
}

/**
 * Crea la cuenta de Google del empleado.
 *
 * Los accesos se mandan al correo PERSONAL del empleado, DESPUÉS de crear la cuenta: si el envío
 * falla, la cuenta no se revierte. La contraseña temporal vuelve en `data` SOLO si no se pudo
 * enviar (y la pantalla la muestra una vez); si salió, vuelve `enviadoA` y nada más.
 *
 * Con o sin envío, la contraseña NO se guarda en ninguna parte: ni en la base, ni en
 * `activity_log`, ni en un log.
 */
export async function altaGoogle(entrada: {
  employeeId: string
  correo: string
  ou?: string
  contrasena?: string
  cambiarAlIngresar?: boolean
}): Promise<ResultadoCon<{
  correo: string
  /** SOLO si los accesos NO se pudieron enviar al correo personal: es la única copia. */
  contrasena?: string
  /** `true` si la generó el servidor; `false` si vino escrita a mano. */
  generada: boolean
  /** Adónde salieron los accesos, enmascarado (`j***@gmail.com`). Excluyente con `contrasena`. */
  enviadoA?: string
  /** Por qué NO se enviaron (y por eso viene `contrasena`). Nunca contiene el correo personal. */
  avisoCorreo?: string
  /**
   * El correo que tiene la FICHA del empleado, y SOLO cuando difiere del que se acaba de crear.
   *
   * `employees.email` es `text unique not null`, así que en producción casi nunca está vacío: el
   * relleno de abajo es un camino muerto y el caso real es este otro. El portal enlaza la cuenta
   * de Google con el empleado POR CORREO, así que si no coinciden pierde el vínculo con la cuenta
   * que acaba de crear: la ficha sigue diciendo "no tiene cuenta", el panel la lista en "Cuentas
   * sin empleado" y suspender/resetear/códigos fallan con "La cuenta X no existe".
   *
   * No se corrige sola a propósito (§7.1): se muestra la diferencia y se deja la decisión en
   * manos de quien mira. Pisar `employees.email` desde acá sería escribir el padrón de RRHH
   * desde IT sin que nadie lo pida.
   */
  correoFicha?: string
}>> {
  try {
    const { email: actor, ambito } = await requireAccionGoogle('alta')

    // Antes de leer nada: una contraseña vacía no tiene por qué costar una consulta.
    const elegida = resolverContrasena(entrada.contrasena, entrada.cambiarAlIngresar)
    if ('error' in elegida) return { error: elegida.error }

    const ctx = await empleadoYTenant(entrada.employeeId, ambito)
    if ('error' in ctx) return { error: ctx.error }
    const { empleado, tenant, db } = ctx

    const correo = entrada.correo.trim().toLowerCase()
    if (!correo.endsWith(`@${tenant.dominio}`)) {
      return { error: `El correo tiene que terminar en @${tenant.dominio}` }
    }

    await crearUsuario(tenant, {
      correo,
      nombre: empleado.first_name,
      apellido: empleado.last_name,
      contrasena: elegida.contrasena,
      ou: entrada.ou?.trim() || tenant.ou_por_defecto,
      cambiarAlIngresar: elegida.cambiar,
    })

    // Se completa el correo del empleado SOLO si estaba vacío: si ya tenía otro, esa diferencia la
    // decide una persona mirando la ficha, no esta acción.
    //
    // Best-effort, igual que `logActivity`: la cuenta YA existe en Google y la contraseña ya está
    // en la mano, así que un fallo escribiendo esta columna no puede tumbar la acción entera.
    // Pero tampoco puede ser silencioso, o nadie se entera de por qué la ficha quedó sin correo.
    const correoFicha = (empleado.email ?? '').trim().toLowerCase()
    if (!correoFicha) {
      // `db.escribir` en vez de un `update(...).eq(...)` suelto: acota por id Y por empresa, y
      // distingue "no escribí nada" de "escribí" (PostgREST devuelve `error: null` en los dos
      // casos sin el `.select()` que el envoltorio agrega). Devuelve el mensaje, no un `{ error }`.
      const fallo = await db.escribir(
        'employees',
        empleado.id,
        { email: correo },
        `la ficha de ${empleado.first_name} ${empleado.last_name}`,
      )
      if (fallo) {
        console.error('[google] no se pudo guardar el correo en la ficha del empleado', {
          employeeId: empleado.id, fallo,
        })
      }
    }

    // Los accesos al correo personal, DESPUÉS de crear la cuenta (y de rellenar la ficha): un fallo
    // acá no revierte nada. Mientras el envío no salga, la contraseña es la única copia.
    const envio = await enviarAccesos({
      db, empleado, correoGoogle: correo, contrasena: elegida.contrasena,
    })
    const enviado = 'enviadoA' in envio

    // La diferencia se registra en la bitácora ADEMÁS de mostrarse: quien mira la pantalla puede
    // cerrarla, pero el desenlace de "por qué esta cuenta quedó huérfana" tiene que quedar escrito.
    const distinto = !!correoFicha && correoFicha !== correo
    // La empresa del renglón es la del EMPLEADO afectado, no el ámbito activo de quien opera: ver
    // el docstring de `logActivity`. En consolidado el ámbito no sabe a qué empresa atribuirlo.
    // Se registra si los accesos salieron, nunca la contraseña ni a qué dirección personal.
    const destino = enviado ? 'accesos enviados al correo personal' : 'accesos NO enviados al correo personal'
    await logActivity(
      db, empleado.empresa_id, actor, 'google_user_create',
      distinto
        ? `Cuenta de Google creada: ${correo} (${elegida.modo}; ${destino}; la ficha del empleado dice ${correoFicha})`
        : `Cuenta de Google creada: ${correo} (${elegida.modo}; ${destino})`,
      { employeeId: empleado.id },
    )
    await revalidate()

    return {
      data: {
        correo,
        generada: elegida.generada,
        // Excluyentes: la contraseña viaja al cliente solo cuando no hay otra copia en un buzón.
        ...(enviado
          ? { enviadoA: envio.enviadoA }
          : { contrasena: elegida.contrasena, avisoCorreo: (envio as { aviso: string }).aviso }),
        ...(distinto ? { correoFicha } : {}),
      },
    }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

/**
 * El candado de §11: las cuentas que en Google son admin no se tocan desde el portal.
 *
 * Cuesta una llamada y cierra el peor escenario de tener la llave en Vercel — que alguien con rol
 * `admin` en IT Manager se resetee la contraseña del super admin del dominio y herede el tenant.
 * No aplica al alta: esa crea una cuenta que todavía no existe, y nace sin privilegios.
 */
const ES_ADMIN_GOOGLE =
  'Esa cuenta es administrador en Google. Por seguridad, el portal no la toca: hacelo desde admin.google.com.'

/** Resuelve empleado + tenant + cuenta viva, aplicando el candado. */
async function cuentaExistente(
  employeeId: string,
  ambito: Ambito,
): Promise<
  | { error: string }
  | {
      empleado: FilaEmpleado
      tenant: TenantGoogle
      db: ClienteConAmbito
      cuenta: UsuarioGoogle
      correo: string
    }
> {
  const ctx = await empleadoYTenant(employeeId, ambito)
  if ('error' in ctx) return ctx

  const correo = ctx.empleado.email.trim().toLowerCase()
  if (!correo) {
    return { error: 'Ese empleado no tiene correo cargado en el portal, así que no hay cuenta que buscar.' }
  }

  const cuenta = await obtenerUsuario(ctx.tenant, correo)
  if (!cuenta) return { error: `La cuenta ${correo} no existe en ${ctx.tenant.dominio}` }
  if (cuenta.isAdmin || cuenta.isDelegatedAdmin) return { error: ES_ADMIN_GOOGLE }

  return { ...ctx, cuenta, correo }
}

export async function suspenderGoogle(entrada: {
  employeeId: string
  nota: string
  cerrarSesiones?: boolean
  /** Además de suspender, quita la licencia asignada. Sin esto, la licencia se sigue cobrando. */
  liberarLicencia?: boolean
}): Promise<Resultado> {
  try {
    const { email: actor, ambito } = await requireAccionGoogle('suspender')
    // Liberar es OTRA acción con su propio permiso: hoy lo tienen los mismos roles que suspender,
    // pero no son lo mismo, y este parámetro es la puerta por la que se ejerce el segundo. Se
    // comprueba antes de tocar nada, para no suspender y después negarse a la mitad.
    if (entrada.liberarLicencia) await requireAccionGoogle('quitar_licencia')

    // Validar la nota ANTES de `cuentaExistente`: una nota vacía no debe costar una lectura contra
    // Google (ni la búsqueda del empleado, ni `obtenerUsuario` que trae la cuenta). La restricción
    // es que la validación cierre el camino sin salir a la red.
    const nota = entrada.nota?.trim()
    if (!nota) {
      return { error: 'Escribí el motivo de la suspensión: queda en el historial y es lo que explica por qué se hizo.' }
    }
    // El tope del formulario (`maxLength`) no protege nada: esto es un endpoint, y quien tenga el
    // permiso puede mandar la nota que quiera. Sobre la nota ya recortada, que es la que se guarda.
    if (nota.length > LARGO_MAXIMO_NOTA) {
      return {
        error: `El motivo es demasiado largo (${nota.length} caracteres): el máximo es ${LARGO_MAXIMO_NOTA}. ` +
          'Resumilo; queda en el historial.',
      }
    }

    const ctx = await cuentaExistente(entrada.employeeId, ambito)
    if ('error' in ctx) return { error: ctx.error }

    await actualizarUsuario(ctx.tenant, ctx.correo, { suspended: true })
    await logActivity(
      ctx.db, ctx.empleado.empresa_id, actor, 'google_user_suspend',
      `Cuenta de Google suspendida: ${ctx.correo} — ${nota}`, { employeeId: ctx.empleado.id },
    )

    // Desde acá la suspensión YA ocurrió. Cada paso opcional que falle se acumula en vez de cortar:
    // el siguiente se intenta igual (la licencia es lo que cuesta plata), y el mensaje final tiene
    // que decir que la cuenta quedó suspendida, o parece que no pasó nada y se reintenta.
    const fallos: string[] = []

    // Suspender no cierra las sesiones abiertas de inmediato en todos los productos.
    if (entrada.cerrarSesiones) {
      try {
        await cerrarSesionesApi(ctx.tenant, ctx.correo)
        await logActivity(
          ctx.db, ctx.empleado.empresa_id, actor, 'google_signout',
          `Sesiones cerradas: ${ctx.correo}`, { employeeId: ctx.empleado.id },
        )
      } catch (e) {
        fallos.push(`no se pudieron cerrar sus sesiones abiertas: ${(e as Error).message}`)
      }
    }

    // Suspender NO libera la licencia: un suspendido se cobra igual que un activo (§5.3). Quitarla
    // es una operación aparte, y por eso deja su propio renglón en la bitácora.
    if (entrada.liberarLicencia) {
      try {
        // La lectura ESTRICTA, no `asignacionesDeTenant`: esa devuelve un mapa vacío si Google falla,
        // y "no pude leer" se vería igual que "no tiene licencia" — diríamos éxito sin quitar nada.
        const licencias = await leerAsignacionesOFallar(ctx.tenant)
        const asignada = licencias.get(ctx.correo)

        // Dos casos que NO son lo mismo. SIN asignación en el mapa: la persona no tiene licencia,
        // el resultado deseado ya está y no es un fallo. CON asignación pero sin id (Google a veces
        // no lo manda): SÍ tiene licencia y no se sabe cuál quitar, así que decir éxito mentiría —
        // se seguiría facturando. Mismo criterio que la ficha, que manda a admin.google.com.
        if (asignada && !asignada.skuId) {
          fallos.push(
            'no se pudo liberar su licencia porque Google no informó su identificador: ' +
            'quitala desde admin.google.com.',
          )
        } else if (asignada?.skuId) {
          let quitada = false
          try {
            quitada = await quitarLicencia(ctx.tenant, asignada.skuId, ctx.correo)
          } finally {
            // También si falla: un tiempo de espera agotado puede haber quitado igual, y la caché
            // vieja haría que la ficha mintiera.
            invalidarCacheDeLicencias(ctx.tenant)
          }
          // Sólo se registra si realmente se quitó. Entre la lectura de arriba y este DELETE otro
          // operador (o el admin de Google) pudo haberla quitado: el 404 se perdona como éxito y NO
          // deja renglón, porque sería un hecho inventado en la bitácora de auditoría.
          if (quitada) {
            await logActivity(
              ctx.db, ctx.empleado.empresa_id, actor, 'google_license_revoke',
              `Licencia de Google liberada al suspender: ${asignada.skuId} de ${ctx.correo}`,
              { employeeId: ctx.empleado.id },
            )
          }
        }
      } catch (e) {
        fallos.push(`no se pudo liberar su licencia: ${(e as Error).message}`)
      }
    }

    if (fallos.length > 0) {
      await revalidate()
      return { error: `La cuenta quedó suspendida, pero ${fallos.join('. Además, ')}` }
    }

    await revalidate()
    return { success: true }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

export async function reactivarGoogle(entrada: { employeeId: string }): Promise<Resultado> {
  try {
    const { email: actor, ambito } = await requireAccionGoogle('reactivar')

    const ctx = await cuentaExistente(entrada.employeeId, ambito)
    if ('error' in ctx) return { error: ctx.error }

    await actualizarUsuario(ctx.tenant, ctx.correo, { suspended: false })
    await logActivity(
      ctx.db, ctx.empleado.empresa_id, actor, 'google_user_restore',
      `Cuenta de Google reactivada: ${ctx.correo}`, { employeeId: ctx.empleado.id },
    )
    await revalidate()
    return { success: true }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

export async function cerrarSesionesGoogle(entrada: { employeeId: string }): Promise<Resultado> {
  try {
    const { email: actor, ambito } = await requireAccionGoogle('cerrar_sesiones')

    const ctx = await cuentaExistente(entrada.employeeId, ambito)
    if ('error' in ctx) return { error: ctx.error }

    await cerrarSesionesApi(ctx.tenant, ctx.correo)
    await logActivity(
      ctx.db, ctx.empleado.empresa_id, actor, 'google_signout',
      `Sesiones cerradas: ${ctx.correo}`, { employeeId: ctx.empleado.id },
    )
    await revalidate()
    return { success: true }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

/**
 * Contraseña nueva: generada o escrita a mano, con cambio obligatorio al ingresar por defecto.
 *
 * Vuelve en `data` y muere ahí: la pantalla la muestra una vez con botón de copiar. Si se pierde,
 * se resetea de nuevo —cuesta un clic—, que es mucho mejor que guardarla en algún lado.
 */
export async function resetearGoogle(entrada: {
  employeeId: string
  contrasena?: string
  cambiarAlIngresar?: boolean
}): Promise<ResultadoCon<{ correo: string; contrasena: string; generada: boolean }>> {
  try {
    const { email: actor, ambito } = await requireAccionGoogle('resetear')

    const elegida = resolverContrasena(entrada.contrasena, entrada.cambiarAlIngresar)
    if ('error' in elegida) return { error: elegida.error }

    const ctx = await cuentaExistente(entrada.employeeId, ambito)
    if ('error' in ctx) return { error: ctx.error }

    await actualizarUsuario(ctx.tenant, ctx.correo, {
      password: elegida.contrasena,
      changePasswordAtNextLogin: elegida.cambiar,
    })

    // Se registra el HECHO y el MODO, nunca el secreto.
    await logActivity(
      ctx.db, ctx.empleado.empresa_id, actor, 'google_password_reset',
      `Contraseña de Google restablecida: ${ctx.correo} (${elegida.modo})`,
      { employeeId: ctx.empleado.id },
    )
    await revalidate()

    return { data: { correo: ctx.correo, contrasena: elegida.contrasena, generada: elegida.generada } }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

/**
 * Diez códigos de respaldo nuevos, que invalidan los anteriores.
 *
 * Se chequea `isEnrolledIn2Sv` acá porque la cuenta ya se leyó: sin eso, la única forma de saberlo
 * sería salir a la red para recibir un 412.
 */
export async function codigosGoogle(entrada: {
  employeeId: string
}): Promise<ResultadoCon<{ correo: string; codigos: string[] }>> {
  try {
    const { email: actor, ambito } = await requireAccionGoogle('codigos')

    const ctx = await cuentaExistente(entrada.employeeId, ambito)
    if ('error' in ctx) return { error: ctx.error }

    if (!ctx.cuenta.isEnrolledIn2Sv) {
      return {
        error: 'Esa persona todavía no activó la verificación en dos pasos, así que Google no puede generarle códigos de respaldo.',
      }
    }

    const codigos = await generarCodigosApi(ctx.tenant, ctx.correo)
    await logActivity(
      ctx.db, ctx.empleado.empresa_id, actor, 'google_codes_generate',
      `Códigos de respaldo generados: ${ctx.correo}`, { employeeId: ctx.empleado.id },
    )

    return { data: { correo: ctx.correo, codigos } }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

/**
 * Asignar y quitar una licencia de Google comparten forma; lo que cambia es el permiso, la llamada
 * y lo que queda en el historial. Las dos exigen `requireAccionGoogle` PRIMERO: el permiso es la
 * única puerta, no una validación de formulario.
 */
export async function asignarLicenciaGoogle(entrada: {
  employeeId: string
  skuId: string
}): Promise<Resultado> {
  try {
    const { email: actor, ambito } = await requireAccionGoogle('asignar_licencia')

    // Antes de `cuentaExistente`, igual que la nota de `suspenderGoogle`: un SKU vacío no debe
    // costar la búsqueda del empleado ni la lectura de la cuenta contra Google.
    const skuId = entrada.skuId?.trim()
    if (!skuId) return { error: 'Elegí qué licencia asignar.' }

    const ctx = await cuentaExistente(entrada.employeeId, ambito)
    if ('error' in ctx) return { error: ctx.error }

    try {
      await asignarLicencia(ctx.tenant, skuId, ctx.correo)
    } finally {
      // DESPUÉS de escribir, y también si falló (ver `suspenderGoogle`): la ficha que se refresca
      // a continuación no puede leer el mapa cacheado de antes de la asignación.
      invalidarCacheDeLicencias(ctx.tenant)
    }
    await logActivity(
      ctx.db, ctx.empleado.empresa_id, actor, 'google_license_assign',
      `Licencia de Google asignada: ${skuId} a ${ctx.correo}`, { employeeId: ctx.empleado.id },
    )
    await revalidate()
    return { success: true }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

export async function quitarLicenciaGoogle(entrada: {
  employeeId: string
  skuId: string
}): Promise<Resultado> {
  try {
    const { email: actor, ambito } = await requireAccionGoogle('quitar_licencia')

    const skuId = entrada.skuId?.trim()
    if (!skuId) return { error: 'Elegí qué licencia quitar.' }

    const ctx = await cuentaExistente(entrada.employeeId, ambito)
    if ('error' in ctx) return { error: ctx.error }

    let quitada = false
    try {
      quitada = await quitarLicencia(ctx.tenant, skuId, ctx.correo)
    } finally {
      // Para que la ficha refrescada no siga mostrando "Quitar licencia" (ver `invalidarCacheDeLicencias`).
      invalidarCacheDeLicencias(ctx.tenant)
    }

    // El invariante de la bitácora: `google_license_revoke` significa "se quitó una licencia".
    // `quitarLicencia` perdona el 404 (no había nada que quitar) y eso sigue siendo un éxito para
    // quien lo pidió, pero NO deja renglón. Esto no lo garantiza la UI (el botón desaparece cuando
    // la ficha relee en vivo): una Server Action exportada es un endpoint POST invocable, y dos
    // pestañas abiertas o dos operadores a la vez pasan por encima de cualquier botón.
    if (quitada) {
      await logActivity(
        ctx.db, ctx.empleado.empresa_id, actor, 'google_license_revoke',
        `Licencia de Google quitada: ${skuId} a ${ctx.correo}`, { employeeId: ctx.empleado.id },
      )
    }
    await revalidate()
    return { success: true }
  } catch (e) {
    return { error: (e as Error).message }
  }
}
