import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, it, expect } from 'vitest'
import { botonesSoloIconoSinNombre } from './boton-solo-icono'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'

describe('botonesSoloIconoSinNombre', () => {
  it('marca un Button cuyo único contenido es un icono y no tiene aria-label', () => {
    const src = '<div>\n  <Button onClick={f}>\n    <Plus className="w-4 h-4" aria-hidden />\n  </Button>\n</div>'
    expect(botonesSoloIconoSinNombre(src)).toEqual([2])
  })
  it('no marca el que tiene aria-label', () => {
    expect(botonesSoloIconoSinNombre('<Button aria-label="Agregar"><Plus aria-hidden /></Button>')).toEqual([])
  })
  it('no marca el que lleva texto además del icono', () => {
    expect(botonesSoloIconoSinNombre('<Button><Plus aria-hidden /> Agregar</Button>')).toEqual([])
  })
  it('no marca el que muestra una expresión (puede ser texto)', () => {
    expect(botonesSoloIconoSinNombre('<Button>{isPending ? "…" : "Guardar"}</Button>')).toEqual([])
  })
  it('marca un Button autocerrado con icono y sin aria-label, pero no se confunde con el /> del icono', () => {
    expect(botonesSoloIconoSinNombre('<Button onClick={f} icono={<Check aria-hidden />} />')).toEqual([1])
    expect(botonesSoloIconoSinNombre('<Button onClick={f} aria-label="Guardar" icono={<Check aria-hidden />} />')).toEqual([])
  })
  it('no marca un Button con icono en la prop y texto de hijo', () => {
    expect(botonesSoloIconoSinNombre('<Button icono={<RotateCcw aria-hidden />}>\n  Reintentar\n</Button>')).toEqual([])
  })
  it('cuenta las líneas igual con finales CRLF', () => {
    const src = 'a\r\n<Button onClick={f}>\r\n  <Plus aria-hidden />\r\n</Button>'
    expect(botonesSoloIconoSinNombre(src)).toEqual([2])
  })
})

describe('el repo', () => {
  it('ningún Button solo-icono carece de nombre accesible', () => {
    const walk = (d: string): string[] =>
      readdirSync(d).flatMap(n => {
        // Ver lib/copias-de-conflicto.ts: las copias de OneDrive no son código del proyecto.
        if (esCopiaDeConflicto(n)) return []
        const p = path.join(d, n)
        if (statSync(p).isDirectory()) return walk(p)
        return p.endsWith('.tsx') && !p.endsWith('.test.tsx') ? [p] : []
      })
    const hallazgos = ['app', 'components'].flatMap(c =>
      walk(path.join(process.cwd(), c)).flatMap(f =>
        botonesSoloIconoSinNombre(readFileSync(f, 'utf8')).map(
          n => `${path.relative(process.cwd(), f).split(path.sep).join('/')}:${n}`,
        )),
    )
    expect(hallazgos).toEqual([])
  })
})
