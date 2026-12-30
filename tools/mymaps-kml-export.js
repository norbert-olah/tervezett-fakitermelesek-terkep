// Google Saját térkép (My Maps) → fakitermelési sorok
// ---------------------------------------------------------------
// Használat:
//  1. Nyisd meg a térképet: https://www.google.com/maps/d/viewer?mid=<MID>
//  2. F12 → Console, másold be ezt a scriptet, válaszd ki a CONFIG-ot, Enter.
//  3. Az eredmény (JSON tömb) a vágólapra kerül → ezt add meg ROWS-ként
//     a nebih-export.js-ben (az erdoterkep.nebih.gov.hu oldalon).
//  4. A konzol kiírja a forrás módonkénti magyarázó szövegeinek ujjlenyomatát is. Ha a PREV-be bemásolod a
//     data/<forrás>.js „modleirasok” mezőjét, a szkript jelzi, melyik mód magyarázata változott: ilyenkor nézd át
//     újra, és frissítsd a docs/fahasznalati-modok.md „A források saját magyarázatai” fejezetét és a modleirasok mezőt.
// Poligonos térképnél a geometriát a My Maps KML-jéből veszi; pontos térképnél (pl. Egererdő)
// g: null lesz, és a nebih-export.js a NÉBIH részlethatárát teszi be.

