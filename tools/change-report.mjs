// Változáslista: a data/*.js két változatának összevetése erdőrészletenként, markdownban
// ---------------------------------------------------------------
// Használat (Node 18+, függőség nélkül, a repó gyökeréből):
//   node tools/change-report.mjs <régi git-revízió> [<új git-revízió>] > docs/frissitesek/<ÉÉÉÉ-HH-NN>.md
//   Ha az új revízió hiányzik, a munkakönyvtár data/*.js fájljait veszi.
//   Pl. frissítés után, commit előtt: node tools/change-report.mjs HEAD > docs/frissitesek/2026-12-09.md
//
// Erdőgazdaságonként három táblázat: új, frissült (mezőnként a régi és az új érték), a forrásból lekerült részletek.
// Az erdőrészletet a neve azonosítja (mint a merge-rows.mjs-ben). Nem számít változásnak, ha a forrás
// fahasználat-elnevezésében csak a kis- és nagybetűk térnek el.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const [oldRev, newRev] = process.argv.slice(2);
if (!oldRev) { console.error('Használat: node tools/change-report.mjs <régi revízió> [<új revízió>]'); process.exit(2); }

const GONE = 'Lekerült a forrásból', SRCNAME = 'Fahasználat a forrás szerint';
const read = (rev, f) => rev ? execFileSync('git', ['show', `${rev}:${f}`], { encoding: 'utf8', maxBuffer: 256 << 20 }) : readFileSync(f, 'utf8');
const files = rev => (rev ? execFileSync('git', ['ls-tree', '--name-only', rev, 'data/'], { encoding: 'utf8' }) : execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'data/'], { encoding: 'utf8' }))
  .split('\n').filter(f => /^data\/[^/]+\.js$/.test(f));
const load = (rev, f) => { let s; vm.runInNewContext(read(rev, f), { ERDO: { add: x => { s = x; } } }); return s; };

const decode = s => { const pts = []; let i = 0, lat = 0, lng = 0;
  while (i < s.length) { const v = [0, 0];
    for (let j = 0; j < 2; j++) { let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); v[j] = (r & 1) ? ~(r >> 1) : (r >> 1); }
    lat += v[0]; lng += v[1]; pts.push([lat / 1e5, lng / 1e5]); }
  return pts; };
// a határvonal területe (ha), közelítő síkvetülettel – csak a változás érzékeltetésére
const geoHa = g => g ? g.reduce((sum, poly) => sum + poly.map(decode).reduce((a, ring, k) => {
  const k0 = Math.cos(ring[0][0] * Math.PI / 180), M = 111320; let s = 0;
  for (let i = 0; i < ring.length - 1; i++) s += (ring[i][1] * k0 * M) * (ring[i + 1][0] * M) - (ring[i + 1][1] * k0 * M) * (ring[i][0] * M);
  return a + (k ? -1 : 1) * Math.abs(s / 2) / 1e4; }, 0), 0) : null;

