# Reescribir el historial para sacar los datos reales del caso de reclamos

**Estado:** pendiente. Decidido el 2026-09-06; se ejecuta *después* de que se
mergee la limpieza de HEAD.

## Qué pasó

Varios fixtures del módulo de Reclamos llevaban datos de un caso de producción:
nombre del paciente y del titular, número de identidad hondureño, diagnóstico,
número de póliza y el Id de Case de Salesforce. Es información de salud
identificable de personas reales.

HEAD ya quedó limpio (ver el commit «Sacar del control de versiones los datos
reales de un caso de reclamos»), pero los datos siguen en el historial.

## Alcance

Tres commits los introdujeron:

| Commit | Fecha | Qué metió |
|---|---|---|
| `06d5ca7` | — | apellido real y número de póliza (búsqueda de pólizas) |
| `b087278` | 2026-08-21 | identidad, nombres, diagnóstico, póliza e Id de Case |
| `2cc5c89` | — | correo del creador del Case |

Reescribir desde el más antiguo cambia el SHA de ~83 commits de `main` hacia
adelante.

Fuera de alcance: `supabase/seed.sql` y
`legado-miniportal/referencias/MPL-Flujo-Reclamo-Gastos-Medicos.json` también
traen el correo de una persona del padrón, pero son el padrón real de usuarios y la
configuración real del flujo, no fixtures. No se tocan.

## Por qué no se hizo de una vez

El `.git` del repo viaja por OneDrive entre dos máquinas y llega con horas de
retraso. Un force-push a `main` mientras la otra máquina tiene commits sin
sincronizar es la forma más fácil de perder trabajo. Hay que quiescer las dos
máquinas primero.

## Pasos cuando toque

1. Confirmar que la limpieza de HEAD ya está mergeada en `main`.
2. Parar todo trabajo en las dos máquinas y dejar que OneDrive termine de
   sincronizar el `.git`. Verificar que `git status` esté limpio y que
   `git log origin/main` coincida en ambas.
3. Avisar a cualquiera que tenga un clon (incluido el repo de entrega
   `mpl-reclamos-handoff`, si ya se creó a partir de este historial).
4. Clonar fresco (`git clone --mirror`) y correr `git filter-repo` con un
   `--replace-text` que cubra: la identidad, los dos nombres, el diagnóstico,
   el número de póliza, el Id de Case y el número de caso.
5. Verificar con `git log -S` sobre `--all` que ninguno de los términos
   aparece ya.
6. Force-push del mirror.
7. Volver a clonar en las dos máquinas. **No** hacer `git pull` sobre los
   clones viejos.
8. Abrir un ticket con GitHub Support para que corran el `gc` del repo: sin
   eso, los objetos viejos siguen alcanzables por SHA aunque ningún ref los
   apunte.
9. Rotar nada: no hay credenciales involucradas, solo datos personales.
