// inspect-reclamo-nodes.js
// Get full params of specific nodes from workflow BIKJ1yQQYQpWnIbK9DYd1

const API_KEY = process.env.N8N_API_KEY;
if (!API_KEY) { console.error('Falta la variable de entorno N8N_API_KEY'); process.exit(1); }
const N8N_HOST = 'https://n8n.mplasesores.com';
const WORKFLOW_ID = 'BIKJ1yQQYQpWnIbK9DYd1';

const TARGET_NODES = [
  'Buscar Poliza Detalle1',
  'Obtener Datos de Poliza',
  'Esperar XFiles',
  'Buscar Carpeta XFiles',
  'Preparar Archivos'
];

async function main() {
  console.log(`Fetching workflow ${WORKFLOW_ID}...`);

  const res = await fetch(`${N8N_HOST}/api/v1/workflows/${WORKFLOW_ID}`, {
    headers: {
      'X-N8N-API-KEY': API_KEY,
      'Content-Type': 'application/json'
    }
  });

  if (!res.ok) {
    console.error(`HTTP error ${res.status}: ${await res.text()}`);
    process.exit(1);
  }

  const workflow = await res.json();
  const nodes = workflow.nodes || [];

  console.log(`\nWorkflow name: ${workflow.name}`);
  console.log(`Total nodes: ${nodes.length}`);
  console.log(`\n${'='.repeat(80)}`);

  for (const targetName of TARGET_NODES) {
    const node = nodes.find(n => n.name === targetName);
    if (!node) {
      console.log(`\n[NODE NOT FOUND]: "${targetName}"`);
      console.log('-'.repeat(80));
      continue;
    }

    console.log(`\n[NODE]: "${node.name}"`);
    console.log(`  Type:     ${node.type}`);
    console.log(`  Position: x=${node.position?.[0]}, y=${node.position?.[1]}`);
    console.log(`  ID:       ${node.id}`);
    console.log(`  Disabled: ${node.disabled || false}`);
    console.log(`\n  Parameters:`);
    console.log(JSON.stringify(node.parameters, null, 4));
    if (node.credentials) {
      console.log(`\n  Credentials:`);
      console.log(JSON.stringify(node.credentials, null, 4));
    }
    console.log('-'.repeat(80));
  }

  // Also list all node names for reference
  console.log('\n\nALL NODES IN WORKFLOW:');
  for (const node of nodes) {
    console.log(`  [${node.type.padEnd(50)}] "${node.name}" @ (${node.position?.[0]}, ${node.position?.[1]})`);
  }
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
