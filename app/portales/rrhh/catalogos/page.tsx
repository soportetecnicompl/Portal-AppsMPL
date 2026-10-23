import { redirect } from 'next/navigation'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { alcanceVe } from '@/lib/rrhh/menu'
import { getColaboradores } from '@/lib/rrhh/queries'
import {
  contarPorDepartamento, getCentrosCosto, getDepartamentos, getEmpresas, getPuestos,
  getResumenPuestos,
} from '@/lib/rrhh/catalogos'
import { CatalogosView } from '@/components/rrhh/catalogos-view'
import { PoliticasView } from '@/components/rrhh/politicas-view'
import { getPoliticas } from '@/lib/rrhh/politicas'
import { PlantillaContratoView } from '@/components/rrhh/plantilla-contrato-view'
import { getPlantillasContrato } from '@/lib/rrhh/contratos-documento-server'
import { ParametrosLegalesView } from '@/components/rrhh/parametros-legales-view'
import { getParametrosIncapacidad } from '@/lib/rrhh/incapacidades-server'
import { puedeAdministrarPulse, puedeResolverTramites } from '@/lib/rrhh/permissions'
import { getPlantillasConstancia } from '@/lib/rrhh/tramites/plantillas-server'
import { PlantillasConstanciaView } from '@/components/rrhh/tramites/plantillas-constancia-view'
import { getPreguntasCatalogo } from '@/lib/rrhh/pulse/admin-server'
import { PreguntasPulseView } from '@/components/rrhh/pulse/preguntas-pulse-view'
import { Migaja } from '@/components/migaja'
import { leerCalendariosParaCatalogos } from '@/lib/rrhh/permisos-guiado/calendario-config-server'
import { CalendarioConfig } from '@/components/rrhh/permisos/calendario-config'

/**
 * Pantalla del Incremento 0: los catálogos (/portales/rrhh/catalogos; la raíz solo redirige).
 *
 * No es un placeholder. Es lo que el incremento realmente produce, y sobre todo es donde RRHH
 * limpia el resultado del backfill: la migración crea un departamento por cada forma distinta en
 * que alguien escribió el nombre en el <input> de texto libre de IT Manager, así que después de
 * correrla quedan duplicados por acento y por mayúscula, y 31 de 44 personas sin departamento.
 */
export default async function CatalogosPage() {
  const { email, perms, alcance, ambito, empresas: empresasDelAmbito } = await requireRrhhPerms()

  // Los catálogos administran departamentos, puestos, empresas y centros de costo: cosas que no
  // son de nadie en particular. Quien no los tiene en el menú tampoco los abre escribiendo la URL
  // —es una URL fácil de escribir sin querer—. Se redirige en vez de mostrar un error: la persona
  // no hizo nada mal, sólo aterrizó en la puerta equivocada.
  if (!alcanceVe(alcance.tipo, 'catalogos')) {
    redirect(alcance.tipo === 'propio'
      ? '/portales/rrhh/inicio'
      : '/portales/rrhh/colaboradores')
  }

  // Los catálogos nuevos ya no se crean en la empresa PRINCIPAL: se crean en la del ámbito, y el
  // servidor es quien la resuelve (`empresaParaEscribir`). Acá sólo se resuelve su nombre para
  // mostrarlo, igual que en el alta de colaboradores. En el consolidado no hay una: `null`, y la
  // pantalla lo dice en vez de dejar que la acción lo rechace recién al apretar.
  const empresaActiva = ambito.tipo === 'una'
    ? empresasDelAmbito.find(e => e.id === ambito.empresaId)?.nombre ?? null
    : null

  // El catálogo del Pulse solo existe para quien lo administra: a los demás ni se les lee.
  const administraPulse = puedeAdministrarPulse(perms.role)
  // Las plantillas de constancia, solo para quien resuelve trámites (admin_rrhh y analista_rrhh): a
  // los demás —el auditor también abre Catálogos— ni se les leen ni se les muestran.
  const resuelveTramites = puedeResolverTramites(perms.role)

  const [empresas, departamentos, centrosCosto, puestos, conteos, resumen, colaboradores, politicas, plantillas, parametros, preguntasPulse, plantillasConstancia, calendarios] = await Promise.all([
    getEmpresas({ incluirInactivas: true }),
    getDepartamentos(ambito, { incluirInactivos: true }),
    // Los inactivos también: un departamento puede seguir apuntando a uno desactivado, y la
    // pantalla tiene que poder nombrarlo en vez de mostrar un guion.
    getCentrosCosto(ambito, { incluirInactivos: true }),
    // El permiso decide si la banda salarial viaja; el ámbito decide de qué empresa son las filas.
    getPuestos(ambito, perms.canSeeCompensation, { incluirInactivos: true }),
    contarPorDepartamento(ambito),
    // Cuánta gente ocupa cada puesto y con qué contratos. Se DERIVA en cada lectura: una columna
    // "cuántas personas" en el catálogo empezaría a mentir el día que alguien cambie de puesto.
    getResumenPuestos(ambito),
    // El ámbito y el alcance deciden a quién ve: un analista ve las 44 personas de su empresa,
    // una jefatura solo su equipo.
    getColaboradores(ambito, alcance),
    // Las políticas internas. No reciben alcance: no son la fila de nadie, aplican a todos.
    getPoliticas(),
    // La plantilla del contrato, por lo mismo: es el texto que va a firmar todo el mundo.
    getPlantillasContrato(),
    // TODAS las vigencias, no sólo la abierta: la pantalla muestra la historia, que es la razón
    // entera de que esta tabla esté versionada.
    getParametrosIncapacidad(),
    administraPulse ? getPreguntasCatalogo() : Promise.resolve([]),
    resuelveTramites ? getPlantillasConstancia() : Promise.resolve([]),
    // El calendario compartido de ausencias: solo para un super admin activo (`null` para el resto,
    // y la sección no se monta). No lanza: si la lectura falla, la sección avisa y Catálogos sigue.
    leerCalendariosParaCatalogos(email, ambito, empresasDelAmbito),
  ])

  return (
    <div className="p-6 space-y-5">
      <Migaja />
      <CatalogosView
        empresas={empresas}
        empresaActiva={empresaActiva}
        departamentos={departamentos}
        centrosCosto={centrosCosto}
        puestos={puestos}
        conteos={conteos}
        resumenPuestos={Object.fromEntries(resumen)}
        colaboradores={colaboradores}
        puedeEditar={perms.canEdit}
        puedeEliminar={perms.canDelete}
      />
      <PoliticasView politicas={politicas} puedeEditar={perms.canEdit} />
      {administraPulse && <PreguntasPulseView preguntas={preguntasPulse} />}
      <ParametrosLegalesView parametros={parametros} puedeEditar={perms.canEdit} />
      <PlantillaContratoView plantillas={plantillas} puedeEditar={perms.canEdit} />
      {resuelveTramites && <PlantillasConstanciaView plantillas={plantillasConstancia} />}
      {calendarios && <CalendarioConfig datos={calendarios} />}
    </div>
  )
}
