import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// Lee el fuente (como edicion.test.ts): la acción depende de Supabase y del guard, y lo que
// importa fijar es la REGLA, no el cableado. El bloque se corta por `export async function`, no
// por línea vacía: con CRLF en Windows la línea vacía nunca coincide.
const fuente = readFileSync(join(__dirname, 'actions.ts'), 'utf8')
const inicio = fuente.indexOf('export async function actualizarPuesto')
const bloque = fuente.slice(inicio, fuente.indexOf('export async function eliminarPuesto'))

describe('actualizarPuesto: la banda salarial es compensación', () => {
  it('exige canSeeCompensation solo cuando toca la banda', () => {
    expect(bloque).toContain('exigirEdicion({ compensacion: tocaBanda })')
    expect(bloque).toMatch(/tocaBanda\s*=\s*datos\.salario_min !== undefined \|\| datos\.salario_max !== undefined/)
  })

  it('rechaza bandas negativas y máximos menores que el mínimo antes de escribir', () => {
    expect(bloque).toContain('no puede ser negativa')
    expect(bloque).toContain('no puede ser menor que el mínimo')
    // La escritura ya no es un `.update(` suelto: desde B3 va por `db.escribir(` (el cliente con
    // ámbito, que además cuenta las filas tocadas). La propiedad que este test fija —validar antes
    // de escribir— no cambió; cambió cómo se escribe la consulta.
    expect(bloque.indexOf('no puede ser menor que el mínimo')).toBeLessThan(bloque.indexOf(".escribir('rrhh_puestos'"))
  })

  it('no escribe la banda si no se mandó', () => {
    expect(bloque).toContain('if (min !== undefined) parche.salario_min = min')
    expect(bloque).toContain('if (max !== undefined) parche.salario_max = max')
  })
})

describe('asignarPuesto: un puesto desactivado no se asigna', () => {
  const ini = fuente.indexOf('export async function asignarPuesto')
  const bloqueAsignar = fuente.slice(ini, fuente.indexOf('async function nombresDeCatalogo'))

  it('comprueba activo del destino después del «sin cambio» y antes de escribir', () => {
    const sinCambio = bloqueAsignar.indexOf('if (anterior === puestoId) return')
    // Antes era `.from('rrhh_puestos').select('activo')`; desde B3 el catálogo está en
    // TABLAS_CON_EMPRESA y la lectura va por el cliente con ámbito.
    // Desde la revisión de RRHH también trae `empresa_id`: un puesto de otra empresa o inexistente se rechaza.
    const comprueba = bloqueAsignar.indexOf(".tabla('rrhh_puestos', 'activo,empresa_id')")
    const escribe = bloqueAsignar.indexOf('db.escribir(')
    expect(comprueba).toBeGreaterThan(sinCambio)
    expect(comprueba).toBeLessThan(escribe)
    expect(bloqueAsignar).toContain('Ese puesto está desactivado')
  })

  it('solo mira el destino cuando hay uno (quitar el puesto sigue permitido)', () => {
    expect(bloqueAsignar).toContain('if (puestoId) {')
  })
})

describe('eliminarPuesto: no borra un puesto en uso', () => {
  const ini = fuente.indexOf('export async function eliminarPuesto')
  const bloqueEliminar = fuente.slice(ini, fuente.indexOf('// ─── Centros de costo'))

  it('cuenta personas y competencias ANTES de borrar', () => {
    // El borrado es `db.borrar(` desde B3, no un `.delete()` suelto.
    const borra = bloqueEliminar.indexOf(".borrar('rrhh_puestos'")
    expect(borra).toBeGreaterThan(-1)
    for (const t of ["from('employees')", "from('rrhh_competencias')"]) {
      const i = bloqueEliminar.indexOf(t)
      expect(i, `no consulta ${t}`).toBeGreaterThan(-1)
      expect(i).toBeLessThan(borra)
    }
  })

  it('si no pudo comprobar el uso, no borra', () => {
    expect(bloqueEliminar).toContain('No se pudo comprobar si el puesto está en uso')
  })
})

describe('asignarPuesto: el destino tiene que existir y ser de la misma empresa', () => {
  const fuente = readFileSync('lib/rrhh/actions.ts', 'utf8').replace(/\r\n/g, '\n')
  const i = fuente.indexOf('export async function asignarPuesto')
  const bloque = fuente.slice(i, fuente.indexOf('\nexport async function ', i + 1))

  it('rechaza un puesto inexistente en vez de seguir adelante', () => {
    expect(bloque).toContain('if (!destino) return { error:')
  })

  it('rechaza un puesto de otra empresa', () => {
    expect(bloque).toContain('puesto.empresa_id !== persona.empresa_id')
  })
})
