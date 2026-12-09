// PDF-táblázat (BP Erdő, Vérteserdő) → fakitermelési sorok a nebih-export.js ROWS-ához
// ---------------------------------------------------------------
// Néhány erdőgazdaság a tervezett munkáit PDF-táblázatban teszi közzé. Ez a szkript a táblázat sorait
// ugyanolyan JSON-sorokká alakítja, mint a mymaps-kml-export.js és a powerbi-export.js (g: null, vagyis
// a részlethatárt a NÉBIH adja).
//
// Használat (Node 18+, függőség nélkül):
//   node tools/pdf-table-export.mjs <preset> <PDF-fájl vagy pdftotext-kimenet> [kimenet.json]
//   preset: bp-erdo | verteserdo
//  1. Töltsd le a PDF-et (a link a data/<forrás>.js „pdf” mezőjében van).
//  2. Futtasd a szkriptet. A PDF szövegét az Xpdf 4-es pdftotext „-table” módja olvassa ki, mert az a többsoros
//     cellákat is a helyükön tartja (a Poppler pdftotext-jében nincs ilyen mód, a „-layout” elcsúsztatja a sorokat).
//     A Git for Windows tartalmazza (mingw64/bin/pdftotext.exe), máshol: https://www.xpdfreader.com/download.html
//     Ha a pdftotext nincs a PATH-on, előre is kiolvashatod: pdftotext -enc UTF-8 -table forras.pdf forras.txt
//  3. A kimenetet (alapból a képernyőre, vagy a megadott fájlba) add meg ROWS-ként a nebih-export.js-ben.
// A szkript minden sort ellenőriz: ha egy sort nem tud értelmezni, vagy ismeretlen fahasználati módot talál,
// hibával leáll, így a formátum változása nem marad észrevétlen.

import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

