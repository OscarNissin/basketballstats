# Koripallotilastot (basketballstats)

Koripallo-ottelun tilastointi selaimessa: heitot kenttäkuvaan, levypallot, syötöt, riistot, menetykset ja virheet,
box score, heittokartta ja tapahtumaloki. Toimii ilman verkkoa (PWA), tiedot tallentuvat laitteelle.

- Osoite: https://stats.pilke.dev/ (vanha https://oscarnissin.github.io/basketballstats/ ohjataan uuteen)
- Julkaisu: Cloudflare (static assets). Yhdistäminen `main`-haaraan julkaisee sivuston; työ haaroissa ja pull requesteina.

## Rakenne

| Tiedosto | Sisältö |
|---|---|
| `index.html` | koko sovellus (HTML, CSS, JS, upotetut Barlow-fontit) |
| `sw.js` | offline-välimuisti (vaihda `CACHE`-versio, kun tiedostolista muuttuu) |
| `manifest.webmanifest`, `icon-*.png`, `apple-touch-icon.png` | asennettava sovellus |

## Tietosuoja

Ottelun tiedot (joukkueet, pelaajien numerot ja nimet, tapahtumat) ovat vain selaimen `localStorage`-muistissa
(`bbstats-v1`). Mitään ei lähetetä palvelimelle.
