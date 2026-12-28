import {
    lookupUrl,
    isIPv6,
    isValidIP,
    formatLocation,
    ispName,
    formatNetwork,
    formatTimezone,
    formatCoords,
    hasLookupData,
    historyEntry,
    addHistoryEntry,
    escapeHTML,
    newestOnly,
    lookupErrorText,
} from "./lookup.js";

const HISTORY_KEY = "ipfind_history";
const THEME_KEY = "ipfind_theme";
const HISTORY_LIMIT = 6;
const LOOKUP_TIMEOUT_MS = 10000;
const TOAST_MS = 1600;

const $ = (sel) => document.querySelector(sel);

document.addEventListener("DOMContentLoaded", () => {
    initTheme();
    setupEventListeners();
    renderHistory();
    afterFirstPaint(fetchUserIP);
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
    $("#copyBtn").addEventListener("click", () => copyToClipboard($("#myIP").dataset.ip));
    $("#reloadBtn").addEventListener("click", () => {
        $("#reloadBtn").classList.add("spinning");
        fetchUserIP();
    });
    // One turn per click: the class comes off when the CSS animation ends,
    // so its length lives only in popup.css.
    $("#reloadBtn").addEventListener("animationend", () => $("#reloadBtn").classList.remove("spinning"));
    $("#searchForm").addEventListener("submit", (e) => {
        e.preventDefault();
        searchIP();
    });
    // Clear the error once the user edits the address.
    $("#searchIP").addEventListener("input", () => setSearchError(""));
    $("#themeToggle").addEventListener("click", toggleTheme);
    $("#pasteBtn").addEventListener("click", pasteFromClipboard);
    $("#useMyIpBtn").addEventListener("click", () => {
        $("#searchIP").value = $("#myIP").dataset.ip;
        searchIP();
    });
    $("#clearHistoryBtn").addEventListener("click", clearHistory);
}

/* ---------- API ---------- */

async function lookup(ip) {
    const res = await fetch(lookupUrl(ip), { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
}

// Only the newest call of each reports back, so a slow answer can't
// overwrite a newer one.
const lookupMyIp = newestOnly(() => lookup());
const lookupIp = newestOnly((ip) => lookup(ip));

/* ---------- My IP ---------- */

const SKELETON_IP = '<span class="skeleton skeleton-ip"></span>';
const SKELETON_TEXT = '<span class="skeleton skeleton-text"></span>';

/** Switch the "Your IP address" card between "loading", "ready" and "error". */
function setMyState(state, status) {
    const card = $("#myCard");
    card.dataset.state = state;
    card.setAttribute("aria-busy", String(state === "loading"));
    $("#myStatus").textContent = status;
    // Neither button has an address to work with until the lookup is done.
    $("#copyBtn").disabled = state !== "ready";
    $("#useMyIpBtn").disabled = state !== "ready";
}

async function fetchUserIP() {
    // A refresh keeps the previous answer on screen, dimmed, so the card
    // doesn't collapse and refill. A failure has nothing worth keeping.
    if ($("#myCard").dataset.state === "error") {
        $("#myIP").innerHTML = SKELETON_IP;
        for (const dd of document.querySelectorAll("#myInfo dd")) dd.innerHTML = SKELETON_TEXT;
    }
    setMyState("loading", "Checking…");

    const outcome = await lookupMyIp();
    if (!outcome) return; // a newer refresh is on its way
    if (outcome.error || !outcome.data.ip) {
        console.error("Error fetching IP:", outcome.error || "no address in the answer");
        renderMyIPError(outcome.error);
        return;
    }
    renderMyIP(outcome.data);
}

function renderMyIP(data) {
    const ipEl = $("#myIP");
    ipEl.textContent = data.ip;
    ipEl.dataset.ip = data.ip;
    ipEl.classList.toggle("is-ipv6", isIPv6(data.ip));

    setMyInfo({
        location: formatLocation(data) || "Unknown location",
        isp: ispName(data) || "Unknown ISP",
        timezone: formatTimezone(data) || "Unknown timezone",
    });
    // Only screen readers get this one (popup.css): the address is on screen.
    setMyState("ready", `Your IP address is ${data.ip}`);
}

function renderMyIPError(error) {
    const ipEl = $("#myIP");
    ipEl.dataset.ip = "";
    ipEl.classList.remove("is-ipv6");
    ipEl.innerHTML = `<span class="ip-error">${escapeHTML(lookupErrorText(error))}</span>`;
    setMyInfo({ location: "—", isp: "—", timezone: "—" });
    setMyState("error", "Unavailable");
}

function setMyInfo(fields) {
    for (const [name, text] of Object.entries(fields)) {
        $(`#myInfo [data-field="${name}"]`).textContent = text;
    }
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
    renderResultLoading(ip);
    const clears = historyClears;

    const outcome = await lookupIp(ip);
    if (!outcome) return; // a newer search is on its way
    if (outcome.error) {
        console.error("Error fetching IP details:", outcome.error);
        renderResultCard(ip, `<p class="muted">${escapeHTML(lookupErrorText(outcome.error))}</p>`);
        return;
    }
    const data = outcome.data;
    renderResult({ ...data, ip: data.ip || ip });
    // Private and reserved addresses come back with success: false and
    // no details; there is nothing worth keeping in the history. Nor does a
    // lookup come back into a history that was cleared while it was running.
    if (hasLookupData(data) && clears === historyClears) addToHistory(data);
}

const RESULT_LABELS = ["Location", "Network", "Timezone", "Coords"];

/** The result card at its usual size, with the address filled in and the rest pending. */
function renderResultLoading(ip) {
    const rows = RESULT_LABELS.map((label) => row(label, SKELETON_TEXT));
    renderResultCard(ip, `<dl class="dl">${rows.join("")}</dl>`);
    $("#searchResult").setAttribute("aria-busy", "true");
}

function renderResult(data) {
    const code = (data.country_code || "").toUpperCase();

    const locText = formatLocation(data);
    const networkText = formatNetwork(data);
    const tzText = formatTimezone(data);
    const coords = formatCoords(data);

    const rows = [];
    if (locText) rows.push(row("Location", escapeHTML(locText)));
    if (networkText) rows.push(row("Network", escapeHTML(networkText)));
    if (tzText) rows.push(row("Timezone", escapeHTML(tzText)));
    if (coords) {
        rows.push(row(
            "Coords",
            `<a href="${escapeHTML(coords.mapUrl)}" target="_blank" rel="noopener"><span class="mono">${escapeHTML(coords.text)}</span></a>`
        ));
    }
    if (data.postal_code) rows.push(row("Postal", `<span class="mono">${escapeHTML(data.postal_code)}</span>`));

    let body;
    if (!hasLookupData(data)) {
        body = `<p class="muted">No location data. Private and reserved ranges (192.168.x.x, 10.x.x.x, ::1, …) aren't on the public map.</p>`;
    } else if (rows.length) {
        body = `<dl class="dl">${rows.join("")}</dl>`;
    } else {
        body = `<p class="muted">No additional information available for this IP.</p>`;
    }

    const badge = code ? `<span class="result-badge">${escapeHTML(code)}</span>` : "";

    renderResultCard(data.ip, body, badge);
}

function renderResultCard(ip, body, badge = "") {
    const result = $("#searchResult");
    const ipClass = isIPv6(ip) ? "result-ip is-ipv6" : "result-ip";
    result.classList.remove("hidden");
    result.setAttribute("aria-busy", "false");
    const copyHadFocus = document.activeElement?.id === "copyResultBtn";
    result.innerHTML = `
        <div class="result-header">
            <span class="${ipClass}">${escapeHTML(ip)}</span>
            ${badge}
            <button class="icon-btn" id="copyResultBtn" title="Copy IP" aria-label="Copy this IP">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                </svg>
            </button>
        </div>
        ${body}
    `;

    $("#copyResultBtn").addEventListener("click", () => copyToClipboard(ip));
    if (copyHadFocus) $("#copyResultBtn").focus();
}

function row(label, valueHTML) {
    return `<dt>${escapeHTML(label)}</dt><dd>${valueHTML}</dd>`;
}

/* ---------- History ---------- */

function addToHistory(data) {
    if (!data.ip) return;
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
                <span class="history-flag">${badge}</span>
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
