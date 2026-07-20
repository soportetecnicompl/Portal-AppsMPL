const https = require('https');
const API_KEY = process.env.N8N_API_KEY;
if (!API_KEY) { console.error('Falta la variable de entorno N8N_API_KEY'); process.exit(1); }

const PORTAL_WF  = '8rYnGI07hUpsROLNFdZsP';  // Portal Clientes - MPL
const RECLAMO_WF = 'BIKJ1yQQYQpWnIbK9DYd1';  // MPL-Flujo-Reclamo-Gastos-Medicos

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
    apiReq('GET', `/api/v1/workflows/${PORTAL_WF}`),
    apiReq('GET', `/api/v1/workflows/${RECLAMO_WF}`)
  ]);

  console.log('\n========== PORTAL WORKFLOW NODES ==========');
  portal.nodes.forEach(n => {
    console.log(`\n[${n.type}] "${n.name}"`);
    if (n.parameters?.query) console.log('  query:', JSON.stringify(n.parameters.query).slice(0, 300));
    if (n.parameters?.soqlQuery) console.log('  soqlQuery:', JSON.stringify(n.parameters.soqlQuery).slice(0, 300));
    if (n.parameters?.jsCode) console.log('  jsCode (primeras 200 chars):', n.parameters.jsCode.slice(0, 200));
    if (n.parameters?.respondWith !== undefined) console.log('  respondWith:', n.parameters.respondWith);
    if (n.parameters?.responseBody) console.log('  responseBody:', JSON.stringify(n.parameters.responseBody).slice(0, 200));
  });

  console.log('\n\n========== RECLAMO WORKFLOW NODES ==========');
  reclamo.nodes.forEach(n => {
    console.log(`\n[${n.type}] "${n.name}"`);
    if (n.parameters?.query) console.log('  query:', JSON.stringify(n.parameters.query).slice(0, 300));
    if (n.parameters?.jsCode) console.log('  jsCode (primeras 200 chars):', n.parameters.jsCode.slice(0, 200));
    if (n.parameters?.respondWith !== undefined) console.log('  respondWith:', n.parameters.respondWith);
    if (n.parameters?.responseBody) console.log('  responseBody:', JSON.stringify(n.parameters.responseBody).slice(0, 200));
    if (n.parameters?.text) console.log('  text (Slack):', JSON.stringify(n.parameters.text).slice(0, 300));
    if (n.parameters?.message) console.log('  message:', JSON.stringify(n.parameters.message).slice(0, 200));
    if (n.parameters?.fieldsUi) console.log('  fieldsUi:', JSON.stringify(n.parameters.fieldsUi).slice(0, 400));
    if (n.parameters?.additionalFields) console.log('  additionalFields:', JSON.stringify(n.parameters.additionalFields).slice(0, 400));
  });

  console.log('\n\n========== RECLAMO CONNECTIONS ==========');
  console.log(JSON.stringify(reclamo.connections, null, 2));
})();
