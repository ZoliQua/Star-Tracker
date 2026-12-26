# ★ Star-Tracker

**Live dashboard: https://zoliqua.github.io/Star-Tracker/**

[English](#english) · [Magyar](#magyar)

![Checks](https://github.com/ZoliQua/Star-Tracker/actions/workflows/check.yml/badge.svg)
![License: MIT](https://img.shields.io/badge/license-MIT-f5c451)

---

## English

Star-Tracker watches every public repository of [@ZoliQua](https://github.com/ZoliQua) twice a day and shows what changed on a static dashboard:

- who **starred** a repository (or removed a star),
- who **forked** it, and which **forks have their own commits** (how far ahead they are, with commit messages),
- **new and closed issues**,
- **new, merged and closed pull requests**.

### The dashboard

The page is available in **English, German and Hungarian** (switch at the top; the choice is remembered). It has seven tabs:

| Tab | What it shows |
|---|---|
| **Overview** | A one-sentence summary of the last day, a sky map of the repositories (size = stars, position = time since last push, pulse = changed in the last 24 hours), totals, the filterable change log and a sortable repository table. |
| **Stars** | Notable stargazers (at least 100 followers on GitHub), returning supporters who starred several repositories, and every stargazer with the date of the star and follower count, with search and repository filter. |
| **Forks** | All forks with creation date, last push and how many commits they are ahead of or behind your default branch. |
| **Active forks** | Forks with commits that are not on your default branch, with their latest commit messages and a compare link. |
| **Tasks** | Open pull requests and issues, filterable separately (All / Pull requests / Issues) and by repository. |
| **Growth** | Stars and forks over time (3 months, 1 year or all time), rebuilt from the dates GitHub keeps for each star and fork, and the fastest-growing repositories with a 12-month sparkline. |
| **Traffic** | Daily views and clones, where visitors come from, the most visited pages, per-repository numbers, and release download counts. |

Tabs can be linked directly, for example `#stars`, `#forks`, `#active`, `#tasks`, `#growth` or `#traffic`.

### How it works

| File | Role |
|---|---|
| `scripts/check.mjs` | Fetches every repository from the GitHub API, compares it with the previous snapshot and writes change events. No dependencies, Node 20+. |
| `data/state.json` | The latest snapshot. |
| `data/events.json` | The change log, newest first. Events from the first run are tagged `baseline: true` (shown as “history”). |
| `data/history.json` | Totals over time (used for the 7-day changes). |
| `data/traffic.json` | Daily views and clones per repository. GitHub keeps traffic for 14 days only; this file keeps every day it has seen. |
| `data/users.json` | Public profiles of stargazers (name, company, followers), refreshed monthly, for the notable list. |
| `api/feed.json`, `api/tasks.json` | Machine-readable feed, written by `scripts/feed.mjs` (see below). |
| `api/rss.xml`, `api/rss.de.xml`, `api/rss.hu.xml` | The change log as RSS, in English, German and Hungarian. |
| `index.html` | The dashboard, a single static page. |
| `.github/workflows/check.yml` | Runs at 05:00 and 17:00 UTC (06:00 and 18:00 in Budapest in winter), commits the data and deploys GitHub Pages. |

Safety nets: if a repository cannot be checked, its previous snapshot is kept, so a failed request never looks like lost stars or deleted forks. The run then turns red and GitHub sends an email.

### Notifications

When a check finds something new, the workflow adds a comment to an open issue labelled `star-tracker-digest` in this repository (it opens one the first time and mentions you, so you are subscribed). The comment is written by `github-actions[bot]`, so GitHub notifies you by email and in the mobile app. Notable stargazers come first. Unsubscribe from the issue to stop the notifications; close it and a new one is opened on the next change. Checks without changes post nothing. The language is set by `notifyLang` in `config.json`.

### RSS

Follow the change log in any feed reader: [English](https://zoliqua.github.io/Star-Tracker/api/rss.xml), [Deutsch](https://zoliqua.github.io/Star-Tracker/api/rss.de.xml), [Magyar](https://zoliqua.github.io/Star-Tracker/api/rss.hu.xml).

### Setup

1. Fork or copy this repository and set `owner` in `config.json`.
2. **Settings → Pages → Source: GitHub Actions.**
3. **Required:** create a **classic** personal access token (https://github.com/settings/tokens/new) with the **`public_repo`** scope and add it as the repository secret `GH_PAT` (Settings → Secrets and variables → Actions).
   GitHub lists stargazers only to the repository owner with write access. A classic token without scopes gets 404, a fine-grained token gets 403, and the built-in `GITHUB_TOKEN` only sees its own repository. The script only reads.
   For **private repositories** use the `repo` scope and set `"includePrivate": true`. Note that the Pages site is public.
4. **Actions → Repo check → Run workflow** runs the first check and publishes the page.

### Run locally

```sh
GITHUB_TOKEN=$(gh auth token) node scripts/check.mjs
python3 -m http.server 8000   # then open http://localhost:8000
```

### Configuration (`config.json`)

- `owner`: the GitHub user to watch
- `includePrivate`, `includeForks`, `includeArchived`: which repositories to include
- `exclude`: repository names to skip
- `maxEvents`, `maxHistory`: how large the data files may grow
- `traffic`: collect views and clones (`true`). Traffic numbers are normally visible only to the owner; with this on they are published on the public page.
- `notableFollowers`: followers needed to count as a notable stargazer (default 100; also change `NOTABLE_MIN` in `index.html`)
- `notifyLang`: language of the notification comments (`en`, `de` or `hu`)

Scheduled GitHub workflows can start a few minutes late. During summer time the checks run at 07:00 and 19:00 Budapest time unless you change the cron to `0 4,16 * * *`.

### Machine-readable feed (for automations)

After every check the log is also published as plain JSON, for example for a scheduled Claude routine:

- **https://zoliqua.github.io/Star-Tracker/api/feed.json**: status, totals, changes since the last check and in the last 7 days, open tasks, active forks, and an `attention` list of items that probably need action (outside pull requests, unanswered issues, forks with recent commits).
- **https://zoliqua.github.io/Star-Tracker/api/tasks.json**: only the open pull requests and issues.

`feed.json` also carries 14-day traffic per repository, release download counts and the notable stargazers. Ids are stable, so an automation can skip what it already reported. Format: [docs/feed-schema.md](docs/feed-schema.md). The dashboard links both files on the Tasks tab and in the footer.

### Project

- License: [MIT](LICENSE)
- [Code of Conduct](CODE_OF_CONDUCT.md)
- [Contributors and how to contribute](CONTRIBUTORS.md)

---

## Magyar

A Star-Tracker naponta kétszer végignézi [@ZoliQua](https://github.com/ZoliQua) összes publikus repóját, és egy statikus dashboardon mutatja, mi változott:

- ki adott **star**-t (vagy vonta vissza),
- ki **forkolta** a repót, és melyik **forkban van saját fejlesztés** (hány committal jár előrébb, mik a commit-üzenetek),
- **új és lezárt issue-k**,
- **új, merge-elt és lezárt PR-ek**.

### A dashboard

Az oldal **angolul, németül és magyarul** is elérhető (a váltó felül van, a választást megjegyzi). Hét fülből áll:

| Fül | Mit mutat |
|---|---|
| **Áttekintés** | Egymondatos összefoglaló az elmúlt napról, a repók égtérképe (méret = starok, hely = mennyi ideje volt push, felvillanás = változás az elmúlt 24 órában), összesítések, szűrhető változásnapló és rendezhető repó-táblázat. |
| **Starok** | Kiemelt stargazerek (legalább 100 követő a GitHubon), a több repót is staroló visszatérő támogatók, és minden stargazer a star dátumával és a követőszámmal, kereséssel és repó-szűrővel. |
| **Forkok** | Az összes fork a létrehozás dátumával, az utolsó pusszal, és hogy hány committal jár előrébb vagy van lemaradva a te alapértelmezett ágadhoz képest. |
| **Működő forkok** | Azok a forkok, amelyekben van a te ágadon nem szereplő commit, a legutóbbi commit-üzenetekkel és összehasonlító linkkel. |
| **Feladatok** | Nyitott PR-ek és issue-k, külön szűrhetően (Mind / PR-ek / Issue-k) és repónként. |
| **Növekedés** | Starok és forkok időben (3 hónap, 1 év vagy teljes idő), a GitHub által minden starhoz és forkhoz tárolt dátumból visszaépítve, és a leggyorsabban növő repók 12 hónapos mini grafikonnal. |
| **Látogatottság** | Napi megtekintések és klónozások, honnan érkeznek a látogatók, a legnézettebb oldalak, repónkénti számok és a release-ek letöltésszáma. |

A fülekre közvetlenül is lehet linkelni, például `#stars`, `#forks`, `#active`, `#tasks`, `#growth` vagy `#traffic`.

### Hogyan működik

| Fájl | Szerep |
|---|---|
| `scripts/check.mjs` | Lekéri az összes repót a GitHub API-ból, összeveti az előző állapottal, és eseményeket ír. Nincs függősége, Node 20+ kell hozzá. |
| `data/state.json` | Az utolsó pillanatkép. |
| `data/events.json` | Változásnapló, a legfrissebb elöl. Az első futás eseményei `baseline: true` jelölést kapnak („előzmény”). |
| `data/history.json` | Összesítések időrendben (a 7 napos változásokhoz). |
| `data/traffic.json` | Napi megtekintések és klónozások repónként. A GitHub csak 14 napig őrzi a forgalmi adatokat; ez a fájl minden látott napot megtart. |
| `data/users.json` | A stargazerek nyilvános profilja (név, cég, követők), havonta frissítve, a kiemelt listához. |
| `api/feed.json`, `api/tasks.json` | Gépi feed, a `scripts/feed.mjs` írja (lásd lent). |
| `api/rss.xml`, `api/rss.de.xml`, `api/rss.hu.xml` | A változásnapló RSS-ként, angolul, németül és magyarul. |
| `index.html` | A dashboard, egyetlen statikus oldal. |
| `.github/workflows/check.yml` | 05:00 és 17:00 UTC-kor fut (télen 6:00 és 18:00 budapesti idő szerint), commitolja az adatokat és frissíti a GitHub Pages oldalt. |

Biztonsági háló: ha egy repót nem sikerül ellenőrizni, a script megtartja az előző állapotát, így egy sikertelen lekérés soha nem tűnik eltűnt starnak vagy törölt forknak. A futás ilyenkor pirosra vált, és a GitHub emailben értesít.

### Értesítések

Ha egy ellenőrzés újdonságot talál, a workflow hozzászól egy nyitott, `star-tracker-digest` címkéjű issue-hoz ebben a repóban (először létrehozza, és megemlít, így feliratkozol rá). A hozzászólást a `github-actions[bot]` írja, ezért a GitHub emailben és a mobilalkalmazásban is értesít. A kiemelt stargazerek kerülnek előre. Ha leiratkozol az issue-ról, megszűnnek az értesítések; ha lezárod, a következő változásnál új nyílik. Változás nélküli ellenőrzés nem ír semmit. A nyelvet a `config.json` `notifyLang` mezője adja meg.

### RSS

A változásnapló bármilyen hírolvasóban követhető: [English](https://zoliqua.github.io/Star-Tracker/api/rss.xml), [Deutsch](https://zoliqua.github.io/Star-Tracker/api/rss.de.xml), [Magyar](https://zoliqua.github.io/Star-Tracker/api/rss.hu.xml).

### Beállítás

1. Forkold vagy másold le ezt a repót, és a `config.json`-ban állítsd be az `owner` mezőt.
2. **Settings → Pages → Source: GitHub Actions.**
3. **Kötelező:** hozz létre egy **klasszikus** tokent (https://github.com/settings/tokens/new) **`public_repo`** scope-pal, és add hozzá a repo secretjeihez `GH_PAT` néven (Settings → Secrets and variables → Actions).
   A GitHub a stargazer-listát csak a repó tulajdonosának adja ki, írási joggal rendelkező tokennel. Scope nélküli klasszikus tokenre 404 jön, fine-grained tokenre 403, a beépített `GITHUB_TOKEN` pedig csak a saját repót látja. A script csak olvas.
   **Privát repókhoz** `repo` scope kell és `"includePrivate": true`. Figyelem: a Pages-oldal nyilvános.
4. **Actions → Repo check → Run workflow:** ez lefuttatja az első ellenőrzést, és élesíti az oldalt.

### Helyi futtatás

```sh
GITHUB_TOKEN=$(gh auth token) node scripts/check.mjs
python3 -m http.server 8000   # majd: http://localhost:8000
```

### Beállítások (`config.json`)

- `owner`: a figyelt GitHub-felhasználó
- `includePrivate`, `includeForks`, `includeArchived`: mely repók kerüljenek bele
- `exclude`: kihagyandó repónevek listája
- `maxEvents`, `maxHistory`: meddig nőhetnek az adatfájlok
- `traffic`: gyűjtse-e a megtekintéseket és klónozásokat (`true`). A forgalmi számokat alapból csak a tulajdonos látja; bekapcsolva a nyilvános oldalon is megjelennek.
- `notableFollowers`: hány követő kell a kiemelt stargazerséghez (alapból 100; az `index.html` `NOTABLE_MIN` értékét is írd át)
- `notifyLang`: az értesítő hozzászólások nyelve (`en`, `de` vagy `hu`)

A GitHub ütemezett workflow-i néha néhány perc késéssel indulnak. Nyári időszámítás idején a futások 7:00-kor és 19:00-kor lesznek, kivéve ha átírod a cront `0 4,16 * * *`-re.

### Gépi feed (automatizáláshoz)

Minden ellenőrzés után a napló sima JSON-ként is megjelenik, például egy ütemezett Claude-rutin számára:

- **https://zoliqua.github.io/Star-Tracker/api/feed.json**: állapot, összesítések, az utolsó ellenőrzés óta és az elmúlt 7 napban történt változások, nyitott feladatok, működő forkok, valamint egy `attention` lista arról, ami valószínűleg teendőt igényel (külső PR-ek, megválaszolatlan issue-k, friss committal rendelkező forkok).
- **https://zoliqua.github.io/Star-Tracker/api/tasks.json**: csak a nyitott PR-ek és issue-k.

A `feed.json` a 14 napos forgalmat repónként, a release-letöltéseket és a kiemelt stargazereket is tartalmazza. Az azonosítók (`id`) stabilak, így egy automatizmus átugorhatja, amit már jelentett. A formátum leírása: [docs/feed-schema.md](docs/feed-schema.md). A dashboard a Feladatok fülön és a láblécben is linkeli mindkét fájlt.

### A projektről

- Licenc: [MIT](LICENSE)
- [Magatartási kódex (Code of Conduct)](CODE_OF_CONDUCT.md)
- [Közreműködők és a közreműködés módja](CONTRIBUTORS.md)
