import { afterEach } from 'vitest'

// Vitest no expone globals, así que la limpieza automática de React Testing
// Library no se activa sola: sin esto, cada test heredaría el DOM del anterior
// y los tests de foco (que preguntan por document.activeElement) se
// contaminarían entre sí.
//
// El import es dinámico y tolerante a fallo a propósito: este archivo de setup
// corre también para los tests de `lib/`, que van en entorno `node` y no tienen
// document. Ahí no hay nada que limpiar.
afterEach(async () => {
  if (typeof document === 'undefined') return
  const { cleanup } = await import('@testing-library/react')
  cleanup()
})

// Matchers de jest-dom (toHaveValue, toHaveAttribute, toBeVisible…). Se cargan
// solo en el entorno con DOM: en `node` no aplican.
if (typeof document !== 'undefined') {
  await import('@testing-library/jest-dom/vitest')
}
