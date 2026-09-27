/**
 * La llave privada de la service account, sacada del entorno.
 *
 * Existe como módulo aparte y con tests por un motivo concreto: una llave PEM guardada en una
 * variable de entorno llega con los saltos de línea escapados como `\n` literales, y si se firma
 * con eso el error que sale es de la capa criptográfica y no menciona ni la variable ni Google.
 * Es el tropiezo clásico de esta integración.
 */

const MARCA = '-----BEGIN PRIVATE KEY-----'

export function normalizarLlavePrivada(bruta: string | undefined): string {
  const valor = bruta?.trim()
  if (!valor) {
    throw new Error(
      'Falta GOOGLE_SA_PRIVATE_KEY. Cargala en Vercel y en .env.local con la llave de la service account.',
    )
  }

  // Algunos paneles envuelven el valor en comillas al pegarlo.
  // `[\s\S]` en vez del flag `s`: el target del proyecto es ES2017 y ahí ese flag no existe.
  // Hace falta que abarque saltos de línea, porque la llave entre comillas es multilínea.
  const sinComillas = valor.replace(/^"([\s\S]*)"$/, '$1')
  const conSaltos = sinComillas.replace(/\\n/g, '\n')

  if (!conSaltos.includes(MARCA)) {
    throw new Error(
      `GOOGLE_SA_PRIVATE_KEY no parece una llave PEM: no contiene "${MARCA}". Pegá el campo private_key del JSON de la service account, completo.`,
    )
  }

  return conSaltos
}

/**
 * Los únicos tres scopes que el portal pide. Ver §4.3 del diseño.
 *
 * Agregar uno acá no alcanza: hay que autorizarlo además en la consola de CADA tenant. Y esa
 * fricción es deseable — un scope que no está autorizado es una acción que la llave no puede
 * hacer ni aunque el código lo intente.
 */
export const SCOPES = [
  'https://www.googleapis.com/auth/admin.directory.user',
  'https://www.googleapis.com/auth/admin.directory.user.security',
  'https://www.googleapis.com/auth/apps.licensing',
] as const
