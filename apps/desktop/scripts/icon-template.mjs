/** Icon artwork (1024 × 1024 SVG): a rounded square with the edition's letter. */
export function iconSvg({ letter, from, to }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${from}"/>
      <stop offset="1" stop-color="${to}"/>
    </linearGradient>
  </defs>
  <rect x="64" y="64" width="896" height="896" rx="200" fill="url(#g)"/>
  <text x="512" y="520" text-anchor="middle" dominant-baseline="central"
        font-family="Segoe UI, Helvetica Neue, Arial, sans-serif" font-size="600" font-weight="700"
        fill="#ffffff">${letter}</text>
</svg>`;
}

export const EDITION_ICONS = {
  full: { letter: 'S', from: '#5b5fe6', to: '#3a3db8', out: 'icon' },
  uniqueizer: { letter: 'U', from: '#14a37f', to: '#0b7259', out: 'uniqueizer/icon' },
};
