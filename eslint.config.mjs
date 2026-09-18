import nextCoreWebVitals from 'eslint-config-next/core-web-vitals'
import nextTypescript from 'eslint-config-next/typescript'

/**
 * Configuración de ESLint, en flat config puro.
 *
 * ── Por qué no se usa FlatCompat ──
 * Antes esto era `compat.extends('next/core-web-vitals', 'next/typescript')` con el `FlatCompat` de
 * `@eslint/eslintrc`, y `npm run lint` no corría: reventaba con
 * `TypeError: Converting circular structure to JSON`.
 *
 * Ese error no era el problema, era el síntoma. `FlatCompat` es el puente al formato VIEJO: resuelve
 * el nombre como un shareable config de eslintrc y lo pasa por el validador de ese formato. Pero
 * `eslint-config-next` 16 ya exporta flat config —un array cuyas entradas traen `plugins` como
 * objeto y `languageOptions`—, que el esquema viejo rechaza. Al formatear ese error de validación,
 * `JSON.stringify` se topaba con la referencia circular de los plugins
 * (`plugins.react` → `configs` → `plugins` → `react`) y explotaba ahí, tapando el mensaje real.
 *
 * O sea: el puente sobraba. Importando los configs directamente no hay conversión ni validador
 * viejo, y `@eslint/eslintrc` deja de hacer falta.
 *
 * Los dos configs traen sus propios `ignores` (`.next/**`, `out/**`, `build/**`, `next-env.d.ts`),
 * así que no hay que repetirlos acá.
 */
const config = [
  {
    /**
     * El portal VIEJO no se lintea. No es código de esta app: son el JS del sitio original, los
     * scripts de Node que hablan con n8n y su documentación, guardados como referencia. Medirlos con
     * las reglas de Next da ruido y no información — `require()` en un script de Node es correcto,
     * no un error, y las funciones "sin usar" del sitio viejo las llama el HTML por `onclick`.
     */
    ignores: [
      'legado-miniportal/**',
      /**
       * `.claude/worktrees/**` son worktrees de otras sesiones del agente: cada uno trae su
       * propia copia completa del repo, `legado-miniportal` incluido. Un worktree es descartable
       * (scratch), nunca fuente, y lintearlo mide una copia del repo en vez del repo — de ahí que
       * `npm run lint` inflara miles de errores que no eran de esta app.
       */
      '.claude/**',
      /**
       * Las copias de conflicto de OneDrive. No son código del proyecto —son fotos viejas del
       * repo, y las 75 que aparecieron el 2026-09-18 metieron 7 errores de lint que no eran de
       * nadie— pero ESLint no lee `.gitignore`, así que hay que decírselo acá también. La
       * explicación larga está en lib/copias-de-conflicto.ts.
       */
      '**/*-NEFI-PC*',
      '**/*-Dell-29*',
    ],
  },
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    rules: {
      /**
       * El guion bajo delante significa "esto no se usa, y es a propósito".
       *
       * El caso que lo pide es descartar una propiedad al desestructurar:
       * `const { tareas: _resueltas, ...resto } = armar(...)` en `procesos-server.ts` existe para
       * QUITAR `tareas` del objeto. La variable sobra por definición, y sin esta opción la regla
       * pide borrar justo lo que hace el trabajo.
       */
      '@typescript-eslint/no-unused-vars': ['warn', {
        varsIgnorePattern: '^_',
        argsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
        destructuredArrayIgnorePattern: '^_',
      }],
    },
  },
]

export default config
