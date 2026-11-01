import { describe, it, expect } from 'vitest'
import { skusDeLicenciasDeEmpresa } from './skus-portal'
import type { ClienteConAmbito } from '@/lib/empresas/cliente'

/** Un doble de `clienteConAmbito` que registra qué se le pidió y devuelve las filas dadas. */
function dobleDb(filas: unknown[] | null, error: { message: string } | null = null) {
  const pedidos: { tabla: string; columnas?: string; filtros: [string, string][] }[] = []
  const db = {
    tabla(nombre: string, columnas?: string) {
      const pedido = { tabla: nombre, columnas, filtros: [] as [string, string][] }
      pedidos.push(pedido)
      const builder: Record<string, unknown> = {
        eq(col: string, val: string) { pedido.filtros.push([col, val]); return builder },
        then(res: (v: unknown) => unknown) { return Promise.resolve({ data: filas, error }).then(res) },
      }
      return builder
    },
  } as unknown as Pick<ClienteConAmbito, 'tabla'>
  return { db, pedidos }
}

describe('skusDeLicenciasDeEmpresa', () => {
  it('lee licenses por el cliente con ambito y SOLO de la empresa del empleado', async () => {
    const { db, pedidos } = dobleDb([])
    await skusDeLicenciasDeEmpresa(db, 'emp-1')

    expect(pedidos).toHaveLength(1)
    expect(pedidos[0].tabla).toBe('licenses')
    // En consolidado el ámbito alcanza a varias empresas: sin este filtro, el selector de una
    // ficha de AISA ofrecería los SKU que sólo existen en el tenant de MPL.
    expect(pedidos[0].filtros).toContainEqual(['empresa_id', 'emp-1'])
  })

  it('devuelve el SKU con el nombre que escribió el operador', async () => {
    const { db } = dobleDb([{ name: 'Workspace Business', google_sku_id: '1010020027' }])
    expect(await skusDeLicenciasDeEmpresa(db, 'emp-1')).toEqual([
      { skuId: '1010020027', skuName: 'Workspace Business' },
    ])
  })

  it('ignora las licencias sin SKU (Adobe, Microsoft) y las de SKU en blanco', async () => {
    const { db } = dobleDb([
      { name: 'Adobe', google_sku_id: null },
      { name: 'Raro', google_sku_id: '   ' },
      { name: 'Workspace', google_sku_id: ' 1010020020 ' },
    ])
    expect(await skusDeLicenciasDeEmpresa(db, 'emp-1')).toEqual([
      { skuId: '1010020020', skuName: 'Workspace' },
    ])
  })

  // El selector es un dato accesorio: si esta lectura falla, se ofrece lo que Google reporta y
  // no se cae la ficha. Tragarse el error acá es correcto (no es el camino de escritura).
  it('si la consulta falla, devuelve lista vacía en vez de lanzar', async () => {
    const { db } = dobleDb(null, { message: 'caído' })
    await expect(skusDeLicenciasDeEmpresa(db, 'emp-1')).resolves.toEqual([])
  })
})
