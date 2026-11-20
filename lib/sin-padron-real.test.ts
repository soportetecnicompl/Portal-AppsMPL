import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * El padrón de los dos archivos de datos iniciales es sintético, y tiene la forma del real.
 *
 * ── Qué pasó ──
 *
 * Hasta el 2026-11-20, `supabase/seed.sql` y `apps/IT-Manager/MPL_IT_Manager.html` llevaban el
 * padrón REAL de MPL: 44 personas con nombre, apellido, correo, sede, departamento y código de
 * empleado. No era un descuido olvidado: el commit que el 2026-09-06 sacó los datos de un caso de
 * reclamos dice textualmente que los correos del seed «son el padrón real de usuarios, no
 * fixtures», y los deja. El proyecto se había impuesto la regla contraria para el paquete que le
 * entregó a un desarrollador externo, y la aplicó al paquete que salía, no al repositorio que queda.
 *
 * ── Por qué la lista va al derecho y no al revés ──
 *
 * Lo natural sería una lista NEGRA con los correos reales. No se puede: habría que guardarlos en el
 * repositorio, que es exactamente lo que esto viene a evitar. Y una lista blanca sobre TODO el
 * árbol tampoco sirve: hay unas 150 direcciones `@mpl.hn` distintas entre los archivos de prueba,
 * y cada prueba nueva con un correo nuevo rompería el guardián.
 *
 * Así que la regla está acotada a los dos archivos QUE SON un padrón: su conjunto de correos tiene
 * que ser exactamente el declarado acá. Si alguien vuelve a pegar el padrón real en uno de los dos,
 * esto se pone rojo.
 *
 * ── Si alguna vez hay que volver a sintetizar, dos trampas ──
 *
 * 1. No alcanza con que no se repita el NOMBRE COMPLETO. Al generar este padrón se comprobó eso y
 *    nada más, y quedaron tres nombres de pila y seis apellidos que SÍ estaban en el real,
 *    repartidos en otras combinaciones. Hay que comprobar las partes por separado.
 * 2. Un barrido por nombre completo no ve un nombre PARTIDO en dos campos. Ocho fixtures tenían
 *    `first_name: 'X', last_name: 'Y'` de una persona real y el barrido las daba por limpias.
 *
 * ── Y la forma, que también importa ──
 *
 * La auditoría del backfill del Incremento 0 (`supabase/migrations/20260821000001_rrhh_catalogos.sql`,
 * sección 8) compara la nube contra estos números. Si la síntesis hubiera cambiado los conteos, esa
 * comparación habría dejado de valer y no habría otra línea base. Por eso se sintetizaron nombre y
 * correo y nada más: todo lo demás es la fila original.
 */

const SEED = 'supabase/seed.sql'
const PROTOTIPO = 'apps/IT-Manager/MPL_IT_Manager.html'

/** Buzones de función, no de persona. */
const FUNCIONALES = ['rrhh@mpl.hn', 'soportetecnico@mpl.hn', 'correo@mpl.hn']

const PADRON_SINTETICO = [
  'adriana.alcerro@mpl.hn', 'amanda.argueta@mpl.hn',
  'benjamin.bustillo@mpl.hn', 'bruno.barahona@mpl.hn',
  'carolina.canales@mpl.hn', 'clara.castellanos@mpl.hn',
  'dorian.duron@mpl.hn', 'diego.discua@mpl.hn',
  'elena.espinal@mpl.hn', 'emilia.erazo@mpl.hn',
  'fabio.fajardo@mpl.hn', 'federico.ferrera@mpl.hn',
  'gabriela.galeano@mpl.hn', 'gretel.guzman@mpl.hn',
  'hector.handal@mpl.hn', 'hugo.hiraldo@mpl.hn',
  'irene.izaguirre@mpl.hn', 'isabel.interiano@mpl.hn',
  'javier.jimenez@mpl.hn', 'joaquin.juarez@mpl.hn',
  'karla.kafati@mpl.hn', 'leonardo.lagos@mpl.hn',
  'lucia.lanza@mpl.hn', 'marcela.mejia@mpl.hn',
  'mateo.matute@mpl.hn', 'natalia.nolasco@mpl.hn',
  'nicolas.nunez@mpl.hn', 'olivia.ochoa@mpl.hn',
  'oscar.osorio@mpl.hn', 'pablo.padilla@mpl.hn',
  'patricia.portillo@mpl.hn', 'queralt.quiroz@mpl.hn',
  'rafael.reyes@mpl.hn', 'ricardo.rivas@mpl.hn',
  'selene.sevilla@mpl.hn', 'sofia.suazo@mpl.hn',
  'teodoro.trejo@mpl.hn', 'tomas.tabora@mpl.hn',
  'ursula.ugarte@mpl.hn', 'victor.valladares@mpl.hn',
  'wendy.welchez@mpl.hn', 'ximena.ximenez@mpl.hn',
  'yolanda.yanes@mpl.hn', 'zacarias.zelaya@mpl.hn',
]

