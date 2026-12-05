export type SkinId =
  | 'standard'
  | 'tactical_camo'
  | 'carbon'
  | 'neon'
  | 'arctic'
  | 'red_gradient'
  | 'gold'
  | 'cyber_graffiti';

export interface SkinConfig {
  id: SkinId;
  name: string;
  previewColor: string;
  accentColor: string;
}

export const SKINS: SkinConfig[] = [
  { id: 'standard', name: 'Стандарт', previewColor: '#334155', accentColor: '#d97706' },
  { id: 'tactical_camo', name: 'Тактический камуфляж', previewColor: '#4d6b3c', accentColor: '#2e3d24' },
  { id: 'carbon', name: 'Карбон', previewColor: '#18181b', accentColor: '#52525b' },
  { id: 'neon', name: 'Неон', previewColor: '#0f172a', accentColor: '#06b6d4' },
  { id: 'arctic', name: 'Арктика', previewColor: '#e2e8f0', accentColor: '#38bdf8' },
  { id: 'red_gradient', name: 'Красный градиент', previewColor: '#b91c1c', accentColor: '#f97316' },
  { id: 'gold', name: 'Золото', previewColor: '#eab308', accentColor: '#fef08a' },
  { id: 'cyber_graffiti', name: 'Кибер-граффити', previewColor: '#7e22ce', accentColor: '#ec4899' },
];

export type CTSkinId = 'ct_swat' | 'ct_arctic' | 'ct_cyber';
export type TSkinId = 't_rebel' | 't_flame' | 't_raider';
export type CharacterSkinId = CTSkinId | TSkinId | 'zombie';

export interface CharacterSkinConfig {
  id: CTSkinId | TSkinId;
  team: 'blue' | 'red';
  name: string;
  desc: string;
  uniformHex: number;
  vestHex: number;
  accentHex: number;
  gloveHex: number;
  sleeveHex: number;
}

export const CT_SKINS: CharacterSkinConfig[] = [
  {
    id: 'ct_swat',
    team: 'blue',
    name: 'SWAT «Штурм»',
    desc: 'Тёмно-синяя форма, синий шлем с визором, голубые нашивки',
    uniformHex: 0x1e3a8a,
    vestHex: 0x1e293b,
    accentHex: 0x38bdf8,
    gloveHex: 0x1e293b,
    sleeveHex: 0x1e3a8a,
  },
  {
    id: 'ct_arctic',
    team: 'blue',
    name: 'Арктический спецназ',
    desc: 'Бело-голубая зимняя форма, синий бронежилет и шлем',
    uniformHex: 0xe2e8f0,
    vestHex: 0x2563eb,
    accentHex: 0x60a5fa,
    gloveHex: 0x1e3a8a,
    sleeveHex: 0xe2e8f0,
  },
  {
    id: 'ct_cyber',
    team: 'blue',
    name: 'Кибер-оперативник',
    desc: 'Чёрно-синяя броня, светящийся голубой визор, синие наплечники',
    uniformHex: 0x0f172a,
    vestHex: 0x1d4ed8,
    accentHex: 0x22d3ee,
    gloveHex: 0x0f172a,
    sleeveHex: 0x1d4ed8,
  },
];

export const T_SKINS: CharacterSkinConfig[] = [
  {
    id: 't_rebel',
    team: 'red',
    name: 'Повстанец',
    desc: 'Тёмная куртка, балаклава, широкая красная повязка и пояс',
    uniformHex: 0x4b3621,
    vestHex: 0x292524,
    accentHex: 0xdc2626,
    gloveHex: 0x27272a,
    sleeveHex: 0x4b3621,
  },
  {
    id: 't_flame',
    team: 'red',
    name: 'Огненный наёмник',
    desc: 'Бордово-красная куртка, тёмные штаны, маска черепа, красный капюшон',
    uniformHex: 0x991b1b,
    vestHex: 0x18181b,
    accentHex: 0xef4444,
    gloveHex: 0x18181b,
    sleeveHex: 0x991b1b,
  },
  {
    id: 't_raider',
    team: 'red',
    name: 'Пустынный рейдер',
    desc: 'Песочно-оранжевая куртка, ярко-красный шемаг, оранжевая разгрузка',
    uniformHex: 0xd97706,
    vestHex: 0xea580c,
    accentHex: 0xdc2626,
    gloveHex: 0x292524,
    sleeveHex: 0xd97706,
  },
];

export function getCharacterSkinConfig(id: string): CharacterSkinConfig {
  return (
    CT_SKINS.find((s) => s.id === id) ??
    T_SKINS.find((s) => s.id === id) ??
    CT_SKINS[0]
  );
}

export function resolveCharacterSkin(
  team: 'blue' | 'red' | 'zombie',
  pref?: string
): CharacterSkinId {
  if (team === 'zombie') return 'zombie';
  const pool = team === 'blue' ? CT_SKINS : T_SKINS;
  if (pref && pref !== 'random') {
    const match = pool.find((s) => s.id === pref);
    if (match) return match.id;
  }
  return pool[Math.floor(Math.random() * pool.length)].id;
}
