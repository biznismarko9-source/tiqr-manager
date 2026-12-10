# TIQR Manager 2.121.0 — Scrape codes do 5000 mailov

Tvoja správa:

- *„pridaj citanie do 5000 mailov"*

## Čo sa zmenilo

- **Scrape codes → Emails to read** ponúka nové možnosti **2500** a
  **5000**. Doteraz bolo najviac 1000.
- Platí to pre každú schránku zvlášť a Spam sa ráta do toho istého počtu.
- Pri viac ako 1000 mailoch pod políčkom uvidíš, že to potrvá pár minút.
  Priebeh je vidno pri tlačidle Stop a **Stop** funguje kedykoľvek. Čo sa
  dovtedy prečítalo, ostane vo výsledkoch.
- Aby sa 5000 mailov naozaj našlo, TIQR teraz prezrie až 100 000 hlavičiek
  (odosielateľ a predmet). Doteraz to bolo 25 000.

## Je to bezpečné pre Gmail?

Gmail dovolí cez IMAP stiahnuť asi 2,5 GB za deň. Bežný presale mail má
okolo 50 až 150 kB, takže 5000 mailov je rádovo stovky MB. Prílohy a obrázky
sa nesťahujú celé, z každého mailu sa číta najviac 1 MB.

## Vydanie

Verzia 2.120.0 (Spam) sa ešte nezostavila, lebo jej tag nie je na GitHube.
**2.121.0 obsahuje aj ju**, takže zip 2.120.0 už nepotrebuješ. Keby si ho
predsa spustil, sám sa zastaví, lebo na GitHube je novšia verzia.

## Technicky

- `code_scrape.rs`: `MAX_LIMIT` 1000 → 5000, `MAX_LOOKED_AT` 25 000 →
  100 000. Dávky sú rovnaké (250 hlavičiek, 20 mailov naraz).
- Nový test: 1200 mailov, prečíta 1100, najnovšie prvé. `cargo test`
  code_scrape 31, `npm test` 64, tsc, `npm run build`.
