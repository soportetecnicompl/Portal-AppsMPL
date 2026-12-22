import { redirect } from 'next/navigation'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { alcanceVe } from '@/lib/rrhh/menu'
import { getColaboradores } from '@/lib/rrhh/queries'
import {
  contarPorDepartamento, getCentrosCosto, getDepartamentos, getPuestos,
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
import { leerCalendariosParaCatalogos } from '@/lib/rrhh/permisos-guiado/calendario-config-server'
import { CalendarioConfig } from '@/components/rrhh/permisos/calendario-config'
import { alcanzaAEmpresa } from '@/lib/empresas/ambito'
import { esSuperAdminActivo, getCandidatosReceptor, getReceptores } from '@/lib/rrhh/casos/receptores-server'
import type { CandidatoReceptor, ReceptorVisible } from '@/lib/rrhh/casos/tipos'
import { ReceptoresCasosView } from '@/components/rrhh/casos/receptores-casos-view'
import { SeccionesCatalogos } from '@/components/rrhh/secciones-catalogos'
import { seccionActiva, seccionesVisibles } from '@/lib/rrhh/secciones-catalogos'

/** Si la lista de receptores no se pudo leer: un aviso fijo, nunca el texto de la base. */
const AVISO_RECEPTORES = 'No se pudo leer la lista de receptores de casos. Recarga la página para intentarlo de nuevo.'

/**
 * Pantalla del Incremento 0: los catálogos (/portales/rrhh/catalogos; la raíz solo redirige).
 *
 * No es un placeholder. Es lo que el incremento realmente produce, y sobre todo es donde RRHH
 * limpia el resultado del backfill: la migración crea un departamento por cada forma distinta en
 * que alguien escribió el nombre en el <input> de texto libre de IT Manager, así que después de
 * correrla quedan duplicados por acento y por mayúscula, y 31 de 44 personas sin departamento.
 */
export default async function CatalogosPage({
  searchParams,
}: {
  searchParams?: Promise<{ seccion?: string }>
} = {}) {
  const { seccion } = (await searchParams) ?? {}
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

  const [departamentos, centrosCosto, puestos, conteos, resumen, colaboradores, politicas, plantillas, parametros, preguntasPulse, plantillasConstancia, calendarios] = await Promise.all([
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
    // La plantilla del contrato. Desde el PR 2A es DE UNA EMPRESA: cada una puede tener la suya,
    // con su membrete y su razón social, y el ámbito decide cuáles se ven.
    getPlantillasContrato(ambito),
    // TODAS las vigencias, no sólo la abierta: la pantalla muestra la historia, que es la razón
    // entera de que esta tabla esté versionada.
    getParametrosIncapacidad(),
    administraPulse ? getPreguntasCatalogo() : Promise.resolve([]),
    resuelveTramites ? getPlantillasConstancia() : Promise.resolve([]),
    // El calendario compartido de ausencias: solo para un super admin activo (`null` para el resto,
    // y la sección no se monta). No lanza: si la lectura falla, la sección avisa y Catálogos sigue.
    leerCalendariosParaCatalogos(email, ambito, empresasDelAmbito),
  ])

  // Los receptores de casos, solo para el super admin activo: a los demás ni se les leen ni se les
  // muestran. Las dos lecturas vuelven a exigir super admin y lanzan si no: una falla deja un aviso
  // fijo en su sección, el resto de Catálogos sigue. Si la comprobación misma lanza, `superAdmin`
  // queda en false: no hay sección y Catálogos tampoco se cae. Editar la lista no da visibilidad de casos.
  let superAdmin = false
  let receptores: ReceptorVisible[] = []
  let candidatos: CandidatoReceptor[] = []
  let falloReceptores = false
  try {
    superAdmin = await esSuperAdminActivo(email)
    if (superAdmin) {
      receptores = await getReceptores(ambito)
      candidatos = await getCandidatosReceptor(ambito, email)
    }
  } catch {
    falloReceptores = true
  }
  const empresasDeReceptores = empresasDelAmbito
    .filter(e => alcanzaAEmpresa(ambito, e.id))
    .map(e => ({ id: e.id, nombre: e.nombre }))

  // La tarjeta "Empresas" cuenta las del ÁMBITO, no las del grupo. Acá vivía
  // la lectura sin ámbito de `lib/empresas/queries.ts`, que trae `rrhh_empresas` ENTERA: como
  // `CatalogosView` es un componente de cliente, la razón social y el RTN de todas las empresas
  // del grupo viajaban al navegador de cualquier usuario de RRHH, aunque tuviera una sola empresa.
  // Se comprobó en la prueba de aislamiento del 2026-11-01. Y va el NÚMERO, no la lista: la vista
  // nunca necesitó más que el conteo, y un número no puede filtrar nada.
  const cantidadEmpresas = empresasDelAmbito.filter(e => alcanzaAEmpresa(ambito, e.id)).length

  // Las pestañas: Clima y Casos solo existen para quien ya veía esas secciones. Qué se LEE y quién ve
  // cada una sigue decidiéndolo lo de arriba (y las condiciones de cada sección, abajo); la pestaña
  // solo agrupa y nunca da acceso a nada.
  const visibles = seccionesVisibles({ clima: administraPulse, casos: superAdmin })

  return (
    <div className="p-6 space-y-5">
      <h1 className="text-title text-brand-100">Catálogos</h1>
      <SeccionesCatalogos
        inicial={seccionActiva(seccion, visibles)}
        secciones={visibles.map(id => ({
          id,
          contenido: id === 'estructura' ? (
            <CatalogosView
              cantidadEmpresas={cantidadEmpresas}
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
          ) : id === 'politicas' ? (
            <>
              <PoliticasView politicas={politicas} puedeEditar={perms.canEdit} />
              <ParametrosLegalesView parametros={parametros} puedeEditar={perms.canEdit} />
              {calendarios && <CalendarioConfig datos={calendarios} />}
            </>
          ) : id === 'plantillas' ? (
            <>
              <PlantillaContratoView plantillas={plantillas} puedeEditar={perms.canEdit} />
              {resuelveTramites && <PlantillasConstanciaView plantillas={plantillasConstancia} />}
            </>
          ) : id === 'clima' ? (
            <>{administraPulse && <PreguntasPulseView preguntas={preguntasPulse} />}</>
          ) : (
            <>
              {superAdmin && (falloReceptores ? (
                <section aria-label="Receptores de casos" className="bg-ink-0 border border-brand-10 rounded-md px-4 py-3">
                  <h2 className="text-subtitle text-brand-100">Receptores de casos</h2>
                  <p role="alert" className="text-sm text-error-150 mt-1">{AVISO_RECEPTORES}</p>
                </section>
              ) : (
                <ReceptoresCasosView receptores={receptores} candidatos={candidatos} empresas={empresasDeReceptores} />
              ))}
            </>
          ),
        }))}
      />
    </div>
  )
}
