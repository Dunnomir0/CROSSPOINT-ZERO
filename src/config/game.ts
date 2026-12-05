import { BotDifficulty, GameMode, GameSettings, MatchRules } from '../core/types';

export const MATCH_CONFIG = {
  teamSize: 5,
  ffaMaxPlayers: 10,
  tdmTargetScore: 35,
  tdmDurationSeconds: 300,
  bombTargetRounds: 5,
  bombRoundDurationSeconds: 105,
  bombFreezeSeconds: 6,
  otherFreezeSeconds: 3,
  bombRoundEndPauseSeconds: 4.0,
  spawnProtectionSeconds: 2.0,
  bombFuseSeconds: 35,
  bombPlantTimeSeconds: 3.5,
  bombDefuseTimeSeconds: 10.0,
  bombDefuseKitTimeSeconds: 5.0,
  assistMinDamage: 25,
  bombStartMoney: 800,
  bombKillReward: 300,
  bombHeadshotBonus: 150,
  bombPlantReward: 300,
  bombDefuseReward: 300,
  bombWinReward: 2500,
  bombLossReward: 1400,
  zombieCountdownSeconds: 8,
  zombieDurationSeconds: 120,
  zombieMaxHp: 450,
  respawnDelaySeconds: 3.0,
  gunGameRespawnSeconds: 1.8,
  killFeedMaxItems: 5,
  killFeedDurationSeconds: 5.5,
};

export const MODE_INFO: Record<
  GameMode,
  { id: GameMode; name: string; shortDesc: string }
> = {
  tdm: {
    id: 'tdm',
    name: 'Командный бой',
    shortDesc: '5 vs 5 до 35 фрагов • быстрый респавн',
  },
  bomb: {
    id: 'bomb',
    name: 'Закладка бомбы',
    shortDesc: 'Раунды до 5 побед • экономика и точки A/B',
  },
  gungame: {
    id: 'gungame',
    name: 'Гонка вооружений',
    shortDesc: 'Каждый сам за себя • 8 уровней оружия',
  },
  zombie: {
    id: 'zombie',
    name: 'Зомби-выживание',
    shortDesc: 'Продержись 2 минуты против орды',
  },
};

export const BOT_DIFFICULTY_CONFIG: Record<
  BotDifficulty,
  {
    label: string;
    reactionMin: number;
    reactionMax: number;
    turnSpeed: number;
    jitterYaw: number;
    jitterPitch: number;
  }
> = {
  easy: {
    label: 'Лёгкая',
    reactionMin: 0.62,
    reactionMax: 0.85,
    turnSpeed: 3.4,
    jitterYaw: 0.16,
    jitterPitch: 0.11,
  },
  normal: {
    label: 'Средняя',
    reactionMin: 0.4,
    reactionMax: 0.56,
    turnSpeed: 4.8,
    jitterYaw: 0.1,
    jitterPitch: 0.07,
  },
  hard: {
    label: 'Сложная',
    reactionMin: 0.22,
    reactionMax: 0.34,
    turnSpeed: 6.5,
    jitterYaw: 0.055,
    jitterPitch: 0.04,
  },
};

export const PLAYER_CONFIG = {
  maxHp: 100,
  radius: 0.38,
  standHeight: 1.8,
  crouchHeight: 1.25,
  standEyeHeight: 1.56,
  crouchEyeHeight: 1.05,
  headBoxHeight: 0.42,
  headBoxHalfWidth: 0.25,
  bodyBoxHalfWidth: 0.34,
  walkSpeed: 5.0,
  sprintMultiplier: 1.26,
  crouchMultiplier: 0.48,
  aimMultiplier: 0.64,
  jumpVelocity: 8.6,
  gravity: 22.0,
  stepHeight: 0.55,
  groundAccel: 48.0,
  airAccel: 14.0,
};

export const GRAPHICS_PRESETS = {
  low: {
    pixelRatioCap: 1.0,
    shadows: false,
    particlesMultiplier: 0.35,
    antialias: false,
  },
  medium: {
    pixelRatioCap: 1.0,
    shadows: false,
    particlesMultiplier: 0.65,
    antialias: false,
  },
  high: {
    pixelRatioCap: 1.5,
    shadows: true,
    particlesMultiplier: 1.0,
    antialias: true,
  },
} as const;

export const DEFAULT_MATCH_RULES: MatchRules = {
  maxHp: 100,
  startMoney: 800,
  roundDurationSeconds: 105,
  bhopEnabled: false,
  roundLimit: 5,
  fragLimit: 35,
  maxPlayers: 10,
};

export const DEFAULT_SETTINGS: GameSettings = {
  controlMode: 'auto',
  mouseSensitivity: 1.0,
  touchSensitivity: 1.1,
  adsSensitivityMultiplier: 0.65,
  invertY: false,
  aimMode: 'hold',
  crouchMode:
    typeof window !== 'undefined' &&
    ('ontouchstart' in window || navigator.maxTouchPoints > 0)
      ? 'toggle'
      : 'hold',
  autoFire: false,
  touchButtonScale: 1.0,
  touchButtonOpacity: 0.78,
  graphicsQuality:
    typeof window !== 'undefined' &&
    ('ontouchstart' in window || navigator.maxTouchPoints > 0)
      ? 'low'
      : 'medium',
  pixelRatioCap: 1.0,
  shadows: false,
  showFps: true,
  volume: 0.65,
  fov: 75,
  selectedSkin: 'standard',
  weaponSkins: {},
  ctSkin: 'ct_swat',
  tSkin: 't_rebel',
  crosshair: {
    color: '#ffffff',
    length: 8,
    thickness: 2,
    gap: 6,
    centerDot: true,
    dynamic: true,
  },
};

export const BOT_NAMES_BLUE = ['Сокол', 'Кобальт', 'Вектор', 'Атлас', 'Беркут', 'Гром'];
export const BOT_NAMES_RED = ['Ястреб', 'Фантом', 'Импульс', 'Титан', 'Ворон', 'Коршун'];
