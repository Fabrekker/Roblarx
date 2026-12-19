// Roblarx in the background (works without a Roblox tab, as long as the browser is open).
// 1. Self-update: Roblarx is loaded straight from its folder, so once a minute this checks whether the folder's version
//    number changed and reloads the extension. Reloading keeps all saved data; only removing the extension clears it.
// 2. Play times: every 2 minutes it refreshes who's playing what (every minute for the people picked for notifications), so play time is right and statuses are already there
//    when you open Roblox. Lookups only, about 1 small request per 50 connections each time.
importScripts("core/logic.js", "core/schema.js", "core/net.js");
const L = globalThis.RoblarxLogic, Net = globalThis.RoblarxNet;
const UPDATE = "roblarx-update-check", WATCH = "roblarx-watch";
const get = async k => (await chrome.storage.local.get(k))[k];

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
                if (globalThis.roblarxHere) return "here"; // this tab opened after the update: it has the new version already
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
// "Delete stats after N days" (Settings): 0 = forever (with a high safety cap, Brave limits extension storage)
// The default went from 7 to 3 days: anyone who already used Roblarx keeps 7 (written down as their own choice, once)
const settled = (async () => {
    if (await get("defaultsKept")) return;
    const s = (await get("settings")) || {};
    if ((await get("me")) && (s.general || {}).keepDays === undefined) await chrome.storage.local.set({ settings: { ...s, general: { ...s.general, keepDays: 7 } } });
    await chrome.storage.local.set({ defaultsKept: 1 });
})().catch(() => { });
async function keepDays() { await settled; const k = Number((((await get("settings")) || {}).general || {}).keepDays ?? 3); return k > 0 ? k : 0; }
const logsEveryone = async () => ((await get("ui")) || {}).activityEveryone === true || ((await get("helper")) || {}).everyone === true;
const logOn = async () => (((await get("settings")) || {}).general || {}).activityLog !== false; // "Activity log" off: nothing is written down, and the log isn't even loaded
let loggedAt = 0; // when something was last written down (0 = not known yet, the background just started)
// "Delete stats after" also works while nothing new is written down; looked at once an hour
let tidiedAt = 0;
async function tidyLog(me) {
    if (Date.now() - tidiedAt < 3_600_000) return; tidiedAt = Date.now();
    const days = await keepDays(); if (!days) return;
    const k = `activity:${me}`, cut = Date.now() - days * 86_400_000, list = await get(k);
    if (list && list.some(e => e.t < cut)) await chrome.storage.local.set({ [k]: list.filter(e => e.t >= cut) });
}
// "Everyone" picked: fill in what friends played before that, once (again after it was off for a while)
async function fillIn(me) {
    const on = (await logOn()) && (await logsEveryone()), was = await get("filledIn");
    if (!on) { if (was) await chrome.storage.local.set({ filledIn: 0 }); return; }
    if (was) return;
    const k = `activity:${me}`, days = await keepDays(), list = (await get(k)) || [], play = memory[`play:${me}`] || (await get(`play:${me}`)) || {}, watch = new Set(((await get(`alerts:${me}`)) || []).map(String));
    const now = Date.now(), rows = L.sessionsToLog(play, list, now - Math.min(days || 7, 7) * 86_400_000).map(e => ({ ...e, bell: watch.has(e.id), u: now })); // u = new for the helper too
    if (rows.length) { await chrome.storage.local.set({ [k]: list.concat(rows).sort((a, b) => a.t - b.t).slice(days ? -5000 : -20000) }); loggedAt = now; }
    await chrome.storage.local.set({ filledIn: now });
}
const fillSoon = () => { line = line.then(async () => { const me = await get("me"); if (me) await fillIn(String(me.id)); }).catch(() => { }); return line; };
chrome.storage.onChanged.addListener((ch, area) => { if (area !== "local") return; const ev = c => !!c && ((c.newValue || {}).activityEveryone === true || (c.newValue || {}).everyone === true) !== ((c.oldValue || {}).activityEveryone === true || (c.oldValue || {}).everyone === true); if (ev(ch.ui) || ev(ch.helper)) fillSoon(); });
async function remember(me, entries) {
    if (!entries || !entries.length || !(await logOn())) return;
    // Only your bell people are written down, unless "Everyone" is picked (in the Activity log here or in the helper)
    const everyone = await logsEveryone(), bells = new Set(((await get(`alerts:${me}`)) || []).map(String));
    entries = entries.filter(e => everyone || bells.has(String(e.id))); if (!entries.length) return;
    const days = await keepDays(), k = `activity:${me}`, watch = new Set((await get(`alerts:${me}`)) || []), cut = days ? Date.now() - days * 86_400_000 : 0;
    const old = (await get(k)) || [], next = L.addActivity(old, entries.map(e => ({ ...e, bell: watch.has(e.id) }))), stays = new Set(next);
    const gone = old.filter(e => !stays.has(e)).map(e => ({ id: e.id, t: e.t })); // taken back (they never really left): the helper's list drops them too
    if (gone.length) await chrome.storage.local.set({ [`undo:${me}`]: ((await get(`undo:${me}`)) || []).concat(gone).slice(-200) });
    const list = next.filter(e => e.t >= cut).slice(days ? -5000 : -20000);
    await chrome.storage.local.set({ [k]: list }); loggedAt = Date.now();
}
// When Brave starts, first take in what the helper saw while Brave was closed (even if the helper is closed now),
// THEN track: otherwise Roblarx's own first check would make everyone look like they "just" joined and lose exact times
let handedOver = null;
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
        await firstHandOver();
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
    const at = new Date(a.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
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
    const config = { now, subs, afk, clocks: L.clocks(play), everyone: ((await get("ui")) || {}).activityEveryone === true, keepDays: await keepDays(), me: String(me.id), friends: cache.list.map(f => String(f.id)), names: Object.fromEntries(cache.list.map(f => [String(f.id), f.displayName || f.name || ""])), picked,
        game: al.game !== false, online: al.online !== false, subplaces: al.subplaces === true, notify: al.enabled !== false && al.windows !== false, at: Date.now() };
    // What Roblarx saw since last time goes along, so the helper's Activity list has no gaps while the browser is open
    const startedAt = Date.now(), sentKey = `helperSent:${me.id}`, sent = (await get(sentKey)) || 0, fresh = (!(await logOn()) || (loggedAt && loggedAt < sentAt) ? [] : (await get(`activity:${me.id}`)) || []).filter(e => (e.u || e.t) > sent).slice(0, 2000);
    const undoKey = `undo:${me.id}`, undo = (await get(undoKey)) || [];
    const nameOf = id => config.names[id] || "Someone";
    const activity = fresh.map(e => ({ t: e.t, id: e.id, name: nameOf(e.id), what: L.activityText(e, "", e.with ? nameOf(e.with) : "").trim(), bell: !!e.bell, ...(e.wait ? { wait: e.wait } : {}), ...(L.subText(e) ? { sub: L.subText(e) } : {}), ...(e.kind === "game" ? { game: e.game || "a game", pl: String(e.pl || ""), k: String(e.k || ""), ...(e.with ? { with: nameOf(e.with) } : {}) } : {}) }));
    let r;
    try { r = await chrome.runtime.sendNativeMessage("com.roblarx.helper", { type: "sync", acks: true, got: (await get("helperGot")) || null, config, activity, undo }); }
    catch { if (known.present) await chrome.storage.local.set({ helper: { present: false, at: Date.now() } }); return; }
    if (!r || r.error) return;
    if (!fresh.length || r.took) { if (!loggedAt) loggedAt = 1; sentAt = startedAt; }
    if (fresh.length && r.took) await chrome.storage.local.set({ [sentKey]: fresh.reduce((t, e) => Math.max(t, e.u || e.t), sent) });
    if (undo.length && r.took !== undefined) await chrome.storage.local.set({ [undoKey]: ((await get(undoKey)) || []).filter(u => !undo.some(x => x.id === u.id && x.t === u.t)) });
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
    const health = (ok, text) => chrome.storage.local.set({ watch: { at: Date.now(), ok, text } });
    try {
        const settings = (await get("settings")) || {};
        if ((settings.friendPins || {}).background === false) return;
        const session = (await chrome.storage.session.get("wait")).wait || 0;
        if (Date.now() < session) return; // Roblox asked for a break
        const me = await get("me");
        const list = me && ((await get(`friends:${me.id}`)) || {}).list;
        if (!list || !list.length) return health(false, "Open Roblox once");
        // Signed out (or another account)? Roblox would hide the games, so don't write down wrong things
        const who = await Net.request("https://users.roblox.com/v1/users/authenticated").catch(e => { if (/^401/.test(e.message)) return null; throw e; });
        if (!who || String(who.id) !== String(me.id)) return health(false, "Not signed in");
        const now = await Net.presence(list.map(f => f.id));
        await note(me.id, now);
        await chrome.storage.local.set({ [`status:${me.id}`]: { at: Date.now(), map: L.notOffline(now) } });
        await health(true, "");
        tidyLog(me.id).catch(() => { }); fillSoon();
        helperSync();
    } catch (e) {
        if (Net.pausedUntil() > Date.now()) await chrome.storage.session.set({ wait: Math.max(Net.pausedUntil(), Date.now() + 5 * 60_000) });
        await health(false, "Roblox didn't answer");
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
chrome.alarms.onAlarm.addListener(a => { if (a.name === UPDATE) { checkUpdate(); fastLoop(); helperSync(); } else if (a.name === WATCH) return watch(); });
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
// A Roblox page just opened or was refreshed: is a newer Roblarx in the folder? Then switch over now (the page reloads once)
chrome.runtime.onMessage.addListener((m, from, answer) => {
    if (from.id !== chrome.runtime.id || !m || m.type !== "update?") return;
    fetch(chrome.runtime.getURL("manifest.json"), { cache: "no-store" }).then(r => r.json())
        .then(disk => { const newer = !!disk.version && disk.version !== chrome.runtime.getManifest().version; answer({ reload: newer }); if (newer) setTimeout(() => chrome.runtime.reload(), 100); })
        .catch(() => answer({ reload: false }));
    return true;
});
// Open Roblox tabs check more often: they pass on what they see
chrome.runtime.onMessage.addListener((m, from) => {
    if (from.id !== chrome.runtime.id || !m || !/^\d+$/.test(m.me || "")) return;
    if (m.type === "presence") note(m.me, m.presence); else if (m.type === "clue") clue(m);
    else if (m.type === "here") { chrome.storage.session.set({ here: Date.now() }); if (m.opened) catchUp(m.me); }
});
