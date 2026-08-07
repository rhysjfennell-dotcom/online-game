import { FIGHTERS } from "./game/data";
import type { FighterId } from "./game/types";

function svgData(svg: string): string {
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

const figure: Record<FighterId, string> = {
  jett: `
    <path d="M81 57 62 77l-4 46 17 43 25-2 17-49-10-44Z" fill="#153c56" stroke="#071018" stroke-width="7"/>
    <path d="M70 70q20-20 42 4l-6 35-38 1Z" fill="#4eeaff" stroke="#071018" stroke-width="7"/>
    <path d="M76 84h31l-7 15H72Z" fill="#f4f7ff"/><path d="m103 59 20-13 3 24-18 7Z" fill="#ff7a3d" stroke="#071018" stroke-width="6"/>
    <path d="m67 116-27 35 15 12 28-30M108 116l28 22-11 17-28-22" fill="none" stroke="#4eeaff" stroke-width="14" stroke-linecap="round"/>
    <path d="m78 160-11 55 20 4 11-49m9-7 22 49 19-9-25-55" fill="none" stroke="#153c56" stroke-width="18" stroke-linecap="round"/>
    <path d="M55 211h37v15H52q-8-7 3-15Zm69-9 33 16-7 14-37-18Z" fill="#ff7a3d" stroke="#071018" stroke-width="6"/>
    <circle cx="42" cy="153" r="17" fill="#ff7a3d" stroke="#071018" stroke-width="6"/><path d="m35 153 8-9 7 9-8 9Z" fill="#fff"/>
  `,
  rook: `
    <path d="M61 64q30-30 60 0l13 66-21 54H62l-23-53Z" fill="#5a2a20" stroke="#160c09" stroke-width="8"/>
    <path d="M68 56h49l8 48-65 2Z" fill="#ff7747" stroke="#160c09" stroke-width="8"/><path d="M76 75h35v13H76Z" fill="#ffd25b"/><circle cx="105" cy="81" r="4" fill="#fff"/>
    <path d="m51 99-29 24 5 53 27-7 8-46m61-24 31 25-7 52-27-8-8-44" fill="#7d3828" stroke="#160c09" stroke-width="9"/>
    <path d="M18 163h43v36H18Zm108 0h43v36h-43Z" fill="#ff7747" stroke="#160c09" stroke-width="8"/>
    <path d="m72 176-11 45m50-45 12 45" stroke="#5a2a20" stroke-width="25" stroke-linecap="round"/>
    <path d="M43 210h45v20H37Zm53 0h49l7 20H96Z" fill="#ffd25b" stroke="#160c09" stroke-width="7"/>
    <path d="m44 105 14 21 7-31m72 11-16 20-5-31" fill="none" stroke="#ffd25b" stroke-width="7"/>
    <circle cx="92" cy="137" r="23" fill="#301612" stroke="#ff7747" stroke-width="7"/><path d="M92 121v32m-16-16h32" stroke="#ffd25b" stroke-width="5"/>
  `,
  nyx: `
    <path d="m88 47-24 22-11 56 14 73h55l13-75-17-57Z" fill="#2b1647" stroke="#0e0718" stroke-width="7"/>
    <path d="m69 68 14-34 12 25 17-29 10 43Z" fill="#b172ff" stroke="#0e0718" stroke-width="7"/>
    <path d="M74 68q18-15 39 0l-3 37H73Z" fill="#120a21" stroke="#0e0718" stroke-width="7"/><path d="m81 84 10 7 15-9" fill="none" stroke="#ff5dd8" stroke-width="6" stroke-linecap="round"/>
    <path d="m62 111-33 39m89-38 32 35" stroke="#b172ff" stroke-width="12" stroke-linecap="round"/><path d="m32 143-15 22 25-2Z" fill="#ff5dd8" stroke="#0e0718" stroke-width="6"/>
    <path d="m77 187-18 39m50-39 21 38" stroke="#2b1647" stroke-width="16" stroke-linecap="round"/><path d="M44 218h37l-5 13H39Zm69-2 34 6-1 13-40-7Z" fill="#b172ff" stroke="#0e0718" stroke-width="6"/>
    <path d="M56 120q36 22 70 0l11 85-44-18-46 20Z" fill="#4a2475" opacity=".85"/>
    <circle cx="151" cy="148" r="14" fill="#120a21" stroke="#ff5dd8" stroke-width="5"/><path d="m144 148 7-7 7 7-7 7Z" fill="#fff"/>
  `,
  kora: `
    <path d="M75 62q24-17 43 4l10 54-13 71H67l-11-73Z" fill="#203f5f" stroke="#091522" stroke-width="7"/>
    <path d="M70 64q22-25 49 1l-6 44H72Z" fill="#ffd25b" stroke="#091522" stroke-width="7"/><path d="M78 82h30l-4 15H78Z" fill="#203f5f"/><path d="m78 60-9-30m20 26-1-35m15 37 12-31" stroke="#5ba8ff" stroke-width="7" stroke-linecap="round"/>
    <path d="m61 112-25 42m86-41 20 39" stroke="#ffd25b" stroke-width="12" stroke-linecap="round"/><path d="m77 183-8 41m37-42 15 41" stroke="#203f5f" stroke-width="17" stroke-linecap="round"/><path d="M52 216h38l-4 15H47Zm51-1 39 7-3 14-42-9Z" fill="#5ba8ff" stroke="#091522" stroke-width="6"/>
    <path d="M148 39 131 213" stroke="#ffd25b" stroke-width="9" stroke-linecap="round"/><path d="m148 31-12 20 23 2Z" fill="#5ba8ff" stroke="#091522" stroke-width="5"/><path d="m128 207 15-12 8 23Z" fill="#5ba8ff"/>
    <path d="M44 151q48-38 96 2" fill="none" stroke="#5ba8ff" stroke-width="4" stroke-dasharray="5 8"/>
  `,
};

export function fighterPortrait(id: FighterId, variant = 0): string {
  const fighter = FIGHTERS[id];
  const flip = variant % 2 ? `transform="translate(190 0) scale(-1 1)"` : "";
  return svgData(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 190 250">
      <defs>
        <radialGradient id="g"><stop stop-color="${fighter.color}" stop-opacity=".32"/><stop offset="1" stop-color="${fighter.dark}" stop-opacity="0"/></radialGradient>
        <filter id="glow"><feGaussianBlur stdDeviation="8"/></filter>
      </defs>
      <ellipse cx="95" cy="129" rx="86" ry="111" fill="url(#g)"/>
      <ellipse cx="95" cy="228" rx="62" ry="10" fill="#000" opacity=".35" filter="url(#glow)"/>
      <g ${flip}>${figure[id]}</g>
    </svg>`);
}

export function logoMark(): string {
  return svgData(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M33 3 8 36h19l-5 25 34-39H36Z" fill="#4eeaff" stroke="#071018" stroke-width="6" stroke-linejoin="round"/><path d="M35 17 25 32h10l-3 14 16-20H38Z" fill="#ff7a3d"/></svg>`);
}
