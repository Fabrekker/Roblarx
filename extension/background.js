// Roblarx in the background (works without a Roblox tab, as long as the browser is open).
// 1. Self-update: Roblarx is loaded straight from its folder, so once a minute this checks whether the folder's version
//    number changed and reloads the extension. Reloading keeps all saved data; only removing the extension clears it.
// 2. Keeping watch: every 2 minutes it looks up who's playing what (every minute for the people picked for notifications), so play time is right and statuses are already there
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

async function checkUpdate() {
    try {
        const disk = await (await fetch(chrome.runtime.getURL("manifest.json"), { cache: "no-store" })).json();
        if (disk.version && disk.version !== chrome.runtime.getManifest().version) chrome.runtime.reload();
    } catch { /* a half-written file while updating: try again next minute */ }
}

// ---------- Play time: this is the only place that writes it, so tabs never overwrite each other ----------
let line = Promise.resolve(), savedAt = 0;
const memory = {}; // what's newer than the last save
// Activity log (Website > Activity log): kept 7 days in this browser
async function remember(me, entries) {
    if (!entries || !entries.length) return;
    const k = `activity:${me}`, watch = new Set((await get(`alerts:${me}`)) || []), cut = Date.now() - 7 * 86_400_000;
    const list = ((await get(k)) || []).concat(entries.map(e => ({ ...e, bell: watch.has(e.id) }))).filter(e => e.t >= cut).slice(-1500);
    await chrome.storage.local.set({ [k]: list });
}
function note(me, presence) {
    line = line.then(async () => {
        const key = `play:${me}`;
        const days = Number((((await get("settings")) || {}).general || {}).historyDays ?? 30);
        const before = memory[key] || (await get(key)), r = L.trackPlaying(before, presence, Date.now(), days);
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
const toldKey = n => `${n.id}|${n.kind}|${n.kind === "game" ? n.game || "" : ""}`;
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
        if (await onRoblox()) { if (cfg.page !== false) await chrome.storage.local.set({ [`alert:${me}`]: a }); continue; }
        if (cfg.catchup === true) { const k = `missed:${me}`, m = ((await get(k)) || []).filter(x => !(x.id === a.id && x.kind === a.kind)); await chrome.storage.local.set({ [k]: m.concat(a).slice(-20) }); }
        if (cfg.desktop === true && chrome.notifications) await desktop(n, a, f);
    }
}
// Windows draws the notification itself; what we choose: their picture as the icon, their name + the game as the title,
// and a small line under it. Kept compact (owner: a big game picture made it "way too big").
async function picture(url) { // Roblox's pictures as data the notification can show (falls back to the Roblarx icon)
    try {
        if (!/^https:\/\/[a-z0-9]+\.rbxcdn\.com\//.test(url || "")) return "";
        const r = await fetch(url); if (!r.ok) return "";
        const b = new Uint8Array(await r.arrayBuffer()); if (b.length > 2_000_000) return "";
        let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
        return `data:${r.headers.get("content-type") || "image/png"};base64,${btoa(s)}`;
    } catch { return ""; }
}
async function desktop(n, a, f) { // compact: their picture, "Ari joined Tycoon Life", @username + time
    const game = n.kind === "game", icon = (await picture(a.head)) || "icons/icon128.png";
    const at = new Date(a.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    chrome.notifications.create(`roblarx:${n.id}:${a.at}`, {
        type: "basic", iconUrl: icon, priority: 0,
        title: a.text || L.alertText(n, a.name, a.withName),
        message: `${f.name ? `@${f.name} · ` : ""}${at}`,
        contextMessage: "Roblarx · click to see their profile",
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
let helperTried = 0;
async function helperSync() {
    const known = (await get("helper")) || {};
    if (!known.present && Date.now() - helperTried < 55_000) return; // not set up: look again every minute, so turning the helper on shows up right away
    helperTried = Date.now();
    const me = await get("me"); if (!me || !chrome.runtime.sendNativeMessage) return;
    const s = (await get("settings")) || {}, al = { ...globalThis.RoblarxDefaults().alerts, ...(s.alerts || {}) };
    const cache = (await get(`friends:${me.id}`)) || { list: [] }, picked = al.enabled === false ? [] : ((await get(`alerts:${me.id}`)) || []);
    const config = { me: String(me.id), friends: cache.list.map(f => String(f.id)), names: Object.fromEntries(cache.list.map(f => [String(f.id), f.displayName || f.name || ""])), picked,
        game: al.game !== false, online: al.online !== false, notify: al.enabled !== false && al.desktop === true, at: Date.now() };
    let r;
    try { r = await chrome.runtime.sendNativeMessage("com.roblarx.helper", { type: "sync", config }); }
    catch { if (known.present) await chrome.storage.local.set({ helper: { present: false, at: Date.now() } }); return; }
    if (!r || r.error) return;
    if (r.events && r.events.length) {
        const key = `play:${me.id}`, cur = memory[key] || (await get(key)) || {};
        const done = L.replayHelper(cur, r.events, picked, al, Number((s.general || {}).historyDays ?? 30));
        memory[key] = done.play; await chrome.storage.local.set({ [key]: done.play });
        await remember(me.id, done.activity); // what the helper saw while Brave was closed
        if (al.catchup === true && done.news.length) { // "Catch me up" also covers what the helper saw
            const k = `missed:${me.id}`, byId = new Map(cache.list.map(f => [String(f.id), f])), m = (await get(k)) || [];
            const add = done.news.map(n => { const f = byId.get(n.id) || {}; return { ...n, name: f.displayName || f.name || "Someone", username: f.name || "", head: (cache.heads || {})[n.id] || "" }; });
            await chrome.storage.local.set({ [k]: m.concat(add).slice(-20) });
        }
    }
    await chrome.storage.local.set({ helper: { present: true, at: Date.now(), loggedIn: !!r.loggedIn, paused: !!r.paused, problem: (r.status && r.status.problem) || "", lastCheck: (r.status && r.status.at) || 0, version: r.version || "" } });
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
