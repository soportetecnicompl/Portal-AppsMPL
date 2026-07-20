const https = require('https');
const API_KEY = process.env.N8N_API_KEY;
if (!API_KEY) { console.error('Falta la variable de entorno N8N_API_KEY'); process.exit(1); }
const PORTAL_WF = '8rYnGI07hUpsROLNFdZsP';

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
  const w = await apiReq('GET', `/api/v1/workflows/${PORTAL_WF}`);

  // #11 Consultar Reclamos: ORDER BY CreatedDate DESC LIMIT 20
  const consultarReclamos = w.nodes.find(n => n.name === 'Consultar Reclamos');
  const reclamoQueryParam = consultarReclamos.parameters.queryParameters.parameters[0];
  console.log('Reclamos query ANTES (últimos 50 chars):', reclamoQueryParam.value.slice(-50));

  // Reemplazar ORDER BY CaseNumber DESC → ORDER BY CreatedDate DESC LIMIT 20
  reclamoQueryParam.value = reclamoQueryParam.value
    .replace('ORDER BY CaseNumber DESC"', 'ORDER BY CreatedDate DESC LIMIT 20"');

  console.log('Reclamos query DESPUÉS (últimos 60 chars):', reclamoQueryParam.value.slice(-60));

  const s = w.settings || {};
  const allowedSettings = {};
  ['executionOrder','saveManualExecutions','callerPolicy','errorWorkflow','timezone']
    .forEach(k => { if (s[k] !== undefined) allowedSettings[k] = s[k]; });

  const result = await apiReq('PUT', `/api/v1/workflows/${PORTAL_WF}`, {
    name: w.name, nodes: w.nodes, connections: w.connections,
    settings: allowedSettings, staticData: w.staticData
  });

  console.log('\n' + (result.id ? '✅ OK: ' + result.updatedAt : '❌ ERROR: ' + JSON.stringify(result)));
})();
