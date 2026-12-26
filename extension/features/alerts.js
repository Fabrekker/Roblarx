// Roblarx - notifications on Roblox pages: a small card at the top when someone you picked joins a game or comes online.
// background.js spots the change (also when no Roblox tab is open) and saves it as "alert:<you>"; every open, visible
// Roblox tab shows it. Join only happens when you click it.
(function () {
    const R = globalThis.Roblarx, L = globalThis.RoblarxLogic, el = R.el;
    let me = null, box = null;
    const here = opened => { if (me && document.visibilityState === "visible") try { chrome.runtime.sendMessage({ type: "here", me, opened })?.catch?.(() => { }); } catch { /* Roblarx was just updated */ } };
    R.store.get("me").then(m => { me = m && m.id; here(true); });
    document.addEventListener("visibilitychange", () => here(true));
    const beat = setInterval(() => here(false), 8000);
    document.addEventListener("roblarx:bye", () => clearInterval(beat), { once: true });
    R.store.watch(ch => {
        if (!me || !ch[`alert:${me}`] || !ch[`alert:${me}`].newValue) return;
        const a = ch[`alert:${me}`].newValue, cfg = R.settings.of("alerts");
        if (cfg.enabled === false || document.visibilityState !== "visible" || Date.now() - a.at > 60_000) return;
        if (a.kind === "missed") return showMissed(a);
        if (cfg.page !== false) show(a);
    });
    function holder() { if (!box || !box.isConnected) box = document.querySelector(".roblarx-alerts"); if (!box) { box = el("div", { class: "roblarx-alerts" }); document.body.append(box); } R.theme.apply(box); return box; }
    function showMissed(a) { // "Catch me up": one card, newest first
        const items = a.items.slice().reverse(), more = items.length - 5;
        const card = el("div", { class: "roblarx-alert is-list", role: "status" },
            el("div", { class: "roblarx-alert-head" }, el("b", { text: "While you were away" }), el("button", { class: "roblarx-alert-x", type: "button", "aria-label": "Close", onclick: () => card.remove() })),
            items.slice(0, 5).map(i => el("a", { class: "roblarx-alert-line", href: `https://www.roblox.com/users/${i.id}/profile` },
                el("span", { class: "roblarx-alert-pic is-small" }, i.head ? el("img", { src: i.head, alt: "" }) : (i.name || "?").slice(0, 1).toUpperCase()),
                el("span", { class: "roblarx-alert-what" }, el("b", { text: i.name }), " " + (i.text || L.alertText(i, i.name, i.withName)).slice(String(i.name).length + 1), L.subText(i) ? el("small", { class: "roblarx-alert-place", text: L.subText(i) }) : null),
                el("span", { class: "roblarx-alert-when", text: L.clockText(i.at) }))),
            more > 0 ? R.more(more, { key: "missed", title: "While you were away", people: items.slice(5).map(i => ({ id: i.id, name: i.name, head: i.head, text: (i.text || L.alertText(i, i.name, i.withName)).slice(String(i.name).length + 1) + " / " + L.clockText(i.at) })), cls: "roblarx-alert-sub", text: `+${more} more` }) : null);
        holder().prepend(card);
        const end = () => { if (R.more.of(card)) return setTimeout(end, 2000); card.classList.add("is-gone"); setTimeout(() => card.remove(), 300); }; setTimeout(end, 20000); // not while its list is open
    }
    function show(a) {
        holder();
        const game = a.kind === "game";
        const card = el("div", { class: "roblarx-alert", role: "status" },
            el("a", { class: "roblarx-alert-pic", href: `https://www.roblox.com/users/${a.id}/profile` }, a.head ? el("img", { src: a.head, alt: "" }) : (a.name || "?").slice(0, 1).toUpperCase()),
            el("div", { class: "roblarx-alert-text" },
                el("div", { class: "roblarx-alert-title" }, el("b", { text: a.name }), " " + (a.text || L.alertText(a, a.name, a.withName)).slice(String(a.name).length + 1)),
                L.subText(a) ? el("div", { class: "roblarx-alert-sub", text: L.subText(a) }) : null,
                el("div", { class: "roblarx-alert-sub", text: a.username ? `@${a.username}` : "" })), // the game is already in the line above
            game && a.join ? el("a", { class: "roblarx-alert-join", "data-who": a.name || null, "data-game": a.game || null, href: L.joinLink(a.id), text: "Join" }) : null,
            el("button", { class: "roblarx-alert-x", type: "button", "aria-label": "Close", onclick: () => close() }));
        let t;
        const close = () => { clearTimeout(t); card.classList.add("is-gone"); setTimeout(() => card.remove(), 220); };
        const wait = () => { clearTimeout(t); t = setTimeout(close, 9000); };
        card.addEventListener("pointerenter", () => clearTimeout(t));
        card.addEventListener("pointerleave", wait);
        box.prepend(card);
        while (box.children.length > 3) box.lastChild.remove();
        wait();
    }
})();
