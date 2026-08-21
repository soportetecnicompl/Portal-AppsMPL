import { notFound } from 'next/navigation'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { getColaborador } from '@/lib/rrhh/queries'
import { getContratos, getContratoVigente, getExpediente, getMovimientos } from '@/lib/rrhh/expediente'
import { getEquiposAsignados, getLicenciasAsignadas } from '@/lib/rrhh/ficha'
import { getDocumentos } from '@/lib/rrhh/documentos-server'
import { getDetalle } from '@/lib/rrhh/detalle-server'
import { getDepartamentos } from '@/lib/rrhh/catalogos'
import { costoAnual } from '@/lib/rrhh/costo'
import { FichaView } from '@/components/rrhh/ficha-view'
import { Migaja } from '@/components/migaja'

/**
 * La ficha 360. Es la pantalla que hace visible la tesis del spec: el mismo registro, dos
 * portales. Lo que RRHH sabe de una persona y lo que IT Manager ya tenía, en la misma vista.
 */
export default async function FichaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { perms, alcance } = await requireRrhhPerms()
  const verComp = perms.canSeeCompensation

  const colaborador = await getColaborador(alcance, id)
  // notFound y no un mensaje de "sin permiso": para quien está fuera de su alcance, esa persona
  // no existe. Distinguir "no existe" de "existe y no podés verla" filtra información.
  if (!colaborador) notFound()

  const [expediente, contratos, vigente, movimientos, equipos, licencias, documentos, detalle, departamentos] =
    await Promise.all([
      getExpediente(alcance, verComp, id),
      getContratos(alcance, verComp, id),
      getContratoVigente(alcance, verComp, id),
      getMovimientos(alcance, verComp, id),
      getEquiposAsignados(alcance, id),
      getLicenciasAsignadas(alcance, id),
      getDocumentos(alcance, id),
      getDetalle(alcance, id),
      getDepartamentos({ incluirInactivos: true }),
    ])

  // El salario solo entra al cálculo si el contrato vigente vino con compensación. La unión
  // discriminada obliga a comprobarlo: sin el `vigente.compensacion` esto no compila.
  // La fecha de referencia se calcula en el SERVIDOR. Si el cálculo de vencimientos usara la
  // fecha del navegador, cambiar el reloj de la máquina cambiaría qué documentos están vencidos.
  const hoy = new Date().toISOString().slice(0, 10)

  const salarioMensual = vigente && vigente.compensacion ? vigente.salario_base : null
  const costo = costoAnual({ salarioMensual, equipos, licencias })

  return (
    <div className="p-6 space-y-5">
      <Migaja />
      <FichaView
        colaborador={colaborador}
        departamento={departamentos.find(d => d.id === colaborador.departamento_id)?.nombre ?? null}
        expediente={expediente}
        contratos={contratos}
        movimientos={movimientos}
        equipos={equipos}
        licencias={licencias}
        documentos={documentos}
        dependientes={detalle.dependientes}
        educacion={detalle.educacion}
        empleos={detalle.empleos}
        hoy={hoy}
        costo={costo}
        puedeVerCompensacion={verComp}
        puedeEditar={perms.canEdit}
        puedeEliminar={perms.canDelete}
      />
    </div>
  )
}
