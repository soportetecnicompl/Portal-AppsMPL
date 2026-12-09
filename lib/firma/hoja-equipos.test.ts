import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  armarBloques, DEPARTAMENTO_COBRO, ErrorHoja, etiquetaCondicion, etiquetaTipo, fechaCorta,
  fechaHoraCorta, lineaMarca, nombreSolicitud, type DatosHoja, type EquipoHoja,
} from './hoja-equipos'

const TEXTO = `Fecha: {{fecha}}

Yo, {{persona_nombre}}, empleado de **{{empresa_nombre}}**, reconozco que he recibido los siguientes equipos de IT en préstamo:

{{equipos}}

Entiendo y acepto que estos equipos son propiedad exclusiva de **{{empresa_nombre}}** y solo deben utilizarse para fines laborales autorizados.

Los costos serán determinados por **{{departamento_cobro}}** y se deducirán de mi salario.`

function equipo(p: Partial<EquipoHoja> = {}): EquipoHoja {
  return {
    tipo: 'laptop', marca: 'Lenovo', modelo: 'V15 G4', serie: 'X123', etiquetaIt: 'IT-001',
    condicion: 'buena', asignadoEl: '2026-12-01', accesorios: [], ...p,
  }
}

const datos: DatosHoja = {
  fecha: '04/12/2026', personaNombre: 'Ana López', empresaNombre: 'MPL Asesores',
  encargadoNombre: 'Jeff Demo', emitidoPor: 'Jeff Demo', emitidoEl: '04/12/2026 10:00',
  equipos: [equipo()],
}

const NL = String.fromCharCode(10, 10)

describe('armarBloques', () => {
  it('pone un bloque equipos donde estaba {{equipos}}', () => {
    const b = armarBloques(TEXTO, datos)
    expect(b).toHaveLength(5)
    expect(b[2]).toEqual({ tipo: 'equipos' })
    expect(b.filter((x) => x.tipo === 'equipos')).toHaveLength(1)
  })

  it('reemplaza fecha, persona, empresa y departamento', () => {
    const b = armarBloques(TEXTO, datos)
    const plano = (i: number) =>
      (b[i] as { segmentos: { texto: string }[] }).segmentos.map((s) => s.texto).join('')
    expect(plano(0)).toBe('Fecha: 04/12/2026')
    expect(plano(1)).toContain('Yo, Ana López, empleado de MPL Asesores,')
    expect(plano(4)).toContain(DEPARTAMENTO_COBRO)
    expect(plano(1)).not.toContain('{{')
  })

  it('**…** produce segmentos en negrita', () => {
    const b = armarBloques(TEXTO, datos)
    const segs = (b[1] as { segmentos: { texto: string; negrita: boolean }[] }).segmentos
    expect(segs.filter((s) => s.negrita)).toEqual([{ texto: 'MPL Asesores', negrita: true }])
    expect(segs[0].negrita).toBe(false)
  })

  it('un valor con ** no se interpreta como negrita', () => {
    const b = armarBloques('Hola {{persona_nombre}}' + NL + '{{equipos}}', { ...datos, personaNombre: 'A **B**' })
    expect(b[0]).toEqual({ tipo: 'parrafo', segmentos: [{ texto: 'Hola A **B**', negrita: false }] })
  })

  it('resuelve encargado_nombre', () => {
    const b = armarBloques('Atiende {{encargado_nombre}}' + NL + '{{equipos}}', datos)
    expect(b[0]).toEqual({ tipo: 'parrafo', segmentos: [{ texto: 'Atiende Jeff Demo', negrita: false }] })
  })

  it('un marcador desconocido lanza ErrorHoja con su nombre', () => {
    expect(() => armarBloques('Hola {{otra_cosa}}', datos)).toThrow(ErrorHoja)
    expect(() => armarBloques('Hola {{otra_cosa}}', datos)).toThrow(/otra_cosa/)
  })

  it('{{equipos}} mezclado con otro texto lanza ErrorHoja', () => {
    expect(() => armarBloques('Equipos: {{equipos}}', datos)).toThrow(ErrorHoja)
  })

  it('sin {{equipos}} lanza ErrorHoja claro', () => {
    expect(() => armarBloques('Solo texto', datos)).toThrow(ErrorHoja)
    expect(() => armarBloques('Solo texto', datos)).toThrow(/\{\{equipos\}\}/)
  })

  it('con {{equipos}} repetido lanza ErrorHoja claro', () => {
    const t = ['Uno', '{{equipos}}', 'Dos', '{{equipos}}'].join(NL)
    expect(() => armarBloques(t, datos)).toThrow(ErrorHoja)
    expect(() => armarBloques(t, datos)).toThrow(/más de una vez/)
  })

  it('un marcador vacío lanza ErrorHoja claro', () => {
    expect(() => armarBloques('Hola {{}}', datos)).toThrow(ErrorHoja)
    expect(() => armarBloques('Hola {{}}', datos)).toThrow(/vacío/)
  })

  it('arma sin error el texto real sembrado por la migración', () => {
    const sql = readFileSync('supabase/migrations/20261205000000_hoja_equipos.sql', 'utf8')
    const m = /\$texto\$([\s\S]*?)\$texto\$/.exec(sql)
    expect(m).not.toBeNull()
    const b = armarBloques(m![1], datos)
    expect(b).toHaveLength(6)
    expect(b[2]).toEqual({ tipo: 'equipos' })
    expect(b.filter((x) => x.tipo === 'parrafo')).toHaveLength(5)
  })

  it("con equipos: 'prohibido' un {{equipos}} lanza ErrorHoja", () => {
    const t = 'Uno' + NL + '{{equipos}}'
    expect(() => armarBloques(t, datos, { equipos: 'prohibido' })).toThrow(ErrorHoja)
    expect(() => armarBloques('Equipos: {{equipos}}', datos, { equipos: 'prohibido' })).toThrow(ErrorHoja)
  })

  it("con equipos: 'prohibido' no exige {{equipos}}", () => {
    const b = armarBloques('Solo texto ' + '{{persona_nombre}}', datos, { equipos: 'prohibido' })
    expect(b).toEqual([{ tipo: 'parrafo', segmentos: [{ texto: 'Solo texto Ana López', negrita: false }] }])
  })

  it("con equipos: 'exigido' explícito se comporta como el valor por defecto", () => {
    expect(() => armarBloques('Solo texto', datos, { equipos: 'exigido' })).toThrow(/\{\{equipos\}\}/)
  })

  it('negrita sin cerrar lanza ErrorHoja', () => {
    expect(() => armarBloques('Hola **mundo', datos)).toThrow(ErrorHoja)
  })
})

