// PDF-táblázat → fakitermelési sorok a nebih-export.js ROWS-ához
// ---------------------------------------------------------------
// Több erdőgazdaság a tervezett munkáit PDF-táblázatban teszi közzé. Ez a szkript a táblázat sorait
// ugyanolyan JSON-sorokká alakítja, mint a mymaps-kml-export.js és a powerbi-export.js (g: null, vagyis
// a részlethatárt a NÉBIH adja).
//
// Használat (Node 18+, függőség nélkül):
//   node tools/pdf-table-export.mjs <preset> <PDF-fájl vagy pdftotext-kimenet> [kimenet.json] [--nyers nyers.json]
//   preset: bp-erdo | verteserdo | bakonyerdo | dalerd | eszakerdo | gemenc | gyulaj | ipolyerdo | kaeg | kaszo | kefag | nefag | nyirerdo | pilisi-parkerdo | sefag | szherdeszet | vadex | verga | zalaerdo
//  1. Töltsd le a PDF-et (a link a data/<forrás>.js „pdf” mezőjében van).
//  2. Futtasd a szkriptet. A PDF szövegét az Xpdf 4-es pdftotext „-table” módja olvassa ki, mert az a többsoros
//     cellákat is a helyükön tartja (a Poppler pdftotext-jében nincs ilyen mód, a „-layout” elcsúsztatja a sorokat).
//     A Git for Windows tartalmazza (mingw64/bin/pdftotext.exe), máshol: https://www.xpdfreader.com/download.html
//     Ha a pdftotext nincs a PATH-on, előre is kiolvashatod: pdftotext -enc UTF-8 -table forras.pdf forras.txt
//  3. A kimenetet (alapból a képernyőre, vagy a megadott fájlba) add meg ROWS-ként a nebih-export.js-ben.
//     A --nyers fájlba a táblázat minden értelmezett sora kerül, a forrás saját védettségi, Natura 2000- és
//     területadataival együtt (a NÉBIH-hel való összevetéshez, l. README, „Új forrás vagy frissítés” 8.).
// A szkript minden sort ellenőriz: ha egy adatsort (amelyben terület van) nem tud értelmezni, ha egy részlet neve
// nem „Település tag részlet” alakú, vagy ha ismeretlen fahasználati módot talál, hibával leáll, így a formátum
// változása nem marad észrevétlen. A táblázaton kívüli szövegeket (cím, lábjegyzet, magyarázat) kihagyja, de a
// végén kiírja: ezekben a forrás kiegészítő információi lehetnek, érdemes átolvasni őket.

import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

