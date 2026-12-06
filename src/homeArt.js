// The drawing above the greeting on a signed-in Home (owner, 2026-12-06): a
// sorting belt, three boxes, a person with a scanner. Drawn here, in the app's
// own brown and gold, with no company's name, mark or livery on anything.
//
// It is decoration: the greeting under it says everything it says, so screen
// readers skip it. Every colour is a --ha-* token set by .home-art in
// index.html, where the day theme re-declares them; nothing here is a hex.

const ROLLERS = [12, 40, 68, 96, 124, 152, 180];

export function homeArtMarkup() {
  const rollers = ROLLERS.map((x) => `<circle cx="${x}" cy="84.5" r="3.4"/>`).join('');
  return `<svg class="home-art" viewBox="0 0 300 118" aria-hidden="true" focusable="false">
    <rect width="300" height="86" fill="var(--ha-wall)"/>
    <rect x="20" y="18" width="74" height="68" rx="5" fill="var(--ha-door)"/>
    <path d="M20 32h74M20 46h74M20 60h74M20 74h74" stroke="var(--ha-wall)" stroke-width="2.5"/>
    <path d="M176 0v14" stroke="var(--ha-lamp)" stroke-width="2"/>
    <path d="M164 22a12 9 0 0 1 24 0z" fill="var(--ha-lamp)"/>
    <path d="M166 22l-22 64h64l-22-64z" fill="var(--ha-glow)" opacity=".13"/>
    <rect y="86" width="300" height="32" fill="var(--ha-floor)"/>
    <rect x="-6" y="78" width="214" height="13" rx="6.5" fill="var(--ha-belt)"/>
    <g fill="var(--ha-roller)">${rollers}</g>
    <path d="M34 91v20M150 91v20M196 91v20" stroke="var(--ha-belt)" stroke-width="5" stroke-linecap="round"/>
    <rect x="22" y="52" width="34" height="26" rx="3" fill="var(--ha-box-b)"/>
    <path d="M39 52v26" stroke="var(--ha-tape)" stroke-width="2.2"/>
    <rect x="70" y="42" width="44" height="36" rx="3" fill="var(--ha-box-a)"/>
    <path d="M70 55h44" stroke="var(--ha-tape)" stroke-width="2.2"/>
    <rect x="78" y="61" width="16" height="10" rx="1.5" fill="var(--ha-label)"/>
    <path d="M81 64.5h10M81 67.5h6" stroke="var(--ha-tape)" stroke-width="1.2" stroke-linecap="round"/>
    <rect x="134" y="56" width="30" height="22" rx="3" fill="var(--ha-box-c)"/>
    <path d="M149 56v22" stroke="var(--ha-tape)" stroke-width="2.2"/>
    <rect x="152" y="62" width="9" height="7" rx="1.2" fill="var(--ha-label)"/>
    <path d="M207 63l-44 2v5z" fill="var(--ha-glow)" opacity=".55"/>
    <rect x="228" y="88" width="9" height="24" rx="4" fill="var(--ha-dark)"/>
    <rect x="241" y="88" width="9" height="24" rx="4" fill="var(--ha-dark)"/>
    <rect x="224" y="50" width="30" height="42" rx="9" fill="var(--ha-body)"/>
    <path d="M231 50v42M247 50v42M224 76h30" stroke="var(--ha-vest)" stroke-width="3.2"/>
    <path d="M228 58l-16 7" stroke="var(--ha-body)" stroke-width="7" stroke-linecap="round"/>
    <circle cx="211" cy="65" r="4.2" fill="var(--ha-skin)"/>
    <rect x="203" y="60" width="9" height="6" rx="2" fill="var(--ha-dark)"/>
    <circle cx="239" cy="36" r="10.5" fill="var(--ha-skin)"/>
    <path d="M228.5 34a10.5 10.5 0 0 1 21 0z" fill="var(--ha-vest)"/>
    <rect x="222" y="32" width="12" height="3" rx="1.5" fill="var(--ha-vest)"/>
    <rect x="268" y="84" width="28" height="22" rx="3" fill="var(--ha-box-b)"/>
    <rect x="272" y="66" width="22" height="18" rx="3" fill="var(--ha-box-a)"/>
    <path d="M282 84v22M283 66v18" stroke="var(--ha-tape)" stroke-width="2"/>
  </svg>`;
}
