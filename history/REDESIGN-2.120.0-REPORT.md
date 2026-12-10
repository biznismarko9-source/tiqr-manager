# TIQR Manager 2.120.0 — Scrape codes číta aj Spam

Tvoja správa:

- *„vies prosim urobit code scraper aj na maily v spame"*

Doteraz scraper Spam nevidel. Pri Gmaile čítal priečinok **All Mail** a Gmail
do neho Spam ani Kôš nedáva. Pri iných schránkach čítal len doručenú poštu.
Presale mail, ktorý Gmail hodil do Spamu, sa tak nikdy nenašiel. Teraz sa
číta aj Spam.

---

## Ako to funguje

- **Scrape codes → Read Spam too**: nové zaškrtávadlo, predvolene zapnuté.
  TIQR si ho pamätá. Keď ho vypneš, číta sa ako doteraz, bez Spamu.
- **Emails to read** platí pre Spam aj zvyšok spolu. Pri 100 prečíta 100
  najnovších mailov, nech sú v ktoromkoľvek priečinku.
- Kód z mailu v Spame má sivý odznak **Spam**. Mail bez kódu zo Spamu má v
  zozname „Spam ·“.
- V súhrne nad tabuľkou je napríklad „5 of 1,240 mails matched (3 in Spam)“.
- Spam sa len **číta**. Nič sa z neho nepresúva, neoznačí ako prečítané ani
  nezmaže, rovnako ako pri ostatných mailoch.
- Ak sa ten istý mail nájde v Spame aj inde, kód z neho sa zoberie len raz.

## Keď Spam nevidno

Gmail môže mať Spam pre IMAP skrytý. Vtedy pod výsledkami uvidíš žltú
poznámku *„No Spam folder over IMAP, so Spam was not read“* s radou:
v Gmaile **Settings → See all settings → Labels** a pri **Spam** zaškrtni
**Show in IMAP**. Zvyšok schránky sa prečíta aj tak.

Tlačidlo **Test** pri schránke (Settings → Integrations → Scrape codes) teraz
hlási aj Spam, napr. „12,345 mails in [Gmail]/All Mail and 40 in
[Gmail]/Spam“. Keď Spam nenájde, povie to rovno tam.

## Čo skontrolovať po aktualizácii

- Scrape codes → je tam **Read Spam too** a je zaškrtnuté.
- Pri každej schránke klikni na **Test**. Mala by hlásiť aj Spam.
- Daj Scrape na niečo, čo máš v Spame. Kód má mať odznak **Spam**.

## Popri tom

Pri užšom okne prechádzal dátum v stĺpci **Received** do stĺpca **From**.
Teraz sa zalomí do dvoch riadkov.

## Technicky

- `code_scrape.rs`: Spam je priečinok so značkou `\Junk`, inak podľa mena
  (Spam, Junk, Junk Email, Bulk…). Kôš sa nečíta nikdy.
- Maily z oboch priečinkov idú do jedného poradia podľa času doručenia
  a duplikáty sa vyradia podľa Message-ID.
- Chyba v Spame nezhodí celú schránku: zvyšok sa prečíta a dôvod je
  v poznámke.
- Testy: `cargo test` (code_scrape 30, z toho 6 nových so simulovaným
  Gmail serverom so Spamom), `npm test` 64, tsc, `npm run build`. Obrazovku
  som pozrel v prehliadači pri šírkach 900 až 1366 px, svetlú aj tmavú.
- Na skutočnej schránke som to vyskúšať nemohol, nemám k nej prístup.
