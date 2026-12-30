#!/usr/bin/env node
// Uploads a packaged ZIP to the Chrome Web Store and submits it for review,
// through the Chrome Web Store API v2 with a service account. The Release
// workflow runs it after a GitHub Release is published; it also works by hand:
//
//   CWS_SERVICE_ACCOUNT_KEY="$(cat key.json)" CWS_PUBLISHER_ID=... CWS_EXTENSION_ID=... \
//     node scripts/store-publish.mjs ip-find-v5.0.zip
//
// - CWS_SERVICE_ACCOUNT_KEY: the service account's JSON key (the whole file).
//   The account's email must be added under Account in the Developer Dashboard.
// - CWS_PUBLISHER_ID: the publisher ID shown in the Developer Dashboard.
// - CWS_EXTENSION_ID: the item's ID, as in its store URL.
//
// API guide: https://developer.chrome.com/docs/webstore/using-api
// The store rejects a package whose version isn't higher than the one it has.
import { createSign } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const API = "https://chromewebstore.googleapis.com";
export const SCOPE = "https://www.googleapis.com/auth/chromewebstore";
const JWT_GRANT = "urn:ietf:params:oauth:grant-type:jwt-bearer";
/** How long the signed request for an access token stays valid. */
const JWT_LIFETIME_S = 600;
/** A large package is processed after the upload call returns: how often and how long to ask about it. */
const POLL_MS = 5000;
const POLL_TIMEOUT_MS = 5 * 60 * 1000;

const base64url = (data) => Buffer.from(data).toString("base64url");

/** The signed JWT a service account trades for an access token (RS256). */
export function serviceAccountJwt(key, now = Date.now()) {
    const iat = Math.floor(now / 1000);
    const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const claims = base64url(JSON.stringify({ iss: key.client_email, scope: SCOPE, aud: key.token_uri, iat, exp: iat + JWT_LIFETIME_S }));
    const signature = createSign("RSA-SHA256").update(`${header}.${claims}`).sign(key.private_key);
    return `${header}.${claims}.${base64url(signature)}`;
}

/** Call the API and return the parsed answer; an HTTP error carries the API's own message. */
async function call(fetchFn, url, options, what) {
    const res = await fetchFn(url, options);
    const text = await res.text();
    let body = {};
    try {
        body = text ? JSON.parse(text) : {};
    } catch {
        body = { raw: text };
    }
    if (!res.ok) throw new Error(`${what} failed: HTTP ${res.status} ${body.error?.message || body.error_description || text}`);
    return body;
}

export async function accessToken(key, { fetchFn = fetch, now = Date.now() } = {}) {
    const body = new URLSearchParams({ grant_type: JWT_GRANT, assertion: serviceAccountJwt(key, now) });
    const answer = await call(fetchFn, key.token_uri, { method: "POST", body }, "Getting an access token");
    if (!answer.access_token) throw new Error("Getting an access token failed: the answer has no access_token");
    return answer.access_token;
}

/**
 * Upload `zip` (a Buffer) as the new package of the item and submit it for
 * review. Resolves to { version, state, warnings }: the version the store read
 * from the package, and the submission's state (PENDING_REVIEW, PUBLISHED, …).
 */
export async function publishToStore({ zip, key, publisherId, extensionId, fetchFn = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = console.log }) {
    const token = await accessToken(key, { fetchFn });
    const auth = { Authorization: `Bearer ${token}` };
    const item = `publishers/${publisherId}/items/${extensionId}`;

    let upload = await call(fetchFn, `${API}/upload/v2/${item}:upload`, { method: "POST", headers: auth, body: zip }, "Uploading the package");
    let state = upload.uploadState;
    let version = upload.crxVersion;
    for (const deadline = Date.now() + POLL_TIMEOUT_MS; state === "IN_PROGRESS";) {
        if (Date.now() > deadline) throw new Error("Uploading the package failed: the store was still processing it after 5 minutes");
        log("The store is processing the package…");
        await sleep(POLL_MS);
        upload = await call(fetchFn, `${API}/v2/${item}:fetchStatus`, { headers: auth }, "Checking the upload");
        state = upload.lastAsyncUploadState;
    }
    if (state !== "SUCCEEDED") throw new Error(`Uploading the package failed: the store reports ${state || "no upload state"}`);
    log(`Uploaded${version ? ` version ${version}` : ""}.`);

    const published = await call(fetchFn, `${API}/v2/${item}:publish`, { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: "{}" }, "Submitting for review");
    const warnings = published.warningInfo?.warnings || [];
    for (const w of warnings) log(`Warning from the store: ${w.reason}: ${w.description}`);
    log(`Submitted. The store reports: ${published.state}.`);
    return { version, state: published.state, warnings };
}

/** Read the settings named in this file's header from `env`, or say which are missing. */
export function settingsFrom(env) {
    const names = ["CWS_SERVICE_ACCOUNT_KEY", "CWS_PUBLISHER_ID", "CWS_EXTENSION_ID"];
    const missing = names.filter((n) => !env[n]);
    if (missing.length) throw new Error(`Not set: ${missing.join(", ")}`);
    let key;
    try {
        key = JSON.parse(env.CWS_SERVICE_ACCOUNT_KEY);
    } catch {
        throw new Error("CWS_SERVICE_ACCOUNT_KEY isn't valid JSON: store the whole key file");
    }
    for (const field of ["client_email", "private_key", "token_uri"]) {
        if (!key[field]) throw new Error(`CWS_SERVICE_ACCOUNT_KEY has no "${field}": is it a service account key?`);
    }
    return { key, publisherId: env.CWS_PUBLISHER_ID, extensionId: env.CWS_EXTENSION_ID };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const file = process.argv[2];
    try {
        if (!file) throw new Error("usage: node scripts/store-publish.mjs <package.zip>");
        const settings = settingsFrom(process.env);
        await publishToStore({ zip: readFileSync(file), ...settings });
    } catch (err) {
        console.error(`store-publish: ${err.message}`);
        process.exit(1);
    }
}
