// Roblarx in the background (works without a Roblox tab, as long as the browser is open).
// 1. Self-update: Roblarx is loaded straight from its folder, so once a minute this checks whether the folder's version
//    number changed and reloads the extension. Reloading keeps all saved data; only removing the extension clears it.
// 2. Keeping watch: every 2 minutes it looks up who's playing what, so play time is right and statuses are already there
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
function note(me, presence) {
    line = line.then(async () => {
        const key = `play:${me}`;
        const r = L.trackPlaying(memory[key] || (await get(key)), presence, Date.now());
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
    } catch (e) {
        if (Net.pausedUntil() > Date.now()) await chrome.storage.session.set({ wait: Math.max(Net.pausedUntil(), Date.now() + 5 * 60_000) });
        await health(false, "Roblox didn't answer");
    }
}

chrome.alarms.onAlarm.addListener(a => { if (a.name === UPDATE) checkUpdate(); else if (a.name === WATCH) return watch(); });
// Open Roblox tabs check more often: they pass on what they see
chrome.runtime.onMessage.addListener((m, from) => {
    if (from.id !== chrome.runtime.id || !m || !/^\d+$/.test(m.me || "")) return;
    if (m.type === "presence") note(m.me, m.presence); else if (m.type === "clue") clue(m);
});
