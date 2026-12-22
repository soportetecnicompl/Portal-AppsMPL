// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/lib/rrhh/contratos-documento-actions', () => ({
  firmarContrato: vi.fn(), generarContratoDocumento: vi.fn(),
}))

import { ContratoDocumentoPanel } from './contrato-documento-panel'
import type { ContratoDocumento } from '@/lib/rrhh/contratos-documento-server'

afterEach(cleanup)

const vistaConFaltantes = {
  cuerpo: 'Vista previa «FALTA: empresa»', faltantes: ['empresa'], desconocidos: [], usados: ['empresa'],
}
const enviado = {
  estado: 'enviado', cuerpo: 'Texto congelado', hash: 'a'.repeat(64), enviado_por_email: 'rrhh@prueba.local',
} as unknown as ContratoDocumento

function panel(p: Partial<Parameters<typeof ContratoDocumentoPanel>[0]>) {
  return render(
    <ContratoDocumentoPanel
      contratoId="c1" documento={null} vistaPrevia={vistaConFaltantes} hayPlantilla
      nombreDelColaborador="Ana Paz" puedeGenerar={false} esElTitular {...p}
    />,
  )
}

const aviso = () => screen.queryByText(/Faltan datos/)

describe('ContratoDocumentoPanel — quién ve el aviso de datos faltantes', () => {
  it('quien no puede generar no ve el aviso ni la vista previa', () => {
    panel({})
    expect(aviso()).toBeNull()
    expect(screen.queryByText(/Vista previa/)).toBeNull()
    expect(screen.getByText('Todavía no se generó el documento de este contrato.')).toBeTruthy()
  })

  it('el titular con el documento enviado ve el texto congelado y ningún aviso', () => {
    panel({ documento: enviado })
    expect(aviso()).toBeNull()
    expect(screen.getByText('Texto congelado')).toBeTruthy()
    expect(screen.getByText(/Escribe tu nombre completo/)).toBeTruthy()
  })

  it('RRHH sin documento ve el aviso y la vista previa', () => {
    panel({ puedeGenerar: true, esElTitular: false })
    expect(aviso()).not.toBeNull()
    expect(screen.getByText(/Vista previa/)).toBeTruthy()
  })

  it('RRHH con documento enviado sabe que no puede regenerar, sin decir que el texto de abajo lo marca', () => {
    panel({ documento: enviado, puedeGenerar: true, esElTitular: false })
    expect(aviso()).not.toBeNull()
    expect(screen.getByText(/no se puede regenerar/)).toBeTruthy()
    expect(screen.queryByText(/En el texto de abajo/)).toBeNull()
  })

  it('con el documento firmado nadie ve el aviso', () => {
    panel({ documento: { ...enviado, estado: 'firmado' }, puedeGenerar: true })
    expect(aviso()).toBeNull()
  })
})