const correosDe = (ruta: string): string[] =>
  [...new Set(readFileSync(ruta, 'utf8').match(/[A-Za-z0-9._%+-]+@mpl\.hn/g) ?? [])].sort()

describe('los dos archivos de padrón no traen el padrón real', () => {
  it('la lista declarada tiene las 44 personas, sin repetidos', () => {
    expect(PADRON_SINTETICO).toHaveLength(44)
    expect(new Set(PADRON_SINTETICO).size).toBe(44)
  })

  it.each([SEED, PROTOTIPO])('%s solo trae correos del padrón sintético', ruta => {
    const permitidos = new Set([...PADRON_SINTETICO, ...FUNCIONALES])
    const ajenos = correosDe(ruta).filter(c => !permitidos.has(c))
    expect(
      ajenos,
      `${ruta} trae ${ajenos.length} correo(s) que no están en el padrón sintético declarado.\n` +
        `Si son del padrón REAL de MPL, no van en el repositorio: ver la cabecera de este archivo.\n` +
        `Si son sintéticos nuevos, agregalos a PADRON_SINTETICO.`,
    ).toEqual([])
  })

  /**
   * Los dos padrones nunca fueron idénticos, y la diferencia es anterior a la síntesis: el
   * prototipo de IT Manager tiene una persona MENOS que el seed. Se deja declarado en vez de
   * inventarle una fila al prototipo para que cuadre: es un archivo muerto —ningún archivo del
   * proyecto Next lo referencia— y su padrón es la foto de lo que tenía cuando se hizo.
   */
  const SOLO_EN_EL_SEED = ['rafael.reyes@mpl.hn']

  it('los dos archivos traen el mismo padrón, salvo la diferencia declarada', () => {
    const sinFuncionales = (r: string) => correosDe(r).filter(c => !FUNCIONALES.includes(c))
    expect(sinFuncionales(PROTOTIPO)).toEqual(
      sinFuncionales(SEED).filter(c => !SOLO_EN_EL_SEED.includes(c)),
    )
    // Que la diferencia declarada siga siendo de verdad una diferencia: si alguien agrega esa
    // persona al prototipo, esta lista sobra y hay que sacarla.
    for (const c of SOLO_EN_EL_SEED) expect(sinFuncionales(PROTOTIPO)).not.toContain(c)
  })
})

describe('la forma del padrón es la que la auditoría del Incremento 0 da por cierta', () => {
  const filas = [
    ...readFileSync(SEED, 'utf8')
      .split('insert into employees (first_name, last_name, email, sede, dept, status, id_usuario, notes) values')[1]!
      .split(';')[0]!
      .matchAll(/\('(.*?)','(.*?)','(.*?)','(.*?)','(.*?)','(.*?)','(.*?)','(.*?)'\)/g),
  ].map(m => ({ sede: m[4]!, dept: m[5]!, estado: m[6]!, nota: m[8]! }))

  it('el lector encuentra filas de verdad', () => {
    // Sin esto, cada aserción de abajo pasaría por vacío si el formato del seed cambiara.
    expect(filas.length).toBeGreaterThan(40)
  })

  it('44 filas, 13 con departamento y 31 sin', () => {
    expect(filas).toHaveLength(44)
    expect(filas.filter(f => f.dept)).toHaveLength(13)
    expect(filas.filter(f => !f.dept)).toHaveLength(31)
  })

  it('10 departamentos, con Producción y Producción TGA separados', () => {
    const deptos = new Set(filas.map(f => f.dept).filter(Boolean))
    expect(deptos.size).toBe(10)
    expect(deptos).toContain('Producción')
    expect(deptos).toContain('Producción TGA')
  })

  it('las cuatro sedes, una persona inactiva y dos con nota', () => {
    expect(new Set(filas.map(f => f.sede))).toEqual(new Set(['TGU', 'SPS', 'OS', 'CHL']))
    expect(filas.filter(f => f.estado === 'inactive')).toHaveLength(1)
    expect(filas.filter(f => f.nota)).toHaveLength(2)
  })
})
