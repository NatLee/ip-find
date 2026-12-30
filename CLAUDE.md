# Project guidance for Claude

## Repo layout

- [`src/`](src/) — extension source (loaded as the unpacked extension and zipped for distribution). [`src/lookup.js`](src/lookup.js) and [`src/worldmap.js`](src/worldmap.js) hold the pure helpers (validation, API URL, formatting; which dot of the world map an address falls on) that the unit tests cover; [`src/popup.js`](src/popup.js) is the DOM side. Typeface, sizes and colours live in [`src/tokens.css`](src/tokens.css), which the image pages in `docs/images/src/` use too.
- [`test/`](test/) — `node:test` unit tests; [`scripts/check-extension.js`](scripts/check-extension.js) — manifest / file / permission checks.
- [`.github/workflows/ci.yml`](.github/workflows/ci.yml) — runs `npm test` and `npm run check` on every PR and push to `master`.
- [`package.sh`](package.sh) — local build helper; produces `dist/ip-find-v<version>.zip`.
- [`.github/workflows/release.yml`](.github/workflows/release.yml) — releases a new manifest version when it reaches `master`: builds the ZIP (and optionally CRX), publishes a GitHub Release, and optionally uploads to the Chrome Web Store.
- [`PRIVACY.md`](PRIVACY.md) — privacy policy linked from the Chrome Web Store listing.

## Checks

Run `npm test` and `npm run check` (Node 20+, no install step) before committing. If you change the permissions in the manifest, or the code starts talking to a new host, update [`scripts/extension-policy.json`](scripts/extension-policy.json) (and `PRIVACY.md` for hosts). The icon PNGs come from [`assets/icon.svg`](assets/icon.svg): edit the SVG and run `node scripts/render-icons.mjs`; never edit the PNGs by hand. The same goes for the map grid in [`src/world.js`](src/world.js), which `node scripts/render-world.mjs <land.geojson>` writes. After a change to the popup's look, run `node docs/images/src/popup-screenshots.mjs` to retake every README and Web Store image.

## Versioning

**Whenever code in `src/` is changed in a way users will see (UI, behavior, bug fixes, new features), bump the `version` field in [`src/manifest.json`](src/manifest.json) in the same commit.**

- Follow `MAJOR.MINOR` style (current scheme used by this project, e.g. `3.0`, `3.1`).
- Bump rules of thumb:
  - **MINOR bump** (`3.0` → `3.1`): bug fix, small UI tweak, copy change.
  - **MAJOR bump** (`3.x` → `4.0`): redesign, new feature, permission change, breaking change.

## Releasing

Merging a version bump into `master` is the release: **don't create tags or GitHub Releases by hand.** On every push to `master`, [`.github/workflows/release.yml`](.github/workflows/release.yml) compares the version in [`src/manifest.json`](src/manifest.json) with the tags. If `v<version>` doesn't exist yet, it:

- Runs the tests and builds `ip-find-v<version>.zip` (and a signed `.crx` if the `CRX_PRIVATE_KEY` secret is set).
- Publishes a GitHub Release with the files attached, which creates the tag on that commit.
- Uploads the ZIP to the Chrome Web Store and submits it for review, if the repo has the `CWS_*` settings described in the README ([`scripts/store-publish.mjs`](scripts/store-publish.mjs)).

A version that already has a tag is left alone, so a push without a bump releases nothing. Running the workflow by hand only builds the files as an artifact, unless it runs on `master` with the *store* box ticked: then that build is also uploaded to the Chrome Web Store. The store's API can't change the listing (screenshots, description); that stays a manual step in the Developer Dashboard.

## Line endings

The repo enforces LF via `.gitattributes`. If you see `LF would be replaced by CRLF` / vice-versa from `git add`, use `git add --renormalize <file>` rather than disabling safecrlf.
