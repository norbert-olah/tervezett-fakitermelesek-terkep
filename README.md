# Tervezett fakitermelések térképe

**Élő oldal: https://norbert-olah.github.io/tervezett-fakitermelesek-terkep/**

Személyes és közhasználatra készült térkép, amely egy felületen mutatja az állami erdőgazdaságok által közzétett (tervezett vagy folyamatban lévő) fakitermeléseket, erdőrészletenként, fahasználati módonként színezve.

Háttér: a Telex 2026. 11. 23-i cikke szerint minden erdőgazdaság másképp (vagy egyáltalán nem) teszi közzé, hol vágnak védett erdőben.

## Adatforrások

| Erdőgazdaság | Forrás | Formátum | Részletek |
|---|---|---|---|
| Budapesti Erdőgazdaság Zrt. | [Hátralévő fakitermelési tevékenységek, 2026](https://www.bp-erdo.hu/hu/2026-november-25) | PDF-táblázat (erdőrészlet, fahasználat, érintett terület, védettség, Natura 2000) | 218 (+11 lekerült) |
| Vérteserdő Zrt. | [Aktuális tevékenységeink](https://verteserdo.hu/aktualis-tevekenysegeink/) | Google Saját térkép (KML: folyamatban lévő munkák, várható befejezéssel) és PDF-táblázat (a még el nem kezdett, tervezett munkák is) | 172 (+38 lekerült) |
| Mecsekerdő Zrt. | [Erdőkezelésünk](https://mecsekerdo.hu/fenntarthato-gazdalkodas/erdokezelesunk/) | Nyilvános Power BI-jelentés (ütemezett hónapok, részlethatárok WKT-ként) | 126 (+82 lekerült) |
| Egererdő Zrt. | [Fahasználatok helyei](https://www.google.com/maps/d/viewer?mid=1edFqyqTrWi4-Gdpcgqgje9N7Li-W8Ao) | Google Saját térkép (KML, csak pontok), érintett terület és fatömeg | 90 (+13 lekerült) |

A „lekerült” részletek egy korábbi importban még szerepeltek, a forrás legutóbbi változatában már nem. A térképen a legutóbb közzétett adataikkal, halványítva és jelölve maradnak, mert a munka elkészülhetett, de el is maradhatott. A szűrők között elrejthetők. A frissítéskor az erdőrészletet a neve azonosítja: ha továbbra is szerepel a forrásban, a friss adat váltja fel a régit, így nem lesz duplikáció (`tools/merge-rows.mjs`).

## Importálási napló

Minden új forrásnál vagy frissítésnél ide kerül egy sor, és a `data/<forrás>.js` `importalva` mezője is frissül. A frissítések erdőrészletenkénti változáslistája a [docs/frissitesek](docs/frissitesek/) mappában van (2026-12-09: [változások](docs/frissitesek/2026-12-09.md)). A letöltés és az importálás mindig ugyanazon a napon történik, ezért egy dátum tartozik hozzájuk.

| Importálva | Erdőgazdaság | Forrás közzététele | Részletek | Megjegyzés |
|---|---|---|---|---|
| 2026-11-23 | Budapesti Erdőgazdaság Zrt. | 2026-11-17 | 40 | első import |
| 2026-11-23 | Vérteserdő Zrt. | 2026-11-11 | 98 | első import |
| 2026-11-23 | Mecsekerdő Zrt. | 2026-11-23 | 206 | első import (a Power BI-modell napi frissítésű; ütemezés: 2026. november–december) |
| 2026-11-23 | Egererdő Zrt. | – | 83 | első import (a térképen nincs dátum) |
| 2026-12-09 | Budapesti Erdőgazdaság Zrt. | 2026-11-25 | 218 (+11 lekerült) | a HTML-oldal megszűnt, helyette PDF-lista (`pdf-table-export.mjs`), már nem védett részletekkel is; 189 új, 29 frissült |
| 2026-12-09 | Vérteserdő Zrt. | 2026-11-27 | 172 (+38 lekerült) | a KML mezői megváltoztak (a fahasználat név, nem kód); a honlap PDF-jéből a 77 még el nem kezdett („Terv”) részlet is felkerült; 112 új, 60 frissült |
| 2026-12-09 | Mecsekerdő Zrt. | 2026-12-08 | 126 (+82 lekerült) | változatlan formátum; a novemberi ütemezés lejárt, most minden részlet decemberre van ütemezve; 2 új, 66 frissült, 58 változatlan |
| 2026-12-09 | Egererdő Zrt. | – | 90 (+13 lekerült) | változatlan formátum (4 új részlet „Recsk 8/F” alakú névvel); 20 új, 7 frissült, 63 változatlan |

A részlethatárokat, a területet, a védettséget, a Natura 2000-es státuszt és a rendeltetést a [NÉBIH Erdőtérkép](https://erdoterkep.nebih.gov.hu/) nyilvános GeoServer WFS-éből (`nebih:KUL_RESZLET_VW`) kértem le, mindig az importálás napján. A Vérteserdő folyamatban lévő munkáinál a saját KML-jük, a Mecsekerdőnél a Power BI-modelljük geometriája szerepel. A BP Erdőnél, az Egererdőnél (amelynek térképén csak pontok vannak) és a Vérteserdő tervezett (PDF-ből származó) részleteinél a NÉBIH részlethatára.

A forrásspecifikus, a NÉBIH-ben nem szereplő adatok (erdészet, ütemezett hónapok, terv állapota, státusz, üzemmód, érintett terület, fatömeg) a sor 12. elemében vannak, és a felugró ablakban jelennek meg.

Ismert eltérések (a 2026. 12. 09-i import szerint; a lekerült részletekre a korábbi megállapítások érvényesek):
- BP Erdő: a forrás védettsége („VÉDETT / NEM VÉDETT”) és Natura 2000-es státusza mind a 218 részletnél egyezik a NÉBIH-hel. A közölt részletterület 4 részletnél eltér: „Süttő 24 A” 3,54 ha (NÉBIH: 35,45 ha) és „Süttő 12 C” 21,47 ha (NÉBIH: 21,74 ha), valószínűleg számjegycsere; „Rétság 45 A” 1,99 ha (NÉBIH: 0,74 ha) és „Rétság 45 D 1” 1,99 ha (NÉBIH: 1,92 ha). A térkép a NÉBIH területét mutatja.
- Vérteserdő: a „Hánta” néven közölt részletek a NÉBIH-ben „Kisbér-Hánta” néven szerepelnek.
- Vérteserdő: „Császár 29 C” (a NÉBIH-ben 29/A, B, D, F, G van) és „Komárom 12 E” (a NÉBIH-ben 12/A, B, C, NY, TI van) a NÉBIH-ben nem található. Mindkettő a KML-ből, saját határvonallal került fel, de terület- és védettségi adat nincs hozzájuk.
- Vérteserdő: a forrás védettsége és Natura 2000-es státusza a többi 170 részletnél egyezik a NÉBIH-hel. A közölt „Teljes terület” 18 részletnél eltér a NÉBIH-étől, jellemzően néhány tized hektárral. Kiugró: „Pusztavám 31 E” 5,56 ha (NÉBIH: 3,68 ha), „Csép 5 B” 19,28 ha (NÉBIH: 17,79 ha), „Vérteskethely 12 D” 9,91 ha (NÉBIH: 8,53 ha). A térkép a NÉBIH területét mutatja.
- Vérteserdő: a KML-ben csak a folyamatban lévő munkák vannak; a PDF ugyanezt a 95 részletet azonos dátumokkal közli, és mellettük még 77 tervezettet. A tervezetteknél nincs várható befejezés.
- Mecsekerdő: a forrás védettsége és Natura 2000-es státusza mind a 126 részletnél egyezik a NÉBIH-hel. A Power BI-ban közölt részletterület 13 részletnél (Adorjás, Beremend, Besence, Cún, Hirics, Kisszentmárton, Páprád, Vajszló) eltér a NÉBIH-étől, legfeljebb 0,41 ha-ral. A 2026. 11. 23-i importban kiugró volt a „Páprád 40 C” (a forrás 5,64 ha-t írt, a NÉBIH és a közölt határvonal is 2,92 ha-t); ez a részlet azóta lekerült. A térkép a NÉBIH területét mutatja.
- Mecsekerdő: az ütemezésben a „Terv állapota” mind a 126 részletnél „Engedélyezett”. Ez a felugró ablakban látszik.
- Mecsekerdő: a lista egyéb részleteket is tartalmaz (utak, nyiladékok, vízfolyások: „Bogdása 23 NY 1”, „Marócsa 13 VI” stb.). Ezek a NÉBIH-ben is megvannak, ezért felkerültek.
- Egererdő: a védettség („nem védett / védett / fokozottan védett terület”) és a Natura 2000-es státusz mind a 90 részletnél egyezik a NÉBIH-hel. A pontok 4 részletnél (Erdőkövesd 9 G, Fedémes 10 A, Nagyvisnyó 46 E, Mátramindszent 4 F) a NÉBIH-poligonon kívül, de attól legfeljebb 31 m-re esnek, mert a koordináták három tizedesre vannak kerekítve.
- Egererdő: az érintett terület 3 részletnél nagyobb, mint a részlet NÉBIH-területe: „Nagyvisnyó 14 C” 12,69 ha (NÉBIH: 5,11 ha; a pont a részleten belül van), „Arló 42 G” 10 ha (NÉBIH: 9,42 ha) és „Szentdomonkos 8 B” 16,26 ha (NÉBIH: 16,25 ha). Az utóbbi kettő valószínűleg kerekítés.
- Egererdő: „Nagyvisnyó 48 C 1” a NÉBIH-ben „48/C 1”, a lekerült „Gyöngyöspata 19 B2” „19/B 2” alakban szerepel. Az alrészleteket a `nebih-export.js` így keresi. Négy új részlet nevét „Recsk 8/F” alakban közlik; a `mymaps-kml-export.js` ezeket „Recsk 8 F” alakra hozza.
- Egererdő: a fatömeg 25 részletnél (Pétervásárai és Egri Erdészet) nettó, 65-nél bruttó köbméterben van megadva.

## Használat

- **Böngészőben:** nyisd meg az `index.html`-t (duplakattal is működik). Az OpenStreetMap-háttér `file://`-ból tilthatja a csempéket. Az alapértelmezett Esri-háttér és a NÉBIH-réteg így is betöltődik.
- **Webszerveren:** bármilyen statikus hoszting jó, például GitHub Pages (Settings → Pages → Branch: `main` / root), vagy helyben:
  ```
  python -m http.server 8000
  ```

A Claude alkalmazás és más, sandboxolt előnézetek nem töltenek be külső képeket, ezért ott a háttértérkép üres marad.

## Felépítés

```
index.html                 a térkép
vendor/                    Leaflet 1.9.4 és a Source Sans 3 betűtípus (helyben, nem CDN-ről)
favicon.svg                ikon (Noto Emoji, Apache 2.0); favicon.ico és apple-touch-icon.png ebből készül
NOTICE, LICENSES/          harmadik féltől származó elemek licencei
data/bp-erdo.js            BP Erdő adatai
data/verteserdo.js         Vérteserdő adatai
data/mecsekerdo.js         Mecsekerdő adatai
data/egererdo.js           Egererdő adatai
tools/nebih-export.js      konzolscript: erdőrészlet-lista → adatsorok a NÉBIH-ből
tools/mymaps-kml-export.js konzolscript: Google My Maps → adatsorok (poligonnál geometriával; presetek: Vérteserdő, Egererdő)
tools/powerbi-export.js    konzolscript: Mecsekerdő Power BI-jelentés → adatsorok (geometriával)
tools/pdf-table-export.mjs Node-szkript: PDF-táblázat → adatsorok (presetek: BP Erdő, Vérteserdő tervezett munkái)
tools/merge-rows.mjs       Node-szkript: frissítéskor a friss sorok összefésülése az adatfájllal (lekerült részletek jelölése)
tools/change-report.mjs    Node-szkript: a korábban is szereplő részletek változásai és a lekerültek, két git-változat között
docs/frissitesek/          frissítésenként a részletes változáslista
tools/szinminta.py         a fahasználati módok színmintája (docs/img/szinminta.png)
```

Az ikon a Google [Noto Emoji](https://github.com/googlefonts/noto-emoji) készlet „lombhullató fa” (U+1F333) képe, [Apache 2.0](LICENSES/Apache-2.0.txt) licenccel; a részletek a [NOTICE](NOTICE) fájlban. A PNG/ICO változatok így generálhatók újra (librsvg + ImageMagick):
```
for s in 16 32 48; do rsvg-convert -w $s -h $s favicon.svg -o /tmp/f$s.png; done
convert /tmp/f16.png /tmp/f32.png /tmp/f48.png favicon.ico
rsvg-convert -w 140 -h 140 favicon.svg -o /tmp/t140.png
convert -size 180x180 xc:'#f6f7f4' /tmp/t140.png -gravity center -composite apple-touch-icon.png
```

Egy adatsor: `[erdőrészlet, fahasználati mód, várható befejezés, körzet, terület (ha), tulajdon, rendeltetés, Natura 2000, védettség, NÉBIH RET_ID, geometria, extra]`. A fahasználati mód a hivatalos (NÉBIH) kód, pl. `NFGY`; a forrásonkénti elnevezések leképezése a [fogalomtárban](docs/fahasznalati-modok.md#leképezés-a-források-elnevezései--hivatalos-kód) van; ha a forrás elnevezése ettől eltér, az az `extra` mező „Fahasználat a forrás szerint” címkéjébe kerül (a szkriptek ezt maguktól kitöltik). Az utolsó, opcionális `extra` elem a forrás saját adatai `{címke: érték}` formában. A várható befejezés `ÉÉÉÉ-HH-NN` vagy (ha a forrás csak hónapot ad) `ÉÉÉÉ-HH`. A geometria poligononként gyűrűk listája, [Google encoded polyline](https://developers.google.com/maps/documentation/utilities/polylinealgorithm) formában (1e-5 fok ≈ 1 m pontosság).

## Új forrás vagy frissítés

A NÉBIH WFS-e más oldalról nem hívható (nincs CORS), ezért a lekérés az Erdőtérkép oldalán, a böngésző konzoljában fut:

1. **Csak erdőrészlet-lista van, szövegként:** nyisd meg az https://erdoterkep.nebih.gov.hu/ oldalt, töltsd ki a `tools/nebih-export.js` `INPUT`-ját, és futtasd a konzolban.
2. **PDF-táblázat van** (BP Erdő; a Vérteserdő tervezett munkái): töltsd le a PDF-et (a link a `data/<forrás>.js` `pdf` mezőjében van), és futtasd: `node tools/pdf-table-export.mjs bp-erdo letoltott.pdf sorok.json` (illetve `verteserdo`). Az Xpdf 4-es `pdftotext` kell hozzá, l. a szkript elején. A kimenetet add meg `ROWS`-ként a `nebih-export.js`-ben, és futtasd az Erdőtérkép oldalán. Ha a szkript nem tud értelmezni egy sort, vagy ismeretlen módot talál, hibával leáll: ilyenkor a forrás formátuma változott, és a presetet kell igazítani.
3. **Saját térkép van (Google My Maps):** a térkép oldalán futtasd a `tools/mymaps-kml-export.js`-t (a `CONFIG` sorban válaszd ki a presetet: `PRESETS.verteserdo` vagy `PRESETS.egererdo`), a kimenetét add meg `ROWS`-ként a `nebih-export.js`-ben, és futtasd az Erdőtérkép oldalán. Ha a térképen csak pontok vannak (Egererdő), a részlethatárt a NÉBIH adja. Ha a szkript minden sornál ismeretlen módot (`null`) jelez, a térkép mezőnevei változtak: a presetben kell átírni őket.
4. **Mecsekerdő (Power BI):** nyisd meg a jelentést (a link a `tools/powerbi-export.js` `CONFIG.url`-jében és a `data/mecsekerdo.js` `powerbi` mezőjében van), futtasd a konzolban a `powerbi-export.js`-t, majd a kimenetét add meg `ROWS`-ként a `nebih-export.js`-ben. A konzol kiírja a modell utolsó frissítésének idejét is (ez a `kozzetett`).
5. **Új forrásnál** a vágólapra került sorokat tedd egy `data/<forras>.js` fájlba (a meglévők mintájára, `ERDO.add({...})`), és vegyél fel hozzá egy `<script src="data/<forras>.js">` sort az `index.html`-be. **Frissítésnél** mentsd a `nebih-export.js` kimenetét egy fájlba (a Vérteserdőnél kettőbe: térkép és PDF), és fésüld össze a meglévő adatokkal: `node tools/merge-rows.mjs data/<forrás>.js ÉÉÉÉ-HH-NN friss.txt [friss2.txt]`. A szkript a forrásban továbbra is szereplő részletek sorát a friss sorra cseréli, az újakat hozzáadja, a forrásból lekerülteket pedig „Lekerült a forrásból” jelöléssel megtartja, majd kiírja, mi változott.
6. Írd be az importálás dátumát a fájl `importalva` mezőjébe (a `kozzetett`-et és a `megjegyzes`-t is nézd át) és az **Importálási napló** táblázatba. Készítsd el a részletes változáslistát: `node tools/change-report.mjs HEAD > docs/frissitesek/ÉÉÉÉ-HH-NN.md` (a munkakönyvtárat veti össze az utolsó commit-tal: erdőgazdaságonként egy táblázat a korábban is szereplő részletek megváltozott adatairól, a régi és az új értékkel, valamint a forrásból lekerült részletekről).
7. Ha a forrás magyarázza a fahasználati módokat, nézd meg, változtak-e: a `mymaps-kml-export.js` `PREV`-jébe másold be a `data/<forrás>.js` `modleirasok` mezőjét, és a szkript jelzi az eltérést (a Mecsekerdőnél a Power BI „Mit jelent a használati mód?” táblázatát kell átnézni). Változás esetén frissítsd a [fogalomtár](docs/fahasznalati-modok.md) „A források saját magyarázatai” fejezetét és a `modleirasok` mezőt.
8. Vesd össze a forrás saját védettségi és Natura 2000-adatait (ha közli) a NÉBIH-ével, és az eltéréseket írd az **Ismert eltérések** közé.

A szkriptek a hivatalos kódot és nevet maguktól felismerik. Ha egy forrás ettől eltérő elnevezést használ, azt a szkript `codes` (a `nebih-export.js`-ben `CODES`, a `pdf-table-export.mjs`-ben presetenként `codes`) táblájában kell a hivatalos kódra fordítani, és felvenni a [fogalomtár](docs/fahasznalati-modok.md) leképezési táblázatába, indoklással. A `MODES` tömb (index.html) minden NÉBIH-kódot tartalmaz, mindegyiket egy `GROUPS`-beli csoporthoz (a beavatkozás erőssége szerint) és színhez rendelve; a jelmagyarázatban csak az adatokban előforduló módok jelennek meg. Új mód vagy szín esetén a színmintát is újra kell generálni (`tools/szinminta.py`, l. a fogalomtár „Csoportosítás és színek” fejezetét). A szkriptek kiírják, ha ismeretlen módot találnak.

## Ellenőrzés (CI)

Minden pull requestnél és `main`-re pusholásnál lefut a `.github/workflows/ci.yml`, két külön jobbal (mindkettő beállítható kötelező ellenőrzésnek):

- **Adatellenőrzés** (`tools/ci/validate-data.mjs`, függőség nélkül):
  - minden `data/*.js` be van-e töltve az `index.html`-ben, és fordítva;
  - lefut-e hiba nélkül a fájl;
  - megvannak-e a kötelező mezők (a `kozzetett` lehet `null`, ha a forrás nem közöl dátumot), és ÉÉÉÉ-HH-NN formájúak-e a dátumok (a várható befejezés lehet ÉÉÉÉ-HH is);
  - 11 elemű-e a sor, vagy 12 elemű, ha az utolsó egy `{címke: szöveg}` extra objektum;
  - szerepel-e minden fahasználati mód (hivatalos kód) a `MODES` tömbben;
  - érvényes-e a polyline, zártak-e a gyűrűk, és Magyarországon belül vannak-e a koordináták;
  - van-e sor a forráshoz az **Importálási naplóban**.
- **Böngészős füstteszt** (`tools/ci/smoke-test.mjs`, Playwright + Chromium): asztali és mobil méretben betölti az oldalt, és ellenőrzi, hogy
  - nincs-e JavaScript-hiba;
  - mind az összes erdőrészlet kirajzolódik-e;
  - működik-e a keresés és a felugró ablak;
  - látszik-e a névjegy doboz a Visszajelzés linkkel, és teljes-e a Források ablak.

  A háttércsempéket és a NÉBIH-réteget a teszt kikapcsolja, hogy külső szolgáltatás kiesése ne buktassa. A képernyőképek letölthetők a futás artifactjai közül.

Helyben:
```
node tools/ci/validate-data.mjs
npm ci && npx playwright install chromium
python3 -m http.server 8000 &   # másik terminálban
node tools/ci/smoke-test.mjs
```

Az actionök és a Playwright verzióit a Dependabot hetente ellenőrzi (`.github/dependabot.yml`), és frissítéskor PR-t nyit.

## Közreműködés

Ha tudsz olyan forrásról, ami még nincs a térképen, egy forrás frissült, vagy hibát találtál az oldalon, [nyiss egy issue-t](https://github.com/norbert-olah/tervezett-fakitermelesek-terkep/issues/new/choose) (az oldalon a névjegy doboz **Visszajelzés** linkjével is elérhető):

- **Új vagy megváltozott adat:** új adatforrás, frissült vagy máshová költözött forrás, eltérés a térkép és a forrás között.
- **Hiba az oldalon:** valami nem működik vagy rosszul jelenik meg.

## Licenc

- **Kód** (`index.html`, `tools/`, CI): [MIT](LICENSE).
- **Adatok** (`data/*.js`): a megjelölt forrásokból (erdőgazdaságok közzétételei, NÉBIH Erdőtérkép) összeállított kivonat. A jogok a forrásoknál maradnak, a további felhasználásra az ő feltételeik vonatkoznak. Az MIT licenc az adatokra nem terjed ki.
- **Harmadik fél elemei:** Leaflet (BSD-2), Source Sans 3 (SIL OFL 1.1), Noto Emoji ikon (Apache 2.0). Részletek: [NOTICE](NOTICE), a licencszövegek a `vendor/` és a `LICENSES/` mappában.

## Jogi nyilatkozat

Ez nem hivatalos oldal, nem kapcsolódik az érintett erdőgazdaságokhoz és a NÉBIH-hez. Az adatok a közzétett forrásokból, tájékoztató jelleggel készültek. Hibásak, hiányosak vagy elavultak lehetnek, a tényleges munkák (időjárás, módosított tervek miatt) eltérhetnek. Mértékadó mindig az eredeti forrás. Az oldal és az adatok „ahogy vannak” állapotban, mindenféle garancia nélkül érhetők el. A használatukból, illetve az oldal működéséből vagy működésképtelenségéből eredő károkért felelősséget nem vállalok.

## Adatvédelem

Az oldal nem használ sütit, nincs rajta analitika vagy követés, és nem gyűjt adatot. A böngésző helyi tárolójában (`localStorage`) csak a választott háttértérkép neve marad meg, ez nem kerül sehova. Minden script, stílus és betűtípus a repóból töltődik be. Külső szolgáltatóhoz csak a térkép betöltésekor megy kérés, és ezzel a látogató IP-címe is:
- háttércsempék: Esri (alapértelmezett), illetve választás szerint OpenStreetMap, OpenTopoMap;
- a bekapcsolható erdőrészlet-réteg: NÉBIH Erdőtérkép;
- a bekapcsolható turistaút-réteg: OpenStreetMap.hu;
- az oldalt magát a GitHub Pages szolgálja ki.

A CI ellenőrzi, hogy ne kerüljön be új külső script, stílus vagy betűtípus.

## Megjegyzés

A térkép a közzétett adatokat mutatja, a tényleges munkák ettől eltérhetnek (időjárás, módosított tervek). A fahasználati módok leírása tájékoztató jellegű; a hivatalos nevek, kódok és jogszabályi források a [docs/fahasznalati-modok.md](docs/fahasznalati-modok.md) fogalomtárban vannak.
