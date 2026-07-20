const https = require('https');
const API_KEY = process.env.N8N_API_KEY;
if (!API_KEY) { console.error('Falta la variable de entorno N8N_API_KEY'); process.exit(1); }
const WF_ID = 'BIKJ1yQQYQpWnIbK9DYd1';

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
  const w = await apiReq('GET', `/api/v1/workflows/${WF_ID}`);

  const node = w.nodes.find(n => n.name === 'Buscar Carpeta XFiles');

  console.log('Query ACTUAL:');
  console.log(' ', node.parameters.queryString);

  // Cambiar búsqueda: usar Name de Poliza__c en lugar del CaseNumber
  node.parameters.queryString =
    `=name = '{{ $('Obtener Datos de Poliza').item.json.Name }}' and mimeType = 'application/vnd.google-apps.folder'`;

  console.log('\nQuery NUEVA:');
  console.log(' ', node.parameters.queryString);

  const s = w.settings || {};
  const allowedSettings = {};
  ['executionOrder','saveManualExecutions','callerPolicy','errorWorkflow','timezone']
    .forEach(k => { if (s[k] !== undefined) allowedSettings[k] = s[k]; });

  const result = await apiReq('PUT', `/api/v1/workflows/${WF_ID}`, {
    name: w.name, nodes: w.nodes, connections: w.connections,
    settings: allowedSettings, staticData: w.staticData
  });

  console.log('\n' + (result.id ? 'OK: ' + result.updatedAt : 'ERROR: ' + JSON.stringify(result)));
})();
