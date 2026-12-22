# Star-Tracker

Figyeli a GitHub-repóidat napi két alkalommal (6:00 és 18:00, budapesti idő szerint), és egy webes felületen mutatja, mi változott:

- ki adott **star**-t (vagy vonta vissza),
- ki **forkolta** a repót, és melyik **forkban van saját fejlesztés** (hány committal jár előrébb, mik a commit-üzenetek),
- **új vagy lezárt issue-k**,
- **új, merge-elt vagy lezárt PR-ek**.

## Hogyan működik

| Fájl | Szerep |
|---|---|
| `scripts/check.mjs` | Lekéri az összes repót a GitHub API-ból, összeveti az előző állapottal, és eseményeket ír. Nincs függősége, Node 20+ kell hozzá. |
| `data/state.json` | Az utolsó pillanatkép. |
| `data/events.json` | Változásnapló (legfrissebb elöl). Az első futás eseményei `baseline: true` jelölést kapnak. |
| `data/history.json` | Összesítések időrendben (a 7 napos változásokhoz). |
| `index.html` | A dashboard, statikus oldal. |
| `.github/workflows/check.yml` | Ütemezett futtatás, az adatok commitolása és GitHub Pages deploy. |

## Beállítás

1. Hozz létre egy GitHub-repót, és töltsd fel ezt a mappát (`main` branch).
2. **Settings → Pages → Source: GitHub Actions.**
3. **Kötelező:** hozz létre egy fine-grained tokent (github.com → Settings → Developer settings → Fine-grained tokens), *Repository access: Public repositories (read-only)*, más jogosultság nem kell. Add hozzá a repo secretjeihez `GH_PAT` néven: `gh secret set GH_PAT -R <owner>/Star-Tracker`. A beépített `GITHUB_TOKEN` csak a saját repót látja, más repók stargazer-listáját nem.
   A **privát repókhoz** a tokennek *All repositories* hozzáférés, valamint *Metadata, Issues, Pull requests: read* jogosultság kell, a `config.json`-ban pedig `"includePrivate": true`. Figyelem: a Pages-oldal nyilvános, így a privát repók adatai is látszani fognak rajta.
4. **Actions → Repo check → Run workflow:** ez lefuttatja az első ellenőrzést, és élesíti az oldalt.

## Helyi futtatás

```sh
GITHUB_TOKEN=$(gh auth token) node scripts/check.mjs
python3 -m http.server 8000   # majd: http://localhost:8000
```

## Beállítások (`config.json`)

- `owner`: a figyelt GitHub-felhasználó
- `includePrivate`, `includeForks`, `includeArchived`: mely repók kerüljenek bele
- `exclude`: kihagyandó repónevek listája
- `maxEvents`, `maxHistory`: meddig nőhetnek az adatfájlok

Megjegyzés: a GitHub ütemezett workflow-i néha néhány perc (terhelés esetén akár fél óra) késéssel indulnak. Nyári időszámítás idején a futások 7:00-kor és 19:00-kor lesznek, kivéve ha átírod a cron-t `0 4,16 * * *`-re.
