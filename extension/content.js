// Roblarx - starts each feature on the pages it's for (and again if the site changes page without reloading).
(async function () {
    const R = globalThis.Roblarx;
    // A normal refresh also updates Roblarx: if a newer version is waiting, Roblarx switches over and this page reloads once
    try {
        chrome.runtime.sendMessage({ type: "update?" })?.then?.(r => {
            const last = +sessionStorage.getItem("roblarx-updated") || 0;
            if (r && r.reload && Date.now() - last > 30_000) { sessionStorage.setItem("roblarx-updated", String(Date.now())); setTimeout(() => location.reload(), 2500); }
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

    const running = new Map();
    let lastPath = "";
    function sync() {
        if (location.pathname === lastPath) return;
        lastPath = location.pathname;
        for (const f of R.features) {
            const want = f.matches(location.href);
            if (running.has(f.id)) { try { running.get(f.id)(); } catch { } running.delete(f.id); }
            if (want) { try { running.set(f.id, f.start()); } catch (e) { R.log(`${f.id} failed to start`, e); } }
        }
    }
    sync();

    // When Roblarx updates itself, tabs that were already open keep the old version until refreshed: say so once.
    const timer = setInterval(() => {
        if (chrome.runtime && chrome.runtime.id) return sync();
        clearInterval(timer);
        const toast = R.theme.apply(R.el("div", { class: "roblarx-toast" }, "Roblarx updated",
            R.el("button", { class: "roblarx-btn is-on", type: "button", text: "Refresh", onclick: () => location.reload() })));
        document.body.append(toast);
    }, 1000);
})();
