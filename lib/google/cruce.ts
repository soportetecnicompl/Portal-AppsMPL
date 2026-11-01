/**
 * Lo que se decide sobre los datos de Google. Módulo PURO: recibe arreglos, devuelve listas.
 */
import type { UsuarioGoogle } from './tipos'

/**
 * `lastLoginTime` de una cuenta que nunca inició sesión vuelve como el epoch. Se traduce a `null`
 * o la pantalla informa que el último acceso fue en 1970.
 */
export function ultimoAccesoReal(lastLoginTime: string): string | null {
  if (!lastLoginTime) return null
  return Date.parse(lastLoginTime) <= 0 ? null : lastLoginTime
}

/** Lo mínimo que el cruce necesita de un empleado. */
export interface EmpleadoCruce {
  id: string
  first_name: string
  last_name: string
  email: string
  status: 'active' | 'inactive'
  // Nullable en la tabla real (multiempresa): el cruce no rama sobre esto, el campo está para
  // quien llama, pero el tipo no puede mentir sobre lo que trae la fila.
  empresa_id: string | null
}

export interface Cruce {
  /** Cuenta sin suspender de alguien que ya no trabaja acá. La que justifica el panel. */
  activasDeSalidos: { correo: string; empleadoId: string; nombre: string }[]
  /** Existe en Google y nadie la reclama: buzones compartidos, cuentas de servicio, alias. */
  sinEmpleado: { correo: string }[]
  /** Empleado activo al que le falta el alta. */
  sinCuenta: EmpleadoCruce[]
}

const normalizar = (correo: string) => correo.trim().toLowerCase()

/**
 * Las tres listas. PURO: recibe arreglos, devuelve listas, no toca la red ni la base.
 *
 * Toda la lógica que importa del panel vive acá justamente para poder probarla sin Google.
 */
export function cruzarCuentas(
  cuentas: UsuarioGoogle[],
  empleados: EmpleadoCruce[],
  esperadas: string[],
): Cruce {
  const porCorreo = new Map(empleados.filter(e => e.email.trim()).map(e => [normalizar(e.email), e]))
  const cuentasPorCorreo = new Map(cuentas.map(c => [normalizar(c.primaryEmail), c]))
  const esperadasSet = new Set(esperadas.map(normalizar))

  const activasDeSalidos: Cruce['activasDeSalidos'] = []
  const sinEmpleado: Cruce['sinEmpleado'] = []

  for (const cuenta of cuentas) {
    const correo = normalizar(cuenta.primaryEmail)
    const empleado = porCorreo.get(correo)

    if (!empleado) {
      if (!esperadasSet.has(correo)) sinEmpleado.push({ correo: cuenta.primaryEmail })
      continue
    }

    // Ya suspendida es el caso RESUELTO: no hay nada que hacer, no ensucia la lista.
    if (empleado.status === 'inactive' && !cuenta.suspended) {
      activasDeSalidos.push({
        correo: cuenta.primaryEmail,
        empleadoId: empleado.id,
        nombre: `${empleado.first_name} ${empleado.last_name}`,
      })
    }
  }

  const sinCuenta = empleados.filter(
    e => e.status === 'active' && e.email.trim() && !cuentasPorCorreo.has(normalizar(e.email)),
  )

  return { activasDeSalidos, sinEmpleado, sinCuenta }
}
