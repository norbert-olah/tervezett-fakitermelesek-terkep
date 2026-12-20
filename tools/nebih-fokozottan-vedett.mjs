// Országos fokozottan védett erdőrészletek letöltése és feldolgozása (NÉBIH WFS → data/fokozottan-vedett.js)
// ----------------------------------------------------------------------------------------------------------
// Használat (Node 18+, külső csomag nélkül):
//   1. Teljes letöltés a NÉBIH WFS-ből (batchelve, újraindítható gyorsítótárral) + feldolgozás:
//        node tools/nebih-fokozottan-vedett.mjs
//   2. Feldolgozás már letöltött nyers NDJSON fájlból (letöltés nélkül):
//        node tools/nebih-fokozottan-vedett.mjs --from-raw fokozottan_vedett_raw.ndjson
//   Opcionális kapcsolók:
//        --out data/fokozottan-vedett.js   (alapértelmezett kimenet)
//        --tolerance 2                     (topológia-hű Douglas–Peucker egyszerűsítés méterben; 0 = nincs)
//        --date 2026-12-19                 (importálás dátuma; alapértelmezés: mai nap)
//        --cache .cache/fv-raw.ndjson      (nyers NDJSON mentési helye letöltéskor)

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const BASE = 'https://erdoterkep.nebih.gov.hu/geoserver/nebih/wfs';
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
  'Referer': 'https://erdoterkep.nebih.gov.hu/'
};
const PAUSE_MS = 120;
const KX = 0.755, KY = 1.11195; // méter / 1e-5 fok Magyarország szélességén (~47,2°)

const sleep = ms => new Promise(r => setTimeout(r, ms));

function parseArgs(argv) {
  const opts = {
    fromRaw: null,
    out: 'data/fokozottan-vedett.js',
    tolerance: 2,
    date: new Date().toISOString().slice(0, 10),
    cache: '.cache/fokozottan_vedett_raw.ndjson'
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--from-raw') opts.fromRaw = argv[++i];
    else if (a === '--out') opts.out = argv[++i];
    else if (a === '--tolerance') opts.tolerance = Number(argv[++i]);
    else if (a === '--date') opts.date = argv[++i];
    else if (a === '--cache') opts.cache = argv[++i];
    else throw new Error(`Ismeretlen kapcsoló: ${a}`);
  }
  return opts;
}

