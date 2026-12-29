// Roblarx in the background (works without a Roblox tab, as long as the browser is open).
// 1. Self-update: Roblarx is loaded straight from its folder, so once a minute this checks whether the folder's version
//    number changed and reloads the extension. Reloading keeps all saved data; only removing the extension clears it.
// 2. Play times: every 2 minutes it refreshes who's playing what (every minute for the people picked for notifications), so play time is right and statuses are already there
//    when you open Roblox. Lookups only, about 1 small request per 50 connections each time.
importScripts("core/logic.js", "core/schema.js", "core/net.js", "core/playtime.js", "core/year.js");
const L = globalThis.RoblarxLogic, Net = globalThis.RoblarxNet;
const UPDATE = "roblarx-update-check", WATCH = "roblarx-watch";
const get = async k => (await chrome.storage.local.get(k))[k];

// A single worker serializes notices across tabs. Only a visible tab can acknowledge one.
const noticeKey = "homeUpdateNotice";
let noticeQueue = Promise.resolve();
function enqueueNotice(job) {
    const result = noticeQueue.then(job);
    noticeQueue = result.catch(() => {});
    return result;
}
function newerBuild(version, previous) {
    const a = version.split(".").map(Number), b = previous.split(".").map(Number);
    for (let i = 0; i < 4; i++) {
        if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
    }
    return false;
}
async function noticeState(details) {
    const version = chrome.runtime.getManifest().version;
    const old = await get(noticeKey);
    if (old?.version === version && details?.reason !== "install") return old;
    const previous = old?.version || details?.previousVersion;
    const pending = details?.reason !== "install" && !!previous && newerBuild(version, previous);
    const state = { version, pending };
    await chrome.storage.local.set({ [noticeKey]: state });
    return state;
}
chrome.runtime.onInstalled.addListener(details => {
    if (details?.reason === "update" || details?.reason === "install")
        enqueueNotice(() => noticeState(details));
    // My Playtime's date and time is off for new people. Whoever already had it on their cards keeps it
    const had = details?.reason === "update" && details.previousVersion;
    if (had && !newerBuild("0.11.59", had) && newerBuild("0.11.64", had)) keepWhen().catch(() => { });
});
async function keepWhen() {
    const s = (await chrome.storage.local.get("settings")).settings || {};
    if ((s.general || {}).playtimeWhen === undefined) await chrome.storage.local.set({ settings: { ...s, general: { ...s.general, playtimeWhen: true } } });
}
async function deliverNotice(tabId) {
    const state = await noticeState();
    if (!state.pending) return;
    let lines = [];
    try {
        const entries = await (await fetch(chrome.runtime.getURL("core/patch-notes.json"))).json();
        const entry = entries.find(n => n.v === state.version);
        if (entry) lines = [...(entry.added || []), ...(entry.fixed || [])].filter(x => typeof x === "string");
    } catch { /* An update can ship without notes. */ }
    const result = await chrome.tabs.sendMessage(tabId, { type: "showUpdateNotice", version: state.version, lines }, { frameId: 0 });
    if (result?.shown) await chrome.storage.local.set({ [noticeKey]: { ...state, pending: false } });
}
chrome.runtime.onMessage.addListener((m, from, answer) => {
    if (m?.type !== "noticeReady" || from.id !== chrome.runtime.id || from.frameId !== 0 || !from.tab?.active ||
        m.version !== chrome.runtime.getManifest().version) return;
    enqueueNotice(() => deliverNotice(from.tab.id)).then(() => answer(true), () => answer(false));
    return true;
});

async function schedule() {
    if (!(await chrome.alarms.get(UPDATE))) chrome.alarms.create(UPDATE, { periodInMinutes: 1 });
    if (!(await chrome.alarms.get(WATCH))) chrome.alarms.create(WATCH, { delayInMinutes: 0.5, periodInMinutes: 2 });
}
schedule();
chrome.runtime.onInstalled.addListener(schedule);
chrome.runtime.onStartup.addListener(schedule);

// Not in the middle of something: the popup is open, or you're dragging someone / arranging Home. Then it waits a moment
async function busy() {
    try { if ((await chrome.runtime.getContexts({ contextTypes: ["POPUP"] })).length) return true; } catch { /* older browser */ }
    const tabs = await chrome.tabs.query({ url: "https://www.roblox.com/*", discarded: false }).catch(() => []);
    const said = await Promise.all(tabs.map(t => Promise.race([chrome.tabs.sendMessage(t.id, { type: "busy?" }).catch(() => null), new Promise(r => setTimeout(r, 2000))]))); // a busy PC answers slowly: an update never cuts you off
    return said.some(a => a && a.busy);
}
// After an update: open Roblox tabs get the new version right away. The old one takes its things off the page first
// (content.js, "roblarx:bye"), so nobody has to refresh. Only www.roblox.com, only Roblarx's own files.
async function takeOverTabs() {
    const parts = chrome.runtime.getManifest().content_scripts.filter(c => c.world !== "MAIN"), css = parts.flatMap(c => c.css || []), js = parts.flatMap(c => c.js || []);
    for (const t of await chrome.tabs.query({ url: "https://www.roblox.com/*", discarded: false })) {
        try {
            const target = { tabId: t.id }, [r] = await chrome.scripting.executeScript({ target, func: () => {
                if (globalThis.roblarxHere || globalThis.RoblarxLogic) return "here"; // this tab opened after the update: it has the new version already, or its first part and the rest comes by itself (never two at once)
                const html = document.documentElement; html.removeAttribute("data-roblarx-left");
                document.dispatchEvent(new CustomEvent("roblarx:bye"));
                return html.hasAttribute("data-roblarx-left") || !document.querySelector(".roblarx-themed") ? "go" : "old"; // old = from before this existed: it shows its own "Refresh"
            } });
            if (!r || r.result !== "go") continue;
            await chrome.scripting.insertCSS({ target, files: css });
            await chrome.scripting.executeScript({ target, files: js });
        } catch { /* closed, or still loading: it gets the new version by itself */ }
    }
}
if (chrome.scripting) chrome.runtime.onInstalled.addListener(() => { takeOverTabs().catch(() => { }); setTimeout(() => takeOverTabs().catch(() => { }), 3000); }); // twice: for tabs that were just opening

