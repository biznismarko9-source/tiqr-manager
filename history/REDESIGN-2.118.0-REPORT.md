# TIQR Manager 2.118.0 — Detail pullu, poznámky všade, Scrape codes, mobil

Tvoje správy:

- *„ked si to preklikes, vyzera to takto, chcel by som to zmenit tak ako je
  napriklad v tickets alebo events"*
- *„chcel by som notes, keby som vedel pridat, to plati taktiez aj pri events,
  tickets a sales, pridat notes naviac a ked tak to zobrazit vsade tak aby to
  tam pasovalo"*
- *„najdi si na githube tento projekt nech vidis ktora je posledna verzia,
  mala by to byt ta kde bol ten code scraper"*

Toto vydanie obsahuje aj dve veci, ktoré ešte neboli vydané: **Scrape codes**
(10. 11.) a **TIQR v mobile** (27. 10.).

---

## 1. Detail pullu

Klik na pull v zozname (Pulls → Given) už neotvorí vysoké okno so všetkými
poľami. Otvorí sa stránka pullu, rovnako ako pri udalosti alebo objednávke:

- hore kód (napr. SAM-001) a stav (Pending / Not Transferred / Completed),
  vpravo **Edit** a **Delete**,
- pod tým tri karty: počet lístkov, tvoj poplatok (a či je zaplatený),
  dátum eventu (keď sa blíži, je tam aj „Transfer: 2d left"),
- karta s údajmi: **For**, **Seats**, **Platform**, **More info** a
  **Notes**,
- **Progress**: Paid a Transferred odškrtneš priamo tu, aj s dátumom,
  kedy si to odškrtol,
- **Back to pulls** ťa vráti do zoznamu s tým istým hľadaním.

**Edit** je teraz malý formulár: tie isté polia ako predtým, tri v jednom
riadku, bez nadpisov a nápovied. Celý sa zmestí na obrazovku.

Nový pull sa robí ako doteraz (New Pull, viac pullov naraz), mazanie viacerých
naraz tiež ostalo v zozname.

Prijaté pully (Received) sa stále upravujú v okne, majú len nové pole Notes.

## 2. Poznámky

**Pulls.** Pull má nové pole **Notes**, oddelené od **More info**.

> Pozor: stĺpec „Notes" v novom pulle doteraz v skutočnosti zapisoval do
> **More info**. Preto máš napr. „hemlock_molar_6u@icloud.com I PAID IT"
> v jednom poli. Teraz sa ten stĺpec volá **More info** (e-mail) a **Notes**
> je nový stĺpec vedľa neho. Staré záznamy som nemenil. Ak chceš, poznámku
> presuň v Edit z More info do Notes.

Podľa poznámky sa pull dá aj vyhľadať. Do Google Sheets sa poznámka
neposiela (hárok taký stĺpec nemá), ale synchronizácia ju ani neprepíše.

**Events.** Nový event má stĺpec **Notes** (doteraz sa poznámka dala dopísať
až v úprave).

**Tickets a Sales.** New order a New sale poznámku mali už predtým.

**Kde poznámky vidno.** V zoznamoch je pri kóde alebo názve malá ikonka
poznámky. Keď na ňu prejdeš myšou, ukáže celú poznámku. Kde poznámka nie je,
nie je ani ikonka. Ikonka je v:

- Pulls (Given aj Received),
- Events,
- Sales,
- lístkoch v detaile objednávky (poznámka lístka bola doteraz vidno len v
  jeho úprave),
- Inventory, keď je okno úzke a stĺpec Notes je skrytý.

Na detailoch je poznámka celá: detail pullu, objednávky, udalosti a **predaja**
(ten ju doteraz neukazoval vôbec). Keď má niektorý lístok v predaji inú
poznámku ako ostatné, má v tabuľke vlastnú ikonku.

## 3. Scrape codes (presale kódy z mailov)

Bolo hotové 10. 11., ale GitHub vtedy odmietol zmeny prijať (chyba 403) a tá
relácia sa už nedala spustiť. Obnovil som ho z jej záznamu. Všetkých 12
súborov sedí do bajtu s pôvodným stavom.

Ako to používať:

1. **Gmail – heslo aplikácie:** v Google účte zapni dvojstupňové overenie,
   potom **App passwords**, vytvor heslo s názvom „TIQR" a skopíruj 16
   písmen. Bežné heslo cez IMAP nefunguje.
2. **Schránka:** Settings → Integrations → **Scrape codes**. Zadaj e-mail
   a heslo aplikácie, **Add mailbox**, potom **Test**. Ide aj iná pošta cez
   IMAP (napr. Seznam), len zadáš jej server.
3. **Hľadanie:** v menu pod Mail otvor **Scrape codes**, zaškrtni schránky,
   napíš, čo je v predmete (napr. „presale code coldplay"), prípadne
   odosielateľa, koľko mailov (25 až 1000) a aké staré, a klikni **Scrape**.
4. **Výsledok:** kódy od najnovšieho, s tým, komu mail prišiel, kedy a od
   koho. **Copy all codes**, **Copy as table**, **Each code once**. Kód, ktorým
   si TIQR nie je istý, má značku **check** a pod ním riadok z mailu.
5. Ak pri nejakom type mailu kód nenájde, vlož do **Text right before the
   code**, čo je v maile tesne pred kódom (napr. „Your code is").

Je to zadarmo, bez AI. TIQR schránky iba číta (nič neoznačí, nepresunie ani
nezmaže). Heslo ostáva len na tom počítači, nejde do záloh ani synchronizácie.
S ozajstným Gmailom som to skúšať nemohol (prostredie sa na Gmail nepripojí),
prvá ostrá skúška bude u teba. Ak niečo nesedí, pošli mi text hlášky (bez
hesla).

## 4. TIQR v mobile

Rust jadro TIQR beží aj v prehliadači mobilu, s vlastnou databázou v telefóne
a živou synchronizáciou cez Firebase. GitHub ho pri každom vydaní zostaví.
Na tvoju adresu sa nahrá až vtedy, keď sú v GitHube dva kľúče od Cloudflare
(`CLOUDFLARE_API_TOKEN` a `CLOUDFLARE_ACCOUNT_ID`). Postup ti poslala relácia
27. 10. Bez nich sa stránka zostaví, ale nikam nenahrá.

## 5. Čo skontrolovať po aktualizácii

- Pulls → klikni na pull → otvorí sa stránka pullu.
- Edit → zmeň Notes → Save → poznámka je na stránke aj ako ikonka v zozname.
- New Pull → stĺpce **More info** a **Notes**.
- Sales → otvor predaj s poznámkou → Notes je v karte hore.
- Scrape codes podľa časti 3.

## 6. Technicky

- Migrácia **049**: `notes` v `pulls` a `pulls_received`. Ďalšia migrácia je
  050.
- `cargo test` 1645 prešlo (4 ignorované ako doteraz), `npm test` 61, tsc,
  oba buildy, kontrola mobilnej verzie pre WebAssembly.
- Obrazovky som skontroloval v prehliadači so skúšobnými dátami, svetlý aj
  tmavý režim.
