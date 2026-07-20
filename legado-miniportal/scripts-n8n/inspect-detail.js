const https = require('https');
const API_KEY = process.env.N8N_API_KEY;
if (!API_KEY) { console.error('Falta la variable de entorno N8N_API_KEY'); process.exit(1); }

function apiReq(method, path, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const opts = {
      hostname: 'n8n.mplasesores.com', path, method,
      headers: { 'X-N8N-API-KEY': API_KEY, 'Content-Type': 'application/json',
        ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) }
    };
    const r = https.request(opts, res => {
      const c = []; res.on('data', d => c.push(d));
      res.on('end', () => resolve(JSON.parse(c.join(''))));
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}

(async () => {
  const [portal, reclamo] = await Promise.all([
    apiReq('GET', '/api/v1/workflows/8rYnGI07hUpsROLNFdZsP'),
    apiReq('GET', '/api/v1/workflows/BIKJ1yQQYQpWnIbK9DYd1')
  ]);

  const portalTargets = ['Consultar Reclamos', 'Buscar Cliente Account', 'Consultar Dependientes', 'SOQL Query Polizas SF'];
  console.log('\n===== PORTAL: nodos HTTP/Salesforce relevantes =====');
  portal.nodes.filter(n => portalTargets.includes(n.name)).forEach(n => {
    console.log(`\n--- ${n.name} ---`);
    console.log(JSON.stringify(n.parameters, null, 2));
  });

  const reclamoTargets = ['Crear Reclamo Final', 'Send a message', 'Webhook'];
  console.log('\n\n===== RECLAMO: nodos relevantes =====');
  reclamo.nodes.filter(n => reclamoTargets.includes(n.name)).forEach(n => {
    console.log(`\n--- ${n.name} ---`);
    console.log(JSON.stringify(n.parameters, null, 2));
  });
})();
