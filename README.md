# Koripallotilastot (basketballstats)

Koripallo-ottelun tilastointi selaimessa: heitot kenttäkuvaan, levypallot, syötöt, riistot, menetykset ja virheet,
box score, heittokartta, ottelun toisto ja tapahtumaloki. Valikon Päätä ottelu lukitsee kirjauksen (myös jaetun ottelun muilla
laitteilla) ja tarjoaa tallennuksen, toiston ja tilastot; kirjausta voi jatkaa. Toimii ilman verkkoa (PWA), tiedot tallentuvat laitteelle.

- Osoite: https://stats.pilke.dev/ (vanha https://oscarnissin.github.io/basketballstats/ ohjataan uuteen)
- Julkaisu: Cloudflare (static assets). Yhdistäminen `main`-haaraan julkaisee sivuston; työ haaroissa ja pull requesteina.

## Rakenne

| Tiedosto | Sisältö |
|---|---|
| `index.html` | koko sovellus (HTML, CSS, JS, upotetut Barlow-fontit) |
| `src/core/game.js` | ottelun laskenta ja muutokset (`applyOp`) ilman DOMia; testit `tests/game.test.js` |
| `src/app/sync.js`, `src/app/config.js` | ottelun jakaminen usean laitteen kesken (Supabase); testit `tests/sync.test.js` |
| `supabase/migrations/` | jakamisen tietokanta; SQL-testit `tests/migrations/` |
| `qrcode.js` | qrcode-generator 1.4.4 (MIT), vendoroitu muuttamattomana liittymislinkin QR-koodia varten |
| `sw.js` | offline-välimuisti (vaihda `CACHE`-versio, kun tiedostolista muuttuu) |
| `manifest.webmanifest`, `icon-*.png`, `apple-touch-icon.png` | asennettava sovellus |

## Tietosuoja

Ottelun tiedot (joukkueet, pelaajien numerot ja nimet, tapahtumat) ovat selaimen `localStorage`-muistissa
(`bbstats-v1`). Palvelimelle ne lähtevät vain, kun ottelu jaetaan toiselle laitteelle (valikko → Jaa ottelu):

- Jaetun ottelun tiedot ja muutokset tallentuvat Supabase-projektiin "tilastot". Ottelu poistetaan, kun sitä ei ole
  muutettu 30 päivään (`daily_cleanup`, pg_cron).
- Ottelun tunnistaa vain jakoavaimesta, joka tallennetaan tiivisteenä. Avain kulkee liittymislinkin `#`-osassa,
  joten se ei lähde palvelimelle sivun latauksessa. Kuka tahansa linkin saanut voi kirjata otteluun.
- Tauluihin ei ole pääsyä API:sta; vain funktiot `share_game`, `join_game`, `push_ops` ja `pull_ops`. Toiselta laitteelta
  tulevat muutokset tarkistetaan ennen käyttöä (`checkOp`).
- Jakamisen tila on laitteella avaimessa `bbstats-sync`.

## Tarkistukset

- `tests/run.sh`: logiikka- ja synkronointitestit (node --test)
- `tests/typecheck.sh`: tyyppitarkistus (TypeScript, JSDoc)
- `tests/migrations.sh`: migraatiot ja SQL-testit tyhjässä Postgresissa (Docker; macOS: `colima start`)

Uusi migraatio ajetaan Supabasen SQL Editorissa ennen yhdistämistä `main`-haaraan; pushattuja migraatioita ei muuteta.
