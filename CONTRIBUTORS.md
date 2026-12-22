# Contributors

## Maintainer

- [@ZoliQua](https://github.com/ZoliQua): idea, design and maintenance

## Contributors

Thank you to everyone who helps. Add yourself here in your first pull request.

<!-- - [@your-github-name](https://github.com/your-github-name): what you contributed -->

## How to contribute

1. Open an [issue](https://github.com/ZoliQua/Star-Tracker/issues) first for larger changes, so we can agree on the approach.
2. Fork the repository and create a branch for your change.
3. Test locally:
   ```sh
   GITHUB_TOKEN=$(gh auth token) node scripts/check.mjs
   python3 -m http.server 8000   # http://localhost:8000
   ```
   Do not commit the `data/` files you generate locally: the scheduled workflow owns them.
4. Keep the project dependency-free: plain Node for the script, a single static `index.html` for the page.
5. Any text on the dashboard needs all three languages (English, German, Hungarian) in the `I18N` object of `index.html`.
6. Open a pull request with a short description of what changed and why.

By contributing you agree that your work is released under the [MIT License](LICENSE) and that you follow the [Code of Conduct](CODE_OF_CONDUCT.md).

---

**Magyarul:** nagyobb változtatás előtt nyiss egy issue-t. A dashboard minden szövegének mindhárom nyelven (angol, német, magyar) meg kell lennie. A helyben generált `data/` fájlokat ne commitold. Az első PR-edben írd be magad a fenti listába.