const PRESETS = {
  verteserdo: {
    mid: '1q98TUQxTHY6YyxlOcwyXoeGVCGek9N8',      // a térkép azonosítója (mid=…)
    folder: 'Állománynevelési munkák',            // csak ebből a rétegből (üres = mind); a többi réteg az igazgatóságok határa és az erdőápolási munkák
    fieldHaszn: 'Használati mód',                 // ExtendedData mező: fahasználat
    fieldBefejezes: 'Várható befejezés',          // ExtendedData mező: dátum (vagy null)
    fieldLeiras: 'Állománynevelés leírása',       // ExtendedData mező: a forrás magyarázata a módhoz (vagy null)
    // a hivatalos nevekkel egyezőket (Növedékfokozó gyérítés, Tisztítás, Tarvágás stb.) nem kell felsorolni.
    // 2026. 11. 23-ig kódot közöltek (NFGY, TKGY, …); a BO és az SZA felkészülésként maradt (bizonytalan besorolás).
    codes: { 'Egészségügyi termelés': 'EÜ', 'Bontóvágás': 'BIZ-BONT', BO: 'BIZ-BONT', SZA: 'BIZ-SZA' },
    // ({folder, d}) => {címke: érték} a felugró ablakba. A térképen csak a folyamatban lévő munkák vannak; a még el nem
    // kezdett („TERV”) sorokat a honlapjuk PDF-je közli (pdf-table-export.mjs). A „Teljes terület” helyett a NÉBIH-é látszik.
    extra: ({ d }) => {
      const x = {};
      if (d['Státusz']) x['Státusz'] = d['Státusz'].charAt(0) + d['Státusz'].slice(1).toLowerCase();
      if (d['Érintett terület']) x['Érintett terület (forrás)'] = Number(d['Érintett terület']).toLocaleString('hu-HU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ha';
      return x;
    }
  },
  egererdo: {
    mid: '1edFqyqTrWi4-Gdpcgqgje9N7Li-W8Ao',
    folder: '',                                    // rétegenként egy erdészet
    fieldHaszn: 'Fahasználat módja',
    fieldBefejezes: null,
    fieldLeiras: 'A beavatkozás célja',
    // a hivatalos nevekkel egyezőket (Növedékfokozó gyérítés, Tisztítás, Tarvágás stb.) nem kell felsorolni
    codes: { 'Fokozatos felújítóvágás – bontóvágás': 'FVB', 'Fokozatos felújítóvágás – végvágás': 'FVV' },
    extra: ({ folder, d }) => {
      const hu = (v, dec) => Number(v).toLocaleString('hu-HU', { minimumFractionDigits: dec, maximumFractionDigits: dec });
      const x = { 'Erdészet': folder };
      const ter = d['Fahasználattal érintett terület nagysága (ha)'];
      const netto = d['Érintett fatömeg (nettó köbméter)'], brutto = d['Érintett fatömeg (köbméter)'];
      if (ter) x['Érintett terület (forrás)'] = hu(ter, 2) + ' ha';
      if (netto) x['Érintett fatömeg (forrás)'] = hu(netto, 0) + ' m³ (nettó)';
      else if (brutto) x['Érintett fatömeg (forrás)'] = hu(brutto, 0) + ' m³';
      return x;
    }
  }
};
const CONFIG = PRESETS.egererdo;
const PREV = null;   // pl. a data/egererdo.js „modleirasok” mezője: { FVB: '5c5d044b', … }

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

(async () => {
  const enc = pts => { let s = '', pl = 0, pn = 0;
    const e = v => { v = v < 0 ? ~(v << 1) : (v << 1); let o = '';
      while (v >= 0x20) { o += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; }
      return o + String.fromCharCode(v + 63); };
    for (const [x, y] of pts) { const la = Math.round(y * 1e5), ln = Math.round(x * 1e5); s += e(la - pl) + e(ln - pn); pl = la; pn = ln; }
    return s; };
  const ring = el => { const out = [];
    for (const t of el.getElementsByTagName('coordinates')[0].textContent.trim().split(/\s+/)) {
      const [x, y] = t.split(',').map(Number); const q = [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5];
      const l = out[out.length - 1]; if (!l || l[0] !== q[0] || l[1] !== q[1]) out.push(q); }
    return enc(out); };
  const xml = await (await fetch(`/maps/d/kml?mid=${CONFIG.mid}&forcekml=1`)).text();
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const fname = f => f.getElementsByTagName('name')[0].textContent.trim();
  const folders = [...doc.getElementsByTagName('Folder')].filter(f => !CONFIG.folder || fname(f) === CONFIG.folder);
  const pms = (folders.length ? folders : [doc]).flatMap(f => [...f.getElementsByTagName('Placemark')].map(p => ({ p, folder: f.tagName === 'Folder' ? fname(f) : '' })));
  const rows = pms.filter(({ p }) => p.getElementsByTagName('Polygon').length || p.getElementsByTagName('Point').length).map(({ p, folder }) => {
    const d = Object.fromEntries([...p.getElementsByTagName('Data')].map(e => [e.getAttribute('name'), e.textContent.trim()]));
    const code = d[CONFIG.fieldHaszn] || null;
    const bef = CONFIG.fieldBefejezes ? d[CONFIG.fieldBefejezes] : null;
    const polys = [...p.getElementsByTagName('Polygon')];
    // „Recsk 8/F” → „Recsk 8 F”: a térkép és a nebih-export.js a „Település tag részlet” alakot várja
    const r = { nev: p.getElementsByTagName('name')[0].textContent.trim().replace(/\s+/g, ' ').replace(/ (\d+) ?\/ ?(?=[A-ZÁÉÍÓÖŐÚÜŰ])/, ' $1 '),
      haszn: toCode(code, CONFIG.codes),
      befejezes: bef ? bef.replace(/[./]/g, '-').replace(/-$/, '') : null,
      g: polys.length ? polys.map(pg => [...pg.getElementsByTagName('outerBoundaryIs'), ...pg.getElementsByTagName('innerBoundaryIs')].map(ring)) : null };
    if (CONFIG.extra) r.x = CONFIG.extra({ folder, d });
    r.x = withSource(r.x, code, r.haszn);
    return r;
  });
  // a forrás módonkénti magyarázatainak ujjlenyomata (FNV-1a, szóközök egységesítve); módonként több is lehet
  const fnv = s => { let h = 0x811c9dc5; for (const ch of new TextEncoder().encode(s)) { h ^= ch; h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); };
  const lei = {};
  if (CONFIG.fieldLeiras) for (const { p } of pms) {
    const d = Object.fromEntries([...p.getElementsByTagName('Data')].map(e => [e.getAttribute('name'), e.textContent.replace(/\s+/g, ' ').trim()]));
    if (d[CONFIG.fieldHaszn] && d[CONFIG.fieldLeiras]) (lei[toCode(d[CONFIG.fieldHaszn], CONFIG.codes)] ||= new Set()).add(fnv(d[CONFIG.fieldLeiras])); }
  const modleirasok = Object.fromEntries(Object.entries(lei).sort().map(([k, v]) => [k, [...v].sort().join(',')]));
  copy(JSON.stringify(rows));
  console.log(`${rows.length} sor a vágólapon (${rows.filter(r => !r.g).length} pont, ezekhez a NÉBIH adja a geometriát). Ismeretlen fahasználati módok (a CONFIG.codes-ban kell a hivatalos kódra fordítani):`,
    [...new Set(rows.map(r => r.haszn).filter(h => !isKnown(h)))]);
  console.log('Módleírások ujjlenyomata (data/<forrás>.js → modleirasok):', JSON.stringify(modleirasok));
  if (PREV) { const ch = [...new Set([...Object.keys(PREV), ...Object.keys(modleirasok)])].filter(k => PREV[k] !== modleirasok[k]);
    console.log(ch.length ? 'Megváltozott vagy új/eltűnt módmagyarázat, nézd át:' : 'A módmagyarázatok nem változtak.', ch); }
})();