// Erdőrészlet-név: „Település tag részlet”, a részlet lehet több betű és alrészlet is (pl. „Buják 59 ÚT 1”, „Győr 564 CE 2”)
const NEV = String.raw`\S.*?\d+\s*[A-ZÁÉÍÓÖŐÚÜŰ]+(?:\s*\d+)?`;
const NEV_OK = /^\S.*? \d+ [A-ZÁÉÍÓÖŐÚÜŰ]+(?: \d+)?$/;            // a kész név (szóközök összevonva)
const RESZLET = String.raw`[A-ZÁÉÍÓÖŐÚÜŰ]+(?:\s+\d+)?`;           // külön oszlopban: „B”, „ÚT 1”, „G 2”
const SZAM = String.raw`\d+(?:,\d+)?`;
const VEDETT = String.raw`(?:[Nn]em|[Hh]elyi|[Ff]okozottan)?\s*[Vv]édett`;   // nem / helyi / fokozottan védett, a szóközök változók
const ha = v => Number(v.replace(',', '.')).toLocaleString('hu-HU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ha';
const szam = v => v == null ? null : Number(v.replace(',', '.'));
const erintett = r => r.erintett ? { 'Érintett terület (forrás)': ha(r.erintett) } : null;
const helyi = r => /^helyi/i.test(r.vedett || '') ? { 'Védettség (forrás)': 'helyi védett' } : null;

// Preset mezői:
//  sor        egy adatsor mintája; a nevesített csoportok: nev (vagy kozseg + tag + reszlet), mod, terulet, erintett,
//             vedett, natura, befejezes, és a forrás saját mezői
//  adatsor    az adatsorok felismerése (alapból: van benne tizedes terület); ami ilyen, annak illenie kell a „sor”-ra
//  fejlec     kihagyandó sorok (a fejléc ismétlődő részei, ha tizedes szám van bennük, vagy ha zavarnák a folytatást)
//  folytatas  a mező neve, amelyhez a behúzott folytatósor (többsoros cella) hozzáfűzendő
//  nevFolytatas  ha egy sor neve csonka (a részletjel a következő sorba tört), az ilyen mintájú sort hozzáfűzi
//  javit      a forrás elírásai, rövidítései → a NÉBIH-ben használt alak (a név eleje, pl. településnév, vagy a teljes név)
//  codes      a forrás saját elnevezése → hivatalos kód (a hivatalos kódot és nevet nem kell felsorolni)
//  szuro      csak ezek a sorok kellenek
//  tobbMod    egy részlet több sorban, több fahasználati móddal is szerepelhet; a szkript egy sorba vonja (l. osszevon)
//  ellenoriz  soronkénti egyedi ellenőrzés (hibaszöveg vagy null)
//  extra      a forrás saját adatai a felugró ablakba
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
    extra: erintett
  },
  verteserdo: {
    // Erdőrészlet neve | Használati mód | Státusz | Várható befejezés | Teljes terület (ha) | Érintett terület (ha) | Natura 2000 | Védettségi fok
    sor: new RegExp(String.raw`^(?<nev>${NEV})\s{2,}(?<mod>[^\d\s].*?)\s{2,}(?<statusz>[A-ZÁÉÍÓÖŐÚÜŰ]{3,})\s+(?:(?<befejezes>\d{4}\.\d{2}\.\d{2})\s+)?(?<terulet>${SZAM})\s+(?<erintett>${SZAM})\s+(?<natura>IGEN|NEM)\s+(?<vedett>(?:Nem védett|Védett|Fokozottan védett))$`),
    fejlec: [/^Erdőrészlet neve,/, /^Helység \/ tag/, /^Teljes\s+Érintett\s+Natura$/, /^része$/],
    codes: { 'Egészségügyi termelés': 'EÜ', 'Bontóvágás': 'BIZ-BONT' },
    // A folyamatban lévő munkák a Google Saját térképen is fent vannak, saját határvonallal (mymaps-kml-export.js);
    // a PDF-ből csak a még el nem kezdett („TERV”) sorok kellenek.
    szuro: r => r.statusz === 'TERV',
    extra: r => ({ 'Státusz': r.statusz.charAt(0) + r.statusz.slice(1).toLowerCase(), 'Érintett terület (forrás)': ha(r.erintett) })
  },
  bakonyerdo: {
    // Község | Tag | Részlet | Erdőrészlet teljes területe | Érintett terület | Redukált terület* | Fakitermelés módja |
    // Védettségi kategória | Natura 2000 hálózat része | Megjegyzés**
    // A redukált terület csak véghasználatnál van kitöltve; a „Fokozottan védett” és az „Igen” egybeolvadhat.
    sor: new RegExp(String.raw`^(?<kozseg>\S.*?)\s{2,}(?<tag>\d+)\s+(?<reszlet>${RESZLET})\s{2,}(?<terulet>${SZAM})\s+(?<erintett>${SZAM})(?:\s+(?<redukalt>${SZAM}))?\s+(?<mod>[A-ZÁÉÍÓÖŐÚÜŰ][^\d]*?)\s{2,}(?<vedett>${VEDETT})\s*(?<natura>Igen|Nem)(?:\s{2,}(?<megjegyzes>\S.*))?$`),
    codes: { 'Egészségügyi termelés': 'EÜ', 'Fokozatos felújítóvágás bontása': 'FVB',
             'Fokozatos felújítóvágás végvégása': 'FVV', 'Fokozatos felújítóvágás végvágása': 'FVV',
             'Haszonvétel - Fekvő fa felkészítés': 'BIZ-FEKVO' },
    tobbMod: true,
    ellenoriz: r => r.megjegyzes && r.megjegyzes !== 'Gyűjtés' ? `ismeretlen megjegyzés: „${r.megjegyzes}”` : null,
    // a PDF eleji értelmezés szerint: a redukált terület „az erdőrészletben kivágott fák által elfoglalt terület”,
    // a „Gyűjtés” megjegyzés pedig azt jelenti, hogy a korábbi fakitermelés után már csak lakossági fagyűjtés folyik
    extra: r => ({ ...erintett(r), ...helyi(r), ...(r.redukalt ? { 'Redukált terület (forrás)': ha(r.redukalt) } : {}),
                   ...(r.megjegyzes === 'Gyűjtés' ? { 'Megjegyzés (forrás)': 'Gyűjtés: a korábbi fakitermelés után már csak lakossági fagyűjtés' } : {}) })
  },
  eszakerdo: {
    // Erdőrészlet hármas azonosítója (Község Tag Részlet) | Erdőrészlet területe (ha) | Fakitermeléssel érintett terület (ha) |
    // Fakitermelés módja | Országosan védett természeti terület (védett / nem védett) | Natura 2000 hálózat része (igen/nem)
    // A részletjel néhol szóköz nélkül áll („Bánhorváti 29M”), ezt a nevNorm igazítja.
    sor: new RegExp(String.raw`^(?<nev>${NEV})\s{2,}(?<terulet>${SZAM})\s+(?<erintett>${SZAM})\s+(?<mod>[a-záéíóöőúüű][^\d]*?)\s{2,}(?<vedett>${VEDETT})\s+(?<natura>[Ii]gen|[Nn]em)$`),
    codes: { 'egészségügyi termelés': 'EÜ', 'fokozatos felújítóvágás': 'BIZ-FV' },
    tobbMod: true,
    extra: erintett
  },
  gyulaj: {
    // Erdőrészlet | teljes terület | érintett terület | fakitermelés módja (NÉBIH-kód) | Védettség (NV, V) | Natura 2000
    sor: new RegExp(String.raw`^(?<nev>\S.*?\d+\s*\/?\s*[A-ZÁÉÍÓÖŐÚÜŰ]+(?:\s+\d+)?)\s{2,}(?<terulet>${SZAM})\s+(?<erintett>${SZAM})\s+(?<mod>[A-ZÁÉÍÓÖŐÚÜŰ]{2,5})\s+(?<vedett>NV|V|FV)\s+(?<natura>IGEN|NEM)$`),
    codes: {},
    extra: erintett
  },
  ipolyerdo: {
    // Erdészet | Község, tag, erdőrészlet | Erdőrészlet teljes területe (ha) | Érintett terület (ha) | Fakitermelés módja |
    // Védettségi kategória | NATURA 2000 hálózat része
    sor: new RegExp(String.raw`^(?<erdeszet>\S.*?Erdészet)\s{2,}(?<nev>\S.*?\d+\s*${RESZLET})\s{2,}(?<terulet>${SZAM})\s+(?<erintett>${SZAM})\s+(?<mod>[a-záéíóöőúüű][^\d]*?)\s{2,}(?<vedett>${VEDETT})\s+(?<natura>igen|nem)$`),
    // rövidítések és elírások; a NÉBIH-ben a részlet teljes területe mindegyiknél egyezik a forráséval (2026. 12. 09.)
    javit: { 'S.tarján-Zagyvaróna': 'Salgótarján-Zagyvaróna', 'Bt-Kisterenye': 'Bátonyterenye-Kisterenye', 'Szanada': 'Szanda',
             'Diójenő': 'Diósjenő', 'Perócsény': 'Perőcsény', 'Vizsás': 'Vizslás' },
    codes: { 'egészségügyi termelés': 'EÜ', 'felújító vágás bontás': 'FVB', 'felújító vágás végvágás': 'FVV',
             'faanyag felkészítés': 'FFK', 'vágástértakarítás': 'VÁT' },
    tobbMod: true,
    extra: r => ({ 'Erdészet': r.erdeszet, ...erintett(r), ...helyi(r) })
  },
  kaeg: {
    // Község | Tag | Részlet | Erdőrészlet teljes területe | Érintett terület | Fakitermelés módja | Védettségi kategória |
    // Natura 2000 hálózat része | Faállománytípus
    sor: new RegExp(String.raw`^(?<kozseg>\S.*?)\s{2,}(?<tag>\d+)\s+(?<reszlet>${RESZLET})\s{2,}(?<terulet>${SZAM})\s+(?<erintett>${SZAM})\s+(?<mod>[a-záéíóöőúüű][^\d]*?)\s{2,}(?<vedett>${VEDETT})\s{2,}(?<natura>igen|nem)\s{2,}(?<allomany>\S.*)$`),
    codes: { 'egészségügyi termelés': 'EÜ', 'szállaló vágás': 'SZV', 'korábbi fakitermelés faanyagának felkészítése': 'FFK',
             'fekvő fa és gally gyűjtése': 'BIZ-FEKVO' },
    tobbMod: true,
    extra: r => ({ ...erintett(r), ...helyi(r), 'Faállománytípus (forrás)': r.allomany })
  },
  'pilisi-parkerdo': {
    // Község, tag, részlet | Erdőrészlet teljes területe (ha) | Érintett terület (ha) | Fakitermelés módja | Védettségi kategória | NATURA 2000
    sor: new RegExp(String.raw`^(?<nev>${NEV})\s{2,}(?<terulet>${SZAM})\s+(?<erintett>${SZAM})\s+(?<mod>[A-ZÁÉÍÓÖŐÚÜŰ][^\d]*?)\s{2,}(?<vedett>${VEDETT})\s+(?<natura>IGEN|NEM)$`),
    javit: { 'Veresegyház 6 C': 'Veresegyház 6 C 2', 'Veresegyház 6 E': 'Veresegyház 6 E 2' },
    codes: { 'Egészségügyi termelés': 'EÜ', 'Fekvő fa felkészítése': 'BIZ-FEKVO' },
    tobbMod: true,
    extra: erintett
  },
  sefag: {
    // Erdőrészlet (azonosító = név) | Használati mód (saját számkód = név) | Natura 2000 (RÉSZE, NEM) | Védettség (V, NV, FV) |
    // Teljes terület | Érintett terület. A hosszú nevek részletjele a következő sorba törhet; a terület néhol üres.
    sor: new RegExp(String.raw`^(?<azon>E\d{10})\s+=\s+(?<nev>\S.*?)\s{2,}(?<kod>\d{2})\s+=\s+(?<mod>\S.*?)(?:\s{2,}(?<natura>RÉSZE|NEM)\s+(?<vedett>V|NV|FV))?(?:\s+(?<terulet>${SZAM})\s+(?<erintett>${SZAM}))?$`),
    adatsor: /^E\d{10}\s/,
    nevFolytatas: /^[^\d,=]*?(?:\d+\s*)?[A-ZÁÉÍÓÖŐÚÜŰ]{0,3}(?:\s+\d+)?$/,
    javit: { 'Barcs- Somogytarnóc a': 'Barcs-Somogytarnóca', 'Barcs-Somogytarnóc a': 'Barcs-Somogytarnóca', 'Kők út': 'Kőkút' },
    codes: { 'Cserje kitermelés': 'CSK', 'Fekvő gally gyűjtése': 'FGÁ', 'Fekvő fa felkészítése': 'BIZ-FEKVO' },
    tobbMod: true,
    // az azonosító: E + helységkód (4) + tag (3) + részletjel (2; A = 01 … Z = 26, a többbetűs jelek külön kódot kapnak) + alrészlet (1)
    ellenoriz: r => { const m = r.nev.match(/ (\d+) ([A-ZÁÉÍÓÖŐÚÜŰ]+)(?: (\d+))?$/), tag = +r.azon.slice(5, 8), jel = +r.azon.slice(8, 10), al = +r.azon.slice(10);
      if (!m) return null;
      if (+m[1] !== tag || +(m[3] || 0) !== al || (/^[A-Z]$/.test(m[2]) && m[2].charCodeAt(0) - 64 !== jel)) return `a név nem egyezik az azonosítóval (${r.azon})`;
      return null; },
    extra: erintett
  },
  vadex: {
    // Község | Tag | Részlet | Erdőrészlet teljes területe (ha) | Érintett terület (ha) | Fakitermelés módja | Védettségi kategória | Natura 2000
    sor: new RegExp(String.raw`^(?<kozseg>\S.*?)\s{2,}(?<tag>\d+)\s+(?<reszlet>${RESZLET})\s{2,}(?<terulet>${SZAM})\s+(?<erintett>${SZAM})\s+(?<mod>[A-ZÁÉÍÓÖŐÚÜŰ][^\d]*?)\s{2,}(?<vedett>${VEDETT})\s+(?<natura>Igen|Nem)$`),
    codes: { 'Egészségügyi termelés': 'EÜ', 'Akác tarvágás': 'TRV' },
    extra: erintett
  },
  dalerd: {
    // Azonosító (Név) | Teljes terület (ha) | Érintett terület (ha) | Tervezett használati mód | Védettség | Természetességi mutató
    sor: new RegExp(String.raw`^(?<nev>\S.*?\d+\s*\/?\s*[A-ZÁÉÍÓÖŐÚÜŰ]+(?:\s*\d+)?)\s{2,}(?<terulet>${SZAM})\s+(?<erintett>${SZAM})\s+(?<mod>[A-ZÁÉÍÓÖŐÚÜŰ][^\d]*?)\s{2,}(?<vedett>(?:Nem\s+|Fokozottan\s+)?[Vv]édett)\s*\/\s*(?<natura>(?:Nem\s+)?Natura\s*2000-es)\s{2,}(?<termesz>\S.*)$`),
    codes: { 'Egészségügyi termelés': 'EÜ' },
    tobbMod: true,
    extra: r => ({ ...erintett(r), ...(r.termesz ? { 'Természetességi mutató (forrás)': r.termesz } : {}) })
  },
  gemenc: {
    // Védettség | Natura 2000 | erdőrészlet | fahasználati mód | erdőrészlet területe (ha) | fakitermelés érintett területe (ha)
    // Két sornál a teljes terület üres, csak az érintett terület szerepel.
    sor: new RegExp(String.raw`^(?<vedett>${VEDETT})\s+(?<natura>igen|nem)\s+(?<nev>${NEV})\s+(?<mod>[A-ZÁÉÍÓÖŐÚÜŰ0-9-]{2,8})(?:\s+(?<terulet>${SZAM}))?\s+(?<erintett>${SZAM})$`),
    javit: { 'Pöröböly': 'Pörböly' },
    codes: {},
    tobbMod: true,
    extra: erintett
  },
  kaszo: {
    // Község | Tag | Erdőrészlet | Erdőrészlet teljes területe (ha) | Érintett terület (ha) | Fakitermelés módja | Védettségi kategória | NATURA 2000 hálózat része
    sor: new RegExp(String.raw`^(?<kozseg>\S.*?)\s{2,}(?<tag>\d+)\s+(?<reszlet>${RESZLET})\s{2,}(?<terulet>${SZAM})\s+(?<erintett>${SZAM})\s+(?<mod>[A-ZÁÉÍÓÖŐÚÜŰ][^\d]*?)\s{2,}(?<vedett>${VEDETT})\s+(?<natura>Igen|Nem)$`),
    codes: { 'Fokozatos felújítóvágás bontóvágása': 'FVB', 'Fokozatos felújítóvágás végvágása': 'FVV', 'Egészségügyi termelés': 'EÜ' },
    tobbMod: true,
    extra: erintett
  },
  kefag: {
    // Község | Tag | Részlet | Erdőrészlet teljes területe (ha) | Érintett terület (ha) | Fakitermelés módja | Védettségi kategória | NATURA 2000 hálózat igen
    sor: new RegExp(String.raw`^(?<kozseg>\S.*?)\s{2,}(?<tag>\d+)\s+(?<reszlet>[A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű]+(?:\s*\d+)?)\s{2,}(?<terulet>${SZAM})\s+(?<erintett>${SZAM})\s+(?<mod>[a-zA-ZÁÉÍÓÖŐÚÜŰáéíóöőúüű][^\d]*?)\s{2,}(?<vedett>${VEDETT})\s+(?<natura>[Ii]gen|[Nn]em)$`),
    codes: { 'egészségügyi termelés': 'EÜ' },
    tobbMod: true,
    extra: r => ({ ...erintett(r), ...helyi(r) })
  },
  nefag: {
    // Község | Tag, részlet | Teljes terület (ha) | Érintett terület (ha) | Használati mód | Védettségi kategória | NATURA 2000 hálózat részre | Illetékes Nemzeti Park
    sor: new RegExp(String.raw`^(?<kozseg>\S.*?)\s{2,}(?<tag>\d+)\s*\/?\s*(?<reszlet>[A-ZÁÉÍÓÖŐÚÜŰ]+(?:\s*\d+)?)\s{2,}(?<terulet>${SZAM})\s+(?<erintett>${SZAM})\s+(?<mod>[A-ZÁÉÍÓÖŐÚÜŰa-záéíóöőúüű][^\d]*?)\s{2,}(?<vedett>${VEDETT})\s+(?<natura>[Ii]gen|[Nn]em)\s{2,}(?<np>\S.*)$`),
    javit: { 'Kisújszállás 22 F': 'Kisújszállás 22 F 2' },
    codes: { 'Törzs kiválasztó gyérítés': 'TKGY', 'Növedék fokozó gyérítés': 'NFGY', 'Egészségügyi gyérítés': 'EÜ' },
    tobbMod: true,
    extra: r => ({ ...erintett(r), ...helyi(r), ...(r.np ? { 'Illetékes nemzeti park (forrás)': r.np } : {}) })
  },
  nyirerdo: {
    // Erdőrészlet megnevezése | Teljes terület | Érintett terület | Használati mód | Főfafaj | Természetességi kategória | Védettség | Natura 2000 hálózat
    sor: new RegExp(String.raw`^(?<nev>\S.*?\d+\s*\/?\s*[A-ZÁÉÍÓÖŐÚÜŰ]+(?:\s*\d+)?)\s{2,}(?<terulet>${SZAM})\s+(?<erintett>${SZAM})\s+(?<mod>(?:Törzskiválasztó\s+gyérítés|Növedékfokozó\s+gyérítés|Fokozatos\s+felújítóvágás\s+(?:bontása|végvágása)|Egészségügyi\s+(?:termelés|fakitermelés)|[A-ZÁÉÍÓÖŐÚÜŰ][^\d]*?))\s{2,}(?<fafaj>\S.*?)\s{2,}(?<termesz>(?:Természetes|Természetszerű|Természetközeli|Átmeneti|Származék|Kultúr|Faültetvény)[^\d]*?)\s{2,}(?<vedett>${VEDETT})\s+(?<natura>(?:Nem\s+)?[Rr]észe)$`),
    javit: { 'Füklöp': 'Fülöp', 'Debrecen 8/M': 'Debrecen 8 M 1', 'Debrecen 8 M': 'Debrecen 8 M 1' },
    codes: { 'Fokozatos felújítóvágás bontása': 'FVB', 'Fokozatos felújítóvágás végvágása': 'FVV', 'Egészségügyi termelés': 'EÜ' },
    tobbMod: true,
    extra: r => ({ ...erintett(r), ...helyi(r), ...(r.fafaj ? { 'Főfafaj (forrás)': r.fafaj } : {}), ...(r.termesz ? { 'Természetességi kategória (forrás)': r.termesz } : {}) })
  },
  szherdeszet: {
    // Erdészeti Igazgatóság | AZOK | Erdőrészlet | Erdőrészlet területe (ha) | Érintett terület (ha) | Használat módja | Védettség | Natura 2000
    sor: new RegExp(String.raw`^(?<erdeszet>\S.*?Igazgatóság)\s+(?<azok>\d{10})\s+(?<nev>${NEV})\s+(?<terulet>${SZAM})\s+(?<erintett>${SZAM})\s+(?<mod>[A-ZÁÉÍÓÖŐÚÜŰ][^\d]*?)\s{2,}(?<vedett>(?:nem\s+|fokozottan\s+)?védett(?:\s+természeti\s+terület)?)\s{2,}(?<natura>(?:nem\s+)?része\s+a\s+hálózatnak)$`),
    javit: { 'Szgotthárd-Má.újfalu': 'Szentgotthárd-Máriaújfalu', 'Szgotthárd-Rábafüzes': 'Szentgotthárd-Rábafüzes',
             'Kám 1 KI': 'Kám 1 EK', 'Kám 2 KI': 'Kám 2 EK' },
    codes: {},
    tobbMod: true,
    extra: r => ({ 'Erdészet': r.erdeszet, ...erintett(r) })
  },
  verga: {
    // Község | Tag | Részlet | Részlet teljes területe (ha) | Érintett terület (ha) | Fakitermelés módja | Védettség foka | NATURA 2000 hálózat része
    // Néhány sorban „nem védet” elírás szerepel.
    sor: new RegExp(String.raw`^(?<kozseg>\S.*?)\s{2,}(?<tag>\d+)\s+(?<reszlet>[A-ZÁÉÍÓÖŐÚÜŰ]+(?:\s*\d+)?)\s{2,}(?<terulet>${SZAM})\s+(?<erintett>${SZAM})\s+(?<mod>[A-ZÁÉÍÓÖŐÚÜŰ][^\d]*?)\s{2,}(?<vedett>(?:[Nn]em|[Hh]elyi|[Ff]okozottan)?\s*[Vv]édett?)\s+(?<natura>[Ii]gen|[Nn]em)$`),
    javit: { 'Dudar 15 H': 'Dudar 15 H 1' },
    codes: { 'Egészségügyi termelés': 'EÜ', 'Fokozatos felújítóvágás bontás': 'FVB', 'Fokozatos felújítóvágás végvágás': 'FVV' },
    tobbMod: true,
    extra: r => ({ ...erintett(r), ...helyi(r) })
  },
  zalaerdo: {
    // Erdőrészlet neve | Teljes terület(ha) | Érintett terület(ha) | Fakitermelés módja | Védettség foka | Natura 2000 érintettség
    sor: new RegExp(String.raw`^(?<nev>${NEV})\s{2,}(?<terulet>${SZAM})\s+(?<erintett>${SZAM})\s+(?<mod>[A-ZÁÉÍÓÖŐÚÜŰ][^\d]*?)\s{2,}(?<vedett>(?:Nem\s+|Fokozottan\s+)?[Vv]édett(?:\s+természeti)?\s+terület)\s+(?<natura>IGEN|NEM)$`),
    codes: { 'Készletgondozó használat (szálalás)': 'KGH', 'Fekvő fa felkészítése': 'BIZ-FEKVO' },
    tobbMod: true,
    extra: r => ({ ...erintett(r), ...helyi(r) })
  }
};

