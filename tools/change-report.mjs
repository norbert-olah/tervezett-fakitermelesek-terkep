// Változáslista: mi változott a korábban is szereplő erdőrészleteknél, és mi került le a forrásból
// ---------------------------------------------------------------
// Használat (Node 18+, függőség nélkül, a repó gyökeréből):
//   node tools/change-report.mjs <régi git-revízió> [<új git-revízió>] > docs/frissitesek/<ÉÉÉÉ-HH-NN>.md
//   Ha az új revízió hiányzik, a munkakönyvtár data/*.js fájljait veszi.
//   Pl. frissítés után, commit előtt: node tools/change-report.mjs HEAD > docs/frissitesek/2026-12-09.md
//
// Erdőgazdaságonként egy táblázat, mindegyik azonos oszlopokkal: erdőrészlet, mi változott, korábban, most.
// Az erdőrészletet a neve azonosítja (mint a merge-rows.mjs-ben). Kimarad, ami a térképről is kiderül vagy nem változás:
// - az új részletek;
// - az az adat, amelyet a forrás most közöl először (korábban nem volt értéke);
// - a fahasználat elnevezése, ha a hivatalos kód nem változott (pl. csak kis/nagybetű, vagy kód helyett teljes név).
// Benne van viszont a kézzel vezetett állapotjelzések (data/allapotok.js) változása is, „Állapot” sorként.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const [oldRev, newRev] = process.argv.slice(2);
if (!oldRev) { console.error('Használat: node tools/change-report.mjs <régi revízió> [<új revízió>]'); process.exit(2); }

const GONE = 'Lekerült a forrásból', SRCNAME = 'Fahasználat a forrás szerint';
const read = (rev, f) => rev ? execFileSync('git', ['show', `${rev}:${f}`], { encoding: 'utf8', maxBuffer: 256 << 20 }) : readFileSync(f, 'utf8');
const STATUS_FILE = 'data/allapotok.js', FV_FILE = 'data/fokozottan-vedett.js';
const files = rev => (rev ? execFileSync('git', ['ls-tree', '--name-only', rev, 'data/'], { encoding: 'utf8' }) : execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'data/'], { encoding: 'utf8' }))
  .split('\n').filter(f => /^data\/[^/]+\.js$/.test(f) && f !== STATUS_FILE && f !== FV_FILE);
