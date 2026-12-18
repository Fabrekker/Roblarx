// Roblarx sticker art (our own drawings): built like the Roblarx icon - white die-cut edge, black outline, flat fill,
// one shine line. Used in the popup only; on roblox.com Roblarx stays plain so it fits the page.
(function (root) {
    const sticker = (fill, body, detail, turn = -5) => `<svg viewBox="0 0 128 128" aria-hidden="true"><g transform="rotate(${turn} 64 64)" stroke-linejoin="round" stroke-linecap="round">`
        + `<g fill="#fff" stroke="#fff" stroke-width="30">${body}</g><g fill="#0b0d12" stroke="#0b0d12" stroke-width="17">${body}</g><g fill="${fill}" stroke="${fill}" stroke-width="3">${body}</g>${detail}</g></svg>`;
    const shine = d => `<path d="${d}" fill="none" stroke="#fff" stroke-width="5" opacity=".6"/>`;
    root.RoblarxArt = {
        home: sticker("#ff9a2e", '<path d="M26 62 L64 30 L102 62 V98 H26 Z"/>', '<path d="M54 98 V76 H74 V98 Z" fill="#0b0d12"/>' + shine("M37 64 L60 45")),
        people: sticker("#2fc46f", '<circle cx="50" cy="47" r="17"/><path d="M24 97 a26 24 0 0 1 52 0 Z"/><circle cx="88" cy="54" r="12"/><path d="M84 97 a22 20 0 0 1 22 0 Z"/>', '<path d="M79 97 V92 a28 26 0 0 0 -9 -18" fill="none" stroke="#0b0d12" stroke-width="6"/>' + shine("M40 45 a11 11 0 0 1 9 -9")),
        look: sticker("#ff5f93", '<path d="M62 27 C40 27 25 44 25 64 S42 101 61 101 C70 101 71 93 68 87 S69 75 77 75 H88 C98 75 103 69 103 60 C103 41 86 27 62 27 Z"/>', '<g fill="#fff"><circle cx="45" cy="62" r="7"/><circle cx="56" cy="45" r="7"/><circle cx="77" cy="48" r="7"/></g>'),
        web: sticker("#2ec4d9", '<rect x="22" y="30" width="84" height="68" rx="9"/>', '<path d="M22 50 H106" stroke="#0b0d12" stroke-width="7"/><circle cx="34" cy="40" r="4" fill="#0b0d12"/><circle cx="47" cy="40" r="4" fill="#0b0d12"/><circle cx="78" cy="76" r="11" fill="#2fe07a" stroke="#0b0d12" stroke-width="5"/>' + shine("M34 62 L54 62"), -4),
        gear: sticker("#9aa8c2", (() => { // a cog: 8 teeth around a ring
            let d = "M"; for (let i = 0; i < 16; i++) { const r = i % 2 ? 30 : 40, a = (i / 16) * Math.PI * 2 - Math.PI / 16; for (const k of [-1, 1]) { const b = a + k * Math.PI / 32; d += `${(64 + r * Math.cos(b)).toFixed(1)} ${(64 + r * Math.sin(b)).toFixed(1)} L`; } }
            return `<path d="${d.slice(0, -2)} Z"/>`; })(), '<circle cx="64" cy="64" r="12" fill="#0b0d12"/>' + shine("M46 50 a22 22 0 0 1 14 -10"), 8),
        data: sticker("#8a7bff", '<path d="M26 40 H54 L63 50 H102 V96 H26 Z"/>', '<path d="M64 60 V82 M54 74 L64 84 L74 74" fill="none" stroke="#fff" stroke-width="8"/>'),
    };
})(typeof globalThis !== "undefined" ? globalThis : this);