// Hivatalos (NÉBIH) fakitermelési és haszonvételi kódok → név; a térkép MODES kulcsai (docs/fahasznalati-modok.md)
const OFFICIAL = { TI: 'Tisztítás', TKGY: 'Törzskiválasztó gyérítés', NFGY: 'Növedékfokozó gyérítés', HGY: 'Haszonvételi gyérítés',
  'EÜ': 'Egészségügyi fakitermelés', ET: 'Egyéb termelés', KGH: 'Készletgondozó használat', SZV: 'Szálalóvágás',
  FVB: 'Felújító vágás bontó vágása', FVV: 'Felújító vágás végvágása', TRV: 'Tarvágás',
  'VÁT': 'Erdőfelújítás érdekében végzett vágástakarítás', 'ÁP': 'Erdősítés érdekében végzett ápolás',
  'BEFÁP': 'Befejezett ápolás során végzett ápolóvágás', FFK: 'Faanyag felkészítése', 'FGÁ': 'Fekvő gally gyűjtése, nyesés',
  CSK: 'Cserje kitermelése', TK: 'Tuskó termelése' };
const EXTRA_KEYS = ['BIZ-BONT', 'BIZ-SZA', 'BIZ-FV', 'BIZ-FEKVO'];   // bizonytalan besorolás: a térképen használt, nem hatósági kulcsok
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

