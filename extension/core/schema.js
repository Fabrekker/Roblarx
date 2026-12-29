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
            { id: "layout", tab: "home", label: "Home layout", hint: "Rearrange or hide Home sections: \"Customize layout\" on your Home", group: "general", toggle: "homeLayout", default: true,
                settings: [{ key: "layoutButton", type: "toggle", label: "Customize layout button", hint: "Off = no button / Your layout stays", default: true },
                    { key: "resetLayout", type: "action", label: "Reset Home layout", hint: "Roblox's own order again, nothing hidden", button: "Reset", done: "Reset ✓", store: { "layout:home": { order: [], hidden: [] } } }],
                info: ["How: click \"Customize layout\" next to Search connections on Home. Drag a section by its handle or use the arrows, Hide what you don't want, then Done.","Saved: Home opens your way every time.","Reset: \"Reset Home layout\" brings back Roblox's order."] },
            { id: "serverPick", tab: "home", label: "Server search", hint: "Play and Join pick a server for you, a friend's first / Off = Roblox picks", group: "general", toggle: "serverPick", default: true,
                info: ["Best Ping: Roblox picks the server. Only Roblox knows your ping to one before you're in it, and it tries to find a low one. It also looks at other things, like your friends, so it's not guaranteed.","Most Players, Least Players and Random: a different server every click."],
                settings: [{ key: "serverPickBy", type: "select", label: "Look for", hint: "When no friend is in it / Best Ping = Roblox tries for a low one", default: "ping", options: [{ value: "ping", label: "Best Ping" }, { value: "most", label: "Most Players" }, { value: "least", label: "Least Players" }, { value: "random", label: "Random" }] },
                    { key: "serverPickAlone", type: "toggle", label: "Ignore friends", hint: "Always use your pick above / Off = friends first", default: false },
                    { key: "serverPickMain", type: "toggle", label: "Join the main game instead if a friend switches", hint: "Backup for when they're in a sub-place you can't join / Off = Roblox doesn't open", default: true }] },
            { id: "playHome", tab: "home", label: "My Playtime", hint: "Your playtime on Home / Off = hidden, it still counts", group: "general", toggle: "playtimeHome", default: true, extra: "playtime", also: "RoPro Transfer",
                settings: [{ key: "playtimeWhen", type: "toggle", label: "Date and Time", full: "My Playtime: Date and Time", hint: "When you last played, under each game", default: true },
                    { key: "playtimeTotal", type: "toggle", label: "All-Time Totals", full: "My Playtime: All-Time Totals", hint: "Recently Played shows your total time in each game / Off = that session only", default: false }],
                info: ["With RoPro: if its list has more hours than Roblarx, and they aren't transferred yet, this steps aside and keeps counting. It's back once you transfer them or RoPro is gone.", "Had Roblarx before? Then it keeps showing next to RoPro's, like it did."],
                transfer: ["Up to 24 games: that's all RoPro shows. Anything else can be typed in.", "Your RoPro hours stay where they are, this only copies them.", "After: it asks if you want to uninstall RoPro. Yes turns My Playtime on and opens RoPro's page in your browser: press Remove there. No changes nothing.", "Alts: RoPro only shows the account you're signed in to. Do it on the alt and pick your main under \"Add to\". Doing it again only adds new hours."] },
            { id: "recap", tab: "home", label: "Recap Moments", hint: "Your recap of every year: most played games and more", group: "general", extra: "recap",
                settings: [{ key: "recapButton", type: "toggle", label: "Recap button on Home", hint: "December 10 to January 1, every year / Off = only here", default: true }] },
            {
                id: "cards", tab: "home", label: "Live status on Connections", hint: "Who's on and what they play, updated live",
                group: "friendPins", toggle: "liveCards", default: true,
                settings: [{ key: "cardRings", type: "toggle", label: "Status circles around pictures", hint: "In your own colors (pick them in Look)", default: true }],
            },
            {
                id: "row", tab: "connections", label: "Connections row", hint: "Your order, with live status",
                group: "friendPins", toggle: "enabled", default: true,
                settings: [
                    { key: "live", type: "toggle", label: "Live updates", hint: "Status changes show up on their own", default: true },
                    { key: "showStatus", type: "toggle", label: "Show what friends are playing", default: true },
                    { key: "pinStyle", type: "select", label: "Pin button", hint: "Top right of someone when you hover", default: "icon", options: [{ value: "icon", label: "Icon" }, { value: "word", label: "Word" }] },
                    { key: "backupSeconds", type: "select", label: "Backup check", hint: "Catches anything live updates miss", default: 10, options: [5, 10, 15, 30, 60], unit: "s" },
                ],
                extra: "order",
            },
            { id: "search", tab: "connections", label: "Connection search", hint: "Find anyone right from Home", group: "friendPins", toggle: "homeSearch", default: true, needs: "row" },
            { id: "card", tab: "connections", label: "Game card", hint: "See a friend's game and join", group: "friendPins", toggle: "gameCard", default: true, needs: "row",
                settings: [{ key: "background", type: "toggle", label: "Keep running without a Roblox tab", hint: "Play times, the Activity log and notifications keep updating while your browser is open", default: true }] },
            { id: "pins", tab: "connections", label: "Pin buttons", hint: "On Home and your Connections page", group: "friendPins", toggle: "pinButtons", default: true },
            { id: "bells", tab: "connections", label: "Bell buttons", hint: "On Home and your Connections page", group: "friendPins", toggle: "cardBells", default: true },
            { id: "activity", tab: "connections", label: "Activity log", hint: "What your friends have been playing, and how long it's kept", group: "general", toggle: "activityLog", default: true, extra: "activity",
                settings: [{ own: true, key: "keepDays", type: "number", label: "Delete stats after", unit: "days", hint: "0 = no day limit", default: 3, min: 0, max: 3650 },
                    { own: true, key: "logShare", type: "number", label: "Log size", unit: "%", hint: "100% = 20,000 lines / 1% = 200", default: 100, min: 1, max: 100 },
                    { own: true, key: "afkers", type: "toggle", label: "Show AFKers", hint: "Who's AFK, under the activity log", default: true }], // own: the page draws this one itself, next to the list
                info: ["What it logs: when your friends come online, join or leave a game, go AFK or go offline.", "Why it fills up: each of those is one line, and browsers only give an extension so much space.", "When it's full: nothing breaks. The oldest lines go to make room, friends with a bell on go last.", "To fix it: raise Log size if it's under 100%. To save space, lower it or pick fewer days.", "Private: it stays on your PC, never uploaded. Your settings and pins are never deleted by this."] },
            { id: "robuxUsd", tab: "website", label: "Show Robux value in USD", hint: "Estimated at $0.01 per Robux. Not a cash-out quote.", group: "general", toggle: "robuxUsd", default: false },
            { id: "ads", tab: "website", label: "Hide ads", hint: "The big banner on Home, sponsored games and other ad spots", group: "general", toggle: "noAds", default: true,
                settings: [{ key: "keepSponsored", type: "toggle", label: "Keep sponsored games", hint: "Small sponsored game tiles stay; the big banner and other ads still go", default: false }],
                info: ["Hides: the Home banner, the side-menu promo and sponsored games (\"Ad\" / \"Sponsored\") on Home and in search.","Keep the small ones: turn on \"Keep sponsored games\".","Safe: it only hides them on your screen. Nothing is sent to Roblox."] },
            { id: "searchTop", tab: "website", label: "Top game in search", hint: "The best match for what you type. Enter opens its page, or join it right there", group: "general", toggle: "searchTop", default: true },
            { id: "joinPop", tab: "website", label: "Joining pop-up", hint: "Shows while Roblox loads after you click Join", group: "general", toggle: "joinPop", default: true },
            { id: "site", tab: "look", label: "Theme the whole website", hint: "Your theme colors Roblox too", group: "general", toggle: "site", default: true },
            {
                id: "alerts", tab: "settings", label: "Notifications", hint: "When friends you pick get on or join a game",
                info: ["Speed: live while a Roblox tab is open, otherwise about every 5 seconds.","Browser closed: turn on \"Keep running when your browser is closed\" in Settings to still get them.","Windows notifications: on by default, also while you're on Roblox. \"Catch me up\" is an extra."],
                group: "alerts", toggle: "enabled", default: true,
                settings: [
                    { key: "game", type: "toggle", label: "Joins a game", default: true },
                    { key: "online", type: "toggle", label: "Comes online", hint: "Off = only when they join a game", default: true },
                    { key: "subplaces", type: "toggle", label: "Sub-place notifications", hint: "When a friend moves to another part of their game, like a boss arena (never AFK worlds)", default: false },
                    { key: "page", type: "toggle", label: "While I'm on Roblox", hint: "A card at the top, only for what happens right then", default: true },
                    { key: "catchup", type: "toggle", label: "Catch me up", hint: "When you open Roblox: one card with who got on while you were away", default: false },
                    { key: "windows", type: "toggle", label: "Windows notifications", hint: "A Windows popup too, even while you're on Roblox", default: true },
                ],
                extra: "alertPeople",
            },
            {
                id: "tray", tab: "settings", label: "Keep running when your browser is closed", hint: "Notifications keep coming, like Steam",
                info: ["What: closing your browser's windows leaves it running quietly in the system tray, so notifications keep coming.","Cost: a little memory, almost no CPU. Quit fully: right-click your browser's icon in the system tray > Exit.","Why can't I turn it on? Your browser has to allow it first. Turn on \"Continue running background apps\" in its own Settings > System. Not there? Then your browser can't do this."],
                group: "general", toggle: "tray", default: false, permission: "background",
            },
            {
                id: "notes", tab: "settings", label: "Patch notes", hint: "What's new in Roblarx", group: "general", extra: "notes",
            },
            {
                id: "helper", tab: "settings", label: "Helper program (optional)", hint: "Stats + notifications with the browser closed, using far less memory",
                info: ["What: a small Windows program (in the Roblarx app) that keeps stats and notifications going with the browser closed, using far less memory.","Your cookie: it's the key to your account. You paste it into the app, it's 100% encrypted with Windows' own encryption and only ever sent to Roblox.","Skeptical? Fair. It's open source, so anyone can read it. No program can protect a cookie on a PC that already has a virus.","Safe: it only looks things up and never changes your account.","Turn it on: if you downloaded Roblarx.exe, open it and click \"Helper (optional)\" at the bottom. Don't have it yet? Get it at github.com/Fabrekker/Roblarx","If you don't want to, which is fair: turn on \"Keep running when your browser is closed\" above. Your browser needs \"Continue running background apps\" in its own settings for that. Uses more memory, but it's identical to the helper, so you don't necessarily need it. The helper is just meant for people who want stats to stay updated while using way less memory and are willing to do it."],
                status: "helper",
            },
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