async function fetchJson(params, label = '') {
  const url = `${BASE}?${new URLSearchParams(params).toString()}`;
  for (let attempt = 0; attempt < 7; attempt++) {
    try {
      const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(30000) });
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status}: ${txt.slice(0, 200)}`);
      }
      return await res.json();
    } catch (err) {
      const wait = Math.min(30000, 1000 * (2 ** attempt)) + Math.floor(Math.random() * 500);
      console.warn(`[FIGY] ${label} (${attempt + 1}. próba) sikertelen: ${err.message} – újrapróbálás ${wait} ms múlva...`);
      if (attempt === 6) throw err;
      await sleep(wait);
    }
  }
}

async function readExistingShard(filePath) {
  const seenIds = new Set();
  let maxRetId = null, count = 0;
  if (!fs.existsSync(filePath)) return { seenIds, maxRetId, count };
  const rl = readline.createInterface({ input: fs.createReadStream(filePath, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of rl) {
    const t = line.trim();
    if (!t) continue;
    try {
      const f = JSON.parse(t);
      seenIds.add(f.id);
      const rid = f.properties?.RET_ID;
      if (typeof rid === 'number' && (maxRetId === null || rid > maxRetId)) maxRetId = rid;
      count++;
    } catch { /* esetleges csonka utolsó sor kihagyása */ }
  }
  return { seenIds, maxRetId, count };
}

async function getSplitRetId(index) {
  const data = await fetchJson({
    service: 'WFS', version: '1.0.0', request: 'GetFeature',
    typeName: 'nebih:KUL_RESZLET_VW', outputFormat: 'application/json',
    maxFeatures: '1', startIndex: String(index), sortBy: 'RET_ID A',
    propertyName: 'RET_ID', CQL_FILTER: 'KOD_VED=1'
  }, `split@${index}`);
  return data.features[0].properties.RET_ID;
}

// A NÉBIH GeoServer kérésenként legfeljebb 15 elemet ad vissza, ezért RET_ID szerinti kulcsos
// lapozással, 3 tartományra osztva és kíméletes késleltetéssel töltjük le a teljes készletet.
async function downloadAllToNdjson(targetPath) {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const tStart = Date.now();

  const first = await fetchJson({
    service: 'WFS', version: '1.0.0', request: 'GetFeature',
    typeName: 'nebih:KUL_RESZLET_VW', outputFormat: 'application/json',
    maxFeatures: '1', propertyName: 'RET_ID', CQL_FILTER: 'KOD_VED=1'
  }, 'init');
  const totalExpected = first.totalFeatures;
  console.log(`NÉBIH WFS fokozottan védett erdőrészletek száma: ${totalExpected} db`);

  const split1 = await getSplitRetId(Math.floor(totalExpected / 3));
  const split2 = await getSplitRetId(Math.floor((2 * totalExpected) / 3));

  const shards = [
    { idx: 0, minId: null, maxId: split1, file: path.join(dir, 'fv_shard_0.ndjson') },
    { idx: 1, minId: split1, maxId: split2, file: path.join(dir, 'fv_shard_1.ndjson') },
    { idx: 2, minId: split2, maxId: null, file: path.join(dir, 'fv_shard_2.ndjson') }
  ];

  let totalDownloaded = 0, totalBatches = 0;

  async function runShard(shard) {
    const { seenIds, maxRetId, count } = await readExistingShard(shard.file);
    totalDownloaded += count;
    let cursorId = maxRetId !== null ? maxRetId : shard.minId;
    const out = fs.createWriteStream(shard.file, { flags: 'a', encoding: 'utf8' });
    let prevRemaining = null, prevBatchLen = 0, prevBoundaryId = null;

    try {
      while (true) {
        const clauses = ['KOD_VED=1'];
        if (cursorId !== null) clauses.push(`RET_ID>${cursorId}`);
        if (shard.maxId !== null) clauses.push(`RET_ID<=${shard.maxId}`);

        const data = await fetchJson({
          service: 'WFS', version: '1.0.0', request: 'GetFeature',
          typeName: 'nebih:KUL_RESZLET_VW', outputFormat: 'application/json',
          srsName: 'EPSG:4326', sortBy: 'RET_ID A',
          propertyName: 'RET_ID,HEG,RESZLET,TER,KORZET,ERD_TAJ,TULF,REND1,REND2,REND3,FATI,ALAKZAT',
          CQL_FILTER: clauses.join(' AND ')
        }, `shard-${shard.idx}`);

        if (prevRemaining !== null && data.totalFeatures < prevRemaining - prevBatchLen && prevBoundaryId !== null) {
          const tied = await fetchJson({
            service: 'WFS', version: '1.0.0', request: 'GetFeature',
            typeName: 'nebih:KUL_RESZLET_VW', outputFormat: 'application/json',
            srsName: 'EPSG:4326',
            propertyName: 'RET_ID,HEG,RESZLET,TER,KORZET,ERD_TAJ,TULF,REND1,REND2,REND3,FATI,ALAKZAT',
            CQL_FILTER: `KOD_VED=1 AND RET_ID=${prevBoundaryId}`
          }, `shard-${shard.idx}-tie`);
          for (const tf of (tied.features || [])) {
            if (!seenIds.has(tf.id)) {
              seenIds.add(tf.id);
              out.write(JSON.stringify(tf) + '\n');
              totalDownloaded++;
            }
          }
        }

        const feats = data.features || [];
        if (!feats.length) break;

        for (const f of feats) {
          if (!seenIds.has(f.id)) {
            seenIds.add(f.id);
            out.write(JSON.stringify(f) + '\n');
            totalDownloaded++;
          }
        }

        totalBatches++;
        prevRemaining = data.totalFeatures;
        prevBatchLen = feats.length;
        prevBoundaryId = feats[feats.length - 1].properties.RET_ID;
        cursorId = prevBoundaryId;

        if (totalBatches % 40 === 0) {
          const elapsed = (Date.now() - tStart) / 1000;
          const pct = ((totalDownloaded / totalExpected) * 100).toFixed(1);
          const eta = Math.round(Math.max(0, totalExpected - totalDownloaded) / Math.max(0.1, totalDownloaded / Math.max(1, elapsed)));
          console.log(`  ${totalDownloaded}/${totalExpected} (${pct}%) · eltelt: ${Math.round(elapsed)} mp · hátravan: ~${eta} mp`);
        }
        await sleep(PAUSE_MS);
      }
    } finally {
      await new Promise(r => out.end(r));
    }
  }

  await Promise.all(shards.map(runShard));

  const allById = new Map();
  for (const shard of shards) {
    const rl = readline.createInterface({ input: fs.createReadStream(shard.file, { encoding: 'utf8' }), crlfDelay: Infinity });
    for await (const line of rl) {
      const t = line.trim();
      if (!t) continue;
      const f = JSON.parse(t);
      allById.set(f.id, { retId: f.properties?.RET_ID ?? 0, raw: t });
    }
  }
  const sorted = [...allById.values()].sort((a, b) => a.retId - b.retId);
  const finalOut = fs.createWriteStream(targetPath, { encoding: 'utf8' });
  for (const item of sorted) finalOut.write(item.raw + '\n');
  await new Promise(r => finalOut.end(r));

  for (const shard of shards) fs.rmSync(shard.file, { force: true });
  console.log(`Letöltés kész: ${sorted.length}/${totalExpected} részlet → ${targetPath}`);
  return targetPath;
}

// Google Encoded Polyline kódolás (1e5 kvantált [lat, lng] egész párokból; megegyezik az index.html decode() függvényével)
function encodePts(pts) {
  let s = '', pl = 0, pn = 0;
  const e = v => {
    v = v < 0 ? ~(v << 1) : (v << 1);
    let o = '';
    while (v >= 0x20) { o += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; }
    return o + String.fromCharCode(v + 63);
  };
  for (const [la, ln] of pts) {
    s += e(la - pl) + e(ln - pn);
    pl = la; pn = ln;
  }
  return s;
}

function sqSegDist(p, a, b) {
  let x = a[1] * KX, y = a[0] * KY;
  let dx = (b[1] - a[1]) * KX, dy = (b[0] - a[0]) * KY;
  const px = p[1] * KX, py = p[0] * KY;
  if (dx !== 0 || dy !== 0) {
    const t = ((px - x) * dx + (py - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) { x = b[1] * KX; y = b[0] * KY; }
    else if (t > 0) { x += dx * t; y += dy * t; }
  }
  dx = px - x; dy = py - y;
  return dx * dx + dy * dy;
}

function simplifyOpenChain(pts, tolMeters) {
  if (pts.length <= 2 || tolMeters <= 0) return pts;
  const sqTol = tolMeters * tolMeters;
  const n = pts.length;
  const keep = new Uint8Array(n);
  keep[0] = 1; keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    if (last - first <= 1) continue;
    let maxSq = 0, idx = -1;
    for (let i = first + 1; i < last; i++) {
      const sq = sqSegDist(pts[i], pts[first], pts[last]);
      if (sq > maxSq) { maxSq = sq; idx = i; }
    }
    if (maxSq > sqTol && idx !== -1) {
      keep[idx] = 1;
      stack.push([first, idx], [idx, last]);
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i]);
  return out;
}

function simplifyClosedRing(pts, tolMeters) {
  if (pts.length <= 4 || tolMeters <= 0) return pts;
  const sqTol = tolMeters * tolMeters;
  const n = pts.length;
  const keep = new Uint8Array(n);
  keep[0] = 1; keep[n - 1] = 1;
  let maxD = -1, anchor = Math.floor(n / 2);
  for (let i = 1; i < n - 1; i++) {
    const dx = (pts[i][1] - pts[0][1]) * KX, dy = (pts[i][0] - pts[0][0]) * KY;
    const d = dx * dx + dy * dy;
    if (d > maxD) { maxD = d; anchor = i; }
  }
  keep[anchor] = 1;
  const stack = [[0, anchor], [anchor, n - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    if (last - first <= 1) continue;
    let maxSq = 0, idx = -1;
    for (let i = first + 1; i < last; i++) {
      const sq = sqSegDist(pts[i], pts[first], pts[last]);
      if (sq > maxSq) { maxSq = sq; idx = i; }
    }
    if (maxSq > sqTol && idx !== -1) {
      keep[idx] = 1;
      stack.push([first, idx], [idx, last]);
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i]);
  return out.length >= 4 ? out : pts;
}

function dedupRing(pts) {
  const out = [];
  for (const pt of pts) {
    if (!out.length || out[out.length - 1][0] !== pt[0] || out[out.length - 1][1] !== pt[1]) out.push(pt);
  }
  if (out.length >= 2 && (out[0][0] !== out[out.length - 1][0] || out[0][1] !== out[out.length - 1][1])) {
    out.push(out[0]);
  }
  return out;
}

async function buildDataset(ndjsonPath, outPath, tolMeters, importDate) {
  const features = [];
  const neighbors = new Map();
  const addNeighbor = (u, v) => {
    let s = neighbors.get(u);
    if (!s) { s = new Set(); neighbors.set(u, s); }
    s.add(v);
  };

  let origVertices = 0;
  const rl = readline.createInterface({ input: fs.createReadStream(ndjsonPath, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    const f = JSON.parse(line);
    const p = f.properties || {};
    if (!f.geometry?.coordinates) continue;
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    const qPolys = polys.map(poly => poly.map(ring => {
      origVertices += ring.length;
      const q = [];
      for (const [x, y] of ring) {
        const la = Math.round(y * 1e5), ln = Math.round(x * 1e5);
        if (!q.length || q[q.length - 1][0] !== la || q[q.length - 1][1] !== ln) q.push([la, ln]);
      }
      if (q.length >= 2 && (q[0][0] !== q[q.length - 1][0] || q[0][1] !== q[q.length - 1][1])) q.push(q[0]);
      for (let i = 0; i < q.length - 1; i++) {
        const u = `${q[i][0]},${q[i][1]}`, v = `${q[i + 1][0]},${q[i + 1][1]}`;
        if (u !== v) { addNeighbor(u, v); addNeighbor(v, u); }
      }
      return q;
    }).filter(q => q.length >= 4)).filter(poly => poly.length > 0);
    if (qPolys.length) features.push({ p, qPolys });
  }

  // Csomópontok (ahol 2-nél több vagy 1 él találkozik): a közös határíveket csomóponttól csomópontig
  // egyszer egyszerűsítjük, így a szomszédos erdőrészletek között nem nyílik rés vagy átfedés.
  const isJunction = new Set();
  for (const [k, s] of neighbors.entries()) if (s.size !== 2) isJunction.add(k);

  const simpCache = new Map();
  function simplifyChainTopo(chain) {
    if (tolMeters <= 0) return chain;
    const fwd = chain.map(pt => `${pt[0]},${pt[1]}`).join(';');
    const revChain = [...chain].reverse();
    const rev = revChain.map(pt => `${pt[0]},${pt[1]}`).join(';');
    const canon = fwd <= rev ? fwd : rev;
    const isRev = fwd !== canon;
    let res = simpCache.get(canon);
    if (!res) {
      const cPts = isRev ? revChain : chain;
      res = (cPts[0][0] === cPts[cPts.length - 1][0] && cPts[0][1] === cPts[cPts.length - 1][1])
        ? simplifyClosedRing(cPts, tolMeters)
        : simplifyOpenChain(cPts, tolMeters);
      simpCache.set(canon, res);
    }
    return isRev ? [...res].reverse() : res;
  }

  const makeDict = (withEmpty = false) => {
    const arr = [], map = new Map();
    const idx = v => {
      const s = v == null ? '' : String(v).trim();
      if (!map.has(s)) { map.set(s, arr.length); arr.push(s); }
      return map.get(s);
    };
    if (withEmpty) idx('');
    return { arr, idx };
  };

  const dHeg = makeDict(false);
  const dKorzet = makeDict(false);
  const dTaj = makeDict(false);
  const dTulf = makeDict(false);
  const dRend1 = makeDict(true);
  const dRend2 = makeDict(true);
  const dRend3 = makeDict(true);
  const dFati = makeDict(true);

  // Rendezés település, majd részlet szerint a determinisztikus kimenethez
  features.sort((a, b) => {
    const ha = (a.p.HEG || '').replace(/\s*\(\d+\)$/, '').replace(/_/g, ' ').trim();
    const hb = (b.p.HEG || '').replace(/\s*\(\d+\)$/, '').replace(/_/g, ' ').trim();
    return ha.localeCompare(hb, 'hu') || (a.p.TAG || 0) - (b.p.TAG || 0) || String(a.p.RESZLET || '').localeCompare(String(b.p.RESZLET || ''), 'hu') || (a.p.RET_ID || 0) - (b.p.RET_ID || 0);
  });

  let keptVertices = 0;
  const rows = [];

  for (const { p, qPolys } of features) {
    const hegClean = (p.HEG || '').replace(/\s*\(\d+\)$/, '').replace(/_/g, ' ').trim();
    const reszlet = String(p.RESZLET || '').trim();
    const ter = Math.round(Number(p.TER || 0) * 100) / 100;

    const encPolys = qPolys.map(poly => poly.map(ring => {
      const open = ring.slice(0, -1);
      let sIdx = -1;
      for (let i = 0; i < open.length; i++) {
        if (isJunction.has(`${open[i][0]},${open[i][1]}`)) { sIdx = i; break; }
      }
      let simpRing;
      if (sIdx === -1) {
        simpRing = dedupRing(simplifyChainTopo(ring));
      } else {
        const rot = [...open.slice(sIdx), ...open.slice(0, sIdx), open[sIdx]];
        const built = [rot[0]];
        let chain = [rot[0]];
        for (let i = 1; i < rot.length; i++) {
          chain.push(rot[i]);
          if (i === rot.length - 1 || isJunction.has(`${rot[i][0]},${rot[i][1]}`)) {
            const sc = simplifyChainTopo(chain);
            for (let j = 1; j < sc.length; j++) built.push(sc[j]);
            chain = [rot[i]];
          }
        }
        simpRing = dedupRing(built);
      }
      if (simpRing.length < 4) simpRing = dedupRing(simplifyClosedRing(ring, tolMeters));
      keptVertices += simpRing.length;
      return encodePts(simpRing);
    }));

    rows.push([
      dHeg.idx(hegClean),
      reszlet,
      ter,
      dKorzet.idx(p.KORZET),
      dTaj.idx(p.ERD_TAJ),
      dTulf.idx(p.TULF),
      dRend1.idx(p.REND1),
      dRend2.idx(p.REND2),
      dRend3.idx(p.REND3),
      dFati.idx(p.FATI),
      encPolys
    ]);
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const header =
    `// Fokozottan védett erdőrészletek (NÉBIH Erdőtérkép, nebih:KUL_RESZLET_VW, KOD_VED=1)\n` +
    `// Generálta: tools/nebih-fokozottan-vedett.mjs (${tolMeters} m topológia-hű egyszerűsítés)\n` +
    `// Sorok: [hegIdx, reszlet, ter, korzetIdx, tajIdx, tulfIdx, rend1Idx, rend2Idx, rend3Idx, fatiIdx, g]\n` +
    `window.ERDO.fokozottanVedett({\n` +
    `importalva:${JSON.stringify(importDate)},\n` +
    `heg:${JSON.stringify(dHeg.arr)},\n` +
    `korzet:${JSON.stringify(dKorzet.arr)},\n` +
    `taj:${JSON.stringify(dTaj.arr)},\n` +
    `tulf:${JSON.stringify(dTulf.arr)},\n` +
    `rend1:${JSON.stringify(dRend1.arr)},\n` +
    `rend2:${JSON.stringify(dRend2.arr)},\n` +
    `rend3:${JSON.stringify(dRend3.arr)},\n` +
    `fati:${JSON.stringify(dFati.arr)},\n` +
    `rows:[\n` +
    rows.map(r => JSON.stringify(r)).join(',\n') +
    `\n]});\n`;

  fs.writeFileSync(outPath, header, 'utf8');
  const bytes = fs.statSync(outPath).size;
  console.log(`Kész: ${outPath} (${rows.length} erdőrészlet, ${(bytes / (1024 * 1024)).toFixed(2)} MB, pontok: ${origVertices} → ${keptVertices})`);
}

async function main() {
  const opts = parseArgs(process.argv);
  const rawPath = opts.fromRaw || await downloadAllToNdjson(opts.cache);
  await buildDataset(rawPath, opts.out, opts.tolerance, opts.date);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