const load = (rev, f) => { let s; vm.runInNewContext(read(rev, f), { ERDO: { add: x => { s = x; } } }); return s; };
// kézzel vezetett állapotjelzések (data/allapotok.js); a régi revízióban még hiányozhat
const loadStatus = rev => { let a = [], t;
  try { t = rev ? execFileSync('git', ['show', `${rev}:${STATUS_FILE}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) : readFileSync(STATUS_FILE, 'utf8'); }
  catch { return a; }   // ebben a revízióban még nincs ilyen fájl
  vm.runInNewContext(t, { ERDO: { allapotok: x => { a = x; } } }); return a; };
const normName = n => String(n).replace(/\s+/g, ' ').trim();
const statusOf = (list, srcId, r) => list.find(j => j.forras === srcId && (normName(j.reszlet) === normName(r[0]) || (j.ret_id != null && j.ret_id === r[9])));
const statusTxt = j => j ? `elvégezve${j.mikor ? ' (' + dt(j.mikor) + ')' : ''}` : null;
// a hivatalos nevek az index.html MODES tömbjéből
const OFFICIAL = Object.fromEntries([...read(newRev, 'index.html').matchAll(/\{k:'([^']+)', g:'[^']*', n:'([^']+)'/g)].map(m => [m[1], m[2]]));

const decode = s => { const pts = []; let i = 0, lat = 0, lng = 0;
  while (i < s.length) { const v = [0, 0];
    for (let j = 0; j < 2; j++) { let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); v[j] = (r & 1) ? ~(r >> 1) : (r >> 1); }
    lat += v[0]; lng += v[1]; pts.push([lat / 1e5, lng / 1e5]); }
  return pts; };
// a határvonal területe (ha), közelítő síkvetülettel – csak a változás érzékeltetésére
const geoHa = g => g.reduce((sum, poly) => sum + poly.map(decode).reduce((a, ring, k) => {
  const k0 = Math.cos(ring[0][0] * Math.PI / 180), M = 111320; let s = 0;
  for (let i = 0; i < ring.length - 1; i++) s += (ring[i][1] * k0 * M) * (ring[i + 1][0] * M) - (ring[i + 1][1] * k0 * M) * (ring[i][0] * M);
  return a + (k ? -1 : 1) * Math.abs(s / 2) / 1e4; }, 0), 0);

const ha = v => v.toLocaleString('hu-HU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ha';
const dt = s => s.replace(/-/g, '. ') + '.';
const md = s => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
const cap = s => s[0].toUpperCase() + s.slice(1);
const empty = v => v == null || v === '';
const mode = r => `${cap((r[11] && r[11][SRCNAME]) || OFFICIAL[r[1]] || r[1])} (${r[1]})`;
const FIELDS = [[2, 'Várható befejezés', dt], [3, 'Erdőtervezési körzet'], [4, 'Terület (NÉBIH)', ha], [5, 'Tulajdon'], [6, 'Rendeltetés'],
  [7, 'Natura 2000'], [8, 'Védettség'], [9, 'NÉBIH-azonosító (RET_ID)']];
const extras = r => { const x = { ...(r[11] || {}) }; delete x[GONE]; delete x[SRCNAME]; return x; };

// a korábban is szereplő részlet változásai: [mi, korábban, most]
const changes = (o, r) => {
  const d = [];
  if (o[1] !== r[1]) d.push(['Fahasználati mód', mode(o), mode(r)]);
  for (const [i, l, f = v => v] of FIELDS) if (!empty(o[i]) && o[i] !== r[i]) d.push([l, f(o[i]), empty(r[i]) ? 'nincs megadva' : f(r[i])]);
  const ox = extras(o), nx = extras(r);
  for (const k of Object.keys(ox)) if (!empty(ox[k]) && ox[k] !== nx[k]) d.push([k, ox[k], empty(nx[k]) ? 'nincs megadva' : nx[k]]);
  if (o[10] && r[10] && JSON.stringify(o[10]) !== JSON.stringify(r[10])) d.push(['Részlethatár (a rajz szerinti terület)', ha(geoHa(o[10])), ha(geoHa(r[10]))]);
  return d;
};
const before = o => [mode(o), o[2] ? 'várható befejezés: ' + dt(o[2]) : null, ...Object.entries(extras(o)).map(([k, v]) => `${k}: ${v}`)].filter(Boolean).join('; ');

const oldFiles = new Set(files(oldRev));
const oldStatus = loadStatus(oldRev), newStatus = loadStatus(newRev);
const label = rev => rev ? execFileSync('git', ['log', '-1', '--format=%h (%cs)', rev], { encoding: 'utf8' }).trim() : 'munkakönyvtár';
const summary = [];
let body = '';
for (const f of files(newRev)) {
  if (!oldFiles.has(f)) continue;
  const A = load(oldRev, f), B = load(newRev, f);
  const isGone = r => !!(r && r[11] && r[11][GONE]);
  const newBy = new Map(B.rows.map(r => [r[0], r]));
  const rows = [];
  let changed = 0, gone = 0, back = 0, done = 0;
  for (const o of A.rows) {
    const r = newBy.get(o[0]);
    if (!r) throw new Error(`${f}: „${o[0]}” eltűnt az adatfájlból (a merge-rows.mjs megtartja a lekerülteket)`);
    const sa = statusTxt(statusOf(oldStatus, A.id, o)), sb = statusTxt(statusOf(newStatus, B.id, r));
    if (sa !== sb) { if (sb) done++; rows.push([o[0], 'Állapot (megerősített jelzés)', sa || 'nincs jelzés', sb || 'nincs jelzés']); }
    if (isGone(o) && isGone(r)) continue;
    if (!isGone(o) && isGone(r)) { gone++; rows.push([o[0], 'Lekerült a forrásból', before(o), 'nem szerepel a forrásban']); continue; }
    const d = changes(o, r);
    if (isGone(o)) { back++; d.unshift(['Újra szerepel a forrásban', 'lekerült (' + dt(o[11][GONE]) + ')', 'szerepel']); }
    else if (d.length) changed++;
    for (const [mi, a, b] of d) rows.push([o[0], mi, a, b]);
  }
  rows.sort((a, b) => a[0].localeCompare(b[0], 'hu', { numeric: true }));
  summary.push(`| ${B.nev} | ${changed}${back ? ` (és ${back} újra szerepel)` : ''} | ${gone} | ${done} |`);
  body += `\n## ${B.nev}\n\nKorábbi adat: ${A.kozzetett ? 'közzétéve ' + dt(A.kozzetett) + ', ' : ''}importálva ${dt(A.importalva)} ` +
    `– új adat: ${B.kozzetett ? 'közzétéve ' + dt(B.kozzetett) + ', ' : ''}importálva ${dt(B.importalva)}\n\n`;
  body += rows.length ? '| Erdőrészlet | Mi változott | Korábban | Most |\n|---|---|---|---|\n' + rows.map(c => `| ${c.map(md).join(' | ')} |`).join('\n') + '\n' : 'Nincs változás.\n';
}
process.stdout.write(`# Változások a korábban is szereplő erdőrészleteknél\n\n` +
  `Összevetve: ${label(oldRev)} → ${label(newRev)}, a \`tools/change-report.mjs\` szerint.\n\n` +
  'Erdőgazdaságonként egy táblázat. Benne van minden erdőrészlet, amely a korábbi adatokban már szerepelt, és most másképp szerepel, ' +
  'valamint az is, amely a forrás új változatában már nem szerepel. Egy sor egy megváltozott adat; ha egy részletnél több adat változott, több sora van.\n\n' +
  'Nincs benne: az új erdőrészletek (ezek a térképen láthatók); az olyan adat, amelyet a forrás most közöl először ' +
  '(pl. az érintett terület, ahol korábban nem volt megadva); és a fahasználat elnevezésének eltérése, ha a fahasználati mód nem változott ' +
  '(pl. csak kis/nagybetű, vagy rövidítés helyett teljes név).\n\n' +
  'Az „Állapot” sorok a kézzel vezetett, megerősített jelzések (`data/allapotok.js`) változásai: ezek nem a forrásból származnak.\n\n' +
  '| Erdőgazdaság | Változott részlet | Lekerült a forrásból | Elvégzettnek jelölve |\n|---|---|---|---|\n' + summary.join('\n') + '\n' + body);
