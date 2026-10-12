import { fechaEnHonduras } from '@/lib/fechas'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { getLineaDeMando, getPadronOrganigrama } from '@/lib/rrhh/organigrama-server'
import { getDepartamentos } from '@/lib/rrhh/catalogos'
import { describirAlcance } from '@/lib/rrhh/alcance'
import { OrganigramaView } from '@/components/rrhh/organigrama-view'
import { Migaja } from '@/components/migaja'

export default async function OrganigramaPage() {
  const { perms, alcance, ambito } = await requireRrhhPerms()

  // Con alcance 'propio' el padrón filtrado trae UNA fila, y un organigrama de una persona no dice
  // nada: ni a quién reporta, ni dónde queda. Un colaborador ve en cambio su LÍNEA DE MANDO —él y
  // la cadena de jefes hacia arriba—, que es la respuesta a "dónde estoy". Nada lateral: ni sus
  // pares, ni otras ramas.
  const soloLinea = alcance.tipo === 'propio'
  const [padron, departamentos] = await Promise.all([
    soloLinea ? getLineaDeMando(ambito, alcance.employeeId) : getPadronOrganigrama(ambito, alcance),
    // Los inactivos también: alguien puede seguir asignado a un departamento desactivado, y la
    // vista agrupada tiene que poder nombrarlo en vez de decir "desconocido".
    getDepartamentos(ambito, { incluirInactivos: true }),
  ])

  return (
    <div className="p-6 space-y-5">
      <Migaja />
      <header>
        <h1 className="text-title text-brand-100">Organigrama</h1>
        <p className="text-sm text-ink-60 mt-1">
          {padron.length} {padron.length === 1 ? 'persona' : 'personas'} ·{' '}
          {soloLinea ? 'tu línea de mando' : describirAlcance(alcance).toLowerCase()}
        </p>
      </header>
      <OrganigramaView
        padron={padron}
        departamentos={departamentos}
        // La fecha la calcula el servidor: la antigüedad no puede depender del reloj del navegador.
        hoy={fechaEnHonduras()}
        puedeEditar={perms.canEdit}
      />
    </div>
  )
}
