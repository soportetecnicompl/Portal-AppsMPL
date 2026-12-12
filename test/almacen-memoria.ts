/**
 * Un localStorage en memoria para los tests con DOM.
 *
 * En algunos Node el `localStorage` de jsdom llega indefinido (o el global del propio Node lo tapa
 * sin métodos), y los tests que lo usan fallan por eso y no por el código. Esto instala uno
 * completo en `window`, vacío en cada llamada.
 */
export function instalarAlmacenEnMemoria(): Storage {
  const datos = new Map<string, string>()
  const almacen: Storage = {
    get length() { return datos.size },
    clear: () => datos.clear(),
    getItem: k => datos.get(k) ?? null,
    key: i => [...datos.keys()][i] ?? null,
    removeItem: k => { datos.delete(k) },
    setItem: (k, v) => { datos.set(k, String(v)) },
  }
  Object.defineProperty(window, 'localStorage', { value: almacen, configurable: true })
  return almacen
}