// Ha egy részlet több fahasználati móddal is szerepel, a térképen egy sora lesz: a fő mód a fokozottabb fakitermelés,
// erősebbtől a gyengébbig (az EÜ a véghasználatok után, a nevelővágások előtt), azonos módnál a nagyobb
// érintett terület. A többi mód a „Megjegyzés” mezőbe kerül.
const ERŐSSÉG = ['TRV', 'FVV', 'BIZ-FV', 'FVB', 'SZV', 'BIZ-SZA', 'BIZ-BONT', 'EÜ', 'KGH', 'NFGY', 'TKGY', 'TI', 'HGY',
  'ET', 'VÁT', 'FFK', 'FGÁ', 'CSK', 'TK', 'BEFÁP', 'ÁP', 'BIZ-FEKVO'];
const modNev = r => OFFICIAL[r.haszn] || r.mod;
const osszevon = csoport => {
  const s = [...csoport].sort((a, b) => ERŐSSÉG.indexOf(a.haszn) - ERŐSSÉG.indexOf(b.haszn) || (szam(b.erintett) ?? 0) - (szam(a.erintett) ?? 0));
  const fo = s[0], tobbi = s.filter(r => r.haszn !== fo.haszn).filter((r, i, a) => a.findIndex(q => q.haszn === r.haszn) === i);
  if (tobbi.length) fo.x = { ...(fo.x || {}), 'Megjegyzés': 'A forrás több fahasználati módot jelöl meg erre az erdőrészletre. A többi: ' +
    tobbi.map(r => modNev(r) + (r.erintett ? ` (${ha(r.erintett)})` : '')).join('; ') };
  return fo;
};

