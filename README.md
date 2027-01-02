# Træningsnav

Træningsapp (PWA) til styrke, løb og rehab — for flere atleter (Simon og Karo), hver med sin egen plan og sine
egne logs. Ét Cloudflare Worker-projekt serverer appen (static assets), API'et (`/api`, Hono) og én MCP-forbindelse
til Claude pr. atlet (`/mcp/<atlet>`). Cloudflare D1 er eneste sandhed; telefonen har en lokal kopi af brugerens egen
træning i IndexedDB, så logning virker uden net. Login sker med passkeys (Face ID).

```
iPhone (PWA) ──► Cloudflare Worker ──► D1
                 ├ static assets (dist/)
                 ├ /api (Hono, passkey-login, session-cookie) ── /api/a/<atlet>/…
Kalender-app ──► ├ /cal/<atlet>/<token>.ics (kalenderfeed pr. atlet)
claude.ai ─────► └ /mcp/<atlet> (MCP, OAuth pr. atlet) ──► KV (OAuth-tokens)
```

**Begreber.** En *bruger* logger ind (Simon, Karo). En *atlet* er den, en plan og logs tilhører (`simon`, `karo`).
*Adgang* kobler bruger og atlet med rollen `ejer` (alt) eller `traener` (se uge, historik og forslag; via Claude læse og
foreslå). Hver bruger er ejer af sin egen atlet og kan give andre trænerrollen. Kun ejeren kan logge og godkende forslag.

## Indhold

