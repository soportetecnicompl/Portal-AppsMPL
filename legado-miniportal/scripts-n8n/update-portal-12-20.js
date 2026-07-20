// #12 + #20 — Portal workflow updates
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

// #20 — Cache usando staticData de n8n (TTL 5 minutos)
// Se agrega antes de Buscar Cliente Account y actualiza al final en Mapeo Final
const CACHE_LOOKUP_CODE = `const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutos
const identidad = $('Webhook Landing').item.json.body.identidad || '';
const cache = $workflow.staticData.polizasCache || {};

if (cache[identidad] && (Date.now() - cache[identidad].ts) < CACHE_TTL_MS) {
    return [{ json: { __cacheHit: true, data: cache[identidad].data } }];
}

return [{ json: { __cacheHit: false, identidad } }];`;

const CACHE_STORE_CODE_WRAPPER = (existingMapeoCode) => `${existingMapeoCode}

// Actualizar cache con los datos mapeados
const identidad = $('Webhook Landing').first().json.body.identidad || '';
if (!$workflow.staticData.polizasCache) $workflow.staticData.polizasCache = {};
$workflow.staticData.polizasCache[identidad] = { ts: Date.now(), data: returnValue };
return returnValue;`;

// Código del nodo para responder desde cache
const CACHE_RESPOND_CODE = `const data = $json.data;
return data.map(item => ({ json: item }));`;

(async () => {
  const w = await apiReq('GET', `/api/v1/workflows/${PORTAL_WF}`);

  // ── #12: ORDER BY CreatedDate DESC en Buscar Cliente Account ──────────
  const cuentaNode = w.nodes.find(n => n.name === 'Buscar Cliente Account');
  const cuentaParam = cuentaNode.parameters.queryParameters.parameters[0];
  console.log('Account query ANTES (fin):', cuentaParam.value.slice(-30));
  cuentaParam.value = cuentaParam.value.replace("' LIMIT 10\" }}", "' ORDER BY CreatedDate DESC LIMIT 10\" }}");
  console.log('Account query DESPUÉS (fin):', cuentaParam.value.slice(-50));

  // ── #20: Cache con staticData ─────────────────────────────────────────
  // Encontrar posición del nodo Webhook Landing para ubicar el nodo de cache cerca
  const webhookNode = w.nodes.find(n => n.name === 'Webhook Landing');
  const wPos = webhookNode?.position || [0, 0];

  // Verificar si ya existe el nodo de cache
  if (!w.nodes.find(n => n.name === 'Verificar Cache')) {
    // Nodo: Verificar Cache (Code node, después de Webhook Landing)
    w.nodes.push({
      parameters: { jsCode: CACHE_LOOKUP_CODE, mode: 'runOnceForAllItems' },
      id: 'cache-lookup-node-001',
      name: 'Verificar Cache',
      type: 'n8n-nodes-base.code',
      typeVersion: 2,
      position: [wPos[0] + 240, wPos[1]]
    });

    // Nodo: Responder Desde Cache (si hay cache hit, responde inmediatamente)
    w.nodes.push({
      parameters: { respondWith: 'allIncomingItems', options: {} },
      id: 'cache-respond-node-001',
      name: 'Responder Desde Cache',
      type: 'n8n-nodes-base.respondToWebhook',
      typeVersion: 1,
      position: [wPos[0] + 480, wPos[1] - 150]
    });

    // Nodo: IF ¿Cache Hit?
    w.nodes.push({
      parameters: {
        conditions: {
          boolean: [{ value1: '={{ $json.__cacheHit }}', value2: true }]
        }
      },
      id: 'cache-if-node-001',
      name: 'IF ¿Cache Hit?',
      type: 'n8n-nodes-base.if',
      typeVersion: 1,
      position: [wPos[0] + 480, wPos[1]]
    });

    console.log('\nNodos de cache agregados ✓');
  } else {
    console.log('\nNodos de cache ya existen, omitiendo...');
  }

  // Actualizar conexiones para el flujo de cache
  // Webhook Landing → Verificar Cache → IF ¿Cache Hit?
  //   TRUE → Responder Desde Cache
  //   FALSE → Buscar Cliente Account (conexión existente movida)

  // Obtener la conexión actual de Webhook Landing → Buscar Cliente Account
  const currentWHConn = w.connections['Webhook Landing'];
  const currentTarget = currentWHConn?.main?.[0]?.[0]?.node;
  console.log('Webhook Landing conectaba a:', currentTarget);

  if (currentTarget !== 'Verificar Cache') {
    // Mover: Webhook Landing → Verificar Cache
    w.connections['Webhook Landing'] = {
      main: [[{ node: 'Verificar Cache', type: 'main', index: 0 }]]
    };
    // Verificar Cache → IF ¿Cache Hit?
    w.connections['Verificar Cache'] = {
      main: [[{ node: 'IF ¿Cache Hit?', type: 'main', index: 0 }]]
    };
    // IF ¿Cache Hit?: TRUE → Responder Desde Cache, FALSE → [original target de Webhook Landing]
    w.connections['IF ¿Cache Hit?'] = {
      main: [
        [{ node: 'Responder Desde Cache', type: 'main', index: 0 }],  // TRUE
        [{ node: currentTarget || 'Buscar Cliente Account', type: 'main', index: 0 }]   // FALSE
      ]
    };
    console.log('Conexiones de cache actualizadas ✓');
  }

  // ── Guardar ────────────────────────────────────────────────────────────
  const s = w.settings || {};
  const allowedSettings = {};
  ['executionOrder','saveManualExecutions','callerPolicy','errorWorkflow','timezone']
    .forEach(k => { if (s[k] !== undefined) allowedSettings[k] = s[k]; });

  const result = await apiReq('PUT', `/api/v1/workflows/${PORTAL_WF}`, {
    name: w.name, nodes: w.nodes, connections: w.connections,
    settings: allowedSettings, staticData: w.staticData
  });

  console.log('\n' + (result.id ? '✅ Portal OK: ' + result.updatedAt : '❌ ERROR: ' + JSON.stringify(result).slice(0, 300)));
})();
