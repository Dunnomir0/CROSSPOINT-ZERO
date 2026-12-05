import { WeaponId } from '../core/types';

export type GearIconId = WeaponId | 'armor' | 'grenade' | 'defuse_kit';

const SVG_MAP: Record<string, string> = {
  pistol: `<svg viewBox="0 0 120 44" fill="currentColor"><path d="M26 11h54v10H54l-6 18H36l5-18H26z"/><rect x="80" y="13" width="12" height="4" rx="1"/><rect x="52" y="21" width="10" height="5" rx="1" fill="none" stroke="currentColor" stroke-width="2"/></svg>`,
  revolver: `<svg viewBox="0 0 120 44" fill="currentColor"><path d="M22 14h28l4-4h18v9H55l-7 17H36l6-15H22z"/><rect x="72" y="12" width="28" height="5" rx="1"/><circle cx="62" cy="15" r="5" opacity="0.7"/></svg>`,
  smg: `<svg viewBox="0 0 120 44" fill="currentColor"><path d="M16 14h62v9H52l-3 14H39l3-14H27l-5 12H13l4-12h-1z"/><rect x="78" y="16" width="22" height="4" rx="1"/><rect x="64" y="23" width="6" height="14" rx="1"/><rect x="40" y="9" width="14" height="4" rx="1"/></svg>`,
  shotgun: `<svg viewBox="0 0 120 44" fill="currentColor"><path d="M8 22l18-5h60v6H46l-10 9-12 2 3-7-19 2z"/><rect x="46" y="13" width="58" height="4" rx="1"/><rect x="56" y="21" width="20" height="5" rx="1"/></svg>`,
  assault_rifle: `<svg viewBox="0 0 120 44" fill="currentColor"><path d="M10 17l18-2h46v8H44l-4 13H30l4-13H22l-10 7z"/><rect x="74" y="16" width="32" height="3.5" rx="1"/><path d="M55 23h7l5 14h-8z"/><rect x="44" y="10" width="12" height="4" rx="1"/><rect x="88" y="12" width="3" height="4"/></svg>`,
  heavy_rifle: `<svg viewBox="0 0 120 44" fill="currentColor"><path d="M10 16h66v9H46l-4 13H32l4-13H12z"/><rect x="76" y="17" width="32" height="4" rx="1"/><rect x="54" y="25" width="14" height="11" rx="2"/><rect x="42" y="10" width="18" height="5" rx="1"/></svg>`,
  sniper_rifle: `<svg viewBox="0 0 120 44" fill="currentColor"><path d="M6 19l18-3h48v7H42l-4 12H29l4-12H14l-8 5z"/><rect x="72" y="17" width="42" height="3" rx="1"/><rect x="38" y="9" width="26" height="5" rx="2"/><rect x="48" y="23" width="8" height="7" rx="1"/></svg>`,
  knife: `<svg viewBox="0 0 120 44" fill="currentColor"><path d="M18 22h28v6H18z"/><path d="M46 18h48l-14 10H46z"/></svg>`,
  armor: `<svg viewBox="0 0 120 44" fill="currentColor"><path d="M42 6h10l4 5h8l4-5h10l6 10-5 5v17H41V21l-5-5z"/></svg>`,
  grenade: `<svg viewBox="0 0 120 44" fill="currentColor"><rect x="54" y="6" width="12" height="5" rx="1"/><path d="M66 8l8 3-2 4-6-2z"/><ellipse cx="60" cy="25" rx="13" ry="14"/></svg>`,
  defuse_kit: `<svg viewBox="0 0 120 44" fill="currentColor"><rect x="36" y="14" width="48" height="22" rx="4"/><path d="M50 14V9h20v5" fill="none" stroke="currentColor" stroke-width="3"/><path d="M56 20h8v10h-8zm-4 3h16v4H52z" fill="#0f172a"/></svg>`,
};

export function getGearSilhouetteSvg(id: GearIconId): string {
  return SVG_MAP[id] ?? SVG_MAP.assault_rifle;
}