1. [Deploy første gang](#deploy-første-gang)
2. [Fase 5: login og flere atleter (udrulning)](#fase-5-login-og-flere-atleter-udrulning)
3. [Fase 6: mål og COROS (udrulning)](#fase-6-mål-og-coros-udrulning)
4. [To brugere: gør klar til Karo (udrulning)](#to-brugere-gør-klar-til-karo-udrulning)
5. [Daglig drift: push til main](#daglig-drift-push-til-main)
6. [Migrationer](#migrationer)
7. [Seed](#seed)
8. [Ny planversion](#ny-planversion)
9. [Lokal udvikling](#lokal-udvikling)
10. [Kalenderfeed](#kalenderfeed)
11. [Claude-connector (MCP)](#claude-connector-mcp)
12. [Brugere, login og deling](#brugere-login-og-deling)
13. [Accepttest på iPhone](#accepttest-på-iphone)
14. [Fejlfinding](#fejlfinding)
15. [Sådan virker det](#sådan-virker-det)
16. [Mål og fremdrift](#mål-og-fremdrift)

## Deploy første gang

Kræver Node 22+, en Cloudflare-konto og adgang til GitHub-repoet. Kommandoerne køres fra en
lokal klon af repoet.

### 1. Hent koden og log ind hos Cloudflare

```sh
git clone https://github.com/SimMatHan/training-plan.git
cd training-plan
npm install
npx wrangler login            # åbner browseren; godkend adgangen
```

### 2. Opret D1-databasen

```sh
npx wrangler d1 create traeningsnav
```

Kommandoen skriver et `database_id` (en uuid). Indsæt det i `wrangler.jsonc` i stedet for
`00000000-0000-0000-0000-000000000000`, og commit:

```sh
git add wrangler.jsonc
git commit -m "Sæt D1 database_id"
git push
```

`database_id` er ikke en hemmelighed. Den skal stå i repoet, så Workers Builds kan finde databasen.

### 3. Opret tabellerne og indlæs planen

```sh
npm run db:migrate:remote     # = wrangler d1 migrations apply traeningsnav --remote
npm run db:seed:remote        # = wrangler d1 execute traeningsnav --remote --file plan/seed.sql
```

Migrationerne opretter atleten `simon` og brugeren Simon (admin) med monitoren "Venstre lyske" og testen
Knee-to-wall. Seed indsætter planversion 1 som aktiv for `simon` og baseline-målingen fra 27/9 (højre 5 cm, venstre 7 cm).
Den gør intet, hvis Simon allerede har en planversion, så den kan køres igen uden skade.

Tjek:

```sh
npx wrangler d1 execute traeningsnav --remote --command "SELECT athlete_id, version, source, is_active FROM plan_versions"
```

### 4. Forbind GitHub med Workers Builds

I Cloudflare-dashboardet:

1. **Workers & Pages → Create → Import a repository**. Forbind GitHub, hvis det ikke er gjort, og vælg
   `SimMatHan/training-plan`.
2. **Project name:** `traeningsnav`. Det skal matche `name` i `wrangler.jsonc`.
3. **Build command:** `npm run build`
4. **Deploy command:** `npm run deploy:ci`
   (= `wrangler d1 migrations apply traeningsnav --remote && wrangler deploy`, så nye migrationer
   køres automatisk før hver deploy).
5. **Production branch:** `main`. Lad **Root directory** være tom.
6. **API token:** vælg *Create new token*. Det automatisk oprettede token har **ikke** adgang til D1.
   Tilføj den bagefter:
   **My Profile → API Tokens → (tokenet der hedder "… Workers Builds …") → Edit → Add more →
   Account · D1 · Edit → Continue to summary → Update token.**
7. **Save and Deploy.** Fejler første build på migrationstrinnet, så er D1-rettigheden ikke på
   tokenet endnu. Ret det og tryk **Retry build**.

Node-versionen styres af `.node-version` (22).

Når buildet er grønt, står appens adresse under **Workers & Pages → traeningsnav**, fx
`https://traeningsnav.<dit-subdomæne>.workers.dev`.

### 5. Fastlæg domænet

Passkeys er bundet til domænet. Skifter du senere fra `*.workers.dev` til et eget domæne, skal alle registrere en
ny passkey (via et invitationslink). Vælg derfor domænet nu. Bruger du et eget domæne, så tilføj det under
**Workers & Pages → traeningsnav → Settings → Domains & Routes** og sæt det som variabel, så passkeys og
Origin-tjekket altid bruger det, uanset hvilken adresse et kald kommer ind på:

```sh
npx wrangler secret put APP_ORIGIN      # fx https://traening.example.dk (uden / til sidst)
```

Uden `APP_ORIGIN` bruges den adresse, kaldet kom ind på.

### 6. Første login og installér på iPhone

Der er ingen kodeord. Lav et invitationslink til dig selv fra kommandolinjen:

```sh
npm run invite -- --name Simon --admin --url https://<domæne>
```

1. Åbn linket fra `npm run invite` i **Safari** (ikke Chrome), og tryk **Opret adgang med Face ID**. Passkey'en gemmes i
   iCloud-nøgleringen.
2. **Del → Føj til hjemmeskærm → Tilføj.**
3. Åbn appen fra hjemmeskærmen og tryk **Log ind med Face ID**. Første gang henter den planen og alle data. Statussen
   øverst skal vise **Synket**.

`npm run invite` er også nødvejen, hvis alle passkeys er mistet: med et eksisterende navn bliver det en gendannelse
(ny passkey til samme bruger; al historik bevares). En anden brugers adgang kan kun gendannes sådan, ikke fra appen.

Kalenderen og Claude sættes op bagefter (se [Kalenderfeed](#kalenderfeed) og [Claude-connector](#claude-connector-mcp)).

## Fase 5: login og flere atleter (udrulning)

Fase 5 erstatter `API_TOKEN`, `CAL_TOKEN` og `OWNER_PASSWORD` med passkey-login, gør al data pr. atlet og giver hver atlet
sin egen MCP-forbindelse. Al eksisterende data tilhører atleten `simon` efter migrationen. Gør det i denne rækkefølge:

**0. Før du merger.** Fastlæg domænet ([trin 5](#5-fastlæg-domænet)). Åbn appen på telefonen og tjek at statussen siger
**Synket**: den nye app bruger en ny lokal database pr. bruger, og en gammel udbakke med usendte ændringer sendes ikke
(den gamle database bevares dog urørt, hvis den ikke er tom).

**1. Backup af D1** (køres ikke automatisk):

```sh
npx wrangler d1 export traeningsnav --remote --output backup-før-fase5.sql
```

**Afprøv migrationen på kopien** (lokalt i node:sqlite, uden at røre produktionen). Scriptet tæller rækker og beregner
lyske-trafiklysene med fase 1-reglen, kører `0006_atleter.sql`, læser det hele igen gennem de nye services og fejler
højlydt ved den mindste afvigelse i rækketal, trafiklysfarver, knee-to-wall eller planversioner:

```sh
npm run db:verify-migration -- backup-før-fase5.sql
npm run db:verify-migration -- backup-før-fase5.sql --cleanup   # også oprydningen (trin 7)
```

Vil du se det i appen, så indlæs kopien i den lokale D1 og kør migrationen der:
`rm -rf .wrangler && npx wrangler d1 execute traeningsnav --local --file backup-før-fase5.sql && npm run db:migrate:local`.

**2. Deploy migrationen og den nye kode:** merge til `main`. Workers Builds kører `0006_atleter.sql` før deployet.
Migrationen indeholder selv kontroller (rækketal og at alle rækker har fået en atlet) og afbrydes, hvis en fejler.

**3. Log ind som Simon:**

```sh
npm run invite -- --name Simon --admin --url https://<domæne>
```

Åbn linket på iPhone i Safari, registrér passkey'en, åbn appen og log ind. Tjek at al
historik, alle planversioner og lyske-trafiklyset er som før.

**4. Claude for Simon:** i claude.ai fjern den gamle Træningsnav-connector og tilføj
`https://<domæne>/mcp/simon` som **Træningsnav – Simon** (se [Claude-connector](#claude-connector-mcp)). Det gamle `/mcp`
svarer nu 410.

**5. og 6. Karo og hendes Claude-forbindelse:** se [To brugere](#to-brugere-gør-klar-til-karo-udrulning).

**7. Oprydning, når alt er bekræftet:** flyt `migrations-pending/0007_oprydning.sql` til `migrations/` og push. Den
fjerner de gamle kolonner (`workouts.groin_during`, `groin_checks`, `mobility_measurements.knee_to_wall_*`), som 0006 har
kopieret. Koden bruger dem ikke længere.

Til sidst kan de gamle secrets slettes: `npx wrangler secret delete API_TOKEN`, `CAL_TOKEN` og `OWNER_PASSWORD`.
Kalenderabonnementet fra før fase 5 holder op med at virke; lav et nyt link under **Indstillinger → Kalender**.

## Fase 6: mål og COROS (udrulning)

Fase 6 tilføjer målplanlæggeren (fanen **Mål**), målinger fra COROS og mål i kalenderen. Migrationen
`0015_maal.sql` tilføjer kun tabeller og kolonner (`goals`, `goal_milestones`, `goal_proposals`, `metric_snapshots`,
`workouts.coros_activity_id`, `plan_versions.goal_uuid`, `athletes.cal_show_goals`/`cal_show_milestones`). **Der seedes
ingen mål:** de første mål kommer som forslag fra Claude eller oprettes i appen.

**1. Backup af D1** (køres ikke automatisk):

```sh
npx wrangler d1 export traeningsnav --remote --output backup-før-fase6.sql
```

**2. Deploy:** merge til `main`. Workers Builds kører `0015_maal.sql` før deployet. Manuelt (fx uden D1-adgang i
buildet): `npm run db:migrate:remote` og så `npx wrangler deploy`.

**3. Tjek:** åbn appen. Fanebjælken er nu **I dag, Plan, Log, Mål, Historik**; Indstillinger ligger bag avataren
øverst til højre. **Mål** viser "Ingen mål endnu", og **Indstillinger → COROS** viser "Ingen målinger fra COROS endnu".

**4. Genindlæs connectoren "Træningsnav – Simon"** i claude.ai (**Indstillinger → Connectors → Træningsnav – Simon →
Afbryd → Forbind**, eller genindlæs værktøjerne), så Claude ser de nye værktøjer: `hent_maal`, `hent_maalfremdrift`,
`hent_metrik`, `list_metrikker`, `foreslaa_maal`, `gem_coros_data` og `corosActivityId` på `log_lob`. Gør det samme for
Karos forbindelse, hvis den bruges.

**5. Opdatér projektinstruksen** i Simons claude.ai-projekt med afsnittene *Mål og fremdrift* og *COROS → Træningsnav*
fra [`docs/claude-projekt-simon.md`](docs/claude-projekt-simon.md). COROS-connectoren skal være slået til i samme
projekt, så Claude kan hente data fra uret.

**6. Første mål:** bed Claude foreslå dine mål (de venter på **I dag** og under **Mål → Forslag fra Claude**), eller
opret dem under **Mål → Nyt mål**. Bed Claude hente COROS-data ("hent mine COROS-data siden sidst og gem dem").

## Forsiden og direkte COROS-kobling (udrulning)

Migrationen `0016_coros.sql` tilføjer kun tabeller (`coros_connections`, `coros_logins`, `coros_activities`). Der skal ikke
sættes nye secrets: appen registrerer sig selv hos COROS ved første login.

**1. Deploy:** merge til `main`. Workers Builds kører migrationen først. Cronen `20 * * * *` følger med i `wrangler.jsonc`.

**2. Forbind:** åbn **I dag → Datakilder → Forbind COROS** og log ind hos COROS. Du kommer tilbage til Datakilder, og de
seneste 14 dage hentes med det samme, resten af de 90 dage i bidder, mens appen er åben, og ellers af cronen.

**3. Tjek:** Datakilder viser "COROS hentet i dag kl. …", og striberne viser, hvilke dage der mangler data.

**Afbryd** under Datakilder sletter tokens; det, der er hentet, bliver.

### Withings (vægten)

Migrationen `0019_withings.sql` tilføjer kun tabeller (`withings_connections`, `withings_logins`). Withings har ingen
automatisk registrering, så appen skal oprettes der én gang:

**1. Deploy:** merge til `main`, så callback-adressen findes, før Withings får den.

**2. Opret appen** på <https://developer.withings.com/dashboard/> med typen **Public API** (Europa) og callback-adressen
`<APP_ORIGIN>/api/withings/callback`. Den præcise adresse står i appen under **Datakilder → Withings**.

**3. Gem nøglerne** som secrets (aldrig i koden eller i en chat):

```bash
npx wrangler secret put WITHINGS_CLIENT_ID
npx wrangler secret put WITHINGS_CLIENT_SECRET
```

eller i Cloudflare: **Workers → traeningsnav → Settings → Variables and Secrets** (type *Secret*).

**4. Forbind:** **Datakilder → Forbind Withings**, og log ind hos Withings. Det seneste års vejninger hentes med det samme.

**Afbryd** sletter tokens i Træningsnav; det, der er hentet, bliver. Selve adgangen kan også fjernes i Withings-appen.

### Fremgang i Mål

Migrationen `0017_foelg_oevelser.sql` (Fremgang i Mål) tilføjer kun kolonnen `athletes.followed_exercises`. Der skal ikke
gøres andet end at merge.

## To brugere: gør klar til Karo (udrulning)

Karo får sin egen bruger og atleten `karo` i samme app, database og domæne. Ingen af jer kan se den andens data, medmindre
ejeren selv giver trænerrollen under **Indstillinger → Deling**. Admin giver ikke adgang til træningsdata. Skift ikke domæne
undervejs: passkeys er bundet til det. Gør det i denne rækkefølge, og erstat `<domæne>` med appens adresse.

### 1. Backup og prøvekørsel

Åbn først appen på din egen telefon, og vent på **Synket**. Hent så branchen med ændringerne i din lokale klon:

```bash
git fetch origin claude/focused-cori-4uath0 && git checkout claude/focused-cori-4uath0 && npm ci
```

```bash
npx wrangler d1 export traeningsnav --remote --output ../traeningsnav-før-karo.sql
```

Filen er hele din træningshistorik: gem den uden for repoet, og commit den aldrig. Afprøv derefter migrationen på kopien.
Det sker lokalt og rører ikke produktionen:

```bash
npm run db:verify-migration -- ../traeningsnav-før-karo.sql
```

Den skal skrive `Kørte: 0020_claude_coros.sql` og slutte med "Alle rækker i … tabeller og … trafiklys er uændrede". Står der
flere migrationer, har produktionen ikke fået dem endnu; de bliver kørt med. Slutter den med et rødt ✗, så stop: deploy ikke.

Notér til sidst tidspunktet for Time Travel (D1's indbyggede historik: 30 dage på Workers Paid, 7 dage på gratis):

```bash
npx wrangler d1 time-travel info traeningsnav
```

### 2. Migration og deploy

Merge branchen til `main`. Workers Builds kører `0020_claude_coros.sql` og deployer derefter. Migrationen tilføjer én kolonne,
`athletes.claude_coros`, og sætter den til 1 for en atlet, der allerede har data fra COROS (dig). Den rører ikke andre rækker.

Tjek bagefter:

```bash
curl https://<domæne>/api/health
```

```bash
npx wrangler d1 execute traeningsnav --remote --command "SELECT slug, claude_coros FROM athletes"
```

`simon` skal stå med 1. Åbn appen, tryk **Opdater** på "Ny version klar", og se, at historik og trafiklys er som før. Din
Claude-forbindelse fortsætter uden nyt login.

**Tilbagerulning.** Er det kun koden, så rul den tilbage. Den gamle kode virker med den nye kolonne, så databasen skal ikke
med:

```bash
npx wrangler rollback
```

Revert også merget på `main`, ellers kommer koden igen ved næste push. Er data gået tabt, så gendan databasen til
tidspunktet før deployet. **Det fjerner alt, der er gemt siden, også Karos data:**

```bash
npx wrangler d1 time-travel restore traeningsnav --timestamp=<tidspunkt, fx 2026-10-07T18:00:00Z>
```

### 3. Invitér Karo, og installér på hendes iPhone

**Tjek først, om hun findes:** **Indstillinger → Brugere** viser alle brugere.

- **Findes hun ikke:** skriv navnet præcis `Karo` under **Ny invitation**, lad **Admin** være slået fra, og tryk **Opret
  invitation**. Navnet bestemmer adressen, og den ændres ikke senere: `Karo` giver `/mcp/karo`.
- **Findes hun allerede** (`karo (ejer)`): en ny invitation fra appen ville lave en ekstra bruger. Har hun brug for en ny
  passkey, så lav linket fra kommandolinjen. Det knyttes til den eksisterende bruger:

```bash
npm run invite -- --name Karo --url https://<domæne>
```

Linket gælder i 7 dage og virker én gang. Den, der åbner det først, bliver Karo: send det kun til hende.

**Linket åbner altid i Safari, ikke i den installerede app.** iOS sender ikke links videre til en app på hjemmeskærmen, og de
to deler ikke login eller data. Passkey'en ligger derimod i iCloud-nøgleringen og virker begge steder. Derfor denne
rækkefølge på hendes iPhone:

1. Åbn linket i **Safari**. Åbner det inde i fx Messenger eller Instagram, så vælg **Åbn i Safari**.
2. Tryk **Opret adgang med Face ID**, og gem passkey'en. Adgangskoder i iCloud skal være slået til.
3. Udfyld navn og evt. tærskelpuls, og svar på, om Simon må være træner. Intet er valgt på forhånd.
4. Tryk **Del → Føj til hjemmeskærm → Tilføj**.
5. Åbn **Træningsnav fra hjemmeskærmen**, og tryk **Log ind med Face ID**. Luk fanen i Safari, og brug kun appen herfra.
6. I appen: **Indstillinger → Påmindelser**, hvis hun vil have dem. De virker kun i den installerede app.

Appen er tom: ingen plan, smerte-monitors, tests eller mål. Hun kan logge løb og anden træning med det samme og tilføje
monitors og tests under **Indstillinger → Overvågning**.

### 4. Begge forbindelser på samme Claude-konto

Din egen `/mcp/simon` bliver stående urørt. Den nye skal **Karo** godkende med sin passkey, så den får rollen ejer. Brug en
computer, og hav hendes iPhone ved hånden (Bluetooth slået til på begge):

1. Åbn et **privat vindue**, og log ind på claude.ai med jeres fælles konto. Så rører I ikke dit login i Træningsnav.
2. **Indstillinger → Connectors → Tilføj brugerdefineret connector.** Navn: `Træningsnav – Karo`. URL:
   `https://<domæne>/mcp/karo`. Lad Client ID og Secret være tomme.
3. Tryk **Forbind**, og i Træningsnav **Log ind med Face ID**. Vælg at bruge en anden enhed, og lad Karo scanne QR-koden med
   sin iPhone.
4. Siden skal sige: "Giv Claude adgang til **Karos** træningsdata? Du er logget ind som **Karo**. Din rolle: **ejer (det er
   dine egne data)**." Står der Simon, så tryk **Skift bruger**. Ellers tryk **Giv adgang**.
5. Luk det private vindue. Gjorde I det i et almindeligt vindue, så log Karo ud af Træningsnav bagefter.
6. Lav projektet **Karo**, kopiér teksten fra [`docs/claude-projekt-karo.md`](docs/claude-projekt-karo.md) ind, og slå kun
   **Træningsnav – Karo** til dér. Slå **COROS** fra i hendes projekt: det er dit ur. I dit eget projekt er kun
   **Træningsnav – Simon** slået til.

Forbindelserne har hver sit token. At forbinde, forny eller fjerne den ene ændrer ikke den anden. Slår I den forkerte til i et
projekt, kan I se det: hvert svar starter med `"atlet"`.

**COROS:** Karo bruger det ikke, så det vises ingen steder hos hende: ikke i appen (Datakilder, Indstillinger, I dag, Mål) og
ikke i hendes forbindelses værktøjer eller svar. Kun instruktionen til Claude nævner det, som en advarsel mod at bruge dit ur.
Det gælder enhver atlet, der hverken har forbundet COROS, har data derfra eller har `claude_coros = 1` (`uses_coros` i
`worker/services/athletes.ts`). Løbstiden på en løbsdag er hos hende det længste løb, hun logger den dag. Vil hun en dag bruge et
COROS-ur, så slå det til med denne kommando. Hun forbinder derefter uret under **Datakilder** og slår kontakten under
**Indstillinger → Claude** fra igen, hvis COROS på den fælles Claude-konto stadig er dit ur:

```bash
npx wrangler d1 execute traeningsnav --remote --command "UPDATE athletes SET claude_coros = 1 WHERE slug = 'karo'"
```

### 5. Tjekliste på begge telefoner

Simons telefon:

- [ ] Appen er opdateret, viser **Synket**, og historik, planversioner og trafiklys er som før.
- [ ] **Indstillinger → Claude**: kontakten for COROS er slået til.
- [ ] Atletvælgeren i **Plan** viser Karo, hvis hun svarede ja til træner, og ellers ikke.
- [ ] I projektet Simon svarer `hent_status` med `"navn": "Simon"`, også efter at Karos forbindelse er tilføjet.

Karos telefon:

- [ ] Passkey er oprettet i Safari, og hun er logget ind med Face ID i appen på hjemmeskærmen.
- [ ] **I dag** siger "Din første plan", og hun ser intet af dit under Mål, Historik, Overvågning og Datakilder.
- [ ] COROS står ingen steder i hendes app.
- [ ] Hun logger et løb i flytilstand. Efter nettet er slået til, står der **Synket**, og løbet er i **Plan → Måned**.
- [ ] I projektet Karo svarer `hent_status` med `"navn": "Karo"` og siger, at der ikke er en plan endnu.
- [ ] Claude sender en plan med `foreslaa_ny_plan`. Forslaget står på **I dag** hos hende. Som træner kan du se det, men ikke
      godkende det.
- [ ] Hun godkender planen og logger sin første session.
- [ ] Hun fjerner din trænerrolle under **Indstillinger → Deling**. Karo forsvinder fra din app, næste gang den får fokus.

To ting kan kun afprøves her og ikke i testene: Face ID på rigtige iPhones, og at claude.ai tager imod to
forbindelser til samme domæne på én konto. Afviser claude.ai den anden, så fjern **ikke** din egen; stop og undersøg fejlen.

## Daglig drift: push til main

Hver push til `main` bygger og deployer automatisk og kører eventuelle nye migrationer først.
Andre branches bygges som preview-versioner uden migrationer.

### Opdatering af appen på telefonen

Appen skifter **ikke** version af sig selv, så den aldrig genindlæser midt i en træning. Service workeren
henter den nye version i baggrunden (når appen åbnes eller får fokus, og hver 30. minut), og så:

- vises bjælken **Ny version klar** over bundmenuen. Tryk **Opdater**. Bjælken vises ikke under en session,
  og **Senere** skjuler den, til appen åbnes igen.
- eller tryk **Indstillinger → App → Søg efter opdatering → Opdater til ny version**.

Versionen under **Indstillinger → App** er commit-id'et fra Workers Builds, så du kan se, om telefonen kører
det seneste deploy.

### Nyt hjemmeskærmikon

Et nyt appikon (fx vægtløfteren fra det nye design) kommer med næste opdatering i browserfanen og i Safari, men
**iOS viser først det nye ikon på hjemmeskærmen, når appen er fjernet og tilføjet igen**: hold på ikonet → **Fjern
app → Slet fra hjemmeskærm**, åbn adressen i Safari og **Del → Føj til hjemmeskærm**. Log ind med Face ID; sørg
for at statussen sagde **Synket** først, så intet usendt går tabt. Service workerens cache har fået et nyt navn
(`CACHE_VERSION` i `vite.config.ts`), så installerede apps henter alle filer forfra ved opdateringen.

Det samme gælder statuslinjen: appen starter nu under iOS' faste statuslinje (`apple-mobile-web-app-status-bar-style`
er `default`). Med `black-translucent` lagde iOS 26 en Liquid Glass-blur over toppen af appen, så topbjælkens tekst blev
sløret. iOS læser indstillingen kun, når appen føjes til hjemmeskærmen, så **fjern appen og tilføj den igen** én gang.

## Migrationer

Migrationer ligger i `migrations/` og køres i rækkefølge efter filnavn.

```sh
npx wrangler d1 migrations create traeningsnav <navn>   # ny fil: migrations/000N_<navn>.sql
npm run db:migrate:local                                # afprøv lokalt
npm test                                                # tests kører alle migrationer mod SQLite
git push                                                # Workers Builds kører den på produktion
```

Regler, så senere faser kun tilføjer og aldrig omskriver:

- Tilføj tabeller og kolonner. Omdøb eller slet aldrig noget, appen eller gamle eksporter bruger.
- Nye kolonner skal være `NULL`-bare eller have en `DEFAULT`.
- En migration der allerede er kørt i produktion, må aldrig ændres. Lav en ny.

Køre en migration manuelt (fx hvis buildets token mangler D1-adgang): `npm run db:migrate:remote`.

Fase 5 (`0006_atleter.sql`) er undtagelsen fra "kun tilføjelser": `plan_versions` og `calendar_settings` bygges om,
fordi deres nøgler skal være pr. atlet. Migrationer der fjerner noget, ligger i `migrations-pending/`, til de er
bekræftet, og flyttes så til `migrations/` (Workers Builds kører alt i `migrations/` automatisk).
Nummer `0007` er reserveret til `migrations-pending/0007_oprydning.sql`; nye migrationer fortsætter fra `0008`
(wrangler kører en senere flyttet `0007` alligevel, fordi den ikke står i `d1_migrations`).

## Seed

`plan/seed.sql` genereres fra Excel-arket og må ikke rettes i hånden:

```sh
npm run plan:build          # læser plan/traeningsplan.xlsx
                            # → plan/plan.v1.json, plan/seed.sql, plan/plan.v1.oversigt.md
```

Fortolkningen af arket (stabile `exerciseId`'er, sæt- og RPE-regler) står i `plan/seed-config.ts`
og er godkendt i `plan/AFKLARING.md`. Seed bruges kun til en tom database; senere ændringer af
planen er nye planversioner.

## Ny planversion

Planen gemmes i versioner (`plan_versions`), og kun én er aktiv. Loghistorikken hænger på
`exerciseId`, ikke på versionen, så den følger med. Et id må aldrig skifte betydning.

### Ret en session i appen

Under **Indstillinger → Plan → Ret øvelserne** (eller **Ret øvelserne i planen** nederst i logningen) ser man en
styrkesession, som den er i én uge, og kan rette dosering (sæt, reps/sekunder, RPE, pause, tempo, note, udførelse),
bytte, tilføje (også helt nye øvelser), fjerne og flytte øvelser. Man vælger, om det gælder **kun ugen**, **ugen og
frem** eller **alle uger**, og ser ændringerne som tekst før man gemmer. Gem laver en ny aktiv version med
`source = 'manual'` (`POST /api/a/<atlet>/plan/versions`, kun ejeren), og Claudes ventende planforslag bliver forældede.

Ændringerne lægges ind i planens pladser og varianter (`shared/planEdit.ts`), så resten af planen er urørt: en rettet
værdi ændres kun i uger, hvor samme øvelse står på pladsen *og* feltet havde samme værdi (deload og progression i andre
uger bevares). Rækkefølgen er fælles for alle uger. Serveren tjekker de samme id-regler som for Claudes forslag.

### Ny version fra Excel eller JSON

1. **Ret planen.** Enten i et nyt Excel-ark med samme opbygning (hvis nye øvelsesnavne dukker op,
   får de et id i `plan/seed-config.ts`), eller direkte i en kopi af `plan/plan.v1.json`.
2. **Lav SQL'en:**
   ```sh
   npm run plan:version -- plan/min-plan.xlsx --note "Uge 4 gentages; uge 5–14 rykket"
   # eller:   npm run plan:version -- plan/min-plan.json --note "…"
   # tilføj --activate for at gøre den aktiv med det samme, og --athlete karo for en anden atlet end simon
   ```
   Planen valideres mod `shared/plan.schema.ts`, og der advares, hvis et `exerciseId` fra version 1
   er forsvundet. Resultatet er `plan/ny-version.sql` (gitignored), som indsætter versionen med
   atletens næste nummer, `source = 'manual'` og `based_on_version` = den aktive version.
3. **Indsæt:**
   ```sh
   npx wrangler d1 execute traeningsnav --local --file plan/ny-version.sql    # afprøv lokalt først
   npx wrangler d1 execute traeningsnav --remote --file plan/ny-version.sql
   ```
4. **Aktivér** (hvis du ikke brugte `--activate`): i appen under **Indstillinger → Plan → Brug denne**.

**Rul tilbage:** under **Indstillinger → Plan** trykker du **Brug denne** ud for den tidligere version.
Intet slettes, og loghistorikken bevares.

Claudes forslag (`plan_proposals`) godkendes i appen og bliver nye versioner med `source = 'claude'`
(se [Claude-connector](#claude-connector-mcp)). En atlets første plan kommer altid som et forslag (`foreslaa_ny_plan`).

### Nyt i plan-formatet

Formatet er stadig `schemaVersion: 1`. Alle nye felter er valgfrie, så ældre planversioner validerer og vises som før.

- **`raceDate` er valgfri.** En blok uden løb udelader den. Så er der intet `Mål: …`-event for løbet i kalenderen,
  ingen løbsdato i appen, og `hent_status`/`hent_profil`/`hent_plan` svarer `løbsdato: null`. Mål i `goals` vises
  som før.
- **`endDate`** (valgfri) er planens sidste dag. Uden den er det søndag i sidste uge (`planEndDate` i
  `shared/resolve.ts`). Slutdatoen tages aldrig fra `raceDate`. Den skal ligge efter `startDate` og tidligst
  mandag i sidste uge.
- **`colorKey`** kan være `A`, `B`, `C` og `D` for styrkesessioner (plus `run` og `mobility`). C og D har egne
  kategorifarver i `src/styles/tokens.css` (`--cat-strength-c` iOS-blå, `--cat-strength-d` iOS-brun, lys og mørk).
- **Samme session flere gange i en uge:** `weeks[].sessions` må have samme `sessionId` på forskellige dage (fx en
  gåtur mandag, onsdag og fredag). `(sessionId, day)` skal være unik i ugen. Hver forekomst har sin egen status,
  flytning og kalenderevent. Træninger og flytninger gemmer planens dag i `planned_day` (migration `0008`);
  `shared/schedule.ts` (`assignToOccurrences`) kobler dem til forekomsten. Ældre poster uden dag hører til
  sessionen, når den kun står én gang i ugen, som før. Kalender-UID'et får dagen med (`<sessionId>-uge<n>-d<dag>`)
  kun for sessioner, der står flere gange i ugen, så eksisterende events ikke får dubletter. `log_lob` vælger
  forekomsten på løbets ugedag, ellers den første uloggede.
- **Mobilitet morgen og aften:** `mobility.schedule: ["morgen", "aften"]` (valgfri). Så viser **I dag** hver dag en
  tjekliste pr. runde uden for sessionerne, og afkrydsningen gemmes pr. dato + runde i `mobility_round_checks`
  (migration `0009`, deterministisk uuid). På træningsdage er tjeklisten i en styrkesession med
  `mobility: "before"` dagens morgenrunde, så den kan krydses af som opvarmning. Ugeopsummeringen, `hent_uge`
  (`mobilitetsrunder`) og `hent_status` (`mobilitetIDag`) viser runderne. Uden `schedule` tages blokken én gang
  dagligt som før (en mobilitetssession på hviledage eller i styrkesessionen, afkrydsning i `mobility_checks`
  under træningen). Første sync efter app-opdateringen henter alt én gang (Dexie version 2 nulstiller cursoren).

## Lokal udvikling

```sh
npm install
cp .dev.vars.example .dev.vars        # APP_ORIGIN=http://localhost:5173 (passkeys og Origin-tjek)
npm run db:migrate:local
npm run db:seed:local
npm run invite -- --name Simon --admin --local --url http://localhost:5173
npm run dev                           # Vite på :5173, Worker på :8787 (/api, /mcp … proxies)
```

Åbn invitationslinket i en browser og opret en passkey (Chrome og Safari kan bruge passkeys på `localhost`). Bruger du
`npm run preview` (alt på :8787), så sæt `APP_ORIGIN=http://localhost:8787` og brug `--url http://localhost:8787`.

| Kommando | Hvad |
|---|---|
| `npm test` | Tests af plan, resolver, services, sync, API, adskillelse, migration og passkey-flow (D1 simuleret med node:sqlite) |
| `npm run typecheck` | TypeScript for app, worker og scripts |
| `npm run build` | Bygger PWA'en til `dist/` |
| `npm run preview` | Bygger og kører alt via `wrangler dev` på :8787, som i produktion |
| `npm run plan:build` | Genererer plan og seed fra Excel |
| `npm run plan:version` | SQL til en ny planversion (se ovenfor) |
| `npm run deploy` | Manuel deploy fra din maskine: build, migrationer og deploy |
| `npm run icons` | Genererer favicon, hjemmeskærm- og manifestikoner fra `brand/icon.svg` til `brand/` og `public/` |
| `npm run screenshots [-- <navn>]` | Screenshots af alle skærme i 390 × 844 og på computer (1440 × 900), lys og mørk, til `screenshots/` (se Design) |
| `npm run invite -- --name <navn> [--admin] [--url …] [--local]` | Invitationslink (ny bruger, eller gendannelse ved et eksisterende navn) |
| `npm run db:verify-migration -- <backup.sql> [--cleanup]` | Kører de manglende migrationer på en kopi af produktionen og sammenligner hver række og alle trafiklys (`--cleanup`: kun kopier fra før fase 5) |

Lokal D1 ligger i `.wrangler/` og kan nulstilles med `rm -rf .wrangler`.

## Kalenderfeed

Hver atlet har sit eget feed: `GET /cal/<atlet>/<token>.ics`. Feedet genereres ved hvert kald ud fra atletens aktive
planversion og logs (intet caches i D1), og kalenderappen henter det igen hver 6. time (`REFRESH-INTERVAL`); svaret må
caches i 15 minutter. En atlet uden plan får et tomt feed.

### Sæt det op

1. I appen: **Indstillinger → Kalender → Lav nyt link**. Tokenet gemmes kun hashet (SHA-256) i D1, så URL'en vises
   kun nu og huskes på denne enhed. Forkert atlet eller token giver 404.
2. På iPhone: **Indstillinger → Kalender → Konti → Tilføj konto → Andet → Tilføj kalender-abonnement**,
   indsæt URL'en, **Næste → Gem**. (Knappen **Abonnér** i appen åbner samme dialog via `webcal://`.)
3. Vælg under **Indstillinger → Kalender** i appen, om styrke, løb og crosstrainer skal stå som heldag
   (standard) eller med starttidspunkt og varighed. Det gemmes i `calendar_settings` pr. atlet.

### Nyt link

**Lav nyt link** under **Indstillinger → Kalender** laver et nyt token; det gamle link giver straks 404. Slet
abonnementet i kalenderen og tilføj det igen med den nye URL.

### Hvad står der

| Kilde | Event |
|---|---|
| Planlagt session, ikke lavet | Planens (evt. flyttede) dag i ugen |
| Session lavet | Den faktiske dato, `✓ ` foran titlen. I gang = faktisk dato uden mærke |
| Sprunget over (markeret i appen, eller ugen er passeret uden træning) | Bliver stående med `– ` foran titlen |
| Løbet på `raceDate` (kun hvis planen har en) og `goals` i planen | Heldagsevent, `Mål: …`. Udelades på en dato, hvor et mål eller en 🏁-milepæl står |
| Mål (fase 6, **Vis mål**) | Heldag på måldatoen: `🎯 Prag halvmaraton (A)`. Har målet en 🏁-milepæl samme dag, står kun den, med prioriteten i beskrivelsen |
| Milepæle (**Vis milepæle**) | `🏁 løb`, `✅ Checkpoint: …`, `📏 test`, `📌 aftale`; `⛔ blokering` over flere dage |

Titlen er kort: `Styrke A`, `Løb — 3×10 min tærskel`, `Crosstrainer — 45 min`. Beskrivelsen har uge og fase,
øvelserne med ugens dosering (`Enbens RDL — 3 × 8/side, RPE 6, 75 s`), et resultat for lavede sessioner
(topvægt pr. øvelse, løbetal, RPE og smerte pr. monitor, fx `Venstre lyske: 2/10 under, 0/10 næste morgen`) og et link til `/session/<sessionId>?uge=<n>` i appen. Linket
åbner ugens træning, hvis den er startet, ellers ugen.

**Opdatering uden dubletter:** `UID` er `<sessionId>-uge<n>@traeningsnav` og ændrer sig aldrig for en
session i en uge. Står samme session flere gange i ugen, er det `<sessionId>-uge<n>-d<planens dag>@traeningsnav`
(og linket får `&dag=<n>`). `LAST-MODIFIED`, `DTSTAMP` og `SEQUENCE` afledes af det seneste tidsstempel blandt alt,
der påvirker eventet: planskiftet (`plan_versions.activated_at`), træninger, sæt, smertescorer, flytninger og
kalenderindstillingen (tombstones tæller med), plus midnat efter ugen, når en session bliver misset.
`SEQUENCE` er sekunder fra 1/1 2026 til det tidspunkt, så den stiger ved hver ændring uden at noget gemmes.

**Mål og milepæle** har `UID` `goal-<uuid>@traeningsnav` og `ms-<uuid>@traeningsnav`, og `SEQUENCE`/`LAST-MODIFIED` følger
postens `updated_at`. Slettede og droppede mål (og deres milepæle) og procesmål står ikke i feedet. **Indstillinger →
Kalender → Vis mål / Vis milepæle** (begge til som standard) gemmes pr. atlet (`PUT /api/a/:slug/calendar/goals`).

Koden: `worker/calendar/ical.ts` (serializer: CRLF, foldning ved 75 oktetter, escaping, `VTIMEZONE` for
Europe/Copenhagen), `worker/calendar/feed.ts` (plan + logs → events) og `worker/services/calendar.ts` (D1).
`test/__snapshots__/kalender.ics` er et snapshot af feedet for en kendt plan og et par logs. Ændrer du
feedet med vilje, opdateres det med `npx vitest run -u`.

## Claude-connector (MCP)

Hver atlet har sin egen forbindelse: `https://<domæne>/mcp/simon` og `https://<domæne>/mcp/karo`. De bruges i hver sit
claude.ai-projekt, og et kald via Karos forbindelse kan rent teknisk ikke ramme Simons data: tokenet er bundet til
ressourcen `/mcp/karo` (RFC 8707), og hvert kald tjekker igen, at stiens atlet er tokenets, og slår adgangen op live.
Forbindelsen præsenterer sig som **Træningsnav – Karo** med instruktionen "Denne forbindelse indeholder kun Karos
træningsdata", og hvert værktøjssvar starter med `"atlet": { "slug": "karo", "navn": "Karo" }`.

Claude kan læse planen og alle logs, **foreslå** planændringer, en ny plan eller ændret overvågning, logge løb (kun
atletens egen forbindelse) og skrive noter. Claude kan ikke slette noget, ændre logs, godkende forslag eller aktivere en
planversion; det gør atleten selv i appen. Det gamle fælles `/mcp` svarer 410.

```
claude.ai ──OAuth (DCR + PKCE, resource=/mcp/<atlet>)──► /oauth/register, /authorize (passkey-session), /oauth/token
          ──Bearer <token til /mcp/<atlet>>────────────► /mcp/<atlet> ──► worker/mcp/tools.ts ──► worker/services/ ──► D1
```

### Sæt det op

**1. KV-namespace** (fra fase 3): OAuth-tokens ligger i KV med bindingen `OAUTH_KV` (id i `wrangler.jsonc`). Fejler buildet
på KV, så mangler build-tokenet **Account · Workers KV Storage · Edit** (tilføjes som D1 i deploy trin 4.6).

Tjek at alt svarer (efter deploy):

```sh
curl https://<domæne>/.well-known/oauth-authorization-server                 # JSON med authorization_endpoint m.m.
curl https://<domæne>/.well-known/oauth-protected-resource/mcp/simon         # resource: https://<domæne>/mcp/simon
curl -i -X POST https://<domæne>/mcp/simon                                   # 401 med WWW-Authenticate
```

**2. Tilføj connectoren i claude.ai (i en browser)**

Det kan ikke gøres fra mobilappen, men connectoren virker der bagefter.

1. Åbn **claude.ai** i en browser. **Indstillinger → Connectors → Tilføj brugerdefineret connector** (Add custom connector).
2. **Navn:** `Træningsnav – Simon`. **URL:** `https://<domæne>/mcp/simon` (adresserne står i appen under
   **Indstillinger → Claude**). Lad OAuth Client ID/Secret være tomme; Claude registrerer sig selv.
3. **Tilføj → Forbind.** Er du ikke logget ind i appen i den browser, beder siden om **Log ind med Face ID**. Derefter:
   "Giv Claude adgang til **Simons** træningsdata? Du er logget ind som Simon. Din rolle: ejer (det er dine egne data)."
   Tryk **Giv adgang**. Er det den forkerte bruger, så tryk **Skift bruger**: det logger kun den browser ud og sender dig
   tilbage til samme side efter login.

Karos forbindelse godkender hun selv, også når den ligger på samme Claude-konto
(se [To brugere](#4-begge-forbindelser-på-samme-claude-konto)). En træner kan også oprette en forbindelse til en atlet, men den
kan kun læse og foreslå.

**3. Slå connectoren til i projektet**

Åbn projektet i claude.ai, start en samtale, tryk på værktøjsknappen og slå forbindelsen til. Brug kun Simons forbindelse i
Simons projekt og Karos i Karos. Spørg fx "Hvad løftede jeg i enbens RDL de sidste to gange?".

Projektinstruktionerne ligger i [`docs/claude-projekt-simon.md`](docs/claude-projekt-simon.md) og
[`docs/claude-projekt-karo.md`](docs/claude-projekt-karo.md): kopiér teksten under stregen ind som projektets instruktioner.

### Værktøjer

På `/mcp/karo` findes alle værktøjer undtagen `hent_lysketrend` og `gem_coros_data`: 21 i alt. Rollen slås op ved hvert kald.
En træner kan læse og foreslå; kun ejeren kan logge, skrive noter og gemme målinger.

| Værktøj | Hvad | Mindst rolle |
|---|---|---|
| `hent_status` | Fase 6: også `naesteMaal`, `milepaeleNaeste14Dage` og `corosSenest` (med en besked, når den er over 10 dage gammel). Dato, uge X af N, fase, dagens og ugens sessioner med status, trafiklys pr. monitor de sidste 7 dage med tendens (`stigende`) og morgensnit, dage siden måling pr. mobilitetstest, ventende forslag. Uden plan: de seneste 28 dages træninger og en henvisning til `foreslaa_ny_plan` | Træner |
| `hent_profil` | Navn, tærskelpuls, monitors med trafiklysets grænser og reglen i ord, mobilitetstests (med id), aktiv planversion og periode, og om en træner har adgang (uden navn) | Træner |
| `hent_plan` | Aktiv (eller angivet) planversion kompakt, med JSON Pointer-stier. `sti` giver rå JSON til patches | Træner |
| `hent_uge` | Planlagt vs. lavet, volumen pr. øvelse, løbe-km, trafiklys, smerte, noter | Træner |
| `hent_ovelseshistorik` | Hver gang en øvelse er logget: sæt, RPE, note, "Klar til mere vægt" | Træner |
| `list_ovelser` | Alle `exerciseId` med navn | Træner |
| `hent_smertetrend` | Pr. monitor: grænser, tendens og score under og morgenen efter pr. træning med trafiklys (beregnet ved hvert kald). | Træner |
| `hent_lysketrend` | Gammelt navn for `hent_smertetrend`. Findes kun for en atlet med en lyske-monitor | Træner |
| `hent_mobilitet` | Målinger pr. mobilitetstest; for tests pr. side også forskel venstre − højre | Træner |
| `hent_lob` | Løb med distance, tid, tempo, puls, RPE, smerte, note | Træner |
| `foreslaa_planaendring` | JSON Patch mod aktiv version → gemmes som `afventer`. Uden aktiv plan: fejl der henviser til `foreslaa_ny_plan` | Træner |
| `foreslaa_ny_plan` | En komplet plan (første plan eller ny blok), valideret mod plan-skemaet → forslag | Træner |
| `foreslaa_overvaagning` | Tilføj/deaktivér en monitor eller mobilitetstest, eller ændr en monitors trafiklysgrænser (`aendr_graenser`) → forslag | Træner |
| `list_yogastillinger` | Katalog over yogastillinger (med figur i appen) og hvilke områder de gør mere mobile | Træner |
| `foreslaa_yogarutine` | Yogarutine som session i planen: `minutter`, `omraader`, `gangePrUge` (eller `dage`), evt. egne `stillinger` → patch-forslag. Mobilitetstestene giver områder og ekstra tid på den stramme side | Træner |
| `log_lob` | Opretter et løb, også uden en plan, med `source = 'claude'` og evt. smerte pr. monitor. Med `corosActivityId` (samme kontakt som `gem_coros_data`) dubleres et løb fra uret aldrig (`findesAllerede`). | Ejer |
| `hent_maal` | Mål med kriterium, prioritet, status, procesmål og milepæle; smerte først | Træner |
| `hent_maalfremdrift` | Fremdrift pr. mål: baseline, seneste værdi (kilde og alder), tendens over 6 uger (punkter og periode), krævet takt, km-rampe for løbsmål | Træner |
| `hent_metrik` | Én metriks tidsserie med kilde pr. punkt og uenige kilder (`conflicts`). For `taerskelpuls` også profilens tærskelpuls | Træner |
| `list_metrikker` | Metrikregistret: gemte (COROS/Withings/manuel) og beregnede metrikker med enhed, interval og måltyper. Uden COROS udelades dem, kun uret måler | Træner |
| `foreslaa_maal` | Nye eller ændrede mål og milepæle (`opret_maal`, `ret_maal`, `saet_status`, `opret_milepael`, `ret_milepael`, `slet_milepael`, højst 50 / 20 KB) → forslag. Aktiverer aldrig noget | Træner |
| `gem_coros_data` | Målinger fra COROS (højst 500 rækker / 100 KB): kun gemte metrikker, idempotent, svarer med `nye`, `opdaterede`, `uaendrede` og `afviste` med grund. Skriver kun målinger. Findes kun, når **COROS på min Claude-konto er mit eget ur** er slået til | Ejer |
| `skriv_note` | Note til en uge, en session i en uge, eller generel | Ejer |

Værktøjerne er tynde lag over `worker/services/` (ingen SQL i `worker/mcp/`). Svar er kompakt JSON med datoer som
`YYYY-MM-DD` (dansk tid). Fejl er også JSON: `{"atlet": …, "fejl": "…"}`.

### Forslag til planen

- Tre slags forslag: en JSON Patch (RFC 6902) mod den aktive planversion, en komplet ny plan (højst 300 KB), eller
  ændringer af overvågningen. De valideres ved oprettelse og igen ved godkendelse: en patch skal kunne anvendes, være
  højst 50 KB / 200 operationer, og resultatet skal bestå plan-skemaet.
- Et `exerciseId` må aldrig ændres, fjernes eller genbruges (navn, type og sidevis skal være uændrede). Nye øvelser får
  nye id'er, der aldrig har stået i en planversion eller i loggen. En ny plan må droppe gamle øvelser, men et brugt id
  må ikke skifte betydning. Alt gælder pr. atlet.
- På **I dag** står "Claude foreslår en ændring til planen" (også for en ny atlet uden plan). Forslaget viser summary, begrundelse og en læsbar diff
  (fx `Styrke A · Enbens RDL, uge 9–10: 3 × 8/side, RPE 7–8, pause 90 s → 3 × 10/side, …`).
- **Godkend** laver en ny planversion (`source = 'claude'`, forslagets summary som note), som er aktiv med det samme.
  Kalenderfeedet følger med. Rul tilbage under **Indstillinger → Plan**. Et overvågningsforslag tilføjer/deaktiverer
  monitors og tests.
- Godkendes et planforslag, bliver de andre ventende planforslag `forældet`. Aktiveres en anden version (også en
  tilbagerulning), bliver patch-forslag mod en anden base `forældet`.
- Godkend og afvis findes kun i appen og kun for atleten selv (ejer), aldrig som MCP-værktøj. En træner ser forslagene
  skrivebeskyttet.
- **Målforslag** (`foreslaa_maal`) er uafhængige af planforslagene: de gør ikke hinanden forældede, og flere kan vente
  på én gang. På **I dag** står "Claude foreslår en ændring til dine mål". Et målforslag, der rører et mål eller en
  milepæl, som er ændret siden forslaget blev lavet, bliver `forældet`.

### Noter fra Claude

Noter (`coach_notes`) synkes til telefonen som de andre data. De står på **I dag** (generelle og ugens), på **Plan** og
på sessionen de hører til, til du trykker **Luk**.

### Sikkerhed

- `/mcp/<atlet>` kræver et OAuth-token udstedt af Worker'en til netop den ressource. Tokens gælder kun MCP; `/api`
  kræver en app-session (passkey). Et token til `/mcp/karo` afvises af `/mcp/simon` (401).
- Samtykket på `/authorize` kræver, at man er logget ind i appen med passkey og har adgang til atleten.
- Grant'en bærer `{ userId, athleteId, athleteSlug }`. Ved hvert kald tjekkes, at stiens atlet er grant'ens, og adgangen
  slås op i `athlete_access`: fjerner Karo Simons trænerrolle, giver hans næste kald 404.
- Kun `https://claude.ai/api/mcp/auth_callback` og `https://claude.com/api/mcp/auth_callback` accepteres som
  `redirect_uri`, både ved registrering og på `/authorize`.
- Alt input valideres med zod med størrelsesgrænser. Hvert kald logges i `mcp_audit` (værktøj, tidspunkt, ok/fejl,
  bruger og atlet, aldrig input). De seneste 20 på egen træning står under **Indstillinger → Claude**.
- Access-tokens lever 1 time og fornyes med refresh-tokens; en forbindelse der ikke bruges i 30 dage udløber.

**Fjern Claudes adgang:** afbryd connectoren i claude.ai (og fjern evt. trænerrollen under **Indstillinger → Deling**,
hvilket virker med det samme). Vil du også gøre alle udstedte tokens ugyldige på serveren:

```sh
npx wrangler kv key list --binding OAUTH_KV --remote --prefix "token:" > tokens.json
npx wrangler kv key list --binding OAUTH_KV --remote --prefix "grant:" > grants.json
npx wrangler kv bulk delete --binding OAUTH_KV --remote tokens.json
npx wrangler kv bulk delete --binding OAUTH_KV --remote grants.json
```

### Lokal test med MCP Inspector

`.dev.vars` (fra `.dev.vars.example`) sætter `OAUTH_ALLOW_LOCALHOST=true`, så Inspectorens `http://localhost`-callback er
tilladt. **Sæt aldrig `OAUTH_ALLOW_LOCALHOST` i produktion.** Sæt `APP_ORIGIN=http://localhost:8787`.

```sh
npm run db:migrate:local && npm run db:seed:local
npm run invite -- --name Simon --admin --local --url http://localhost:8787   # åbn linket og opret en passkey
npm run preview                                   # bygger og kører wrangler dev på :8787
npx @modelcontextprotocol/inspector               # i en anden terminal; åbner http://localhost:6274
```

I Inspector: tilføj en server med transport **Streamable HTTP** og URL `http://localhost:8787/mcp/simon`. Browseren sendes
til `/authorize`; log ind med passkey og tryk **Giv adgang**. Under **Tools** kan alle værktøjer kaldes.

Fase 6 i Inspector: `list_metrikker`, så `gem_coros_data` med to rækker (fx `vo2max` og `kropsvaegt_kg`) to gange: anden
gang er begge `uaendrede`. En række med en beregnet metrik (`km_uge`) eller forkert enhed kommer tilbage under `afviste`
med en grund. `foreslaa_maal` laver et forslag, der vises i appen. De samme forløb er testet over HTTP med OAuth i
`test/separation.test.ts`.

## Brugere, login og deling

- **Login:** passkey (Face ID, synkes via iCloud-nøgleringen). Ikke logget ind → "Log ind med Face ID". Intet andet.
- **Invitationer:** `/invite/<token>`, gyldige i 7 dage og kun én gang; kun SHA-256 af tokenet gemmes. Admin opretter dem
  under **Indstillinger → Brugere** (en ny bruger, eller en ny passkey til sig selv) eller med `npm run invite`. En anden
  brugers adgang kan kun gendannes fra kommandolinjen, så admin i appen ikke kan logge ind som en anden. En ny bruger får sin egen atlet og en kort onboarding: navn, tærskelpuls (valgfri) og et aktivt valg
  om inviteren må være træner (ikke forudvalgt).
- **Sessioner:** cookien `__Host-tn_session` (HttpOnly, Secure, SameSite=Lax), 32 tilfældige bytes, gemt hashet i D1.
  90 dages udløb, forlænges ved brug (højst én skrivning pr. døgn). Mutationer på `/api` kræver, at `Origin` er appens
  domæne (ellers 403). Højst 10 login- og invitationsforsøg pr. IP pr. 15 minutter (`auth_attempts`, 429).
- **Sikkerhed:** **Indstillinger → Sikkerhed** viser passkeys med navn og sidst brugt, og en kan omdøbes eller slettes
  (ikke den sidste). **Tilføj passkey på denne enhed** til fx en Mac uden samme iCloud-konto.
- **Deling:** **Indstillinger → Deling** viser hvem der har adgang til din træning og har en knap til at fjerne den
  (virker straks, også for Claude). Den der inviterede dig, kan få trænerrollen herfra.
- **Overvågning:** **Indstillinger → Overvågning**: smerte-monitors (fx "Venstre lyske") og mobilitetstests (fx Knee-to-wall,
  cm, pr. side). Claude kan foreslå dem med `foreslaa_overvaagning`.
- **Atletvælger:** har du adgang til flere atleter, står en vælger øverst i **Plan** og **Historik**. Trænervisningen
  hentes fra serveren (kræver net), er skrivebeskyttet og tydeligt markeret med atletens navn. **I dag** viser altid kun
  din egen atlet.
- **Log ud** (**Indstillinger → Konto**) sender først det, der venter, og viser antallet, hvis noget ikke kan sendes. Derefter
  slettes sessionen, den lokale database, valgene på enheden og påmindelserne. Logger en anden ind på samme enhed, ser de intet
  fra den forrige. Udløber sessionen blot,
  bliver den lokale database og udbakken liggende og sendes efter næste login.

## Accepttest på iPhone

Definition of done for fase 1. Kør dem efter første deploy:

- [ ] Appen er installeret fra Safari på hjemmeskærmen og åbner uden browserbjælke.
- [ ] **Flytilstand:** slå den til, log en hel Styrke A-session (eller Rehab A), og luk appen.
      Statussen viser "Offline · N venter". Slå nettet til, åbn appen, og vent på "Synket".
- [ ] Næste gang samme øvelse dukker op, foreslår felterne sidste gangs tal, og en hel Styrke A kan logges med ✓ alene, uden tastatur.
- [ ] Luk appen midt i en pause og åbn den igen: intet er tabt, og timeren står rigtigt.
- [ ] Slet appen fra hjemmeskærmen, installér igen og log ind med passkey: alle data er der stadig, og hjemmeskærmen
      viser vægtløfter-ikonet.
- [ ] Service-funktionerne i `worker/services/` kan kaldes uden HTTP-laget (`npm test`).

Fase 2 (kalenderfeed):

- [ ] Abonnér fra iPhone (se [Kalenderfeed](#kalenderfeed)). Alle 14 ugers sessioner og løbet 31/12 står i
      kalenderen "Træningsplan".
- [ ] Log torsdagens session om fredagen. Efter næste opdatering står den fredag med ✓, og torsdag er tom.
      (Opdatér med det samme: træk ned i Kalender-appens kalenderliste.)
- [ ] Skift planversion under **Indstillinger → Plan**. Eventene ændres uden dubletter.

Fase 3 (Claude-connector):

- [ ] Connectoren er tilføjet i claude.ai, og Claude svarer på "hvad løftede jeg i enbens RDL de sidste to gange?" ud fra
      rigtige data.
- [ ] Bed Claude foreslå en ændring. Banneret står på **I dag**; godkend, og ændringen er aktiv (version fra Claude under
      **Indstillinger → Plan**) og står i kalenderen efter næste opdatering.
- [ ] Bed Claude logge et løb og skrive en note: løbet står i ugen med ✓, og noten kan lukkes.

Fase 5 (login og flere atleter):

- [ ] Log ind med Face ID i den installerede app. Al historik, alle planversioner og lyske-trafiklyset er uændret.
- [ ] Registrering via invitationen i Safari og login i den installerede PWA er testet på iPhone.
- [ ] Karo logger ind på sin egen telefon og ser en tom app, der venter på hendes første plan.
- [ ] I Karos claude.ai-projekt laver Claude et program (`foreslaa_ny_plan`); det står som forslag i hendes app, hun
      godkender det og logger sin første session.
- [ ] I Simons projekt svarer Claude kun ud fra Simons data, og omvendt (hvert svar starter med `"atlet"`).
- [ ] Karo fjerner Simons trænerrolle under **Indstillinger → Deling**: Simons næste kald via `/mcp/karo` fejler.
- [ ] `npm test` er grøn, inklusive `test/separation.test.ts`.

## Fejlfinding

| Symptom | Årsag og løsning |
|---|---|
| Build fejler på `d1 migrations apply` med authentication/permission-fejl | Build-tokenet mangler **Account · D1 · Edit** (trin 4.6). |
| Build fejler på `0006_atleter.sql` med "CHECK constraint failed: ok = 1" | En af migrationens kontroller fandt en afvigelse; intet er ændret. Kør `npm run db:verify-migration` på en frisk backup for detaljer. |
| Build fejler med "Couldn't find a D1 DB" | `database_id` i `wrangler.jsonc` er ikke sat eller pushet (trin 2). |
| Passkey-registrering eller login fejler med en origin/rpID-fejl | Appen åbnes på et andet domæne end `APP_ORIGIN`, eller domænet er skiftet. Brug det faste domæne, eller lav en ny invitation (gendannelse). |
| Karo skal logge ind igen i den installerede app | Det er forventet: Safari og appen på hjemmeskærmen deler ikke login. Samme passkey virker begge steder. |
| Samtykkesiden viser den forkerte bruger, eller "Ingen adgang" | Browseren er logget ind som den anden. Tryk **Skift bruger**. |
| "Passkey kendes ikke" ved login | Passkey'en er slettet eller fra et andet domæne. Lav et invitationslink (`npm run invite -- --name <navn>`). |
| "For mange forsøg" ved login/invitation | Højst 10 forsøg pr. IP pr. 15 minutter. Vent lidt. |
| "Forkert oprindelse" (403) | Kaldet kom ikke fra appens domæne. Tjek `APP_ORIGIN` (lokalt: `.dev.vars`). |
| Datakilder: "log ind igen" | COROS har afvist login (det udløber, eller adgangen er trukket tilbage). Tryk **Log ind på COROS igen**; hullet siden sidst hentes automatisk. |
| Datakilder: "Kunne ikke hente …" | COROS svarede ikke eller har ændret et format. Andre data er hentet, og næste forsøg starter fra den seneste fuldstændige hentning. Bliver den ved, så se loggen med `npx wrangler tail`. |
| Karos ny bruger ser ingen plan | Det er forventet: den første plan kommer som forslag fra Claude (`foreslaa_ny_plan`) og godkendes på **I dag**. |
| Kalenderen siger, at abonnementet ikke kan hentes (404) | Linket er fra før fase 5 eller er erstattet af et nyt. Lav et nyt link under **Indstillinger → Kalender**. |
| `/mcp/<atlet>` giver 503 | `OAUTH_KV` mangler ([Claude-connector](#sæt-det-op-1) trin 1). |
| `/mcp` giver 410 | Fase 5 har én forbindelse pr. atlet: brug `/mcp/simon` eller `/mcp/karo`. |
| claude.ai siger, at connectoren ikke kan forbindes | Tjek URL'en (`https://<domæne>/mcp/<atlet>`) og at `/.well-known/oauth-protected-resource/mcp/<atlet>` svarer. Er siden "Kun Claude kan forbindes" vist, er klienten ikke claude.ai. "Ingen adgang": brugeren har ikke adgang til atleten. |
| Claudes forslag står som "Forældet" | Planen er skiftet siden forslaget. Bed Claude om et nyt mod den aktive version. |
| Status "Sync-fejl" | Tryk på statussen for fejlbeskeden. Data ligger sikkert lokalt og sendes ved næste sync. |
| Appen viser gammel version | Tryk **Opdater** i bjælken eller under **Indstillinger → App**. Kommer der ingen knap (en installation fra før knappen fandtes), så luk appen helt i app-skifteren og åbn den igen. Hjælper det ikke: tjek at statussen siger **Synket**, slet appen fra hjemmeskærmen og tilføj den igen fra Safari. |

Logs: **Workers & Pages → traeningsnav → Logs** (observability er slået til), eller `npx wrangler tail`.

## Sådan virker det

### Design

Native iOS-følelse med svævende glas over en rolig farve, der følger dagens pas. Hver skærm besvarer ét spørgsmål, og det
vigtigste tal står stort i en pink-til-rød gradient. Lys og mørk følger telefonen.

- **Baggrund** (`src/ui/Ambient.tsx`): to til tre radiale CSS-gradienter, der står stille. Styrke er pink, løb orange,
  mobilitet grøn og hviledag indigo; er en monitor gul eller rød, er den grå. Et pas' egen side har passets farve.
- **Glas** er fire utilities i `src/styles.css` med tokens i `tokens.css`: `glass-bar` (fanebjælke, topbar, pausetimer),
  `glass-float` (runde knapper, tal i logningen, tooltip), `glass-sheet` (ark) og `glass-hero` (ét helte-kort pr. skærm).
  Lister, tabeller, felter, grafer og lange tekster står på `--surface`. Aldrig glas på glas, højst fem slørede flader ad
  gangen, og blur animeres aldrig. `backdrop-filter` må kun stå i `styles.css`. Uden støtte, ved "reducér gennemsigtighed"
  eller øget kontrast på telefonen, og med kontakten **Indstillinger → Udseende → Reducér gennemsigtighed**
  (`src/lib/transparency.ts`, gemt på telefonen) bliver glas til `--surface`.
- **Form:** radius 28 på helte-kort, 22 på kort, 14 på felter, knapper og bjælker helt runde. Primærknappen er 54 px og
  der er én pr. skærm; ved gult og rødt lys er Start neutral. Felter er hvide direkte på siden og grå på et kort (`--field`).
- **Faner:** I dag, Plan, Log, Mål, Historik (`src/logic/navigation.ts`, også sidemenuen og ⌘K). `/uge` og `/kalender` er
  Plan i visningen Uger og Måned, så gamle links med uge, måned eller dato rammer rigtigt.
- **Bevægelse:** tryk svarer med `scale(.97)`, og gentagne handlinger er under 200 ms. Fra et kort til dets side bliver
  rækkens titel til sidens titel (`src/lib/transition.ts`, View Transitions hvor de findes). Ved reduceret bevægelse er der
  kun opacitet.
- **Tokens** i `src/styles/tokens.css`: brand, flader og tekst (iOS-systemfarver), kategorifarver og trafiklys, lys og
  mørk. `src/styles.css` eksponerer dem for Tailwind og slår Tailwinds egne farver fra, så komponenter kun kan bruge
  tokens. Gradienten bruges kun til logo, heltetal, primærknap, graf, pausetimer og aktiv fane. Lille rød tekst bruger
  `--brand-ink` og grå tekst `--ink-2`; `--brand-red` og `--ink-3` er til flader og ikoner (for svag kontrast til tekst).
- **Rytme:** kort og lister har 16 px luft i siderne, så teksten flugter ned gennem siden; 12 px mellem kort og 40 px
  mellem sektioner (`Card` og `Group` i `src/ui/InsetList.tsx`). Sidens bredde står ét sted (`pageWidth` i
  `src/ui/LargeTitle.tsx`): én spalte på telefon, to kort ved siden af hinanden fra 768 px, sidespalte fra 1280 px.
  Skærmene skal også kunne bruges på 320 px.
- **Rækkefølge:** hver side fortæller sit svar oppefra. **I dag:** ugen, smerten, dagens pas, søvn og HRV, mobilitet, forslag,
  seneste træning og næste mål. Mangler morgenscoren, er den første spørgsmål, og en gul eller rød monitor er sidens største
  kort (`src/components/today/`). **Plan:** km pr. uge og ugerne under hinanden fra denne uge. **Log:** løb fra uret, der ikke
  er logget, og derefter alt, man selv kan logge eller måle. **Mål:** næste A-mål med vejen dertil
  (`src/components/goals/GoalHero.tsx`), dets kurve, de andre mål, hvor du er nu, grafer og tidslinjen.
- **Løbepas** (`src/components/RunPlan.tsx`): blokkene tegnes kun, når hovedsæt, pause og opvarmning kan læses helt i planens
  tekst, og alle varigheder er i tid (`src/logic/runBlocks.ts`). Ellers står teksten i samme kort uden figur.
- **Grafer** (`src/ui/TimeChart.tsx`, `LineChart.tsx`) tegnes i rigtige pixels. Aksens trin (`src/logic/ticks.ts`) er tal, etiketten kan vise
  uden at runde af (tider i hele sekunder og minutter); tætte punkter bliver til små prikker, og kilderne forklares kun,
  når der er mere end én.
  Man trækker langs kurven (`src/ui/scrub.ts`), trykker eller bruger piletasterne; lodret scroll virker stadig. Overskriften er
  konklusionen, når målingerne bærer den, ellers grafens navn (`trendTitle` i `src/logic/conclusion.ts`).
- **To rammer, samme sider** (`src/components/AppFrame.tsx`): under 1024 px fanebjælken i bunden, derover en fast
  sidemenu til venstre (`src/desktop/`). Bredden står i `--nav-w`, som faste elementer (topbar, pausetimer) også starter
  efter. Fra 1280 px har I dag, Plan og øvelsens historik en sidespalte (`Columns` i `src/ui/Screen.tsx`), Historik viser
  listen og den valgte øvelse side om side, og ark er dialoger midt på skærmen. Kalenderen viser sessionernes navne fra
  1024 px.
- **Søgning på computer:** ⌘K / Ctrl+K hopper til en side, øvelse, et mål eller en indstilling. Virker offline.
- **Astryx** (`@astryxdesign/core`) leverer sidemenuen og søgningen. Temaet i `src/desktop/theme.ts` peger på appens egne
  tokens, så farver kun rettes ét sted. Pakken hentes kun på computer (`assets/desktop/`, uden for precachen; service
  workeren gemmer den første gang, den bruges). Kan den ikke hentes, bruges fanebjælken. Siderne bygges af `src/ui/`.
- **Systemfonten** (SF Pro på iPhone), tabulære cifre overalt. Ingen fontfiler.
- **Primitiver** i `src/ui/`: `LargeTitle`, `InsetList`, `ExerciseRow`, `HeroNumber`, knapper, `Segmented`, `Wheel`
  (talhjul), `Ring`, `TabBar`, `Sheet`, `LineChart`, felter og trafiklys. `Ambient`, `ScoreSlider`. Skærmene bygges kun af dem.
  `/dev/ui` viser dem alle i lys og mørk; siden findes kun i dev-build (`npm run dev`).
- **Ikonfliser:** kategorien kommer fra planens fokusområde (`src/logic/category.ts`). Ikoner er
  [Phosphor](https://phosphoricons.com) (MIT).
- **Logning** er bygget som Hevy: hele træningen på én side. Scenen øverst (`src/components/session/Stage.tsx`) viser figuren
  for den øvelse, man er nået til, og bliver lav, når siden ruller, eller tastaturet er åbent; derover luk, tid, volumen og
  **Afslut**. Fremdriftslinjen har ét led til mobiliteten og ét pr. øvelse. Pausetimeren vokser ud af ✓ og kan trækkes op til
  den store ring. Afslutningen (`session/Summary.tsx`) sammenligner volumen, tid og sæt med samme pas sidst; smerten er én
  skyder, der er grå og ikke gemmes, før den er rørt. Mobiliteten står først og kan foldes sammen. Hver øvelse er et kort
  med figur, navn (tryk: historik), piller for pause, note og RPE, og sættene som en tabel **Sæt · Sidst · Kg · Reps · ✓**
  med **Fjern sæt** og **Tilføj sæt** under. Felterne viser sidste gangs tal (ellers planens mål) i gråt, så et sæt magen til sidst er ét
  tryk på ✓; skriver man et tal, gemmes det i stedet. Et færdigt sæt bliver grønt. Ensidige øvelser logges som runder
  (sæt 1, 2, 3) med samme tal på begge sider; i ⋯-menuen viser **Forskellig vægt eller reps pr. side** siderne hver for
  sig (valget huskes pr. øvelse på telefonen). Menuen har også "Samme som sidst", alternativet, historikken og **Flyt
  op/ned** (dagens rækkefølge, fx flere øvelser ved samme maskine i træk; et superset flyttes samlet). Slår et
  sæt rekorden (vægt × reps), får øvelsen "Ny rekord".
- **Se et pas uden at starte det:** titlen på dagens kort, rækkerne under "Resten af ugen", Plan og dagssiden åbner passets side
  (`/session/<sessionId>?uge=<n>&dag=<d>`, `sessionHref` i `src/lib/sessions.ts`). Den viser øvelser, blokke eller stillinger, og
  træningen oprettes først med knappen nederst. På computer kan øvelseslisten på I dag foldes sammen; valget huskes på enheden.
- **Mobilitet** har sin egen side (`/session/mobilitet`, `src/pages/MobilitySessionPage.tsx`) med planens indledning og hver øvelses
  figur, dosering og udførelse. Den startes i afspilleren eller logges med **Jeg har lavet den**. Mobiliteten hører til dagen, ikke
  ugen, så den kan også tages, før planen begynder. Uden en mobilitetsblok i planen logges den som en aktivitet med tid.
- **Hele træningen:** "Se hele træningen" i dagens kort på I dag viser hele sessionen i ét ark: figur, dosering, sidste
  gang og fremskridt pr. øvelse, talt i runder.
- **Måned** (i Plan, `/kalender?m=YYYY-MM`): måneden mandag–søndag med planens ugenummer i venstre side og en prik
  pr. session i passets farve: fyldt = lavet, ring = planlagt, grå ring = misset eller sprunget over (plus en grøn
  prik for en dag med mobilitetsrunde). Samme regler som kalenderfeedet: en lavet session står på den dag, den blev
  lavet, en planlagt på sin (evt. flyttede) dag (`src/logic/calendar.ts`). Under gitteret står måneden i tal
  (træninger, løbe-km, dage med mobilitet). Alt læses fra den lokale database, så kalenderen virker offline.
- **Dagens overblik** (`/dag/<dato>`): tryk på en dag i kalenderen, på en dag i ugebåndet på **I dag** eller på
  ugedagen i et ugekort under **Historik → Uger**. Øverst sæt, volumen, løbe-km og tid for dagen; derefter hver
  session med status (lavet, planlagt, misset, sprunget over, "planlagt torsdag" hvis den er lavet en anden dag),
  varighed, RPE, smerte pr. monitor med trafiklys og noten. Lavede styrkesessioner viser hver øvelse med figur, sæt,
  vægt, reps, RPE og note; planlagte viser øvelserne med ugens dosering og en **Start**-knap. Løb viser distance, tid,
  tempo og puls. Til sidst mobilitetsrunderne punkt for punkt, morgenens smertescore, målinger og ugens fokus. Pilene
  øverst skifter dag; en øvelse åbner dens historik og graf.
- **Øvelsesillustrationer:** hver øvelse og hvert mobilitetspunkt har en tændstiksmand (`src/logic/illustrations.ts`),
  defineret som led-vinkler for en start- og en slutstilling (`src/logic/figure.ts`). Figuren bevæger sig blødt mellem
  dem, lemmerne bevarer deres længde, og et valgt led (fx foden) står fast. `pins` holder flere hænder og fødder på
  deres sted, `short` forkorter led, der peger mod den, der kigger, og `curve` runder ryggen. En miniature står ved
  navnet i logningen, på historikken og i mobilitetslisten; tryk viser bevægelsen. Nye øvelser i en plan får en figur på
  id eller genkendes på navnet; en test fejler, hvis en af planens øvelser mangler en (både `plan.v1.json` og listen over
  Simons nuværende plan i `test/design.test.ts`), eller hvis en figur går gennem gulvet. `/dev/figurer` (dev-build) viser
  dem alle med start og slut; `?vis=rdl,sideplanke` viser udvalgte større.
- **Logo** i `brand/` (kilde: `brand/icon.svg`); `npm run icons` laver resten.
- **Screenshots:** `npm run screenshots` starter Vite, svarer selv på `/api` med fem ugers falsk historik
  (`scripts/screenshots/fixtures.ts`) og fotograferer skærmene mandag i uge 6. `SCREENSHOT_DIR=<mappe>` lægger dem et andet sted. Kræver Playwrights Chromium
  (`npx playwright install chromium`). Uden SF Pro (Linux) bruges Inter som stedfortræder, hvis den er installeret.

### Logning og sync

- Alt gemmes først i IndexedDB (Dexie, databasen `traeningsnav-<brugerId>`) og lægges i en udbakke, hvor hver post bærer
  atletens slug. Der er ingen gem-knap, og intet tabes, hvis appen lukkes.
- Sync kører efter hver ændring, når nettet kommer tilbage, når appen får fokus og hvert minut:
  `POST /api/a/<atlet>/sync/push` sender hele poster med last-write-wins på `updated_at` (kun ejeren; posterne gemmes på
  rutens atlet, og en post med samme uuid hos en anden atlet overskrives aldrig: den meldes i `rejected`, bliver i
  udbakken og vises som en sync-fejl).
  `GET /api/a/<atlet>/sync/pull?since=<cursor>` henter alt ændret siden, inklusive sletninger som tombstones.
- Sæt, øvelsesnoter og mobilitetstjek har deterministiske uuid'er (træning + øvelse + side + sæt; mobilitetsrunder: atlet + dato + runde + punkt;
  flytninger: atlet + uge + session),
  så hurtige ændringer aldrig giver dubletter.
- En ny installation henter alt fra D1 ved første sync.
- Pausetimeren gemmer kun sluttidspunktet, så den er korrekt efter slukket skærm og genstart.
- **Ud over planen** kan man i en træning tilføje sæt (**Tilføj sæt**) og øvelser (**Tilføj øvelse** i oversigten og
  på Afslut). Der gemmes intet nyt: et ekstra sæt er en sætlog med et sætnummer over planens, og en ekstra øvelse er
  en øvelse med sætlogs, som sessionen ikke har i ugen (`src/logic/extras.ts`). De oprettes som tomme sætlogs, som
  historikken først tæller, når der er logget noget. En helt ny øvelse kommer først i planens katalog (ny planversion,
  kræver net). Ekstra sæt og øvelser kan fjernes igen; en planlagt øvelse fjernes for en uge i planen (**Kun uge N**).
- **Dagens opsætning:** **Fjern sæt** fjerner det sidste sæt, også et af planens (der er altid mindst ét tilbage), og
  **Tilføj sæt** sætter først de fjernede tilbage. Rækkefølgen ændres med **Flyt op/ned**. Begge dele gælder kun den
  træning og gemmes som JSON i `workouts.layout` (`{"order":[pladser],"removed":{øvelse:[sætnumre]}}`,
  `src/logic/layout.ts`); planen ændres ikke. Fremskridt og "Hele træningen" følger opsætningen.

### Flytning og andre aktiviteter

- **Flyt en session:** ⋯ ud for et pas i **Plan**, eller **Flyt** på passets egen side, flytter den til en anden dag i
  samme uge. Flytningen gemmes i `schedule_overrides`, og planen ændres ikke. Står sessionen flere gange i
  ugen, flyttes kun den ene forekomst (`planned_day`), og den kan ikke lægges på en dag, hvor sessionen står i forvejen.
  `shared/schedule.ts` lægger flytningerne ovenpå planen for appen, `getWeek` og ugeopsummeringen
  (og kalenderfeedet i fase 2).
- **Spring over:** samme ark kan markere en session som sprunget over med en årsag
  (fx "Lyske/smerte") og en note. Den gemmes som en træning med `skipped_at` og `skip_reason` og vises i
  ugen og historikken i stedet for "Misset". Den kan fortrydes.
- **Spinning** har sin egen flise på **Log**. Står spinning i ugens plan, tilbydes planens pas først.
- **Anden aktivitet** (padel, fodbold …) logges under **Log** eller på I dag: en træning uden for planen med `type = 'cardio'` og sportens
  navn i `workouts.activity`. Du logger tid, puls, evt. distance, RPE, note og smerte. Den tæller med i
  trafiklyset men ikke som en planlagt session.

### Progression

"Klar til mere vægt" vises på en øvelse, når alle planlagte sæt sidste gang ramte toppen af
rep-intervallet, og øvelsens RPE var logget og ≤ planens mål (`shared/progression.ts`).
Tallene ændres aldrig automatisk.

**Fremgang** (**Historik → Fremgang**, `shared/strength.ts`) viser, om du bliver stærkere. Hver øvelse sammenlignes fra
første til seneste gang i perioden (1 md, 3 mdr eller alt):

- Vægtøvelser måles på **beregnet 1RM** (Epley: det bedste sæt, vægt × (1 + reps / 30)), så både flere kilo og flere reps
  på samme vægt er fremgang. Rækken viser også topvægt og reps ved topvægt, fx `50 → 60 kg · 8 → 10 reps`. En vægtøvelse
  taget uden vægt (fx armstrækninger) måles på reps. Kropsvægt måles på reps i bedste sæt, tid på længste sæt.
- For en "X eller Y"-øvelse sammenlignes kun gange med den senest valgte mulighed, så kabel og håndvægt ikke blandes.
- Øvelserne deles i **Går frem**, **Står stille** (under 1 %) og **Går tilbage**, med en lille kurve og ændringen i procent.
- Øverst **typisk fremgang** uge for uge: medianen af alle øvelsers fremgang i forhold til deres første gang, så én
  øvelse fra 2 til 10 kg ikke trækker kurven.

Grafen på en øvelse (**Historik → øvelse**) kan for vægtøvelser vise **Vægt** (topvægt), **Reps** (reps ved topvægt),
**Styrke** (beregnet 1RM) og **Volumen**; for kropsvægt reps i bedste sæt eller i alt, og for tid længste sæt eller i alt.
Trænervisningen har samme fane (hentet fra serveren, én forespørgsel pr. øvelse).

### Smerte-trafiklys (pr. monitor)

Trafiklyset gælder pr. monitor (`monitors`, fx "Venstre lyske") og pr. session; scorerne ligger i `pain_scores`
(`kind = 'under'` pr. træning, `'morgen'` morgenen efter). Reglen står ét sted, `shared/painRules.ts` (`trafficLight`,
`morningTrend`), og bruges af appen, services, MCP og kalenderfeedet. Grænserne gemmes pr. monitor (migration `0014`:
`green_max_under`, `green_max_morning`, `yellow_max_under`, `yellow_max_morning`, standard 3, 2, 5 og 4):

- **Grøn:** under højst 3/10 **og** morgenen efter højst 2/10. Ømhed og stramhed på 1–2 dagen efter er forventet.
- **Gul:** under 4–5/10 **eller** morgenen efter 3–4/10.
- **Rød:** under mindst 6/10, morgenen efter mindst 5/10, **eller** gul to sessioner i træk for samme monitor.
- **Afventer:** morgenscoren mangler. **Ukendt:** scoren under træning mangler. En kendt score i det gule eller røde
  område afgør farven, selv om den anden mangler.
- **Tendens** (en advarsel, ikke en farve): "stigende", når gennemsnittet af morgenscorerne de sidste 7 dage er mindst 1
  højere end i de 7 dage før. Vises på **Plan** (i den aktuelle uge) og i `hent_status`.
- **Handling:** grøn → fortsæt og progressér; gul → ét trin tilbage; rød → stop, nogen skal se på det.

Farven gemmes ingen steder: den beregnes ved læsning ud fra scorerne og monitorens grænser, så al historik altid vises
efter den gældende regel. Grænserne står under **Indstillinger → Overvågning** og ændres med et forslag fra Claude
(`foreslaa_overvaagning`, handlingen `aendr_graenser`), som godkendes i appen.

Morgenspørgsmålet ("Hvordan er venstre lyske i morges? Ømhed og stramhed tæller med.") kommer dagen efter, første gang
appen åbnes (ét pr. monitor), med skalaen fra monitorens grænser under: 0–2 normal ømhed · 3–4 mere end normalt · 5+
smerte. En session kan ikke afsluttes uden en score for hver aktiv monitor. Ugeprikker og status viser det værste lys pr.
træning.

### Yoga og TV

En yogarutine er en mobilitetssession med `yoga` i planen (`shared/plan.schema.ts`): områder, tid til overgange og
stillinger med sekunder (pr. side for ensidige, evt. længere på den ene side). Kataloget, generatoren og tidslinjen
ligger i `shared/yoga.ts`, så appen, TV'et og MCP regner ens.

- **Claude laver den** med `foreslaa_yogarutine`: hvor lang tid, hvilke områder og hvor ofte. Generatoren tager en
  åbning, fokusområdernes stillinger på skift (vigtigste først), og en afslutning, og skalerer holdetiderne, så rutinen
  rammer tiden (fokusstillinger holdes op til dobbelt så længe, før resten af kroppen kommer med). Aktive
  mobilitetstests giver et område (fx knee-to-wall → ankler), og den side med lavest værdi får 1,5 × tid og tages først.
  Dagene vælges jævnt fordelt og helst uden styrke. Det er et almindeligt patch-forslag, som godkendes på **I dag**.
- **Afspilleren** (`src/pages/YogaPage.tsx`): oversigt før start, så figur, stillingens navn, side, nedtælling, cue og
  hvad der kommer bagefter. ⏮ ⏯ ⏭, og **Afslut** gemmer træningen med varighed og note. Tilstanden (spiller, hvor langt)
  ligger i localStorage som pausetimeren og overlever slukket skærm. Skærmen holdes tændt.
- **Lyde** (`src/lib/yogaSound.ts`, Web Audio, ingen filer): klokke + oplæsning af næste stilling, ding-dong +
  "Skift side" ved skift af side, tre tik før en stilling, en lys tone ved start, en blød tone halvvejs i hold på
  mindst 60 s, og en gong til sidst. Lydene planlægges på lydurets tidslinje, så de kommer præcist. Lyd og stemme slås
  til og fra under højttaler-ikonet. iPhone spiller ikke app-lyde med lydløs-knappen slået til.
- **Cast til TV:** TV-ikonet → **Start TV-visning** giver en kode på seks cifre. Åbn `<domæne>/tv` i TV'ets browser (eller
  på en computer med HDMI) og skriv koden; **Del link** sender det direkte link. I Chrome (Android/computer) caster
  **Cast til Chromecast** siden direkte. Telefonen er fjernbetjening: TV'et henter tilstanden hvert 1,5 s og regner selv
  nedtællingen ud fra serverens ur, så kun start/pause/spring skal over nettet. Med **Lyd på TV'et** er telefonen stille.
  TV'et er altid mørkt; første tryk på OK slår lyden til. Casten (`cast_sessions`) udløber efter 3 timer uden opdatering.
- **Apple TV/AirPlay:** skærmspejling fra Kontrolcenter. Vendes telefonen på langs, viser afspilleren en TV-visning i
  fuld skærm.

### Mobilitetstests

Knee-to-wall er en test (`mobility_tests`) med enhed og "pr. side"; målingerne har `test_id` og `value_right`/`value_left`
(eller `value`). For tests pr. side vises forskellen venstre − højre. Påmindelsen kommer efter planens antal dage (14) pr. test.

### Påmindelser

**Indstillinger → Påmindelser** vælger, hvilke notifikationer enheden får (`shared/reminders.ts`): mobilitet kl. 6 på dage
uden styrke, vejning man/ons/fre kl. 7.00, mobilitetstest kl. 7.15 når der er gået 14 dage siden seneste måling (og højst
hver 14. dag), check-in søndag kl. 18.00, og mål og milepæle kl. 9.00 14 og 2 dage før datoen. Vejning, test og check-in
stopper på datoen **Til og med** (fra start planens sidste dag). På iPhone skal appen ligge på hjemmeskærmen.

Cronen `*/15 * * * *` kalder `sendDueReminders` (`worker/services/push.ts`), som kun sender det, der er tid til i dansk tid.
`push_sent` sørger for, at intet sendes to gange; en fejlet afsendelse prøves igen i en time. Teksten krypteres til enheden
(RFC 8291, `worker/services/webpush.ts`) og vises af `public/push-sw.js`.

### API

Alt under `/api` undtagen `/api/health` og `/api/auth/*` kræver en session. Data om en atlet ligger under
`/api/a/<atlet>/…` og går gennem `requireAccess(ctx, slug, minRole)` (`worker/auth.ts`): ingen adgang (eller ukendt
atlet) giver **404**, for lav rolle (træner der vil ændre noget) **403**. Mutationer kræver `Origin` = appens domæne.

| Metode | Sti | Hvad |
|---|---|---|
| POST | `/api/auth/login/options`, `/api/auth/login/verify` | Passkey-login (sætter session-cookien) |
| GET | `/api/auth/invite/:token` | Invitationens navn, og om det er en gendannelse |
| POST | `/api/auth/invite/:token/options`, `…/verify` | Registrér passkey via invitation (ny bruger får sin egen atlet) |
| POST | `/api/auth/logout` | Slet sessionen |
| GET | `/api/me` | Brugeren og atleterne med rolle |
| POST | `/api/me/onboarding` | `{ name, thresholdHr, coach }` |
| GET/PATCH/DELETE | `/api/me/passkeys[/:id]` | Passkeys (den sidste kan ikke slettes) |
| POST | `/api/me/passkeys/options`, `…/verify` | Tilføj passkey |
| GET | `/api/admin/users` | Brugere og åbne invitationer (admin) |
| POST | `/api/admin/invites` | `{ name, isAdmin, userId? }` → invitationslink (admin). `userId` må kun være ens eget (ellers 403) |
| GET/PATCH | `/api/a/:slug/profile` | Navn, tærskelpuls, fulgte øvelser, monitors, mobilitetstests, rolle |
| POST/PATCH | `/api/a/:slug/monitors[/:id]`, `/api/a/:slug/mobility-tests[/:id]` | Overvågning (ejer) |
| GET/POST/DELETE | `/api/a/:slug/sharing[/:userId]` | Hvem har adgang; giv/fjern trænerrollen (ejer) |
| GET | `/api/a/:slug/plan/active` | Aktiv planversion, eller `null` uden plan |
| GET | `/api/a/:slug/plan/versions` | Alle planversioner |
| POST | `/api/a/:slug/plan/versions` | `{ baseVersion, note?, plan }`: planen redigeret i appen bliver en ny aktiv version (ejer; 409 hvis en anden version er aktiv) |
| POST | `/api/a/:slug/plan/versions/:version/activate` | Skift eller rul tilbage til en version (ejer) |
| GET | `/api/a/:slug/plan/weeks/:weekNo` | Ugens sessioner med konkret dosering |
| POST | `/api/a/:slug/sync/push` | Gem poster fra klienten (ejer) → `{ received, rejected }` |
| GET | `/api/a/:slug/sync/pull?since=` | Hent poster ændret siden cursor |
| GET | `/api/a/:slug/trends/pain?from=YYYY-MM-DD` | Trafiklys pr. monitor og træning |
| GET | `/api/a/:slug/trends/mobility` | Målinger pr. mobilitetstest |
| GET | `/api/a/:slug/history/exercises` | Øvelser med historik (trænervisning) |
| GET | `/api/a/:slug/history/exercises/:exerciseId?limit=` | Alle gange en øvelse er logget, nyeste først |
| GET | `/api/a/:slug/history/weeks/:weekNo` | Ugens sessioner, volumen pr. øvelse, løbe-km og trafiklys |
| GET | `/api/a/:slug/export` | Alle atletens data som én JSON-fil (ejer) |
| GET | `/api/a/:slug/calendar` | Om der er et feed, og kalenderindstillinger (ejer) |
| POST | `/api/a/:slug/calendar/token` | Nyt abonnementslink; det gamle holder op med at virke (ejer) |
| PUT | `/api/a/:slug/calendar/settings/:type` | `{ all_day, start_time: "HH:MM", duration_min }` for `styrke`, `løb` eller `cardio` (ejer) |
| GET | `/api/a/:slug/proposals?status=afventer` | Claudes forslag med læsbar diff, nyeste først |
| GET | `/api/a/:slug/proposals/:id` | Ét forslag |
| POST | `/api/a/:slug/proposals/:id/approve` | Godkend (ejer). 409 hvis forslaget er afgjort eller forældet |
| POST | `/api/a/:slug/proposals/:id/reject` | Afvis (ejer) |
| GET | `/api/a/:slug/goals` | Oversigt: smerte, næste A-mål, aktive, pausede og afsluttede mål, milepæle de næste 14 dage, COROS-alder |
| GET | `/api/a/:slug/goals/timeline?from=&to=` | Blokke (planversioner), mål og milepæle i intervallet (standard 4 uger tilbage, 16 frem) |
| GET | `/api/a/:slug/goals/charts` | Alle grafer i Mål (km/uge, løbsform, tærskel, styrke, vægt, belastning vs. smerte, restitution) |
| GET | `/api/a/:slug/goals/:id` | Ét mål med fremdrift, serie, procesmål, milepæle og km-rampe |
| GET | `/api/a/:slug/metrics/:key?from=&to=` | Én metriks serie med kilde pr. punkt |
| GET | `/api/a/:slug/coros` | Seneste værdi pr. gemt metrik og kilde, løb med COROS-aktivitet, forbindelsens tilstand |
| GET | `/api/a/:slug/coros/activities?date=` | Træninger fra uret med splits og puls pr. minut |
| POST | `/api/a/:slug/coros/connect` | Start login hos COROS → `{ url }` (ejer) |
| POST | `/api/a/:slug/coros/sync` | Hent nu → forbindelsens tilstand (ejer) |
| POST | `/api/a/:slug/coros/activities/:id/log` | Føj et løb fra uret til loggen (ejer) |
| DELETE | `/api/a/:slug/coros/connection` | Afbryd og slet tokens (ejer) |
| GET | `/api/a/:slug/withings` | Forbindelsen til Withings; uden secrets også callback-adressen til opsætningen |
| POST | `/api/a/:slug/withings/connect` | Start login hos Withings → `{ url }` (ejer) |
| POST | `/api/a/:slug/withings/sync` | Hent nu → forbindelsens tilstand (ejer) |
| DELETE | `/api/a/:slug/withings/connection` | Afbryd og slet tokens (ejer) |
| GET | `/api/withings/callback` | Withings sender browseren hertil efter login; videre til `/datakilder` |
| GET | `/api/coros/callback` | COROS sender browseren hertil efter login; videre til `/datakilder` |
| GET | `/api/a/:slug/goal-proposals[/:id]` | Claudes målforslag med læsbar diff |
| POST | `/api/a/:slug/goal-proposals/:id/approve`, `…/reject` | Godkend eller afvis (ejer). 409 hvis forældet |
| PUT | `/api/a/:slug/calendar/goals` | `{ showGoals?, showMilestones? }` (ejer) |
| GET | `/api/a/:slug/mcp/audit` | De seneste 20 MCP-kald på atleten (ejer) |
| POST | `/api/a/:slug/cast` | `{ title, routine, state }`: start TV-visning af en yogarutine → `{ token, code }` (ejer) |
| PUT/DELETE | `/api/a/:slug/cast/:token` | Telefonens tilstand `{ playing, elapsedMs, tvSound }` → `{ serverNow, tvSeenAt }`; afslut (ejer) |
| GET | `/api/cast/:token` | TV'et (uden login): rutinen og tilstanden med serverens ur |
| GET | `/api/cast/kode/:code` | Koden på seks cifre → token. Forkerte koder tæller i rate limit pr. IP |
| GET | `/cal/:slug/:token.ics` | Kalenderfeedet (`text/calendar`). Forkert atlet eller token giver 404 |
| POST | `/mcp/:slug` | MCP (Streamable HTTP). Kræver et OAuth-token til netop den atlet |

### Service-funktioner (bruges af API'et og MCP)

Forretningslogikken ligger i `worker/services/` og tager `db: D1Database` og `athleteId` som de første parametre, uden
HTTP. Ingen forespørgsel mod en atlet-tabel er uden `WHERE athlete_id = ?`:

| Funktion | Fil |
|---|---|
| `resolveAccess(db, userId, slug, minRole)`, `getProfile`, `listMonitors`, `listMobilityTests`, `getSharing`, `grantCoach`, `revokeAccess` | `athletes.ts` |
| `getActivePlan(db, athleteId)`, `findActivePlan`, `getWeek`, `listPlanVersions`, `activatePlanVersion` | `plan.ts` |
| `getExerciseHistory`, `getExerciseOverview`, `getWeeklySummary`, `exportAll` | `history.ts` |
| `getPainTrend(db, athleteId, fromDate)`, `getMobilityTrend(db, athleteId)` | `trends.ts` |
| `pushChanges(db, athleteId, changes)`, `pullChanges(db, athleteId, since)` | `sync.ts` |
| `buildCalendarFeed`, `getCalendarSettings`, `setCalendarSetting`, `rotateCalendarToken`, `verifyCalendarToken` | `calendar.ts` |
| `createProposal`, `createNewPlanProposal`, `createMonitoringProposal`, `listProposals`, `approveProposal`, `rejectProposal` | `proposals.ts` |
| `createCoachNote`, `listCoachNotes` | `notes.ts` |
| `getGoalOverview`, `getGoalDetail`, `getMetricSeries`, `getCharts`, `getTimeline` | `goals/index.ts` |
| `createGoalProposal`, `listGoalProposals`, `approveGoalProposal`, `rejectGoalProposal` | `goals/proposals.ts` |
| `saveCorosData`, `saveMeasurements`, `corosOverview`, `corosLatest` | `goals/snapshots.ts` |
| `startLogin`, `finishLogin`, `accessToken`, `disconnect` | `coros/oauth.ts` |
| `syncCoros`, `syncDueConnections`, `listActivities`, `logActivity` | `coros/sync.ts` |
| `startLogin`, `finishLogin`, `disconnect`, `syncWithings`, `syncAllWithings`, `syncBeforeReminder` | `withings/sync.ts` |
| `listWorkouts`, `logRun` | `workouts.ts` |
| `createSession`, `getSessionUser`, `createInvite`, `redeemInvite`, passkeys | `users.ts` |
| `recordMcpCall`, `listMcpAudit`, `authAttemptStatus`, `recordAuthAttempt` | `audit.ts` |

### Struktur

```
src/        frontend (React, Tailwind, Dexie); src/ui/ designets primitiver, src/desktop/ sidemenu og søgning på computer, src/styles/tokens.css farverne
worker/     Hono-API; forretningslogik i worker/services/; MCP-værktøjer i worker/mcp/, OAuth i worker/oauth/
shared/     zod-skemaer, plan-resolver og ren logik (historik, trafiklys, progression), brugt begge steder
migrations/ D1-migrationer (køres automatisk); migrations-pending/ venter på bekræftelse
plan/       traeningsplan.xlsx, seed- og versionsscripts, genereret plan
scripts/    invite (invitationslink fra CLI), verify-migration (migrationer mod en kopi af produktionen), icons og screenshots
brand/      logo og appikoner (kilde: icon.svg)
test/       vitest; test/d1.ts er en D1-adapter over node:sqlite, test/world.ts to atleter med sessioner,
            test/authenticator.ts en passkey i software. test/to-atleter.test.ts prøver alle API-ruter og MCP-værktøjer
            som ejer, træner og fremmed: en ny rute eller et nyt værktøj skal have en række i dens tabel
```

## Mål og fremdrift

Fanen **Mål** samler mål, milepæle, træningsblokke og målinger. Beregningerne er rene funktioner i `shared/progress.ts`
og `shared/charts.ts`, som både appen (offline, fra IndexedDB), API'et og MCP bruger, så tallene er ens overalt.

**Grundregler**

- **Smerte går forud.** Er en monitor gul eller rød lige nu, står det øverst ("Venstre lyske gul siden 18. dec —
  fremdrift kommer efter"), i appen, på hvert mål og i `hent_maal`/`hent_maalfremdrift`.
- **Gæt aldrig.** Ingen mål seedes i koden. Metrik, målværdi og dato vælges altid af atleten (eller kommer fra et
  forslag, atleten godkender). Grafer viser kun punkter, der findes; huller interpoleres ikke.
- **Kilde pr. punkt.** Cirkel = Træningsnav, firkant = COROS, rombe = manuel, trekant = COROS (FIT, reserveret),
  trekant på spidsen = Withings. Er to kilder uenige samme dag, vises begge med en markering; der regnes med den
  manuelle, ellers Withings, ellers COROS.

**Mål.** Type (styrke, løb, vægt, mobilitet, proces, andet), dato, prioritet A/B/C, kriterium (metrik + målværdi +
retning `min`, `max` eller `hold` med tolerance) og status (aktiv, opnået, ikke nået, droppet, pauset). Et aktivt mål
uden tal skal have et procesmål (fx "lysken grøn i 85 % af sessionerne"). Styrkemål er bundet til ét `exerciseId`
(aldrig navnet); står øvelsen ikke i den aktive plan, siger målet det. Løbsmål har en 🏁-milepæl; den faktiske tid er
løbet med en COROS-aktivitet den dag. Vægtmål følger 7-dages snittet og viser den krævede takt i kg/uge; over
0,5 kg/uge står den neutrale note "hurtig takt ved siden af løbetræning".

**Fremdrift.** Baseline, seneste værdi med kilde og alder, mål og dage tilbage. Tendensen er en lineær regression over de
seneste 6 uger med mindst 4 punkter: **på sporet**, **tæt på** (projektionen mangler højst 2 %), **bagud** eller **for
lidt data**, og den viser hvilke punkter og hvilken periode den bygger på. Km-rampen viser planlagt mod faktisk km pr.
uge, loftet (forrige uges km + 10 %), uger over loftet og planens lette uger.

Km pr. uge og længste løb regnes på hele uger: den igangværende uge tæller først med, når den er slut, eller når målet
allerede er nået i den. Planlagt km læses af ugens `kmLabel`; "9 km + 21,1" er 30,1.

**Fremgang.** **Her er du nu** i Mål, også uden mål (`shared/fremgang.ts`, `src/components/Progression.tsx`):

- **Km pr. uge:** denne og sidste uge mod planen, snit af de seneste 4 hele uger (og ændringen fra de 4 før), og en graf
  fra 7 uger tilbage til planens slutning. Løb, der kun ligger på uret, tæller ikke med, men kan føjes til loggen herfra.
- **Styrke:** de øvelser atleten følger (højst 8, **Vælg øvelser**), fra første til seneste gang med samme regler som
  **Historik → Fremgang**. Er intet valgt, vises øvelser med et mål og de vægtøvelser i planen, der er logget mest.
  Valget ligger i `athletes.followed_exercises` og følger med på alle enheder; en træner ser det, men kan ikke ændre det.
- **Vægt:** 7-dages snittet og ændringen over ca. 4 uger, og det samme for fedtprocent og muskelmasse, når vægten måler
  dem (Withings). Tom, til der er en vejning.

**Sæt mål** på et kort åbner formularen med metrik og øvelse valgt (`/maal/ny?metrik=…`) og viser den seneste måling.
Målværdi og dato udfyldes aldrig. Øvelser på tid måles med `max_sek` (længste sæt).

**COROS.** Med en direkte forbindelse (**Datakilder**) henter Træningsnav selv: søvn, HRV, hvilepuls, restitution,
belastning, vægt, form og prognoser til `metric_snapshots` (unik pr. dag, metrik og kilde) og træninger til
`coros_activities`. Koden ligger i `worker/services/coros/`: en lille klient til COROS' MCP-server, login med OAuth
(PKCE), og parsere, der fejler på et ukendt format i stedet for at vise det som en dag uden data. Tokens er krypteret i D1,
og nøglen ligger i KV. Steder og koordinater gemmes ikke. Løb kobles til loggen, når dag og distance passer entydigt;
ellers står de som ikke koblet. Uden forbindelse kan Claude stadig gemme målinger med `gem_coros_data`. Under **Indstillinger → COROS** står seneste værdi pr. metrik, en manuel indtastning og antallet
af løb med COROS-aktivitet. Vægt tastes hurtigst i **Mål → Indtast vægt** (talhjul, én decimal). Alderen på nyeste
COROS-måling står altid i Mål, og efter 10 dage siges det tydeligt. FIT-import kan tilføjes senere som kilden
`coros_fit` uden migration.

**Løb fra uret.** Distance, tid og puls skal ikke tastes. Er dagens løb på uret, står det på **I dag**, og løbet åbner
udfyldt med splits, puls og zoner; tilbage er smerte, RPE og en note (`useWatchRun` i `src/data/coros.ts`). Mangler det,
hentes der én gang, når løbet åbnes, og ellers med **Hent fra uret**. Tal, man selv har tastet, overskrives aldrig, og er
der flere løb på uret samme dag, vælger man selv. **Føj til loggen** (I dag, dagssiden og Mål) knytter løbet til planens
løb samme dag, hvis det ikke er logget; ellers står det uden for planen. Intet løb logges, uden at man selv gør det, fordi
smertescoren kun kan komme fra atleten.

**Withings.** Forbundet under **Datakilder** henter Træningsnav selv `kropsvaegt_kg`, `fedtprocent_pct` og `muskelmasse_kg`:
hver time kl. 5–23, når appen åbnes, og lige før påmindelsen om vejning, som ikke sendes, når dagens vejning er der.
Dagens første måling bruges. Målinger, som vægten ikke er sikker på hvem ejer, og umulige værdier springes over; bekræfter
man målingen i Withings-appen, kommer den med. Hver hentning tager den seneste måned igen, så rettelser og sletninger hos
Withings følger med. Koden ligger i `worker/services/withings/`; tokens gemmes som COROS' (krypteret i D1, nøglen i KV),
og der bedes kun om adgang til målinger (`user.metrics`).

**Forsiden.** **I dag** viser ugen, smerte, dagens pas, form (HRV, hvilepuls og restitution hver for sig, aldrig én samlet
score), søvn (mod dit snit for de seneste 14 nætter), resten af ugen, seneste træning, nedtælling og datakilder. Et kort uden data siger, hvad der mangler. Pulszonerne er et
skøn: tid pr. zone regnes ud fra pulsen pr. minut og tærskelpulsen (profilens, ellers den seneste fra COROS). Splits i
tabel står på dagssiden. Udvalget ligger i `src/logic/dashboard.ts`, kortene i `src/components/dashboard/`.

**Plan.** Hvert løb viser sine kilometer: planens før løbet ("5 km"), og bagefter det løbede mod planen ("5,25 km af 5 km").
Planens tal er `targetKm`, ellers tallet i ugens tekst ("Rolig 5 km"; `plannedKm` i `src/lib/sessions.ts`). Siger planen
det ikke, vises der ikke et tal.

**Skærme.** Mål: næste A-mål med vejen dertil og kurven øverst, så de andre mål (aktive, pausede og afsluttede), Fremgang (**Her er du nu**) og grafer. Mobil: karrusel med minigrafer og
tidslinjen som lodret liste pr. uge. Desktop (≥ 1024 px): tidslinje og detalje
side om side, og graferne i to spalter. Tidslinjen viser mindst 4 uger tilbage og 12 frem med ugenumre og måneder; blokeringer er
skraverede hen over alle rækker. Blokkene overlapper ikke: en afløst plan slutter dagen før den nye begynder. Kun atleten kan oprette og rette; en træner ser alt og foreslår via Claude.
