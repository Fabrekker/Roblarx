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
            { id: "card", tab: "home", label: "Game card", hint: "See a friend's game and join", group: "friendPins", toggle: "gameCard", default: true, needs: "row",
                settings: [{ key: "background", type: "toggle", label: "Keep track in the background", hint: "Right play times without a Roblox tab, while your browser is open", default: true }] },
            {
                id: "cards", tab: "website", label: "Live status on Connections", hint: "Who's on and what they play, updated live",
                group: "friendPins", toggle: "liveCards", default: true,
                settings: [{ key: "cardRings", type: "toggle", label: "Status circles around pictures", hint: "In your own colors (pick them in Look)", default: true },
                    { key: "cardBells", type: "toggle", label: "Notification bells", hint: "The bell on each card, to get notified about that person", default: true }],
            },
            { id: "ads", tab: "website", label: "Hide ads", hint: "The big banner on Home, sponsored games and other ad spots", group: "general", toggle: "noAds", default: true,
                settings: [{ key: "keepSponsored", type: "toggle", label: "Keep sponsored games", hint: "Small sponsored game tiles stay; the big banner and other ads still go", default: false }],
                info: ["Hides Roblox's ads: the big banner at the top of Home, the promo picture in the side menu, and sponsored games (marked \"Ad\" or \"Sponsored\") on Home and in search.", "Want the small sponsored game tiles back? Turn on \"Keep sponsored games\": the big ads still go.", "It only hides them on your screen. Nothing is sent to Roblox, Roblox's own code is left alone and nothing on your account changes. The games around a hidden one move up to fill the spot.", "Turn it off and they all come back right away."] },
            { id: "layout", tab: "website", label: "Home layout", hint: "Rearrange or hide Home sections: \"Customize layout\" on your Home", group: "general", toggle: "homeLayout", default: true,
                info: ["On your Home, click \"Customize layout\" next to Search connections. Drag a section by its handle, or use the arrows, and Hide what you don't want.", "Click Done and Home looks like Roblox again, just in your order. It's saved and used every time.", "Off = Roblox's own order, nothing hidden (your layout stays saved for next time)."] },
            { id: "site", tab: "website", label: "Theme the whole website", hint: "Your theme colors Roblox too (pick one in Look)", group: "general", toggle: "site", default: true },
            {
                id: "alerts", tab: "settings", label: "Notifications", hint: "When people you pick join a game or get on",
                info: ["How fast: live while a Roblox tab is open. Otherwise the people you picked are checked every 5 seconds.", "With the browser fully closed, notifications only keep coming if you turn on \"Keep running when Brave is closed\" (no login, more memory) or the Helper program (less memory, needs your login).", "Quiet by default: only what happens while you're on Roblox. \"Catch me up\" and \"Outside of Roblox\" are extra, if you want them."],
                group: "alerts", toggle: "enabled", default: true,
                settings: [
                    { key: "game", type: "toggle", label: "Joins a game", default: true },
                    { key: "online", type: "toggle", label: "Comes online", hint: "Off = only when they join a game", default: true },
                    { key: "page", type: "toggle", label: "While I'm on Roblox", hint: "A card at the top, only for what happens right then", default: true },
                    { key: "catchup", type: "toggle", label: "Catch me up", hint: "When you open Roblox: one card with who got on while you were away", default: false },
                    { key: "desktop", type: "toggle", label: "Outside of Roblox", hint: "Windows notifications when you're not on a Roblox page", default: false },
                ],
                extra: "alertPeople",
            },
            {
                id: "tray", tab: "settings", label: "Keep running when Brave is closed", hint: "Notifications keep coming, like Steam",
                info: ["Closing Brave's windows won't fully quit it: a small Brave icon stays in the tray by the clock and it keeps running quietly.", "Roblarx keeps checking the people you picked every 5 seconds, so notifications keep coming.", "It uses a little memory and almost no CPU.", "To fully quit: right-click the Brave icon in the tray > Exit, or turn this off.", "Also needed: in Brave, Settings > System > \"Continue running background apps when Brave is closed\".", "Want less memory? The Helper program (below) does the same with far less memory, but it needs your Roblox login."],
                group: "general", toggle: "tray", default: false, permission: "background",
            },
            {
                id: "helper", tab: "settings", label: "Helper program (optional)", hint: "Stats + notifications with the browser closed, using far less memory",
                info: ["What it does: a small Windows program (part of the Roblarx app) that keeps your stats and notifications going while the browser is closed, using far less memory than leaving the browser open. Your PC has to be on.",
                    "Your login: you paste your Roblox login into the Roblarx app yourself. It's 100% encrypted on your PC with Windows' own encryption, never saved as plain text, can only be opened by your Windows account on this PC, and is only ever sent to Roblox.",
                    "Being skeptical is smart: your login is the key to your account. Roblarx is open source, so anyone can read exactly what the helper does on its GitHub page. The honest part: no program can protect your login if your PC already has a virus.",
                    "It only looks things up (who's online, which game), never changes anything on your account. While the browser is open it stands by, so nothing doubles up. Turn it off in the Roblarx app any time and it forgets your login.",
                    "How to turn it on: open the Roblarx app (Roblarx.exe in the Roblarx folder in your user folder, or run InstallRoblarx again) and click \"Helper (optional)\". Don't have the app? Get InstallRoblarx from Roblarx's GitHub page: github.com/Fabrekker/Roblarx",
                    "Rather not give your login? Use \"Keep running when Brave is closed\" instead: no login needed, it just uses more memory."],
                status: "helper",
            },
            {
                id: "history", tab: "settings", label: "Activity history", hint: "Past sessions for stats (what friends played, how long)", group: "general",
                settings: [{ key: "historyDays", type: "select", label: "Keep it for", default: 30, options: [{ value: "0", label: "Off" }, { value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }] }],
                info: ["Where it's kept: on your PC only, inside your browser's own storage for Roblarx. It's never uploaded anywhere.", "The Helper program (if you use it) writes what it sees to a folder, %USERPROFILE%\\Roblarx\\helper, and Roblarx empties it each time it reads it in.", "Up to 20 sessions per friend. Off = only each friend's last session is kept (for the offline details)."],
            },
            { id: "pins", tab: "connections", label: "Pin buttons", hint: "A pin on each card (Roblox has its own search there)", group: "friendPins", toggle: "pinButtons", default: true },
        ],
    };

    root.RoblarxDefaults = () => {
        const out = { general: { theme: "auto", site: true, secondCopy: true } };
        for (const c of [...root.RoblarxSchema.statusColors, ...root.RoblarxSchema.customColors]) out.general[c.key] = c.default;
        for (const t of root.RoblarxSchema.tools) {
            const g = (out[t.group] = out[t.group] || {});
            if (t.toggle) g[t.toggle] = t.default;
            for (const s of t.settings || []) g[s.key] = s.default;
        }
        out.friendPins.searchBox = out.friendPins.searchBox ?? true; // retired switch (Connections page search); kept so saved settings never lose a key
        return out;
    };
})(typeof globalThis !== "undefined" ? globalThis : this);
