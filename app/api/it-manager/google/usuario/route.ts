import { NextRequest, NextResponse } from 'next/server'
import { requireITManagerPerms } from '@/lib/it-manager/guard'
import { tenantDeEmpresa } from '@/lib/google/tenants'
import { obtenerUsuario } from '@/lib/google/directorio'
import { leerAsignacionesOFallar, skusAsignables, type SkuAsignado } from '@/lib/google/licencias'
import { ultimoAccesoReal } from '@/lib/google/cruce'
import { unirSkus } from '@/lib/google/consumo'
import { skusDeLicenciasDeEmpresa } from '@/lib/google/skus-portal'
import { type Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { puedeGoogle } from '@/lib/google/permisos'
import type { Perms } from '@/lib/it-manager/permissions'

/**
 * El estado vivo de una cuenta. NADA se guarda: es una consulta en vivo.
 *
 * Las licencias se leen con `leerAsignacionesOFallar`: sin caché y lanzando. La caché de
 * `asignacionesDeTenant` es un `Map` de módulo, o sea por instancia: en Vercel el refresco que
 * sigue a una escritura puede caer en otra instancia con su copia vieja, y la ficha mostraría lo
 * anterior de forma intermitente. Además, esa versión devuelve un mapa vacío cuando la API falla, y
 * "no pude preguntar" quedaría igual a "no tiene licencia".
 *
 * Por eso mismo la ficha del empleado no puede depender de esta respuesta para renderizar: el
 * componente carga después y muestra su propio error si Google no contesta.
 */
export async function GET(req: NextRequest) {
  let ambito: Ambito
  let perms: Perms
  try {
    ({ ambito, perms } = await requireITManagerPerms())
  } catch {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }

  // Pertenecer al portal NO alcanza para leer esto. §6 del diseño: el `viewer` no ve nada de
  // Google, ni siquiera de lectura — saber que una cuenta existe, cuándo entró por última vez y
  // si tiene 2FA es información de seguridad, no de inventario. Es el mismo chequeo que ya hace
  // app/portales/it-manager/google/page.tsx.
  if (!puedeGoogle(perms.role, 'ver')) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
  }

  const employeeId = req.nextUrl.searchParams.get('employeeId')
  if (!employeeId) {
    return NextResponse.json({ error: 'Falta employeeId' }, { status: 400 })
  }

  // `clienteConAmbito` y no un `getSupabase()` crudo con `aplicarAmbito` encima: el filtro de
  // empresa queda DENTRO del envoltorio, que es la regla estricta que verifica
  // `lib/empresas/tablas.test.ts`. El `.eq('id', …)` y el `.maybeSingle()` encadenan igual, porque
  // `tabla()` devuelve el builder ya filtrado.
  const db = clienteConAmbito(ambito)
  const { data } = await db.tabla('employees', 'id,email,empresa_id').eq('id', employeeId).maybeSingle()

  // `empresa_id` es nullable en esta tabla: un empleado sin empresa asignada no tiene tenant,
  // y eso NO es un error, es el mismo "no conectado" que una empresa sin Workspace.
  const empleado = data as { id: string; email: string; empresa_id: string | null } | null
  if (!empleado) return NextResponse.json({ error: 'Ese empleado no existe' }, { status: 404 })

  const tenant = empleado.empresa_id ? await tenantDeEmpresa(empleado.empresa_id) : null
  if (!tenant) return NextResponse.json({ conectado: false })

  const correo = empleado.email.trim().toLowerCase()
  if (!correo) {
    return NextResponse.json({ conectado: true, existe: false, dominio: tenant.dominio })
  }

  try {
    const cuenta = await obtenerUsuario(tenant, correo)
    if (!cuenta) {
      return NextResponse.json({ conectado: true, existe: false, dominio: tenant.dominio })
    }

    // La licencia es accesoria: si la Licensing API falla, la ficha NO puede caerse por eso. Pero
    // tampoco puede callarlo: se responde igual, con `licenciaNoLeida`, que es distinto de "no
    // tiene licencia" (`licencia: null` sin esa marca). Con la marca, la ficha no ofrece asignar
    // ni quitar: no sabemos qué tiene.
    let licencias = new Map<string, SkuAsignado>()
    let licenciaNoLeida = false
    try {
      licencias = await leerAsignacionesOFallar(tenant)
    } catch (e) {
      licenciaNoLeida = true
      console.error('[google] la ficha no pudo leer las licencias', {
        dominio: tenant.dominio,
        message: (e as Error).message,
      })
    }
    const asignado = licencias.get(correo) ?? null

    // Los SKU que se pueden asignar son la UNIÓN de dos fuentes. `skusAsignables` sólo deriva los
    // que alguien ya tiene, así que un plan recién comprado y todavía sin asignar no aparecía y no
    // se podía asignar desde el portal: la empresa compra diez puestos y el selector sale vacío.
    // La segunda fuente son los `google_sku_id` de las licencias de ESTA empresa, que el operador
    // mantiene a mano en el módulo de Licencias. Va por `db` (el cliente con ámbito) y filtrada a
    // la empresa del empleado: en consolidado el ámbito alcanza a varias.
    const skusDisponibles = unirSkus(
      skusAsignables(licencias),
      await skusDeLicenciasDeEmpresa(db, tenant.empresa_id),
    )

    return NextResponse.json({
      conectado: true,
      existe: true,
      dominio: tenant.dominio,
      correo: cuenta.primaryEmail,
      suspendido: cuenta.suspended,
      esAdmin: cuenta.isAdmin || cuenta.isDelegatedAdmin,
      tiene2FA: cuenta.isEnrolledIn2Sv,
      ultimoAcceso: ultimoAccesoReal(cuenta.lastLoginTime),
      ou: cuenta.orgUnitPath,
      licencia: asignado?.skuName ?? null,
      // `null` si no tiene licencia O si Google mandó la asignación sin id: la ficha distingue
      // los dos casos mirando `licencia` (ver `AccionesCuentaGoogle`).
      skuId: asignado?.skuId ?? null,
      // `true` sólo si la lectura falló. Cuando es `true`, `licencia` y `skuId` son `null` por falta
      // de dato, no porque la persona no tenga licencia.
      licenciaNoLeida,
      skusDisponibles,
    })
  } catch (e) {
    // 502: el portal está bien, quien no contestó fue Google.
    return NextResponse.json({ error: (e as Error).message }, { status: 502 })
  }
}
