import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { GET } from './route'

const pedir = (nonce?: string) =>
  GET(new Request('http://localhost/presentacion', { headers: nonce ? { 'x-nonce': nonce } : {} }))

describe('GET /presentacion', () => {
  it('responde HTML y pide a los buscadores que no la indexen', async () => {
    const res = pedir('abc123')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow')
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('pone el nonce de la petición en el script, para que la CSP lo deje correr', async () => {
    const html = await pedir('abc123').text()
    expect(html).toContain('<script nonce="abc123" src="/presentacion/visor.js" defer></script>')
    expect(html.match(/<script/g)).toHaveLength(1)
  })

  it('no refleja un nonce con caracteres ajenos', async () => {
    const html = await pedir('"><img src=x>').text()
    expect(html).toContain('<script nonce="" src=')
    expect(html).not.toContain('<img src=x>')
  })

  it('no lleva las notas del presentador', async () => {
    expect(await pedir('a').text()).not.toMatch(/<aside|guardar silencio/i)
  })

  it('ofrece ir al portal después de la decisión y al terminar el anexo', async () => {
    const html = await pedir('a').text()
    const ids = [...html.matchAll(/<section id="([^"]+)"/g)].map(m => m[1])
    expect(ids).toHaveLength(27)
    expect(ids[ids.indexOf('decision') + 1]).toBe('cierre')
    expect(ids.at(-1)).toBe('cierre-anexo')
    expect(html.match(/<a class="ir" href="\/">Ir al portal<\/a>/g)).toHaveLength(2)
  })

  it('trae el contador, el avance y los botones que usa el visor', async () => {
    const html = await pedir('a').text()
    const visor = readFileSync(path.join(process.cwd(), 'public/presentacion/visor.js'), 'utf8')
    const ids = [...new Set([...visor.matchAll(/\$\('([a-z]+)'\)/g)].map(m => m[1]))]
    expect(ids).toEqual(expect.arrayContaining(['c', 'v', 'p']))
    expect(ids.filter(id => !html.includes(`id="${id}"`))).toEqual([])
  })

  it('todos los archivos que usa existen en public/', async () => {
    const html = await pedir('a').text()
    const rutas = [...html.matchAll(/(?:src|href|poster)="(\/presentacion\/[^"]+)"/g)].map(m => m[1])
    expect(rutas.length).toBeGreaterThan(25)
    expect(rutas.filter(r => !existsSync(path.join(process.cwd(), 'public', r)))).toEqual([])
  })
})
