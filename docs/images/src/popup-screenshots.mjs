// Takes the screenshots of the real popup (light and dark) with the unpacked
// extension loaded, then renders the README banner (hero.html) and the Web Store
// screenshots (store.html) around them. Lookups go to the real API; only the
// "Your IP address" answer is swapped for a documentation-range example
// (EXAMPLE_ME) so nobody's real address ends up in an image.
//
//   node docs/images/src/popup-screenshots.mjs
//
// Writes docs/images/popup-{light,dark}.png (a lookup and the recent list),
// docs/images/popup-home-{light,dark}.png (as it opens the first time),
// docs/images/hero-{light,dark}.webp and docs/images/store/*.png.
// Browser selection and settings: see scripts/lib/browser.mjs.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { launchBrowser } from "../../../scripts/lib/browser.mjs";
import { API_BASE } from "../../../src/lookup.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const ext = path.resolve(here, "../../../src");
const out = path.resolve(here, "..");
const SCALE = 2;
const THEMES = ["light", "dark"];
// Chrome never shows a popup taller than this, so neither do the images.
const POPUP_MAX_HEIGHT = 600;
// The Web Store takes 1280x800 without transparency. One image per #hash of store.html.
const STORE_SHOTS = ["your-ip", "lookup", "dark"];
// Looked up in this order, so the last one is the result on screen.
const LOOKUPS = ["1.1.1.1", "2001:4860:4860::8888", "8.8.8.8"];
const EXAMPLE_ME = {
    ip: "203.0.113.42", isp: "Example Telecom", org: "Example Telecom", city: "Taipei", region: "Taiwan",
    country_code: "TW", country_name: "Taiwan", timezone_name: "Asia/Taipei", latitude: 25.0334,
    longitude: 121.566, asn_number: 64500, asn: "AS64500 - Example Telecom", success: true,
};

const browser = await launchBrowser();
try {
    const id = await browser.loadExtension(ext);
    const page = await browser.newPage();
    // Answer the "my IP" request (the bare API_BASE) with EXAMPLE_ME.
    await page.send("Fetch.enable", { patterns: [{ urlPattern: API_BASE }] });
    browser.on((m) => {
        if (m.method !== "Fetch.requestPaused" || m.sessionId !== page.sessionId) return;
        page.send("Fetch.fulfillRequest", {
            requestId: m.params.requestId,
            responseCode: 200,
            responseHeaders: [
                { name: "content-type", value: "application/json" },
                { name: "access-control-allow-origin", value: "*" },
            ],
            body: Buffer.from(JSON.stringify(EXAMPLE_ME)).toString("base64"),
        });
    });
    const search = async (ip) => {
        await page.evaluate(`document.querySelector('#searchIP').value = ${JSON.stringify(ip)}; document.querySelector('#searchBtn').click()`);
        await page.waitFor(`document.querySelector('.result-ip')?.textContent === ${JSON.stringify(ip)} && document.querySelector('#searchResult').ariaBusy === 'false'`, { what: `the result for ${ip}` });
    };
    const myIpShown = `document.querySelector('#myIP').dataset.ip === ${JSON.stringify(EXAMPLE_ME.ip)}`;

    const open = async (theme) => {
        await page.evaluate(`localStorage.setItem('ipfind_theme', '${theme}')`);
        await page.goto(`chrome-extension://${id}/popup.html`);
        await page.waitFor(myIpShown, { what: "the example IP" });
    };
    const capture = async (name) => {
        await page.evaluate("document.activeElement.blur()");
        // The popup's width comes from its CSS; the height from its content.
        const size = await page.evaluate("(() => { const r = document.querySelector('.app').getBoundingClientRect(); return { width: Math.ceil(document.body.getBoundingClientRect().width), height: Math.ceil(r.bottom) }; })()");
        if (size.height > POPUP_MAX_HEIGHT) throw new Error(`${name}: the popup is ${size.height}px tall, over Chrome's ${POPUP_MAX_HEIGHT}px`);
        await page.send("Emulation.setDeviceMetricsOverride", { ...size, deviceScaleFactor: SCALE, mobile: false });
        await page.settle();
        writeFileSync(path.join(out, `${name}.png`), await page.screenshot());
        await page.send("Emulation.clearDeviceMetricsOverride");
        console.log(`${name}.png  ${size.width}x${size.height} @${SCALE}x`);
    };

    // Let the first load finish: reloading while its request is paused would
    // leave the handler above answering a request that is gone.
    await page.goto(`chrome-extension://${id}/popup.html`);
    await page.waitFor(myIpShown, { what: "the example IP" });
    for (const theme of THEMES) {
        await open(theme);
        await capture(`popup-home-${theme}`);
    }
    for (const ip of LOOKUPS) await search(ip);
    for (const theme of THEMES) {
        await open(theme);
        await search(LOOKUPS.at(-1));
        await page.waitFor(`document.querySelectorAll('.history-item').length === ${LOOKUPS.length}`, { what: "the history" });
        await capture(`popup-${theme}`);
    }

    // Pages that frame the screenshots above.
    const render = async (file, hash, { width, height, scale, format, transparent }) => {
        const p = await browser.newPage();
        await p.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false });
        if (transparent) await p.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
        await p.goto(`${pathToFileURL(path.join(here, file))}#${hash}`);
        await p.evaluate("Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())]).then(() => true)");
        await p.settle();
        const { data } = await p.send("Page.captureScreenshot", { format, ...(format === "webp" ? { quality: 90 } : {}) });
        await p.close();
        return Buffer.from(data, "base64");
    };
    for (const theme of THEMES) {
        writeFileSync(path.join(out, `hero-${theme}.webp`), await render("hero.html", theme, { width: 960, height: 400, scale: 2, format: "webp", transparent: true }));
        console.log(`hero-${theme}.webp`);
    }
    mkdirSync(path.join(out, "store"), { recursive: true });
    for (const [i, shot] of STORE_SHOTS.entries()) {
        const name = `store/${i + 1}-${shot}.png`;
        writeFileSync(path.join(out, name), await render("store.html", shot, { width: 1280, height: 800, scale: 1, format: "png" }));
        console.log(name);
    }
} finally {
    await browser.close();
}
