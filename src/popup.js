import {
    lookupUrl,
    isValidIP,
    hasLookupData,
    lookupFacts,
    historyEntry,
    addHistoryEntry,
    escapeHTML,
    newestOnly,
    lookupErrorText,
} from "./lookup.js";
import { gridSize, cellAt, landPath } from "./worldmap.js";

const HISTORY_KEY = "ipfind_history";
const THEME_KEY = "ipfind_theme";
const HISTORY_LIMIT = 6;
const LOOKUP_TIMEOUT_MS = 10000;
const TOAST_MS = 1600;
/** Shown for a fact the API left out. */
const NO_VALUE = "—";
const SKELETON = '<span class="skeleton"></span>';
const SKELETON_IP = '<span class="skeleton skeleton-ip"></span>';
const NO_DATA_NOTE = "No location data. Private and reserved ranges (192.168.x.x, 10.x.x.x, ::1, …) aren't on the public map.";

const $ = (sel) => document.querySelector(sel);

document.addEventListener("DOMContentLoaded", () => {
    initTheme();
    drawMap();
    setupEventListeners();
    renderHistory();
    afterFirstPaint(() => load("me"));
});

/**
 * Run `fn` once the popup is on screen. Chrome opens the popup hidden and shows
 * it when the page has loaded; animation frames only run from then on. Starting
 * the lookup here means no network request can be in the way of the popup
 * appearing: it opens in its loading state and the answer fills in.
 */
function afterFirstPaint(fn) {
    requestAnimationFrame(() => setTimeout(fn));
}

/* ---------- Theme ---------- */

function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const theme = saved || (prefersDark ? "dark" : "light");
    document.documentElement.setAttribute("data-theme", theme);
}

function toggleTheme() {
    const current = document.documentElement.getAttribute("data-theme");
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem(THEME_KEY, next);
}

/* ---------- Event listeners ---------- */

function setupEventListeners() {
    $("#copyBtn").addEventListener("click", () => copyToClipboard(subjects[active].ip));
    $("#reloadBtn").addEventListener("click", () => {
        $("#reloadBtn").classList.add("is-working");
        load(active, subjects[active].query);
    });
    // One blink per click: the class comes off when the CSS animation ends,
    // so its length lives only in popup.css.
    $("#reloadBtn").addEventListener("animationend", () => $("#reloadBtn").classList.remove("is-working"));
    $("#searchForm").addEventListener("submit", (e) => {
        e.preventDefault();
        searchIP();
    });
    // Clear the error once the user edits the address.
    $("#searchIP").addEventListener("input", () => setSearchError(""));
    $("#themeToggle").addEventListener("click", toggleTheme);
    $("#pasteBtn").addEventListener("click", pasteFromClipboard);
    $("#clearHistoryBtn").addEventListener("click", clearHistory);

    for (const tab of tabs()) tab.addEventListener("click", () => show(tab.dataset.subject));
    // Arrow keys move between the tabs, as in any tab list.
    $(".tabs").addEventListener("keydown", (e) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (!step) return;
        const shown = tabs().filter((t) => !t.hidden);
        const next = shown[(shown.indexOf(document.activeElement) + step + shown.length) % shown.length];
        show(next.dataset.subject);
        next.focus();
    });
}

/* ---------- API ---------- */

