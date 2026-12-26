// Roblarx - starts each feature on the pages it's for (and again if the site changes page without reloading).
(async function () {
    if (globalThis.roblarxHere) return; // one per tab
    const R = globalThis.Roblarx, html = document.documentElement;
    globalThis.roblarxHere = true;
    let timer = 0, goneFor = 0;
    // The bar in Settings asks how it's going here: started, and what broke (a part that couldn't start, or mistakes in our own code that keep coming: 3 in a minute, one alone breaks nothing)
    const since = Date.now(), broke = new Map(); let started = false, slips = [];
    const slip = (e, file) => { if (/^chrome-extension:/.test(file || "") && /^(Type|Reference|Range|Syntax)Error$/.test((e && e.name) || "") && !/fetch|context invalidated/i.test(e.message)) slips = slips.filter(t => Date.now() - t < 60_000).concat(Date.now()); };
    addEventListener("error", e => slip(e.error, e.filename)); addEventListener("unhandledrejection", e => slip(e.reason, (/chrome-extension:[^\s)]*/.exec((e.reason && e.reason.stack) || "") || [])[0]));
    chrome.runtime.onMessage?.addListener((m, from, answer) => { if (from.id === chrome.runtime.id && m && m.type === "how?") answer({ started, since, version: chrome.runtime.getManifest().version, broke: [...broke.keys(), ...(slips.filter(t => Date.now() - t < 60_000).length > 2 ? ["other"] : [])], slow: globalThis.RoblarxNet.pausedUntil() - Date.now() > 20_000 }); });
    const running = new Map();
    // A newer Roblarx is taking over this tab (no refresh needed): stop everything and take our things off the page. The
    // friends row stays as a still picture until the new one is drawn, so nothing jumps.
    document.addEventListener("roblarx:bye", () => {
        R.leaving = true; clearInterval(timer);
        const row = document.querySelector(".roblarx-row");
        if (row) {
            const still = row.cloneNode(true), find = row.querySelector(".roblarx-find"), track = row.querySelector(".roblarx-track");
            still.classList.add("roblarx-holding"); if (find) still.querySelector(".roblarx-find").setAttribute("value", find.value);
            row.after(still); if (track) still.querySelector(".roblarx-track").scrollLeft = track.scrollLeft;
            setTimeout(() => { if (still.isConnected) { still.remove(); if (!document.querySelector(".roblarx-row")) document.querySelector(".roblarx-hide")?.classList.remove("roblarx-hide"); } }, 8000); // the new one never came: Roblox's own row is back
        }
        for (const stop of running.values()) try { stop(); } catch { }
        running.clear();
        for (const n of document.querySelectorAll(".roblarx-row, .roblarx-gamecard, .roblarx-toast, .roblarx-joinpop, .roblarx-sectools, .roblarx-layoutbar, .roblarx-layouttop, .roblarx-layoutbtn, .roblarx-dropline, .roblarx-cardpin, .roblarx-cardring")) if (!n.closest(".roblarx-holding")) n.remove();
        for (const n of document.querySelectorAll(".roblarx-card")) { n.classList.remove("roblarx-card"); n.removeAttribute("data-roblarx-id"); }
        html.setAttribute("data-roblarx-left", "");
    }, { once: true });
    chrome.runtime.onMessage?.addListener((m, from, answer) => { if (from.id === chrome.runtime.id && m && m.type === "busy?") answer({ busy: !!document.querySelector(".is-grabbing, .roblarx-layoutbar, .roblarx-dropline") }); });
    // A normal refresh also updates Roblarx: if a newer version is waiting, Roblarx switches over
    try {
        chrome.runtime.sendMessage({ type: "update?" })?.then?.(r => {
            const last = +sessionStorage.getItem("roblarx-updated") || 0;
            if (r && r.reload && Date.now() - last > 30_000) { sessionStorage.setItem("roblarx-updated", String(Date.now())); setTimeout(() => { if (!R.leaving) location.reload(); }, 10_000); } // normally the new version takes over this tab by itself
        })?.catch?.(() => { });
    } catch { /* Roblarx is switching over right now */ }
    await R.safety.restoreIfGone();
    await R.settings.load();
    await R.stats.load();

    // Saved data carries a version number. When a future update changes how something is saved, it converts the
    // old data here instead of dropping it (nothing to convert yet).
    const DATA_VERSION = 1;
    if (((await R.store.get("dataVersion")) || 0) < DATA_VERSION) await R.store.set("dataVersion", DATA_VERSION);
    R.safety.keep();

    if (R.leaving) return;
    let lastPath = "";
    function sync() {
        if (location.pathname === lastPath) return;
        lastPath = location.pathname;
        for (const f of R.features) {
            const want = f.matches(location.href);
            broke.delete(f.id);
            if (running.has(f.id)) { try { running.get(f.id)(); } catch { } running.delete(f.id); }
            if (want) { try { running.set(f.id, f.start()); } catch (e) { broke.set(f.id, 1); R.log(`${f.id} failed to start`, e); } }
        }
    }
    sync(); started = true;

    // The version that is actually running in this tab, never the one merely waiting on disk.
    const version = chrome.runtime.getManifest?.().version;
    let banner = null;
    function showNotice(lines) {
        if (banner?.isConnected) return;
        const el = R.el;
        const detail = el("div", { class: "rx-changes", hidden: true }, lines.map(text => el("div", { text })));
        const notes = el("button", { type: "button", class: "rx-notes", text: "What’s new", "aria-expanded": "false", onclick: () => {
            detail.hidden = !detail.hidden;
            notes.textContent = detail.hidden ? "What’s new" : "Show less";
            notes.setAttribute("aria-expanded", String(!detail.hidden));
        } });
        banner = R.theme.apply(el("div", { class: "roblarx-toast roblarx-release", role: "status" },
            el("div", { class: "rx-summary" },
                el("span", { class: "rx-brand", "aria-hidden": "true" }),
                el("div", { class: "rx-message" }, el("strong", { text: "Roblarx Updated" }),
                    el("small", { text: "Version " + version + " is active" })),
                lines.length ? notes : null,
                el("button", { type: "button", class: "rx-close", "aria-label": "Dismiss update", text: "×", onclick: () => banner.remove() })),
            detail));
        document.body.append(banner);
    }
    function ready() {
        if (!version || R.leaving || document.visibilityState !== "visible" || !document.hasFocus() || !chrome.runtime?.id) return;
        try { chrome.runtime.sendMessage({ type: "noticeReady", version })?.catch?.(() => {}); } catch { /* tab is changing versions */ }
    }
    chrome.runtime.onMessage?.addListener((m, from, answer) => {
        if (m?.type !== "showUpdateNotice" || from.id !== chrome.runtime.id) return;
        if (R.leaving || m.version !== version || document.visibilityState !== "visible" || !document.hasFocus()) { answer({ shown: false }); return; }
        showNotice(m.lines || []);
        answer({ shown: banner.isConnected });
    });
    document.addEventListener("visibilitychange", ready);
    window.addEventListener("focus", ready);
    document.addEventListener("roblarx:bye", () => {
        document.removeEventListener("visibilitychange", ready);
        window.removeEventListener("focus", ready);
    }, { once: true });
    ready();

    // When Roblarx updates itself, the new version takes over this tab within a few seconds (above). If it couldn't: say so.
    timer = setInterval(() => {
        if (chrome.runtime && chrome.runtime.id) return sync();
        if (++goneFor < 10) return;
        clearInterval(timer);
        banner?.remove();
        const toast = R.theme.apply(R.el("div", { class: "roblarx-toast" }, "Refresh to finish updating Roblarx",
            R.el("button", { class: "roblarx-btn is-on", type: "button", text: "Refresh", onclick: () => location.reload() })));
        document.body.append(toast);
    }, 1000);
})();
