import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { getColaboradores } from '@/lib/rrhh/queries'
import { contarPorDepartamento, getDepartamentos, getEmpresas, getPuestos } from '@/lib/rrhh/catalogos'
import { CatalogosView } from '@/components/rrhh/catalogos-view'
import { Migaja } from '@/components/migaja'

/**
 * Pantalla del Incremento 0: los catálogos.
 *
 * No es un placeholder. Es lo que el incremento realmente produce, y sobre todo es donde RRHH
 * limpia el resultado del backfill: la migración crea un departamento por cada forma distinta en
 * que alguien escribió el nombre en el <input> de texto libre de IT Manager, así que después de
 * correrla quedan duplicados por acento y por mayúscula, y 31 de 44 personas sin departamento.
 */
export default async function RrhhPage() {
  const { perms, alcance } = await requireRrhhPerms()

  const [empresas, departamentos, puestos, conteos, colaboradores] = await Promise.all([
    getEmpresas(),
    getDepartamentos({ incluirInactivos: true }),
    // El permiso decide si la banda salarial viaja; el catálogo no tiene alcance porque no
    // contiene filas de nadie.
    getPuestos(perms.canSeeCompensation, { incluirInactivos: true }),
    contarPorDepartamento(),
    // El alcance decide a quién ve: un analista ve las 44 personas, una jefatura solo su equipo.
    getColaboradores(alcance),
  ])

  return (
    <div className="p-6 space-y-5">
      <Migaja />
      <CatalogosView
        empresas={empresas}
        departamentos={departamentos}
        puestos={puestos}
        conteos={conteos}
        colaboradores={colaboradores}
        puedeEditar={perms.canEdit}
        puedeEliminar={perms.canDelete}
      />
    </div>
  )
}
