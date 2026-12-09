// Kézzel vezetett, megerősített állapotjelzések: ha egy tervezett munkáról megbízható visszajelzés érkezik
// (pl. helyszíni megfigyelés, az erdőgazdaság vagy a hatóság közlése), hogy elvégezték. Formátum és menet: README.md,
// „Állapotjelzések (elvégzett munkák)”. A forrásfájlok frissítése (tools/merge-rows.mjs) ezt a fájlt nem írja felül.
// A „lekerült a forrásból” jelölés NEM jelenti, hogy a munkát elvégezték: ide csak megerősített jelzés kerülhet.
//
// Egy jelzés:
//  {forras:'bp-erdo', reszlet:'Vajta 7 C', ret_id:123456, allapot:'elvegzett', mikor:'2025-11', jelezve:'2026-12-09', megjegyzes:'…'}
//  forras:     a forrás azonosítója (a data/<forrás>.js id mezője)                          – kötelező
//  reszlet:    az erdőrészlet neve pontosan úgy, ahogy a forrásfájlban szerepel                – kötelező
//  ret_id:     NÉBIH RET_ID; ha a név nem illeszkedik, ez alapján keres                         – nem kötelező
//  allapot:    'elvegzett'                                                                      – kötelező
//  mikor:      mikor végezték el: ÉÉÉÉ, ÉÉÉÉ-HH vagy ÉÉÉÉ-HH-NN                                  – nem kötelező
//  jelezve:    a jelzés felvételének napja, ÉÉÉÉ-HH-NN                                          – kötelező
//  megjegyzes: szabad szöveg (a térképen nyilvánosan megjelenik)                                – nem kötelező
ERDO.allapotok([
]);