const args = process.argv.slice(2), ni = args.indexOf('--nyers');
const nyersFile = ni >= 0 ? args.splice(ni, 2)[1] : null;
const [presetName, input, output] = args;
const P = PRESETS[presetName];
if (!P || !input) {
  console.error(`Használat: node tools/pdf-table-export.mjs <${Object.keys(PRESETS).join(' | ')}> <PDF vagy pdftotext-kimenet> [kimenet.json] [--nyers nyers.json]`);
  process.exit(2);
}
let text;
if (/\.pdf$/i.test(input)) {
  try { text = execFileSync('pdftotext', ['-enc', 'UTF-8', '-table', input, '-'], { encoding: 'utf8', maxBuffer: 64 << 20 }); }
  catch (e) { console.error(`A pdftotext futtatása nem sikerült (${e.message.split('\n')[0]}). Xpdf 4-es pdftotext kell a PATH-on, l. a fájl elején.`); process.exit(2); }
} else text = readFileSync(input, 'utf8');

const javit = n => { for (const [k, v] of Object.entries(P.javit || {})) if (n === k || n.startsWith(k + ' ')) return v + n.slice(k.length); return n; };
// „22/B” → „22 B”, „82C” → „82 C”, „C2” → „C 2”
const nevNorm = n => javit(n.replace(/\s+/g, ' ').trim())
  .replace(/(\d+) ?\/? ?([A-ZÁÉÍÓÖŐÚÜŰ]+) ?(\d+)?$/, (m, t, r, a) => `${t} ${r}${a ? ' ' + a : ''}`);