describe('etiquetas', () => {
  it('lineaMarca une tipo y marca', () => {
    expect(lineaMarca(equipo())).toBe('Laptop Lenovo')
    expect(etiquetaTipo('monitor')).toBe('Monitor')
  })
  it('etiquetaTipo cubre los seis tipos', () => {
    expect(
      (['laptop', 'desktop', 'monitor', 'phone', 'accessory', 'other'] as const).map(etiquetaTipo),
    ).toEqual(['Laptop', 'Computadora de escritorio', 'Monitor', 'Teléfono', 'Accesorio', 'Equipo'])
    expect(lineaMarca(equipo({ tipo: 'other', marca: 'Acme' }))).toBe('Equipo Acme')
  })
  it('lineaMarca sin marca muestra solo el tipo', () => {
    expect(lineaMarca(equipo({ marca: '' }))).toBe('Laptop')
  })
  it('etiquetaCondicion', () => {
    expect(etiquetaCondicion(null)).toBe('Sin especificar')
    expect(etiquetaCondicion('nueva')).toBe('Nueva')
    expect(etiquetaCondicion('reacondicionada')).toBe('Reacondicionada')
  })
})

describe('nombreSolicitud', () => {
  it('con un equipo incluye modelo y serie', () => {
    expect(nombreSolicitud([equipo()])).toBe('Hoja de responsabilidad — Laptop Lenovo V15 G4 (serie X123)')
  })
  it('con tres termina en y 2 más', () => {
    const n = nombreSolicitud([equipo(), equipo({ serie: 'B' }), equipo({ serie: 'C' })])
    expect(n.endsWith(' y 2 más')).toBe(true)
    expect(n).toContain('X123')
  })
  it('modelo y serie vacíos se muestran con raya', () => {
    expect(nombreSolicitud([equipo({ modelo: '', serie: '' })])).toBe(
      'Hoja de responsabilidad — Laptop Lenovo — (serie —)',
    )
  })
})

describe('fechas en hora de Honduras', () => {
  it('fechaCorta', () => {
    expect(fechaCorta(new Date('2026-12-05T03:00:00Z'))).toBe('04/12/2026')
  })
  it('fechaHoraCorta', () => {
    expect(fechaHoraCorta(new Date('2026-12-05T03:30:00Z'))).toBe('04/12/2026 21:30')
  })
})
