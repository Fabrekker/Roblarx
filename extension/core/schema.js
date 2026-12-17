// Roblarx - every tool and its settings, in one place. The popup draws itself from this list: one tab per
// Roblox page, with that page's tools in it, plus Look and Data. A new tool only needs an entry here + its own file in features/.
// "group" = where the settings are saved and "toggle" = its on/off key. Groups and keys never get renamed, so saved
// settings survive every update.
(function (root) {
    root.RoblarxSchema = {
        // Looks for everything Roblarx draws. Auto follows Roblox's light/dark mode.
        themes: [
            { id: "auto", name: "Auto" },
            { id: "midnight", name: "Midnight" },
            { id: "ocean", name: "Ocean" },
            { id: "forest", name: "Forest" },
            { id: "sunset", name: "Sunset" },
            { id: "rose", name: "Rose" },
            { id: "mono", name: "Mono" },
            { id: "daylight", name: "Daylight", light: true },
            { id: "custom", name: "Custom" },
        ],
        // The Custom theme: you pick these, the rest (lines, quiet text, hover...) is worked out from them in core/logic.js
        customColors: [
            { key: "customBg", label: "Background", default: "#10131c" },
            { key: "customCard", label: "Cards", default: "#1a2030" },
            { key: "customText", label: "Text", default: "#eef1f8" },
            { key: "customAccent", label: "Buttons", default: "#4d7cff" },
        ],
        // The circle around each person, by status. Picked by you, saved under "general"; themes never change these.
        statusColors: [
            { key: "colorGame", kind: "game", label: "In game", default: "#02b757" },
            { key: "colorOnline", kind: "online", label: "Online", default: "#00a2ff" },
            { key: "colorStudio", kind: "studio", label: "In Studio", default: "#f68802" },
            { key: "colorOffline", kind: "offline", label: "Offline", default: "#6b6f78" },
        ],
        // The popup's tabs (art = the sticker drawn in popup/art.js). A new Roblox page = one more line here.
        tabs: [
            { id: "home", label: "Home", art: "home" },
            { id: "connections", label: "Connections", art: "people" },
            { id: "website", label: "Website", art: "web" },
            { id: "look", label: "Look", art: "look" },
            { id: "data", label: "Data", art: "data" },
        ],
        tools: [
            {
                id: "row", tab: "home", label: "Connections row", hint: "Your order, with live status",
                group: "friendPins", toggle: "enabled", default: true,
                settings: [
                    { key: "live", type: "toggle", label: "Live updates", hint: "Status changes show up on their own", default: true },
                    { key: "showStatus", type: "toggle", label: "Show what friends are playing", default: true },
                    { key: "pinStyle", type: "select", label: "Pin button", hint: "Top right of someone when you hover", default: "icon", options: [{ value: "icon", label: "Icon" }, { value: "word", label: "Word" }] },
                    { key: "backupSeconds", type: "select", label: "Backup check", hint: "Catches anything live updates miss", default: 10, options: [5, 10, 15, 30, 60], unit: "s" },
                ],
                extra: "order",
            },
            { id: "search", tab: "home", label: "Connection search", hint: "Find anyone right from Home", group: "friendPins", toggle: "homeSearch", default: true, needs: "row" },
            { id: "card", tab: "home", label: "Game card", hint: "See a friend's game and join", group: "friendPins", toggle: "gameCard", default: true, needs: "row",
                settings: [{ key: "background", type: "toggle", label: "Keep track in the background", hint: "Right play times without a Roblox tab, while your browser is open", default: true }] },
            {
                id: "cards", tab: "website", label: "Live status on Connections", hint: "Who's on and what they play, updated live",
                group: "friendPins", toggle: "liveCards", default: true,
                settings: [{ key: "cardRings", type: "toggle", label: "Status circles around pictures", hint: "In your own colors (pick them in Look)", default: true }],
            },
            { id: "site", tab: "website", label: "Theme the whole website", hint: "Your theme colors Roblox too (pick one in Look)", group: "general", toggle: "site", default: true },
            { id: "pins", tab: "connections", label: "Pin buttons", hint: "A pin on each card (Roblox has its own search there)", group: "friendPins", toggle: "pinButtons", default: true },
        ],
    };

    root.RoblarxDefaults = () => {
        const out = { general: { theme: "auto", site: true } };
        for (const c of [...root.RoblarxSchema.statusColors, ...root.RoblarxSchema.customColors]) out.general[c.key] = c.default;
        for (const t of root.RoblarxSchema.tools) {
            const g = (out[t.group] = out[t.group] || {});
            if (t.toggle) g[t.toggle] = t.default;
            for (const s of t.settings || []) g[s.key] = s.default;
        }
        return out;
    };
})(typeof globalThis !== "undefined" ? globalThis : this);