const num = v => v == null ? '–' : v.toLocaleString('hu-HU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dt = s => s ? s.replace(/-/g, '. ') + '.' : '–';
const md = s => String(s ?? '–').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const FIELDS = [[1, 'Fahasználati mód (kód)'], [2, 'Várható befejezés', dt], [3, 'Erdőtervezési körzet'], [4, 'Terület (NÉBIH, ha)', num],
  [5, 'Tulajdon'], [6, 'Rendeltetés'], [7, 'Natura 2000'], [8, 'Védettség'], [9, 'NÉBIH RET_ID']];
const sameName = (a, b) => (a ?? '').toLowerCase() === (b ?? '').toLowerCase();
const extras = r => { const x = { ...(r[11] || {}) }; delete x[GONE]; return x; };
const mode = r => r[1] + (r[11] && r[11][SRCNAME] ? ` („${r[11][SRCNAME]}”)` : '');
const extraText = r => Object.entries(extras(r)).filter(([k]) => k !== SRCNAME).map(([k, v]) => `${k}: ${v}`).join('; ') || '–';

const diff = (o, r) => {
  const d = [];
  for (const [i, l, f = v => v] of FIELDS) if (o[i] !== r[i]) d.push([l, f(o[i]), f(r[i])]);
  const ox = extras(o), nx = extras(r);
  for (const k of new Set([...Object.keys(ox), ...Object.keys(nx)])) {
    if (k === SRCNAME ? sameName(ox[k], nx[k]) : ox[k] === nx[k]) continue;
    d.push([k, ox[k] ?? '–', nx[k] ?? '–']);
  }
  if (JSON.stringify(o[10]) !== JSON.stringify(r[10])) d.push(['Részlethatár', `${num(geoHa(o[10]))} ha (a határvonal szerint)`, `${num(geoHa(r[10]))} ha (a határvonal szerint)`]);
  return d;
};

const oldFiles = new Set(files(oldRev)), newFiles = files(newRev);
const label = rev => rev ? execFileSync('git', ['log', '-1', '--format=%h (%cs, %s)', rev], { encoding: 'utf8' }).trim() : 'munkakönyvtár';
let out = `# Változások erdőrészletenként\n\nÖsszevetve: ${md(label(oldRev))} → ${md(label(newRev))}, a \`tools/change-report.mjs\` szerint. ` +
  'Az erdőrészletet a neve azonosítja. Nem számít változásnak, ha a forrás fahasználat-elnevezésében csak a kis- és nagybetűk térnek el. ' +
  'A „Fahasználat a forrás szerint” mező csak akkor van kitöltve, ha a forrás a hivatalostól eltérő elnevezést használ (ott a „–” a hivatalos nevet jelenti). ' +
  'A „Lekerült a forrásból” részletek a térképen jelölve maradnak, a legutóbb közzétett adataikkal.\n';
const summary = [];
for (const f of newFiles) {
  const B = load(newRev, f), A = oldFiles.has(f) ? load(oldRev, f) : { rows: [] };
  const oldBy = new Map(A.rows.map(r => [r[0], r]));
  const uj = [], frissult = [], lekerult = [];
  for (const r of B.rows) {
    const o = oldBy.get(r[0]), gone = !!(r[11] && r[11][GONE]), wasGone = !!(o && o[11] && o[11][GONE]);
    if (!o) uj.push(r);
    else if (gone && !wasGone) lekerult.push(r);
    else { const d = diff(o, r); if (wasGone && !gone) d.unshift(['Újra a forrásban', 'lekerült: ' + dt(o[11][GONE]), 'igen']); if (d.length) frissult.push([r, d]); }
  }
  const sort = (a, b) => a.localeCompare(b, 'hu', { numeric: true });
  uj.sort((a, b) => sort(a[0], b[0])); lekerult.sort((a, b) => sort(a[0], b[0])); frissult.sort((a, b) => sort(a[0][0], b[0][0]));
  summary.push(`| ${B.nev} | ${B.rows.filter(r => !(r[11] && r[11][GONE])).length} | ${uj.length} | ${frissult.length} | ${lekerult.length} |`);
  out += `\n## ${B.nev}\n\nKözzétéve: ${dt(A.kozzetett)} → ${dt(B.kozzetett)}; importálva: ${dt(A.importalva)} → ${dt(B.importalva)}\n\n` +
    `Új: ${uj.length}, frissült: ${frissult.length}, lekerült a forrásból: ${lekerult.length}.\n`;
  out += `\n### Új részletek (${uj.length})\n\n`;
  out += uj.length ? '| Erdőrészlet | Fahasználati mód (a forrás elnevezése) | Várható befejezés | Terület (NÉBIH, ha) | Védettség | Natura 2000 | A forrás további adatai |\n|---|---|---|---|---|---|---|\n' +
    uj.map(r => `| ${md(r[0])} | ${md(mode(r))} | ${dt(r[2])} | ${num(r[4])} | ${md(r[8])} | ${md(r[7])} | ${md(extraText(r))} |`).join('\n') + '\n' : 'Nincs.\n';
  out += `\n### Frissült részletek (${frissult.length})\n\nMinden megváltozott mező külön sorban.\n\n`;
  out += frissult.length ? '| Erdőrészlet | Mező | Korábban | Most |\n|---|---|---|---|\n' +
    frissult.flatMap(([r, d]) => d.map(([l, a, b], i) => `| ${i ? '' : md(r[0])} | ${md(l)} | ${md(a)} | ${md(b)} |`)).join('\n') + '\n' : 'Nincs.\n';
  out += `\n### A forrásból lekerült részletek (${lekerult.length})\n\nA legutóbb közzétett adataikkal.\n\n`;
  out += lekerult.length ? '| Erdőrészlet | Fahasználati mód (a forrás elnevezése) | Várható befejezés | Terület (NÉBIH, ha) | A forrás további adatai |\n|---|---|---|---|---|\n' +
    lekerult.map(r => `| ${md(r[0])} | ${md(mode(r))} | ${dt(r[2])} | ${num(r[4])} | ${md(extraText(r))} |`).join('\n') + '\n' : 'Nincs.\n';
}
out = out.replace('\n', '\n\n| Erdőgazdaság | Most a forrásban | Új | Frissült | Lekerült |\n|---|---|---|---|---|\n' + summary.join('\n') + '\n');
process.stdout.write(out);
