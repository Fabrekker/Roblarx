// Roblarx - live tap (runs in the page itself, before Roblox's own code).
// The Roblox site keeps one live connection (a websocket) open for notifications. This only LISTENS to the messages
// that connection already receives and passes them to the extension. It never sends anything and never opens a
// connection of its own.
(() => {
    const Native = window.WebSocket;
    if (!Native || Native.__roblarx) return;

    function forward(data) {
        if (typeof data !== "string") return;
        try { window.postMessage({ source: "roblarx-tap", data }, location.origin); } catch { }
    }

    function Tapped(url, protocols) {
        const ws = protocols === undefined ? new Native(url) : new Native(url, protocols);
        if (/realtime/i.test(String(url))) ws.addEventListener("message", e => forward(e.data));
        return ws;
    }
    Tapped.prototype = Native.prototype;
    for (const k of ["CONNECTING", "OPEN", "CLOSING", "CLOSED"]) Tapped[k] = Native[k];
    Tapped.__roblarx = true;
    window.WebSocket = Tapped;
})();
