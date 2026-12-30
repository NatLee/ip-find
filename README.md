<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.webp">
    <img src="docs/images/hero-light.webp" alt="IP Find: a popup shows your public IP 203.0.113.42 pinned on a dot-matrix world map, with its location, network and local time, and a box to look up any other IP">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/NatLee/ip-find/actions/workflows/ci.yml"><img src="https://github.com/NatLee/ip-find/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://chromewebstore.google.com/detail/ip-find/mjajkngihnkkbddplmehnaccpkelpeem"><img src="https://img.shields.io/chrome-web-store/v/mjajkngihnkkbddplmehnaccpkelpeem?label=Chrome%20Web%20Store" alt="Chrome Web Store version"></a>
  <a href="https://chromewebstore.google.com/detail/ip-find/mjajkngihnkkbddplmehnaccpkelpeem"><img src="https://img.shields.io/chrome-web-store/users/mjajkngihnkkbddplmehnaccpkelpeem" alt="Chrome Web Store users"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/NatLee/ip-find" alt="License: MIT"></a>
</p>

IP Find is a small browser extension for Chrome and Edge that answers "what's my IP?" in one click. Open
the popup and it shows your public IPv4 or IPv6 address, lit up on a dot-matrix world map, with its
city, network and local time. Type or paste any other address to see the same for it. It is plain
JavaScript with no dependencies and only two permissions, both for the clipboard. Location data comes
from [geoiplookup.io](https://geoiplookup.io).

## Install

**From the Chrome Web Store:** [IP Find](https://chromewebstore.google.com/detail/ip-find/mjajkngihnkkbddplmehnaccpkelpeem).
Edge can install it from the same page once you turn on *Allow extensions from other stores*.

**From source** (to try a change before it is in the store):

1. Clone this repo: `git clone https://github.com/NatLee/ip-find.git`
2. Open `chrome://extensions` (or `edge://extensions`) and switch on **Developer mode**.
3. Click **Load unpacked** and pick the `src` folder.

After you edit a file, press the reload button on the extension's card and open the popup again.

## Usage

Click the IP Find button in the toolbar (pin it from the puzzle-piece menu if you don't see it).

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/popup-dark.png">
    <img src="docs/images/popup-light.png" width="380" alt="The IP Find popup on its Lookup tab: 8.8.8.8 lit up on the west coast of North America on the dot-matrix map, then Mountain View, Google LLC AS15169, America/Los_Angeles and coordinates, and three recent lookups at the bottom">
  </picture>
</p>
<p align="center"><sub>A real screenshot. The <i>Your IP</i> tab shows an example address from the documentation range instead of a real one.</sub></p>

- **Your IP**: the popup opens right away and fills in your address as soon as the lookup answers:
  the dot it falls on lights up on the world map, and below it are the location, the network (ISP and
  AS number), the timezone with its current time, and the coordinates. Click the coordinates to open
  them in Google Maps. *Copy* puts the address on the clipboard and *Refresh* checks again (handy
  after you switch VPN or Wi-Fi).
- **Look up an IP**: type or paste an IPv4 or IPv6 address in the box at the top and press Enter or
  *Find*. *Paste* fills the box from the clipboard. The answer opens in a *Lookup* tab on the same
  card; the *Your IP* tab takes you back, and the target on the map moves between the two places.
- **Recent lookups** keeps your last 6. Click one to run it again, or press *Clear* next to it to forget them.
- The button in the top right corner switches between light and dark. By default the popup follows
  your system theme.

Private and reserved addresses (192.168.x.x, 10.x.x.x, ::1 and so on) have no public location, so IP
Find says so instead of showing an empty card.

## Permissions

| Permission | What it is for |
|---|---|
| `clipboardWrite` | The copy buttons put an IP address on your clipboard. |
| `clipboardRead` | The *Paste* button reads an IP address from your clipboard. |

Both happen only when you click the button. IP Find has no host permissions, so it cannot read or
change the pages you visit. It runs only in its own popup.

## Privacy

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/privacy-dark.webp">
    <img src="docs/images/privacy-light.webp" alt="Opening the popup sends one request to json.geoiplookup.io, which sees your public IP; a search sends the address you typed. The last 6 lookups and the theme stay on your device. Google Maps opens only if you click the coordinates. No analytics, ads or tracking.">
  </picture>
</p>

The popup talks to one service, `json.geoiplookup.io`, directly from your browser. There is no
developer server in between, and nothing is collected or tracked. Your recent lookups and your theme
choice stay in the extension's local storage on your computer. The full policy is in
[PRIVACY.md](PRIVACY.md).

## Development

You need Node.js 20 or newer, but only for the checks. The extension itself has no build step and no
dependencies.

```bash
npm test         # unit tests (node:test): lookups, the map, the store upload
npm run check    # manifest, file references, icon sizes, no inline/remote scripts, syntax,
                 # and the permissions and remote hosts allowed by scripts/extension-policy.json
```

CI runs both on every pull request.

```
src/
├── manifest.json   Manifest V3: popup, icons and the two clipboard permissions
├── popup.html      the popup
├── tokens.css      typeface, sizes and colours, light and dark
├── popup.css       the popup's layout and components
├── popup.js        DOM, events, tabs, history, clipboard
├── lookup.js       pure helpers: validation, API URL, formatting a response
├── worldmap.js     pure helpers: which dot of the map an address falls on
├── world.js        the map's dot grid, written by scripts/render-world.mjs
├── fonts/          Departure Mono and its licence
└── icons/          16, 32, 48 and 128 px, rendered from assets/icon.svg
assets/icon.svg               the one source of the icon
scripts/check-extension.js    the checks behind `npm run check` (policy: scripts/extension-policy.json)
scripts/render-icons.mjs      renders the icon into every size the manifest lists
scripts/render-world.mjs      turns land outlines into the dot grid in src/world.js
scripts/store-publish.mjs     uploads a ZIP to the Chrome Web Store and submits it for review
scripts/lib/browser.mjs       starts Edge/Chrome for the image scripts
docs/images/src/              sources for the README and Web Store images
```

To change the icon, edit `assets/icon.svg` and run `node scripts/render-icons.mjs`. It writes every PNG
the manifest lists, at the size each entry names.

The world map is a grid of dots in `src/world.js`. To change its size or the area it covers, edit the
constants at the top of `scripts/render-world.mjs` and run it on Natural Earth's land outlines (the
script's header says where to get them).

The README and Web Store images come from the real popup. `node docs/images/src/popup-screenshots.mjs`
takes the popup screenshots, then renders the banner (`hero.html`), the 1280×800 Web Store
screenshots (`store.html`, into `docs/images/store/`) and the privacy diagram (`privacy.html`). Those
pages use the popup's own `src/tokens.css`, so they follow its typeface and colours. The image and
icon scripts use Edge or Chrome, whichever is installed (set `BROWSER` to pick one), and load the
extension through the DevTools protocol.

### Packaging and releases

Merging a version bump is the release. When `master` gets a `version` in `src/manifest.json` that has
no `v<version>` tag yet, the [Release workflow](.github/workflows/release.yml) runs the tests, builds
`ip-find-v<version>.zip`, and publishes a GitHub Release with the ZIP attached, which also creates the
tag. Pushes that leave the version alone do nothing. So to release: bump `version`, open a pull
request, merge it.

Running the workflow by hand from the Actions tab builds the same files as a downloadable artifact
without releasing anything. `./package.sh` builds the ZIP on your own machine (needs `jq` and `zip`).

**Chrome Web Store.** The workflow can also upload the ZIP to the store and submit it for review. That
job stays off until the repo has these three settings (*Settings → Secrets and variables → Actions*):

| Setting | Kind | What it is |
|---|---|---|
| `CWS_EXTENSION_ID` | variable | The item's ID, the last part of its store URL. Setting it switches the job on. |
| `CWS_PUBLISHER_ID` | secret | Your publisher ID, shown under *Account* in the [Developer Dashboard](https://chrome.google.com/webstore/devconsole). A secret so that it is masked in the public Actions log. |
| `CWS_SERVICE_ACCOUNT_KEY` | secret | The JSON key of a Google Cloud service account, the whole file. |

To get the key: in a Google Cloud project, enable the *Chrome Web Store API*, create a service account
(it needs no roles) and add a JSON key to it. Then add the service account's email address under
*Account* in the Developer Dashboard. Google's guide has the screens:
[Use the Chrome Web Store API](https://developer.chrome.com/docs/webstore/using-api) and
[service accounts](https://developer.chrome.com/docs/webstore/service-accounts). Without these settings
you upload the ZIP from the GitHub Release in the dashboard yourself.

To send a version that is already released (one from before these settings existed, say, or one the
store turned down), run the workflow by hand on `master` and tick *Also upload this build to the Chrome
Web Store*. The upload also works from your own machine: see the header of
[`scripts/store-publish.mjs`](scripts/store-publish.mjs).

The store's API only takes packages. Screenshots, the description and the other parts of the store
listing are still edited in the Developer Dashboard; the 1280×800 screenshots to upload there are in
[`docs/images/store/`](docs/images/store/).

A signed `.crx` is optional too. Create a key with `openssl genrsa -out key.pem 2048` and store the
whole file as the `CRX_PRIVATE_KEY` secret; the release then carries a `.crx` next to the ZIP. The key
determines the extension ID, so keep it safe and never commit it.

## Contributors

[NatLee](https://github.com/NatLee/), Apple Paul

## License

[MIT](LICENSE). The popup's typeface is [Departure Mono](https://departuremono.com) by Helena Zhang,
bundled under the SIL Open Font License ([src/fonts/DepartureMono-LICENSE.txt](src/fonts/DepartureMono-LICENSE.txt)).
The map is drawn from [Natural Earth](https://www.naturalearthdata.com) land outlines, which are in the
public domain.
