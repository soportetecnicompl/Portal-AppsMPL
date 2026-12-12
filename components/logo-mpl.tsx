/**
 * Isotipo de MPL (anillo de dos arcos y un punto), vector oficial del manual de identidad 2026.
 *
 * Hereda el color con `currentColor`: usar `text-brand` sobre fondo claro y `text-white` sobre
 * azul. No se deforma ni se separa el punto del anillo (regla del manual). Tamaño mínimo 20px.
 * Es decorativo: el nombre accesible lo da el texto que lo acompaña, por eso va `aria-hidden`.
 */
export function IsotipoMpl({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="105 37 29 30.4"
      fill="currentColor"
      className={className}
      aria-hidden
    >
      <path d="M 122.527344 52.25 C 122.527344 53.847656 121.230469 55.148438 119.632812 55.148438 C 118.035156 55.148438 116.738281 53.847656 116.738281 52.25 C 116.738281 50.652344 118.035156 49.355469 119.632812 49.355469 C 121.230469 49.355469 122.527344 50.652344 122.527344 52.25 Z" />
      <path d="M 132.996094 57.503906 C 130.898438 62.832031 125.707031 66.605469 119.632812 66.605469 C 113.558594 66.605469 108.367188 62.832031 106.269531 57.503906 L 108.046875 57.503906 C 110.027344 61.929688 114.46875 65.015625 119.632812 65.015625 C 124.796875 65.015625 129.238281 61.929688 131.21875 57.503906 Z" />
      <path d="M 133.09375 47.257812 L 131.261719 47.257812 C 129.304688 42.777344 124.835938 39.648438 119.632812 39.648438 C 114.433594 39.648438 109.960938 42.777344 108.003906 47.257812 L 106.171875 47.257812 C 108.199219 41.792969 113.464844 37.898438 119.632812 37.898438 C 125.804688 37.898438 131.066406 41.792969 133.09375 47.257812 Z" />
    </svg>
  )
}