let lookedAt = 0;
async function checkUpdate() {
    lookedAt = Date.now();
    try {
        const disk = await (await fetch(chrome.runtime.getURL("manifest.json"), { cache: "no-store" })).json();
        if (disk.version && disk.version !== chrome.runtime.getManifest().version && !(await busy())) chrome.runtime.reload();
    } catch { /* a half-written file while updating: try again next minute */ }
}

// ---------- Play time: this is the only place that writes it, so tabs never overwrite each other ----------
let line = Promise.resolve(), savedAt = 0;
const memory = {}; // what's newer than the last save
// Activity log (Website > Activity log): kept 3 days in this browser unless you pick another number
// "Delete stats after N days" (Settings): 0 = no limit in days ("Log size" still counts, browsers limit extension storage)
// The default went from 7 to 3 days: anyone who already used Roblarx keeps 7 (written down as their own choice, once)
const settled = (async () => {
    if (await get("defaultsKept")) return;
    const s = (await get("settings")) || {};
    if ((await get("me")) && (s.general || {}).keepDays === undefined) await chrome.storage.local.set({ settings: { ...s, general: { ...s.general, keepDays: 7 } } });
    await chrome.storage.local.set({ defaultsKept: 1 });
})().catch(() => { });
// My Playtime waits while RoPro shows its own. Whoever had Roblarx before that keeps both, like they had it (once, apart from the settings so it can't touch those)
(async () => { if (!(await get("besideKept"))) await chrome.storage.local.set({ besideKept: 1, ...((await get("me")) ? { playBeside: true } : {}) }); })().catch(() => { });
const logMax = async () => L.logMax((((await get("settings")) || {}).general || {}).logShare); // "Log size"
async function keepDays() { await settled; const k = Number((((await get("settings")) || {}).general || {}).keepDays ?? 3); return k > 0 ? k : 0; }
const logOn = async () => (((await get("settings")) || {}).general || {}).activityLog !== false; // "Activity log" off: nothing is written down, and the log isn't even loaded
let loggedAt = 0; // when something was last written down (0 = not known yet, the background just started)
// "Delete stats after" also works while nothing new is written down; looked at once an hour
let tidiedAt = 0;
async function tidyLog(me) {
    if (Date.now() - tidiedAt < 3_600_000) return; tidiedAt = Date.now();
    const fixed = L.leftToRest(await get(`activity:${me}`), memory[`play:${me}`] || (await get(`play:${me}`)), Date.now());
    if (fixed.changed) { await chrome.storage.local.set({ [`activity:${me}`]: fixed.list, [`undo:${me}`]: ((await get(`undo:${me}`)) || []).concat(fixed.undo).slice(-200) }); loggedAt = Date.now(); }
    const days = await keepDays(); if (!days) return;
    const k = `activity:${me}`, cut = Date.now() - days * 86_400_000, list = await get(k);
    if (list && list.some(e => e.t < cut)) await chrome.storage.local.set({ [k]: list.filter(e => e.t >= cut) });
}
// The log always has everyone; "Bell" and "Everyone" only pick what you see. What friends played before that is filled in
// once (again after the log was off for a while)
async function fillIn(me) {
    const on = await logOn(), was = await get("filledIn");
    if (!on) { if (was) await chrome.storage.local.set({ filledIn: 0 }); return; }
    if (was) return;
    const k = `activity:${me}`, days = await keepDays(), list = (await get(k)) || [], play = memory[`play:${me}`] || (await get(`play:${me}`)) || {}, watch = new Set(((await get(`alerts:${me}`)) || []).map(String));
    const now = Date.now(), rows = L.sessionsToLog(play, list, now - Math.min(days || 7, 7) * 86_400_000).map(e => ({ ...e, bell: watch.has(e.id), u: now })); // u = new for the helper too
    if (rows.length) { await chrome.storage.local.set({ [k]: L.trimLog(list.concat(rows).sort((a, b) => a.t - b.t), await logMax()) }); loggedAt = now; }
    await chrome.storage.local.set({ filledIn: now });
}
const fillSoon = () => { line = line.then(async () => { const me = await get("me"); if (me) await fillIn(String(me.id)); }).catch(() => { }); return line; };
async function remember(me, entries) {
    if (!entries || !entries.length || !(await logOn())) return;
    const days = await keepDays(), k = `activity:${me}`, watch = new Set((await get(`alerts:${me}`)) || []), cut = days ? Date.now() - days * 86_400_000 : 0;
    const old = (await get(k)) || [], next = L.addActivity(old, entries.map(e => ({ ...e, bell: watch.has(e.id) }))), stays = new Set(next);
    const gone = old.filter(e => !stays.has(e)).map(e => ({ id: e.id, t: e.t })); // taken back (they never really left): the helper's list drops them too
    if (gone.length) await chrome.storage.local.set({ [`undo:${me}`]: ((await get(`undo:${me}`)) || []).concat(gone).slice(-200) });
    const list = L.trimLog(next.filter(e => e.t >= cut), await logMax());
    await chrome.storage.local.set({ [k]: list }); loggedAt = Date.now();
}
// When Brave starts, first take in what the helper saw while Brave was closed (even if the helper is closed now),
// THEN track: otherwise Roblarx's own first check would make everyone look like they "just" joined and lose exact times
let handedOver = null;
// "Games only" used to hide lines in the log. Now it stops the "is online" notifications: whoever had it on keeps it on
const gamesOnlyMoved = (async () => {
    const ui = await get("ui"); if (!ui || ui.activityGamesOnly === undefined) return;
    if (ui.activityGamesOnly === true) { const s = (await get("settings")) || {}; await chrome.storage.local.set({ settings: { ...s, alerts: { ...s.alerts, online: false } } }); }
    const { activityGamesOnly, ...rest } = (await get("ui")) || {}; await chrome.storage.local.set({ ui: rest });
})().catch(() => { });
const firstHandOver = () => handedOver || (handedOver = Promise.race([helperSync(true).catch(() => { }), new Promise(r => setTimeout(r, 4000))]));
// Names for the sub-places people are in (one small public lookup per game, then remembered for a week)
async function nameSubPlaces(presence) {
    const inOne = Object.values(presence || {}).filter(L.inSubPlace); if (!inOne.length) return;
    const saved = (await get("places")) || {}, now = Date.now(), fresh = p => saved[p.placeId] && now - saved[p.placeId].at < (saved[p.placeId].n ? 7 * 86_400_000 : 3_600_000);
    const ask = [...new Set(inOne.filter(p => p.universeId && !fresh(p)).map(p => String(p.universeId)))].slice(0, 5);
    if (ask.length) {
        const look = async k => {
            const names = {}; let cursor = "";
            for (let page = 0; page < 3; page++) {
                const r = await Net.request(`https://develop.roblox.com/v1/universes/${k}/places?sortOrder=Asc&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, {}, true);
                for (const x of r.data || []) names[x.id] = String(x.name || "").replace(/\s+/g, " ").trim().slice(0, 60);
                cursor = r.nextPageCursor || ""; if (!cursor) break;
            }
            for (const p of inOne) if (String(p.universeId) === k) saved[p.placeId] = { n: names[p.placeId] || "", at: now }; // only the places people are really in
        };
        const all = Promise.all(ask.map(k => look(k).catch(() => { }))).then(async () => {
            const keep = Object.entries(saved).sort((a, b) => b[1].at - a[1].at).slice(0, 500); await chrome.storage.local.set({ places: Object.fromEntries(keep) });
        });
        await Promise.race([all, new Promise(r => setTimeout(r, 2500))]); // a slow answer never holds up a notification for long
    }
    for (const p of inOne) if (saved[p.placeId] && saved[p.placeId].n) p.sub = saved[p.placeId].n;
}
function note(me, presence) {
    line = line.then(async () => {
        await gamesOnlyMoved; await firstHandOver();
        await nameSubPlaces(presence).catch(() => { });
        const key = `play:${me}`;
        const days = (await keepDays()) || 36500; // 0 = forever
        const before = memory[key] || (await get(key)), r = L.trackPlaying(before, presence, Date.now(), days);
        if (L.needsLog(r.play)) { const c = L.clocksFromLog(r.play, (await get(`activity:${me}`)) || []); if (c.changed) { r.play = c.play; r.changed = true; } }
        await alert(me, before, r.play, presence);
        if (before) await remember(me, L.activityFrom(before, r.play, Date.now()));
        memory[key] = r.play;
        if (r.changed || Date.now() - savedAt > 60_000) { savedAt = Date.now(); await chrome.storage.local.set({ [key]: r.play }); }
    }).catch(() => { });
    return line;
}

// A badge told that someone was already on at that time
function clue(m) {
    line = line.then(async () => {
        const key = `play:${m.me}`, play = memory[key] || (await get(key)) || {}, e = play[m.id];
        if (!e || e.t !== m.t || !(m.c < e.t)) return;
        memory[key] = { ...play, [m.id]: { ...e, c: m.c } };
        await chrome.storage.local.set({ [key]: memory[key] });
    }).catch(() => { });
    return line;
}

// ---------- Notifications ----------
// Is a Roblox tab open and in front right now? (the tabs tell us every few seconds while they're visible)
async function onRoblox() { return Date.now() - ((await chrome.storage.session.get("here")).here || 0) < 20_000; }
async function catchUp(me) { // "Catch me up": everything saved while you were away, as one card
    const cfg = { ...globalThis.RoblarxDefaults().alerts, ...(((await get("settings")) || {}).alerts || {}) }, k = `missed:${me}`, missed = (await get(k)) || [];
    if (!missed.length) return;
    await chrome.storage.local.remove(k);
    if (cfg.enabled !== false && cfg.catchup === true) await chrome.storage.local.set({ [`alert:${me}`]: { kind: "missed", at: Date.now(), items: missed.slice(-12) } });
}
// No spam: the same news about the same person (same game) at most every 10 minutes. Kept in session storage, so it
// survives Brave putting this background part to sleep (that used to wipe it, e.g. right after the PC woke up)
const TOLD_GAP = 10 * 60_000;
const toldKey = n => `${n.id}|${n.kind}|${n.kind === "game" ? n.game || "" : ""}${n.moved ? `|${n.sub || ""}` : ""}`;
async function toldMap() { try { return (await chrome.storage.session.get("told")).told || {}; } catch { return {}; } }
async function alert(me, before, after, presence) {
    const s = ((await get("settings")) || {}).alerts || {}, defaults = globalThis.RoblarxDefaults().alerts;
    const cfg = { ...defaults, ...s };
    if (cfg.enabled === false) return;
    const watch = (await get(`alerts:${me}`)) || [];
    const told = await toldMap(), now = Date.now();
    const news = L.alertsFrom(before, after, watch, cfg, now).filter(n => now - (told[toldKey(n)] || 0) > TOLD_GAP && !(n.kind === "online" && now - (told[`${n.id}|game|`] || told[`${n.id}|anygame`] || 0) < TOLD_GAP));
    if (!news.length) return;
    for (const n of news) { told[toldKey(n)] = now; if (n.kind === "game") told[`${n.id}|anygame`] = now; }
    for (const k of Object.keys(told)) if (now - told[k] > TOLD_GAP) delete told[k];
    try { await chrome.storage.session.set({ told }); } catch { }
    const cache = (await get(`friends:${me}`)) || { list: [] }, byId = new Map(cache.list.map(f => [String(f.id), f]));
    for (const n of news) {
        const f = byId.get(n.id) || {}, name = f.displayName || f.name || "Someone";
        const w = n.with && byId.get(n.with), withName = w ? (w.displayName || w.name || "") : "";
        const a = { ...n, at: Date.now(), name, withName, text: L.alertText(n, name, withName), username: f.name || "", head: (cache.heads || {})[n.id] || "", join: L.canJoin(presence[n.id]) };
        const here = await onRoblox();
        if (here && cfg.page !== false) await chrome.storage.local.set({ [`alert:${me}`]: a }); // the card on the Roblox page
        // "Windows notifications": also while on Roblox. With the helper in charge ("Override browser notifications") its own switch
        // decides, so this one being off never keeps news from the helper
        const h = (await get("helper")) || {}, own = cfg.windows !== false;
        if ((own || (h.present && h.notifies)) && chrome.notifications) await desktop(n, a, f, own);
        if (here) continue;
        if (cfg.catchup === true) { const k = `missed:${me}`, m = ((await get(k)) || []).filter(x => !(x.id === a.id && x.kind === a.kind)); await chrome.storage.local.set({ [k]: m.concat(a).slice(-20) }); }
    }
}
// Windows draws the notification itself; what we choose: their picture as the icon, their name + the game as the title,
// and a small line under it. Kept compact: no big game picture.
async function picture(url) { // Roblox's pictures as data the notification can show (falls back to the Roblarx icon)
    try {
        if (!/^https:\/\/[a-z0-9]+\.rbxcdn\.com\//.test(url || "")) return "";
        const r = await fetch(url); if (!r.ok) return "";
        const b = new Uint8Array(await r.arrayBuffer()); if (b.length > 2_000_000) return "";
        let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
        return `data:${r.headers.get("content-type") || "image/png"};base64,${btoa(s)}`;
    } catch { return ""; }
}
async function viaHelper(id, title, sub, small) { // true = the helper showed it; anything else: the browser does it, so nothing gets lost
    try {
        const h = (await get("helper")) || {}; if (!h.present || !h.notifies) return false;
        const r = await chrome.runtime.sendNativeMessage("com.roblarx.helper", { type: "notify", id: String(id), title, sub, small });
        return !!(r && r.shown);
    } catch { return false; }
}
async function desktop(n, a, f, own = true) { // compact: their picture, "Ari joined Tycoon Life", @username + time
    const game = n.kind === "game", icon = (await picture(a.head)) || "icons/icon128.png";
    const at = L.clockText(a.at);
    if (await viaHelper(n.id, a.text || L.alertText(n, a.name, a.withName), L.subText(a), `${f.name ? `@${f.name} · ` : ""}${at}`) || !own) return;
    chrome.notifications.create(`roblarx:${n.id}:${a.at}`, {
        type: "basic", iconUrl: icon, priority: 0,
        title: a.text || L.alertText(n, a.name, a.withName),
        message: `${L.subText(a) ? `${L.subText(a)}\n` : ""}${f.name ? `@${f.name} · ` : ""}${at}`,
        contextMessage: "Roblarx · click to open their profile",
    });
}
if (chrome.notifications) chrome.notifications.onClicked.addListener(id => {
    const m = /^roblarx:(\d+):/.exec(id);
    if (m) chrome.tabs.create({ url: `https://www.roblox.com/users/${m[1]}/profile` });
    chrome.notifications.clear(id);
});

// ---------- The helper program (optional, Windows) ----------
// Roblarx is the boss of settings: it sends the helper who you are, your friends, who's picked and your switches. The
// helper sends back what it logged while the browser was closed. While the browser is open the helper stands by.
let helperTried = 0, sentAt = 0; // sentAt = when the helper last got everything (nothing written since = the log isn't loaded again)
async function helperSync(inLine, again) { // inLine = called from the play-time line itself (the first hand-over)
    const known = (await get("helper")) || {};
    if (!known.present && Date.now() - helperTried < 55_000) return; // not set up: look again every minute, so turning the helper on shows up right away
    helperTried = Date.now();
    const me = await get("me"); if (!me || !chrome.runtime.sendNativeMessage) return;
    const s = (await get("settings")) || {}, al = { ...globalThis.RoblarxDefaults().alerts, ...(s.alerts || {}) };
    const cache = (await get(`friends:${me.id}`)) || { list: [] }, picked = al.enabled === false ? [] : ((await get(`alerts:${me.id}`)) || []);
    // Where everyone is right now, as the helper writes it ("type|universe|server"), so it takes over with fresh info
    const play = memory[`play:${me.id}`] || (await get(`play:${me.id}`)) || {}, code = { game: 2, online: 1, studio: 3, offline: 0 };
    const now = Object.fromEntries(Object.entries(play).filter(([, r]) => r && r.v).map(([id, r]) => [id, `${code[r.v] ?? 0}|${r.v === "game" ? r.k || "" : ""}|${r.v === "game" ? r.g || "" : ""}`]));
    const subs = Object.fromEntries(Object.entries(play).filter(([, r]) => r && r.v === "game" && r.pp).map(([id, r]) => [id, r.sub || (L.isAfk(r.n) ? "AFK" : "")])); // which place of the game they're in ("" = the main one)
    const afk = Object.fromEntries(L.afkNow(play, Object.keys(play), Date.now()).map(a => [a.id, [a.t, a.exact ? 1 : 0, a.game]])); // since when they're AFK, for the helper's AFKers
    const config = { now, subs, afk, clocks: L.clocks(play), everyone: true, keepDays: await keepDays(), me: String(me.id), friends: L.pickedFirst(cache.list.map(f => f.id), (await get(`order:${me.id}`)) || [], (await get(`alerts:${me.id}`)) || []), names: Object.fromEntries(cache.list.map(f => [String(f.id), f.displayName || f.name || ""])), picked,
        game: al.game !== false, online: al.online !== false, subplaces: al.subplaces === true, notify: al.enabled !== false && al.windows !== false, at: Date.now() };
    // What Roblarx saw since last time goes along, so the helper's Activity list has no gaps while the browser is open
    const startedAt = Date.now(), sentKey = `helperSent:${me.id}`, sent = (await get(sentKey)) || 0, fresh = (!(await logOn()) || (loggedAt && loggedAt < sentAt) ? [] : (await get(`activity:${me.id}`)) || []).filter(e => (e.u || e.t) > sent - (sentAt ? 600_000 : 86_400_000)).slice(-4000); // a bit further back every time (a day after a start): what got lost on the way still arrives, the helper skips what it has
    const undoKey = `undo:${me.id}`, undo = (await get(undoKey)) || [];
    const nameOf = id => config.names[id] || "Someone";
    const activity = fresh.map(e => ({ t: e.t, id: e.id, name: nameOf(e.id), what: L.activityText(e, "", e.with ? nameOf(e.with) : "").trim(), bell: !!e.bell, ...(e.rest ? { rest: true } : {}), ...(L.subText(e) ? { sub: L.subText(e) } : {}), ...(e.kind === "game" ? { game: e.game || "a game", pl: String(e.pl || ""), k: String(e.k || ""), ...(e.with ? { with: nameOf(e.with) } : {}) } : {}) }));
    let r;
    try { r = await chrome.runtime.sendNativeMessage("com.roblarx.helper", { type: "sync", acks: true, games: Math.max(0, ((await get(`gamesTaken:${me.id}`)) || 0) - 172_800_000), got: (await get("helperGot")) || null, config, activity, undo }); }
    catch { if (known.present) await chrome.storage.local.set({ helper: { present: false, at: Date.now() } }); return; }
    if (!r || r.error) return;
    if (Array.isArray(r.recorded)) helperHas = r.recorded;
    if (Array.isArray(r.games) && s.friendPins?.background !== false) ownGames(String(me.id), r.games).catch(() => { });
    if (!fresh.length || r.took) { if (!loggedAt) loggedAt = 1; sentAt = startedAt; }
    if (fresh.length && r.took) await chrome.storage.local.set({ [sentKey]: fresh.reduce((t, e) => Math.max(t, e.u || e.t), sent) });
    if (undo.length && r.took !== undefined) await chrome.storage.local.set({ [undoKey]: ((await get(undoKey)) || []).filter(u => !undo.some(x => x.id === u.id && x.t === u.t)) });
    if (r.online >= 0) { const now = (await get("settings")) || {}, want = r.online === 1; if (((now.alerts || {}).online !== false) !== want) await chrome.storage.local.set({ settings: { ...now, alerts: { ...now.alerts, online: want } } }); } // "Games only" was changed in the launcher
    if (r.subplaces >= 0) { const now = (await get("settings")) || {}, want = r.subplaces === 1; if (((now.alerts || {}).subplaces === true) !== want) await chrome.storage.local.set({ settings: { ...now, alerts: { ...now.alerts, subplaces: want } } }); } // "Sub-place notifications" was changed in the launcher
    if (r.keepDays >= 0) { const now = (await get("settings")) || {}; if (((now.general || {}).keepDays ?? 3) !== r.keepDays) await chrome.storage.local.set({ settings: { ...now, general: { ...now.general, keepDays: r.keepDays } } }); } // "Delete stats after" was changed in the launcher
    // One after the other with Roblarx's own checks, so neither ever overwrites what the other just found
    const takeIn = async () => {
        const key = `play:${me.id}`, cur = memory[key] || (await get(key)) || {};
        const done = L.replayHelper(cur, r.events, picked, al, (await keepDays()) || 36500);
        memory[key] = L.mergeClocks(done.play, r.clocks).play; await chrome.storage.local.set({ [key]: memory[key] }); // the same times on both sides, every sync
        if (!done.activity.length && !done.news.length) return void (r.batch && await chrome.storage.local.set({ helperGot: r.batch }));
        await remember(me.id, done.activity); // what the helper saw while Brave was closed
        if (al.catchup === true && done.news.length) { // "Catch me up" also covers what the helper saw
            const k = `missed:${me.id}`, byId = new Map(cache.list.map(f => [String(f.id), f])), m = (await get(k)) || [];
            const add = done.news.map(n => { const f = byId.get(n.id) || {}; return { ...n, name: f.displayName || f.name || "Someone", username: f.name || "", head: (cache.heads || {})[n.id] || "" }; });
            await chrome.storage.local.set({ [k]: m.concat(add).slice(-20) });
        }
        if (r.batch) await chrome.storage.local.set({ helperGot: r.batch }); // told to the helper next time: then it lets go of them
    };
    const newer = r.clocks && L.mergeClocks(memory[`play:${me.id}`] || (await get(`play:${me.id}`)) || {}, r.clocks).changed;
    if ((r.events && r.events.length) || newer) { r.events = r.events || []; if (inLine) await takeIn(); else { line = line.then(takeIn).catch(() => { }); await line; } }
    if (r.clocks && !again && L.clocksDiffer(L.clocks(memory[`play:${me.id}`] || (await get(`play:${me.id}`)) || {}), r.clocks)) setTimeout(() => helperSync(false, true).catch(() => { }), 4000); // not the same yet: once more in a moment, not in a minute
    await chrome.storage.local.set({ helper: { present: true, at: Date.now(), loggedIn: !!r.loggedIn, notifies: r.notifies === true, everyone: r.everyone === true, paused: !!r.paused, problem: (r.status && r.status.problem) || "", lastCheck: (r.status && r.status.at) || 0, version: r.version || "" } });
}
chrome.runtime.onStartup.addListener(() => { helperTried = 0; helperSync(); });

async function watch() {
    const health = (ok, text) => chrome.storage.session.remove("misses").then(() => chrome.storage.local.set({ watch: { at: Date.now(), ok, text } }));
    try {
        const settings = (await get("settings")) || {};
        if ((settings.friendPins || {}).background === false) return;
        const session = (await chrome.storage.session.get("wait")).wait || 0;
        if (Date.now() < session) return; // Roblox asked for a break
        const me = await get("me");
        const list = me && ((await get(`friends:${me.id}`)) || {}).list;
        if (!me?.id) return health(false, "Open Roblox once");
        // Signed out (or another account)? Roblox would hide the games, so don't write down wrong things
        const who = await Net.request("https://users.roblox.com/v1/users/authenticated").catch(e => { if (/^401/.test(e.message)) return null; throw e; });
        if (!who || String(who.id) !== String(me.id)) return health(false, "Not signed in");
        // Save the signed-in player's observation before any later friend batch can fail.
        const ids=[me.id,...L.pickedFirst((list||[]).map(f=>f.id),await get(`order:${me.id}`)||[],await get(`alerts:${me.id}`)||[])];
        const now=await Net.presence(ids.slice(0,50));
        await personalUpdate(String(me.id),now[me.id]||null);
        delete now[me.id];
        if(ids.length>50)Object.assign(now,await Net.presence(ids.slice(50)));
        if(!list?.length)return health(true,"");
        await note(me.id, now);
        await chrome.storage.local.set({ [`status:${me.id}`]: { at: Date.now(), map: L.notOffline(now) } });
        await health(true, "");
        tidyLog(me.id).catch(() => { }); fillSoon();
        helperSync();
    } catch (e) {
        if (Net.pausedUntil() > Date.now()) await chrome.storage.session.set({ wait: Math.max(Net.pausedUntil(), Date.now() + 5 * 60_000) });
        const misses = ((await chrome.storage.session.get("misses")).misses || 0) + 1, late = Net.pausedUntil() > Date.now(); // one missed answer is nothing: the next try is 2 minutes later
        if (misses < 2 && !late) return chrome.storage.session.set({ misses });
        await health(false, Net.pausedUntil() > Date.now() ? "Roblox said slow down" : globalThis.navigator?.onLine === false ? "No internet" : /^(Type|Reference|Range)Error$/.test(e.name) && !/fetch/i.test(e.message) ? "Friends can't be checked right now" : "Roblox isn't answering");
    }
}

// The people picked for notifications: checked every 5 seconds, page or no page, so news arrives within ~5 s.
// One small lookup each time (up to 50 people). The loop also keeps this background part awake; if the browser put it to
// sleep anyway, the 1-minute alarm starts it again.
let fast = null;
function fastLoop() {
    if (fast) return;
    const tick = async () => {
        if (Date.now() - lookedAt > 15_000) checkUpdate(); // an update is picked up within seconds
        const go = await watchPicked();
        fast = go ? setTimeout(tick, 3_250 + Math.random() * 3_500) : null; // about every 5 s, never on a perfect clock (at least 65%: 3.25 to 6.75 s)
    };
    fast = setTimeout(tick, 1000);
}
async function watchPicked() { // true = keep going
    try {
        const s = ((await get("settings")) || {}).alerts || {};
        if (s.enabled === false || ((await get("settings")) || {}).friendPins?.background === false) return false;
        if (Date.now() < ((await chrome.storage.session.get("wait")).wait || 0)) return true; // Roblox asked for a break: wait it out
        const me = await get("me"), picked = me && (await get(`alerts:${me.id}`));
        if (!picked || !picked.length) return false;
        await note(me.id, await Net.presence(picked.slice(0, 50)));
        return true;
    } catch { if (Net.pausedUntil() > Date.now()) await chrome.storage.session.set({ wait: Math.max(Net.pausedUntil(), Date.now() + 5 * 60_000) }); return true; }
}
chrome.alarms.onAlarm.addListener(a => { if (a.name === UPDATE) { checkUpdate(); fastLoop(); helperSync().catch(() => { }).then(recording).catch(() => { }).then(signs).catch(() => { }); } else if (a.name === WATCH) return watch(); });
chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && Object.keys(c).some(k => /^alerts:|^settings$/.test(k))) fastLoop(); }); // picked someone: start right away
fastLoop();
// "Send test notification" (Settings > Notifications): a real notification with a made-up friend
chrome.runtime.onMessage.addListener((m, from, answer) => {
    if (from.id !== chrome.runtime.id || !m || m.type !== "testAlert") return;
    (async () => {
        const me = await get("me"); if (!me) return answer({ ok: false, why: "Open roblox.com while signed in first." });
        await Net.presence(["1"]); // does Roblox answer?
        const title = "Test: Ari joined Tycoon Life"; // a made-up friend: works with nobody on the bell too
        if (!(await viaHelper("0", title, "", "Notifications work")) && chrome.notifications) chrome.notifications.create(`roblarx:test:${Date.now()}`, { type: "basic", iconUrl: "icons/icon128.png", priority: 0, title, message: "Roblarx · Notifications work" });
        answer({ ok: true, title });
    })().catch(e => answer({ ok: false, why: `Couldn't reach Roblox (${e.message})` }));
    return true;
});
// Right after a Join: is Roblox on this PC? Only the helper can tell (true / false); null = nobody knows
chrome.runtime.onMessage.addListener((m, from, answer) => {
    if (from.id !== chrome.runtime.id || !m || m.type !== "hasRoblox") return;
    (async () => {
        if (!((await get("helper")) || {}).present || !chrome.runtime.sendNativeMessage) return answer({ roblox: null });
        const r = await chrome.runtime.sendNativeMessage("com.roblarx.helper", { type: "prefs", roblox: true }); // "prefs": older helpers answer that without doing anything
        answer({ roblox: typeof r?.roblox === "boolean" ? r.roblox : null });
    })().catch(() => answer({ roblox: null }));
    return true;
});
// The yearly recap's music and sound effects, only for our own page part (the page itself can't reach the files)
chrome.runtime.onMessage.addListener((m, from, answer) => {
    if (from.id !== chrome.runtime.id || m?.type !== "recapSound") return;
    fetch(chrome.runtime.getURL("sounds/recap.json")).then(r => r.json()).then(answer, () => answer(null)); // .ogg files as text: launchers refuse an update with file kinds they don't know
    return true;
});
// A Roblox page just opened or was refreshed: is a newer Roblarx in the folder? Then switch over now (the page reloads once)
chrome.runtime.onMessage.addListener((m, from, answer) => {
    if (from.id !== chrome.runtime.id || !m || m.type !== "update?") return;
    fetch(chrome.runtime.getURL("manifest.json"), { cache: "no-store" }).then(r => r.json())
        .then(disk => { const newer = !!disk.version && disk.version !== chrome.runtime.getManifest().version; answer({ reload: newer }); if (newer) setTimeout(() => chrome.runtime.reload(), 100); })
        .catch(() => answer({ reload: false }));
    return true;
});
// "Outdated: Update" in Settings: the launcher puts the new version in the folder (com.roblarx.updater does only that), then switch over
const newerOnDisk = async () => L.newerVersion((await (await fetch(chrome.runtime.getURL("manifest.json"), { cache: "no-store" })).json()).version, chrome.runtime.getManifest().version);
let updating = null;
chrome.runtime.onMessage.addListener((m, from, answer) => {
    if (from.id !== chrome.runtime.id || !m || m.type !== "updateNow") return;
    updating = updating || (async () => {
        if (await newerOnDisk()) return { ok: true };
        let r; try { r = await chrome.runtime.sendNativeMessage("com.roblarx.updater", { type: "update" }); } catch { return { ok: false, why: "launcher" }; } // no launcher, or one from before this button
        return await newerOnDisk() ? { ok: true } : { ok: false, why: r && r.error ? "offline" : "launcher" };
    })().catch(() => ({ ok: false, why: "offline" })).finally(() => { updating = null; });
    updating.then(r => { answer(r); if (r.ok) setTimeout(() => chrome.runtime.reload(), 400); });
    return true;
});
// Open Roblox tabs check more often: they pass on what they see
chrome.runtime.onMessage.addListener((m, from) => {
    if (from.id !== chrome.runtime.id || !m || !/^\d+$/.test(m.me || "")) return;
    if (m.type === "presence") note(m.me, m.presence); else if (m.type === "clue") clue(m);
    else if (m.type === "here") { chrome.storage.session.set({ here: Date.now() }); if (m.opened) catchUp(m.me); }
});

