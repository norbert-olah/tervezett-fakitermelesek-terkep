// Adatellenőrzés: a data/*.js fájlok szerkezete, geometriája és a README importálási naplója.
// Futtatás: node tools/ci/validate-data.mjs   (függőség nélkül, Node 18+)
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';

const errors = [], warnings = [];
const err = m => errors.push(m), warn = m => warnings.push(m);

const html = readFileSync('index.html', 'utf8');
const readme = readFileSync('README.md', 'utf8');

// 1. index.html ↔ data/ mappa
// 0. csak saját (repóbeli) scriptek, stílusok és betűtípusok: külső szolgáltatónak ne menjen ki a látogató IP-címe
for (const [, tag, url] of html.matchAll(/<(script|link)\b[^>]*?\b(?:src|href)="(https?:\/\/[^"]+)"/g))
  err(`index.html: külső ${tag === 'script' ? 'script' : 'stílus/erőforrás'} (${url}) – tedd a vendor/ mappába`);
for (const [, url] of html.matchAll(/url\(\s*["']?(https?:\/\/[^"')]+)/g)) err(`index.html: külső CSS-erőforrás (${url})`);

const STATUS_FILE = 'data/allapotok.js';          // kézzel vezetett állapotjelzések, nem forrásfájl
const FV_FILE = 'data/fokozottan-vedett.js';      // országos fokozottan védett réteg: csak bekapcsoláskor töltődik be
const referencedAll = [...html.matchAll(/<script src="(data\/[^"]+\.js)"><\/script>/g)].map(m => m[1]);
const onDisk = readdirSync('data').filter(f => f.endsWith('.js')).map(f => 'data/' + f);
for (const f of onDisk) if (f !== FV_FILE && !referencedAll.includes(f)) err(`${f} nincs betöltve az index.html-ben`);
if (onDisk.includes(FV_FILE)) {
  if (referencedAll.includes(FV_FILE)) err(`${FV_FILE}: ne fix <script>-ként töltsd be, csak a réteg bekapcsolásakor`);
  if (!html.includes(`'${FV_FILE}'`)) err(`${FV_FILE} nincs hivatkozva az index.html-ben`);
}
for (const f of referencedAll) if (!onDisk.includes(f)) err(`az index.html olyan fájlt tölt be, ami nincs meg: ${f}`);
if (referencedAll.includes(STATUS_FILE) && referencedAll.indexOf(STATUS_FILE) !== referencedAll.length - 1)
  err(`index.html: a ${STATUS_FILE} a forrásfájlok után töltődjön be`);
const referenced = referencedAll.filter(f => f !== STATUS_FILE);

// 2. ismert fahasználati módok (hivatalos kódok) az index.html MODES tömbjéből
const groups = new Set([...html.matchAll(/^ \{k:'([^']+)', n:'[^']+',(?: s:'[^']+',)? d:'/gm)].map(m => m[1]));
if (!groups.size) err('nem találom a GROUPS tömböt az index.html-ben');
const modeDefs = [...html.matchAll(/\{k:'([^']+)', g:'([^']+)', n:'[^']+', c:'#[0-9a-f]{6}'(?:, lc:'#[0-9a-f]{6}')?, d:'/g)];
const modes = new Set(modeDefs.map(m => m[1]));
if (!modes.size) err('nem találom a MODES tömböt az index.html-ben');
if (modes.size !== modeDefs.length) err('MODES: ismétlődő kulcs');
for (const [, k, g] of modeDefs) {
  if (!groups.has(g)) err(`MODES: ismeretlen csoport: ${k} → ${g}`);
  if ((g === 'biz') !== k.startsWith('BIZ-')) err(`MODES: BIZ- kulcs csak és kizárólag a „biz” (bizonytalan besorolás) csoportban lehet: ${k}`);
}

// 3. adatfájlok betöltése ugyanúgy, ahogy a böngésző teszi
const ERDO = { sources: [], add(s) { this.sources.push(s); } };
const ctx = vm.createContext({ ERDO });
for (const f of referenced.filter(f => onDisk.includes(f))) {
  const before = ERDO.sources.length;
  try { vm.runInContext(readFileSync(f, 'utf8'), ctx, { filename: f }); }
  catch (e) { err(`${f}: JavaScript-hiba: ${e.message}`); continue; }
  if (ERDO.sources.length !== before + 1) err(`${f}: pontosan egy ERDO.add(...) hívást várok`);
  else ERDO.sources[ERDO.sources.length - 1]._file = f;
}

const decode = s => { const pts = []; let i = 0, lat = 0, lng = 0;
  while (i < s.length) { const v = [0, 0];
    for (let j = 0; j < 2; j++) { let r = 0, sh = 0, b;
      do { if (i >= s.length) throw new Error('csonka polyline'); b = s.charCodeAt(i++) - 63;
        if (b < 0 || b > 63) throw new Error('érvénytelen karakter'); r |= (b & 31) << sh; sh += 5; } while (b >= 32);
      v[j] = (r & 1) ? ~(r >> 1) : (r >> 1); }
    lat += v[0]; lng += v[1]; pts.push([lat / 1e5, lng / 1e5]); }
  return pts; };
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));
const isMonth = s => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);   // ha a forrás csak hónapot ad (pl. Mecsekerdő ütemezése)
const HU = { latMin: 45.7, latMax: 48.6, lngMin: 16.1, lngMax: 22.9 };   // Magyarország befoglaló téglalapja

const ids = new Set();
let total = 0;
for (const s of ERDO.sources) {
  const P = `${s._file} (${s.id})`;
  for (const k of ['id', 'nev', 'rovid', 'url', 'importalva'])
    if (!s[k]) err(`${P}: hiányzó mező: ${k}`);
  // kozzetett: kötelező mező, de lehet null, ha a forrás nem közöl dátumot (pl. Egererdő)
  if (!('kozzetett' in s)) err(`${P}: hiányzó mező: kozzetett (null, ha a forrás nem közli)`);
  if (ids.has(s.id)) err(`${P}: ismétlődő forrás-azonosító`); ids.add(s.id);
  if (s.url && !/^https:\/\//.test(s.url)) err(`${P}: az url nem https`);
  for (const k of ['kozzetett', 'importalva']) if (s[k] && !isDate(s[k])) err(`${P}: ${k} nem ÉÉÉÉ-HH-NN dátum: ${s[k]}`);
  if (s.modleirasok != null) for (const [k, v] of Object.entries(s.modleirasok)) {
    if (!modes.has(k)) err(`${P}: modleirasok: ismeretlen mód: ${k}`);
    if (!/^[0-9a-f]{8}(,[0-9a-f]{8})*$/.test(v)) err(`${P}: modleirasok.${k}: 8 jegyű hexa ujjlenyomat(ok) vesszővel elválasztva`);
  }
  if (!Array.isArray(s.rows) || !s.rows.length) { err(`${P}: üres vagy hiányzó rows`); continue; }

  // README importálási napló: kell egy sor ezzel a dátummal és erdőgazdaság-névvel
  if (s.importalva && s.nev && !readme.split('\n').some(l => l.startsWith(`| ${s.importalva} | ${s.nev} |`)))
    err(`README.md: hiányzik az importálási napló sora: "| ${s.importalva} | ${s.nev} | ..."`);

  const names = new Set();
  s.rows.forEach((r, i) => {
    const R = `${P} #${i + 1}${Array.isArray(r) && r[0] ? ` „${r[0]}”` : ''}`;
    if (!Array.isArray(r) || (r.length !== 11 && r.length !== 12)) { err(`${R}: 11 (vagy extra mezővel 12) elemű tömböt várok`); return; }
    const [nev, haszn, bef, , ter, , , , , , g, x] = r;
    if (r.length === 12 && !(x && typeof x === 'object' && !Array.isArray(x) && Object.values(x).every(v => typeof v === 'string')))
      err(`${R}: a 12. (extra) elem {címke: szöveg} objektum legyen`);
    if (typeof nev !== 'string' || !/^.+ \d+ ?[A-ZÁÉÍÓÖŐÚÜŰ0-9 ]+$/.test(nev)) err(`${R}: az erdőrészlet neve nem „Település tag részlet” formájú`);
    if (names.has(nev)) warn(`${R}: ismétlődő erdőrészlet a forráson belül`); names.add(nev);
    if (!modes.has(haszn)) err(`${R}: ismeretlen fahasználati mód: „${haszn}” (a forrás saját elnevezését a szkript codes táblájában kell a hivatalos kódra fordítani, l. docs/fahasznalati-modok.md; új kód esetén vedd fel a MODES tömbbe)`);
    if (bef !== null && !isDate(bef) && !isMonth(bef)) err(`${R}: a várható befejezés nem ÉÉÉÉ-HH-NN vagy ÉÉÉÉ-HH: ${bef}`);
    if (ter !== null && !(typeof ter === 'number' && ter > 0 && ter < 1000)) err(`${R}: gyanús terület: ${ter}`);
    if (ter === null) warn(`${R}: nincs NÉBIH-adat (terület, védettség)`);
    if (!Array.isArray(g) || !g.length) { err(`${R}: hiányzó geometria`); return; }
    for (const poly of g) for (const ring of poly) {
      let pts; try { pts = decode(ring); } catch (e) { err(`${R}: hibás polyline: ${e.message}`); continue; }
      if (pts.length < 4) err(`${R}: túl kevés pontú gyűrű (${pts.length})`);
      const [a, b] = [pts[0], pts[pts.length - 1]];
      if (a[0] !== b[0] || a[1] !== b[1]) err(`${R}: nem zárt gyűrű`);
      if (pts.some(([la, lo]) => la < HU.latMin || la > HU.latMax || lo < HU.lngMin || lo > HU.lngMax))
        err(`${R}: Magyarországon kívüli koordináta (felcserélt lat/lng?)`);
    }
  });
  total += s.rows.length;
  console.log(`✓ ${s.id}: ${s.rows.length} erdőrészlet`);
}

// 4. állapotjelzések (data/allapotok.js): minden jelzés egy létező részletre mutasson, különben az elírás csendben elveszne
if (onDisk.includes(STATUS_FILE)) {
  let list = null;
  try { vm.runInNewContext(readFileSync(STATUS_FILE, 'utf8'), { ERDO: { allapotok: a => { list = a; } } }, { filename: STATUS_FILE }); }
  catch (e) { err(`${STATUS_FILE}: JavaScript-hiba: ${e.message}`); }
  if (!Array.isArray(list)) err(`${STATUS_FILE}: egy ERDO.allapotok([...]) hívást várok`);
  else {
    const STATES = ['elvegzett'];
    const FIELDS = ['forras', 'reszlet', 'ret_id', 'allapot', 'mikor', 'jelezve', 'megjegyzes'];
    const norm = n => String(n).replace(/\s+/g, ' ').trim();
    const seen = new Set(), seenRows = new Set();
    list.forEach((j, i) => {
      const R = `${STATUS_FILE} #${i + 1}${j && j.reszlet ? ` „${j.reszlet}”` : ''}`;
      if (!j || typeof j !== 'object' || Array.isArray(j)) { err(`${R}: objektumot várok`); return; }
      for (const k of Object.keys(j)) if (!FIELDS.includes(k)) err(`${R}: ismeretlen mező: ${k}`);
      for (const k of ['forras', 'reszlet', 'allapot', 'jelezve']) if (!j[k]) err(`${R}: hiányzó mező: ${k}`);
      if (j.allapot && !STATES.includes(j.allapot)) err(`${R}: ismeretlen állapot: ${j.allapot} (lehetséges: ${STATES.join(', ')})`);
      if (j.jelezve && !isDate(j.jelezve)) err(`${R}: a jelezve nem ÉÉÉÉ-HH-NN dátum: ${j.jelezve}`);
      if (j.mikor != null && !(/^\d{4}$/.test(j.mikor) || isMonth(j.mikor) || isDate(j.mikor))) err(`${R}: a mikor nem ÉÉÉÉ, ÉÉÉÉ-HH vagy ÉÉÉÉ-HH-NN: ${j.mikor}`);
      if (j.megjegyzes != null && typeof j.megjegyzes !== 'string') err(`${R}: a megjegyzes szöveg legyen`);
      if (j.ret_id != null && typeof j.ret_id !== 'number') err(`${R}: a ret_id szám legyen`);
      const s = ERDO.sources.find(s => s.id === j.forras);
      if (j.forras && !s) { err(`${R}: ismeretlen forrás: ${j.forras}`); return; }
      if (!s || !j.reszlet) return;
      const key = `${j.forras}|${norm(j.reszlet)}`;
      if (seen.has(key)) err(`${R}: ismétlődő jelzés`); seen.add(key);
      const byName = s.rows.find(r => norm(r[0]) === norm(j.reszlet));
      const byRet = j.ret_id != null && s.rows.find(r => r[9] === j.ret_id);
      if (!byName && !byRet) err(`${R}: nincs ilyen erdőrészlet a(z) ${j.forras} forrásban${j.ret_id != null ? ` (RET_ID ${j.ret_id} alapján sem)` : ''}`);
      else if (!byName) warn(`${R}: a név nem illeszkedik, csak a RET_ID (${byRet[0]})`);
      else if (byRet && byRet !== byName) err(`${R}: a név és a RET_ID más-más részletre mutat (${byRet[0]})`);
      const row = byName || byRet;
      if (row) { if (seenRows.has(row)) err(`${R}: ugyanarra a részletre (${row[0]}) már van jelzés`); seenRows.add(row); }
    });
    console.log(`✓ ${STATUS_FILE}: ${list.length} állapotjelzés`);
  }
}

// 5. országos fokozottan védett erdőrészletek (data/fokozottan-vedett.js)
if (onDisk.includes(FV_FILE)) {
  let fv = null;
  const erdoStub = { fokozottanVedett: d => { fv = d; } };
  try { vm.runInNewContext(readFileSync(FV_FILE, 'utf8'), { window: { ERDO: erdoStub }, ERDO: erdoStub }, { filename: FV_FILE }); }
  catch (e) { err(`${FV_FILE}: JavaScript-hiba: ${e.message}`); }
  if (!fv || typeof fv !== 'object') err(`${FV_FILE}: egy window.ERDO.fokozottanVedett({...}) hívást várok`);
  else {
    if (!isDate(fv.importalva)) err(`${FV_FILE}: az importalva nem ÉÉÉÉ-HH-NN dátum: ${fv.importalva}`);
    const DICTS = ['heg', 'korzet', 'taj', 'tulf', 'rend1', 'rend2', 'rend3', 'fati'];
    for (const k of DICTS) {
      if (!Array.isArray(fv[k]) || !fv[k].length || !fv[k].every(v => typeof v === 'string'))
        err(`${FV_FILE}: hibás vagy üres szótár: ${k}`);
    }
    if (!Array.isArray(fv.rows) || !fv.rows.length) err(`${FV_FILE}: üres vagy hiányzó rows`);
    else {
      fv.rows.forEach((r, i) => {
        const R = `${FV_FILE} #${i + 1}`;
        if (!Array.isArray(r) || r.length !== 11) { err(`${R}: 11 elemű tömböt várok`); return; }
        const [hegI, reszlet, ter, korzetI, tajI, tulfI, r1I, r2I, r3I, fatiI, g] = r;
        const idxChecks = [[hegI, 'heg'], [korzetI, 'korzet'], [tajI, 'taj'], [tulfI, 'tulf'], [r1I, 'rend1'], [r2I, 'rend2'], [r3I, 'rend3'], [fatiI, 'fati']];
        for (const [idx, dk] of idxChecks) {
          if (!Number.isInteger(idx) || idx < 0 || !Array.isArray(fv[dk]) || idx >= fv[dk].length)
            err(`${R}: érvénytelen ${dk}-index: ${idx}`);
        }
        if (typeof reszlet !== 'string' || !/^\d+\/[A-ZÁÉÍÓÖŐÚÜŰ0-9 ]+$/.test(reszlet))
          err(`${R}: hibás részletjel: ${reszlet}`);
        if (!(typeof ter === 'number' && ter > 0 && ter < 2000)) err(`${R}: gyanús terület: ${ter}`);
        if (!Array.isArray(g) || !g.length) { err(`${R}: hiányzó geometria`); return; }
        for (const poly of g) for (const ring of poly) {
          let pts; try { pts = decode(ring); } catch (e) { err(`${R}: hibás polyline: ${e.message}`); continue; }
          if (pts.length < 4) err(`${R}: túl kevés pontú gyűrű (${pts.length})`);
          const [a, b] = [pts[0], pts[pts.length - 1]];
          if (a[0] !== b[0] || a[1] !== b[1]) err(`${R}: nem zárt gyűrű`);
          if (pts.some(([la, lo]) => la < HU.latMin || la > HU.latMax || lo < HU.lngMin || lo > HU.lngMax))
            err(`${R}: Magyarországon kívüli koordináta`);
        }
      });
      console.log(`✓ ${FV_FILE}: ${fv.rows.length} fokozottan védett erdőrészlet`);
    }
  }
}

for (const w of warnings) console.log(`::warning::${w}`);
for (const e of errors) console.log(`::error::${e}`);
console.log(`\n${ERDO.sources.length} forrás, ${total} erdőrészlet, ${errors.length} hiba, ${warnings.length} figyelmeztetés`);
process.exit(errors.length ? 1 : 0);
