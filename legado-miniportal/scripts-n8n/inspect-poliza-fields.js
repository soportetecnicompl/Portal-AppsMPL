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
  // Crear workflow temporal que hace describe de Poliza__c
  const tempWf = {
    name: '__temp_describe_poliza2',
    nodes: [
      {
        parameters: { httpMethod: 'GET', path: 'temp-describe2', responseMode: 'lastNode', options: {} },
        id: 'wh-1', name: 'Webhook', type: 'n8n-nodes-base.webhook',
        typeVersion: 1, position: [200, 300]
      },
      {
        parameters: {
          url: 'https://mpl.my.salesforce.com/services/data/v59.0/sobjects/Poliza__c/describe',
          authentication: 'predefinedCredentialType',
          nodeCredentialType: 'salesforceOAuth2Api',
          options: {}
        },
        id: 'sf-1', name: 'Describe SF', type: 'n8n-nodes-base.httpRequest',
        typeVersion: 4.2, position: [450, 300],
        credentials: { salesforceOAuth2Api: { id: 'QczLsmFBeID6m2Qz', name: 'Salesforce MPL' } }
      }
    ],
    connections: { 'Webhook': { main: [[{ node: 'Describe SF', type: 'main', index: 0 }]] } },
    settings: { executionOrder: 'v1' },
    staticData: null
  };

  const created = await apiReq('POST', '/api/v1/workflows', tempWf);
  console.log('Workflow creado:', created.id);
  await apiReq('POST', `/api/v1/workflows/${created.id}/activate`);
  await new Promise(r => setTimeout(r, 1500));

  const execResult = await new Promise((resolve, reject) => {
    const r = https.request({
      hostname: 'webhook.mplasesores.com', path: '/webhook/temp-describe2', method: 'GET'
    }, res => {
      const c = []; res.on('data', d => c.push(d));
      res.on('end', () => { try { resolve(JSON.parse(c.join(''))); } catch(e) { resolve({ raw: c.join('').slice(0, 500) }); } });
    });
    r.on('error', reject);
    r.end();
  });

  await apiReq('DELETE', `/api/v1/workflows/${created.id}`);
  console.log('Workflow eliminado\n');

  if (execResult.fields) {
    // Filtrar campos relevantes: numéricos o de moneda que puedan ser cobertura
    const relevant = execResult.fields.filter(f =>
      (f.type === 'currency' || f.type === 'double' || f.type === 'percent') &&
      !f.name.startsWith('Is') && !f.name.includes('SystemMod')
    );
    console.log('\n=== CAMPOS NUMÉRICOS/MONEDA en Poliza__c ===');
    relevant.forEach(f => console.log(`  ${f.name} (${f.type}) — "${f.label}"`));

    const keywords = ['suma', 'asegur', 'deducible', 'coaseguro', 'prima', 'limite', 'tope', 'monto', 'valor', 'maximo', 'máximo', 'cobertura', 'beneficio'];
    const allFields = execResult.fields.filter(f =>
      keywords.some(k => f.name.toLowerCase().includes(k) || (f.label || '').toLowerCase().includes(k))
    );
    console.log('\n=== CAMPOS RELACIONADOS A COBERTURA (todos tipos) ===');
    allFields.forEach(f => console.log(`  ${f.name} (${f.type}) — "${f.label}"`));
  } else {
    console.log('Sin describe:', JSON.stringify(execResult).slice(0, 500));
  }
})();
