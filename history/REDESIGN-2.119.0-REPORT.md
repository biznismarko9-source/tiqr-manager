# TIQR Manager 2.119.0 — Dátum vytvorenia pri pulloch

Tvoja správa:

- *„pridaj do pulls taktiez automaticky datum, keby bol ten pull vytvoreny"*

TIQR si tento dátum ukladal pri každom pulle odjakživa, len ho nebolo vidno
(iba po prejdení myšou na kód). Nič nevypĺňaš, dátum sa zapíše sám pri
uložení pullu.

---

## Kde ho uvidíš

- **Pulls → Given aj Received:** nový stĺpec **Created** hneď za kódom
  pullu, napr. `20.11.2026`. Je trochu bledší ako **Event date**, aby si si
  ich nepomýlil. Keď naň prejdeš myšou, ukáže aj čas (`Created 20.11.2026
  10:12`).
- **Detail pullu:** prvý údaj v karte je **Created** s dátumom aj časom.
  Dole na stránke je už len **Last changed** (kedy si pull naposledy
  upravil), a len keď sa líši od vytvorenia.
- **Received pull** (okno úpravy): dole nad tlačidlami „Created …“.

Pri pulloch, ktoré pridala synchronizácia z Google Sheets, je to deň, keď ich
synchronizácia prvýkrát zapísala do TIQR. Hárok vlastný dátum nemá.

Popri tom som opravil drobnosť: dátum pri **Paid** a **Transferred** v detaile
pullu bral svetový čas (UTC), takže keď si niečo odškrtol po polnoci (napr. o
00:30), ukázal predošlý deň. Teraz ukazuje tvoj deň.

## Vydanie

Verziu 2.118.0 GitHub nikdy nezostavil, lebo tag `v2.118.0` sa nedostal
na GitHub. Preto je 2.119.0 prvá aktualizácia po 2.117.0 a obsahuje
všetko z 2.118.0 (detail pullu, poznámky, Scrape codes).

**Zip 2.118.0 už nespúšťaj.** Jeho skript by na GitHube vrátil 2.118.0 cez
novšiu 2.119.0. Spusti len `1-CLICK-UPDATE.bat` zo zipu **2.119.0**. Jeho
skript sa navyše sám zastaví, keď je na GitHube novšia verzia ako v zipe.

## Čo skontrolovať po aktualizácii

- Pulls → stĺpec **Created** v Given aj Received.
- Klik na pull → v karte **Created** s časom.
- Úprava prijatého pullu → dole „Created …“.

## Technicky

- Žiadna migrácia, stĺpec `created_at` je v `pulls` (005) aj `pulls_received`
  (011) od začiatku. Ďalšia migrácia je stále 050.
- `npm test` 64 (3 nové pre formát dátumu a času), tsc, `npm run build`.
- Stĺpec som v prehliadači zmeral pri šírkach okna 1080 až 1920 px:
  nič sa neprekrýva a stránka sa neposúva do strany.