// csonka a név, ha nem „Település tag részlet” alakú, vagy ha az egyedi ellenőrzés (pl. a SEFAG-azonosító) szerint hiányzik a vége
const csonka = r => !NEV_OK.test(nevNorm(r.nev)) || !!(P.ellenoriz && P.ellenoriz({ ...r, nev: nevNorm(r.nev) }));
const adatsor = l => P.adatsor ? P.adatsor.test(l) : /\d,\d/.test(l);
const sorok = [], hibak = [], kihagyott = new Map();
for (const raw of text.split(/\r?\n|\f/)) {
  const l = raw.replace(/\s+$/, ''), t = l.trim();
  if (!t || (P.fejlec || []).some(re => re.test(t))) continue;
  const elozo = sorok[sorok.length - 1];
  const m = t.match(P.sor);
  if (m) {
    const r = Object.fromEntries(Object.entries(m.groups).map(([k, v]) => [k, v == null ? null : v.replace(/\s+/g, ' ').trim()]));
    if (r.nev == null && r.kozseg) r.nev = `${r.kozseg} ${r.tag} ${r.reszlet.toUpperCase()}`;
    sorok.push(r);
    continue;
  }
  if (/^\s/.test(l) && P.folytatas && elozo && !/\s{2,}/.test(t)) { elozo[P.folytatas] += ' ' + t; continue; }   // többsoros cella
  if (P.nevFolytatas && elozo && csonka(elozo) && P.nevFolytatas.test(t)) {             // tört részletnév
    elozo.nev = elozo.nev.endsWith('-') ? elozo.nev + t : elozo.nev + ' ' + t; continue;
  }
  if (adatsor(t)) { hibak.push(`nem értelmezhető sor: „${l}”`); continue; }
  kihagyott.set(t.replace(/\s+/g, ' '), (kihagyott.get(t.replace(/\s+/g, ' ')) || 0) + 1);
}
for (const r of sorok) {
  r.nev = nevNorm(r.nev);
  if (!NEV_OK.test(r.nev)) hibak.push(`nem „Település tag részlet” alakú név: „${r.nev}”`);
  const h = P.ellenoriz && P.ellenoriz(r); if (h) hibak.push(`${r.nev}: ${h}`);
}

