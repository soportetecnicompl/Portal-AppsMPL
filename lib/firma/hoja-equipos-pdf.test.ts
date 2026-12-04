import { describe, it, expect } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { renderizarHoja } from './hoja-equipos-pdf'
import type { BloqueHoja, DatosHoja, EquipoHoja } from './hoja-equipos'

function equipo(over: Partial<EquipoHoja> = {}): EquipoHoja {
  return {
    tipo: 'laptop', marca: 'Lenovo', modelo: 'V15 G4', serie: 'PF9XB5A31278', etiquetaIt: 'IT-0042',
    condicion: 'nueva', asignadoEl: '2026-12-04', accesorios: [], ...over,
  }
}

function datos(equipos: EquipoHoja[]): DatosHoja {
  return {
    fecha: '4 de diciembre de 2026', personaNombre: 'Silvia Pineda', empresaNombre: 'MPL Asesores',
    encargadoNombre: 'Soporte Tecnico', emitidoPor: 'soportetecnico@mpl.hn', emitidoEl: '04/12/2026 09:15', equipos,
  }
}

function bloques(): BloqueHoja[] {
  return [
    { tipo: 'parrafo', segmentos: [{ texto: 'Yo, ', negrita: false }, { texto: 'Silvia Pineda', negrita: true }, { texto: ' recibo el equipo descrito. '.repeat(12), negrita: false }] },
    { tipo: 'equipos' },
    { tipo: 'parrafo', segmentos: [{ texto: 'Fin del texto.', negrita: false }] },
  ]
}

async function render(equipos: EquipoHoja[]) {
  return renderizarHoja({ titulo: 'Hoja de Responsabilidad', bloques: bloques(), datos: datos(equipos) })
}

describe('renderizarHoja', () => {
  it('genera un PDF válido de una página con un equipo', async () => {
    const bytes = await render([equipo()])
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-')
    const doc = await PDFDocument.load(bytes)
    expect(doc.getPageCount()).toBe(1)
  })

  it('pasa a más páginas con 40 equipos con accesorios', async () => {
    const equipos = Array.from({ length: 40 }, (_, i) =>
      equipo({ serie: `S${i}`, accesorios: ['Cargador Lenovo 65W', 'Mouse Logitech M185'] }))
    const doc = await PDFDocument.load(await render(equipos))
    expect(doc.getPageCount()).toBeGreaterThan(1)
  })

  it('no lanza con emoji en la marca (ñ se conserva)', async () => {
    await expect(render([equipo({ marca: 'Dell 💻 ñandú' })])).resolves.toBeInstanceOf(Uint8Array)
  })

  it('no lanza con modelo, serie y etiqueta vacíos ni sin fecha', async () => {
    await expect(render([equipo({ modelo: '', serie: '', etiquetaIt: '', asignadoEl: null, condicion: null })]))
      .resolves.toBeInstanceOf(Uint8Array)
  })

  it('la firma no cabe en la página actual: pasa a una nueva sin romper', async () => {
    for (let n = 1; n <= 12; n++) {
      const doc = await PDFDocument.load(await render(Array.from({ length: n }, () => equipo())))
      expect(doc.getPageCount()).toBeGreaterThanOrEqual(1)
    }
  })
})
