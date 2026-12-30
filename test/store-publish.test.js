// The Chrome Web Store upload, against a stand-in for the API: nothing here
// talks to Google.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { API, SCOPE, serviceAccountJwt, publishToStore, settingsFrom } from "../scripts/store-publish.mjs";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const KEY = {
    client_email: "release@example.iam.gserviceaccount.com",
    private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
    token_uri: "https://oauth2.example/token",
};
const ITEM = `${API}/v2/publishers/pub-1/items/ext-1`;
const UPLOAD = `${API}/upload/v2/publishers/pub-1/items/ext-1:upload`;

/** A fetch that answers from `routes` (URL -> answers, used in order) and records every call. */
function fakeStore(routes) {
    const calls = [];
    const left = Object.fromEntries(Object.entries(routes).map(([url, answers]) => [url, [...answers]]));
    const fetchFn = async (url, options = {}) => {
        calls.push({ url: String(url), ...options });
        const answer = left[url]?.shift();
        if (!answer) throw new Error(`unexpected call to ${url}`);
        const { status = 200, ...body } = answer;
        return { ok: status < 400, status, text: async () => JSON.stringify(body) };
    };
    return { calls, fetchFn };
}
const run = (routes, extra = {}) => {
    const store = fakeStore({ [KEY.token_uri]: [{ access_token: "tok" }], ...routes });
    const lines = [];
    const result = publishToStore({ zip: Buffer.from("zip"), key: KEY, publisherId: "pub-1", extensionId: "ext-1", fetchFn: store.fetchFn, sleep: async () => {}, log: (l) => lines.push(l), ...extra });
    return { ...store, lines, result };
};

test("the token request is a JWT signed with the service account's key", () => {
    const now = Date.UTC(2026, 0, 1);
    const [header, claims, signature] = serviceAccountJwt(KEY, now).split(".");
    assert.deepEqual(JSON.parse(Buffer.from(header, "base64url")), { alg: "RS256", typ: "JWT" });
    const c = JSON.parse(Buffer.from(claims, "base64url"));
    assert.equal(c.iss, KEY.client_email);
    assert.equal(c.scope, SCOPE);
    assert.equal(c.aud, KEY.token_uri);
    assert.equal(c.iat, now / 1000);
    assert.ok(c.exp > c.iat && c.exp - c.iat <= 3600, "Google accepts at most an hour");
    assert.ok(createVerify("RSA-SHA256").update(`${header}.${claims}`).verify(publicKey, Buffer.from(signature, "base64url")));
});

test("uploads the package, then submits it for review", async () => {
    const { calls, result } = run({
        [UPLOAD]: [{ uploadState: "SUCCEEDED", crxVersion: "5.0" }],
        [`${ITEM}:publish`]: [{ state: "PENDING_REVIEW" }],
    });
    assert.deepEqual(await result, { version: "5.0", state: "PENDING_REVIEW", warnings: [] });
    assert.deepEqual(calls.map((c) => `${c.method || "GET"} ${c.url}`), [`POST ${KEY.token_uri}`, `POST ${UPLOAD}`, `POST ${ITEM}:publish`]);
    assert.equal(calls[0].body.get("grant_type"), "urn:ietf:params:oauth:grant-type:jwt-bearer");
    assert.equal(calls[1].headers.Authorization, "Bearer tok");
    assert.equal(calls[1].body.toString(), "zip");
});

test("waits while the store is still processing the package", async () => {
    const { calls, result } = run({
        [UPLOAD]: [{ uploadState: "IN_PROGRESS" }],
        [`${ITEM}:fetchStatus`]: [{ lastAsyncUploadState: "IN_PROGRESS" }, { lastAsyncUploadState: "SUCCEEDED" }],
        [`${ITEM}:publish`]: [{ state: "PENDING_REVIEW" }],
    });
    assert.equal((await result).state, "PENDING_REVIEW");
    assert.equal(calls.filter((c) => c.url.endsWith(":fetchStatus")).length, 2);
});

test("a failed upload is not submitted", async () => {
    const { calls, result } = run({ [UPLOAD]: [{ uploadState: "FAILED" }] });
    await assert.rejects(result, /Uploading the package failed: the store reports FAILED/);
    assert.ok(!calls.some((c) => c.url.endsWith(":publish")));
});

test("an error from the API is passed on in its own words", async () => {
    const { result } = run({ [UPLOAD]: [{ status: 400, error: { message: "Version 5.0 is not higher than the published one" } }] });
    await assert.rejects(result, /Uploading the package failed: HTTP 400 Version 5\.0 is not higher/);
    const denied = fakeStore({ [KEY.token_uri]: [{ status: 400, error: "invalid_grant", error_description: "Invalid JWT Signature." }] });
    await assert.rejects(
        publishToStore({ zip: Buffer.from("zip"), key: KEY, publisherId: "pub-1", extensionId: "ext-1", fetchFn: denied.fetchFn, log: () => {} }),
        /Getting an access token failed: HTTP 400 Invalid JWT Signature\./,
    );
});

test("the store's warnings are reported, not swallowed", async () => {
    const { lines, result } = run({
        [UPLOAD]: [{ uploadState: "SUCCEEDED", crxVersion: "5.0" }],
        [`${ITEM}:publish`]: [{ state: "PENDING_REVIEW", warningInfo: { warnings: [{ reason: "SOME_REASON", description: "Read this." }] } }],
    });
    assert.equal((await result).warnings.length, 1);
    assert.ok(lines.includes("Warning from the store: SOME_REASON: Read this."));
});

test("says which setting is missing or malformed", () => {
    const env = { CWS_SERVICE_ACCOUNT_KEY: JSON.stringify(KEY), CWS_PUBLISHER_ID: "pub-1", CWS_EXTENSION_ID: "ext-1" };
    assert.deepEqual(settingsFrom(env), { key: KEY, publisherId: "pub-1", extensionId: "ext-1" });
    assert.throws(() => settingsFrom({ ...env, CWS_PUBLISHER_ID: "" }), /Not set: CWS_PUBLISHER_ID/);
    assert.throws(() => settingsFrom({ ...env, CWS_SERVICE_ACCOUNT_KEY: "not json" }), /isn't valid JSON/);
    assert.throws(() => settingsFrom({ ...env, CWS_SERVICE_ACCOUNT_KEY: "{}" }), /has no "client_email"/);
});