async function lookup(ip) {
    const res = await fetch(lookupUrl(ip), { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
}

/* ---------- The two addresses the card can show ---------- */

// "me" is your own address, "lookup" the one you searched for. Each has a tab
// (data-subject in popup.html) and is one of:
//   { query, status: "loading", ip, data }   data: the last answer, kept on screen while it is checked again
//   { query, status: "ready", ip, data }
//   { query, status: "error", ip, error }
// `query` is what the API was asked ("" asks for the caller's own address) and
// `ip` the address to show. "lookup" is null until the first search.
const subjects = {
    me: { query: "", status: "loading", ip: "", data: null },
    lookup: null,
};
let active = "me";

// Only the newest call for each subject reports back, so a slow answer can't
// overwrite a newer one.
const fetchers = {
    me: newestOnly(lookup),
    lookup: newestOnly(lookup),
};

const STATUS_TEXT = {
    me: (ip) => `Your IP address is ${ip}`,
    lookup: (ip) => `Details for ${ip}`,
};

/** Ask the API about `query` for the subject `name` and show each step. Resolves to the new state, or null if a newer call took over. */
async function load(name, query = "") {
    const last = subjects[name];
    // Checking the same address again keeps the last answer on screen, dimmed,
    // so the card doesn't empty and refill.
    const kept = last?.status === "ready" && last.query === query ? last : null;
    subjects[name] = { query, status: "loading", ip: kept?.ip ?? query, data: kept?.data ?? null };
    render();

    const outcome = await fetchers[name](query);
    if (!outcome) return null;
    const ip = outcome.data?.ip || query;
    if (outcome.error || !ip) {
        console.error(`Lookup failed (${query || "own address"}):`, outcome.error || "no address in the answer");
        subjects[name] = { query, status: "error", ip: query, error: outcome.error };
    } else {
        subjects[name] = { query, status: "ready", ip, data: outcome.data };
    }
    render();
    return subjects[name];
}

/** Put the subject `name` on the card. */
function show(name) {
    if (!subjects[name]) return;
    active = name;
    render();
}

/* ---------- Card ---------- */

const tabs = () => [...document.querySelectorAll(".tab")];

function render() {
    const subject = subjects[active];

    for (const tab of tabs()) {
        const selected = tab.dataset.subject === active;
        tab.hidden = !subjects[tab.dataset.subject];
        tab.setAttribute("aria-selected", String(selected));
        tab.tabIndex = selected ? 0 : -1;
        if (selected) $("#panel").setAttribute("aria-labelledby", tab.id);
    }
    $("#beacon").dataset.state = subjects.me.status;

    const card = $("#card");
    card.dataset.state = subject.status;
    card.setAttribute("aria-busy", String(subject.status === "loading"));
    $("#copyBtn").disabled = !subject.ip;

    renderAddress(subject);
    if (subject.status === "error") {
        renderNote(lookupErrorText(subject.error));
        $("#status").textContent = "Unavailable";
    } else if (!subject.data) {
        renderFacts(null);
        $("#status").textContent = "Checking…";
    } else {
        const facts = lookupFacts(subject.data);
        if (facts) renderFacts(facts);
        else renderNote(NO_DATA_NOTE);
        // Only screen readers get this one (popup.css): the address is on screen.
        $("#status").textContent = subject.status === "ready" ? STATUS_TEXT[active](subject.ip) : "Checking…";
    }
}

function renderAddress({ ip, status }) {
    const el = $("#ip");
    el.classList.remove("is-long");
    if (!ip) {
        // Your own address isn't known until the first answer, or at all if that failed.
        if (status === "loading") el.innerHTML = SKELETON_IP;
        else el.textContent = NO_VALUE;
        return;
    }
    el.textContent = ip;
    // Most IPv6 addresses are wider than the line at the big size.
    el.classList.toggle("is-long", el.scrollWidth > el.clientWidth);
}

/**
 * Fill the label/value rows, the country code and the map from `facts`
 * (lookupFacts() in lookup.js), or show them as pending when it is null.
 * A fact is text, or an object with `text` and a `mapUrl` to link it to.
 */
function renderFacts(facts) {
    $("#details").dataset.show = "facts";
    for (const dd of document.querySelectorAll("#facts dd")) {
        const fact = facts?.[dd.dataset.field];
        const text = typeof fact === "string" ? fact : fact?.text;
        if (!facts) dd.innerHTML = SKELETON;
        else if (fact?.mapUrl) dd.innerHTML = `<a href="${escapeHTML(fact.mapUrl)}" target="_blank" rel="noopener" title="Open in Google Maps">${escapeHTML(text)}</a>`;
        else dd.textContent = text || NO_VALUE;
        if (dd.hasAttribute("data-optional")) {
            dd.hidden = !text;
            dd.previousElementSibling.hidden = !text;
        }
    }
    renderCountry(facts?.country);
    renderTarget(facts?.coords);
}

/** Put a message where the facts would be: a failed lookup, or an address with nothing to show. */
function renderNote(text) {
    $("#details").dataset.show = "note";
    $("#note").textContent = text;
    renderCountry("");
    renderTarget(null);
}

function renderCountry(code) {
    $("#country").textContent = code || "";
    $("#country").hidden = !code;
}

/* ---------- World map ---------- */

function drawMap() {
    const { cols, rows } = gridSize();
    const svg = $("#mapSvg");
    svg.setAttribute("viewBox", `0 0 ${cols} ${rows}`);
    svg.style.setProperty("--cols", cols);
    svg.style.setProperty("--rows", rows);
    $("#mapLand").setAttribute("d", landPath());
}

/** Light the dot at `coords` ({ lat, lng }), or none when the place is unknown. */
function renderTarget(coords) {
    $("#map").dataset.located = String(!!coords);
    if (!coords) return;
    const { col, row } = cellAt(coords.lat, coords.lng);
    $("#mapSvg").style.setProperty("--col", col);
    $("#mapSvg").style.setProperty("--row", row);
}

/* ---------- Search ---------- */

/** Show `message` under the search box and mark it invalid, or clear both with "". */
function setSearchError(message) {
    $("#searchError").textContent = message;
    $("#searchIP").classList.toggle("is-error", !!message);
    $("#searchIP").setAttribute("aria-invalid", String(!!message));
}

async function searchIP() {
    const input = $("#searchIP");
    const ip = input.value.trim();

    if (!isValidIP(ip)) {
        setSearchError(ip ? "That isn't a valid IPv4 or IPv6 address." : "Enter an IP address first.");
        input.focus();
        return;
    }

    setSearchError("");
    active = "lookup";
    const clears = historyClears;
    const answer = await load("lookup", ip);
    // Private and reserved addresses come back with success: false and
    // no details; there is nothing worth keeping in the history. Nor does a
    // lookup come back into a history that was cleared while it was running.
    if (answer?.status === "ready" && hasLookupData(answer.data) && clears === historyClears) {
        addToHistory({ ...answer.data, ip: answer.ip });
    }
}

/* ---------- History ---------- */

function addToHistory(data) {
    const list = addHistoryEntry(getHistory(), historyEntry(data), HISTORY_LIMIT);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
    renderHistory();
}

function getHistory() {
    try {
        return JSON.parse(localStorage.getItem(HISTORY_KEY)) || [];
    } catch {
        return [];
    }
}

function renderHistory() {
    const items = getHistory();
    const wrap = $("#historyWrap");
    const list = $("#history");

    if (items.length === 0) {
        wrap.classList.add("hidden");
        return;
    }

    wrap.classList.remove("hidden");
    const focusedIp = list.contains(document.activeElement) ? document.activeElement.dataset.ip : "";
    list.innerHTML = items
        .map((h) => {
            const code = (h.country_code || "").toUpperCase();
            const badge = code ? escapeHTML(code) : "??";
            const loc = h.city || h.country_name || "Unknown";
            return `<button class="history-item" data-ip="${escapeHTML(h.ip)}" title="${escapeHTML(`${h.ip} · ${loc}`)}">
                <span class="history-code">${badge}</span>
                <span class="history-ip">${escapeHTML(h.ip)}</span>
                <span class="history-loc">${escapeHTML(loc)}</span>
            </button>`;
        })
        .join("");

    list.querySelectorAll(".history-item").forEach((el) => {
        el.addEventListener("click", () => {
            $("#searchIP").value = el.dataset.ip;
            searchIP();
        });
        if (el.dataset.ip === focusedIp) el.focus();
    });
}

let historyClears = 0;
function clearHistory() {
    historyClears++;
    localStorage.removeItem(HISTORY_KEY);
    renderHistory();
    $("#searchIP").focus(); // the Clear button is gone along with the list
    showToast("History cleared");
}

/* ---------- Clipboard ---------- */

async function copyToClipboard(text) {
    if (!text) {
        showToast("Nothing to copy", "error");
        return;
    }
    try {
        await navigator.clipboard.writeText(text);
        showToast("Copied to clipboard", "success");
    } catch (err) {
        console.error("Copy failed:", err);
        showToast("Copy failed", "error");
    }
}

async function pasteFromClipboard() {
    try {
        const text = (await navigator.clipboard.readText()).trim();
        if (!text) {
            showToast("Clipboard is empty", "error");
            return;
        }
        $("#searchIP").value = text;
        setSearchError("");
        $("#searchIP").focus();
    } catch (err) {
        console.error("Paste failed:", err);
        showToast("Paste blocked by browser", "error");
    }
}

/* ---------- Toast ---------- */

let toastTimer = null;
function showToast(msg, kind = "") {
    const t = $("#toast");
    t.textContent = msg;
    t.className = "toast show" + (kind ? " is-" + kind : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), TOAST_MS);
}
