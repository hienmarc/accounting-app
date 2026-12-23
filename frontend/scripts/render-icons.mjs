// Run from frontend with Node and librsvg (rsvg-convert) to refresh the PNGs.
import { execFileSync } from "node:child_process";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Layers3 } from "lucide-react";

const mark = renderToStaticMarkup(
  createElement(Layers3, { size: 512, x: 156, y: 156, color: "white" }),
);

// The visible tile in macOS system icons spans 824 of the 1024 pixels.
for (const [name, margin] of [
  ["compta", 0],
  ["compta-mac", 100],
]) {
  const size = 824 + margin * 2;
  const svg = `<svg xmlns:xlink="http://www.w3.org/1999/xlink" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}">
    <defs>
      <path id="tile" d="M412 0 H530 Q682 0 752 72 T824 294 V530 Q824 682 752 752 T530 824 H294 Q142 824 72 752 T0 530 V294 Q0 142 72 72 T294 0 Z"/>
      <clipPath id="clip"><use xlink:href="#tile"/></clipPath>
      <linearGradient id="blue" x2=".38" y2="1">
        <stop stop-color="#64caff"/>
        <stop offset=".36" stop-color="#2483eb"/>
        <stop offset=".77" stop-color="#114cb8"/>
        <stop offset="1" stop-color="#082d8d"/>
      </linearGradient>
      <radialGradient id="glow" cx=".76" cy="1.04" r=".67">
        <stop stop-color="#80faff"/>
        <stop offset=".35" stop-color="#28bcff" stop-opacity=".78"/>
        <stop offset="1" stop-color="#008aff" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="sheen" x2=".3" y2="1">
        <stop stop-color="white" stop-opacity=".56"/>
        <stop offset=".64" stop-color="white" stop-opacity=".04"/>
        <stop offset="1" stop-color="#c9f9ff" stop-opacity=".22"/>
      </linearGradient>
      <linearGradient id="rim" x2=".34" y2="1">
        <stop stop-color="white"/>
        <stop offset=".36" stop-color="#acecff" stop-opacity=".44"/>
        <stop offset=".7" stop-color="#63baff" stop-opacity=".23"/>
        <stop offset="1" stop-color="#bdfaff" stop-opacity=".92"/>
      </linearGradient>
      <filter id="blur" x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="14"/>
      </filter>
    </defs>
    <g transform="translate(${margin} ${margin})">
      ${margin ? '<use xlink:href="#tile" fill="#001436" opacity=".23" transform="translate(0 12)" filter="url(#blur)"/>' : ""}
      <use xlink:href="#tile" fill="url(#blue)"/>
      <g clip-path="url(#clip)">
        <use xlink:href="#tile" fill="url(#glow)"/>
        <path d="M-20 532 C188 335 548 541 854 170 V-20 H-20Z" fill="url(#sheen)"/>
        <path d="M100 804 Q650 885 835 370 L880 870 H100Z" fill="#85f5ff" opacity=".16"/>
        <use xlink:href="#tile" fill="none" stroke="#00287e" stroke-width="35" opacity=".55" filter="url(#blur)"/>
        <use xlink:href="#tile" fill="none" stroke="url(#rim)" stroke-width="14"/>
        <use xlink:href="#tile" transform="translate(15 15) scale(.964)" fill="none" stroke="url(#rim)" stroke-width="12" filter="url(#blur)"/>
        <g transform="translate(0 10)" filter="url(#blur)" opacity=".45" style="color:#003579">${mark.replace('stroke="white"', 'stroke="currentColor"')}</g>
        ${mark}
      </g>
    </g>
  </svg>`;
  execFileSync(
    "rsvg-convert",
    ["-w", "1024", "-h", "1024", "-o", `electron/${name}.png`],
    { input: svg },
  );
}