// Erdőrészlet-név: „Település tag részlet”, a részlet lehet több betű és alrészlet is (pl. „Buják 59 ÚT 1”, „Győr 564 CE 2”)
const NEV = String.raw`\S.*?\d+\s*[A-ZÁÉÍÓÖŐÚÜŰ]+(?:\s*\d+)?`;
const SZAM = String.raw`\d+(?:,\d+)?`;
const ha = v => Number(v.replace(',', '.')).toLocaleString('hu-HU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ha';

const PRESETS = {
  'bp-erdo': {
    // Erdőrészlet | Terület (ha) | Érintett terület (ha) | Fahasználat módja | Védettségi kategória | NATURA 2000 hálózat része
    sor: new RegExp(String.raw`^(?<nev>${NEV})\s{2,}(?<terulet>${SZAM})\s{2,}(?:(?<erintett>${SZAM})\s{2,})?(?<mod>[^\d\s].*?)\s{2,}(?<vedett>(?:NEM\s+|FOKOZOTTAN\s+)?VÉDETT)\s{2,}(?<natura>IGEN|NEM)$`),
    fejlec: [/^Erdőrészlet\s+Terület/],
    folytatas: 'mod',                                   // a hosszú fahasználati mód a következő sorban folytatódik
    // a hivatalos névvel (Tisztítás, Tarvágás, Felújító vágás végvágása stb.) egyezőket nem kell felsorolni;
    // indoklás: docs/fahasznalati-modok.md, „Leképezés”
    codes: { 'Növekedésfokozó gyérítés': 'NFGY', 'Egészségügyi termelés': 'EÜ', 'Készletgondozó használat (szálalás)': 'KGH',
             'Korábbi fakitermelés faanyagának felkészítése': 'FFK' },
    szuro: null,
    extra: r => r.erintett ? { 'Érintett terület (forrás)': ha(r.erintett) } : null
  },
  verteserdo: {
    // Erdőrészlet neve | Használati mód | Státusz | Várható befejezés | Teljes terület (ha) | Érintett terület (ha) | Natura 2000 | Védettségi fok
    sor: new RegExp(String.raw`^(?<nev>${NEV})\s{2,}(?<mod>[^\d\s].*?)\s{2,}(?<statusz>[A-ZÁÉÍÓÖŐÚÜŰ]{3,})\s+(?:(?<befejezes>\d{4}\.\d{2}\.\d{2})\s+)?(?<terulet>${SZAM})\s+(?<erintett>${SZAM})\s+(?<natura>IGEN|NEM)\s+(?<vedett>(?:Nem védett|Védett|Fokozottan védett))$`),
    fejlec: [/^Erdőrészlet neve,/, /^Helység \/ tag/, /^Teljes\s+Érintett\s+Natura$/, /^része$/],
    folytatas: null,
    codes: { 'Egészségügyi termelés': 'EÜ', 'Bontóvágás': 'BIZ-BONT' },
    // A folyamatban lévő munkák a Google Saját térképen is fent vannak, saját határvonallal (mymaps-kml-export.js);
    // a PDF-ből csak a még el nem kezdett („TERV”) sorok kellenek.
    szuro: r => r.statusz === 'TERV',
    extra: r => ({ 'Státusz': r.statusz.charAt(0) + r.statusz.slice(1).toLowerCase(), 'Érintett terület (forrás)': ha(r.erintett) })
  }
};

// Hivatalos (NÉBIH) fakitermelési és haszonvételi kódok → név; a térkép MODES kulcsai (docs/fahasznalati-modok.md)
const OFFICIAL = { TI: 'Tisztítás', TKGY: 'Törzskiválasztó gyérítés', NFGY: 'Növedékfokozó gyérítés', HGY: 'Haszonvételi gyérítés',
  'EÜ': 'Egészségügyi fakitermelés', ET: 'Egyéb termelés', KGH: 'Készletgondozó használat', SZV: 'Szálalóvágás',
  FVB: 'Felújító vágás bontó vágása', FVV: 'Felújító vágás végvágása', TRV: 'Tarvágás',
  'VÁT': 'Erdőfelújítás érdekében végzett vágástakarítás', 'ÁP': 'Erdősítés érdekében végzett ápolás',
  'BEFÁP': 'Befejezett ápolás során végzett ápolóvágás', FFK: 'Faanyag felkészítése', 'FGÁ': 'Fekvő gally gyűjtése, nyesés',
  CSK: 'Cserje kitermelése', TK: 'Tuskó termelése' };
const EXTRA_KEYS = ['BIZ-BONT', 'BIZ-SZA'];   // bizonytalan besorolás: a térképen használt, nem hatósági kulcsok
// forrás saját elnevezése → kód: előbb a codes tábla, aztán maga a kód, aztán a hivatalos név (kis/nagybetű nem számít)
const toCode = (v, codes) => { if (!v) return v; const s = v.trim().replace(/\s+/g, ' '), l = s.toLowerCase();
  for (const [k, c] of Object.entries(codes)) if (k.toLowerCase() === l) return c;
  if (OFFICIAL[s.toUpperCase()] || EXTRA_KEYS.includes(s.toUpperCase())) return s.toUpperCase();
  return Object.keys(OFFICIAL).find(k => OFFICIAL[k].toLowerCase() === l) || s; };
const isKnown = c => !!OFFICIAL[c] || EXTRA_KEYS.includes(c);
// ha a forrás elnevezése eltér a hivatalos kódtól és névtől, a felugró ablakban is megjelenik („Fahasználat a forrás szerint”)
const sourceName = (v, code) => { if (!v) return null; const s = v.trim().replace(/\s+/g, ' ');
  return s.toUpperCase() === code || (OFFICIAL[code] || '').toLowerCase() === s.toLowerCase() ? null : s; };
const withSource = (x, v, code) => { const s = sourceName(v, code); return s ? { 'Fahasználat a forrás szerint': s, ...(x || {}) } : x; };

const [presetName, input, output] = process.argv.slice(2);
const P = PRESETS[presetName];
if (!P || !input) {
  console.error(`Használat: node tools/pdf-table-export.mjs <${Object.keys(PRESETS).join(' | ')}> <PDF vagy pdftotext-kimenet> [kimenet.json]`);
  process.exit(2);
}
let text;
if (/\.pdf$/i.test(input)) {
  try { text = execFileSync('pdftotext', ['-enc', 'UTF-8', '-table', input, '-'], { encoding: 'utf8', maxBuffer: 64 << 20 }); }
  catch (e) { console.error(`A pdftotext futtatása nem sikerült (${e.message.split('\n')[0]}). Xpdf 4-es pdftotext kell a PATH-on, l. a fájl elején.`); process.exit(2); }
} else text = readFileSync(input, 'utf8');

const sorok = [], hibak = [];
for (const raw of text.split(/\r?\n|\f/)) {
  const l = raw.replace(/\s+$/, '');
  if (!l.trim() || P.fejlec.some(re => re.test(l.trim()))) continue;
  if (/^\s/.test(l)) {   // előző sor folytatása (többsoros cella)
    const elozo = sorok[sorok.length - 1];
    if (P.folytatas && elozo && !/\s{2,}/.test(l.trim())) elozo[P.folytatas] += ' ' + l.trim();
    else hibak.push(`nem várt folytatósor: „${l.trim()}”`);
    continue;
  }
  const m = l.match(P.sor);
  if (!m) { hibak.push(`nem értelmezhető sor: „${l}”`); continue; }
  sorok.push(Object.fromEntries(Object.entries(m.groups).map(([k, v]) => [k, v == null ? null : v.replace(/\s+/g, ' ').trim()])));
}

const rows = sorok.filter(r => !P.szuro || P.szuro(r)).map(r => {
  const haszn = toCode(r.mod, P.codes);
  return { nev: r.nev, haszn, befejezes: r.befejezes ? r.befejezes.replace(/\./g, '-') : null, g: null, x: withSource(P.extra(r), r.mod, haszn) };
});
const ismeretlen = [...new Set(rows.map(r => r.haszn).filter(h => !isKnown(h)))];
const nevek = rows.map(r => r.nev), dupla = nevek.filter((n, i) => nevek.indexOf(n) !== i);
if (ismeretlen.length) hibak.push(`ismeretlen fahasználati mód (a preset codes táblájában kell a hivatalos kódra fordítani): ${ismeretlen.join(', ')}`);
if (dupla.length) hibak.push(`ismétlődő erdőrészlet: ${[...new Set(dupla)].join(', ')}`);
if (!rows.length) hibak.push('egyetlen sort sem találtam');
if (hibak.length) { hibak.forEach(h => console.error('HIBA: ' + h)); process.exit(1); }

const json = JSON.stringify(rows);
if (output) writeFileSync(output, json); else console.log(json);
const db = {}; for (const r of rows) db[r.haszn] = (db[r.haszn] || 0) + 1;
console.error(`${sorok.length} sor a táblázatban, ${rows.length} sor a kimeneten${P.szuro ? ' (szűrve)' : ''}. Módonként: ${JSON.stringify(db)}`);
