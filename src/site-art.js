// Sample illustrations for the website builder. Every picture is a fixed SVG drawn here and coloured
// with the template's own palette, so a new website never looks empty before the owner adds photos.
// Nothing here comes from the owner or the AI: colours are checked hex values and the shapes are fixed.

const HEX = /^#[0-9a-fA-F]{6}$/;
const hex = (value, fallback) => (HEX.test(value) ? value : fallback);

/** Palette: bg (backdrop), surface (light shapes), accent, accent2, ink (outlines and dark details). */
function colors(p = {}) {
  return {
    bg: hex(p.bg, '#f4efe8'), surface: hex(p.surface, '#ffffff'), accent: hex(p.accent, '#e8701a'),
    accent2: hex(p.accent2, '#2f6f5e'), ink: hex(p.ink, '#1c1714'),
  };
}

const frame = (c, inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c.bg}"/><stop offset="1" stop-color="${c.accent}" stop-opacity=".28"/></linearGradient></defs><rect width="800" height="600" fill="url(#g)"/><circle cx="660" cy="110" r="150" fill="${c.accent2}" opacity=".16"/><circle cx="110" cy="520" r="170" fill="${c.accent}" opacity=".14"/>${inner}</svg>`;

const SCENES = {
  restaurant: [
    // Plated dish with steam
    c => `<ellipse cx="400" cy="380" rx="250" ry="70" fill="${c.ink}" opacity=".12"/><ellipse cx="400" cy="350" rx="240" ry="80" fill="${c.surface}"/><ellipse cx="400" cy="345" rx="170" ry="52" fill="${c.bg}"/><path d="M290 340q40-60 110-50 70-10 110 50-60 30-110 28-60 2-110-28z" fill="${c.accent}"/><circle cx="350" cy="320" r="16" fill="${c.accent2}"/><circle cx="440" cy="312" r="12" fill="${c.accent2}"/><circle cx="395" cy="300" r="10" fill="${c.surface}"/><path d="M340 230q-20-30 0-60M400 220q-20-30 0-60M460 230q-20-30 0-60" stroke="${c.ink}" stroke-width="8" fill="none" stroke-linecap="round" opacity=".35"/><rect x="120" y="260" width="12" height="150" rx="6" fill="${c.ink}" opacity=".6"/><rect x="668" y="260" width="12" height="150" rx="6" fill="${c.ink}" opacity=".6"/>`,
    // Burger
    c => `<ellipse cx="400" cy="470" rx="220" ry="34" fill="${c.ink}" opacity=".14"/><path d="M220 280q0-120 180-120t180 120z" fill="${c.accent}"/><circle cx="330" cy="215" r="6" fill="${c.surface}"/><circle cx="400" cy="195" r="6" fill="${c.surface}"/><circle cx="470" cy="215" r="6" fill="${c.surface}"/><path d="M205 300h390l-20 26q-175 22-350 0z" fill="${c.accent2}"/><rect x="215" y="325" width="370" height="46" rx="20" fill="${c.ink}"/><path d="M215 372h370l-12 20H227z" fill="${c.surface}" opacity=".9"/><path d="M225 395h350q0 70-175 70t-175-70z" fill="${c.accent}"/>`,
    // Coffee cup
    c => `<ellipse cx="400" cy="470" rx="230" ry="40" fill="${c.ink}" opacity=".12"/><ellipse cx="400" cy="450" rx="210" ry="36" fill="${c.surface}"/><path d="M270 250h260l-24 200H294z" fill="${c.surface}"/><path d="M530 290q90 0 70 80t-90 50" stroke="${c.surface}" stroke-width="26" fill="none"/><ellipse cx="400" cy="252" rx="130" ry="24" fill="${c.accent}"/><path d="M370 252q30-16 60 0-30 14-60 0z" fill="${c.surface}" opacity=".8"/><rect x="290" y="330" width="220" height="16" fill="${c.accent2}"/><path d="M360 200q-18-30 0-60M420 195q-18-30 0-60" stroke="${c.ink}" stroke-width="8" fill="none" stroke-linecap="round" opacity=".3"/>`,
    // Pizza slice board
    c => `<circle cx="400" cy="320" r="210" fill="${c.ink}" opacity=".12"/><circle cx="400" cy="310" r="200" fill="${c.accent}"/><circle cx="400" cy="310" r="172" fill="${c.surface}"/><circle cx="400" cy="310" r="160" fill="${c.accent}" opacity=".85"/><g fill="${c.accent2}"><circle cx="340" cy="250" r="22"/><circle cx="460" cy="270" r="22"/><circle cx="380" cy="370" r="22"/><circle cx="470" cy="370" r="18"/><circle cx="320" cy="330" r="16"/></g><path d="M400 310L560 250M400 310L400 150M400 310L260 400" stroke="${c.surface}" stroke-width="6"/>`,
    // Noodle bowl with chopsticks
    c => `<ellipse cx="400" cy="470" rx="220" ry="32" fill="${c.ink}" opacity=".14"/><path d="M200 300h400q-20 170-200 170T200 300z" fill="${c.accent}"/><ellipse cx="400" cy="300" rx="200" ry="40" fill="${c.surface}"/><path d="M260 300q30-30 60 0t60 0 60 0 60 0 60 0" stroke="${c.accent2}" stroke-width="10" fill="none"/><circle cx="470" cy="290" r="22" fill="${c.surface}" stroke="${c.accent}" stroke-width="8"/><rect x="430" y="120" width="12" height="220" rx="6" transform="rotate(25 436 230)" fill="${c.ink}"/><rect x="470" y="120" width="12" height="220" rx="6" transform="rotate(32 476 230)" fill="${c.ink}"/>`,
    // Table setting with lamp
    c => `<rect x="120" y="380" width="560" height="26" rx="10" fill="${c.ink}"/><rect x="170" y="406" width="18" height="120" fill="${c.ink}"/><rect x="612" y="406" width="18" height="120" fill="${c.ink}"/><ellipse cx="400" cy="372" rx="110" ry="18" fill="${c.surface}"/><ellipse cx="400" cy="368" rx="70" ry="10" fill="${c.accent}"/><path d="M560 380v-90h30v90" fill="${c.accent2}"/><path d="M240 380l-20-110h60l-20 110z" fill="${c.surface}" opacity=".9"/><path d="M400 60v80" stroke="${c.ink}" stroke-width="6"/><path d="M340 200q60-90 120 0z" fill="${c.accent}"/><ellipse cx="400" cy="230" rx="160" ry="40" fill="${c.accent}" opacity=".18"/>`,
  ],
  clinic: [
    // Stethoscope
    c => `<circle cx="400" cy="300" r="200" fill="${c.surface}" opacity=".7"/><path d="M300 140v120q0 90 100 90t100-90V140" stroke="${c.ink}" stroke-width="18" fill="none" stroke-linecap="round"/><circle cx="300" cy="140" r="16" fill="${c.accent}"/><circle cx="500" cy="140" r="16" fill="${c.accent}"/><path d="M400 350v60q0 70 90 70t90-70v-40" stroke="${c.ink}" stroke-width="18" fill="none" stroke-linecap="round"/><circle cx="580" cy="360" r="46" fill="${c.accent}"/><circle cx="580" cy="360" r="24" fill="${c.surface}"/>`,
    // Medical cross badge with pulse line
    c => `<rect x="250" y="130" width="300" height="300" rx="70" fill="${c.surface}"/><path d="M360 190h80v80h80v80h-80v80h-80v-80h-80v-80h80z" fill="${c.accent}"/><path d="M90 470h170l30-60 40 110 40-150 30 100h300" stroke="${c.accent2}" stroke-width="12" fill="none" stroke-linejoin="round" stroke-linecap="round"/>`,
    // Tooth
    c => `<circle cx="400" cy="300" r="210" fill="${c.surface}" opacity=".55"/><path d="M290 190q50-50 110-10 60-40 110 10 40 50 10 140-20 60-30 130-6 30-30 10l-30-90q-20-30-40 0l-30 90q-24 20-30-10-10-70-30-130-30-90 10-140z" fill="${c.surface}" stroke="${c.accent}" stroke-width="12"/><path d="M560 170l12 26 28 4-20 20 5 28-25-13-25 13 5-28-20-20 28-4z" fill="${c.accent2}"/>`,
    // Pills and bottle
    c => `<rect x="420" y="170" width="170" height="270" rx="30" fill="${c.surface}"/><rect x="410" y="140" width="190" height="56" rx="16" fill="${c.accent}"/><rect x="450" y="260" width="110" height="90" rx="12" fill="${c.accent2}" opacity=".85"/><path d="M490 285h30v20h20v30h-20v20h-30v-20h-20v-30h20z" fill="${c.surface}"/><g transform="rotate(-30 280 360)"><rect x="190" y="320" width="180" height="76" rx="38" fill="${c.surface}"/><path d="M280 320h52a38 38 0 0 1 0 76h-52z" fill="${c.accent}"/></g><circle cx="250" cy="470" r="34" fill="${c.accent2}"/>`,
    // Doctor clipboard
    c => `<rect x="270" y="110" width="260" height="360" rx="26" fill="${c.ink}"/><rect x="290" y="150" width="220" height="300" rx="12" fill="${c.surface}"/><rect x="350" y="96" width="100" height="40" rx="12" fill="${c.accent}"/><g stroke="${c.accent2}" stroke-width="12" stroke-linecap="round"><path d="M320 210h150M320 260h120M320 310h150M320 360h90"/></g><circle cx="470" cy="400" r="30" fill="${c.accent}"/><path d="M455 400l12 12 20-24" stroke="${c.surface}" stroke-width="8" fill="none" stroke-linecap="round"/>`,
    // Clinic building
    c => `<rect x="190" y="200" width="420" height="280" rx="16" fill="${c.surface}"/><rect x="190" y="180" width="420" height="40" rx="12" fill="${c.accent2}"/><rect x="350" y="80" width="100" height="100" rx="20" fill="${c.accent}"/><path d="M385 100h30v25h25v30h-25v25h-30v-25h-25v-30h25z" fill="${c.surface}"/><g fill="${c.accent2}" opacity=".5"><rect x="230" y="250" width="70" height="60" rx="8"/><rect x="500" y="250" width="70" height="60" rx="8"/><rect x="230" y="340" width="70" height="60" rx="8"/><rect x="500" y="340" width="70" height="60" rx="8"/></g><rect x="350" y="340" width="100" height="140" rx="10" fill="${c.ink}"/>`,
  ],
  salon: [
    // Scissors and comb
    c => `<circle cx="400" cy="300" r="210" fill="${c.surface}" opacity=".55"/><g stroke="${c.ink}" stroke-width="16" fill="none"><circle cx="320" cy="420" r="44"/><circle cx="440" cy="440" r="44"/></g><path d="M345 385L520 140M415 405L480 140" stroke="${c.accent}" stroke-width="18" stroke-linecap="round"/><rect x="500" y="200" width="60" height="260" rx="14" fill="${c.accent2}"/><g stroke="${c.surface}" stroke-width="6"><path d="M500 230h-30M500 260h-30M500 290h-30M500 320h-30M500 350h-30M500 380h-30M500 410h-30"/></g>`,
    // Mirror and chair
    c => `<ellipse cx="400" cy="230" rx="130" ry="160" fill="${c.accent}" opacity=".9"/><ellipse cx="400" cy="230" rx="105" ry="135" fill="${c.surface}"/><path d="M330 160q30-40 70-30" stroke="${c.accent2}" stroke-width="10" fill="none" stroke-linecap="round" opacity=".6"/><rect x="300" y="400" width="200" height="40" rx="18" fill="${c.ink}"/><rect x="320" y="330" width="160" height="80" rx="30" fill="${c.accent2}"/><rect x="390" y="440" width="20" height="60" fill="${c.ink}"/><ellipse cx="400" cy="510" rx="80" ry="14" fill="${c.ink}"/>`,
    // Nail polish
    c => `<rect x="300" y="250" width="200" height="230" rx="50" fill="${c.accent}"/><rect x="330" y="280" width="40" height="150" rx="20" fill="${c.surface}" opacity=".45"/><rect x="360" y="130" width="80" height="130" rx="14" fill="${c.ink}"/><path d="M160 430q20-60 70-40-10 60-70 40zM600 200q60-10 60 50-60 10-60-50z" fill="${c.accent2}"/><circle cx="620" cy="420" r="20" fill="${c.accent}"/><circle cx="180" cy="200" r="14" fill="${c.accent}"/>`,
    // Hair dryer
    c => `<path d="M220 200h260a110 110 0 0 1 0 220H220z" fill="${c.accent}"/><circle cx="480" cy="310" r="70" fill="${c.surface}"/><circle cx="480" cy="310" r="40" fill="${c.accent2}"/><rect x="170" y="230" width="60" height="160" rx="14" fill="${c.ink}"/><path d="M320 420l-30 120h70l20-120z" fill="${c.ink}"/><path d="M120 250h-40M120 310h-60M120 370h-40" stroke="${c.accent2}" stroke-width="10" stroke-linecap="round"/>`,
    // Lipstick and compact
    c => `<rect x="250" y="300" width="110" height="180" rx="14" fill="${c.ink}"/><rect x="262" y="240" width="86" height="70" rx="8" fill="${c.surface}"/><path d="M270 240v-60q20-60 70-80v140z" fill="${c.accent}"/><circle cx="530" cy="360" r="120" fill="${c.accent2}"/><circle cx="530" cy="360" r="90" fill="${c.surface}"/><circle cx="530" cy="360" r="66" fill="${c.accent}" opacity=".55"/>`,
    // Spa stones and leaf
    c => `<ellipse cx="400" cy="470" rx="220" ry="30" fill="${c.ink}" opacity=".12"/><ellipse cx="400" cy="440" rx="190" ry="44" fill="${c.ink}"/><ellipse cx="400" cy="370" rx="150" ry="40" fill="${c.accent2}"/><ellipse cx="400" cy="306" rx="110" ry="34" fill="${c.ink}" opacity=".85"/><ellipse cx="400" cy="250" rx="70" ry="26" fill="${c.accent2}" opacity=".9"/><path d="M420 230q60-150 200-140-10 150-200 140z" fill="${c.accent}"/><path d="M430 222q70-60 150-110" stroke="${c.surface}" stroke-width="6" fill="none"/>`,
  ],
  hotel: [
    // Bed
    c => `<rect x="140" y="200" width="70" height="300" rx="14" fill="${c.ink}"/><rect x="150" y="330" width="520" height="110" rx="20" fill="${c.surface}"/><rect x="150" y="410" width="520" height="40" rx="10" fill="${c.accent2}"/><rect x="230" y="290" width="150" height="60" rx="26" fill="${c.surface}" stroke="${c.accent}" stroke-width="6"/><path d="M380 330h290v40H380z" fill="${c.accent}"/><rect x="640" y="440" width="20" height="60" fill="${c.ink}"/><rect x="220" y="440" width="20" height="60" fill="${c.ink}"/><circle cx="620" cy="160" r="40" fill="${c.accent}" opacity=".8"/>`,
    // Pool and sun
    c => `<circle cx="600" cy="150" r="70" fill="${c.accent}"/><rect x="100" y="330" width="600" height="190" rx="30" fill="${c.accent2}"/><path d="M130 390q40-20 80 0t80 0 80 0 80 0 80 0 80 0 80 0M130 450q40-20 80 0t80 0 80 0 80 0 80 0 80 0 80 0" stroke="${c.surface}" stroke-width="8" fill="none" opacity=".7"/><path d="M200 330v-120M260 330v-120M200 240h60M200 280h60" stroke="${c.ink}" stroke-width="10"/><path d="M420 320l120-60h40l-110 60z" fill="${c.surface}"/>`,
    // Key card and bell
    c => `<rect x="170" y="180" width="300" height="190" rx="22" fill="${c.ink}" transform="rotate(-10 320 275)"/><rect x="200" y="230" width="120" height="20" rx="8" fill="${c.accent}" transform="rotate(-10 320 275)"/><circle cx="400" cy="300" r="14" fill="${c.surface}"/><path d="M440 450a120 120 0 0 1 240 0z" fill="${c.accent}"/><rect x="420" y="450" width="280" height="22" rx="10" fill="${c.ink}"/><circle cx="560" cy="320" r="14" fill="${c.ink}"/>`,
    // Building facade
    c => `<rect x="230" y="110" width="340" height="390" rx="12" fill="${c.surface}"/><rect x="230" y="110" width="340" height="50" rx="12" fill="${c.ink}"/><rect x="330" y="122" width="140" height="26" rx="6" fill="${c.accent}"/><g fill="${c.accent2}" opacity=".55">${[0, 1, 2, 3].map(r => [0, 1, 2].map(k => `<rect x="${268 + k * 98}" y="${185 + r * 64}" width="70" height="42" rx="6"/>`).join('')).join('')}</g><rect x="355" y="430" width="90" height="70" rx="8" fill="${c.ink}"/><path d="M330 430h140l-20-24H350z" fill="${c.accent}"/>`,
    // Room service tray
    c => `<ellipse cx="400" cy="440" rx="250" ry="36" fill="${c.ink}"/><path d="M220 420a180 170 0 0 1 360 0z" fill="${c.accent}"/><path d="M270 380q20-90 110-120" stroke="${c.surface}" stroke-width="12" fill="none" stroke-linecap="round" opacity=".6"/><circle cx="400" cy="240" r="20" fill="${c.ink}"/><rect x="120" y="470" width="560" height="14" rx="7" fill="${c.accent2}"/>`,
    // Palm and beach
    c => `<circle cx="590" cy="170" r="60" fill="${c.accent}"/><path d="M0 430q200-60 400 0t400 0v170H0z" fill="${c.accent2}"/><path d="M0 470q200-50 400 0t400 0v130H0z" fill="${c.surface}" opacity=".85"/><path d="M300 470q-10-150 40-260" stroke="${c.ink}" stroke-width="18" fill="none" stroke-linecap="round"/><path d="M340 210q-90-40-170 20 90-10 170-20zM340 210q60-80 160-60-80 30-160 60zM340 210q-30-90 10-150 20 80-10 150zM340 210q90 0 140 80-80-50-140-80z" fill="${c.accent}"/>`,
  ],
};

export const ART_CATEGORIES = Object.keys(SCENES);
export const ART_PER_CATEGORY = 6;

/** SVG markup for one sample picture of a category, coloured with the palette. */
export function sampleArt(category, index, palette) {
  const scenes = SCENES[category] || SCENES.restaurant;
  const c = colors(palette);
  const n = ((Number(index) % scenes.length) + scenes.length) % scenes.length;
  return frame(c, scenes[n](c));
}

/** Same picture as a data: URI for an <img> (allowed by the website CSP). */
export function sampleArtUri(category, index, palette) {
  return 'data:image/svg+xml;base64,' + Buffer.from(sampleArt(category, index, palette)).toString('base64');
}
