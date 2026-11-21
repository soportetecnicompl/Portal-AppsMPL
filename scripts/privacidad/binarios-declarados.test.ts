import { describe, it, expect } from 'vitest'
import { BINARIOS_DECLARADOS, esOpaco, revisar } from './binarios-declarados.mjs'

/**
 * El guardián del inventario de binarios.
 *
 * Las demás verificaciones de privacidad de este repositorio leen texto, así que un `.docx` o un
 * `.pdf` puede llevar datos personales adentro y todas van a decir que el árbol está limpio. Ya
 * pasó: ver la cabecera de `binarios-declarados.mjs`.
 *
 * Acá no se afirma que los binarios estén limpios —eso no se puede sostener automáticamente— sino
 * que están DECLARADOS: que alguien los miró y escribió qué son y cómo los miró.
 */

describe('el detector, con casos sintéticos', () => {
  it('un archivo de texto no es opaco', () => {
    expect(esOpaco('package.json')).toBe(false)
    expect(esOpaco('README-no-existe-a-proposito.md')).toBe(false)
  })

  /**
   * El caso que hizo cambiar el criterio. Este PDF NO tiene un solo byte NUL, así que la
   * heurística obvia —la que usa git— lo da por texto: `git ls-files --eol` lo reporta `i/lf`.
   * Si este test se pone rojo, alguien volvió a detectar por NUL y el inventario quedó ciego
   * justo para los PDF chicos.
   */
  it('un PDF sin un solo byte NUL igual es opaco', () => {
    expect(esOpaco('legado-miniportal/referencias/MPL_MiniPortal_Plan.pdf')).toBe(true)
  })

  it('un PDF grande, que sí tiene NUL, también', () => {
    expect(esOpaco('legado-miniportal/referencias/Manual-de-Marca-MPL.pdf')).toBe(true)
  })
})

describe('todo binario versionado está declarado', () => {
  const { binarios, sinDeclarar, sobrantes } = revisar() as {
    binarios: string[]
    sinDeclarar: string[]
    sobrantes: string[]
  }

  it('el detector encuentra binarios de verdad', () => {
    // Sin esto, el guardián aprueba por vacío el día que `git ls-files` o la heurística se rompan.
    expect(binarios.length, 'no se encontró ningún binario versionado').toBeGreaterThan(0)
  })

  it('ninguno entró sin que alguien lo mirara', () => {
    expect(
      sinDeclarar,
      `estos binarios están versionados y nadie declaró qué llevan adentro:\n${sinDeclarar.join('\n')}\n\n` +
        `Un grep del repositorio nunca va a ver lo que tienen dentro. Miralos y agregalos a ` +
        `BINARIOS_DECLARADOS en scripts/privacidad/binarios-declarados.mjs, con qué son y cómo los ` +
        `miraste. Si no se pudo mirar (un PDF cuyo texto son imágenes), escribí eso: «no se pudo ` +
        `comprobar» es una declaración honesta; «limpio» sin haber mirado, no.`,
    ).toEqual([])
  })

  it('ninguna declaración quedó apuntando a un archivo que ya no está', () => {
    expect(
      sobrantes,
      `estas entradas del inventario ya no corresponden a un archivo versionado:\n${sobrantes.join('\n')}`,
    ).toEqual([])
  })

  it('cada declaración dice qué es el archivo y cómo se lo revisó', () => {
    for (const [ruta, d] of Object.entries(BINARIOS_DECLARADOS) as [
      string,
      { que: string; revisado: string },
    ][]) {
      expect(d.que?.length ?? 0, `${ruta}: falta decir qué es`).toBeGreaterThan(20)
      expect(d.revisado?.length ?? 0, `${ruta}: falta decir cómo se lo revisó`).toBeGreaterThan(20)
      // Una revisión sin fecha no se puede volver a juzgar dentro de un año.
      expect(d.revisado, `${ruta}: la revisión no tiene fecha`).toMatch(/20\d\d-\d\d-\d\d/)
    }
  })
})