let rows = sorok.filter(r => !P.szuro || P.szuro(r)).map(r => {
  const haszn = toCode(r.mod, P.codes);
  return { nev: r.nev, haszn, mod: r.mod, erintett: r.erintett, befejezes: r.befejezes ? r.befejezes.replace(/\./g, '-') : null,
           x: withSource(P.extra ? P.extra(r) : null, r.mod, haszn) };
});
const ismeretlen = [...new Set(rows.map(r => r.haszn).filter(h => !isKnown(h)))];
if (ismeretlen.length) hibak.push(`ismeretlen fahasználati mód (a preset codes táblájában kell a hivatalos kódra fordítani): ${ismeretlen.join(', ')}`);
const csoportok = new Map(); for (const r of rows) csoportok.set(r.nev, [...(csoportok.get(r.nev) || []), r]);
const tobbszor = [...csoportok].filter(([, cs]) => cs.length > 1);
if (tobbszor.length && !P.tobbMod) hibak.push(`ismétlődő erdőrészlet: ${tobbszor.map(([n]) => n).join(', ')}`);
if (!rows.length) hibak.push('egyetlen sort sem találtam');
if (hibak.length) { hibak.forEach(h => console.error('HIBA: ' + h)); process.exit(1); }
rows = [...csoportok.values()].map(cs => cs.length > 1 ? osszevon(cs) : cs[0])
  .map(r => ({ nev: r.nev, haszn: r.haszn, befejezes: r.befejezes, g: null, x: r.x }));

const json = JSON.stringify(rows);
if (output) writeFileSync(output, json); else console.log(json);
if (nyersFile) writeFileSync(nyersFile, JSON.stringify(sorok, null, 1));
const db = {}; for (const r of rows) db[r.haszn] = (db[r.haszn] || 0) + 1;
console.error(`${sorok.length} sor a táblázatban, ${rows.length} sor a kimeneten${P.szuro ? ' (szűrve)' : ''}. Módonként: ${JSON.stringify(db)}`);
const tobbMod = tobbszor.filter(([, cs]) => new Set(cs.map(r => r.haszn)).size > 1);   // az azonos módú ismétlés nem kérdéses
if (tobbMod.length) console.error(`Több fahasználati móddal szereplő részletek (egy sorba vonva): ${tobbMod.map(([n, cs]) => `${n} (${cs.map(r => r.haszn).join(', ')})`).join('; ')}`);
if (kihagyott.size) console.error(`A táblázaton kívüli szövegek (kiegészítő információ lehet bennük):\n${[...kihagyott].map(([t, n]) => `  ${n > 1 ? n + '× ' : ''}${t}`).join('\n')}`);
