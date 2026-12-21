export const WIDTH = 48;
export const HEIGHT = 36;
export const PREVIOUS_WIDTH = 40;
export const PREVIOUS_HEIGHT = 30;
export const INITIAL_WIDTH = 32;
export const INITIAL_HEIGHT = 24;
export const TICK_MS = 250;
export const TICKS_PER_DAY = 2400;
export const SIMULATION_VERSION = 63;
export const supportsSimulation = version => [51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, SIMULATION_VERSION].includes(version);
export const SAVE_VERSION = 4;
export const MAX_TREES = 64;
export const MAX_DEADWOOD = 16;
export const MAX_SEEDS = 96;
export const MAX_DIARY = 80;
export const MAX_MEMORY = 64;
export const MAX_EXPERIENCES = 12;
export const MAX_FRUIT = 4;
export const MAX_FLOWERS = 96;
export const FLOWER_LIGHT_CAPACITY = 0.16;
export const FLOWER_LIGHT_DECAY = 0.0001;
export const FLOWER_LIGHT_USE = 0.004;
export const FLOWER_LIGHT_GAIN = 4;
export const MAX_BUSHES = 8;
export const MAX_ABANDONED_NESTS = 4;
export const NEST_MATERIAL_CAPACITY = 2.4;
export const DAYS_PER_SEASON = 6;
export const SEASONS = Object.freeze(['spring', 'summer', 'autumn', 'winter']);
export const ENVIRONMENT_INTERVAL = 20;
export const LOOK_AROUND_TICKS = 12;
export const FOOTSTEP_WEAR = 0.075;
export const FOOTSTEP_GRASS_LOSS = 0.055;
export const DEFAULT_CONFIG = Object.freeze({
  seed: 'ぴかりんの庭', terrain: 'meadow', climate: 'mild',
  richness: 'balanced', personality: 'balanced', season: 'spring', speed: 1,
});

export const CONFIG_OPTIONS = Object.freeze({
  terrain: ['meadow', 'grove', 'waterside'],
  climate: ['mild', 'dry', 'wet'],
  richness: ['sparse', 'balanced', 'lush'],
  personality: ['curious', 'balanced', 'cautious'],
  season: SEASONS,
  speed: [0.5, 1, 2],
});

export function normalizeConfig(input = {}) {
  const config = { ...DEFAULT_CONFIG };
  config.seed = typeof input.seed === 'string' && input.seed.trim()
    ? input.seed.trim().slice(0, 80) : DEFAULT_CONFIG.seed;
  for (const [key, options] of Object.entries(CONFIG_OPTIONS)) {
    if (options.includes(input[key])) config[key] = input[key];
  }
  return config;
}

export function clamp(value, min = 0, max = 1) {
  return Math.max(min, Math.min(max, value));
}
