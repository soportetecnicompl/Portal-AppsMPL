import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { normalizarCodigo, normalizarNombre } from './normalizar'

/**
 * El normalizador decide si el backfill de `employees.dept` fusiona o duplica. Los valores
 * reales del padrón los escribió gente a mano en un <input> de texto libre y llevan tildes y
 * eñes ('Producción', 'Daños'), así que comparar sin normalizar crea un departamento por cada
 * forma de escribir el mismo nombre.
 */
describe('normalizarNombre', () => {
  it('iguala mayúsculas, espacios de sobra y tildes', () => {
    expect(normalizarNombre('  Producción ')).toBe('produccion')
    expect(normalizarNombre('PRODUCCION')).toBe('produccion')
    expect(normalizarNombre('producción')).toBe('produccion')
  })

  it('quita la eñe y los demás diacríticos', () => {
    expect(normalizarNombre('Daños')).toBe('danos')
    expect(normalizarNombre('DAÑOS')).toBe('danos')
  })

  it('colapsa los espacios internos', () => {
    expect(normalizarNombre('Producción   TGA')).toBe('produccion tga')
    expect(normalizarNombre('Recursos  Humanos')).toBe('recursos humanos')
  })

  // El default del formulario y el de la columna son ambos '' (no NULL), así que la mitad del
  // padrón llega con cadena vacía y el backfill tiene que tratarla igual que la ausencia.
  it('trata la cadena vacía, los espacios y el nulo como el mismo caso', () => {
    expect(normalizarNombre('')).toBe('')
    expect(normalizarNombre('   ')).toBe('')
    expect(normalizarNombre(null)).toBe('')
    expect(normalizarNombre(undefined)).toBe('')
  })

  // 'Producción' y 'Producción TGA' coexisten en el padrón real: son dos departamentos, no uno.
  it('no fusiona nombres que solo comparten prefijo', () => {
    expect(normalizarNombre('Producción TGA')).not.toBe(normalizarNombre('Producción'))
  })

  it('es idempotente', () => {
    const una = normalizarNombre('  Gerencia General ')
    expect(normalizarNombre(una)).toBe(una)
  })
})

/**
 * ── El normalizador de CÓDIGOS ──
 *
 * Existe porque `normalizarNombre` conserva los guiones, y para un nombre eso es correcto:
 * "Recursos Humanos" y "RecursosHumanos" no son lo mismo. Para un código es al revés — es un
 * identificador, y la puntuación no lo distingue.
 *
 * Se descubrió probando la migración de centros de costo contra un Postgres real: con el
 * normalizador de nombres, 'ADM-01' y 'adm 01' entraban como DOS centros, que es exactamente el
 * desorden que el catálogo vino a eliminar.
 *
 * ESPEJO de `rrhh_normalizar_codigo` en supabase/migrations/20260825000000_rrhh_centros_costo.sql.
 * La que manda es la base —tiene el índice único— y esta existe para poder avisar con una frase.
 */
describe('normalizarCodigo', () => {
  it('las cuatro formas del mismo código dan lo mismo', () => {
    const esperado = 'adm01'
    for (const v of ['ADM-01', 'adm 01', ' ADM-01 ', 'ADM01', 'adm.01', 'ADM_01', 'a d m 0 1']) {
      expect(normalizarCodigo(v), v).toBe(esperado)
    }
  })

  it('no confunde códigos que de verdad son distintos', () => {
    expect(normalizarCodigo('ADM-01')).not.toBe(normalizarCodigo('ADM-02'))
    expect(normalizarCodigo('ADM-1')).not.toBe(normalizarCodigo('ADM-10'))
  })

  it('quita los acentos, igual que el de nombres', () => {
    expect(normalizarCodigo('ADMINISTRACIÓN')).toBe('administracion')
  })

  /**
   * Un código de sólo puntuación pasa un `trim` pero no identifica nada. Devolver cadena vacía es
   * lo que permite rechazarlo antes de que la base lo acepte y después choque con otro igual.
   */
  it('un código de sólo puntuación queda vacío', () => {
    for (const v of ['---', '   ', '...', '__', '-.-']) {
      expect(normalizarCodigo(v), v).toBe('')
    }
  })

  it('nulo, indefinido y vacío dan cadena vacía', () => {
    expect(normalizarCodigo(null)).toBe('')
    expect(normalizarCodigo(undefined)).toBe('')
    expect(normalizarCodigo('')).toBe('')
  })

  /**
   * La diferencia con `normalizarNombre`, escrita como prueba para que quede claro que no son
   * intercambiables: cambiar una llamada por la otra tiene consecuencias.
   */
  it('difiere de normalizarNombre justamente en la puntuación', () => {
    expect(normalizarNombre('ADM-01')).not.toBe(normalizarNombre('adm 01'))
    expect(normalizarCodigo('ADM-01')).toBe(normalizarCodigo('adm 01'))
  })
})

/**
 * El espejo entre `normalizarCodigo` y la migración, comprobado sobre el SQL.
 *
 * Las dos funciones no se pueden comparar carácter por carácter —son lenguajes distintos— pero sí se
 * puede comprobar lo que de verdad se rompió una vez: que el índice único use el normalizador de
 * CÓDIGOS y no el de nombres. Con el de nombres, 'ADM-01' y 'adm 01' entran como dos centros, y
 * nada falla: el catálogo simplemente deja de servir para lo que existe.
 */
describe('la migración de centros de costo usa el normalizador de códigos', () => {
  const sql = readFileSync(
    'supabase/migrations/20260825000000_rrhh_centros_costo.sql',
    'utf8',
  )

  it('define rrhh_normalizar_codigo', () => {
    expect(sql).toContain('create or replace function rrhh_normalizar_codigo')
  })

  it('el índice único va sobre el normalizador de CÓDIGOS, no el de nombres', () => {
    const i = sql.indexOf('create unique index if not exists rrhh_centros_costo_codigo_uq')
    expect(i, 'no existe el índice único del código').toBeGreaterThan(-1)
    const bloque = sql.slice(i, sql.indexOf(';', i))
    expect(bloque).toContain('rrhh_normalizar_codigo(codigo)')
    expect(bloque).not.toContain('rrhh_normalizar_nombre')
  })

  it('el backfill también compara con el normalizador de códigos', () => {
    // Si el enganche comparara con el de nombres, un departamento con 'adm 01' quedaría sin centro
    // aunque el centro 'ADM-01' exista — y eso se vería como "no tenía centro de costo".
    const i = sql.indexOf('update rrhh_departamentos d')
    expect(i, 'no existe el update del backfill').toBeGreaterThan(-1)
    const bloque = sql.slice(i, sql.indexOf(';', i))
    expect(bloque).toContain('rrhh_normalizar_codigo(c.codigo)')
    expect(bloque).not.toContain('rrhh_normalizar_nombre')
  })

  /**
   * La columna vieja se borra DESPUÉS del backfill. Al revés perdería los valores escritos a mano
   * sin dejar rastro, y en una migración que se corre a mano eso no se puede deshacer.
   */
  it('el drop de la columna vieja va después del backfill', () => {
    const backfill = sql.indexOf('insert into rrhh_centros_costo (codigo, nombre)')
    const enganche = sql.indexOf('update rrhh_departamentos d')
    const drop = sql.indexOf('drop column centro_costo')

    expect(backfill).toBeGreaterThan(-1)
    expect(enganche).toBeGreaterThan(backfill)
    expect(drop, 'borra la columna antes de migrar sus valores').toBeGreaterThan(enganche)
  })
})
