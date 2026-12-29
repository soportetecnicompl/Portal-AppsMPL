import { fechaEnHonduras } from '@/lib/fechas'
import { notFound } from 'next/navigation'
import { miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { getColaborador } from '@/lib/rrhh/queries'
import { getContratos, getContratoVigente, getExpediente, getMovimientos } from '@/lib/rrhh/expediente'
import { getEquiposAsignados, getLicenciasAsignadas } from '@/lib/rrhh/ficha'
import { getDocumentos } from '@/lib/rrhh/documentos-server'
import { getDetalle } from '@/lib/rrhh/detalle-server'
import { getContratoDocumento, getVistaPreviaContrato } from '@/lib/rrhh/contratos-documento-server'
import { getDepartamentos, getPuestos } from '@/lib/rrhh/catalogos'
import { getProcesos } from '@/lib/rrhh/procesos-server'
import { getIncapacidadesDe } from '@/lib/rrhh/incapacidades-server'
import { getAmonestaciones, getEvaluaciones, resumirDisciplina } from '@/lib/rrhh/desempeno-server'
import { costoAnual } from '@/lib/rrhh/costo'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { FichaView } from '@/components/rrhh/ficha-view'
import { ProcesosDeLaFicha } from '@/components/rrhh/procesos-de-la-ficha'
import { getCreditosDe } from '@/lib/rrhh/creditos-server'
import { estadoInicial, puedeRegistrarCreditos, puedeResolverEste } from '@/lib/rrhh/creditos'
import { getSaldoParaPantalla } from '@/lib/rrhh/saldo-pantalla'
import { CreditosDeLaFicha } from '@/components/rrhh/creditos-de-la-ficha'
import { IncapacidadesDeLaFicha } from '@/components/rrhh/incapacidades-de-la-ficha'
import { DesempenoDeLaFicha } from '@/components/rrhh/desempeno-de-la-ficha'

/**
 * La ficha 360. Es la pantalla que hace visible la tesis del spec: el mismo registro, dos
 * portales. Lo que RRHH sabe de una persona y lo que IT Manager ya tenía, en la misma vista.
 *
 * La dibujan dos rutas: /colaboradores/[id] (Administrar) y /mi-expediente (Mi espacio). Es la misma
 * pantalla en dos sitios para que quien abre la suya no cambie de espacio del menú.
 */
export async function FichaDePersona({ id, pestania }: { id: string; pestania?: string }) {
  const { email, perms, alcance, ambito } = await requireRrhhPerms()
  const verComp = perms.canSeeCompensation

  const colaborador = await getColaborador(ambito, alcance, id)
  // notFound y no un mensaje de "sin permiso": para quien está fuera de su alcance, esa persona
  // no existe. Distinguir "no existe" de "existe y no podés verla" filtra información.
  if (!colaborador) notFound()

  const hoy = fechaEnHonduras()

  // El correo personal no está en la proyección `Colaborador` (que es la que usan el padrón y las
  // listas): se lee acá, acotado por el ámbito. Sólo se LEE si quien mira lo puede usar (RRHH que
  // edita o inicia procesos): ocultarlo en la pantalla no basta, lo que llega como prop viaja al
  // navegador de jefaturas, auditoría y autoservicio.
  const veCorreoPersonal = perms.canEdit || perms.canCreate
  const { data: filaCorreo } = veCorreoPersonal
    ? await clienteConAmbito(ambito).tabla('employees', 'correo_personal').eq('id', id).maybeSingle()
    : { data: null }
  const correoPersonal = (filaCorreo as { correo_personal: string | null } | null)?.correo_personal ?? ''

  /*
    ── El autoservicio del expediente ──
    Quién es dueño de esta ficha se resuelve ACÁ, contra el padrón y por el correo de la sesión —
    nunca por el id de la URL. Es la misma comprobación que vuelve a hacer `guardarContacto` en el
    servidor: ésta decide si se dibuja el lápiz, aquélla decide si la escritura ocurre.
  */
  const miId = await miColaboradorId(email)
  const esPropio = miId === id

  /*
    ── El documento del contrato vigente ──
    Se resuelve DESPUÉS de leer los contratos porque necesita el id del vigente. La vista previa
    sólo se pide con permiso de compensación: el texto lleva el salario adentro, así que pedirla
    sin el permiso sería la puerta de atrás al dato que el resto del módulo protege por columnas.
  */

  const [expediente, contratos, vigente, movimientos, equipos, licencias, documentos, detalle, departamentos, puestosCatalogo, procesos, incapacidades, evaluaciones, amonestaciones, creditos, saldo] =
    await Promise.all([
      getExpediente(alcance, verComp, id),
      getContratos(ambito, alcance, verComp, id),
      getContratoVigente(ambito, alcance, verComp, id),
      getMovimientos(ambito, alcance, verComp, id),
      getEquiposAsignados(ambito, alcance, id),
      getLicenciasAsignadas(ambito, alcance, id),
      getDocumentos(ambito, alcance, id),
      getDetalle(alcance, id),
      getDepartamentos(ambito, { incluirInactivos: true }),
      // `false`: cambiar de puesto no necesita la banda salarial, así que no se pide. Lo que no
      // se pide, no viaja — ni al servidor de render ni al navegador.
      getPuestos(ambito, false),
      getProcesos(alcance, ambito, hoy, { employeeId: id, abiertos: true }),
      // El alcance ya se comprobó arriba con `getColaborador`: si no alcanzara, la página
      // ya devolvió notFound antes de llegar acá.
      getIncapacidadesDe(ambito, alcance, id),
      getEvaluaciones(ambito, alcance, email, { employeeId: id }),
      getAmonestaciones(ambito, alcance, { employeeId: id }),
      // Ninguno de los dos tumba la ficha: su bloque dice que no se pudo leer.
      getCreditosDe(ambito, alcance, id).catch(() => null),
      getSaldoParaPantalla(ambito, alcance, id, hoy),
    ])

  // El salario solo entra al cálculo si el contrato vigente vino con compensación. La unión
  // discriminada obliga a comprobarlo: sin el `vigente.compensacion` esto no compila.
  // `hoy` se calcula arriba, en el SERVIDOR: si el cálculo de vencimientos usara la fecha del
  // navegador, cambiar el reloj de la máquina cambiaría qué documentos están vencidos.
  const idVigente = contratos.find(x => x.vigente)?.id ?? null
  const [contratoDocumento, previa] = await Promise.all([
    idVigente ? getContratoDocumento(ambito, alcance, verComp, idVigente) : Promise.resolve(null),
    idVigente && verComp
      ? getVistaPreviaContrato(ambito, alcance, idVigente, hoy)
      : Promise.resolve(null),
  ])

  const salarioMensual = vigente && vigente.compensacion ? vigente.salario_base : null
  const costo = costoAnual({ salarioMensual, equipos, licencias })

  return (
    <div className="p-6 space-y-5">
      <FichaView
        pestaniaInicial={pestania}
        /*
          Antes estos tres bloques iban apilados ENCIMA de la ficha, y el nombre de la persona aparecía
          después de ellos. Ahora la ficha arranca por el encabezado y cada bloque va donde corresponde.
        */
        procesos={
          /*
            Iniciar un alta o una baja desde acá, que es donde RRHH ya está cuando contrata o da de baja.
            Se arma aquí y no dentro de FichaView: la ficha es una pantalla de consulta, y meterle un
            formulario de proceso la obligaría a conocer algo que no le toca.

            `canCreate` no basta: iniciar un proceso mueve la cola de IT, así que se exige el mismo
            alcance total que el alta — una jefatura tiene canCreate para las solicitudes de su equipo.
          */
          <ProcesosDeLaFicha
            employeeId={colaborador.id}
            nombre={`${colaborador.first_name} ${colaborador.last_name}`}
            startDate={colaborador.start_date}
            activo={colaborador.status === 'active'}
            hoy={hoy}
            abiertos={procesos.map(p => ({ id: p.id, tipo: p.tipo }))}
            puedeIniciar={perms.canCreate && alcance.tipo === 'todos'}
            correoPersonal={perms.canCreate ? correoPersonal : ''}
          />
        }
        ausencias={
          <div className="space-y-5">
            <CreditosDeLaFicha
              creditos={creditos && creditos.map(c => ({
                ...c, puedeResolver: puedeResolverEste(perms.role, miId, c.employee_id),
              }))}
              disponible={saldo?.saldo.disponible ?? null}
              persona={puedeRegistrarCreditos(perms.role) && colaborador.status === 'active'
                ? {
                    id, nombre: `${colaborador.first_name} ${colaborador.last_name}`.trim(),
                    directo: estadoInicial(perms.role, miId, id) === 'aprobada',
                  }
                : null}
              hoy={hoy}
            />
            <IncapacidadesDeLaFicha incapacidades={incapacidades} />
          </div>
        }
        desempeno={
          <DesempenoDeLaFicha
            evaluaciones={evaluaciones}
            amonestaciones={amonestaciones}
            historial={resumirDisciplina(amonestaciones, hoy)}
          />
        }
        cuentaAusencias={incapacidades.filter(i => i.estado === 'registrada').length}
        cuentaDesempeno={evaluaciones.length + amonestaciones.length}
        colaborador={colaborador}
        departamentos={departamentos.filter(d => d.activo).map(d => ({ id: d.id, nombre: d.nombre }))}
        puestos={puestosCatalogo.map(p => ({ id: p.id, nombre: p.nombre }))}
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
        puedeEditarContacto={perms.canEdit || esPropio}
        correoPersonal={perms.canEdit ? correoPersonal : ''}
        contratoDocumento={contratoDocumento}
        contratoVistaPrevia={previa?.resolucion ?? null}
        hayPlantillaContrato={(previa?.plantilla?.cuerpo ?? '').trim() !== ''}
        esPropio={esPropio}
        puedeEliminar={perms.canDelete}
        consolidado={ambito.tipo === 'varias'}
      />
    </div>
  )
}
