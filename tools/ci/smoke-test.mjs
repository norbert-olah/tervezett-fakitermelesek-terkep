// Böngészős füstteszt: fejnélküli Chromiumban betölti az oldalt, és megnézi, hogy tényleg működik-e.
// Futtatás: a repó gyökeréből indított statikus szerverrel (pl. python3 -m http.server 8000), majd
//   BASE_URL=http://localhost:8000/ node tools/ci/smoke-test.mjs
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const BASE = process.env.BASE_URL || 'http://localhost:8000/';
const failures = [];
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failures.push(msg); };

// Elvárt darabszám közvetlenül az adatfájlokból
const html = readFileSync('index.html', 'utf8');
const ERDO = { sources: [], jelzesek: [], add(s) { this.sources.push(s); }, allapotok(a) { this.jelzesek = a; } };
const ctx = vm.createContext({ ERDO });
for (const [, f] of html.matchAll(/<script src="(data\/[^"]+\.js)"><\/script>/g)) vm.runInContext(readFileSync(f, 'utf8'), ctx);
const expected = ERDO.sources.reduce((n, s) => n + s.rows.length, 0);

const browser = await chromium.launch();
async function run(label, viewport) {
  console.log(`\n— ${label} (${viewport.width}×${viewport.height})`);
  const page = await browser.newPage({ viewport });
  const pageErrors = [], consoleErrors = [];
  page.on('pageerror', e => pageErrors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  // A háttércsempék, a NÉBIH WMS és a turistaút-réteg külső szolgáltatás: kiesésük ne buktassa a tesztet.
  await page.route(/arcgisonline\.com|openstreetmap\.(org|hu)|opentopomap\.org|nebih\.gov\.hu/, r => r.abort());
  // Minden más külső kérés hiba: az oldalnak a saját fájljain kívül csak a térképcsempékhez szabad kimennie.
  const external = [], fvRequests = [];
  page.on('request', r => { const u = new URL(r.url()); if (u.pathname.endsWith('/data/fokozottan-vedett.js')) fvRequests.push(u.pathname); if (!['localhost', '127.0.0.1'].includes(u.hostname) && !/arcgisonline\.com|openstreetmap\.(org|hu)|opentopomap\.org|nebih\.gov\.hu/.test(u.hostname) && !u.protocol.startsWith('data')) external.push(u.hostname); });

  const resp = await page.goto(BASE, { waitUntil: 'load' });
  check(resp && resp.ok(), `index.html betölt (HTTP ${resp && resp.status()})`);
  await page.waitForFunction(() => window.L && document.querySelector('#stats b'), null, { timeout: 15000 }).catch(() => {});

  const appErrors = consoleErrors.filter(t => !/Failed to load resource|ERR_FAILED|net::/.test(t));
  check(!pageErrors.length, `nincs JavaScript-kivétel${pageErrors.length ? ': ' + pageErrors.join(' | ') : ''}`);
  check(!appErrors.length, `nincs konzolhiba${appErrors.length ? ': ' + appErrors.join(' | ') : ''}`);
  check(await page.evaluate(() => !!window.L), 'a Leaflet betöltődött');
  check(!external.length, `nincs kérés más külső szerverre${external.length ? ': ' + [...new Set(external)].join(', ') : ''}`);
  check(await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].some(f => f.family.replace(/"/g, '') === 'Source Sans 3' && f.status === 'loaded'); }), 'a Source Sans 3 betűtípus a repóból betöltődött');
  for (const href of await page.$$eval('link[rel~="icon"],link[rel="apple-touch-icon"]', ls => ls.map(l => l.href))) {
    const r = await page.request.get(href);
    check(r.ok(), `az ikon elérhető: ${href.split('/').pop()} (HTTP ${r.status()})`);
  }

  // Mobilon húzható alsó lap három állással (peek / half / full). Első látogatáskor fél állásban nyílik,
  // később a legutóbb beállított állásban; csúcs állásban a térkép pontosan a lap fölött ér véget.
  const mobile = await page.locator('#handle').isVisible();
  const sheetState = () => page.locator('#side').getAttribute('data-state');
  const sheetTo = async s => { for (let i = 0; i < 3 && (await sheetState()) !== s; i++) await page.click('#handle'); await page.waitForTimeout(400); };
  const openFilters = async () => { if (mobile && (await page.locator('#fltBtn').getAttribute('aria-expanded')) !== 'true') await page.click('#fltBtn'); };
  if (mobile) {
    await page.waitForTimeout(400);   // a fejléc a betűtípus betöltésekor még változhat, a lap magassága animálódik
    const half = await page.locator('#side').boundingBox();
    check(await sheetState() === 'half' && Math.abs(half.height - viewport.height / 2) <= 2, 'első betöltéskor a lap fél állásban nyílik');
    check(await page.locator('#q').isVisible() && !(await page.locator('#legend').isVisible()), 'fél állásban a kereső látszik, a szűrők össze vannak csukva');
    const rows = await page.locator('#list .item').evaluateAll((els, b) => els.filter(e => { const r = e.getBoundingClientRect(); return r.top >= b.y && r.bottom <= b.y + b.height; }).length, half);
    check(rows >= 4, `fél állásban legalább 4 listasor látszik (${rows})`);
    await page.click('#handle'); await page.waitForTimeout(400);
    check(await sheetState() === 'full' && (await page.locator('#side').boundingBox()).y <= 50, 'a fogantyúra koppintva a lap szinte a teljes képernyőt kitölti');
    await page.click('#handle'); await page.waitForTimeout(400);
    const side = await page.locator('#side').boundingBox(), mapBox = await page.locator('#map').boundingBox();
    check(await sheetState() === 'peek' && side.height <= 90, `újabb koppintásra csúcs állás: csak a tömör fejléc látszik (${Math.round(side.height)} px)`);
    check(Math.abs(mapBox.y + mapBox.height - side.y) <= 2, 'csúcs állásban a térkép a lap tetejéig ér, nem lóg alá');
    check(!(await page.locator('#q').isVisible()), 'csúcs állásban a kereső és a lista rejtve van');
    await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(800);
    check(await sheetState() === 'peek', 'újratöltéskor a lap a legutóbb beállított állásban nyílik');
    // Húzás a fejlécen: fel → nagyobb állás, és a tartalom már húzás közben látszik; le → csúcs állás
    const drag = async (dy, during) => { const h = await page.locator('#side header').boundingBox(); const x = h.x + h.width / 3, y = h.y + 12;
      await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + dy, { steps: 8 });
      const r = during && await during(); await page.mouse.up(); await page.waitForTimeout(400); return r; };
    const visibleWhileDragging = await drag(-viewport.height / 2, () => page.locator('#q').isVisible());
    check(visibleWhileDragging, 'csúcs állásból felhúzva a kereső és a lista már húzás közben látszik');
    check(await sheetState() !== 'peek', 'a fejlécet felhúzva a lap kinyílik');
    await sheetTo('full');
    await drag(viewport.height);
    check(await sheetState() === 'peek', 'a fejlécet lehúzva a lap csúcs állásba csukódik');
    await sheetTo('full');
  }

  const polys = await page.locator('path.leaflet-interactive').count();
  check(polys === expected, `mind a ${expected} erdőrészlet poligonja kirajzolódott (talált: ${polys})`);
  check(fvRequests.length === 0, 'a fokozottan védett réteg adatfájlja induláskor még nem töltődik le');

  // Fokozottan védett réteg: alapból kikapcsolva, bekapcsoláskor lusta betöltéssel Canvasra rajzol a fakitermelések alá
  if (mobile) await sheetTo('peek');
  const fvLbl = page.locator('.leaflet-control-layers-overlays label:has-text("Fokozottan védett erdőrészletek")');
  check(!(await fvLbl.locator('input').isChecked()), 'a Fokozottan védett erdőrészletek réteg alapból ki van kapcsolva');
  await page.hover('.leaflet-control-layers');
  await page.waitForTimeout(30);
  await fvLbl.click();
  await page.waitForFunction(() => window.ERDO?.fv?.rows?.length > 10000 && document.querySelector('.leaflet-fv-pane canvas'), null, { timeout: 15000 }).catch(() => {});
  check(fvRequests.length === 1 && await page.evaluate(() => window.ERDO?.fv?.rows?.length === 18508), 'bekapcsoláskor betöltődik a 18 508 fokozottan védett erdőrészlet');
  check(await page.evaluate(() => {
    const fvZ = Number(getComputedStyle(document.querySelector('.leaflet-fv-pane')).zIndex);
    const ovZ = Number(getComputedStyle(document.querySelector('.leaflet-overlay-pane')).zIndex);
    return fvZ > 200 && fvZ < ovZ;
  }), 'a fokozottan védett Canvas-réteg a fakitermelések alatt van (200 < fvPane < overlayPane)');
  await page.mouse.move(10, 10);
  await page.waitForTimeout(150);
  const fvPt = await page.evaluate(() => {
    const cv = document.querySelector('.leaflet-fv-pane canvas');
    if (!cv) return null;
    const rect = cv.getBoundingClientRect(), ctx = cv.getContext('2d');
    const scaleX = cv.width / rect.width, scaleY = cv.height / rect.height;
    const xMin = Math.max(10, Math.floor(window.innerWidth * 0.35)), xMax = Math.floor(window.innerWidth * 0.9);
    const yMin = 60, yMax = Math.floor(window.innerHeight * 0.75);
    for (let y = yMin; y < yMax; y += 4) {
      for (let x = xMin; x < xMax; x += 4) {
        if (document.elementFromPoint(x, y) !== cv) continue;
        const px = ctx.getImageData(Math.floor((x - rect.left) * scaleX), Math.floor((y - rect.top) * scaleY), 1, 1).data;
        if (px[3] > 40 && px[0] > px[1] && px[2] > px[1]) return { x, y };
      }
    }
    return null;
  });
  check(!!fvPt, 'a fokozottan védett réteg lilás poligonjai ténylegesen kirajzolódtak a Canvasra');
  if (fvPt) {
    await page.mouse.click(fvPt.x, fvPt.y);
    await page.waitForSelector('.leaflet-popup-content .pp', { timeout: 5000 }).catch(() => {});
    const fvPopupTxt = await page.locator('.leaflet-popup-content .pp').textContent().catch(() => '');
    check(/Fokozottan védett természeti terület/.test(fvPopupTxt) && /Terület[\d\s]+,\d{2} ha/.test(fvPopupTxt) && /Faállomány típus/.test(fvPopupTxt), `fokozottan védett poligonra kattintva megnyílik a részlet adatlapja${fvPopupTxt ? '' : ' (nem nyílt meg)'}`);
  }
  await page.hover('.leaflet-control-layers');
  await page.waitForTimeout(30);
  await fvLbl.click();
  await page.mouse.move(10, 10);
  await page.waitForTimeout(250); // a Leaflet 200 ms-os áttűnés után veszi ki a popupot a DOM-ból
  check(!(await fvLbl.locator('input').isChecked()) && await page.locator('.leaflet-popup-content .pp').count() === 0, 'a fokozottan védett réteg kikapcsolásakor bezárul a nyitott adatlapja');
  if (mobile) await sheetTo('full');
  const stat = await page.locator('#stats b').first().textContent();
  check(Number(stat) === expected, `a fejléc számlálója ${expected} (talált: ${stat})`);
  const items = await page.locator('#list .item').count();
  check(items === expected, `a listában ${expected} sor van (talált: ${items})`);

  // Keresés szűr
  const first = ERDO.sources[0].rows[0][0];
  await page.fill('#q', first);
  const filtered = await page.locator('#list .item').count();
  check(filtered >= 1 && filtered < expected, `a keresés szűr („${first}” → ${filtered} sor)`);
  await page.fill('#q', '');

  // Mobilon a szűrők sora jelzi a kikapcsolt szűrőket
  if (mobile) {
    await page.locator('#scroll').evaluate(e => { e.scrollTop = e.scrollHeight / 2; });
    await openFilters();
    check(await page.locator('#sources').isVisible() && await page.locator('#sources').evaluate(e => { const r = e.getBoundingClientRect(), s = document.getElementById('scroll').getBoundingClientRect(); return r.top >= s.top && r.top < s.bottom; }), 'a lista közepéről is a szűrők a kereső alatt nyílnak meg, láthatóan');
    const src = page.locator('#sources input[data-s]').first();
    await src.uncheck();
    const fl = await page.locator('#fltBtn');
    check((await fl.locator('.c').textContent()) === '1' && /1 kikapcsolva/.test(await fl.getAttribute('aria-label')), `a Szűrők gomb jelzi a kikapcsolt szűrőt („${await fl.getAttribute('aria-label')}”)`);
    await src.check();
    await page.click('#fltBtn');
  }

  // Mobilon a nyitott lap takarja a térkép vezérlőit (a forrásfeliratot), nem fordítva
  if (mobile) {
    const att = await page.locator('.leaflet-control-attribution').boundingBox();
    const onTop = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('#side'), [att.x + 5, att.y + att.height / 2]);
    check(onTop, 'nyitott lapnál a térkép forrásfelirata a lap alatt marad');
  }

  // Kattintás a listában → felugró ablak a részlet adataival
  await page.locator('#list .item').first().click();
  await page.waitForSelector('.leaflet-popup-content .pp', { timeout: 5000 }).catch(() => {});
  const popup = await page.locator('.leaflet-popup-content .pp h3').textContent().catch(() => null);
  check(!!popup, `listaelemre kattintva megnyílik a részlet ablaka (${popup})`);
  if (mobile) {
    await page.waitForTimeout(600);
    const side = await page.locator('#side').boundingBox(), pp = await page.locator('.leaflet-popup').boundingBox();
    check(await sheetState() === 'peek', 'listaelemre kattintva a lap csúcs állásba csukódik');
    check(pp && pp.y >= 0 && pp.y + pp.height <= side.y + 1, `a részlet ablaka teljes egészében a lap fölött, a térképen látszik (${Math.round(pp?.y)}–${Math.round(pp?.y + pp?.height)} px, lap: ${Math.round(side.y)} px)`);
    await page.click('.leaflet-popup-close-button');
    await sheetTo('full');
    await page.locator('#about').scrollIntoViewIfNeeded();
  }

  // Névjegy doboz látszik, a Források ablak minden forrást felsorol
  const about = await page.locator('#about').boundingBox();
  check(about && about.y >= 0 && about.y + about.height <= viewport.height + 1, 'a névjegy doboz a képernyőn belül van');
  const fb = await page.locator('#about #fbLink');
  check(await fb.isVisible() && /\/issues\/new\/choose$/.test(await fb.getAttribute('href')), 'a névjegy dobozban látszik a Visszajelzés link (issue-választó)');
  const overflow = await page.locator('#about').evaluate(e => e.scrollWidth > e.clientWidth);
  check(!overflow, 'a névjegy doboz tartalma nem lóg ki vízszintesen');
  await page.click('#srcBtn');
  const srcItems = await page.locator('#srcDlg[open] #srcList li').count();
  check(srcItems === ERDO.sources.length + 2, `a Források ablakban ${ERDO.sources.length} forrás + NÉBIH + Turistautak van (talált: ${srcItems})`);
  await page.keyboard.press('Escape');

  // Fogalomtár: a jelmagyarázat fejlécéből megnyílik, minden látható mód szerepel benne, a hivatkozások linkek, nem lóg ki
  await openFilters();
  await page.click('#glsBtn');
  check(await page.locator('#glsDlg[open]').count() === 1, 'a „Mit jelentenek?” gombra megnyílik a Fogalomtár ablak');
  const legendModes = await page.locator('#legend [data-k]').count();
  const glsModes = await page.locator('#glsDlg .gm').count();
  check(glsModes === legendModes && glsModes > 0, `a Fogalomtárban a jelmagyarázat mind a ${legendModes} módja szerepel (talált: ${glsModes})`);
  const hrefs = await page.$$eval('#glsDlg a', as => as.map(a => a.getAttribute('href')));
  const bad = hrefs.filter(h => !/^https:\/\/[^\s]+$/.test(h || ''));
  check(hrefs.length > glsModes && !bad.length, `a Fogalomtár hivatkozásai érvényes https-linkek (${hrefs.length} db${bad.length ? ', hibás: ' + bad.join(', ') : ''})`);
  check(await page.$$eval('#glsDlg a', as => as.every(a => a.target === '_blank' && /noopener/.test(a.rel))), 'a Fogalomtár linkjei új lapon nyílnak (noopener)');
  const dlgBox = await page.locator('#glsDlg').boundingBox();
  check(dlgBox && dlgBox.x >= 0 && dlgBox.x + dlgBox.width <= viewport.width + 1 && dlgBox.y >= 0 && dlgBox.y + dlgBox.height <= viewport.height + 1, 'a Fogalomtár ablak a képernyőn belül van');
  check(!(await page.locator('#glsDlg').evaluate(e => e.scrollWidth > e.clientWidth)), 'a Fogalomtár tartalma nem lóg ki vízszintesen');
  check(await page.locator('#glsDlg').evaluate(e => e.scrollHeight <= e.clientHeight + 1), 'a Fogalomtár ablak maga nem görget, csak a törzse (a görgetősáv nem lóg át a fejlécen és a sarkokon)');
  await page.keyboard.press('Escape');
  // „bővebben” egy mód ? dobozából: a Fogalomtár az adott módnál nyílik meg
  await page.locator('#legend .fold').first().click();
  await page.locator('#legend .lgm .info').first().click();
  await page.locator('#legend .lgm .desc.open .more').first().click();
  check(await page.locator('#glsDlg[open] .gm.hl').count() === 1, 'a ? doboz „bővebben” gombja a Fogalomtárban a módhoz ugrik');
  await page.keyboard.press('Escape');

  if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.SCREENSHOT_DIR}/${label}.png` });
  await page.close();
}

// Állapot szűrő: a valós data/allapotok.js helyett egy próbajelzést szolgálunk ki egy élő (és ha van, egy lekerült) részletre.
const GONE = 'Lekerült a forrásból';
const allRows = ERDO.sources.flatMap(s => s.rows.map(r => ({ s, r })));
const live = allRows.find(({ r }) => !(r[11] && r[11][GONE]) && !ERDO.jelzesek.some(j => j.forras && j.reszlet === r[0]));
const goneRow = allRows.find(({ r }) => r[11] && r[11][GONE] && !ERDO.jelzesek.some(j => j.reszlet === r[0]));
const fixture = [live, goneRow].filter(Boolean).map(({ s, r }, i) => ({ forras: s.id, reszlet: r[0], allapot: 'elvegzett', mikor: i ? '2025' : '2025-11', jelezve: '2026-12-09', megjegyzes: 'Próbajelzés' }));
const doneExpected = new Set([...ERDO.jelzesek.filter(j => j.allapot === 'elvegzett'), ...fixture].map(j => j.forras + '|' + j.reszlet)).size;
async function runStatus(label, viewport) {
  console.log(`\n— ${label}: Állapot szűrő próbajelzéssel (${viewport.width}×${viewport.height})`);
  const page = await browser.newPage({ viewport });
  const pageErrors = []; page.on('pageerror', e => pageErrors.push(e.message));
  await page.route(/arcgisonline\.com|openstreetmap\.(org|hu)|opentopomap\.org|nebih\.gov\.hu/, r => r.abort());
  await page.route(/\/data\/allapotok\.js$/, r => r.fulfill({ contentType: 'text/javascript', body: `ERDO.allapotok(${JSON.stringify([...ERDO.jelzesek, ...fixture])});` }));
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForFunction(() => window.L && document.querySelector('#stats b'), null, { timeout: 15000 }).catch(() => {});
  check(!pageErrors.length, `nincs JavaScript-kivétel${pageErrors.length ? ': ' + pageErrors.join(' | ') : ''}`);
  const mobile = await page.locator('#handle').isVisible();
  if (mobile) { for (let i = 0; i < 3 && (await page.locator('#side').getAttribute('data-state')) !== 'full'; i++) await page.click('#handle'); await page.waitForTimeout(400); await page.click('#fltBtn'); }
  check(await page.locator('#states input[data-st]').count() === 3, 'az Állapot szűrőben három állapot van');
  check(Number(await page.locator('#stats b').first().textContent()) === expected, `alapból minden állapot látszik (${expected})`);
  check(await page.locator('#list .item.done').count() === doneExpected, `a listában ${doneExpected} elvégzett részlet van jelölve`);
  check(/^\d+ db/.test(await page.locator('[data-stn="elvegzett"]').textContent()) && (await page.locator('[data-stn="elvegzett"]').textContent()).startsWith(`${doneExpected} db`), 'az „Elvégzett” számlálója helyes');
  if (goneRow) check(await page.locator(`#list .item.done:has-text("elvégezve (2025.)")`).count() >= 1, 'a lekerült, de elvégzettnek jelzett részlet az elvégzettek között van');
  await page.locator('#states input[data-st="elvegzett"]').uncheck();
  check(Number(await page.locator('#stats b').first().textContent()) === expected - doneExpected && await page.locator('#list .item.done').count() === 0, 'az „Elvégzett” kikapcsolása elrejti a jelzett részleteket');
  if (mobile) {
    const fl = page.locator('#fltBtn');
    check((await fl.locator('.c').textContent()) === '1', `a Szűrők gomb jelzi a kikapcsolt állapotot („${await fl.getAttribute('aria-label')}”)`);
  }
  await page.locator('#states input[data-st="elvegzett"]').check();
  await page.locator('#states input[data-st="lekerult"]').uncheck();
  check(await page.locator('#list .item.gone').count() === 0, 'a „Lekerült” kikapcsolása elrejti a megerősítés nélkül lekerült részleteket');
  await page.locator('#states input[data-st="lekerult"]').check();
  if (mobile) await page.click('#fltBtn');
  await page.locator('#list .item.done').first().click();
  await page.waitForSelector('.leaflet-popup-content .pp', { timeout: 5000 }).catch(() => {});
  check(/Elvégezve/.test(await page.locator('.leaflet-popup-content .pp .done').textContent().catch(() => '')), 'az elvégzett részlet ablakában megjelenik az „Elvégezve” jelzés');
  check(await page.evaluate(() => [...document.querySelectorAll('path.leaflet-interactive')].some(p => /^url\(#h/.test(p.getAttribute('fill') || ''))), 'az elvégzett részlet sraffozott kitöltést kap');
  await page.close();
}

await run('asztali', { width: 1280, height: 800 });
await run('mobil', { width: 375, height: 812 });
await runStatus('asztali', { width: 1280, height: 800 });
await runStatus('mobil', { width: 375, height: 812 });
await browser.close();

console.log(failures.length ? `\n${failures.length} ellenőrzés bukott el.` : '\nMinden ellenőrzés rendben.');
for (const f of failures) console.log(`::error::${f}`);
process.exit(failures.length ? 1 : 0);
