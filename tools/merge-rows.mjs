// Frissítés: a data/<forrás>.js sorainak összefésülése a nebih-export.js friss kimenetével
// ---------------------------------------------------------------
// Használat (Node 18+, függőség nélkül):
//   node tools/merge-rows.mjs data/<forrás>.js <importálás napja ÉÉÉÉ-HH-NN> <új sorok> [<új sorok> …]
//   Az új sorok fájlja a nebih-export.js vágólapra tett kimenete (vesszővel elválasztott sorok, szögletes zárójellel
//   vagy anélkül). Több fájl is megadható (pl. a Vérteserdőnél a Saját térkép és a PDF tervezett sorai).
//
// Az erdőrészletet a neve azonosítja:
//  - ami a forrásban továbbra is szerepel, annak a régi sorát a friss sor váltja fel (nincs duplikáció);
//  - ami új, az a friss sorok között van;
//  - ami kikerült a forrásból, az megmarad a legutóbb közzétett adataival, és az extra mezőjébe
//    „Lekerült a forrásból: ÉÉÉÉ-HH-NN” kerül (az importálás napja; ha már jelölt volt, a korábbi dátum marad).
//    A térkép ezeket halványítva, jelöléssel mutatja, és szűrővel elrejthetők;
//  - ha egy korábban lekerült részlet újra megjelenik, a friss sor jelölés nélkül váltja fel.
// A fájl többi mezőjét (kozzetett, importalva, megjegyzes, modleirasok) kézzel kell frissíteni.
// A kézzel vezetett állapotjelzéseket (data/allapotok.js) nem módosítja, de kiírja, ha egy megerősítetten elvégzett
// részlet most került le a forrásból (várható), vagy ha a forrás még közli (ha új munkát terveztek rá, át kell nézni).

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const GONE = 'Lekerült a forrásból';   // index.html: GONE
const [file, date, ...inputs] = process.argv.slice(2);
if (!file || !/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !inputs.length) {
  console.error('Használat: node tools/merge-rows.mjs data/<forrás>.js <ÉÉÉÉ-HH-NN> <új sorok fájlja> [...]');
  process.exit(2);
}

const text = readFileSync(file, 'utf8');
let src; vm.runInNewContext(text, { ERDO: { add: s => { src = s; } } });
const fresh = inputs.flatMap(f => { const t = readFileSync(f, 'utf8').trim(); return JSON.parse(t.startsWith('[[') || t === '[]' ? t : `[${t}]`); });

const norm = n => n.replace(/\s+/g, ' ').trim();
const freshNames = new Set(fresh.map(r => norm(r[0])));
const dupla = fresh.map(r => norm(r[0])).filter((n, i, a) => a.indexOf(n) !== i);
if (dupla.length) { console.error(`HIBA: ismétlődő erdőrészlet a friss sorok között: ${[...new Set(dupla)].join(', ')}`); process.exit(1); }

const oldByName = new Map(src.rows.map(r => [norm(r[0]), r]));
const stat = { uj: [], valtozott: [], valtozatlan: 0, visszajott: [], lekerult: [], korabbanLekerult: 0 };
for (const r of fresh) {
  const o = oldByName.get(norm(r[0]));
  if (!o) stat.uj.push(r[0]);
  else if (o[11] && GONE in o[11]) stat.visszajott.push(r[0]);
  else if (JSON.stringify(o) === JSON.stringify(r)) stat.valtozatlan++;
  else stat.valtozott.push(r[0]);
}
const kept = src.rows.filter(r => !freshNames.has(norm(r[0]))).map(r => {
  if (r[11] && GONE in r[11]) { stat.korabbanLekerult++; return r; }
  stat.lekerult.push(r[0]);
  return [...r.slice(0, 11), { ...(r[11] || {}), [GONE]: date }];
});
const rows = [...fresh, ...kept];

const start = text.indexOf('"rows": [');
const endM = text.match(/\]\s*\}\);\s*$/);
const end = endM ? endM.index : -1;
if (start < 0 || end < start) { console.error(`HIBA: nem találom a "rows" tömböt: ${file}`); process.exit(1); }
const nl = text.includes('\r\n') ? '\r\n' : '\n';   // a fájl saját sorvégeit tartja meg
writeFileSync(file, text.slice(0, start) + '"rows": [' + nl + rows.map(r => JSON.stringify(r)).join(',' + nl) + nl + text.slice(end));

console.log(`${file}: ${rows.length} sor (${fresh.length} a forrásban, ${kept.length} lekerült a forrásból)`);
console.log(`  új: ${stat.uj.length}, frissült: ${stat.valtozott.length}, változatlan: ${stat.valtozatlan}, újra megjelent: ${stat.visszajott.length}`);
console.log(`  most került le: ${stat.lekerult.length}${stat.lekerult.length ? ' – ' + stat.lekerult.join(', ') : ''}`);
if (stat.korabbanLekerult) console.log(`  korábban lekerült, jelölve marad: ${stat.korabbanLekerult}`);
if (stat.visszajott.length) console.log(`  újra megjelent: ${stat.visszajott.join(', ')}`);

// Megerősítetten elvégzett részletek a frissítés után
const statusFile = join(dirname(file), 'allapotok.js');
if (existsSync(statusFile)) {
  let jelzesek = [];
  vm.runInNewContext(readFileSync(statusFile, 'utf8'), { ERDO: { allapotok: a => { jelzesek = a; } } });
  const done = jelzesek.filter(j => j.forras === src.id && j.allapot === 'elvegzett');
  const hit = rows => done.filter(j => rows.some(r => norm(r[0]) === norm(j.reszlet) || (j.ret_id != null && r[9] === j.ret_id))).map(j => j.reszlet);
  const nowGone = hit(kept.filter(r => stat.lekerult.includes(r[0])));
  const stillListed = hit(fresh);
  if (nowGone.length) console.log(`  elvégzettként jelzett és most lekerült: ${nowGone.join(', ')}`);
  if (stillListed.length) console.log(`  elvégzettként jelzett, de a forrás még közli (ha új munkát terveztek rá, a jelzést át kell nézni): ${stillListed.join(', ')}`);
}
