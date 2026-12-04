// El barrido (scripts/meta-drive-sync.gs) vive en Apps Script, pero sus dos reglas delicadas se pueden probar
// aqui: que una metrica vacia de un tipo de resultado que no cuenta nada no tumbe el mes, y que la descarga de
// otro mes (hoja copiada) no pase por buena. Las dos fallaron en produccion: Noviembre 2026 salio en S/ 0.00 y
// Diciembre 2026 mostro las cifras de Octubre.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const CUENTA = '528149619736724';
const context = vm.createContext({
  console,
  PropertiesService: { getScriptProperties: () => ({ getProperty: key => (key === 'META_ACCOUNT_ID' ? CUENTA : null) }) },
});
vm.runInContext(fs.readFileSync(path.join(root, 'scripts/meta-drive-sync.gs'), 'utf8'), context);
vm.runInContext('this.probar = { nexusMonth_, rowsOfMonth_, OUTPUT_COLUMNS, SWEEP_VERSION };', context);
const { nexusMonth_, rowsOfMonth_, OUTPUT_COLUMNS } = context.probar;

const CABECERAS = ['level', 'day', 'id', 'name', 'campaign', 'adset', 'spend', 'impressions', 'clicks',
  'inline_link_clicks', 'leads', 'purchases', 'messages', 'purchase_value', 'reach', 'objective',
  'optimization_goal', 'result_type', 'results', 'landing_page_views', 'add_to_cart', 'checkouts', 'age',
  'gender', 'preview'];

// Una fila tal como la escribe Nexus: por nombre de columna, lo que no se diga va vacio.
function fila(valores) {
  return CABECERAS.map(columna => (columna in valores ? valores[columna] : ''));
}

function hoja(filas, mes = '2026-11', hasta = '2026-11-30') {
  const values = [['NEXUS_META_V1', '2026-12-04T06:00:02-05:00', CUENTA, 'PEN', mes, hasta], CABECERAS, ...filas];
  return { getSheetByName: nombre => (nombre === 'Nexus Meta' ? { getDataRange: () => ({ getValues: () => values }) } : null) };
}

const reserva = fila({ level: 'ad', day: '2026-11-20', id: '120249175577730145', name: 'Video 1',
  campaign: 'Reservas Web Almuerzos', adset: 'P. Caliente', spend: 66.68, impressions: 8738, inline_link_clicks: 87,
  reach: 5330, objective: 'OUTCOME_SALES', result_type: 'actions:offsite_conversion.fb_pixel_purchase',
  results: 1, messages: 15, purchases: 1, preview: 'https://fb.me/1XqcFP4b3L3giGY' });
// La campana de seguidores de IG: Meta no cuenta «results» para las visitas al perfil y Nexus deja la celda vacia.
// Ademas es anterior a los «OUTCOME_*», asi que su objetivo llega como el heredado LINK_CLICKS.
const perfil = fila({ level: 'ad', day: '2026-11-25', id: '120249593288000145', name: 'Seguidores',
  campaign: 'Tráfico al perfil IG - Seguidores | Nov 2026', adset: 'Lima', spend: 14.9, impressions: 1500,
  inline_link_clicks: 20, reach: 1200, objective: 'LINK_CLICKS', result_type: 'profile_visit_view',
  preview: 'ver en Meta' });

// 1. Antes, esa sola fila lanzaba «Métrica Nexus no disponible: results.» y se perdian los 30 dias del mes.
const mes = nexusMonth_(hoja([reserva, perfil]), '2026-11');
assert.equal(mes.rows.length, 2);
assert.equal(mes.source, 'nexus');
const columna = nombre => OUTPUT_COLUMNS.indexOf(nombre);
assert.equal(mes.rows[1][columna('results')], 0);
assert.equal(mes.rows[1][columna('messages')], 0);
assert.equal(mes.rows[1][columna('spend')], 14.9);
assert.equal(mes.rows[1][columna('resultType')], 'Visitas al perfil');
assert.equal(mes.rows[0][columna('results')], 1);

// 1b. El objetivo heredado se traduce (si no, el tablero arma un cuadro llamado «LINK_CLICKS») y el enlace de
// vista previa viaja hasta el modulo Anuncios; lo que no sea una URL no pasa.
assert.equal(mes.rows[1][columna('objective')], 'Tráfico');
assert.equal(mes.rows[0][columna('objective')], 'Ventas');
assert.equal(mes.rows[0][columna('preview')], 'https://fb.me/1XqcFP4b3L3giGY');
assert.equal(mes.rows[1][columna('preview')], '');

// 2. El gasto, las impresiones y el alcance siguen siendo obligatorios: en cero se leerian como una caida real.
for (const vacia of ['spend', 'impressions', 'reach']) {
  const rota = fila({ ...Object.fromEntries(CABECERAS.map((c, i) => [c, perfil[i]])), [vacia]: '' });
  assert.throws(() => nexusMonth_(hoja([rota]), '2026-11'), /Métrica Nexus no disponible/, `${vacia} vacio`);
}
// Y un numero negativo o un texto tampoco pasan.
for (const valor of [-3, 'n/d']) {
  const rota = fila({ ...Object.fromEntries(CABECERAS.map((c, i) => [c, reserva[i]])), results: valor });
  assert.throws(() => nexusMonth_(hoja([rota]), '2026-11'), /Métrica Nexus no disponible/, String(valor));
}

// 3. La descarga de Meta tiene que ser del mes del archivo: la hoja de Diciembre copiada de Octubre no vale.
const dia = columna('day');
const descarga = dias => dias.map(d => OUTPUT_COLUMNS.map(campo => (campo === 'day' ? d : 0)));
assert.throws(() => rowsOfMonth_(descarga(['2026-10-01', '2026-10-31']), '2026-12'), /hoja copiada de otro mes/);
const limpias = rowsOfMonth_(descarga(['2026-10-31', '2026-12-01', '2026-12-02']), '2026-12');
assert.deepEqual(limpias.map(f => f[dia]), ['2026-12-01', '2026-12-02']);

console.log('OK: metrica vacia que no cuenta, metricas obligatorias, descarga de otro mes');
