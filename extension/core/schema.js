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
            { id: "settings", label: "Settings", art: "gear" },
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
            { id: "layout", tab: "home", label: "Home layout", hint: "Rearrange or hide Home sections: \"Customize layout\" on your Home", group: "general", toggle: "homeLayout", default: true,
                settings: [{ key: "layoutButton", type: "toggle", label: "Customize layout button", hint: "Off = the button is hidden, your layout stays", default: true },
                    { key: "resetLayout", type: "action", label: "Reset Home layout", hint: "Roblox's own order again, nothing hidden", button: "Reset", done: "Reset ✓", store: { "layout:home": { order: [], hidden: [] } } }],
                info: ["How: click \"Customize layout\" next to Search connections on Home. Drag a section by its handle or use the arrows, Hide what you don't want, then Done.","Saved: Home opens your way every time.","Reset: \"Reset Home layout\" brings back Roblox's order."] },
            { id: "card", tab: "home", label: "Game card", hint: "See a friend's game and join", group: "friendPins", toggle: "gameCard", default: true, needs: "row",
                settings: [{ key: "background", type: "toggle", label: "Play times in the background", hint: "Right play times without a Roblox tab, while your browser is open", default: true }] },
            {
                id: "cards", tab: "website", label: "Live status on Connections", hint: "Who's on and what they play, updated live",
                group: "friendPins", toggle: "liveCards", default: true,
                settings: [{ key: "cardRings", type: "toggle", label: "Status circles around pictures", hint: "In your own colors (pick them in Look)", default: true }],
            },
            { id: "ads", tab: "website", label: "Hide ads", hint: "The big banner on Home, sponsored games and other ad spots", group: "general", toggle: "noAds", default: true,
                settings: [{ key: "keepSponsored", type: "toggle", label: "Keep sponsored games", hint: "Small sponsored game tiles stay; the big banner and other ads still go", default: false }],
                info: ["Hides: the Home banner, the side-menu promo and sponsored games (\"Ad\" / \"Sponsored\") on Home and in search.","Keep the small ones: turn on \"Keep sponsored games\".","Safe: it only hides them on your screen. Nothing is sent to Roblox."] },
            { id: "activity", tab: "website", label: "Activity log", hint: "What your friends have been playing, and how long it's kept", group: "general", toggle: "activityLog", default: true, extra: "activity",
                settings: [{ own: true, key: "keepDays", type: "number", label: "Delete stats after", unit: "days", hint: "0 = indefinite (never deleted)", default: 3, min: 0, max: 3650 },
                    { own: true, key: "afkers", type: "toggle", label: "Show AFKers", hint: "Who's AFK, under the activity log", default: true }], // own: the page draws this one itself, next to the list
                info: ["What: friends' past play sessions (for stats and offline details) and the Activity log. The helper follows the same number.", "Not touched: your settings, pins, colors and layout are never deleted by this.", "0 = indefinite: kept until you change this (browsers still limit how much an extension can store, so there is a very high safety cap).", "Kept: on your PC only, in your browser's storage. Never uploaded."] },
            { id: "joinPop", tab: "website", label: "Joining pop-up", hint: "Shows while Roblox loads after you click Join", group: "general", toggle: "joinPop", default: true },
            { id: "site", tab: "website", label: "Theme the whole website", hint: "Your theme colors Roblox too (pick one in Look)", group: "general", toggle: "site", default: true },
            {
                id: "alerts", tab: "settings", label: "Notifications", hint: "When friends you pick get on or join a game",
                info: ["Speed: live while a Roblox tab is open, otherwise about every 5 seconds.","Browser closed: turn on \"Keep running when your browser is closed\" or use the Helper (read more about it in Settings, 100% encrypted).","Windows notifications: on by default, also while you're on Roblox (the helper sends them when the browser is closed). \"Catch me up\" is an extra."],
                group: "alerts", toggle: "enabled", default: true,
                settings: [
                    { key: "game", type: "toggle", label: "Joins a game", default: true },
                    { key: "online", type: "toggle", label: "Comes online", hint: "Off = only when they join a game", default: true },
                    { key: "subplaces", type: "toggle", label: "Switches sub-places", hint: "Moves to another part of their game, like a boss arena (never AFK worlds)", default: false },
                    { key: "page", type: "toggle", label: "While I'm on Roblox", hint: "A card at the top, only for what happens right then", default: true },
                    { key: "catchup", type: "toggle", label: "Catch me up", hint: "When you open Roblox: one card with who got on while you were away", default: false },
                    { key: "windows", type: "toggle", label: "Windows notifications", hint: "A Windows popup too, even while you're on Roblox", default: true },
                ],
                extra: "alertPeople",
            },
            {
                id: "tray", tab: "settings", label: "Keep running when your browser is closed", hint: "Notifications keep coming, like Steam",
                info: ["What: closing your browser's windows leaves it running quietly in the system tray, so notifications keep coming.","Cost: a little memory, almost no CPU. Quit fully: right-click your browser's icon in the system tray > Exit.","Also needed: your browser's Settings > System > \"Continue running background apps\".","Less memory: use the Helper instead (needs your login). Read more about it in Settings, 100% encrypted."],
                group: "general", toggle: "tray", default: false, permission: "background",
            },
            {
                id: "notes", tab: "settings", label: "Patch notes", hint: "What's new in Roblarx", group: "general", extra: "notes",
            },
            {
                id: "helper", tab: "settings", label: "Helper program (optional)", hint: "Stats + notifications with the browser closed, using far less memory",
                info: ["What: a small Windows program (in the Roblarx app) that keeps stats and notifications going with the browser closed, using far less memory.","Your login: you paste it into the app. 100% encrypted with Windows' own encryption and only ever sent to Roblox.","Skeptical? Fair. It's open source, so anyone can read it. No program can protect a login on a PC that already has a virus.","Safe: it only looks things up and never changes your account.","Turn it on: if you downloaded Roblarx.exe, open it and click \"Helper (optional)\" at the bottom. Don't have it yet? Get it at github.com/Fabrekker/Roblarx","Don't wanna login? Use \"Keep running when your browser is closed\" instead. It's the same thing, it just takes more memory, but it's less risky."],
                status: "helper",
            },
            { id: "pins", tab: "connections", label: "Pin buttons", hint: "On Home and your Connections page", group: "friendPins", toggle: "pinButtons", default: true },
            { id: "bells", tab: "connections", label: "Bell buttons", hint: "On Home and your Connections page", group: "friendPins", toggle: "cardBells", default: true },
        ],
    };

    root.RoblarxDefaults = () => {
        const out = { general: { theme: "auto", site: true, secondCopy: true } };
        for (const c of [...root.RoblarxSchema.statusColors, ...root.RoblarxSchema.customColors]) out.general[c.key] = c.default;
        for (const t of root.RoblarxSchema.tools) {
            const g = (out[t.group] = out[t.group] || {});
            if (t.toggle) g[t.toggle] = t.default;
            for (const s of t.settings || []) if (s.type !== "action") g[s.key] = s.default;
        }
        out.alerts.desktop = out.alerts.desktop ?? false; // retired switch ("Outside of Roblox"), replaced by "Windows notifications"
        out.friendPins.searchBox = out.friendPins.searchBox ?? true; // retired switch (Connections page search); kept so saved settings never lose a key
        return out;
    };
})(typeof globalThis !== "undefined" ? globalThis : this);
