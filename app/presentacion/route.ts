import { DIAPOSITIVAS } from './diapositivas'

/**
 * La presentación del módulo de RRHH para dirección. Es pública a propósito: el correo que la enlaza
 * debe abrirla directo, y `/` no conserva el destino al iniciar sesión. Solo tiene capturas con datos
 * de demostración; las notas del presentador no se incluyen.
 *
 * Es una ruta y no una página para que sus estilos no se mezclen con los del portal.
 */
export function GET(req: Request): Response {
  // Lo pone proxy.ts. Se valida porque va dentro de un atributo HTML.
  const recibido = req.headers.get('x-nonce') ?? ''
  const nonce = /^[A-Za-z0-9]+$/.test(recibido) ? recibido : ''

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Portal MPL: módulo de Recursos Humanos</title>
<link rel="icon" href="/presentacion/i/logo.svg">
<link rel="stylesheet" href="/presentacion/estilos.css">
<script nonce="${nonce}" src="/presentacion/visor.js" defer></script>
</head>
<body>
<main id="marco"><div id="lienzo">
${DIAPOSITIVAS}
</div></main>
<p id="gire">Gire el teléfono para ver la presentación más grande.</p>
<nav id="barra" aria-label="Controles de la presentación"><div id="riel"><div id="v"></div></div><span id="c"></span><button id="p">Pausar</button><button id="a">Anterior</button><span id="n" aria-live="polite"></span><button id="s">Siguiente</button><button id="pc">Pantalla completa</button></nav>
</body>
</html>`

  return new Response(html, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'x-robots-tag': 'noindex, nofollow',
      'cache-control': 'no-store',
    },
  })
}