// Serialize observations from the worker and Home so two tabs cannot count the same interval twice.
let personalQueue = Promise.resolve();
// The yearly recap's record: once a minute, and right away when a game starts or ends
let yearAt=0,yearPlace;
async function yearUpdate(id,state,now){
    const Y=RoblarxYear,spot=id+":"+(state.place||"");
    if(!now&&spot===yearPlace&&Date.now()-yearAt<60000)return;
    yearAt=Date.now();yearPlace=spot;
    try{
        for(const y of Y.yearsIn(state)){
            const k=Y.keyOf(id,y),saved=await get(k),next=Y.take(saved,state,y,saved?null:await get(Y.keyOf(id,y-1)));
            if(JSON.stringify(next)!==JSON.stringify(saved))await chrome.storage.local.set({[k]:next});
        }
    }catch(e){console.debug("[Roblarx] the year wasn't written this time",e)}
}
function personalUpdate(id,p,baseline,when){
    const seen=Date.now(), key="personal:"+id;
    const write=async()=>{
        let state=await get(key)||{};
        const snapshot=baseline||globalThis.RoblarxPersonalImport;
        if(snapshot&&!state.imported){
            const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(id));
            const tag=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
            if(tag===snapshot.account)state=RoblarxPlaytime.seed(state,snapshot);
        }
        if(p!==undefined)state=RoblarxPlaytime.sample(state,p,RoblarxPlaytime.moment(state,when,seen));
        await chrome.storage.local.set({[key]:state});
        await yearUpdate(id,state);
    };
    personalQueue=personalQueue.catch(()=>{}).then(write);
    return personalQueue;
}
// Pinned people who show offline: a newer public badge may show they're on. 6 people a minute, also without a Roblox tab
async function signs(){
    const me=await get("me");if(!me?.id||(await get("settings"))?.friendPins?.background===false)return;
    const kPlay="play:"+me.id,k="fake:"+me.id,playNow=async()=>memory[kPlay]||(await get(kPlay))||{};
    const asked=(await chrome.storage.session.get("signAsked")).signAsked||{},seen=(await chrome.storage.session.get("signSeen")).signSeen||{},due=L.signsDue(await get("order:"+me.id),await playNow(),asked,Date.now(),seen);
    if(!due.length)return;
    for(const id of due)asked[id]=Date.now();await chrome.storage.session.set({signAsked:asked}); // first, so a failed lookup waits its turn too
    for(const id of due){
        const s=L.signOfLife((await playNow())[id],await Net.badges(id,false,seen),Date.now());await chrome.storage.session.set({signSeen:seen});if(!s||(await get(k))?.[id]?.t>=s.t)continue;
        if(!s.game&&s.place)try{const u=await Net.request(`https://apis.roblox.com/universes/v1/places/${Number(s.place)}/universe`,{});s.game=u?.universeId?(await Net.request(`https://games.roblox.com/v1/games?universeIds=${Number(u.universeId)}`,{})).data?.[0]?.name||"":""}catch{}
        const all=(await get(k))||{};if(!(all[id]?.t>=s.t))await chrome.storage.local.set({[k]:{...all,[id]:s}});
    }
}
// Once a minute: still recording. A day or more without that is shown on My Playtime as "Not recorded"
let helperHas=[];
async function recording(){
    const me=await get("me");if(!me?.id||(await get("settings"))?.friendPins?.background===false)return;
    const now=Date.now(),kAt="recordedAt:"+me.id,k="playBlanks:"+me.id,old=await get(k)||[],next=RoblarxPlaytime.blanks(old,await get(kAt)||0,now,helperHas);
    await chrome.storage.local.set({[kAt]:now,...(JSON.stringify(next)!==JSON.stringify(old)?{[k]:next}:{})});
}
// Your own games while the browser was closed, from the helper. Which main place a game has is looked up once
async function ownGames(id,rows){
    const roots=await get("gameRoots")||{},want=[...new Set(rows.filter(r=>!r.root&&/^[1-9]\d*$/.test(r.k)&&!roots[r.k]).map(r=>String(r.k)))].slice(0,50);
    if(want.length){
        const found=await Net.request("https://games.roblox.com/v1/games?universeIds="+want.join(","));
        for(const g of found?.data||[])if(g.rootPlaceId)roots[g.id]=[String(g.rootPlaceId),String(g.name||"").slice(0,160)];
        await chrome.storage.local.set({gameRoots:roots});
    }
    const known=rows.map(r=>({place:r.root||roots[r.k]?.[0]||"",name:r.name||roots[r.k]?.[1]||"",from:r.from,to:r.to,live:r.live===true}));
    personalQueue=personalQueue.catch(()=>{}).then(async()=>{
        const key="personal:"+id,state=await get(key)||{},next=RoblarxPlaytime.fill(state,known.filter(r=>r.place),Date.now());
        if(next!==state){await chrome.storage.local.set({[key]:next});await yearUpdate(id,next,true)}
        if(known.every(r=>r.place))await chrome.storage.local.set({["gamesTaken:"+id]:Date.now()});
    });
    return personalQueue;
}
chrome.runtime.onMessage.addListener((m,from,answer)=>{
    if(m?.type==="playtimeObservation" && from.id===chrome.runtime.id && from.frameId===0){
        (async()=>{
            const me=await get("me"),p=m.presence;
            if(!me?.id||String(p?.userId)!==String(me.id)||(await get("settings"))?.friendPins?.background===false)return false;
            await personalUpdate(String(me.id),p,undefined,m.at);
            return true;
        })().then(answer,()=>answer(false));
        return true;
    }
    if(m?.type==="restorePlaytime" && from.id===chrome.runtime.id && from.url===chrome.runtime.getURL("popup/popup.html")){
        (async()=>{
            const id=String((await get("me"))?.id);
            if(!/^\d+$/.test(id)||!Array.isArray(m.snapshot?.games)||!m.snapshot.games.length)throw Error();
            const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(id));
            if(Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("")!==m.snapshot.account)throw Error();
            const expected=RoblarxPlaytime.seed({},m.snapshot).games;
            if(Object.keys(expected).length!==m.snapshot.games.length)throw Error();
            await personalUpdate(id,undefined,m.snapshot);
            const stored=await get("personal:"+id);
            if(!Object.entries(expected).every(([key,g])=>stored?.games?.[key]?.hours>=g.hours))throw Error();
            answer({count:Object.keys(expected).length});
        })().catch(()=>answer({count:0}));
        return true;
    }
    // RoPro Transfer: only with its switch on, only for the account that's signed in, and never at the same moment as the timer
    // "Uninstall RoPro?" > Yes: My Playtime on, and RoPro's own page in the browser opens. The person presses Remove there: Roblarx never removes
    // anything itself and asks for no permission for it (the launcher refuses an update that wants more permissions)
    if(m?.type==="roproLeave"&&from.id===chrome.runtime.id&&from.frameId===0){
        (async()=>{
            const s=await get("settings")||{},wasOff=s.general?.playtimeHome===false;
            await chrome.storage.local.set({playBeside:true,...(wasOff?{settings:{...s,general:{...s.general,playtimeHome:true}}}:{})});
            await chrome.tabs.create({url:"chrome://extensions/?id=adbacgifemdbhdkfppmeilbgppmhaobf"});
            return {list:true,wasOff};
        })().then(answer,()=>answer(null));
        return true;
    }
    if(["playtimeTransfer","playtimeTransferUndo"].includes(m?.type)&&from.id===chrome.runtime.id&&from.frameId===0){
        const work=async()=>{
            const id=String((await get("me"))?.id),to=m.to===undefined?id:String(m.to),key="personal:"+to,back=m.type==="playtimeTransferUndo";
            if(!/^\d+$/.test(id)||id!==m.me||!/^\d+$/.test(to)||to!==id&&!(await get(key))?.games||m.type==="playtimeTransfer"&&(!Array.isArray(m.games)||m.games.length>500))return false;
            const state=await get(key)||{};
            if(back&&m.wasOff===true){const s=await get("settings")||{};await chrome.storage.local.set({settings:{...s,general:{...s.general,playtimeHome:false}}})}
            if(back){const next=RoblarxPlaytime.untransfer(state,m.undo);await chrome.storage.local.set({[key]:next});return true}
            const done=RoblarxPlaytime.transfer(state,m.games,m.onTop===true,Date.now(),to===id?"":id);
            if(done.count){await chrome.storage.local.set({[key]:done.state});await yearUpdate(to,done.state)}
            return {count:done.count,undo:done.undo};
        };
        const turn=personalQueue.catch(()=>{}).then(work);personalQueue=turn.catch(()=>{});
        turn.then(answer,()=>answer(false));
        return true;
    }
    if(m?.type!=="playtimeInit"||from.id!==chrome.runtime.id||from.frameId!==0||!/^\d+$/.test(m.me))return;
        (async()=>{
        const saved=await get("personal:"+m.me);
        if(globalThis.RoblarxPersonalImport&&!saved?.imported)await personalUpdate(m.me);
        answer(true);
    })().catch(()=>answer(false));
    return true;
});
