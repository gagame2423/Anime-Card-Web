// ============================================================
// ANIME CARD RNG - CORE RUNTIME
// Architectural rules:
// 1) A single global 1-second loop owns clock/weather/cooldown UI.
// 2) Roll requests are rejected while isCooldownActive is true.
// 3) Auto Roll has no independent interval; it piggy-backs on the
//    global loop and the exact cooldown-expiry callback.
// 4) Collection previews are isolated from the main roll slot.
// 5) LocalStorage persists game state and recovers elapsed real time.
// ============================================================

let ballRewardApplying=false;
function isSimulationActive(){return Boolean(window.SandboxSystem?.active||window.PvPSystem?.active||window.AutoChessView?.active||window.SailingSea?.active||window.BallArena?.active&&!ballRewardApplying);}
function gameInputLocked(){return Boolean(window.ChristmasView?.active||window.WinterCapsule?.active||window.PenaltyView?.active||window.BallArena?.active)||isSimulationActive()||Boolean(window.PortalsSystem?.active)||Boolean(window.InfinitySystem?.active)||Boolean(window.ShopBulkSystem?.blocked)||Boolean(window.InfinitySystem?.blocked)||Boolean(window.GameStartup?.failed)||Boolean(window.HextechSystem?.active)||Boolean(window.TreasureChestOpening?.active)||Boolean(window.InstantPack?.active);}

const LocalSave = window.LocalSaveSystem;
const STORAGE_KEY = LocalSave.MAIN;
const LEGACY_STORAGE_KEYS = Object.freeze([
  "animeCardRngSave_v1"
]);
const SAVE_SCHEMA_VERSION = 9;
const GLOBAL_TICK_MS = 1000;
const BASE_COOLDOWN_MS = 1500;
const SPEED_BASE_COST = 100;
const SPEED_MAX_LEVEL = 20;
const SPEED_FACTOR = 0.15;
const LUCK_BASE_COST = 250;
const LUCK_MAX_LEVEL = 500;
const LUCK_FACTOR = 0.25;
const EXP_MULTI_BASE_COST = 2500;
const EXP_MULTI_MAX_LEVEL = 100;
const EXP_MULTI_LINEAR = 0.12;
const EXP_MULTI_CURVE = 0.03;
const EXP_MULTI_EXPONENT = 1.15;
const EXP_MULTI_COST_FACTOR = 1.40;
const COIN_MULTI_BASE_COST = 4000;
const COIN_MULTI_MAX_LEVEL = 100;
const COIN_MULTI_LINEAR = 0.15;
const COIN_MULTI_CURVE = 0.02;
const COIN_MULTI_EXPONENT = 1.20;
const COIN_MULTI_COST_FACTOR = 1.45;

const rarityOrder = Object.freeze({Common:0,Rare:1,Epic:2,Legendary:3,Mythic:4,Secret:5});

const CARD_RARITY_EXP_MULTIPLIERS = Object.freeze({
  Common: 1,
  Rare: 1.6,
  Epic: 2.4,
  Legendary: 3.6,
  Mythic: 5.2,
  Secret: 8
});
const CARD_LEVEL_STAT_GROWTH = 0.075; // 7.5% HP/ATK per level (requested 5–10% range)
const CARD_LEVEL_MAX = window.CardLevelSystem.MAX_LEVEL; // Hard gameplay cap shared by all player EXP sources.

const FALLBACK_ART_DATA_URL = "data:image/svg+xml;charset=UTF-8,%3Csvg xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22 width%3D%22600%22 height%3D%22800%22 viewBox%3D%220 0 600 800%22%3E%3Cdefs%3E%3ClinearGradient id%3D%22g%22 x1%3D%220%22 y1%3D%220%22 x2%3D%221%22 y2%3D%221%22%3E%3Cstop stop-color%3D%22%23141a2a%22%2F%3E%3Cstop offset%3D%221%22 stop-color%3D%22%23080b14%22%2F%3E%3C%2FlinearGradient%3E%3C%2Fdefs%3E%3Crect width%3D%22600%22 height%3D%22800%22 fill%3D%22url(%23g)%22%2F%3E%3Ccircle cx%3D%22300%22 cy%3D%22340%22 r%3D%22100%22 fill%3D%22none%22 stroke%3D%22%2377e2ff%22 stroke-width%3D%2212%22 opacity%3D%220.65%22%2F%3E%3Ctext x%3D%22300%22 y%3D%22490%22 text-anchor%3D%22middle%22 fill%3D%22%23dfe9ff%22 font-family%3D%22Arial%2Csans-serif%22 font-size%3D%2236%22 font-weight%3D%22700%22%3EARTWORK%3C%2Ftext%3E%3C%2Fsvg%3E";

const MUTATION_ID_ALIASES = Object.freeze({
  sweet: "sweat",
  blizzard: "frost",
  sacrifice: "eclipsed"
});

const defaultState = {
  schemaVersion: SAVE_SCHEMA_VERSION,
  totalRolls: 0,
  currency: 0,
  experience: 0,
  autochessRank: window.AutoChessRanked.fresh(),
  autochess_profile_stats: window.AutoChessProfile.fresh(),
  battleDropRateBonus: 0,
  dropChance: 0, // percent points; potion drop logic reads ONLY this stat and pity
  cardProgress: {},
  teamLoadouts: window.StorageSystem.normalizeTeamLoadouts(null),
  arenaTeams: {},
  akatsukiCardReceipt: '',
  raidCardReceipts: {},
  riftCardReceipt: '',
  cardLocks: {},
  trainingDummyRewardReceipt: '',
  migrations: {},
  spookyRewardReceipt: '',
  achievementRewardReceipts: {},
  unlocked: {},
  unlockedSkins: {},
  equippedSkins: {},
  hextechUnlocks: {},
  hextechReceipt: '',
  godValleyReceipt: '',
  mutations: {},
  equipment: [],
  upgrades: { rollSpeed: 0, luck: 0, expMulti: 0, coinMulti: 0 },
  lastResultId: null,
  weather: {
    gameSeconds: 0,
    active: [],
    lastSchedulerSecond: 0,
    lastRealTimestamp: Date.now()
  }
};

const AUTO_CHESS_REWARD_SAVE=Symbol('autochess-placement-reward');
let isImportingSave = false;
let lastLocalSaveWarning=0;
let state = loadState();
syncOwnershipRecords();
saveState(true);

// ============================================================
// RUNTIME TIMERS - NEVER DEPEND ON ROLL CLICKS
// ============================================================
let globalTickTimer = null;
let cooldownExpiryTimer = null;
let toastTimer = null;

let isCooldownActive = false;
let cooldownUntil = 0;
let cooldownDurationMs = 0;
let isAutoRolling = false;
let previewSelection = null;
let collectionNeedsRefresh = true;
let weatherHudSignature = "";
let lastClockSecondRendered = -1;
let rollUiDirty = false, rollUiCanPaint = true, pendingRollPresentation = null;
let availableRollUiSignature = '';
const weatherHudTimers = new Map();

const els = {
  totalRolls: document.getElementById("totalRolls"),
  luckValue: document.getElementById("luckValue"),
  cooldownValue: document.getElementById("cooldownValue"),
  achievementReadyCount: document.getElementById("achievementReadyCount"),
  inventoryModal: document.getElementById("inventoryModal"),
  inventoryCategory: document.getElementById("inventoryCategory"),
  inventorySearch: document.getElementById("inventorySearch"),
  achievementModal: document.getElementById("achievementModal"),
  saveManagerModal: document.getElementById("saveManagerModal"),
  currencyValue: document.getElementById("currencyValue"),
  collectionSummary: document.getElementById("collectionSummary"),
  collectionButton: document.getElementById("collectionButton"),
  upgradesButton: document.getElementById("upgradesButton"),
  resetButton: document.getElementById("resetButton"),

  gameClock: document.getElementById("gameClock"),
  gameClockStatus: document.getElementById("gameClockStatus"),
  activeWeatherList: document.getElementById("activeWeatherList"),
  weatherHudEmpty: document.getElementById("weatherHudEmpty"),

  availableCardsPanel: document.getElementById("available-cards-panel"),
  availableCardsList: document.getElementById("availableCardsList"),
  availableCardsCount: document.getElementById("availableCardsCount"),
  availableCardsMode: document.getElementById("availableCardsMode"),

  rollButton: document.getElementById("rollButton"),
  cooldownLabel: document.getElementById("cooldownLabel"),
  cooldownProgress: document.getElementById("cooldownProgress"),
  cooldownHint: document.getElementById("cooldownHint"),
  autoRollToggle: document.getElementById("autoRollToggle"),

  resultCard: document.getElementById("resultCard"),
  resultMutationBadges: document.getElementById("resultMutationBadges"),
  resultName: document.getElementById("resultName"),
  resultRarity: document.getElementById("resultRarity"),
  resultChance: document.getElementById("resultChance"),
  resultImage: document.getElementById("resultImage"),
  imageFallback: document.querySelector("#resultCard .image-fallback"),
  resultBackdrop: document.querySelector("#resultCard .art-backdrop"),
  resultHp: document.getElementById("resultHp"),
  resultAtk: document.getElementById("resultAtk"),
  resultPassiveName: document.getElementById("resultPassiveName"),
  resultPassiveDescription: document.getElementById("resultPassiveDescription"),
  emptyState: document.getElementById("emptyState"),
  missState: document.getElementById("missState"),
  missScore: document.getElementById("missScore"),
  rewardToast: document.getElementById("rewardToast"),

  collectionModal: document.getElementById("collectionModal"),
  collectionModalCount: document.getElementById("collectionModalCount"),
  searchInput: document.getElementById("searchInput"),
  mutationFilter: document.getElementById("mutationFilter"),
  collectionGrid: document.getElementById("collectionGrid"),

  previewModal: document.getElementById("cardPreviewModal"),
  previewCard: document.getElementById("previewCard"),
  previewName: document.getElementById("previewName"),
  previewRarity: document.getElementById("previewRarity"),
  previewVariantCount: document.getElementById("previewVariantCount"),
  previewImage: document.getElementById("previewImage"),
  previewFallback: document.querySelector("#previewCard .image-fallback"),
  previewBackdrop: document.querySelector("#previewCard .art-backdrop"),
  previewHp: document.getElementById("previewHp"),
  previewAtk: document.getElementById("previewAtk"),
  previewPassiveName: document.getElementById("previewPassiveName"),
  previewPassiveDescription: document.getElementById("previewPassiveDescription"),
  previewMutationBadges: document.getElementById("previewMutationBadges"),
  previewVariantLabel: document.getElementById("previewVariantLabel"),
  previewVariantMenuButton: document.getElementById("variantMenuButton"),
  previewVariantMenu: document.getElementById("variantMenu"),
  previewCollectedCount: document.getElementById("previewCollectedCount"),
  previewRequirement: document.getElementById("previewRequirement"),
  salvageAllExtraDuplicatesButton: document.getElementById("salvageAllExtraDuplicatesButton"),
  previewLevel: document.getElementById("previewLevel"),
  previewExpText: document.getElementById("previewExpText"),
  previewExpBar: document.getElementById("previewExpBar"),
  previewSalvageButton: document.getElementById("previewSalvageButton"),
  previewSalvageExtrasButton: document.getElementById("previewSalvageExtrasButton"),


  upgradesModal: document.getElementById("upgradesModal"),
  shopCurrency: document.getElementById("shopCurrency"),
  speedLevel: document.getElementById("speedLevel"),
  speedCurrent: document.getElementById("speedCurrent"),
  buySpeedButton: document.getElementById("buySpeedButton"),
  luckLevel: document.getElementById("luckLevel"),
  luckCurrent: document.getElementById("luckCurrent"),
  buyLuckButton: document.getElementById("buyLuckButton"),
  expMultiLevel: document.getElementById("expMultiLevel"),
  expMultiCurrent: document.getElementById("expMultiCurrent"),
  buyExpMultiButton: document.getElementById("buyExpMultiButton"),
  coinMultiLevel: document.getElementById("coinMultiLevel"),
  coinMultiCurrent: document.getElementById("coinMultiCurrent"),
  buyCoinMultiButton: document.getElementById("buyCoinMultiButton"),

  battleButton: document.getElementById("battleButton"),
  inventoryOpenButton: document.getElementById("inventoryOpenButton"),
  towerBattleControls: document.getElementById("towerBattleControls"),
  towerWeatherSelect: document.getElementById("towerWeatherSelect"),
  towerFloorDisplay: document.getElementById("towerFloorDisplay"),
  towerWeatherRules: document.getElementById("towerWeatherRules"),
  towerShopOpenButton: document.getElementById("towerShopOpenButton"),
  potionInventoryList: document.getElementById("potionInventoryList"),
  towerShopItems: document.getElementById("towerShopItems"),
  towerCoinBalance: document.getElementById("towerCoinBalance"),
  dropChanceDisplay: document.getElementById("dropChanceDisplay"),
  battleModal: document.getElementById("battleModal"),
  battleSetup: document.getElementById("battleSetup"),
  battleFighterGrid: document.getElementById("battleFighterGrid"),
  cardSearchInput: document.getElementById("cardSearchInput"),
  cardSortSelect: document.getElementById("cardSortSelect"),
  battleCategoryFilter: document.getElementById("battleCategoryFilter"),
  battleElementFilter: document.getElementById("battleElementFilter"),
  battleVariantGrid: document.getElementById("battleVariantGrid"),
  battleTeamSlots: document.getElementById("battleTeamSlots"),
  battleTeamCount: document.getElementById("battleTeamCount"),
  battleFighterPreview: document.getElementById("battleFighterPreview"),
  battleModePicker: document.getElementById("battleModePicker"),
  battleModeLabel: document.getElementById("battleModeLabel"),
  battleStartButton: document.getElementById("battleStartButton"),
  battleArena: document.getElementById("battleArena"),
  battlePlayerCard: document.getElementById("battlePlayerCard"),
  battlePlayerImage: document.getElementById("battlePlayerImage"),
  battlePlayerFallback: document.getElementById("battlePlayerFallback"),
  battlePlayerBackdrop: document.getElementById("battlePlayerBackdrop"),
  battlePlayerFloatingText: document.getElementById("battlePlayerFloatingText"),
  battlePlayerMutationBadges: document.getElementById("battlePlayerMutationBadges"),
  battlePlayerPassiveStatus: document.getElementById("battlePlayerPassiveStatus"),
  battlePlayerName: document.getElementById("battlePlayerName"),
  battlePlayerLevel: document.getElementById("battlePlayerLevel"),
  battlePlayerExpText: document.getElementById("battlePlayerExpText"),
  battlePlayerExpBar: document.getElementById("battlePlayerExpBar"),
  battlePlayerHp: document.getElementById("battlePlayerHp"),
  battlePlayerHpBar: document.getElementById("battlePlayerHpBar"),
  battlePlayerAtk: document.getElementById("battlePlayerAtk"),
  battlePlayerCombatStatus: document.getElementById("battlePlayerCombatStatus"),
  battlePlayerStatusEffects: document.getElementById("battlePlayerStatusEffects"),
  battleEnemyCard: document.getElementById("battleEnemyCard"),
  battleEnemyImage: document.getElementById("battleEnemyImage"),
  battleEnemyFallback: document.getElementById("battleEnemyFallback"),
  battleEnemyBackdrop: document.getElementById("battleEnemyBackdrop"),
  battleEnemyFloatingText: document.getElementById("battleEnemyFloatingText"),
  battleEnemyMutationBadges: document.getElementById("battleEnemyMutationBadges"),
  battleEnemyPassiveStatus: document.getElementById("battleEnemyPassiveStatus"),
  battleEnemyName: document.getElementById("battleEnemyName"),
  battleEnemyLevel: document.getElementById("battleEnemyLevel"),
  battleEnemyExpText: document.getElementById("battleEnemyExpText"),
  battleEnemyExpBar: document.getElementById("battleEnemyExpBar"),
  battleEnemyHp: document.getElementById("battleEnemyHp"),
  battleEnemyHpBar: document.getElementById("battleEnemyHpBar"),
  battleEnemyAtk: document.getElementById("battleEnemyAtk"),
  battleEnemyCombatStatus: document.getElementById("battleEnemyCombatStatus"),
  battleEnemyStatusEffects: document.getElementById("battleEnemyStatusEffects"),
  battlePlayerLineup: document.getElementById("battlePlayerLineup"),
  battleEnemyLineup: document.getElementById("battleEnemyLineup"),
  battlePlayerTeamPower: document.getElementById("battlePlayerTeamPower"),
  battleEnemyTeamPower: document.getElementById("battleEnemyTeamPower"),
  battleStatus: document.getElementById("battleStatus"),
  battleLog: document.getElementById("battleLog"),
  battleVictory: document.getElementById("battleVictory"),
  battleCloseButton: document.getElementById("battleCloseButton"),
  battleResultTitle: document.getElementById("battleResultTitle"),
  battleResultText: document.getElementById("battleResultText"),
  battleResultPower: document.getElementById("battleResultPower"),
  battleResultBaseValue: document.getElementById("battleResultBaseValue"),
  battleResultTimeBonus: document.getElementById("battleResultTimeBonus"),
  battleResultLevelDiff: document.getElementById("battleResultLevelDiff"),
  battleResultCash: document.getElementById("battleResultCash"),
  battleResultExp: document.getElementById("battleResultExp"),
  battleResultDropRate: document.getElementById("battleResultDropRate"),
  battleResultLossStatus: document.getElementById("battleResultLossStatus"),
  battleAutoAgainButton: document.getElementById("battle-again-btn"),
  autoContinueBattleToggle: document.getElementById("autoContinueBattleToggle"),
  battleCloseResultButton: document.getElementById("close-battle-result-btn"),
  battleChangeFighterButton: document.getElementById("battleChangeFighterButton")
};

// ============================================================
// STATE + PERSISTENCE
// ============================================================

function cloneDefaultState() {
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    totalRolls: 0,
    currency: 0,
    experience: 0,
  autochessRank: window.AutoChessRanked.fresh(),
  autochess_profile_stats: window.AutoChessProfile.fresh(),
    battleDropRateBonus: 0,
    cardProgress: {},
    teamLoadouts: window.StorageSystem.normalizeTeamLoadouts(null),
  arenaTeams: {},
  akatsukiCardReceipt: '',
  raidCardReceipts: {},
  riftCardReceipt: '',
  cardLocks: {},
    trainingDummyRewardReceipt: '',
    migrations: {},
    spookyRewardReceipt: '',
  achievementRewardReceipts: {},
    unlocked: {},
  unlockedSkins: {},
  equippedSkins: {},
  hextechUnlocks: {},
  hextechReceipt: '',
  godValleyReceipt: '',
    mutations: {},
    inventory: {},
    equipment: [],
    upgrades: { rollSpeed: 0, luck: 0, expMulti: 0, coinMulti: 0 },
    lastResultId: null,
    weather: {
      gameSeconds: 0,
      active: [],
      lastSchedulerSecond: 0,
      lastRealTimestamp: Date.now()
    }
  };
}

function normalizeCardId(id) {
  return String(id ?? "").trim();
}

function getCardLevelRarityMultiplier(cardOrId) {
  const card = typeof cardOrId === "object" ? cardOrId : getCardById(cardOrId);
  return Number(CARD_RARITY_EXP_MULTIPLIERS[String(card?.rarity || "Common")]) || 1;
}

function getCardLevelExpRequired(cardOrId, level = 1) {
  const card = typeof cardOrId === 'object' ? cardOrId : getCardById(cardOrId);
  return window.CardLevelSystem.required(card, level);
}

function normalizeCardProgressRecords(rawProgress) {
  const output = {};
  if (!rawProgress || typeof rawProgress !== "object" || Array.isArray(rawProgress)) return output;

  for (const [rawId, rawRecord] of Object.entries(rawProgress)) {
    const cardId = normalizeCardId(rawId);
    if (!cardId || !getCardById(cardId)) continue;
    const source = rawRecord && typeof rawRecord === "object" ? rawRecord : { level: rawRecord };
    const level = Math.min(CARD_LEVEL_MAX, Math.max(1, Math.floor(Number(source.level) || 1)));
    const exp = Math.max(0, Math.floor(Number(source.exp) || 0));
    output[cardId] = { level, exp: level >= CARD_LEVEL_MAX ? 0 : exp };
  }
  return output;
}

function mergeLegacyPlayerCardProgress(parsed, progress) {
  const resolveId = raw => {
    const id = normalizeCardId(raw);
    return getCardById(id) ? id : parseVariantKey(id)?.cardId || '';
  };
  const record = (rawId, rawLevel, rawExp = 0) => {
    const id = resolveId(rawId), level = Math.floor(Number(rawLevel));
    if (!id || !getCardById(id) || !Number.isFinite(level) || level < 1) return;
    // Canonical progress wins; legacy containers only fill missing records.
    if (!progress[id]) progress[id] = { level: window.CardLevelSystem.normalizeLevel(level), exp: level>=CARD_LEVEL_MAX?0:Math.max(0, Math.floor(Number(rawExp) || 0)) };
  };
  for (const field of ['cardProgress', 'cardLevels', 'levels']) {
    for (const [id, entry] of Object.entries(parsed[field] || {})) {
      record(id, typeof entry === 'object' && entry ? entry.level : entry, entry?.exp);
    }
  }
  function scan(value, inheritedId = '', depth = 0) {
    if (!value || typeof value !== 'object' || depth > 40) return;
    const id = resolveId(value.cardId ?? value.id ?? value.card?.id ?? value.variantKey ?? inheritedId);
    if ('level' in value) record(id, value.level, value.exp);
    for (const [key, entry] of Object.entries(value)) {
      if (entry && typeof entry === 'object') scan(entry, resolveId(key) || id, depth + 1);
    }
  }
  // Only player-card containers: enemy levels, Raid difficulty, item counts
  // and upgrade levels are deliberately outside the migration's scope.
  for (const field of ['inventory', 'lineup', 'lineups', 'storage', 'collection', 'cards', 'unlockedCards', 'equipment']) scan(parsed[field]);
  for (const record of Object.values(progress)) if (record.level >= CARD_LEVEL_MAX) record.exp = 0;
  return progress;
}

function getCardLevelInfo(cardOrId) {
  const card = typeof cardOrId === "object" ? cardOrId : getCardById(cardOrId);
  const cardId = normalizeCardId(card?.id ?? cardOrId);
  const source = state?.cardProgress?.[cardId];
  const level = Math.min(CARD_LEVEL_MAX, Math.max(1, Math.floor(Number(source?.level) || 1)));
  const exp = level >= CARD_LEVEL_MAX ? 0 : Math.max(0, Math.floor(Number(source?.exp) || 0)) + (window.TimeTrialSystem?.getXpCarry(cardId) || 0);
  const required = getCardLevelExpRequired(card || cardId, level);
  return { cardId, level, exp, required, maxed: level >= CARD_LEVEL_MAX, progress: level >= CARD_LEVEL_MAX ? 1 : Math.min(1, required > 0 ? exp / required : 0) };
}

function getCardLevelStatMultiplier(cardOrId) {
  const info = getCardLevelInfo(cardOrId);
  return 1 + Math.max(0, info.level - 1) * CARD_LEVEL_STAT_GROWTH;
}

function ensureCardProgress(cardId, target=state) {
  const normalizedId = normalizeCardId(cardId);
  if (!normalizedId || !getCardById(normalizedId)) return null;
  if (!target.cardProgress || typeof target.cardProgress !== "object") target.cardProgress = {};
  if (!target.cardProgress[normalizedId]) target.cardProgress[normalizedId] = { level: 1, exp: 0 };
  return target.cardProgress[normalizedId];
}

function grantCardExperience(cardId, amount, owner, target=state) {
  if (isSimulationActive()) return {gained:0,level:getCardLevelInfo(cardId).level,levelUps:0};
  const normalizedId = normalizeCardId(cardId);
  if (target.cardProgress?.[normalizedId]?.level >= CARD_LEVEL_MAX) return {gained:0,level:CARD_LEVEL_MAX,levelUps:0};
  const safeAmount = Math.min(Number.MAX_SAFE_INTEGER,Math.max(0, Math.floor((Number(amount) || 0)*(window.RelicSystem?.expMultiplier(normalizedId,owner)||1))));
  if (!normalizedId || safeAmount <= 0 || !getCardById(normalizedId)) return { gained: 0, level: getCardLevelInfo(normalizedId).level, levelUps: 0 };

  const progress = ensureCardProgress(normalizedId,target);
  if (!progress) return { gained: 0, level: 1, levelUps: 0 };

  const result = window.CardLevelSystem.grant(progress, getCardById(normalizedId), safeAmount);
  if (target===state && result.level >= CARD_LEVEL_MAX) window.TimeTrialSystem?.clearXpCarry(normalizedId);
  return result;
}

function getDuplicateCardRollExperience(cardOrId, target=state) {
  const card=typeof cardOrId==='object'?cardOrId:getCardById(cardOrId),id=card?.id || cardOrId;
  if(target.cardProgress?.[id]?.level>=CARD_LEVEL_MAX)return 0;
  const level=window.CardLevelSystem.normalizeLevel(target.cardProgress?.[id]?.level);
  return Math.max(1,Math.floor(window.CardLevelSystem.duplicateReward(card,level) * (1+getWeatherBonus('exp')) * (window.InventorySystem?.multiplier('exp')||1) * (1+(window.AchievementSystem?.getExpBonus(state.achievementRewardReceipts)||0)+window.EquipmentSystem.flatBonus("exp")) * (window.EquipmentSystem?.expMultiplier()||1)));
}

function calculateCardRollExperience(card, mutations = []) {
  const rarityMultiplier = getCardLevelRarityMultiplier(card);
  const mutationMultiplier = getMutationMultiplier(mutations);
  return Math.max(1, Math.floor(8 * rarityMultiplier * mutationMultiplier * getExpMultiplier()));
}

function getSalvageValue(card, mutations = []) {
  const display = getDisplayCard(card, mutations);
  return Math.max(0, Math.floor(Number(display?.reward) || 0));
}

function hasOwn(object, key) {
  return Boolean(object && Object.prototype.hasOwnProperty.call(object, key));
}

function getUnlockedCountById(cardId) {
  const normalizedId = normalizeCardId(cardId);
  if (!normalizedId) return 0;
  const direct = hasOwn(state?.unlocked, normalizedId) ? state.unlocked[normalizedId] : 0;
  return Math.max(0, Math.floor(Number(direct) || 0));
}

function normalizeCardMutations(rawCardOrMutation) {
  // Canonical mutation normalizer used by card definitions, legacy inventory,
  // mutation filters, previews, and UI badges. It always returns string IDs.
  let rawValue = rawCardOrMutation;

  if (
    rawCardOrMutation &&
    typeof rawCardOrMutation === "object" &&
    !Array.isArray(rawCardOrMutation)
  ) {
    if (Object.prototype.hasOwnProperty.call(rawCardOrMutation, "mutation")) {
      rawValue = rawCardOrMutation.mutation;
    } else if (Object.prototype.hasOwnProperty.call(rawCardOrMutation, "mutationIds")) {
      rawValue = rawCardOrMutation.mutationIds;
    } else if (Object.prototype.hasOwnProperty.call(rawCardOrMutation, "mutations")) {
      rawValue = rawCardOrMutation.mutations;
    } else {
      rawValue = [];
    }
  }

  const values = Array.isArray(rawValue)
    ? rawValue
    : rawValue == null
      ? []
      : [rawValue];

  const normalized = [];

  for (const value of values) {
    let token = value;

    if (token && typeof token === "object") {
      token = token.id ?? token.name ?? token.mutation ?? "";
    }

    const parts = String(token ?? "")
      .split(/[,+]/g)
      .map(part => part.trim())
      .filter(Boolean);

    for (const part of parts) {
      const normalizedId = normalizeMutationId(part);
      if (normalizedId && !normalized.includes(normalizedId)) {
        normalized.push(normalizedId);
      }
    }
  }

  return normalized;
}

function normalizeMutationIdList(rawMutationIds) {
  return normalizeCardMutations(rawMutationIds);
}

function inventoryVariantKey(cardId, mutationIds = []) {
  return canonicalVariantKey(normalizeCardId(cardId), Array.isArray(mutationIds) ? mutationIds : []);
}

function normalizeInventoryRecords(rawInventory) {
  const output = {};
  const add = (rawCardId, rawMutationIds, rawCount, rawVariantKey = "") => {
    let cardId = normalizeCardId(rawCardId);
    let mutationIds = normalizeMutationIdList(rawMutationIds);

    const parsed = typeof rawVariantKey === "string" ? parseVariantKey(rawVariantKey) : null;
    if ((!cardId || !mutationIds.length) && parsed) {
      cardId = normalizeCardId(parsed.cardId);
      if (!mutationIds.length) mutationIds = normalizeMutationIdList(parsed.mutations);
    }
    if (!cardId) return;

    const count = Math.max(0, Math.floor(Number(rawCount) || 0));
    if (!count) return;

    const key = inventoryVariantKey(cardId, mutationIds);
    const previous = output[key]?.count || 0;
    output[key] = {
      id: cardId,
      cardId,
      mutation: mutationIds.join("+"),
      mutationIds: [...new Set(mutationIds)],
      count: previous + count
    };
  };

  if (Array.isArray(rawInventory)) {
    for (const entry of rawInventory) {
      if (!entry || typeof entry !== "object") continue;
      const variantKey = entry.variantKey || entry.key || "";
      const mutationIds = normalizeCardMutations({
        mutationIds: entry.mutationIds ?? undefined,
        mutations: entry.mutations ?? undefined,
        mutation: entry.mutation ?? undefined
      });
      add(entry.cardId ?? entry.id, mutationIds, entry.count, variantKey);
    }
    return output;
  }

  if (!rawInventory || typeof rawInventory !== "object") return output;

  for (const [rawKey, rawEntry] of Object.entries(rawInventory)) {
    if (rawEntry && typeof rawEntry === "object" && !Array.isArray(rawEntry)) {
      const mutationIds = normalizeCardMutations({
        mutationIds: rawEntry.mutationIds ?? undefined,
        mutations: rawEntry.mutations ?? undefined,
        mutation: rawEntry.mutation ?? undefined
      });
      add(
        rawEntry.cardId ?? rawEntry.id ?? rawKey,
        mutationIds,
        rawEntry.count,
        rawEntry.variantKey || rawEntry.key || rawKey
      );
    } else {
      add(rawKey, [], rawEntry, rawKey);
    }
  }

  return output;
}

function getInventoryEntries() {
  const inventory = state?.inventory;
  if (!inventory || typeof inventory !== "object") return [];
  if (Array.isArray(inventory)) return inventory;
  return Object.values(inventory);
}

function ownershipIndexHelpers() { return {parse:parseVariantKey,key:canonicalVariantKey,normalize:normalizeCardMutations}; }
function getInventoryCountById(cardId) {
  return window.UIPerformanceSystem.inventoryCount(state,normalizeCardId(cardId),ownershipIndexHelpers());
}

function isCardOwned(cardId) {
  const target = normalizeCardId(cardId);
  if (!target) return false;
  return hasOwn(state?.unlocked, target) && getUnlockedCountById(target) > 0
    || getInventoryCountById(target) > 0
    || getVariantEntries(target).some(entry => entry.count > 0);
}

function syncOwnershipRecords() {
  const normalizedUnlocked = {};
  for (const [rawId, rawCount] of Object.entries(state?.unlocked || {})) {
    const cardId = normalizeCardId(rawId);
    const count = Math.max(0, Math.floor(Number(rawCount) || 0));
    if (!cardId || count <= 0) continue;
    normalizedUnlocked[cardId] = Math.max(normalizedUnlocked[cardId] || 0, count);
  }

  const normalizedInventory = normalizeInventoryRecords(state?.inventory);
  const mutationCounts = {};

  for (const [rawKey, rawCount] of Object.entries(state?.mutations || {})) {
    const parsed = parseVariantKey(String(rawKey));
    const count = Math.max(0, Math.floor(Number(rawCount) || 0));
    if (!parsed || count <= 0) continue;
    const key = inventoryVariantKey(parsed.cardId, parsed.mutations.map(mutation => mutation.id));
    mutationCounts[key] = Math.max(mutationCounts[key] || 0, count);
  }

  for (const [key, entry] of Object.entries(normalizedInventory)) {
    mutationCounts[key] = Math.max(mutationCounts[key] || 0, entry.count);
  }

  const mergedMutations = {};
  for (const [key, count] of Object.entries(mutationCounts)) {
    if (count > 0) mergedMutations[key] = count;
    const parsed = parseVariantKey(key);
    if (parsed) normalizedUnlocked[normalizeCardId(parsed.cardId)] = Math.max(
      normalizedUnlocked[normalizeCardId(parsed.cardId)] || 0,
      count
    );
  }

  // Every unlocked card must have a concrete Normal/base variant unless all
  // copies are already represented by mutation variants. This keeps Battle
  // setup and Collection ownership consistent even for legacy saves that only
  // stored unlocked counts.
  const nonBaseTotals = {};
  for (const [key, count] of Object.entries(mergedMutations)) {
    const parsed = parseVariantKey(key);
    if (!parsed || !parsed.mutations.length) continue;
    const cardId = normalizeCardId(parsed.cardId);
    nonBaseTotals[cardId] = (nonBaseTotals[cardId] || 0) + Math.max(0, Number(count) || 0);
  }

  for (const [cardId, unlockedCount] of Object.entries(normalizedUnlocked)) {
    const baseKey = canonicalVariantKey(cardId, []);
    const remainingBase = Math.max(0, Math.floor(Number(unlockedCount) || 0) - (nonBaseTotals[cardId] || 0));
    if (remainingBase > 0) {
      mergedMutations[baseKey] = Math.max(
        Math.max(0, Number(mergedMutations[baseKey]) || 0),
        remainingBase
      );
    }
  }

  // Rebuild one canonical inventory entry per card + mutation combination.
  const canonicalInventory = {};
  for (const [key, count] of Object.entries(mergedMutations)) {
    const parsed = parseVariantKey(key);
    if (!parsed || count <= 0) continue;
    const cardId = normalizeCardId(parsed.cardId);
    canonicalInventory[key] = {
      id: cardId,
      cardId,
      mutation: parsed.mutations.map(mutation => normalizeMutationId(mutation.id)).join("+"),
      mutationIds: parsed.mutations.map(mutation => normalizeMutationId(mutation.id)),
      count
    };
  }

  // Keep any legacy inventory-only card copies even if their variant key could
  // not be interpreted, without allowing duplicate array/object records.
  for (const entry of Object.values(normalizedInventory)) {
    const cardId = normalizeCardId(entry?.cardId ?? entry?.id);
    if (!cardId || !(Number(entry?.count) > 0)) continue;
    const ids = Array.isArray(entry.mutationIds) ? entry.mutationIds : [];
    const key = inventoryVariantKey(cardId, ids);
    if (!canonicalInventory[key]) {
      canonicalInventory[key] = {
        id: cardId,
        cardId,
        mutation: ids.join("+"),
        mutationIds: [...new Set(ids)],
        count: Math.max(0, Math.floor(Number(entry.count) || 0))
      };
    }
  }

  state.unlocked = normalizedUnlocked;
  state.mutations = mergedMutations;
  state.inventory = canonicalInventory;
  window.RollPerformanceSystem?.invalidateOwnership();
}

function normalizeMutationId(id) {
  const safe = String(id ?? "").trim().toLowerCase();
  if (!safe || safe === "base" || safe === "normal") return "";

  const alias = MUTATION_ID_ALIASES[safe];
  if (alias) return alias;

  const direct = MUTATION_BY_ID?.[safe];
  if (direct?.id) return String(direct.id).trim().toLowerCase();

  const matched = Array.isArray(MUTATIONS)
    ? MUTATIONS.find(mutation => {
        const mutationId = String(mutation?.id ?? "").trim().toLowerCase();
        const mutationName = String(mutation?.name ?? "").trim().toLowerCase();
        const className = String(mutation?.className ?? "").trim().toLowerCase();
        return safe === mutationId || safe === mutationName || safe === className;
      })
    : null;

  return matched?.id
    ? String(matched.id).trim().toLowerCase()
    : safe;
}

function canonicalVariantKey(cardId, mutationIds) {
  const normalizedCardId = normalizeCardId(cardId);
  const ids = normalizeCardMutations(mutationIds)
    .map(normalizeMutationId)
    .filter(Boolean)
    .filter((id, index, list) => list.indexOf(id) === index)
    .sort((a, b) => {
      const rankA = MUTATION_BY_ID?.[a]?.tier?.rank ?? 0;
      const rankB = MUTATION_BY_ID?.[b]?.tier?.rank ?? 0;
      return rankA - rankB || a.localeCompare(b);
    });
  return `${normalizedCardId}|${ids.join("+") || "base"}`;
}

function migrateMutationRecords(rawMutations, unlocked) {
  const output = {};
  if (rawMutations && typeof rawMutations === "object" && !Array.isArray(rawMutations)) {
    for (const [rawKey, rawCount] of Object.entries(rawMutations)) {
      const count = Math.max(0, Math.floor(Number(rawCount) || 0));
      if (!count) continue;
      const parsed = parseVariantKey(String(rawKey));
      if (!parsed) continue;
      const key = canonicalVariantKey(normalizeCardId(parsed.cardId), parsed.mutations.map(mutation => mutation.id));
      output[key] = (output[key] || 0) + count;
    }
  }

  // Older saves only had total unlocked counts. When variant records exist,
  // the base count is the remaining total after non-base variants; never add
  // the full unlocked total again or every mutation roll gets duplicated.
  const nonBaseTotals = {};
  for (const [key, count] of Object.entries(output)) {
    const parsed = parseVariantKey(key);
    if (!parsed || !parsed.mutations.length) continue;
    const cardId = normalizeCardId(parsed.cardId);
    nonBaseTotals[cardId] = (nonBaseTotals[cardId] || 0) + count;
  }

  for (const [rawCardId, rawCount] of Object.entries(unlocked || {})) {
    const cardId = normalizeCardId(rawCardId);
    const count = Math.max(0, Math.floor(Number(rawCount) || 0));
    if (!cardId || !count) continue;
    const baseKey = canonicalVariantKey(cardId, []);
    const remainingBase = Math.max(0, count - (nonBaseTotals[cardId] || 0));
    if (remainingBase > 0) output[baseKey] = Math.max(output[baseKey] || 0, remainingBase);
  }

  return output;
}

function normalizeWeatherEntries(parsedWeather, gameSeconds) {
  if (!Array.isArray(parsedWeather?.active)) return [];
  return parsedWeather.active
    .filter(entry => entry && WEATHER_BY_ID[window.WeatherSystem.canonicalId(entry.weatherId)] && Number.isFinite(Number(entry.expiresAt)))
    .map(entry => ({
      weatherId: window.WeatherSystem.canonicalId(entry.weatherId),
      startedAt: Number(entry.startedAt) || Math.max(0, Number(entry.expiresAt) - WEATHER_CONFIG.WEATHER_DURATION_SECONDS),
      expiresAt: Number(entry.expiresAt)
    }))
    .filter(entry => entry.expiresAt > gameSeconds);
}

function normalizeState(parsed = {}) {
  const defaults = cloneDefaultState();

  // Schema-safe merge: preserve known progress and any forward-compatible
  // fields introduced by future builds instead of reconstructing a fresh save.
  const normalized = {
    ...defaults,
    upgrades: {
      ...defaults.upgrades,
      ...(parsed.upgrades && typeof parsed.upgrades === "object" ? parsed.upgrades : {})
    },
    weather: { ...defaults.weather }
  };

  Object.assign(normalized,window.CardSkinSystem.normalise(parsed));
  normalized.hextechUnlocks=Object.fromEntries(Object.entries(parsed.hextechUnlocks||{}).filter(([id,v])=>v===true&&getCardById(id)?.hextechExclusive));
  normalized.godValleyReceipt=/^[a-f0-9]{32}$/.test(parsed.godValleyReceipt||'')?String(parsed.godValleyReceipt):'';
  normalized.hextechReceipt=typeof parsed.hextechReceipt==='string'&&/^[a-f0-9]{32}$/.test(parsed.hextechReceipt)?parsed.hextechReceipt:'';
  normalized.schemaVersion = SAVE_SCHEMA_VERSION;
  normalized.teamLoadouts = window.StorageSystem.normalizeTeamLoadouts(parsed.teamLoadouts);
  normalized.cardLocks = Object.fromEntries(Object.entries(parsed.cardLocks||{}).filter(([id,locked])=>locked===true&&getCardById(id)).map(([id])=>[id,true]));
  normalized.akatsukiCardReceipt = typeof parsed.akatsukiCardReceipt==='string'&&/^[a-zA-Z0-9_-]{0,100}$/.test(parsed.akatsukiCardReceipt)?parsed.akatsukiCardReceipt:'';
  normalized.raidCardReceipts = Object.fromEntries(Object.entries(parsed.raidCardReceipts||{}).filter(([id,value])=>window.RaidSystem.REWARD_CARDS.includes(id)&&typeof value==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(value)));
  normalized.riftCardReceipt = typeof parsed.riftCardReceipt==='string'&&/^[a-zA-Z0-9_-]{0,100}$/.test(parsed.riftCardReceipt)?parsed.riftCardReceipt:'';
  normalized.arenaTeams = window.ArenaLoadouts.normalize(parsed.arenaTeams);
  normalized.trainingDummyRewardReceipt = typeof parsed.trainingDummyRewardReceipt==='string'&&/^[a-zA-Z0-9_-]{0,100}$/.test(parsed.trainingDummyRewardReceipt)?parsed.trainingDummyRewardReceipt:'';

  normalized.totalRolls = Number.isFinite(Number(parsed.totalRolls))
    ? Math.max(0, Math.floor(Number(parsed.totalRolls)))
    : defaults.totalRolls;
  normalized.currency = Number.isFinite(Number(parsed.currency))
    ? Math.max(0, Math.floor(Number(parsed.currency)))
    : defaults.currency;

  normalized.experience = Number.isFinite(Number(parsed.experience))
    ? Math.max(0, Math.floor(Number(parsed.experience)))
    : 0;

  normalized.autochessRank = window.AutoChessRanked.normalise(parsed.autochessRank);
  normalized.autochess_profile_stats = window.AutoChessProfile.normalise(parsed.autochess_profile_stats,normalized.autochessRank);

  normalized.battleDropRateBonus = Number.isFinite(Number(parsed.battleDropRateBonus))
    ? Math.max(0, Math.min(100, Number(parsed.battleDropRateBonus)))
    : 0;

  normalized.spookyRewardReceipt=typeof parsed.spookyRewardReceipt==='string'&&/^[a-zA-Z0-9_-]{0,100}$/.test(parsed.spookyRewardReceipt)?parsed.spookyRewardReceipt:'';
  normalized.achievementRewardReceipts = Object.fromEntries(
    Object.entries(parsed.achievementRewardReceipts || {}).filter(([id, claimed]) => /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(id) && !['__proto__', 'constructor', 'prototype'].includes(id) && claimed === true)
  );
  normalized.cardProgress = mergeLegacyPlayerCardProgress(parsed, normalizeCardProgressRecords(parsed.cardProgress || parsed.cardLevels || parsed.levels));
  normalized.migrations = Object.fromEntries(Object.entries(parsed.migrations || {}).filter(([id, done]) => /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(id) && !['__proto__', 'constructor', 'prototype'].includes(id) && typeof done === 'boolean'));

  const rawUnlockedSource = (
    parsed.unlocked &&
    typeof parsed.unlocked === "object"
  ) ? parsed.unlocked : parsed.unlockedCards;

  normalized.unlocked = {};

  // Support both canonical object saves and older array-style unlockedCards.
  if (Array.isArray(rawUnlockedSource)) {
    for (const rawId of rawUnlockedSource) {
      const cardId = normalizeCardId(rawId);
      if (!cardId) continue;
      normalized.unlocked[cardId] = (normalized.unlocked[cardId] || 0) + 1;
    }
  } else if (rawUnlockedSource && typeof rawUnlockedSource === "object") {
    for (const [rawId, rawCount] of Object.entries(rawUnlockedSource)) {
      const cardId = normalizeCardId(rawId);
      const count = rawCount === true ? 1 : Math.max(0, Math.floor(Number(rawCount) || 0));
      if (cardId && count > 0) {
        normalized.unlocked[cardId] = Math.max(normalized.unlocked[cardId] || 0, count);
      }
    }
  }

  delete normalized.unlockedCards;

  // Normalize all legacy inventory layouts (array or object) into one stable
  // cardId + mutation keyed object. This is deliberately type-safe so number
  // IDs and string IDs converge to the same persistent key.
  normalized.inventory = normalizeInventoryRecords(parsed.inventory);

  // Inventory is a first-class ownership source. Any positive-count entry
  // must immediately repair the parent unlocked record using a normalized ID.
  // This is the critical guard against old numeric/string ID desyncs.
  for (const entry of Object.values(normalized.inventory)) {
    const cardId = normalizeCardId(entry?.cardId ?? entry?.id);
    const count = Math.max(0, Math.floor(Number(entry?.count) || 0));
    if (!cardId || count <= 0) continue;
    normalized.unlocked[cardId] = Math.max(normalized.unlocked[cardId] || 0, count);
  }

  // Inventory entries are ownership records too. Merge exact variants by
  // maximum, not addition, so legacy saves are repaired without duplicating
  // the same physical copies.
  const inventoryMutationRecords = {};
  for (const entry of Object.values(normalized.inventory)) {
    const cardId = normalizeCardId(entry?.cardId ?? entry?.id);
    if (!cardId) continue;
    const mutationIds = Array.isArray(entry?.mutationIds) ? entry.mutationIds : [];
    const key = inventoryVariantKey(cardId, mutationIds);
    const count = Math.max(0, Math.floor(Number(entry?.count) || 0));
    if (count > 0) inventoryMutationRecords[key] = Math.max(inventoryMutationRecords[key] || 0, count);
  }

  const mergedRawMutations = {};
  for (const [key, count] of Object.entries(parsed.mutations || {})) {
    const parsedVariant = parseVariantKey(String(key));
    const safeCount = Math.max(0, Math.floor(Number(count) || 0));
    if (!parsedVariant || safeCount <= 0) continue;
    const canonicalKey = inventoryVariantKey(parsedVariant.cardId, parsedVariant.mutations.map(mutation => mutation.id));
    mergedRawMutations[canonicalKey] = Math.max(mergedRawMutations[canonicalKey] || 0, safeCount);
  }
  for (const [key, count] of Object.entries(inventoryMutationRecords)) {
    mergedRawMutations[key] = Math.max(mergedRawMutations[key] || 0, count);
  }

  normalized.mutations = migrateMutationRecords(mergedRawMutations, normalized.unlocked);

  // Mutation variants can outlive a parent unlocked count in old saves.
  // Reconstruct the parent count from the canonical variants before saving.
  const mutationTotalsByCard = {};
  for (const [variantKey, rawCount] of Object.entries(normalized.mutations)) {
    const parsedVariant = parseVariantKey(String(variantKey));
    const count = Math.max(0, Math.floor(Number(rawCount) || 0));
    if (!parsedVariant || count <= 0) continue;
    const cardId = normalizeCardId(parsedVariant.cardId);
    mutationTotalsByCard[cardId] = (mutationTotalsByCard[cardId] || 0) + count;
  }
  for (const [cardId, variantCount] of Object.entries(mutationTotalsByCard)) {
    normalized.unlocked[cardId] = Math.max(normalized.unlocked[cardId] || 0, variantCount);
  }

  // Inventory totals are another ownership proof. Never let an inventory-only
  // copy render as locked after a save/load cycle.
  for (const entry of Object.values(normalized.inventory)) {
    const cardId = normalizeCardId(entry?.cardId ?? entry?.id);
    const count = Math.max(0, Math.floor(Number(entry?.count) || 0));
    if (cardId && count > 0) {
      normalized.unlocked[cardId] = Math.max(normalized.unlocked[cardId] || 0, count);
    }
  }

  normalized.equipment = Array.isArray(parsed.equipment) ? [...parsed.equipment] : [];
  normalized.dropChance = Math.max(0, Math.min(20, Number(parsed.dropChance) || 0));

  normalized.upgrades.rollSpeed = Math.min(
    SPEED_MAX_LEVEL,
    Math.max(0, Math.floor(Number(parsed.upgrades?.rollSpeed) || 0))
  );
  normalized.upgrades.luck = Math.min(
    LUCK_MAX_LEVEL,
    Math.max(0, Math.floor(Number(parsed.upgrades?.luck) || 0))
  );
  normalized.upgrades.expMulti = Math.min(
    EXP_MULTI_MAX_LEVEL,
    Math.max(0, Math.floor(Number(parsed.upgrades?.expMulti ?? parsed.upgrades?.experienceMultiplier) || 0))
  );
  normalized.upgrades.coinMulti = Math.min(
    COIN_MULTI_MAX_LEVEL,
    Math.max(0, Math.floor(Number(parsed.upgrades?.coinMulti ?? parsed.upgrades?.moneyMultiplier) || 0))
  );

  normalized.lastResultId = parsed.lastResultId != null
    ? normalizeCardId(parsed.lastResultId) || null
    : null;

  const weather = parsed.weather && typeof parsed.weather === "object" ? parsed.weather : {};
  const hasSeconds = Number.isFinite(Number(weather.gameSeconds));
  const legacyMinutes = Number(weather.gameMinutes);
  normalized.weather.gameSeconds = hasSeconds
    ? Math.max(0, Number(weather.gameSeconds))
    : Number.isFinite(legacyMinutes)
      ? Math.max(0, legacyMinutes * 60)
      : 0;

  const hasLegacyMinutes = !hasSeconds && Number.isFinite(legacyMinutes);
  if (hasLegacyMinutes && Array.isArray(weather.active)) {
    normalized.weather.active = weather.active
      .filter(entry => entry && WEATHER_BY_ID[window.WeatherSystem.canonicalId(entry.weatherId)] && Number.isFinite(Number(entry.expiresAt)))
      .map(entry => ({
        weatherId: window.WeatherSystem.canonicalId(entry.weatherId),
        startedAt: Number(entry.startedAt) * 60,
        expiresAt: Number(entry.expiresAt) * 60
      }))
      .filter(entry => entry.expiresAt > normalized.weather.gameSeconds);
  } else {
    normalized.weather.active = normalizeWeatherEntries(weather, normalized.weather.gameSeconds);
  }

  // Legacy weather aliases describe the same active weather, never two buffs.
  const activeById = new Map();
  for (const entry of normalized.weather.active) if (!activeById.has(entry.weatherId) || activeById.get(entry.weatherId).expiresAt < entry.expiresAt) activeById.set(entry.weatherId,entry);
  normalized.weather.active = [...activeById.values()];

  const savedSchedulerSecond = Number(weather.lastSchedulerSecond);
  const legacySchedulerMinute = Number(weather.lastSchedulerMinute);
  normalized.weather.lastSchedulerSecond = Number.isFinite(savedSchedulerSecond)
    ? Math.floor(savedSchedulerSecond / WEATHER_CONFIG.WEATHER_CHECK_INTERVAL_SECONDS) * WEATHER_CONFIG.WEATHER_CHECK_INTERVAL_SECONDS
    : Number.isFinite(legacySchedulerMinute)
      ? Math.floor((legacySchedulerMinute * 60) / WEATHER_CONFIG.WEATHER_CHECK_INTERVAL_SECONDS) * WEATHER_CONFIG.WEATHER_CHECK_INTERVAL_SECONDS
      : Math.floor(normalized.weather.gameSeconds / WEATHER_CONFIG.WEATHER_CHECK_INTERVAL_SECONDS) * WEATHER_CONFIG.WEATHER_CHECK_INTERVAL_SECONDS;

  const savedRealTimestamp = Number(weather.lastRealTimestamp);
  normalized.weather.lastRealTimestamp = Number.isFinite(savedRealTimestamp)
    ? savedRealTimestamp
    : Date.now();

  return normalized;
}

function parseStoredSave(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;

    // A save is considered structurally valid when it contains at least one
    // persistent player-state field. This prevents a malformed/empty payload
    // from wiping a valid legacy save during migration.
    const hasKnownField = [
      "totalRolls",
      "currency",
      "experience",
      "battleDropRateBonus",
      "dropChance",
      "cardProgress",
      "cardLevels",
      "unlocked",
      "unlockedCards",
      "mutations",
      "inventory",
      "upgrades",
      "weather"
    ].some(key => Object.prototype.hasOwnProperty.call(parsed, key));

    return hasKnownField ? parsed : null;
  } catch (error) {
    console.warn("Save data could not be parsed.", error);
    return null;
  }
}

function loadState() {
  try {
    // Primary key is authoritative once it exists and parses successfully.
    const primary = parseStoredSave(LocalSave.read(STORAGE_KEY));
    if (primary) {
      const loaded = normalizeState(primary);loaded.migrations.cardLevelCap100=true;
      if(!primary.migrations?.cardLevelCap100||Object.values(primary.cardProgress||{}).some(v=>Number(v?.level)>CARD_LEVEL_MAX)){
        try{LocalSave.write(STORAGE_KEY,compactAccount(loaded));window.CloudSaveSystem?.markDirty();}catch(error){console.warn('Card cap migration will be saved on the next successful save.',error);}
      }
      // A different legacy save is left in place; only remove a verified
      // duplicate of the authoritative account.
      try{
        const alias=LocalSave.read(LEGACY_STORAGE_KEYS[0]),legacy=parseStoredSave(alias);
        if(legacy&&LocalSave.durability==='device'){
          const other=normalizeState(legacy);other.migrations.cardLevelCap100=true;
          if(window.OnlineUtils.stable(compactAccount(other))===window.OnlineUtils.stable(compactAccount(loaded)))LocalSave.retireLegacy();
        }
      }catch(_){}
      return loaded;
    }

    // One-way migration from the previous deployed key prevents progress wipes
    // when this new static storage namespace is introduced.
    for (const legacyKey of LEGACY_STORAGE_KEYS) {
      const legacy = parseStoredSave(LocalSave.read(legacyKey));
      if (!legacy) continue;

      const migrated = normalizeState(legacy);
      try {
        if(LocalSave.write(STORAGE_KEY,compactAccount(migrated))==='device')LocalSave.retireLegacy();
      } catch (migrationError) {
        console.warn("Save migration could not be written:", migrationError);
      }
      return migrated;
    }

    return cloneDefaultState();
  } catch (error) {
    console.warn("Save data could not be read. Starting fresh.", error);
    return cloneDefaultState();
  }
}

function compactAccount(source, includeLast=true){
  const clean={schemaVersion:SAVE_SCHEMA_VERSION};
  for(const [key,fallback] of Object.entries(defaultState)){
    if(['schemaVersion','weather','cardProgress','upgrades'].includes(key)||(!includeLast&&key==='lastResultId')||!hasOwn(source,key))continue;
    const value=source[key];
    if(value===fallback||value&&fallback&&typeof value==='object'&&typeof fallback==='object'&&Object.keys(value).length===Object.keys(fallback).length&&
       window.OnlineUtils.stable(value)===window.OnlineUtils.stable(fallback))continue;
    clean[key]=value;
  }
  // An Lv.1 / 0 EXP record can still mark a card as previously discovered
  // after its last copy was sold.
  if(Object.keys(source.cardProgress||{}).length)clean.cardProgress=source.cardProgress;
  const upgrades=Object.entries(source.upgrades||{}).filter(([key,value])=>hasOwn(defaultState.upgrades,key)&&value!==defaultState.upgrades[key]);
  if(upgrades.length)clean.upgrades=Object.fromEntries(upgrades);
  const w=source.weather||{};
  clean.weather=Object.fromEntries(['gameSeconds','lastRealTimestamp','lastSchedulerSecond','active'].map(key=>[key,w[key]]));
  // The authoritative variant counts recreate the runtime inventory rows.
  // Preserve a higher legacy inventory count if the two ever disagree.
  const extra=Object.entries(source.inventory||{}).filter(([key,row])=>Number(row?.count)>Number(source.mutations?.[key]||0));
  if(extra.length)clean.inventory=Object.fromEntries(extra.map(([key,row])=>[key,{cardId:row.cardId??row.id,mutationIds:row.mutationIds,count:row.count}]));
  return clean;
}

function saveState(canonicalOwnership = false, progressChanged = true, context = null) {
  const simulationBlocked=isSimulationActive()&&!(context===AUTO_CHESS_REWARD_SAVE&&window.AutoChessView?.active&&!window.SandboxSystem?.active&&!window.PvPSystem?.active);
  if (window.ShopBulkSystem?.blocked || window.InfinitySystem?.blocked || isImportingSave || simulationBlocked || window.EquipmentSystem?.blocked || window.ExpFoodSystem?.blocked) return false;
  try {
    // Rolls already update all three canonical ownership stores together.
    if (!canonicalOwnership) syncOwnershipRecords();
    LocalSave.write(STORAGE_KEY, compactAccount(state));
    if(progressChanged)window.CloudSaveSystem?.markDirty();
    return true;
  } catch (error) {
    if(Date.now()-lastLocalSaveWarning>60000){lastLocalSaveWarning=Date.now();console.warn('Could not save local progress.',error);}
    return false;
  }
}

// Stable public persistence aliases. Both paths use the same canonical ID
// sanitizer so future UI code cannot bypass the repaired save/load flow.
function saveGame(context = null) {
  return saveState(false,true,context);
}

function loadGame() {
  state = loadState();
  syncOwnershipRecords();
  saveState(true);
  return state;
}

// ============================================================
// ECONOMY
// ============================================================

function getMaximumBaseLuck() {
  return 1 + state.upgrades.luck * LUCK_FACTOR + (window.AchievementSystem?.getLuckBonus(state.achievementRewardReceipts) || 0);
}
function getLuckMultiplier() {
  const base=window.SettingsSystem.baseLuck(getMaximumBaseLuck());
  return (base + getWeatherBonus("luck") + (window.EquipmentSystem?.bonuses().luck || 0) + (window.QuestsSystem?.bonus("luck") || 0)) * (window.InventorySystem?.multiplier("luck") || 1);
}

function getCooldownMs() {
  return BASE_COOLDOWN_MS / ((1 + state.upgrades.rollSpeed * SPEED_FACTOR + getWeatherBonus("rollSpeed")) * (window.InventorySystem?.multiplier("speed") || 1) * (1 + (window.EquipmentSystem?.bonuses().rollSpeed || 0)) * (1 + (window.AchievementSystem?.getSpeedBonus(state.achievementRewardReceipts)||0)));
}

function getUpgradeCost(baseCost, level) {
  return Math.floor(baseCost * Math.pow(1.65, level));
}

function calculateCardReward(chance) {
  return Math.floor(10 * Math.pow(chance, 0.45));
}

function formatCurrency(value) {
  const amount = Math.max(0, Math.floor(value));
  if (amount >= 1_000_000_000) return `💵 ${(amount / 1_000_000_000).toFixed(1).replace(/\.0$/, "")}B`;
  if (amount >= 1_000_000) return `💵 ${(amount / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (amount >= 1_000) return `💵 ${(amount / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  return `💵 ${amount.toLocaleString("vi-VN")}`;
}

function formatCooldown(ms) {
  return `${(Math.max(0, ms) / 1000).toFixed(2)}s`;
}

// ============================================================
// REAL-TIME CLOCK + WEATHER - OWNED BY GLOBAL TICK ONLY
// ============================================================

function getWeatherByReference(reference) {
  if (!reference) return null;
  const raw = String(reference).trim().toLowerCase();
  const normalized = window.WeatherSystem.canonicalId(raw);
  return WEATHERS.find(weather => (
    weather.id.toLowerCase() === normalized ||
    weather.name.toLowerCase() === normalized
  )) || null;
}

let weatherViewCache={key:'',entries:[],definitions:[],bonuses:{}};
function getActiveWeatherEntries() {
  const key=state.weather.active.map(entry=>entry.weatherId+':'+entry.expiresAt).join('|');
  if(weatherViewCache.key!==key){
    const entries=state.weather.active.filter(entry=>WEATHER_BY_ID[entry.weatherId]).slice().sort((a,b)=>a.expiresAt-b.expiresAt);
    const definitions=entries.map(entry=>WEATHER_BY_ID[entry.weatherId]),bonuses={};
    for(const weather of definitions)for(const [stat,value]of Object.entries(weather.buffs||{}))bonuses[stat]=(bonuses[stat]||0)+(Number(value)||0);
    weatherViewCache={key,entries,definitions,bonuses};
  }
  return weatherViewCache.entries;
}
function getActiveWeatherDefinitions() {
  pruneExpiredWeathers();getActiveWeatherEntries();return weatherViewCache.definitions;
}

function isWeatherActive(reference) {
  const weather = getWeatherByReference(reference);
  return Boolean(weather && state.weather.active.some(entry => entry.weatherId === weather.id));
}

function getWeatherRemainingSeconds(entry) {
  return Math.max(0, entry.expiresAt - state.weather.gameSeconds);
}

function formatGameClock(gameSeconds) {
  const totalSeconds = Math.max(0, Math.floor(gameSeconds));
  const hours = Math.floor(totalSeconds / 3600) % 24;
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function formatWeatherCountdown(seconds) {
  const safe = Math.max(0, Math.ceil(seconds));
  if (safe >= 60) {
    const mins = Math.floor(safe / 60);
    const secs = safe % 60;
    return secs ? `${mins}m ${secs}s` : `${mins}m`;
  }
  return `${safe}s`;
}

function pruneExpiredWeathers() {
  if(!state.weather.active.some(entry=>entry.expiresAt<=state.weather.gameSeconds))return false;
  state.weather.active=state.weather.active.filter(entry=>entry.expiresAt>state.weather.gameSeconds);return true;
}

function chooseWeatherByTier() {
  const roll = Math.random();
  let cursor = 0;
  for (const tier of Object.values(WEATHER_TIERS)) {
    cursor += tier.chance;
    if (roll < cursor) {
      const ids = tier.weatherIds.filter(id => WEATHER_BY_ID[id]);
      return WEATHER_BY_ID[ids[Math.floor(Math.random() * ids.length)]] || null;
    }
  }
  return null;
}

function triggerWeatherRoll(eventSecond) {
  state.weather.lastSchedulerSecond = eventSecond;
  if (Math.random() >= Math.min(1, WEATHER_CONFIG.WEATHER_TRIGGER_CHANCE + (window.EquipmentSystem?.bonuses().weather || 0))) return false;

  const weather = chooseWeatherByTier();
  if (!weather) return false;

  const expiresAt = eventSecond + WEATHER_CONFIG.WEATHER_DURATION_SECONDS;
  const existing = state.weather.active.find(entry => entry.weatherId === weather.id);

  if (existing) {
    existing.startedAt = eventSecond;
    existing.expiresAt = Math.max(existing.expiresAt, expiresAt);
  } else {
    state.weather.active.push({
      weatherId: weather.id,
      startedAt: eventSecond,
      expiresAt
    });
  }

  window.QuestsSystem?.record('weather',{id:`${weather.id}_${eventSecond}`,weatherId:weather.id,tier:weather.tier,gameSecond:eventSecond});
  showWeatherToast(weather);
  return true;
}

function processWeatherScheduler() {
  const interval = WEATHER_CONFIG.WEATHER_CHECK_INTERVAL_SECONDS;
  const crossedBoundary = Math.floor(state.weather.gameSeconds / interval) * interval;
  const lastProcessed = state.weather.lastSchedulerSecond;
  if (crossedBoundary <= lastProcessed) return false;

  let changed = false;
  for (let second = lastProcessed + interval; second <= crossedBoundary; second += interval) {
    changed = triggerWeatherRoll(second) || changed;
  }
  return changed;
}

function advanceGameClock(deltaSeconds) {
  if (!(deltaSeconds > 0)) return { weatherChanged: false, expired: false };

  // Exactly 1 real-world second -> 1 game second.
  state.weather.gameSeconds += deltaSeconds;
  window.QuestsSystem?.tick(state.weather.gameSeconds,false);
  const weatherChanged = processWeatherScheduler();
  const expired = pruneExpiredWeathers();
  return { weatherChanged, expired };
}

function syncGameClockToNow() {
  const now = Date.now();
  const previous = Number(state.weather.lastRealTimestamp);
  const deltaSeconds = Number.isFinite(previous)
    ? Math.max(0, (now - previous) / 1000)
    : 0;

  if (deltaSeconds > 0) advanceGameClock(deltaSeconds);
  state.weather.lastRealTimestamp = now;
}

function renderClockAndWeather(force = false) {
  const renderedSecond = Math.floor(state.weather.gameSeconds);
  // These render calls are intentionally invoked from every global tick.
  // The second-level guard only avoids unnecessary text churn.
  if (force || renderedSecond !== lastClockSecondRendered) {
    lastClockSecondRendered = renderedSecond;
    setCachedText(els.gameClock, formatGameClock(state.weather.gameSeconds));
    setCachedText(els.gameClockStatus, '1:1 REAL TIME');
  }
  renderWeatherHud(force);
  window.BattleWeatherHud?.render();
}

function renderWeatherHud(force = false) {
  if (!els.activeWeatherList) return;

  const entries = getActiveWeatherEntries();
  const signature = [
    ...entries.map(entry => entry.weatherId)
  ].join("|");

  if (!force && signature === weatherHudSignature) {
    for (const entry of entries) setCachedText(weatherHudTimers.get(entry.weatherId), formatWeatherCountdown(getWeatherRemainingSeconds(entry)));
    return;
  }
  weatherHudSignature = signature;
  weatherHudTimers.clear();
  els.activeWeatherList.innerHTML = "";
  if (els.weatherHudEmpty) els.weatherHudEmpty.textContent = entries.length ? `${entries.length} ACTIVE` : "Normal";
  if (!entries.length) return;

  for (const entry of entries) {
    const weather = WEATHER_BY_ID[entry.weatherId];
    if (!weather) continue;

    const chip = document.createElement("div");
    chip.className = "weather-chip";
    chip.style.setProperty("--weather-color", weather.color);
    const tier = WEATHER_TIERS[weather.tier];
    chip.title = `${window.WeatherSystem.describe(weather)}\n${weather.mutation.description} • Mutation success: ${(window.MutationSystem.successChance(weather,window.EquipmentSystem?.mutationMultiplier()||1)*100).toFixed(2).replace(/\.?0+$/,'')}%`;

    chip.innerHTML = `
      <span class="weather-chip__icon">${weather.icon}</span>
      <span class="weather-chip__body">
        <span class="weather-chip__headline"><strong>${escapeHtml(weather.name)}</strong><span class="weather-chip__buffs">${escapeHtml(window.WeatherSystem.describe(weather))}</span></span>
        <small>${escapeHtml(tier?.name || "Special")} • ${escapeHtml(weather.mutation.name)}</small>
      </span>
      <strong class="weather-chip__timer">${formatWeatherCountdown(getWeatherRemainingSeconds(entry))}</strong>
    `;

    weatherHudTimers.set(entry.weatherId, chip.querySelector('.weather-chip__timer'));
    els.activeWeatherList.appendChild(chip);
  }
}

function showWeatherToast(weather) {
  if (!els.rewardToast) return;
  clearTimeout(toastTimer);
  els.rewardToast.textContent = `${weather.icon} ${weather.name} • ${weather.mutation.name}`;
  els.rewardToast.classList.remove("show");
  void els.rewardToast.offsetWidth;
  els.rewardToast.classList.add("show");
  toastTimer = window.setTimeout(() => els.rewardToast.classList.remove("show"), 1500);
}

// ============================================================
// COOLDOWN - AUTHORITATIVE BOOLEAN + TIMESTAMP
// ============================================================

function setCachedText(node, value) {
  if (window.RollPerformanceSystem) window.RollPerformanceSystem.text(node, value);
  else if (node && node.textContent !== value) node.textContent = value;
}
function setCooldownProgress(progress) {
  const node = els.cooldownProgress; if (!node) return;
  const transform = `scaleX(${Math.max(0, Math.min(100, progress)) / 100})`;
  if (node.style.transform !== transform) node.style.transform = transform;
}
function renderCooldownUI(now = Date.now()) {
  const hidden = window.RollViewSystem?.enabled === true;
  const baseMs = getCooldownMs();
  if (els.rollButton) {
    if (els.rollButton.disabled !== isCooldownActive) els.rollButton.disabled = isCooldownActive;
    const aria = String(isCooldownActive);
    if (els.rollButton.getAttribute('aria-disabled') !== aria) els.rollButton.setAttribute('aria-disabled', aria);
  }
  if (els.cooldownProgress && els.cooldownProgress.classList.contains('is-static') !== hidden) els.cooldownProgress.classList.toggle('is-static', hidden);
  if (hidden) {
    // One stationary transform, no animation frames or per-tick width writes.
    setCooldownProgress(100);
    const interval = formatCooldown(isCooldownActive ? cooldownDurationMs : baseMs);
    setCachedText(els.cooldownValue, interval);
    setCachedText(els.cooldownLabel, isCooldownActive || isAutoRolling ? interval : 'READY');
    setCachedText(els.cooldownHint, 'Hidden rolling • fixed interval');
    return;
  }
  const remainingMs = isCooldownActive ? Math.max(0, cooldownUntil - now) : 0;
  const progress = isCooldownActive && cooldownDurationMs > 0 ? Math.min(100, Math.max(0, ((cooldownDurationMs - remainingMs) / cooldownDurationMs) * 100)) : 100;
  setCooldownProgress(progress);
  setCachedText(els.cooldownLabel, isCooldownActive ? formatCooldown(remainingMs) : 'READY');
  setCachedText(els.cooldownHint, isCooldownActive ? `Next roll in ${formatCooldown(remainingMs)}` : 'Cooldown complete');
  setCachedText(els.cooldownValue, formatCooldown(isCooldownActive ? remainingMs : baseMs));
}

let cooldownVisualFrame = null;

function requestVisualFrame(callback) {
  return typeof window.requestAnimationFrame === "function"
    ? window.requestAnimationFrame(callback)
    : window.setTimeout(callback, 16);
}

function cancelVisualFrame(handle) {
  if (handle === null || handle === undefined) return;
  if (typeof window.cancelAnimationFrame === "function") window.cancelAnimationFrame(handle);
  else window.clearTimeout(handle);
}

function stopCooldownVisualLoop() {
  if (cooldownVisualFrame !== null) {
    cancelVisualFrame(cooldownVisualFrame);
    cooldownVisualFrame = null;
  }
}

function runCooldownVisualLoop() {
  stopCooldownVisualLoop();
  if (window.RollViewSystem?.enabled) return;
  const frame = () => {
    if (window.RollViewSystem?.enabled) { cooldownVisualFrame = null; return; }
    if (!isCooldownActive) {
      setCooldownProgress(100);
      cooldownVisualFrame = null;
      return;
    }
    const now = Date.now();
    const remainingMs = Math.max(0, cooldownUntil - now);
    const progress = cooldownDurationMs > 0
      ? Math.min(100, Math.max(0, ((cooldownDurationMs - remainingMs) / cooldownDurationMs) * 100))
      : 100;
    setCooldownProgress(progress);
    if (remainingMs > 0) cooldownVisualFrame = requestVisualFrame(frame);
    else cooldownVisualFrame = null;
  };
  cooldownVisualFrame = requestVisualFrame(frame);
}

function clearCooldownExpiryTimer() {
  if (cooldownExpiryTimer !== null) {
    window.clearTimeout(cooldownExpiryTimer);
    cooldownExpiryTimer = null;
  }
}

function completeCooldown(force = false) {
  if (!isCooldownActive) return false;
  const now = Date.now();
  if (!force && now < cooldownUntil) {
    renderCooldownUI(now);
    return false;
  }

  isCooldownActive = false;
  cooldownUntil = 0;
  cooldownDurationMs = 0;
  clearCooldownExpiryTimer();
  stopCooldownVisualLoop();

  // Immediate Auto-Roll on cooldown expiration. The global tick also checks
  // this condition, so a throttled browser cannot strand Auto Roll.
  if (isAutoRolling && attemptAutoRoll()) return true;
  renderCooldownUI(now);
  return true;
}

function startCooldown() {
  clearCooldownExpiryTimer();
  cooldownDurationMs = Math.max(1, getCooldownMs());
  cooldownUntil = Date.now() + cooldownDurationMs;
  isCooldownActive = true;
  renderCooldownUI(Date.now());
  runCooldownVisualLoop();

  cooldownExpiryTimer = window.setTimeout(() => completeCooldown(), cooldownDurationMs + 10);
}

// ============================================================
// RNG + MUTATIONS
// ============================================================

function isCardRollUnlocked(card) {
  if(card.hextechExclusive&&state.hextechUnlocks?.[card.id]!==true)return false;
  if (card.treasureOnly || card.evolutionOnly || card.riftOnly || card.capsuleOnly || card.raidOnly || card.bossEventOnly || !(Number(card.chance) > 0)) return false;
  if(card.spookyExclusive&&!window.SpookySystem.unlocked())return false;
  return !card.unlockRequirement || window.AchievementSystem?.isUnlocked(card.unlockRequirement) || state.achievementRewardReceipts?.[card.unlockRequirement] === true;
}

function isCardWeatherAvailable(card) {
  if (card.towerType === 'normal' && card.unlockRequirement) return getActiveWeatherDefinitions().length === 0;
  const weather = card.requiredWeathers || (card.requiredWeather ? [card.requiredWeather] : []);
  return !weather.length || weather.some(name => isWeatherActive(name === 'Mangekyo' ? 'Tsukuyomi' : name));
}
function buildEligibleRollPool() {
  return [...ALL_CARDS]
    .filter(card => isCardRollUnlocked(card) && isCardWeatherAvailable(card))
    .sort((a, b) => b.chance - a.chance);
}

function getSortedCardsForRolling() {
  const cache = window.RollPerformanceSystem;
  if (!cache) return buildEligibleRollPool();
  const key = getActiveWeatherDefinitions().map(weather => weather.id).sort().join(',') + '|' + cache.unlockKey(isCardRollUnlocked);
  return cache.pool(key, buildEligibleRollPool);
}

function getEffectiveChance(card, luck = getLuckMultiplier()) {
  return Math.max(0.000001, card.chance / luck);
}

function drawCardFromPool() {
  const luck = getLuckMultiplier();
  for (const card of getSortedCardsForRolling()) {
    const effectiveChance = getEffectiveChance(card, luck);
    const hitProbability = Math.min(1, 1 / effectiveChance);
    if (Math.random() < hitProbability) {
      return { card, effectiveChance, score: hitProbability };
    }
  }
  return { card: null, effectiveChance: null, score: 0 };
}

function rollMutations() {
  return window.MutationSystem.roll(getActiveWeatherDefinitions(), Math.random, window.EquipmentSystem?.mutationMultiplier() || 1);
}
function getWeatherBonus(stat) {
  getActiveWeatherDefinitions(); return weatherViewCache.bonuses[stat] || 0;
}

function getVariantKey(cardId, mutations) {
  return canonicalVariantKey(normalizeCardId(cardId), normalizeCardMutations(mutations));
}

function parseVariantKey(key) {
  const safeKey = String(key ?? "");
  const separator = safeKey.indexOf("|");
  if (separator < 0) return null;

  const cardId = normalizeCardId(safeKey.slice(0, separator));
  const raw = safeKey.slice(separator + 1);
  const ids = normalizeCardMutations(raw === "base" ? [] : raw);

  return {
    key: canonicalVariantKey(cardId, ids),
    cardId,
    mutationIds: ids,
    mutations: ids.map(id => MUTATION_BY_ID?.[id]).filter(Boolean)
  };
}

function normalizeMutationObjects(rawMutations) {
  const ids = normalizeCardMutations(rawMutations);
  return ids.map(id => MUTATION_BY_ID?.[id]).filter(Boolean);
}

function getMutationMultiplier(mutations) {
  return normalizeMutationObjects(mutations)
    .reduce((multiplier, mutation) => multiplier * (Number(mutation?.multiplier) || 1), 1);
}

function getDisplayCard(card, mutations = [], previewLevel = null) {
  const safeMutations = normalizeMutationObjects(mutations);
  const mutationMultiplier = getMutationMultiplier(safeMutations);
  const mutationStats = window.MutationSystem.factors(safeMutations);
  const levelInfo = getCardLevelInfo(card);
  const levelMultiplier = previewLevel === null ? getCardLevelStatMultiplier(card) : window.CardLevelSystem.statMultiplier(previewLevel);
  const prefix = safeMutations
    .map(mutation => String(mutation?.name || ""))
    .filter(Boolean)
    .map(name => `[${name}]`)
    .join(" ");
  const statPotential=window.StatPotential.snapshot(card?.id);
  const {hp,atk}=window.StatPotential.statsAt(card,levelMultiplier,mutationStats,statPotential);
  return {
    name: prefix ? `${prefix} ${String(card?.name || "Unknown Card")}` : String(card?.name || "Unknown Card"),
    hp,atk,statPotential,
    reward: Math.max(0, Math.floor(calculateCardReward(Number(card?.chance) || 0) * mutationMultiplier)),
    level: previewLevel === null ? levelInfo.level : window.CardLevelSystem.normalizeLevel(previewLevel),
    exp: levelInfo.exp,
    expRequired: levelInfo.required,
    expProgress: levelInfo.progress
  };
}

function hexToRgb(hex) {
  const value = String(hex || "").trim().replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(value)) return null;
  return {
    r: parseInt(value.slice(0, 2), 16),
    g: parseInt(value.slice(2, 4), 16),
    b: parseInt(value.slice(4, 6), 16)
  };
}

function getMutationAccent(mutation) {
  return window.MutationSystem.accent(mutation);
}

function getMutationColorStops(mutations) {
  const safeMutations = normalizeMutationObjects(mutations);
  const stops = [];
  safeMutations.forEach((mutation, index) => {
    const primary = getMutationAccent(mutation, index);
    const secondary = mutation?.secondaryColor;
    stops.push(primary);
    if (secondary && safeMutations.length === 1) stops.push(secondary);
  });
  return stops.length ? stops : ["#ffffff"];
}

function getMutationGradient(mutations) {
  const safeMutations = normalizeMutationObjects(mutations);
  if (!safeMutations.length) return "";
  const colors = getMutationColorStops(safeMutations);
  if (colors.length === 1) return colors[0];
  const step = 100 / (colors.length - 1);
  return `linear-gradient(135deg, ${colors.map((color, index) => `${color} ${Math.round(index * step)}%`).join(", ")})`;
}

function getMutationGlow(mutations) {
  const safeMutations = normalizeMutationObjects(mutations);
  if (!safeMutations.length) return "#7d5cff";
  const accents = safeMutations.map((mutation, index) => getMutationAccent(mutation, index));
  return accents[0] || "#7d5cff";
}

function applyMutationStyleTokens(element, mutations) {
  if (!element) return;
  element.style.setProperty("--mutation-gradient", getMutationGradient(mutations) || "transparent");
  element.style.setProperty("--mutation-glow", getMutationGlow(mutations));
  element.style.setProperty("--mutation-accent", getMutationGlow(mutations));
}

const mutationFrameKeys=new WeakMap();
function decorateMutationFrame(frame, mutations, title) {
  if(!frame)return;
  const list=normalizeMutationObjects(mutations).slice(0,2);
  title?.classList.add('mutation-title');
  const key=list.map(m=>m.id).join('+');
  if(mutationFrameKeys.get(frame)===key)return;
  mutationFrameKeys.set(frame,key);
  if(!list.length){
    delete frame.dataset.mutationFrame;
    frame.style.removeProperty('--mutation-start');
    frame.style.removeProperty('--mutation-end');
    return;
  }
  const start=getMutationAccent(list[0]),end=getMutationAccent(list.at(-1));
  frame.dataset.mutationFrame=list.length===2?'double':'single';
  frame.style.setProperty('--mutation-start',start);
  frame.style.setProperty('--mutation-end',end);
  if(frame!==title&&!frame.querySelector(':scope > .mutation-frame')){
    const rim=document.createElement('span');rim.className='mutation-frame';rim.setAttribute('aria-hidden','true');
    frame.append(rim);
  }
}

function applyCardMutationVisual(cardElement, mutations, title) {
  if (!cardElement) return;
  const safeMutations = normalizeMutationObjects(mutations);

  const mutationClasses = MUTATIONS.map(mutation => mutation?.className).filter(Boolean);
  cardElement.classList.remove(...mutationClasses, "has-mutation", "mutation-multi");

  if (safeMutations.length) {
    cardElement.classList.add("has-mutation");
    safeMutations.forEach(mutation => {
      if (mutation?.className) cardElement.classList.add(String(mutation.className));
    });
    if (safeMutations.length >= 2) cardElement.classList.add("mutation-multi");
  }

  applyMutationStyleTokens(cardElement, safeMutations);
  decorateMutationFrame(cardElement,safeMutations,title);
}

function renderMutationBadges(container, mutations) {
  if (!container) return;
  const safeMutations = normalizeMutationObjects(mutations);
  container.innerHTML = "";

  if (!safeMutations.length) {
    const normal = document.createElement("span");
    normal.className = "mutation-badge mutation-normal";
    normal.textContent = "NORMAL";
    container.appendChild(normal);
    return;
  }

  const badge = document.createElement("span");
  const isMulti = safeMutations.length > 1;
  badge.className = `mutation-badge ${isMulti ? "mutation-multi" : (safeMutations[0]?.className || "")}`;
  badge.textContent = safeMutations.map(mutation => String(mutation?.name || "UNKNOWN")).join(" + ").toUpperCase();
  applyMutationStyleTokens(badge, safeMutations);
  container.appendChild(badge);
}

// ============================================================
// ROLL CONTROLLER - COOLDOWN IS SET BEFORE ANY RESULT PROCESSING
// ============================================================

// Common acquisition for a normal roll and each pull of an Instant Pack.
function acquireRolledCard(target,card,mutations,ready){
  const id=card.id,key=getVariantKey(id,mutations),record=window.RollPerformanceSystem;
  const ownedBeforeRoll=record.hasCard(target,id),firstCardUnlock=!ownedBeforeRoll&&!Object.hasOwn(target.cardProgress||{},id);
  const isNewCardOrMutation=!ownedBeforeRoll||(mutations.length>0&&!record.hasVariant(target,key));
  ready?.(isNewCardOrMutation);
  const rollExp=target.cardProgress?.[id]?.level>=CARD_LEVEL_MAX?0:ownedBeforeRoll?getDuplicateCardRollExperience(card,target):calculateCardRollExperience(card,mutations);
  const levelResult=grantCardExperience(id,rollExp,null,target);
  const count=Number(target.unlocked[id])||0,offset=Number(target.mutations[key])||0;
  if(count>=Number.MAX_SAFE_INTEGER||Math.max(offset,Number(target.inventory[key]?.count)||0)>=Number.MAX_SAFE_INTEGER)throw Error('Card storage is full.');
  target.lastResultId=id;target.unlocked[id]=count+1;target.mutations[key]=offset+1;
  const mutationIds=parseVariantKey(key).mutationIds;
  target.inventory[key]={id,cardId:id,mutationIds,mutation:mutationIds.join('+'),count:Math.max(offset,Number(target.inventory[key]?.count)||0)+1};
  record.acquired(target,id,key);
  return {ownedBeforeRoll,firstCardUnlock,rollExp,levelResult};
}

function rollCard(source = "manual") {
  // HARD GATE: no trigger can bypass the cooldown, including keyboard,
  // programmatic calls, or Auto Roll.
  if (isCooldownActive || gameInputLocked() || window.EquipmentSystem?.blocked) return false;
  if (source === "auto" && !isAutoRolling) return false;

  // Lock immediately so a second synchronous event cannot enter.
  startCooldown();
  window.RollViewSystem?.beginRoll?.();
  if (source === 'manual' && !isAutoRolling) window.GameAudio?.play('summon','main');

  try {
    // Catch up any sub-second drift without making gameplay depend on clicks.
    syncGameClockToNow();

    const result = drawCardFromPool();
    const questRollEvent = { startedAt: Date.now(), weatherIds: getActiveWeatherDefinitions().map(w => w.id), cardId: result.card?.id || null, mutationIds: [] };
    state.totalRolls += 1;

    let visualResult = null, firstCardUnlock = false;
    if (result.card) {
      const mutations = rollMutations();
      questRollEvent.mutationIds = mutations.map(m => m.id);
      let revealRolledCard=false,levelInfoBeforeRoll=null;
      const data=acquireRolledCard(state,result.card,mutations,novel=>{
        revealRolledCard=window.RollViewSystem?.cardResult?.(result.card,result.effectiveChance,mutations,novel)??true;
        if(revealRolledCard)levelInfoBeforeRoll=getCardLevelInfo(result.card);
      });
      firstCardUnlock=data.firstCardUnlock;
      window.PassiveSystem?.onRoll?.({card:result.card,result,mutations,source,duplicate:data.ownedBeforeRoll,xpAward:data.rollExp});
      if(revealRolledCard)visualResult={card:result.card,chance:result.effectiveChance,mutations,...data,levelInfoBeforeRoll};
    } else {
      state.lastResultId = null;
      if (window.RollViewSystem?.missResult?.(result.score) ?? true) visualResult = {score:result.score};
    }

    if (saveState(true)) {
      window.QuestSystem.record('roll', {...questRollEvent,id:String(state.totalRolls)});
      if(result.card)window.DropAudioSystem?.revealRoll(result.card,firstCardUnlock);
    }
    refreshAchievements(false);
    collectionNeedsRefresh = true;
    rollUiDirty = true;
    rollUiCanPaint = Boolean(visualResult);
    pendingRollPresentation = visualResult;
    if (rollUiCanPaint) scheduleRollUi();
    return true;
  } finally {
    // The cooldown remains authoritative after the result is processed.
    renderCooldownUI(Date.now());
  }
}

function scheduleRollUi() {
  if (window.RollPerformanceSystem) window.RollPerformanceSystem.schedule(flushRollUi);
  else flushRollUi();
}
function flushRollUi(force = false) {
  if (isImportingSave || isSimulationActive() || (!force && !rollUiCanPaint)) return;
  if (!rollUiDirty && !pendingRollPresentation) return;
  const presentation = pendingRollPresentation;
  pendingRollPresentation = null; rollUiDirty = false;
  if (presentation) {
    if (window.RollViewSystem?.presentLast) window.RollViewSystem.presentLast();
    else if (presentation.card) showResult(presentation.card, presentation.chance, presentation.mutations);
    else showMiss(presentation.score);
    if (presentation.card) {
      const {mutations,ownedBeforeRoll,rollExp,levelResult,levelInfoBeforeRoll} = presentation;
      showRewardToast(0, mutations);
      if (els.rewardToast) {
        const mutationText = mutations.map(m => String(m?.name || '')).filter(Boolean).join(' + ');
        const xpLabel = ownedBeforeRoll ? `DUPLICATE • +${rollExp.toLocaleString('en-US')} XP (50% of Lv.${levelInfoBeforeRoll.level} requirement)` : `CARD ACQUIRED • +${levelResult.gained.toLocaleString('en-US')} EXP`;
        els.rewardToast.textContent = `${mutationText ? `✦ ${mutationText} • ` : ''}${xpLabel}`;
      }
    }
  }
  updateStats(); refreshAchievements();
  if (els.upgradesModal && !els.upgradesModal.classList.contains('hidden')) renderUpgradeShop();
  if (!isAutoRolling && els.collectionModal && !els.collectionModal.classList.contains('hidden')) { collectionNeedsRefresh = false; renderCollection(); }
}
function onRollViewModeChange() {
  stopCooldownVisualLoop(); renderCooldownUI(Date.now());
  if (!window.RollViewSystem?.enabled) {
    pendingRollPresentation = null; flushRollUi(true);
    if (isCooldownActive) runCooldownVisualLoop();
  }
}

function attemptAutoRoll() {
  if (!isAutoRolling || isCooldownActive) return false;
  return rollCard("auto");
}

// ============================================================
// MAIN RESULT RENDERING
// ============================================================

function setViewText(id, value) {
  const node = document.getElementById(id);
  if (node) node.textContent = value;
}

function showResult(card, effectiveChance, mutations = []) {
  if (!card || !els.resultCard) return;
  const display = getDisplayCard(card, mutations);
  els.emptyState?.classList.add("hidden");
  els.missState?.classList.add("hidden");
  els.resultCard?.classList.remove("hidden", "pop-in");
  void els.resultCard?.offsetWidth;
  els.resultCard?.classList.add("pop-in");

  if (els.resultName) els.resultName.textContent = display.name;
  window.ElementSystem?.renderBadge?.(els.resultCard?.querySelector(".tcg-card__header"), card);
  if (els.resultRarity) els.resultRarity.textContent = card.rarity;
  els.resultCard.dataset.gameRarity=card.rarity||'Common';
  if (els.resultChance) els.resultChance.textContent = card.chance.toLocaleString("en-US");
  if (els.resultHp) els.resultHp.textContent = display.hp.toLocaleString("en-US");
  if (els.resultAtk) els.resultAtk.textContent = display.atk.toLocaleString("en-US");
  if (els.resultPassiveName) els.resultPassiveName.textContent = getCardPassiveCopy(card).name || "No passive";
  if (els.resultPassiveDescription) renderPassiveCopy(els.resultPassiveDescription, getCardPassiveCopy(card).name, getCardPassiveCopy(card).description);

  renderMutationBadges(els.resultMutationBadges, mutations);
  applyCardMutationVisual(els.resultCard, mutations, els.resultName);
  if (els.resultCard) els.resultCard.dataset.effectiveChance = String(effectiveChance ?? "");

  setArtwork(els.resultImage, els.imageFallback, els.resultBackdrop, card.image, `${display.name} artwork`);
}

function showMiss(score = 0) {
  els.resultCard?.classList.add("hidden");
  els.emptyState?.classList.add("hidden");
  els.missState?.classList.remove("hidden", "shake");
  void els.missState?.offsetWidth;
  els.missState?.classList.add("shake");
  if (els.missScore) els.missScore.textContent = Number(score || 0).toFixed(4);
}

function showRewardToast(reward, mutations = []) {
  if (!els.rewardToast) return;
  clearTimeout(toastTimer);
  const safeMutations = normalizeMutationObjects(mutations);
  const prefix = safeMutations.length
    ? `✦ ${safeMutations.map(mutation => String(mutation?.name || "")).filter(Boolean).join(" + ")} • `
    : "";
  els.rewardToast.textContent = `${prefix}${formatCurrency(reward)}`;
  els.rewardToast.classList.remove("show");
  void els.rewardToast.offsetWidth;
  els.rewardToast.classList.add("show");
  toastTimer = window.setTimeout(() => els.rewardToast.classList.remove("show"), 1500);
}

function showCurrencyToast(amount, message = "") {
  if (!els.rewardToast) return;
  clearTimeout(toastTimer);
  const safeAmount = Math.max(0, Math.floor(Number(amount) || 0));
  els.rewardToast.textContent = message
    ? `${message} • ${formatCurrency(safeAmount)}`
    : `${formatCurrency(safeAmount)}`;
  els.rewardToast.classList.remove("show");
  void els.rewardToast.offsetWidth;
  els.rewardToast.classList.add("show");
  toastTimer = window.setTimeout(() => els.rewardToast.classList.remove("show"), 1800);
}

function setArtwork(img, fallback, backdrop, src, alt) {
  const safeSrc = window.CardSkinSystem.resolvePath(src) || FALLBACK_ART_DATA_URL;
  if(img&&img.dataset.artSource===safeSrc){if(img.alt!==(alt||'Card artwork'))img.alt=alt||'Card artwork';return;}
  if(img){img.dataset.artSource=safeSrc;img.decoding='async';}
  if (backdrop) backdrop.style.setProperty("--art-bg-image", `url("${escapeCssUrl(safeSrc)}")`);
  if (!img) return;
  if (fallback) fallback.style.display = "none";
  img.style.display = "block";
  img.alt = alt || "Card artwork";
  img.src = safeSrc;
  img.onerror = () => {
    img.onerror = null;
    img.style.display = "none";
    if (fallback) fallback.style.display = "grid";
  };
}

function escapeCssUrl(src) {
  return String(src).replaceAll("\\", "\\\\").replaceAll('"', '\\"');
}

// ============================================================
// COLLECTION + MUTATION ORDER
// ============================================================

function getUniqueCount() {
  return window.RollPerformanceSystem ? window.RollPerformanceSystem.unique(state) : ALL_CARDS.filter(card => getOwnedCardCount(card.id) > 0).length;
}

function getVariantEntries(cardId) {
  return window.UIPerformanceSystem.variants(state,normalizeCardId(cardId),ownershipIndexHelpers());
}

function getVariantRank(entry) {
  const safeMutations = Array.isArray(entry?.mutations) ? entry.mutations.filter(Boolean) : [];
  return entry?.isMulti || safeMutations.length >= 2
    ? MUTATION_TIERS.multi.rank
    : safeMutations[0]?.tier?.rank ?? MUTATION_TIERS.normal.rank;
}

function getCardMutationProfile(cardId) {
  const id=normalizeCardId(cardId);getVariantEntries(id);
  return window.UIPerformanceSystem.memo('profile:'+id,()=>buildCardMutationProfile(id));
}
function buildCardMutationProfile(cardId) {
  const normalizedId = normalizeCardId(cardId);
  const card = getCardById(normalizedId);
  const variants = getVariantEntries(normalizedId);
  const ids = new Set();
  let hasMulti = false;
  let rank = MUTATION_TIERS.normal.rank;

  // Base card metadata is optional legacy/future data. Normalize it without
  // allowing malformed mutation values to break Collection rendering.
  const baseMutationIds = normalizeCardMutations(card?.mutation);
  for (const mutationId of baseMutationIds) {
    const mutation = MUTATION_BY_ID?.[mutationId];
    if (mutation?.id) {
      ids.add(mutation.id);
      rank = Math.max(rank, mutation?.tier?.rank ?? MUTATION_TIERS.normal.rank);
    }
  }
  if (baseMutationIds.length >= 2) {
    hasMulti = true;
    rank = MUTATION_TIERS.multi.rank;
  }

  variants.forEach(entry => {
    entry.mutations.forEach(mutation => ids.add(mutation.id));
    hasMulti ||= entry.isMulti;
    rank = Math.max(rank, getVariantRank(entry));
  });

  if (hasMulti) rank = MUTATION_TIERS.multi.rank;

  return {
    variants,
    mutationIds: [...ids],
    hasMulti,
    rank,
    tier: Object.values(MUTATION_TIERS).find(tier => tier.rank === rank) || MUTATION_TIERS.normal
  };
}

function getCardMutationVisuals(cardId) {
  const id=normalizeCardId(cardId);getCardMutationProfile(id);
  return window.UIPerformanceSystem.memo('visuals:'+id,()=>buildCardMutationVisuals(id));
}
function buildCardMutationVisuals(cardId) {
  const normalizedId = normalizeCardId(cardId);
  const profile = getCardMutationProfile(normalizedId);
  const mutations = profile.mutationIds
    .map(id => MUTATION_BY_ID?.[normalizeMutationId(id)])
    .filter(mutation => Boolean(mutation?.id))
    .sort((a, b) => {
      const rankA = Number(a?.tier?.rank) || 0;
      const rankB = Number(b?.tier?.rank) || 0;
      return rankA - rankB;
    });

  return {
    profile,
    gradient: getMutationGradient(mutations),
    glow: getMutationGlow(mutations),
    classes: [...new Set(mutations.map(mutation => String(mutation?.className || "")).filter(Boolean))]
      .concat(profile.hasMulti ? ["mutation-multi"] : [])
  };
}

function cardMatchesMutationFilter(card, filterValue) {
  const normalizedFilter = String(filterValue || "all").trim().toLowerCase();
  if (normalizedFilter === "all") return true;

  try {
    const cardId = normalizeCardId(card?.id);
    if (!cardId || !isCardOwned(cardId)) return false;

    // IMPORTANT: ALL_CARDS contains base definitions; mutation ownership lives in
    // the canonical inventory/mutation variant records. Always filter from the
    // owned variants rather than base card metadata.
    const variants = getVariantEntries(cardId);

    if (normalizedFilter === "normal") {
      return variants.some(entry => entry?.count > 0 && !entry.mutations?.length);
    }

    if (normalizedFilter === "multi") {
      return variants.some(entry => entry?.count > 0 && entry.isMulti);
    }

    if (normalizedFilter === "active") {
      const activeMutationIds = new Set(
        getActiveWeatherDefinitions()
          .map(weather => normalizeMutationId(weather?.mutation?.id))
          .filter(Boolean)
      );
      return variants.some(entry =>
        entry?.count > 0 &&
        entry.mutations?.some(mutation => activeMutationIds.has(normalizeMutationId(mutation?.id)))
      );
    }

    const targetMutationId = normalizeMutationId(normalizedFilter);
    if (!targetMutationId) return false;

    return variants.some(entry =>
      entry?.count > 0 &&
      entry.mutations?.some(mutation => normalizeMutationId(mutation?.id) === targetMutationId)
    );
  } catch (error) {
    console.warn("Collection mutation filter skipped malformed ownership data:", card?.id, error);
    return false;
  }
}

function getFilteredCards() {
  const query = String(els.searchInput?.value || "").trim().toLowerCase();
  const filter = String(els.mutationFilter?.value || "all").toLowerCase();
  const sort = window.IndexFilterSystem.state.sort;
  const filteredCards = ALL_CARDS.filter(card => {
    if (!window.IndexFilterSystem.matches(card)) return false;
    try {
      const normalizedId = normalizeCardId(card?.id);
      const safeName = String(card?.name || "Unknown Card");
      const safePassive = String(card?.passive?.name || "");
      const profile = getCardMutationProfile(normalizedId);
      const searchText=window.UIPerformanceSystem.memo('search:'+normalizedId,()=>{
        const names=profile.mutationIds.map(id=>MUTATION_BY_ID[id]?.name||id);
        return `${safeName} ${normalizedId} ${card.element} ${card.rarity} ${safePassive} ${names.join(' ')} ${(card.category||[]).join(' ')}`.toLowerCase();
      });
      const searchMatch = !query || searchText.includes(query);

      return searchMatch && cardMatchesMutationFilter({ ...card, id: normalizedId }, filter);
    } catch (error) {
      // Filtering one malformed card must never abort the full collection.
      console.warn("Collection filter skipped malformed card metadata:", card?.id, error);
      const fallbackText = `${String(card?.name || "")} ${String(card?.passive?.name || "")}`.toLowerCase();
      if (!query && filter === "all") return true;
      return filter === "all" && fallbackText.includes(query);
    }
  });

  // Resolve values once per card; the comparator never scans mutation inventory.
  const values = new Map(filteredCards.map(card => [card.id,
    sort === 'damage' || sort === 'hp' ? getIndexCardStat(card, sort === 'hp' ? 'hp' : 'atk') :
    sort === 'level' && isCardOwned(card.id) ? getCardLevelInfo(card).level : 0]));
  const sortedCards = [...filteredCards].sort((a,b) =>
    window.IndexFilterSystem.unrollableCompare(a,b) || (sort === 'rarity' ? 0 : values.get(b.id) - values.get(a.id)) || window.IndexFilterSystem.rarityCompare(a,b));

  return sortedCards;
}

function getIndexCardStat(card, stat) {
  const owned = isCardOwned(card.id);
  if (!owned) return Math.max(0, Number(card.stats?.[stat]) || 0);
  const variants = getPreviewVariants(card.id), level = getCardLevelInfo(card).level;
  return window.UIPerformanceSystem.memo(`index-stat:${card.id}:${stat}:${level}:${window.InventorySystem.revision}`, () => {
    let best = 0;
    for (const variant of variants) {
      const display = window.RelicSystem.preview(card, getDisplayCard(card, variant.mutations), variant.key);
      best = Math.max(best, display[stat] || 0);
    }
    return best;
  });
}

function getAvailableRollPool() { return getSortedCardsForRolling(); }

function getWeatherPoolBadgeTokens(activeWeathers) {
  const colors = activeWeathers
    .map(weather => weather?.color || weather?.mutation?.color)
    .filter(Boolean);

  if (!colors.length) {
    return {
      color: "#8fefff",
      gradient: "#8fefff",
      glow: "#26dcff"
    };
  }

  const stops = colors.length === 1
    ? colors
    : colors.map((color, index) => `${color} ${Math.round((index / (colors.length - 1)) * 100)}%`);

  return {
    color: colors[0],
    gradient: colors.length === 1 ? colors[0] : `linear-gradient(135deg, ${stops.join(", ")})`,
    glow: colors.join(", ")
  };
}

function renderAvailableCards() {
  if (!els.availableCardsList) return;

  const pool = getAvailableRollPool();
  const activeWeathers = getActiveWeatherDefinitions();
  const uniqueWeatherNames = activeWeathers.map(weather => weather.name);
  const signature = pool.map(card => card.id).join(',') + '|' + uniqueWeatherNames.join(',');
  if (signature === availableRollUiSignature) return;
  availableRollUiSignature = signature;
  const weatherTokens = getWeatherPoolBadgeTokens(activeWeathers);

  if (els.availableCardsMode) {
    els.availableCardsMode.style.setProperty("--weather-color", weatherTokens.color);
    els.availableCardsMode.style.setProperty("--weather-gradient", weatherTokens.gradient);
    els.availableCardsMode.style.setProperty("--weather-glow", weatherTokens.glow);
  }

  if (els.availableCardsCount) els.availableCardsCount.textContent = String(pool.length);
  if (els.availableCardsMode) {
    els.availableCardsMode.textContent = uniqueWeatherNames.length
      ? uniqueWeatherNames.join(" + ").toUpperCase()
      : "NORMAL";
  }

  els.availableCardsList.innerHTML = "";

  if (!pool.length) {
    const empty = document.createElement("div");
    empty.className = "available-empty";
    empty.textContent = "No cards are currently eligible.";
    els.availableCardsList.appendChild(empty);
    return;
  }

  for (const card of pool) {
    const row = document.createElement("article");
    row.className = "available-card-row";

    const main = document.createElement("div");
    main.className = "available-card-row__main";

    const title = document.createElement("strong");
    title.className = "available-card-row__name";
    title.textContent = card.name;
    window.ElementSystem.renderBadge(title, card);

    const meta = document.createElement("div");
    meta.className = "available-card-row__meta";
    const rarity = document.createElement("span");
    rarity.className = `rarity-dot rarity-${card.rarity.toLowerCase()}`;
    rarity.textContent = card.rarity;
    const chance = document.createElement("span");
    chance.textContent = `1 in ${card.chance.toLocaleString("en-US")}`;
    meta.append(rarity, chance);

    main.append(title, meta);

    const requirement = document.createElement("span");
    requirement.className = `available-requirement ${card.requiredWeather ? "required" : "base"}`;
    requirement.textContent = card.requiredWeather
      ? (getWeatherByReference(card.requiredWeather)?.name || card.requiredWeather)
      : "NORMAL";

    row.append(main, requirement);
    els.availableCardsList.appendChild(row);
  }
}

function getOwnedCardCount(cardId) {
  const targetId = normalizeCardId(cardId);
  if (!targetId) return 0;
  const directCount = getUnlockedCountById(targetId);
  const inventoryCount = getInventoryCountById(targetId);
  const variantCount = getVariantEntries(targetId).reduce((sum, entry) => sum + entry.count, 0);
  return Math.max(directCount, inventoryCount, variantCount);
}

function renderCollection() {
  if (!els.collectionGrid) return;
  if(els.collectionModal?.classList.contains('hidden')){collectionNeedsRefresh=true;return;}
  els.collectionGrid.replaceChildren();

  let cards = [];
  try {
    cards = getFilteredCards();
  } catch (error) {
    console.warn("Collection filter failed safely:", error);
  }

  const filterKey=JSON.stringify([els.searchInput?.value,els.mutationFilter?.value,window.IndexFilterSystem.signature]);
  cards=window.UIPerformanceSystem.paginate('Collection',cards,filterKey,els.collectionGrid,renderCollection);
  const fragment=document.createDocumentFragment();
  for (const card of cards) {
    try {
      const cardId = normalizeCardId(card?.id);
      if (!cardId) continue;

      const owned = isCardOwned(cardId);
      const count = getOwnedCardCount(cardId);
      const safeName = String(card?.name || "Unknown Card");
      const chance = Number.isFinite(Number(card?.chance)) ? Number(card.chance) : 0;
      const image = String(card?.image || FALLBACK_ART_DATA_URL);
      const visuals = getCardMutationVisuals(cardId);
      const profile = visuals.profile;

      const item = document.createElement("button");
      item.type = "button";
      item.className = [
        "collection-card",
        owned ? "" : "locked",
        profile.variants.length ? "has-mutation-glow" : "",
        ...visuals.classes
      ].filter(Boolean).join(" ");
      item.dataset.gameRarity=card.rarity||'Common';
      item.style.setProperty("--collection-mutation-gradient", visuals.gradient || "transparent");
      item.style.setProperty("--collection-mutation-glow", visuals.glow || "#7d5cff");
      item.title = owned
        ? `Owned x${count} • Open dedicated preview`
        : `Undiscovered • 1 in ${chance.toLocaleString("en-US")}`;

      const art = document.createElement("div");
      art.className = "collection-mini__art";
      art.style.setProperty("--art-bg-image", `url("${escapeCssUrl(image)}")`);

      const img = document.createElement("img");
      const fallback = document.createElement("div");
      fallback.className = "collection-mini__fallback";
      fallback.innerHTML = `<span>✦</span><small>ARTWORK</small>`;
      fallback.style.display = "none";

      const lock = document.createElement("div");
      lock.className = "collection-mini__lock";
      lock.textContent = owned ? "" : "🔒";

      const body = document.createElement("div");
      body.className = "collection-mini__body";

      const titleRow = document.createElement("div");
      titleRow.className = "collection-title-row";
      const title = document.createElement("h3");
      title.className = "collection-mini__name";
      title.textContent = owned ? safeName : "Undiscovered Card";
      const showcase=owned?[...profile.variants].sort((a,b)=>getVariantRank(b)-getVariantRank(a))[0]:null;
      decorateMutationFrame(item,showcase?.mutations,title);

      const tier = document.createElement("span");
      tier.className = "collection-tier-label";
      tier.textContent = profile.tier?.name || "Normal";

      const countBadge = document.createElement("span");
      countBadge.className = "collection-mini__count";
      countBadge.textContent = owned ? `x${count.toLocaleString("en-US")}` : "";
      countBadge.setAttribute("aria-label", owned ? `${count} copies owned` : "");

      titleRow.append(title, countBadge, tier);
      window.ElementSystem.renderBadge(titleRow, card);

      const meta = document.createElement("div");
      meta.className = "collection-mini__meta";
      const passiveMini = document.createElement("div");
      passiveMini.className = "collection-passive-mini";
      const mysteryQuest = card.questOnly && !isCardRollUnlocked(card);
      passiveMini.textContent = mysteryQuest ? 'Quest Card • Passive hidden' : getCardPassiveCopy(card).name;
      passiveMini.title = mysteryQuest ? 'Complete this card’s quest to reveal its passive.' : normalizePassiveText(getCardPassiveCopy(card).description);
      if (!mysteryQuest) passiveMini.appendChild(createPassiveExpandButton(getCardPassiveCopy(card).name, getCardPassiveCopy(card).description));
      const rate = document.createElement("span");
      rate.className = "collection-mini__rate";
      rate.textContent = `1 in ${chance.toLocaleString("en-US")}`;
      meta.append(rate);

      if (card?.requiredWeather) {
        const requirement = document.createElement("span");
        requirement.className = `weather-requirement ${isCardWeatherAvailable(card) ? "active" : ""}`;
        requirement.textContent = `Requires ${getWeatherByReference(card.requiredWeather)?.name || card.requiredWeather}`;
        meta.appendChild(requirement);
      }
      if(card?.treasureOnly){
        const requirement=document.createElement('span');requirement.className='weather-requirement active';requirement.textContent='Sailing Sea Treasure Chest exclusive';meta.append(requirement);
      } else if(card?.riftOnly){
        const requirement=document.createElement('span');requirement.className='weather-requirement active';requirement.textContent=window.RiftSystem.cardSource(card.id)+' exclusive • Never in normal RNG';meta.appendChild(requirement);
      } else if(card?.bossEventOnly){
        const requirement=document.createElement('span');requirement.className='weather-requirement active';requirement.textContent=getBossEventCardSource(card)+' exclusive • Never in normal RNG';meta.appendChild(requirement);
      } else if (card?.raidOnly) {
        const requirement = document.createElement('span'); requirement.className = 'weather-requirement active';
        requirement.textContent = `${card.id==='pain'?'Akatsuki':['jogo','haruta'].includes(card.id)?'Shibuya':'Marine Ford'} Raid exclusive • Never in normal RNG`; meta.appendChild(requirement);
      } else if (card?.unlockRequirement) {
        const requirement = document.createElement('span');
        requirement.className = `weather-requirement ${isCardRollUnlocked(card) ? 'active' : ''}`;
        requirement.textContent = `${isCardRollUnlocked(card) ? 'Unlocked' : 'Requires'}: ${card.questOnly ? 'Complete Quest Cards in the utility menu' : window.AchievementSystem?.requirementLabel(card.unlockRequirement) || card.unlockRequirement}`;
        meta.appendChild(requirement);
      }

      const badgeList = document.createElement("div");
      badgeList.className = "mutation-badge-list";
      badgeList.setAttribute("aria-label", "Unlocked mutation variants");

      const normalizedCardMutations = normalizeCardMutations(card?.mutation);
      const variants = owned ? profile.variants : [];
      if (variants.length) {
        variants.slice(0,3).forEach(entry => {
          const badge = document.createElement("span");
          const safeMutations = Array.isArray(entry?.mutations) ? entry.mutations.filter(Boolean) : [];
          const safeMutationClasses = safeMutations.map(mutation => String(mutation?.className || "")).filter(Boolean);
          badge.className = [
            "collection-mutation-badge",
            entry?.isMulti ? "mutation-multi" : "",
            ...safeMutationClasses
          ].filter(Boolean).join(" ");
          const safeMutationNames = safeMutations.map(mutation => String(mutation?.name || "")).filter(Boolean);
          badge.textContent = `${safeMutationNames.length ? safeMutationNames.join(" + ") : "Normal"} x${Math.max(0, Number(entry?.count) || 0).toLocaleString("en-US")}`;
          applyMutationStyleTokens(badge, safeMutations);
          badgeList.appendChild(badge);
        });
      } else {
        const badge = document.createElement("span");
        const fallbackMutationNames = normalizedCardMutations
          .map(id => String(MUTATION_BY_ID?.[id]?.name || id))
          .filter(Boolean);

        badge.className = [
          "collection-mutation-badge",
          fallbackMutationNames.length >= 2 ? "mutation-multi" : "",
          fallbackMutationNames.length === 1
            ? String(MUTATION_BY_ID?.[normalizedCardMutations[0]]?.className || "")
            : ""
        ].filter(Boolean).join(" ");

        badge.textContent = owned
          ? `${fallbackMutationNames.length ? fallbackMutationNames.join(" + ") : "Normal"} x${Math.max(0, Number(count) || 0).toLocaleString("en-US")}`
          : "LOCKED";

        applyMutationStyleTokens(
          badge,
          normalizedCardMutations.map(id => MUTATION_BY_ID?.[id]).filter(Boolean)
        );
        badgeList.appendChild(badge);
      }

      if(variants.length>3){const more=document.createElement('small');more.textContent=`+${variants.length-3} more variants • Open card to inspect`;badgeList.append(more);}
      const levelInfo = owned ? getCardLevelInfo(cardId) : { level: 0, exp: 0, required: 1, progress: 0 };
      const levelWrap = document.createElement("div");
      levelWrap.className = "card-level-mini";
      const levelLabel = document.createElement("span");
      levelLabel.className = "card-level-mini__label";
      levelLabel.textContent = owned ? `Lv. ${levelInfo.level}` : "Lv. —";
      const expText = document.createElement("span");
      expText.className = "card-level-mini__exp";
      expText.textContent = owned ? levelInfo.maxed ? "MAX LEVEL" : `${Number(levelInfo.exp.toFixed(2))}/${levelInfo.required} EXP` : "";
      const expTrack = document.createElement("div");
      expTrack.className = "card-level-mini__track";
      const expFill = document.createElement("div");
      expFill.className = "card-level-mini__fill";
      expFill.style.width = `${Math.round((levelInfo.progress || 0) * 100)}%`;
      expTrack.appendChild(expFill);
      levelWrap.append(levelLabel, expText, expTrack);

      body.append(titleRow, meta, passiveMini, badgeList, levelWrap);
      art.append(img, fallback, lock);
      item.append(art, body);

      if (owned) {
        setArtwork(img, fallback, null, image, `${safeName} artwork`);
        item.addEventListener("click", () => openCardPreview(cardId));
      } else {
        img.style.display = "none";
        fallback.style.display = "grid";
        item.disabled = true;
      }

      // Ownership is decided before the title/art lock is assigned, so an
      // inventory-only or legacy-keyed copy can never be downgraded to locked.
      fragment.appendChild(item);
    } catch (error) {
      // One corrupt/legacy card record must never abort Collection rendering.
      console.warn("Collection card render skipped safely:", card?.id, error);
    }
  }

  els.collectionGrid.append(fragment);
  if (!els.collectionGrid.children.length) {
    const empty = document.createElement("div");
    empty.className = "empty-grid empty-state";
    empty.innerHTML = "<p>No cards match the current filters.</p>";
    els.collectionGrid.appendChild(empty);
  }
}

// ============================================================
// DEDICATED CARD PREVIEW
// ============================================================

function decrementOwnershipVariant(cardId, variantKey, copies = 1) {
  const normalizedId = normalizeCardId(cardId);
  const safeCopies = Math.max(0, Math.floor(Number(copies) || 0));
  if (!normalizedId || !variantKey || safeCopies <= 0) return 0;

  const canonicalKey = (() => {
    const parsed = parseVariantKey(variantKey);
    return parsed ? canonicalVariantKey(normalizedId, parsed.mutations.map(mutation => mutation?.id)) : variantKey;
  })();
  const current = Math.max(0, Math.floor(Number(state.mutations?.[canonicalKey]) || 0));
  const inventoryCount = Math.max(0, Math.floor(Number(state.inventory?.[canonicalKey]?.count) || 0));
  const available = Math.max(current, inventoryCount);
  const removed = Math.min(safeCopies, available);
  if (removed <= 0) return 0;

  if (current <= removed) delete state.mutations[canonicalKey];
  else state.mutations[canonicalKey] = current - removed;

  const inventoryEntry = state.inventory?.[canonicalKey];
  if (inventoryEntry) {
    if (inventoryCount <= removed) delete state.inventory[canonicalKey];
    else inventoryEntry.count = inventoryCount - removed;
  }

  const currentCardCount = getUnlockedCountById(normalizedId);
  const nextCardCount = Math.max(0, currentCardCount - removed);
  if (nextCardCount > 0) state.unlocked[normalizedId] = nextCardCount;
  else delete state.unlocked[normalizedId];

  window.RollPerformanceSystem?.updatedVariant(state,normalizedId,canonicalKey);
  return removed;
}

function isCardLocked(id) { return state.cardLocks?.[normalizeCardId(id)] === true; }

function salvageVariantCopies(cardId, variantKey, copies = 1) {
  if (isCardLocked(cardId)) return { removed: 0, cash: 0 };
  const card = getCardById(cardId);
  if (!card) return { removed: 0, cash: 0 };
  const parsed = parseVariantKey(variantKey);
  if (!parsed) return { removed: 0, cash: 0 };
  const variants = getVariantEntries(card.id);
  const entry = variants.find(candidate => candidate.key === parsed.key);
  if (!entry) return { removed: 0, cash: 0 };

  const requested = Math.max(1, Math.floor(Number(copies) || 1));
  const removed = Math.min(requested, Math.max(0, entry.count - 1));
  const cashPerCopy = getSalvageValue(card, entry.mutations);
  const actualRemoved = decrementOwnershipVariant(card.id, entry.key, removed);
  window.RelicSystem?.ownershipChanged(entry.key,Math.max(0,entry.count-actualRemoved));
  window.queueMicrotask(()=>window.ArtifactSystem.ownershipChanged());
  const cash = Math.max(0, cashPerCopy * actualRemoved);
  const scaledCash = getScaledCoinReward(cash);
  state.currency = Math.max(0, Number(state.currency) || 0) + scaledCash;
  recordEarnedCurrency(scaledCash);
  refreshAchievements();
  return { removed: actualRemoved, cash: scaledCash, baseCash: cash };
}

function salvageExtraDuplicates(cardId) {
  const card = getCardById(cardId);
  if (!card) return { removed: 0, cash: 0 };
  let removed = 0;
  let cash = 0;

  // Keep one copy of every distinct variant so unique mutations remain playable.
  for (const entry of getVariantEntries(card.id)) {
    const extras = Math.max(0, entry.count - 1);
    if (!extras) continue;
    const result = salvageVariantCopies(card.id, entry.key, extras);
    removed += result.removed;
    cash += result.cash;
  }
  return { removed, cash };
}

function salvageAllExtraDuplicates() {
  let removed = 0;
  let cash = 0;

  for (const card of ALL_CARDS) {
    const variants = getVariantEntries(card.id);
    if (!variants.length) continue;

    for (const entry of variants) {
      const extras = Math.max(0, entry.count - 1);
      if (!extras) continue;
      const result = salvageVariantCopies(card.id, entry.key, extras);
      removed += result.removed;
      cash += result.cash;
    }
  }

  return { removed, cash };
}

function getPreviewVariant() {
  if (!previewSelection) return null;
  return getPreviewVariants(previewSelection.cardId).find(entry => entry.key === previewSelection.variantKey) || null;
}

function handlePreviewSalvage() {
  const variant = getPreviewVariant();
  if (!variant || !previewSelection) return;
  const result = salvageVariantCopies(previewSelection.cardId, variant.key, 1);
  if (!result.removed) return;
  saveState();
  updateStats();
  renderCollection();
  showCurrencyToast(result.cash, "Card salvaged");
  const remaining = getPreviewVariants(previewSelection.cardId);
  if (!remaining.length) {
    closeModal("cardPreviewModal");
    return;
  }
  if (!remaining.some(entry => entry.key === previewSelection.variantKey)) previewSelection.variantKey = remaining[0].key;
  renderPreview();
}

function handlePreviewSalvageExtras() {
  if (!previewSelection) return;
  const result = salvageExtraDuplicates(previewSelection.cardId);
  if (!result.removed) return;
  saveState();
  updateStats();
  renderCollection();
  showCurrencyToast(result.cash, "Extra duplicates salvaged");
  const remaining = getPreviewVariants(previewSelection.cardId);
  if (!remaining.length) {
    closeModal("cardPreviewModal");
    return;
  }
  if (!remaining.some(entry => entry.key === previewSelection.variantKey)) previewSelection.variantKey = remaining[0].key;
  renderPreview();
}

function getPreviewVariants(cardId) {
  const variants = getVariantEntries(cardId);
  if (!variants.length && getOwnedCardCount(cardId) > 0) {
    variants.push({
      key: canonicalVariantKey(normalizeCardId(cardId), []),
      count: getOwnedCardCount(cardId),
      mutations: [],
      isMulti: false
    });
  }
  return variants;
}

function getBestPreviewVariant(cardId) {
  return [...getPreviewVariants(cardId)].sort((a, b) => getVariantRank(b) - getVariantRank(a) || b.count - a.count)[0] || null;
}

function getCardById(cardId) {
  const targetId = normalizeCardId(cardId);
  if (!targetId) return null;
  return window.RollPerformanceSystem ? window.RollPerformanceSystem.card(targetId) : ALL_CARDS.find(card => normalizeCardId(card?.id) === targetId) || null;
}

function openCardPreview(cardId, preferredKey = null) {
  const card = getCardById(cardId);
  if (!card || !isCardOwned(cardId)) return;

  const variants = getPreviewVariants(cardId);
  const selected = variants.find(entry => entry.key === preferredKey) || getBestPreviewVariant(cardId);
  if (!selected) return;

  previewSelection = { cardId, variantKey: selected.key };
  renderPreview();
  openModal("cardPreviewModal");
}

function renderPreview() {
  if (!previewSelection) return;
  const card = getCardById(previewSelection.cardId);
  if (!card) return;

  const variants = getPreviewVariants(card.id);
  const variant = variants.find(entry => entry.key === previewSelection.variantKey) || variants[0];
  if (!variant) return;
  previewSelection.variantKey = variant.key;

  const display = window.RelicSystem.preview(card,getDisplayCard(card, variant.mutations),variant.key);
  const levelInfo = getCardLevelInfo(card);
  if (els.previewLevel) els.previewLevel.textContent = `Lv. ${levelInfo.level}`;
  if (els.previewExpText) els.previewExpText.textContent = levelInfo.maxed ? "MAX LEVEL" : `${Number(levelInfo.exp.toFixed(2))}/${levelInfo.required} EXP`;
  if (els.previewExpBar) els.previewExpBar.style.width = `${Math.round(levelInfo.progress * 100)}%`;
  const feedButton=document.getElementById('previewFeedButton');
  if(feedButton)feedButton.disabled=levelInfo.maxed||!canEvolveNow();
  if (els.previewSalvageButton) els.previewSalvageButton.disabled = isCardLocked(card.id) || variant.count <= 1;
  if (els.previewSalvageExtrasButton) els.previewSalvageExtrasButton.disabled = isCardLocked(card.id) || !getPreviewVariants(card.id).some(entry => entry.count > 1);
  const skinButton=document.getElementById('previewSkinButton'),skinRows=window.CardSkinSystem.DEFINITIONS.filter(d=>d.cardId===card.id);
  if(skinButton){skinButton.textContent='✦ Skins '+(1+skinRows.filter(d=>window.CardSkinSystem.owned(d.id)).length)+'/'+(1+skinRows.length);skinButton.hidden=false;}
  els.previewName.textContent = display.name;
  window.ElementSystem.renderBadge(els.previewCard?.querySelector(".details-art"), card);
  els.previewRarity.textContent = card.rarity;
  els.previewVariantCount.textContent = `x${getOwnedCardCount(card.id).toLocaleString("en-US")}`;
  els.previewHp.textContent = display.hp.toLocaleString("en-US");
  els.previewAtk.textContent = display.atk.toLocaleString("en-US");
  window.StatPotentialView?.paintCardDetails(display.statPotential);
  els.previewPassiveName.textContent = getCardPassiveCopy(card).name || "No passive";
  renderPassiveCopy(els.previewPassiveDescription, getCardPassiveCopy(card).name, getCardPassiveCopy(card).description,card.id);
  const previewMutations = normalizeMutationObjects(variant.mutations);
  els.previewVariantLabel.textContent = previewMutations.length
    ? previewMutations.map(mutation => String(mutation?.name || "")).filter(Boolean).join(" + ")
    : "Normal Variant";
  els.previewCollectedCount.textContent = `x${getOwnedCardCount(card.id).toLocaleString("en-US")} total`;
  els.previewRequirement.textContent = card.treasureOnly?'Sailing Sea Treasure Chest exclusive':card.id==='prime-whitebeard'?'Evolve Lv.100 Whitebeard with Bisento':card.hextechExclusive ? (state.hextechUnlocks?.[card.id]?'Hextech unlocked · '+(card.requiredWeather?'Requires '+card.requiredWeather:'Available in normal rolls'):'Hextech Chest exclusive · Unlock once to enter normal weather-eligible rolls') : card.riftOnly ? window.RiftSystem.cardSource(card.id)+' exclusive • Never available in normal RNG' : card.bossEventOnly ? `${getBossEventCardSource(card)} exclusive • Never available in normal RNG` : card.raidOnly ? `${card.id==='pain'?'Akatsuki':['jogo','haruta'].includes(card.id)?'Shibuya':'Marine Ford'} Raid exclusive • Repeatable victory drop • Never available in normal RNG` : card.unlockRequirement
    ? `${card.questOnly ? 'Complete Quest Cards in the utility menu' : window.AchievementSystem?.requirementLabel(card.unlockRequirement) || card.unlockRequirement} • Permanently unlocked in the standard pool`
    : card.requiredWeather ? `Requires ${getWeatherByReference(card.requiredWeather)?.name || card.requiredWeather}` : 'Available in the standard pool';

  renderMutationBadges(els.previewMutationBadges, variant.mutations);
  applyCardMutationVisual(els.previewCard, variant.mutations, els.previewName);
  decorateMutationFrame(els.previewCard?.querySelector('.details-art'),variant.mutations);
  setArtwork(els.previewImage, els.previewFallback, els.previewBackdrop, card.image, `${display.name} preview artwork`);
  renderVariantMenu(variants);
  window.CardDetailsSystem?.render(card, variants, variant, isCardLocked(card.id));
}

function renderVariantMenu(variants) {
  if (!els.previewVariantMenu) return;
  els.previewVariantMenu.innerHTML = "";

  variants.forEach(variant => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `variant-menu-item ${variant.key === previewSelection?.variantKey ? "active" : ""}`;
    button.setAttribute("role", "menuitem");
    button.innerHTML = `
      <span>${escapeHtml(variant.mutations.length ? variant.mutations.map(mutation => mutation.name).join(" + ") : "Normal")}</span>
      <small>x${variant.count}</small>
    `;
    button.addEventListener("click", () => {
      previewSelection.variantKey = variant.key;
      renderPreview();
      closeVariantMenu();
    });
    els.previewVariantMenu.appendChild(button);
  });
}

function toggleVariantMenu() {
  if (!els.previewVariantMenu) return;
  const opening = els.previewVariantMenu.classList.contains("hidden");
  els.previewVariantMenu.classList.toggle("hidden", !opening);
  els.previewVariantMenuButton?.setAttribute("aria-expanded", String(opening));
}

function closeVariantMenu() {
  els.previewVariantMenu?.classList.add("hidden");
  els.previewVariantMenuButton?.setAttribute("aria-expanded", "false");
}

// ============================================================
// STATS + UPGRADES
// ============================================================

function getExpMultiplier(source = 'all') {
  const level = Math.max(0, Math.floor(Number(state?.upgrades?.expMulti) || 0));
  return (1 + (level * EXP_MULTI_LINEAR) + (Math.pow(level, EXP_MULTI_EXPONENT) * EXP_MULTI_CURVE) + (window.AchievementSystem?.getExpBonus(state.achievementRewardReceipts) || 0) + window.EquipmentSystem.flatBonus("exp")) * (window.InventorySystem?.multiplier("exp") || 1) * (1 + getWeatherBonus("exp")) * (window.EquipmentSystem?.expMultiplier(source) || 1);
}

function getCoinMultiplier(includeWeather = true, source = 'all') {
  const level = Math.max(0, Math.floor(Number(state?.upgrades?.coinMulti) || 0));
  return (1 + (level * COIN_MULTI_LINEAR) + (Math.pow(level, COIN_MULTI_EXPONENT) * COIN_MULTI_CURVE) + (window.AchievementSystem?.getCoinBonus(state.achievementRewardReceipts) || 0) + window.EquipmentSystem.flatBonus("money")) * (window.InventorySystem?.multiplier("rich") || 1) * (includeWeather ? 1 + getWeatherBonus("coins") : 1) * (window.EquipmentSystem?.moneyMultiplier(source) || 1);
}

function getProgressionUpgradeCost(type, level) {
  const safeLevel = Math.max(0, Math.floor(Number(level) || 0));
  if (type === "expMulti") return Math.min(Number.MAX_SAFE_INTEGER, Math.floor(EXP_MULTI_BASE_COST * Math.pow(EXP_MULTI_COST_FACTOR, safeLevel)));
  if (type === "coinMulti") return Math.min(Number.MAX_SAFE_INTEGER, Math.floor(COIN_MULTI_BASE_COST * Math.pow(COIN_MULTI_COST_FACTOR, safeLevel)));
  return 0;
}

function getScaledCoinReward(baseValue) {
  const base = Math.max(0, Math.floor(Number(baseValue) || 0));
  return Math.max(0, Math.floor(base * getCoinMultiplier()));
}

function getScaledExpReward(baseValue, source = 'all') {
  const base = Math.max(0, Math.floor(Number(baseValue) || 0));
  return Math.max(0, Math.floor(base * getExpMultiplier(source)));
}

function updateStats() {
  const unique = getUniqueCount();
  setCachedText(els.totalRolls, state.totalRolls.toLocaleString('en-US'));
  setCachedText(els.currencyValue, formatCurrency(state.currency));
  setCachedText(els.collectionSummary, `Cards: ${unique}/${ALL_CARDS.length}`);
  refreshHubResources();
  setCachedText(els.luckValue, `${getLuckMultiplier().toFixed(2)}x`);
  setCachedText(els.collectionModalCount, `${unique}/${ALL_CARDS.length}`);
  renderCooldownUI(Date.now());
}

function renderUpgradeShop() {
  const speedLevel = state.upgrades.rollSpeed;
  const luckLevel = state.upgrades.luck;
  const expLevel = state.upgrades.expMulti;
  const coinLevel = state.upgrades.coinMulti;
  const speedMaxed = speedLevel >= SPEED_MAX_LEVEL;
  const luckMaxed = luckLevel >= LUCK_MAX_LEVEL;
  const expMaxed = expLevel >= EXP_MULTI_MAX_LEVEL;
  const coinMaxed = coinLevel >= COIN_MULTI_MAX_LEVEL;
  const speedCost = getUpgradeCost(SPEED_BASE_COST, speedLevel);
  const luckCost = getUpgradeCost(LUCK_BASE_COST, luckLevel);
  const expCost = getProgressionUpgradeCost("expMulti", expLevel);
  const coinCost = getProgressionUpgradeCost("coinMulti", coinLevel);

  if (els.shopCurrency) els.shopCurrency.textContent = `${formatCurrency(state.currency)}`;
  if (els.speedLevel) els.speedLevel.textContent = `Lv. ${speedLevel}/${SPEED_MAX_LEVEL}`;
  if (els.speedCurrent) els.speedCurrent.textContent = speedMaxed ? "MAX" : formatCooldown(getCooldownMs());
  if (els.luckLevel) els.luckLevel.textContent = `Lv. ${luckLevel}/${LUCK_MAX_LEVEL}`;
  if (els.luckCurrent) els.luckCurrent.textContent = `${getLuckMultiplier().toFixed(2)}x`;
  if (els.expMultiLevel) els.expMultiLevel.textContent = `Lv. ${expLevel}/${EXP_MULTI_MAX_LEVEL}`;
  if (els.expMultiCurrent) els.expMultiCurrent.textContent = `${getExpMultiplier().toFixed(2)}x EXP`;
  if (els.coinMultiLevel) els.coinMultiLevel.textContent = `Lv. ${coinLevel}/${COIN_MULTI_MAX_LEVEL}`;
  if (els.coinMultiCurrent) els.coinMultiCurrent.textContent = `${getCoinMultiplier().toFixed(2)}x 💵`;

  configureBuyButton(els.buySpeedButton, speedMaxed, speedCost, "roll speed");
  configureBuyButton(els.buyLuckButton, luckMaxed, luckCost, "luck");
  configureBuyButton(els.buyExpMultiButton, expMaxed, expCost, "EXP multiplier");
  configureBuyButton(els.buyCoinMultiButton, coinMaxed, coinCost, "💵 multiplier");
}

function configureBuyButton(button, isMaxed, cost, label) {
  if (!button) return;
  const card = button.closest('.upgrade-card');
  const unaffordable = !isMaxed && Number(state.currency) < Number(cost);
  if (isMaxed) {
    button.textContent = "MAX LEVEL";
    button.dataset.upgradeType = button === els.buyExpMultiButton ? "EXP_MULTI" : button === els.buyCoinMultiButton ? "COIN_MULTI" : "";
    button.disabled = true;
    button.classList.remove('disabled-upgrade');
    button.setAttribute('aria-disabled', 'true');
    button.setAttribute('tabindex', '-1');
    card?.classList.remove('unaffordable');
    card?.classList.add('upgrade-maxed');
    return;
  }
  button.textContent = `Upgrade ${label} • ${formatCurrency(cost)}`;
  button.dataset.upgradeType = button === els.buyExpMultiButton ? "EXP_MULTI" : button === els.buyCoinMultiButton ? "COIN_MULTI" : "";
  button.disabled = unaffordable;
  button.classList.toggle('disabled-upgrade', unaffordable);
  button.setAttribute('aria-disabled', String(unaffordable));
  button.setAttribute('tabindex', unaffordable ? '-1' : '0');
  card?.classList.toggle('unaffordable', unaffordable);
  card?.classList.remove('upgrade-maxed');
}

function upgrade(type) {
  const normalized = String(type || "").toUpperCase();
  if (normalized === "EXP_MULTI") return purchaseUpgrade("expMulti");
  if (normalized === "COIN_MULTI") return purchaseUpgrade("coinMulti");
  if (normalized === "ROLL_SPEED") return purchaseUpgrade("rollSpeed");
  if (normalized === "LUCK") return purchaseUpgrade("luck");
  return false;
}

function purchaseUpgrade(type) {
  const supported = ["rollSpeed", "luck", "expMulti", "coinMulti"];
  if (!supported.includes(type)) return;

  if (type === "expMulti" || type === "coinMulti") {
    const maxLevel = type === "expMulti" ? EXP_MULTI_MAX_LEVEL : COIN_MULTI_MAX_LEVEL;
    const level = Math.max(0, Math.floor(Number(state.upgrades[type]) || 0));
    if (level >= maxLevel) return;

    const cost = getProgressionUpgradeCost(type, level);
    if (state.currency < cost) return;

    state.currency -= cost;
    state.upgrades[type] = level + 1;
    saveState();
    updateStats();
    renderUpgradeShop();
    return;
  }

  const isSpeed = type === "rollSpeed";
  const level = state.upgrades[type];
  const maxLevel = isSpeed ? SPEED_MAX_LEVEL : LUCK_MAX_LEVEL;
  const baseCost = isSpeed ? SPEED_BASE_COST : LUCK_BASE_COST;
  if (level >= maxLevel) return;

  const cost = getUpgradeCost(baseCost, level);
  if (state.currency < cost) return;

  state.currency -= cost;
  state.upgrades[type] += 1;
  saveState();
  updateStats();
  renderUpgradeShop();
  renderCooldownUI(Date.now());
}

// ============================================================
// 4v4 BATTLE ARENA - VISUAL + AUTOMATED, ISOLATED FROM RNG/TICKER
// ============================================================

const BATTLE_EXP_BASE = Object.freeze({
  '4v4': Object.freeze({ min: 6, max: 10 }),
  '1v1': Object.freeze({ min: 2, max: 5 })
});
const BATTLE_TURN_MS = 3000;
const AUTO_CONTINUE_DELAY_MS = 1500;
const AUTO_CONTINUE_STORAGE_KEY = "anime_card_rng_auto_continue_battle";
const BATTLE_TEAM_SIZE = 4;
const BATTLE_ENEMY_MUTATION_CHANCE = 0.70;
const BATTLE_1V1_MIN_SCALE = 0.78;
const BATTLE_1V1_MAX_SCALE = 1.32;
const BATTLE_1V1_TARGET_RATIO_MIN = 0.92;
const BATTLE_1V1_TARGET_RATIO_MAX = 1.22;
const BATTLE_4V4_TARGET_RATIO_MIN = 0.85;
const BATTLE_4V4_TARGET_RATIO_MAX = 1.30;

function clampBattleEnemyLevel(level) {
  return Math.max(1, Math.min(CARD_LEVEL_MAX, Math.round(Number(level) || 1)));
}

function getAdaptiveEnemyLevel(playerLevel, targetRatio) {
  const safePlayerLevel = Math.max(1, Number(playerLevel) || 1);
  const safeRatio = Math.max(0.70, Math.min(1.35, Number(targetRatio) || 1));
  const jitter = 0.92 + Math.random() * 0.16;
  return clampBattleEnemyLevel(safePlayerLevel * safeRatio * jitter);
}

function getEnemyDisplayCard(card, mutations = [], enemyLevel = 1) {
  const safeMutations = normalizeMutationObjects(mutations);
  const mutationMultiplier = getMutationMultiplier(safeMutations);
  const mutationStats = window.MutationSystem.factors(safeMutations);
  const safeLevel = clampBattleEnemyLevel(enemyLevel);
  const levelMultiplier = 1 + Math.max(0, safeLevel - 1) * CARD_LEVEL_STAT_GROWTH;
  const prefix = safeMutations
    .map(mutation => String(mutation?.name || ""))
    .filter(Boolean)
    .map(name => `[${name}]`)
    .join(" + ");
  return {
    name: prefix ? `${prefix} ${String(card?.name || "Unknown Card")}` : String(card?.name || "Unknown Card"),
    hp: Math.max(1, Math.round((Number(card?.stats?.hp) || 0) * mutationStats.hp * levelMultiplier)),
    atk: Math.max(1, Math.round((Number(card?.stats?.atk) || 0) * mutationStats.atk * levelMultiplier)),
    reward: Math.max(0, Math.floor(calculateCardReward(Number(card?.chance) || 0) * mutationMultiplier)),
    level: safeLevel,
    exp: 0,
    expRequired: getCardLevelExpRequired(card, safeLevel),
    expProgress: 0
  };
}

function getBattleMode() {
  return ['1v1', 'tower', 'time-trial', 'exp-time-trial', 'material-time-trial', 'raid', 'boss-event', 'spooky-hunt', 'rift'].includes(battleState?.mode) ? battleState.mode : '4v4';
}

function getBattleTeamSize() {
  if(window.PortalsSystem?.active&&!window.PortalCombatView?.active)return window.PortalParty?.active?window.PortalParty.quota:4;
  return isSpookyBattle() ? window.SpookySystem.PLAYER_TEAM_SIZE : (isRiftBattle() || isBossEventBattle()) ? 5 : isOneVsOneBattle() ? 1 : BATTLE_TEAM_SIZE;
}

function isOneVsOneBattle() {
  return getBattleMode() === '1v1' || window.TimeTrialSystem?.isExp(getBattleMode());
}

function isTowerBattle() { return getBattleMode() === 'tower'; }
function getTowerWeatherMode() { return String(els.towerWeatherSelect?.value || 'normal'); }

function isBossEventBattle() { return getBattleMode() === 'boss-event'; }
function getBossEventType() { return battleState?.bossEvent?.type || window.BossEventSystem.activeType(); }
function getBossEventCardSource(card) { return Object.values(window.BossEventSystem.TYPES).find(type=>type.cardId===card.id&&!type.itemId)?.name || 'Boss Event'; }
function isSpookyBattle() { return getBattleMode()==='spooky-hunt'; }
function isRiftBattle() { return getBattleMode()==='rift'; }
function isRaidBattle() { return getBattleMode() === 'raid'; }
function getRaidType() { return battleState?.raid?.type || document.getElementById('raidTypeSelect')?.value || 'marine_fort'; }
function getUnitBattleLevel(unit) { return unit?.isRaidEnemy || unit?.isBossEventEnemy ? Math.max(1, Math.min(1000, Number(unit.level) || 1)) : clampBattleEnemyLevel(unit?.level); }

function isTimeTrialBattle() { return Boolean(window.TimeTrialSystem?.isMode(getBattleMode())); }
function getBattleTurnMs() { if(isSpookyBattle())return window.SettingsSystem.spookySpeedUp?1000:window.SpookySystem.TURN_MS; return isTimeTrialBattle() ? window.TimeTrialSystem.turnMs(getBattleMode()) : window.InventorySystem?.combatTurnMs(BATTLE_TURN_MS) || BATTLE_TURN_MS; }
function getBattleModeLabel() {
  const timing = `${getBattleTurnMs() / 1000}s TURNS`;
  if(isRiftBattle())return `${window.RiftSystem.definition(battleState?.rift?.type||battleState?.riftType||window.RiftSystem.rotation().type).name.toUpperCase()} • 5V5 • ${timing}`;
  if(isSpookyBattle())return `SPOOKY HUNT • WAVE ${battleState?.spooky?.wave||window.SpookySystem.snapshot().wave} / 50 • 6V3 • ${timing}`;
  if (isBossEventBattle()) return `${window.BossEventSystem.TYPES[getBossEventType()].name.toUpperCase()} • DIFF ${battleState?.bossEvent?.difficulty || window.BossEventSystem.snapshot(getBossEventType()).difficulty} • 5 vs 1 • ${timing}`;
  if (isRaidBattle()) return `${window.RaidSystem.TYPES[getRaidType()].name.toUpperCase()} • DIFF ${battleState?.raid?.difficulty || window.RaidSystem.snapshot(getRaidType()).difficulty} • 4 vs ${window.RaidSystem.TYPES[getRaidType()].enemies.length} • ${timing}`;
  if (isTimeTrialBattle()) return `${window.TimeTrialSystem.isExp(getBattleMode()) ? 'EXP TIME TRIAL • 1V1' : getBattleMode()==='material-time-trial'?`MATERIAL TIME TRIAL • ROOM ${battleState?.trial?.room||window.TimeTrialSystem.currentRoom(getBattleMode())} • 4V4`: `TIME TRIAL • ROOM ${battleState?.trial?.room || window.TimeTrialSystem.room} • 4V4`} • ${timing}`;
  return isTowerBattle() ? `TOWER ${battleState?.towerFloor || window.TowerSystem?.nextFloor(getTowerWeatherMode()) || 1} • 4V4 • ${timing}` : `${isOneVsOneBattle() ? '1V1' : '4V4'} • ${timing}`;
}

let battleState = null;
let battleTurnTimer = null;
let autoContinueBattleTimer = null;
let autoContinueBattleEnabled = false;
const AUTO_SKIP_ROOM_KEY='anime_card_rng_auto_skip_room';
let autoSkipRoomEnabled=false;
try{autoSkipRoomEnabled=localStorage.getItem(AUTO_SKIP_ROOM_KEY)==='true';}catch(_){}
function renderAutoSkipRoom(){
  const normal=getBattleMode()==='time-trial'&&!window.PortalsSystem?.active&&!window.InfinitySystem?.active;
  for(const id of ['timeTrialAutoSkip','timeTrialAutoSkipHud']){
    const input=document.getElementById(id);if(!input)continue;
    input.checked=autoSkipRoomEnabled;input.closest('label').hidden=!normal;
  }
  for(const node of document.querySelectorAll('[data-auto-skip-state]'))node.textContent=autoSkipRoomEnabled?'ON':'OFF';
}
function autoSkipAfterDefeat(completed){
  if(!autoSkipRoomEnabled||!autoContinueBattleEnabled||completed?.mode!=='time-trial'||completed.outcome!=='defeat'||completed.trial?.reason==='save-error')return true;
  const trial=window.TimeTrialSystem,cap=trial.skipCap();
  if(cap<=trial.room)return true;
  const result=trial.skipRoom(cap),message=result.ok?'Auto Skip Room → Room '+result.room:'Auto Skip Room stopped: '+result.message;
  setViewText('timeTrialSkipStatus',message);
  const body=document.getElementById('timeTrialSummary');
  if(body&&!body.classList.contains('hidden')&&!body.textContent.includes(message))body.textContent+='\n'+message;
  if(result.ok){
    setCachedText(els.battleAutoAgainButton,'Continue • Room '+result.room);
    renderTimeTrialControls();
  }
  return result.ok;
}
try { autoContinueBattleEnabled = localStorage.getItem(AUTO_CONTINUE_STORAGE_KEY) === 'true'; }
catch (error) { console.warn('Could not load Auto Continue preference:', error); }

function clearAutoContinueBattleTimer() {
  if (autoContinueBattleTimer !== null) window.clearTimeout(autoContinueBattleTimer);
  autoContinueBattleTimer = null;
}

function renderAutoContinueBattleToggle() {
  if (els.autoContinueBattleToggle) {els.autoContinueBattleToggle.checked=!isSpookyBattle()&&autoContinueBattleEnabled;els.autoContinueBattleToggle.disabled=isSpookyBattle();}
  const label = document.getElementById('autoContinueBattleState');
  if (label) label.textContent = isSpookyBattle()?'OFF · SPOOKY':autoContinueBattleEnabled?'ON':'OFF';
}

function scheduleAutoContinueBattle() {
  clearAutoContinueBattleTimer();
  const completedBattle = battleState;
  if (isSpookyBattle() || !autoContinueBattleEnabled || !completedBattle?.finished || completedBattle.trial?.reason==='save-error' || !['victory','defeat'].includes(completedBattle.outcome) || !canReplayBattleTeam()) return;
  autoContinueBattleTimer = window.setTimeout(() => {
    autoContinueBattleTimer = null;
    if (!autoContinueBattleEnabled || isImportingSave || saveTransferBusy || battleState !== completedBattle ||
        !completedBattle.finished || !['victory','defeat'].includes(completedBattle.outcome) ||
        els.battleModal?.classList.contains('hidden') || !canReplayBattleTeam()) return;
    if(!autoSkipAfterDefeat(completedBattle))return;
    startBattle(true,true);
  }, AUTO_CONTINUE_DELAY_MS);
}

const battleAnimationTimers = new Set();
// Do not persist this encounter hint: it only prevents immediate same-opponent
// repetition while preserving fresh random selection every new battle.
let lastBattleOpponentCardId = null;
let lastBattleOpponentTeamSignature = '';
let lastBattleOutcome = null;

function clearBattleTurnTimer() {
  if (battleTurnTimer !== null) {
    window.clearTimeout(battleTurnTimer);
    battleTurnTimer = null;
  }
}

function clearBattleAnimationTimers() {
  for (const timerId of battleAnimationTimers) {
    try {
      window.clearTimeout(timerId);
    } catch (error) {
      console.warn('Battle animation timer cleanup failed safely:', error);
    }
  }
  battleAnimationTimers.clear();
}

function scheduleBattleAnimation(callback, delay) {
  const timerId = window.setTimeout(() => {
    battleAnimationTimers.delete(timerId);
    try {
      callback();
    } catch (error) {
      console.warn('Battle animation callback failed safely:', error);
    }
  }, Math.max(0, Number(delay) || 0));
  battleAnimationTimers.add(timerId);
  return timerId;
}

function getUnlockedBattleCards() {
  return ALL_CARDS.filter(card => getOwnedCardCount(card.id) > 0 && (!isTowerBattle() || getVariantEntries(card.id).some(entry => window.TowerSystem?.eligiblePlayerCard(card, entry, getTowerWeatherMode(), WEATHERS))));
}

function getBattleVariantEntries(cardId) {
  return getVariantEntries(cardId)
    .filter(entry => entry.count > 0 && (!isTowerBattle() || window.TowerSystem?.eligiblePlayerCard(getCardById(cardId), entry, getTowerWeatherMode(), WEATHERS)))
    .sort((a, b) => getVariantRank(a) - getVariantRank(b) || a.key.localeCompare(b.key));
}

function getBattleVariantLabel(entry) {
  return entry.mutations.length
    ? entry.mutations.map(mutation => mutation.name).join(' + ')
    : 'Normal';
}

function getBattleVariantDisplay(card, entry, copy=0) {
  return window.RelicSystem.preview(card,getDisplayCard(card, entry.mutations),entry.key,copy);
}

function getBattleSetupTeam() {
  return Array.isArray(battleState?.setup?.team) ? battleState.setup.team : [];
}

function getBattleVariantUsage(excludeIndex = -1) {
  const usage = new Map();
  for (let index = 0; index < getBattleSetupTeam().length; index += 1) {
    if (index === excludeIndex) continue;
    const key = getBattleSetupTeam()[index]?.variantKey;
    if (!key) continue;
    usage.set(key, (usage.get(key) || 0) + 1);
  }
  return usage;
}

function getAvailableBattleVariantCount(variantKey, excludeIndex = -1) {
  const owned = Number(state.mutations?.[variantKey] || 0);
  const usedElsewhere = getBattleVariantUsage(excludeIndex).get(variantKey) || 0;
  return owned - usedElsewhere;
}

function chooseFirstAvailableBattleVariant(cardId, excludeIndex = -1) {
  const card=getCardById(cardId),stat=els.cardSortSelect?.value==='hp'?'hp':'atk';
  return getBattleVariantEntries(cardId).filter(entry=>getAvailableBattleVariantCount(entry.key,excludeIndex)>0).map(entry=>({entry,value:getBattleVariantDisplay(card,entry)[stat]})).sort((a,b)=>b.value-a.value||a.entry.key.localeCompare(b.entry.key))[0]?.entry || null;
}

function isBattleSetupValid(team = getBattleSetupTeam()) {
  if (team.length !== getBattleTeamSize()) return false;
  const usage = new Map();
  for (const slot of team) {
    const card = getCardById(slot?.cardId);
    const variant = card ? getBattleVariantEntries(card.id).find(entry => entry.key === slot.variantKey) : null;
    if (!card || !variant || !Number.isSafeInteger(slot.copy??0) || (slot.copy??0)<0 || (slot.copy??0)>=variant.count || team.some(other=>other!==slot&&other?.variantKey===slot.variantKey&&(other.copy??0)===(slot.copy??0))) return false;
    usage.set(slot.variantKey, (usage.get(slot.variantKey) || 0) + 1);
  }
  for (const [variantKey, used] of usage) {
    if (Number(state.mutations?.[variantKey] || 0) < used) return false;
  }
  return true;
}

var arenaDeckKey='';
function arenaTeamKey(){
  if(window.PortalsSystem?.active)return 'portal:'+getBattleTeamSize();
  const mode=getBattleMode();
  return mode+(mode==='tower'?':'+getTowerWeatherMode():mode==='raid'?':'+getRaidType():mode==='boss-event'?':'+getBossEventType():'');
}
function savedArenaTeam(key,size,resolve){return window.ArenaLoadouts.restore(state.arenaTeams,key,size,resolve);}
function rememberArenaTeam(key,team,size){
  if(isImportingSave||window.SandboxSystem?.active)return;
  state.arenaTeams ||= {};
  const before=state.arenaTeams[key];if(!window.ArenaLoadouts.save(state.arenaTeams,key,team,size))return;
  try{
    // PvP selection is isolated: persist only this configuration field, not combat.
    if(window.PvPSystem?.active){const saved=JSON.parse(LocalSave.read(STORAGE_KEY)||'null');if(!saved)throw Error('No local profile.');saved.arenaTeams=state.arenaTeams;LocalSave.write(STORAGE_KEY,compactAccount(saved));window.CloudSaveSystem?.markDirty();}
    else if(!saveState(true))throw Error('Unable to save selected team.');
  }catch(error){if(before===undefined)delete state.arenaTeams[key];else state.arenaTeams[key]=before;console.warn(error.message);}
}
function restoreArenaSelection(){
  if(isBattleMatchActive()||window.SandboxSystem?.active||!battleState?.setup)return;
  const key=arenaTeamKey();if(arenaDeckKey===key)return;arenaDeckKey=key;
  const team=savedArenaTeam(key,getBattleTeamSize(),(slot,used)=>{
    const entry=getBattleVariantEntries(slot.cardId).find(entry=>entry.key===slot.variantKey&&entry.count>Math.max(slot.copy||0,used.get(entry.key)||0));
    return entry?slot:null;
  });
  battleState.setup={team,activeIndex:Math.max(0,team.findIndex(slot=>!slot))};
}
let activeTeamPreset='preset1';
function canManageTeamLoadout(){return getBattleTeamSize()===4&&!isBattleMatchActive()&&!isImportingSave&&!isSimulationActive()&&!window.InfinitySystem?.active;}
function renderTeamLoadouts(){
  state.teamLoadouts ||= window.StorageSystem.normalizeTeamLoadouts(null);
  const root=document.getElementById('teamLoadouts');if(!root)return;root.classList.toggle('hidden',getBattleTeamSize()!==4);
  for(const button of root.querySelectorAll('[data-team-preset]')){const selected=button.dataset.teamPreset===activeTeamPreset;button.classList.toggle('is-selected',selected);button.setAttribute('aria-pressed',String(selected));button.disabled=!canManageTeamLoadout();}
  document.getElementById('saveTeamLoadout').disabled=!canManageTeamLoadout()||!getBattleSetupTeam().some(Boolean);
  document.getElementById('loadTeamLoadout').disabled=!canManageTeamLoadout();
  const preset=state.teamLoadouts[activeTeamPreset];setViewText('teamLoadoutStatus',preset.name+' · '+preset.slots.filter(Boolean).length+' / 4 saved');
}
function saveCurrentTeamLoadout(){
  if(!canManageTeamLoadout()||!getBattleSetupTeam().some(Boolean))return;const previous=state.teamLoadouts;
  state.teamLoadouts=window.StorageSystem.saveTeamLoadout(previous,activeTeamPreset,getBattleSetupTeam());
  if(!saveState()){state.teamLoadouts=previous;window.ShopBulkSystem.notify('Unable to save this team.');return;}
  renderTeamLoadouts();window.ShopBulkSystem.notify('Saved '+state.teamLoadouts[activeTeamPreset].name+'.');
}
function loadCurrentTeamLoadout(){
  if(!canManageTeamLoadout())return;const preset=state.teamLoadouts[activeTeamPreset];
  if(!preset.slots.some(Boolean)){window.ShopBulkSystem.notify(preset.name+' is empty. Save a team first.');return;}
  const result=window.StorageSystem.resolveTeamLoadout(state.teamLoadouts,activeTeamPreset,(id,key,used,copy)=>{
    if(!isCardOwned(id))return null;const variants=getBattleVariantEntries(id).filter(v=>v.count>(used.get(v.key)||0));
    const selected=variants.find(v=>v.key===key)||variants.find(v=>!v.mutations.length)||variants[0];return selected?{cardId:id,variantKey:selected.key,copy:Math.min(selected.count-1,copy||used.get(selected.key)||0)}:null;
  });
  battleState.setup={team:result.slots,activeIndex:Math.max(0,result.slots.findIndex(slot=>!slot))};
  renderBattleSelection();populateBattleFighterSelect();
  window.ShopBulkSystem.notify(result.missing.length?'Loaded '+preset.name+'. Unavailable cards left empty in slots '+result.missing.join(', ')+'.':'Loaded '+preset.name+'.');
}
function renderBattleTeamSlots() {
  document.getElementById('aquaBattleChoice')?.classList.toggle('hidden', !getBattleSetupTeam().some(slot => slot?.cardId === 'tower-champion-raining'));
  const container = els.battleTeamSlots;
  if (!container) return;
  container.innerHTML = '';

  const team = getBattleSetupTeam();
  const activeIndex = Number(battleState?.setup?.activeIndex || 0);

  for (let index = 0; index < getBattleTeamSize(); index += 1) {
    const slot = team[index];
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `battle-team-slot ${index === activeIndex ? 'is-active' : ''} ${slot ? 'is-filled' : 'is-empty'}`;
    button.addEventListener('click', () => {
      if (!battleState?.setup) return;
      battleState.setup.activeIndex = index;
      renderBattleSelection();
    });

    const label = document.createElement('span');
    label.className = 'battle-team-slot__index';
    label.textContent = `#${index + 1}`;
    button.appendChild(label);

    if (!slot) {
      const empty = document.createElement('strong');
      empty.textContent = 'EMPTY';
      button.appendChild(empty);
    } else {
      const card = getCardById(slot.cardId);
      const variant = card ? getBattleVariantEntries(card.id).find(entry => entry.key === slot.variantKey) : null;
      button.dataset.gameRarity=card?.rarity||'Common';
      const media = document.createElement('div');
      media.className = 'battle-team-slot__art';
      const img = document.createElement('img');
      img.alt = card?.name || 'Team fighter';
      const fallback = document.createElement('div');
      fallback.className = 'battle-fighter-option__fallback';
      fallback.textContent = '✦';
      media.append(img, fallback);
      if (card) setArtwork(img, fallback, null, card.image, `${card.name} artwork`);

      const info = document.createElement('div');
      info.className = 'battle-team-slot__info';
      const name = document.createElement('strong');
      name.textContent = card?.name || 'Unknown';
      window.ElementSystem.renderBadge(name, card);
      const variantLabel = document.createElement('span');
      variantLabel.textContent = (variant ? getBattleVariantLabel(variant) : 'Normal')+' · Copy '+((slot.copy||0)+1);
      info.append(name, variantLabel);
      button.append(media, info);
      if (variant) {applyMutationStyleTokens(button, variant.mutations);decorateMutationFrame(button,variant.mutations,name); }
    }

    container.appendChild(button);
  }

  if (els.battleTeamCount) els.battleTeamCount.textContent = `${team.filter(Boolean).length}/${getBattleTeamSize()}`;
}

function getBattleCardRarityValue(card) {
  return rarityOrder[String(card?.rarity || 'Common')] ?? -1;
}

function getStrongestBattleVariant(card, stat = 'atk') {
  getBattleVariantEntries(card.id);
  const key=`strongest:${card.id}:${stat}:${getCardLevelInfo(card).level}:${getTowerWeatherMode()}:${isTowerBattle()}:${window.InventorySystem.revision}`;
  return window.UIPerformanceSystem.memo(key,()=>buildStrongestBattleVariant(card,stat));
}
function buildStrongestBattleVariant(card, stat = 'atk') {
  let best = null;
  for (const entry of getBattleVariantEntries(card.id)) {
    const display = getBattleVariantDisplay(card, entry);
    if (!best || display[stat] > best.display[stat] || (display[stat] === best.display[stat] && entry.key < best.entry.key)) best = { entry, display };
  }
  return best;
}

function getFilteredSortedBattleCards() {
  const query = String(els.cardSearchInput?.value || '').trim().toLowerCase();
  const sortMode = String(els.cardSortSelect?.value || 'atk');
  const element = els.battleElementFilter?.value || 'all';
  const cards = getUnlockedBattleCards().filter(card => (element === 'all' || card.element === element) && window.CategorySystem.matches(card,els.battleCategoryFilter?.value) && (!query || `${card.name} ${card.id} ${card.element} ${card.rarity} ${card.category.join(' ')}`.toLowerCase().includes(query)));
  // Compute once per card per render, never inside the sort comparator.
  const stat = sortMode === 'hp' ? 'hp' : 'atk';
  const values = new Map(cards.map(card => [card.id, getStrongestBattleVariant(card, stat)?.display[stat] || 0]));
  cards.sort((a,b) => {
    const name = () => a.name.localeCompare(b.name);
    if (sortMode === 'category') return window.CategorySystem.compare(a,b) || name();
    if (sortMode === 'element') return window.ElementSystem.compare(a,b) || name();
    if (sortMode === 'name') return name();
    if (sortMode === 'rarity') return getBattleCardRarityValue(b) - getBattleCardRarityValue(a) || (Number(b.chance)||0)-(Number(a.chance)||0) || name();
    return values.get(b.id) - values.get(a.id) || name();
  });
  return cards;
}

function populateBattleFighterSelect() {
  const grid = els.battleFighterGrid;
  if (!grid) return;

  if(isBattleMatchActive())return;
  let unlocked = getFilteredSortedBattleCards();
  const filterKey=[els.cardSearchInput?.value,els.cardSortSelect?.value,els.battleElementFilter?.value,els.battleCategoryFilter?.value,getBattleMode(),getTowerWeatherMode()].join('|');
  unlocked=window.UIPerformanceSystem.paginate('Arena',unlocked,filterKey,grid,populateBattleFighterSelect);
  const previousTeam = Array.isArray(battleState?.setup?.team) ? battleState.setup.team.map(slot => slot ? ({ ...slot }) : null) : [];
  const previousActive = Number(battleState?.setup?.activeIndex || 0);
  const previousMode = getBattleMode();
  grid.innerHTML = '';

  clearBattleTurnTimer();
  battleState = {
    mode: previousMode,
    setup: { team: previousTeam, activeIndex: previousActive }
  };

  if (!unlocked.length) {
    const hasAnyUnlocked = getUnlockedBattleCards().length > 0;
    grid.innerHTML = `<div class="battle-empty-selection">${isTowerBattle() && hasAnyUnlocked ? 'No weather-eligible cards. Choose a native-weather card or matching Mutation / Double Mutation.' : hasAnyUnlocked ? 'No unlocked cards match your search.' : 'Roll at least one card to enter the arena.'}</div>`;
    if (els.battleStartButton) els.battleStartButton.disabled = true;
    if (els.battleVariantGrid) els.battleVariantGrid.innerHTML = '';
    renderBattleSelection();
    return;
  }

  unlocked.forEach(card => {
    const selectedIndexes = getBattleSetupTeam()
      .map((slot, index) => normalizeCardId(slot?.cardId) === normalizeCardId(card.id) ? index : -1)
      .filter(index => index >= 0);
    const activeIndex = Number(battleState.setup.activeIndex || 0);
    const canSelect = selectedIndexes.length > 0 || Boolean(chooseFirstAvailableBattleVariant(card.id, activeIndex));

    const button = document.createElement('button');
    button.type = 'button';
    button.className = `battle-fighter-option ${selectedIndexes.length ? 'is-selected' : ''}`;
    button.disabled = !canSelect;
    button.dataset.cardId = card.id;
    button.dataset.gameRarity=card.rarity||'Common';

    const variants = getBattleVariantEntries(card.id);
    const firstEntry = getStrongestBattleVariant(card, els.cardSortSelect?.value === 'hp' ? 'hp' : 'atk')?.entry || variants[0];
    const display = firstEntry ? getBattleVariantDisplay(card, firstEntry) : getDisplayCard(card, []);

    const media = document.createElement('div');
    media.className = 'battle-fighter-option__art';
    const img = document.createElement('img');
    img.alt = `${card.name} artwork`;
    const fallback = document.createElement('div');
    fallback.className = 'battle-fighter-option__fallback';
    fallback.textContent = '✦';
    media.append(img, fallback);
    setArtwork(img, fallback, null, card.image, `${card.name} artwork`);

    const body = document.createElement('div');
    body.className = 'battle-fighter-option__body';
    const title = document.createElement('strong');
    title.textContent = card.name;
    window.ElementSystem.renderBadge(button, card);
    const stats = document.createElement('span');
    stats.textContent = `HP ${display.hp.toLocaleString('en-US')} • ATK ${display.atk.toLocaleString('en-US')}`;
    const variantCount = document.createElement('small');
    variantCount.textContent = `${selectedIndexes.length ? `${selectedIndexes.length} slot${selectedIndexes.length > 1 ? 's' : ''} ` : ''}${variants.length} variant${variants.length === 1 ? '' : 's'} unlocked • ${firstEntry ? getBattleVariantLabel(firstEntry) : 'Normal'}`;
    body.append(title, stats, variantCount);

    button.append(media, body);
    button.addEventListener('click', () => {
      const existingIndex = getBattleSetupTeam().findIndex(slot => normalizeCardId(slot?.cardId) === normalizeCardId(card.id));
      let targetIndex = existingIndex;

      if (targetIndex < 0) {
        const empty=getBattleSetupTeam().findIndex(slot=>!slot);
        if(empty>=0){targetIndex=empty;const entry=chooseFirstAvailableBattleVariant(card.id,empty);if(!entry)return;getBattleSetupTeam()[empty]={cardId:card.id,variantKey:entry.key};}
        else if (getBattleSetupTeam().length < getBattleTeamSize()) {
          targetIndex = getBattleSetupTeam().length;
          const entry = chooseFirstAvailableBattleVariant(card.id, -1);
          if (!entry) return;
          getBattleSetupTeam().push({ cardId: card.id, variantKey: entry.key });
        } else {
          targetIndex = Math.min(Number(battleState.setup.activeIndex || 0), getBattleTeamSize() - 1);
          const entry = chooseFirstAvailableBattleVariant(card.id, targetIndex);
          if (!entry) return;
          getBattleSetupTeam()[targetIndex] = { cardId: card.id, variantKey: entry.key };
        }
      }

      battleState.setup.activeIndex = targetIndex;
      window.GameAudio?.play('card_equip','main');
      renderBattleSelection();
    });

    grid.appendChild(button);
  });

  renderBattleSelection();
}

function renderBattleDropPreview() {
  const root=document.getElementById('battleDropPreview'),preview=window.RewardPreview;
  if(!root||!preview||!els.battleModal||els.battleModal.classList.contains('hidden'))return;
  if(window.PortalsSystem?.active||window.SandboxSystem?.active||window.PvPSystem?.active||isBattleMatchActive()||battleState?.finished){preview.render(root,[]);return;}
  const mode=getBattleMode(),type=mode==='raid'?getRaidType():mode==='boss-event'?getBossEventType():mode==='rift'?window.RiftSystem.rotation().type:null;
  const difficulty=mode==='raid'?window.RaidSystem.snapshot(type).difficulty:mode==='boss-event'?window.BossEventSystem.snapshot(type).difficulty:1;
  const ninja=getBattleSetupTeam().some(slot=>getCardById(slot?.cardId)?.category?.includes('Ninja'));
  preview.render(root,preview.arena({mode,type,difficulty,ninja,dropStat:state.dropChance,malevolent:isWeatherActive('malevolent'),
    guaranteed:window.RiftSystem.autoGuarantee&&window.InventorySystem.quantity('guarantee_shard')>0,
    towerType:getTowerWeatherMode(),floor:window.TowerSystem.nextFloor(getTowerWeatherMode()),
    claimed:id=>state.achievementRewardReceipts?.[getCardById(id)?.unlockRequirement]===true,
    wave:window.SpookySystem.snapshot().wave}),{note:'Rates per victory unless stated otherwise. Quantity bonuses are separate from the listed drop probabilities.'});
}
// Actual rewards only; this UI never rolls or credits inventory.
function rememberBattleLoot(battle,kind,id,quantity,detail={}) {
  if(!battle||!id||!Number.isFinite(quantity)||quantity<=0)return;
  const rows=battle.rewardLoot ||= [],same=rows.find(r=>r.kind===kind&&r.id===id&&r.variant===detail.variant&&!r.roll&&!detail.roll&&r.tier===detail.tier);
  if(same)same.quantity+=quantity;else rows.push({kind,id,quantity,...detail});
}
function rememberLootCard(battle,drop){
  if(!drop?.cardId)return;
  const variant=(drop.mutationIds||[]).map(id=>MUTATION_BY_ID[id]?.name||id).join(' + ');
  rememberBattleLoot(battle,'card',drop.cardId,1,{variant,note:variant?'Mutation: '+variant:'Normal variant'});
}
function renderBattleLoot(battle) {
  window.RewardPreview?.render(document.getElementById('battleLootRewards'),battle?.rewardLoot||[],{title:'Rewards Received',note:'Items, cards and currency credited for this attempt.'});
}
function renderBattleSelection() {
  window.RecommendTeamView?.refreshEntry();renderAutoSkipRoom();
  restoreArenaSelection();
  renderTeamLoadouts();
  renderBattleTeamSlots();
  renderBattleFighterVariants();
  renderBattleSelectionPreview();
  if (els.battleFighterGrid) {
    els.battleFighterGrid.querySelectorAll('.battle-fighter-option').forEach(button => {
      const cardId = button.dataset.cardId;
      const selected = getBattleSetupTeam().some(slot => normalizeCardId(slot?.cardId) === normalizeCardId(cardId));
      button.classList.toggle('is-selected', selected);
    });
  }
  if(!isBattleMatchActive()&&battleState?.setup&&!window.SandboxSystem?.active)rememberArenaTeam(arenaTeamKey(),getBattleSetupTeam(),getBattleTeamSize());
  renderBattleDropPreview();
}

function openArenaMutations() {
  if(isBattleMatchActive())return;
  const activeIndex=Number(battleState?.setup?.activeIndex||0),slot=getBattleSetupTeam()[activeIndex],card=slot?getCardById(slot.cardId):null;
  if(!card)return;
  window.UIPerformanceSystem.showVariants({name:card.name,entries:getBattleVariantEntries(card.id),selectedKey:slot.variantKey,
    canSelect:entry=>getAvailableBattleVariantCount(entry.key,activeIndex)>0,
    select:entry=>{
      if(isBattleMatchActive()||getBattleSetupTeam()[activeIndex]!==slot||getAvailableBattleVariantCount(entry.key,activeIndex)<=0)return;
      slot.variantKey=entry.key;slot.copy=0;window.GameAudio?.play('mutation_change','main');closeModal('arenaMutationModal');renderBattleSelection();
    },open:()=>openModal('arenaMutationModal')});
}
function renderBattleFighterVariants() {
  const grid=els.battleVariantGrid;if(!grid)return;grid.replaceChildren();
  const slot=getBattleSetupTeam()[Number(battleState?.setup?.activeIndex||0)],card=slot?getCardById(slot.cardId):null;
  const summary=document.createElement('span');
  if(!card){summary.textContent='Select a team slot first.';grid.append(summary);if(els.battleStartButton)els.battleStartButton.disabled=true;return;}
  const variants=getBattleVariantEntries(card.id),selected=variants.find(entry=>entry.key===slot.variantKey);
  summary.textContent=`${selected?getBattleVariantLabel(selected):'Normal'} • ${variants.length} variants`;
  const button=document.createElement('button');button.type='button';button.className='mutation-more-button';button.textContent='...';button.setAttribute('aria-label','Choose mutation for '+card.name);button.setAttribute('aria-haspopup','dialog');button.addEventListener('click',openArenaMutations);grid.append(summary,button);
  if(selected){const label=document.createElement('label');label.className='arena-copy-control';label.textContent='Owned copy ';const input=document.createElement('input');input.type='number';input.min='1';input.max=String(selected.count);input.step='1';input.value=String((slot.copy||0)+1);input.setAttribute('aria-label','Owned card copy number');input.addEventListener('change',()=>{const copy=Math.max(0,Math.min(selected.count-1,Math.floor(Number(input.value)||1)-1));if(getBattleSetupTeam().some(other=>other!==slot&&other?.variantKey===slot.variantKey&&(other.copy||0)===copy)){window.ShopBulkSystem.notify('That card copy is already selected.');input.value=String((slot.copy||0)+1);return;}slot.copy=copy;renderBattleSelection();});label.append(input);grid.append(label);}
}

function renderBattleSelectionPreview() {
  const activeIndex = Number(battleState?.setup?.activeIndex || 0);
  const slot = getBattleSetupTeam()[activeIndex];
  const card = slot ? getCardById(slot.cardId) : null;
  const preview = els.battleFighterPreview;
  if (!preview) return;

  preview.innerHTML = '';
  if (!card) {
    if(els.battleStartButton)els.battleStartButton.disabled=true;
    const empty = document.createElement('span');
    empty.textContent = 'Select a fighter to assign to the active team slot.';
    preview.appendChild(empty);
    return;
  }

  const entry = getBattleVariantEntries(card.id).find(candidate => candidate.key === slot.variantKey);
  if (!entry) return;
  const display = getBattleVariantDisplay(card, entry,slot.copy||0);

  const media = document.createElement('div');
  media.className = 'battle-selection-preview__art';
  const img = document.createElement('img');
  const fallback = document.createElement('div');
  fallback.className = 'battle-fighter-option__fallback';
  fallback.textContent = '✦';
  media.append(img, fallback);
  setArtwork(img, fallback, null, card.image, `${display.name} artwork`);

  const info = document.createElement('div');
  info.className = 'battle-selection-preview__info';
  const name = document.createElement('strong');
  name.textContent = `SLOT ${activeIndex + 1}: ${display.name}`;
  window.ElementSystem.renderBadge(name, card);
  const stats = document.createElement('span');
  stats.textContent = `HP ${display.hp.toLocaleString('en-US')} • ATK ${display.atk.toLocaleString('en-US')} • ${entry.count} owned`;
  const passive = document.createElement('span');
  passive.className = 'collection-passive-mini';
  passive.textContent = String(card?.passive?.name || 'Passive');
  passive.title = normalizePassiveText(getCardPassiveCopy(card).description);
  passive.appendChild(createPassiveExpandButton(getCardPassiveCopy(card).name, getCardPassiveCopy(card).description));
  const badgeWrap = document.createElement('div');
  badgeWrap.className = 'battle-selection-preview__badges';
  const more=document.createElement('button');more.type='button';more.className='mutation-more-button';more.textContent='...';more.setAttribute('aria-label','Inspect mutations for '+card.name);more.setAttribute('aria-haspopup','dialog');more.addEventListener('click',openArenaMutations);badgeWrap.append(more);
  info.append(name, stats, passive, badgeWrap);
  preview.append(media, info);

  if (els.battleStartButton) els.battleStartButton.disabled = !isBattleSetupValid() || (isTowerBattle() && window.TowerSystem?.completed(getTowerWeatherMode())) || (isTimeTrialBattle() && !window.TimeTrialSystem.canEnter(getBattleMode())) || (isRaidBattle() && !window.RaidSystem.canEnter(getRaidType())) || (isBossEventBattle() && !window.BossEventSystem.canEnter(getBossEventType())) || (isSpookyBattle()&&!window.SpookySystem.canEnter()) || (isRiftBattle()&&!window.RiftSystem.canEnter());
}

function renderBattleModePicker() {
  window.RecommendTeamView?.refreshEntry();
  const activeMode = getBattleMode();
  if (els.battleModePicker) {
    els.battleModePicker.querySelectorAll('[data-battle-mode]').forEach(button => {
      const selected = button.dataset.battleMode === activeMode;
      button.classList.toggle('is-selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
  }
  const trialButton = document.getElementById('timeTrialOpenButton');
  trialButton?.classList.toggle('is-selected', isTimeTrialBattle());
  trialButton?.setAttribute('aria-pressed', String(isTimeTrialBattle()));
  setViewText('timeTrialModeHint', isTimeTrialBattle()
    ? window.TimeTrialSystem.isExp(activeMode) ? 'EXP • 1v1 • 5 minutes' : activeMode==='material-time-trial'?'Material • 4v4 • 1 Ticket/run':'Normal • 4v4 • 3 minutes'
    : 'Normal / EXP / Material');
  if (els.battleModeLabel) els.battleModeLabel.textContent = getBattleModeLabel();
  renderTowerControls();
  renderTimeTrialControls(); renderRaidControls(); renderBossEventControls(); renderSpookyControls(); window.RiftSystem.renderControls(isRiftBattle()); renderAutoContinueBattleToggle();
  if (els.battleStartButton) {
    els.battleStartButton.textContent = isRiftBattle()?'Enter '+window.RiftSystem.definition(window.RiftSystem.rotation().type).name+' • 5 cards':isSpookyBattle()?`Start Spooky Wave ${window.SpookySystem.snapshot().wave}`:isBossEventBattle() ? `Challenge ${window.BossEventSystem.TYPES[getBossEventType()].name} • 5 cards` : isRaidBattle() ? `Enter ${window.RaidSystem.TYPES[getRaidType()].name} • ${window.RaidSystem.TYPES[getRaidType()].keyId?"1 Key":"Free entry"}` : isTimeTrialBattle() ? window.TimeTrialSystem.isExp(getBattleMode()) ? 'Start EXP Time Trial • 1 Ticket' : `Start ${getBattleMode()==='material-time-trial'?'Material Trial •':'Time Trial'} Room ${window.TimeTrialSystem.currentRoom(getBattleMode())}` : isTowerBattle() ? `Climb Tower Floor ${window.TowerSystem?.nextFloor(getTowerWeatherMode()) || 1}` : isOneVsOneBattle() ? 'Start 1v1 Battle' : 'Start 4v4 Battle';
  }
}

function setBattleMode(mode) {
  const archiveRiftPreview=document.getElementById('riftArchivePreview');if(archiveRiftPreview)archiveRiftPreview.hidden=true;
  arenaDeckKey='';
  window.TimeTrialSystem?.abort(battleState, 'mode-change');
  window.SpookySystem?.abort(battleState);
  window.RaidSystem?.abort(battleState);
  window.BossEventSystem?.abort(battleState);window.RiftSystem?.abort(battleState);
  clearAutoContinueBattleTimer();
  const nextMode = ['1v1', 'tower', 'time-trial', 'exp-time-trial', 'material-time-trial', 'raid', 'boss-event', 'spooky-hunt', 'rift'].includes(mode) ? mode : '4v4';
  clearBattleTurnTimer();
  battleState = { mode: nextMode, setup: { team: [], activeIndex: 0 } };
  renderBattleModePicker();
  populateBattleFighterSelect();
}

function resetBattleView(mode = '4v4') {
  window.ArenaTurnView?.hide();
  const archiveRiftPreview=document.getElementById('riftArchivePreview');if(archiveRiftPreview)archiveRiftPreview.hidden=true;
  arenaDeckKey='';
  window.TimeTrialSystem?.abort(battleState, 'view-reset');
  window.SpookySystem?.abort(battleState);
  window.RaidSystem?.abort(battleState);
  window.BossEventSystem?.abort(battleState);window.RiftSystem?.abort(battleState);
  clearAutoContinueBattleTimer();
  clearBattleTurnTimer();
  clearBattleAnimationTimers();
  battleState = { mode: ['1v1', 'tower', 'time-trial', 'exp-time-trial', 'material-time-trial', 'raid', 'boss-event', 'spooky-hunt', 'rift'].includes(mode) ? mode : '4v4', setup: { team: [], activeIndex: 0 }, isBattling: false, turn: null };
  document.getElementById('timeTrialSummary')?.classList.add('hidden');
  document.getElementById('timeTrialResultShopButton')?.classList.add('hidden');
  document.getElementById('riftSummary')?.classList.add('hidden');
  document.getElementById('riftResultShopButton')?.classList.add('hidden');
  document.getElementById('bossEventSummary')?.classList.add('hidden');
  document.getElementById('bossEventResultShopButton')?.classList.add('hidden');
  document.getElementById('spookySummary')?.classList.add('hidden');
  document.getElementById('raidSummary')?.classList.add('hidden');
  document.getElementById('raidResultShopButton')?.classList.add('hidden');
  setBattleModalLock(false);
  els.battleSetup?.classList.remove('hidden');
  els.battleArena?.classList.add('hidden');
  els.battleVictory?.classList.add('hidden');
  els.battleVictory?.setAttribute('aria-hidden', 'true');
  window.BattleLogView.restore(document);
  if (els.battleStatus) els.battleStatus.textContent = 'PREPARING';
  renderBattleModePicker();
  if (els.battleStartButton) els.battleStartButton.disabled = true;
  populateBattleFighterSelect();
}

function openBattleModal() {
  openModal('battleModal');
}

// External continuous modes reuse the same renderer without replacing Arena state.
function getArenaBattleState(){return window.PortalCombatView?.battle || window.InfinityViewSystem?.battle || battleState;}
function getArenaRuntime(){return window.PortalCombatView?.runtime || window.InfinityViewSystem?.runtime || window.PassiveSystem;}
var pendingBattleLogs;
function appendBattleLog(message,tone='',sourceSide){
  window.MainGameAudio?.log(message,tone);
  if(!els.battleLog)return;
  const side=sourceSide==='enemy'||sourceSide!=='player'&&tone==='enemy'?'enemy':'player';
  pendingBattleLogs ||= [];
  pendingBattleLogs.push({message:String(message),tone:String(tone),side,battle:getArenaBattleState()});
  if(pendingBattleLogs.length>520)pendingBattleLogs.shift();
  window.RollPerformanceSystem.schedule(paintBattleLog);
}
function paintBattleLog(){
  const queued=pendingBattleLogs||[],battle=getArenaBattleState(),view=window.BattleLogView;
  pendingBattleLogs=[];
  if(!queued.length)return;
  const columns=[document.createDocumentFragment(),document.createDocumentFragment()];
  for(const entry of queued){
    if(entry.battle===battle)columns[entry.side==='enemy'?1:0].append(view.createLine(document,entry.message,entry.tone));
  }
  view.panes(document).forEach((log,index)=>{
    const fragment=columns[index];if(!log||!fragment.firstChild)return;
    const follow=log.scrollHeight-log.clientHeight-log.scrollTop<=28;
    log.append(fragment);
    while(log.childElementCount>260)log.firstElementChild.remove();
    if(follow)log.scrollTop=log.scrollHeight;
  });
}

function rollEnemyMutations() {
  const activeWeathers = getActiveWeatherDefinitions();
  if (!activeWeathers.length || Math.random() >= Math.min(1, BATTLE_ENEMY_MUTATION_CHANCE + getWeatherBonus("enemyMutationChance"))) return [];

  const candidates = activeWeathers
    .map(weather => weather.mutation)
    .filter(Boolean);
  if (!candidates.length) return [];

  const primary = candidates[Math.floor(Math.random() * candidates.length)];
  return primary ? [primary] : [];
}

function chooseAdaptive1v1Enemy(playerUnit, candidatePool) {
  const safePool = Array.isArray(candidatePool) ? candidatePool.filter(Boolean) : [];
  if (!safePool.length) return null;

  const playerPower = Math.max(1, calculateBattleUnitPower(playerUnit));
  const targetRatio = BATTLE_1V1_TARGET_RATIO_MIN + Math.random() * (BATTLE_1V1_TARGET_RATIO_MAX - BATTLE_1V1_TARGET_RATIO_MIN);
  const playerLevel = getCardLevelInfo(playerUnit?.card).level;
  const enemyLevel = getAdaptiveEnemyLevel(playerLevel, targetRatio);

  const rankedCandidates = safePool
    .map(card => ({
      card,
      display: getEnemyDisplayCard(card, [], enemyLevel)
    }))
    .map(entry => ({
      ...entry,
      power: Math.max(
        1,
        Math.round(Number(entry.display?.hp) || 0) +
        2 * Math.max(0, Math.round(Number(entry.display?.atk) || 0))
      )
    }))
    .sort((a, b) => {
      const distanceA = Math.abs(Math.log((a.power + 1) / (playerPower + 1)));
      const distanceB = Math.abs(Math.log((b.power + 1) / (playerPower + 1)));
      return distanceA - distanceB;
    });

  // The old implementation always chose rankedCandidates[0], which made the
  // battle feel like it had a single fixed opponent. Keep matchmaking near
  // the player's power, but randomly choose from a local power neighborhood.
  const nearestBandSize = Math.max(1, Math.min(5, Math.ceil(rankedCandidates.length * 0.35)));
  let neighborhood = rankedCandidates.slice(0, nearestBandSize);

  // Avoid the immediately previous opponent whenever another legal candidate
  // exists. This is intentionally transient runtime state, not save data.
  if (neighborhood.length > 1 && lastBattleOpponentCardId) {
    const filtered = neighborhood.filter(
      entry => normalizeCardId(entry.card?.id) !== normalizeCardId(lastBattleOpponentCardId)
    );
    if (filtered.length) neighborhood = filtered;
  }

  const chosen = neighborhood[Math.floor(Math.random() * neighborhood.length)] || rankedCandidates[0];
  const mutations = rollEnemyMutations();
  const rawDisplay = getEnemyDisplayCard(chosen.card, mutations, enemyLevel);
  const rawPower = Math.max(
    1,
    Math.round(Number(rawDisplay?.hp) || 0) +
    2 * Math.max(0, Math.round(Number(rawDisplay?.atk) || 0))
  );
  const targetPower = Math.max(1, Math.round(playerPower * targetRatio));
  const adaptiveScale = Math.max(0.05, Math.min(4.00, targetPower / rawPower));

  const hp = Math.max(1, Math.round((Number(rawDisplay?.hp) || 1) * adaptiveScale));
  const atk = Math.max(1, Math.round((Number(rawDisplay?.atk) || 1) * adaptiveScale));
  const display = { ...rawDisplay, hp, atk };

  lastBattleOpponentCardId = normalizeCardId(chosen.card?.id) || null;

  return {
    card: chosen.card,
    mutations,
    variantKey: getVariantKey(chosen.card.id, mutations),
    display,
    level: enemyLevel,
    exp: 0,
    hp,
    maxHp: hp,
    atk,
    defeated: false,
    adaptiveScale,
    adaptiveSourcePower: rawPower,
    targetRatio
  };
}
function shuffleBattlePool(pool) {
  const shuffled = [...pool];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled;
}

function buildRandomBattleTeam(pool, playerTeam, targetRatio, teamSize=getBattleTeamSize()) {
  const averagePlayerLevel = playerTeam.reduce(
    (sum, unit) => sum + getCardLevelInfo(unit?.card).level,
    0
  ) / Math.max(1, playerTeam.length);
  const shuffled = shuffleBattlePool(pool);
  const team = [];

  for (let index = 0; index < teamSize; index += 1) {
    const card = shuffled[index % shuffled.length];
    const enemyLevel = getAdaptiveEnemyLevel(averagePlayerLevel, targetRatio);
    const mutations = rollEnemyMutations();
    const display = getEnemyDisplayCard(card, mutations, enemyLevel);
    team.push({
      card,
      mutations,
      variantKey: getVariantKey(card.id, mutations),
      display,
      level: enemyLevel,
      exp: 0,
      hp: display.hp,
      maxHp: display.hp,
      atk: display.atk,
      defeated: false
    });
  }

  const basePower = Math.max(1, calculateBattleTeamPower(team));
  const playerPower = Math.max(1, calculateBattleTeamPower(playerTeam));
  const teamScale = Math.max(0.05, Math.min(4.00, (playerPower * targetRatio) / basePower));
  team.forEach(unit => {
    unit.hp = Math.max(1, Math.round(unit.hp * teamScale));
    unit.maxHp = unit.hp;
    unit.atk = Math.max(1, Math.round(unit.atk * teamScale));
    unit.display = { ...unit.display, hp: unit.hp, atk: unit.atk };
  });

  return team;
}

function getBattleTeamSignature(team) {
  return (team || [])
    .map(unit => `${normalizeCardId(unit?.card?.id)}:${String(unit?.variantKey || '')}`)
    .join('|');
}

function chooseBattleEnemyTeam(playerTeam, mode=getBattleMode(),teamSize=getBattleTeamSize()) {
  const playerIds = new Set(playerTeam.map(unit => normalizeCardId(unit?.card?.id)).filter(Boolean));
  let pool = getAvailableRollPool().filter(card => !playerIds.has(normalizeCardId(card?.id)));
  if (!pool.length) pool = ALL_CARDS.filter(card => isCardRollUnlocked(card) && !playerIds.has(normalizeCardId(card?.id)));
  if (!pool.length) pool = ALL_CARDS.filter(isCardRollUnlocked);

  if (mode === '1v1') {
    return [chooseAdaptive1v1Enemy(playerTeam[0], pool)];
  }

  const targetRatio = BATTLE_4V4_TARGET_RATIO_MIN + Math.random() * (BATTLE_4V4_TARGET_RATIO_MAX - BATTLE_4V4_TARGET_RATIO_MIN);
  let team = buildRandomBattleTeam(pool, playerTeam, targetRatio,teamSize);

  // Fresh 4v4 encounters should not immediately recycle the same lineup when
  // another combination is available. Keep this transient and session-only.
  if (teamSize > 1 && lastBattleOpponentTeamSignature) {
    let attempts = 0;
    while (
      attempts < 4 &&
      pool.length >= teamSize &&
      getBattleTeamSignature(team) === lastBattleOpponentTeamSignature
    ) {
      team = buildRandomBattleTeam(pool, playerTeam, targetRatio,teamSize);
      attempts += 1;
    }
  }

  lastBattleOpponentTeamSignature = getBattleTeamSignature(team);
  return team;
}
function calculateBattleUnitPower(unit) {
  return Math.max(0, Math.round(unit.maxHp + unit.atk * 2));
}

function calculateBattleTeamPower(team) {
  return team.reduce((total, unit) => total + calculateBattleUnitPower(unit), 0);
}

function getBattleEnemySalvageBase(context=battleState) {
  if(Number.isFinite(context?.rewardBaseValue))return Math.max(0,context.rewardBaseValue);
  const roster=context?.rewardEnemies||context?.enemyTeam;
  const enemyTeam = Array.isArray(roster) ? roster.filter(unit => unit && !unit.isClone) : [];
  if (!enemyTeam.length) return 0;
  return Math.max(0, enemyTeam.reduce((total, unit) => {
    return total + getSalvageValue(unit?.card, unit?.mutations || []);
  }, 0));
}

function getBattleCardExperienceRewards(mode, random = Math.random, context=battleState) {
  const range = BATTLE_EXP_BASE[mode];
  if (!range) return { cards: [] }; // Tower grants no EXP at any stage.
  const baseRoll = range.min + (range.max - range.min) * Math.max(0, Math.min(1, Number(random()) || 0));
  // Shared card levels receive one reward per original ID, never per clone/copy.
  const ids = [...new Set((context?.setup?.team || []).map(slot => normalizeCardId(slot?.cardId)).filter(Boolean))];
  const cards = ids.filter(id => getCardById(id) && getOwnedCardCount(id) > 0 && getCardLevelInfo(id).level < CARD_LEVEL_MAX).map(cardId => {
    const { required, level } = getCardLevelInfo(cardId);
    // Reward budgets grow sublinearly; requirements follow the new RNG-rate curve.
    const baseExperience = Math.max(1, Math.floor(baseRoll * getCardLevelRarityMultiplier(cardId) * Math.sqrt(level)));
    return { cardId, required, level, baseExperience, experience: getScaledExpReward(baseExperience, 'arena') };
  });
  return { cards };
}

function getBattleRewardProfile(playerPower, enemyPower,context=battleState,mode=getBattleMode()) {
  const durationSeconds = Number.isFinite(context?.durationSeconds)?Math.max(0,context.durationSeconds):Math.max(0, (Date.now() - Number(context?.startedAt || Date.now())) / 1000);
  const timeMultiplier = 1 + Math.min(durationSeconds * 0.02, 0.5);
  const playerLevel = Math.max(1, Number(context?.initialPlayerLevel || context?.playerTeam?.[0]?.level || 1));
  const enemyLevel = Math.max(1, Number(context?.initialEnemyLevel || context?.enemyTeam?.[0]?.level || 1));
  const levelDiffMultiplier = Math.max(0.5, Math.min(1.5, enemyLevel / playerLevel));
  const timeBonusPercent = Math.round((timeMultiplier - 1) * 100);
  const dropRateBonus = Number(Math.min(5, 0.5 + timeBonusPercent * 0.02).toFixed(2));
  const cardExperience = getBattleCardExperienceRewards(mode,Math.random,context);
  const damage = mode === 'tower' ? window.TowerSystem.damageSummary(context) : null;
  const baseValue = damage ? window.TowerSystem.battleCurrency(damage.total) : getBattleEnemySalvageBase(context);
  const rawCoins = damage ? baseValue : baseValue * timeMultiplier * levelDiffMultiplier;
  const reward = Math.max(0, Math.floor(Math.floor(rawCoins) * getCoinMultiplier(false, 'arena')));
  return {
    mode, reward, experience: cardExperience.cards.reduce((sum, card) => sum + card.experience, 0),
    cardExperienceRewards: cardExperience.cards,
    damage, dropRateBonus, baseValue, durationSeconds,
    timeMultiplier: damage ? 1 : timeMultiplier, timeBonusPercent: damage ? 0 : timeBonusPercent,
    playerLevel, enemyLevel, levelDiffMultiplier: damage ? 1 : levelDiffMultiplier,
    rawCoins, multiplier: damage ? 1 : timeMultiplier * levelDiffMultiplier,
    label: damage ? 'TOWER combined damage reward' : `${mode.toUpperCase()} scaled reward`
  };
}

function renderBattleRewardMetricLabels(tower) {
  for (const [id, label] of Object.entries({
    battleResultBaseLabel: tower ? 'Combined Damage' : 'Base Value',
    battleResultTimeLabel: tower ? 'Player Damage' : 'Time Bonus',
    battleResultLevelLabel: tower ? 'Enemy Damage' : 'Level Multiplier'
  })) { const node = document.getElementById(id); if (node) node.textContent = label; }
}

function showBattleFloatingText(unit, text, tone = 'damage', duration = 1150) {
  const view = getArenaBattleState();
  if (!unit || !view) return;
  const side = view.playerTeam?.includes(unit) ? 'player' : view.enemyTeam?.includes(unit) ? 'enemy' : null;
  if (!side) return;
  window.MainGameAudio?.float(text,tone);
  const container = side === 'player' ? els.battlePlayerFloatingText : els.battleEnemyFloatingText;
  if (!container) return;
  const item = document.createElement('span');
  item.className = `battle-floating-text__item is-${String(tone).replace(/[^a-z0-9_-]/gi, '')}`;
  item.textContent = String(text || '');
  container.appendChild(item);
  window.setTimeout(() => item.remove(), Math.max(300, Number(duration) || 1150));
}

function renderBattleCombatant(side, unit) {
  const prefix = side === 'player' ? 'battlePlayer' : 'battleEnemy';
  const cardEl = side === 'player' ? els.battlePlayerCard : els.battleEnemyCard;
  if(cardEl)cardEl.dataset.gameRarity=unit?.card?.rarity||'Common';
  window.ElementSystem.renderBadge(cardEl?.querySelector('.battle-side-label'), unit);
  window.RelicBattleUI.render(cardEl?.querySelector('.battle-art-frame'),unit,getArenaRuntime(),getArenaBattleState());
  const image = side === 'player' ? els.battlePlayerImage : els.battleEnemyImage;
  const fallback = side === 'player' ? els.battlePlayerFallback : els.battleEnemyFallback;
  const backdrop = side === 'player' ? els.battlePlayerBackdrop : els.battleEnemyBackdrop;
  const mutationBadges = side === 'player' ? els.battlePlayerMutationBadges : els.battleEnemyMutationBadges;
  const passiveStatus = side === 'player' ? els.battlePlayerPassiveStatus : els.battleEnemyPassiveStatus;
  const ratio = Math.max(0, Math.min(1, Number(unit?.maxHp) > 0 ? (Number(unit?.hp) || 0) / Number(unit.maxHp) : 0));

  const nameEl = els[prefix + 'Name'];
  const hpEl = els[prefix + 'Hp'];
  const hpBar = els[prefix + 'HpBar'];
  const atkEl = els[prefix + 'Atk'];
  const levelEl = els[prefix + 'Level'];
  const expTextEl = els[prefix + 'ExpText'];
  const expBarEl = els[prefix + 'ExpBar'];

  const levelInfo = side === 'enemy'
    ? {
        level: getUnitBattleLevel(unit),
        exp: 0,
        required: getCardLevelExpRequired(unit?.card, unit?.level || 1),
        progress: 0
      }
    : getCardLevelInfo(unit?.card);

  if (nameEl) {
    const baseName = String(unit?.display?.name || unit?.card?.name || 'Unknown Card');
    nameEl.textContent = side === 'enemy'
      ? `[Lv. ${levelInfo.level}] ${baseName}`
      : baseName;
  }

  if (hpEl) {
    const pct=ratio*100, percent=pct>0&&pct<.01?'<0.01%':pct<100&&pct>99.99?'>99.99%':pct.toLocaleString('en-US',{maximumFractionDigits:2})+'%';
    setCachedText(hpEl,`${Math.max(0, Number(unit?.hp) || 0).toLocaleString('en-US')} / ${Math.max(1, Number(unit?.maxHp) || 1).toLocaleString('en-US')} (${percent})`);
  }
  if (hpBar) hpBar.style.setProperty('--game-meter',ratio);
  if(unit?.isExpTrainingDummy&&hpEl)setCachedText(hpEl,'∞');
  if (atkEl) atkEl.textContent = Math.max(0, Number(unit?.atk) || 0).toLocaleString('en-US');
  if (levelEl) levelEl.textContent = `Lv. ${levelInfo.level}`;
  if (expTextEl) expTextEl.textContent = side === 'enemy'
    ? `NPC • ${levelInfo.required.toLocaleString('en-US')} EXP base`
    : levelInfo.maxed ? "MAX LEVEL" : `${Number(levelInfo.exp.toFixed(2))}/${levelInfo.required} EXP`;
  if (expBarEl) expBarEl.style.width = `${Math.round((levelInfo.progress || 0) * 100)}%`;

  renderMutationBadges(mutationBadges, unit?.mutations);
  applyCardMutationVisual(cardEl, unit?.mutations, nameEl);
  decorateMutationFrame(cardEl?.querySelector(".battle-art-frame"),unit?.mutations);

  const passive = getArenaRuntime()?.getPassiveDescription?.(unit) || {
    name: String(unit?.card?.passive?.name || 'Passive'),
    description: String(unit?.card?.passive?.description || '')
  };
  const passiveTooltip = getArenaRuntime()?.getPassiveTooltipData?.(unit) || {
    name: passive.name,
    description: passive.description,
    status: unit?.passiveState?.lastPassiveTrigger ? `Triggered: ${unit.passiveState.lastPassiveTrigger}` : 'Active'
  };
  const runtime=getArenaRuntime();
  const statuses = runtime?.getArenaPassiveStatusBadges?.(unit,getArenaBattleState()) || runtime?.getPassiveStatusBadges?.(unit,{all:true}) || [];

  if (passiveStatus) {
    let parts=battlePassiveViews.get(passiveStatus);
    if(!parts||!passiveStatus.contains(parts.base)||!passiveStatus.contains(parts.runtime)){
      const base=document.createElement('span');
      base.className='passive-status-badge passive-status-badge--passive passive-skill-tag';
      base.tabIndex=0;base.dataset.passiveTooltip='true';
      const runtime=document.createElement('div');runtime.className='arena-runtime-effects';
      passiveStatus.replaceChildren(base,runtime);
      parts={base,runtime};battlePassiveViews.set(passiveStatus,parts);
    }
    const {base,runtime}=parts;
    setCachedText(base,'◇ '+passiveTooltip.name);
    base.dataset.passiveTooltipName=passiveTooltip.name;
    base.dataset.passiveTooltipDescription=passiveTooltip.description;
    base.dataset.passiveTooltipStatus=passiveTooltip.status;
    const key=JSON.stringify([passiveTooltip.name,passiveTooltip.description]);
    if(parts.expandKey!==key){
      parts.expand?.remove();parts.expand=createPassiveExpandButton(passiveTooltip.name,passiveTooltip.description);
      passiveStatus.insertBefore(parts.expand,runtime);parts.expandKey=key;
    }
    window.ArenaStatusView.render(runtime,window.ArenaStatusView.runtimeBadges(statuses),'passive',side,unit);
  }

  renderBattleCombatModifiers(side, unit);

  if (cardEl) {
    const hasRuntimeActivity = statuses.length > 0;
    cardEl.classList.toggle('has-passive-activity', hasRuntimeActivity);
    cardEl.classList.toggle('passive-active', Boolean(unit?.passiveState?.lastPassiveTrigger));
    const effectLabels = statuses.map(status => String(status?.label || '').toLowerCase());
    cardEl.classList.toggle('battle-status-burn', effectLabels.some(label => label.includes('burn')));
    cardEl.classList.toggle('battle-status-bleed', effectLabels.some(label => label.includes('bleed')));
    cardEl.classList.toggle('battle-status-freeze', effectLabels.some(label => label.includes('freeze')));
    cardEl.classList.toggle('battle-status-stun', effectLabels.some(label => label.includes('stun')));
  }

  setArtwork(
    image,
    fallback,
    backdrop,
    unit?.card?.image || FALLBACK_ART_DATA_URL,
    `${unit?.display?.name || unit?.card?.name || 'Card'} artwork`
  );
}

const battlePassiveViews=new WeakMap(),battleShieldViews=new WeakMap();
function renderBattleCombatModifiers(side, unit) {
  const statusEl = side === 'player' ? els.battlePlayerCombatStatus : els.battleEnemyCombatStatus;
  const effectsEl = side === 'player' ? els.battlePlayerStatusEffects : els.battleEnemyStatusEffects;
  if (!statusEl || !effectsEl) return;

  const summary = getArenaRuntime()?.getCombatStatusSummary?.(unit, getArenaBattleState()) || {
    atkMultiplierPct: 0, hpPct: 100, currentHp: Math.max(0, Number(unit?.hp) || 0), maxHp: Math.max(1, Number(unit?.maxHp) || 1), dodgePct: 0, damageReductionPct: 0, shield: 0, shieldPct: 0, effects: []
  };

  let shield=battleShieldViews.get(statusEl);
  if(!shield||!statusEl.contains(shield.row)){
    const row=document.createElement('div'),meta=document.createElement('div'),label=document.createElement('span'),value=document.createElement('strong'),track=document.createElement('div'),fill=document.createElement('div');
    row.className='battle-shield';meta.className='battle-shield__meta';label.textContent='🛡 Shield';track.className='battle-shield__track';fill.className='battle-shield__fill';
    meta.append(label,value);track.append(fill);row.append(meta,track);statusEl.replaceChildren(row);
    shield={row,value,fill};battleShieldViews.set(statusEl,shield);
  }
  const amount=Math.max(0,Number(summary.shield)||0);
  if(shield.unit!==unit||!amount){shield.unit=unit;shield.peak=0;}
  shield.peak=Math.max(shield.peak||0,amount);
  const ratio=amount?Math.min(1,amount/Math.max(1,shield.peak)):0;
  const fmt=n=>Math.round(n).toLocaleString('en-US');
  shield.row.classList.toggle('has-shield',amount>0);
  setCachedText(shield.value,amount?fmt(amount)+' / '+fmt(shield.peak):'0');
  shield.row.title='Shield remaining / peak shield during the current shield cycle';
  shield.fill.style.setProperty('--game-meter',ratio>0?Math.max(.02,ratio):0);
  const track=shield.fill.parentElement;
  track.setAttribute('role','progressbar');track.setAttribute('aria-label','Shield remaining');
  track.setAttribute('aria-valuemin','0');track.setAttribute('aria-valuemax','100');
  track.setAttribute('aria-valuenow',String(Math.round(ratio*100)));
  track.setAttribute('aria-valuetext',fmt(amount)+' of '+fmt(shield.peak)+' shield');
  window.ArenaStatusView.render(effectsEl,summary.effects||[],'effect',side,unit);
}

const battleLineupViews=new WeakMap();
function renderBattleLineup(side,team,activeIndex){
  const container=side==='player'?els.battlePlayerLineup:els.battleEnemyLineup;if(!container)return;
  let view=battleLineupViews.get(container);if(!view){view={rows:new Map(),order:[]};battleLineupViews.set(container,view);}
  const ordered=side==='player'?[...team].reverse():team;
  const members=new Set(team);for(const unit of view.rows.keys())if(!members.has(unit))view.rows.delete(unit);
  for(let index=0;index<team.length;index++){
    const unit=team[index];let row=view.rows.get(unit);
    if(!row){
      const slot=document.createElement('div');slot.className='battle-lineup-card';
      const media=document.createElement('div');media.className='battle-lineup-card__art';
      const img=document.createElement('img'),fallback=document.createElement('div');fallback.className='battle-fighter-option__fallback';media.append(img,fallback);
      const info=document.createElement('div');info.className='battle-lineup-card__info';const name=document.createElement('strong'),hp=document.createElement('span');info.append(name,hp);slot.append(media,info);
      applyMutationStyleTokens(slot,unit.mutations);decorateMutationFrame(slot,unit.mutations,name);window.ElementSystem.renderBadge(slot,unit);
      row={slot,img,fallback,name,hp};view.rows.set(unit,row);
    }
    window.RelicBattleUI.render(row.slot,unit,getArenaRuntime(),getArenaBattleState(),true);
    row.slot.dataset.gameRarity=unit.card?.rarity||'Common';
    row.slot.classList.toggle('is-active',index===activeIndex);row.slot.classList.toggle('is-defeated',Boolean(unit.defeated));row.slot.dataset.slotIndex=String(index+1);
    row.slot.setAttribute('aria-label',`${side==='player'?'Player':'Enemy'} Slot ${index+1}${index===activeIndex?' active':''}`);
    setCachedText(row.name,side==='enemy'?`[Lv. ${getUnitBattleLevel(unit)}] ${unit.display.name}`:unit.display.name);
    setCachedText(row.hp,unit.defeated?'DEFEATED':`${Math.max(0,unit.hp).toLocaleString('en-US')} HP`);
    row.fallback.textContent=unit.defeated?'×':'✦';
    if(unit.defeated)row.img.style.display='none';else {setArtwork(row.img,row.fallback,null,unit.card.image,`${unit.display.name} artwork`);if(row.img.complete&&row.img.naturalWidth>0)row.img.style.display='block';}
  }
  if(ordered.length!==view.order.length||ordered.some((unit,index)=>view.order[index]!==unit)){container.replaceChildren(...ordered.map(unit=>view.rows.get(unit).slot));view.order=[...ordered];}
}

function renderBattleStats() { window.RollPerformanceSystem.schedule(paintBattleStats); }
function paintBattleStats() {
  const view=getArenaBattleState();
  window.TrainingDummySystem.render(view);
  if (!view?.playerTeam || !view?.enemyTeam || (view.finished && !window.InfinityViewSystem?.active&&!window.PortalCombatView?.active)) return;
  const player = view.playerTeam[view.playerIndex];
  const enemy = view.enemyTeam[view.enemyIndex];
  if (!player || !enemy) return;

  view.player = player;
  view.enemy = enemy;
  renderBattleCombatant('player', player);
  renderBattleCombatant('enemy', enemy);
  renderBattleLineup('player', view.playerTeam, view.playerIndex);
  renderBattleLineup('enemy', view.enemyTeam, view.enemyIndex);

  const external=window.InfinityViewSystem?.active||window.PortalCombatView?.active;
  if (els.battlePlayerTeamPower) els.battlePlayerTeamPower.textContent = `PLAYER POWER ${(external?calculateBattleTeamPower(view.playerTeam):view.playerPower).toLocaleString('en-US')}`;
  if (els.battleEnemyTeamPower) els.battleEnemyTeamPower.textContent = `ENEMY POWER ${(external?calculateBattleTeamPower(view.enemyTeam):view.enemyPower).toLocaleString('en-US')}`;
  if (els.battleModeLabel) els.battleModeLabel.textContent = external?(window.PortalCombatView?.active?window.PortalCombatView.modeLabel:window.InfinityViewSystem.modeLabel):getBattleModeLabel();
}

function animateBattleAttack(side) {
  const attacker = side === 'player' ? els.battlePlayerCard : els.battleEnemyCard;
  const defender = side === 'player' ? els.battleEnemyCard : els.battlePlayerCard;
  if (!attacker || !defender) return;

  attacker.classList.remove('battle-lunge-player', 'battle-lunge-enemy');
  defender.classList.remove('battle-hit');
  void attacker.offsetWidth;
  void defender.offsetWidth;
  attacker.classList.add(side === 'player' ? 'battle-lunge-player' : 'battle-lunge-enemy');
  scheduleBattleAnimation(() => defender.classList.add('battle-hit'), 170);
  scheduleBattleAnimation(() => {
    attacker.classList.remove('battle-lunge-player', 'battle-lunge-enemy');
    defender.classList.remove('battle-hit');
  }, 720);
}

function animateBattlePromotion(side) {
  const card = side === 'player' ? els.battlePlayerCard : els.battleEnemyCard;
  if (!card) return;
  card.classList.remove('battle-promote');
  void card.offsetWidth;
  card.classList.add('battle-promote');
}

function scheduleNextBattleTurn(remainingMs) {
  clearBattleTurnTimer();
  if (!battleState || battleState.finished) return;
  const turnMs = getBattleTurnMs();
  const delay = Number.isFinite(remainingMs) ? Math.max(0, Math.min(turnMs, remainingMs)) : turnMs;
  battleState.nextTurnAt = Date.now() + delay;battleState.scheduledTurnMs=turnMs;
  if (els.battleStatus) els.battleStatus.textContent = `${battleState.turn === 'player' ? 'PLAYER' : 'ENEMY'} STRIKE IN ${Math.ceil(delay / 1000)}s`;
  if (els.battleModeLabel) els.battleModeLabel.textContent = getBattleModeLabel();
  window.ArenaTurnView?.render(battleState,window.PassiveSystem);
  const autoNote = document.getElementById('battleAutoNote');
  if (autoNote) autoNote.textContent = isSpookyBattle() ? `Spooky Hunt • ${turnMs / 1000}-second turns • Speed Battle Potion ignored • Manual Continue only` : isTimeTrialBattle() ? `${window.TimeTrialSystem.isExp(getBattleMode()) ? 'EXP' : getBattleMode()==='material-time-trial'?'Material':'Normal'} Time Trial • ${turnMs / 1000}-second turns • ${window.TimeTrialSystem.isExp(getBattleMode())?'Speed Battle Potion ignored':'Speed Battle Potion: 1s turns / 90s while active'} • Timer keeps running while reading` : `Auto combat • Every ${turnMs / 1000} seconds • Frontline cards stay engaged until defeated • Weather-mutated enemies are possible`;
  battleTurnTimer = window.setTimeout(() => {
    battleTurnTimer = null;
    executeBattleTurn();
  }, delay);
}

function canReplayBattleTeam() {
  if(isRiftBattle()&&!window.RiftSystem.canEnter())return false;
  if(isSpookyBattle()&&!window.SpookySystem.canEnter())return false;
  if (isBossEventBattle() && !window.BossEventSystem.canEnter(getBossEventType())) return false;
  if (isRaidBattle() && !window.RaidSystem.canEnter(getRaidType())) return false;
  if (isTimeTrialBattle() && !window.TimeTrialSystem.canEnter(getBattleMode())) return false;
  if (!battleState?.setup?.team || battleState.setup.team.length !== getBattleTeamSize()) return false;
  const usage = new Map();
  for (const slot of battleState.setup.team) {
    usage.set(slot.variantKey, (usage.get(slot.variantKey) || 0) + 1);
    if (getUnlockedCountById(slot?.cardId) <= 0) return false;
  }
  for (const [variantKey, used] of usage) {
    if (Number(state.mutations?.[variantKey] || 0) < used) return false;
  }
  return true;
}

// Defeat never modifies the player's card collection. Battle loss is terminal-only.
function getBattleDefeatNotice() {
  return 'Defeated! No cards were lost. Your entire collection is preserved.';
}

// The canonical Normal / Duel / Tower payout path. Ball uses the same economy
// with its own isolated runtime; it does not replace the legacy Arena state.
function settleArenaVictory(context,runtime=window.PassiveSystem,log=appendBattleLog){
  const baseRewardProfile = getBattleRewardProfile(context.playerPower,context.enemyPower,context,context.mode);
  const rewardProfile = runtime?.modifyVictoryRewards?.(context, baseRewardProfile) || baseRewardProfile;
  const rawReward = Number.isFinite(Number(rewardProfile.reward)) ? Math.max(0, Math.floor(rewardProfile.reward * (1 + getWeatherBonus("coins")) * (1 + getWeatherBonus("battleCoins")))) : 0;
  const reward = context.mode === 'tower' ? Math.min(rawReward, Math.max(0, Number.MAX_SAFE_INTEGER - (Number(state.currency) || 0))) : rawReward;
  const cardExperienceRewards = context.mode === 'tower' ? [] : baseRewardProfile.cardExperienceRewards.map(entry => ({
    ...entry, experience: Math.max(0, Math.floor(entry.experience * (Number(rewardProfile.passiveMultiplier) || 1)))
  }));
  let experience = cardExperienceRewards.reduce((sum, entry) => sum + entry.experience, 0);
  state.currency = Math.max(0, Number(state.currency) || 0) + reward;
  recordEarnedCurrency(reward,"combat");
  window.AchievementSystem?.recordBattleWin();
  const dropRateBonus = Number.isFinite(Number(rewardProfile.dropRateBonus)) ? Math.max(0, Number(rewardProfile.dropRateBonus)) : 0;
  state.experience = Math.max(0, Number(state.experience) || 0) + experience;
  state.battleDropRateBonus = Math.max(0, Math.min(100, Number(state.battleDropRateBonus) || 0) + dropRateBonus);
  // Independent player stat: neither Reward Bonus nor money multipliers are read by the potion RNG.
  const potionDrop = window.InventorySystem?.rollVictoryDrop(state.dropChance,Math.random,context);
  state.dropChance = Math.max(0, Math.min(20, (Number(state.dropChance) || 0) + Math.max(0, Number(baseRewardProfile.dropRateBonus) || 0))); // applies to the next potion roll
  const previousKeys = window.InventorySystem.quantity(window.RaidSystem.KEY_ITEM.id);
  const raidKeyDropped = window.RaidSystem?.rollKey(context.mode,Math.random,context);
  if(raidKeyDropped)rememberBattleLoot(context,'item',window.RaidSystem.KEY_ITEM.id,window.InventorySystem.quantity(window.RaidSystem.KEY_ITEM.id)-previousKeys);
  if (raidKeyDropped) log(`Marine Ford Raid Key +${window.InventorySystem.quantity(window.RaidSystem.KEY_ITEM.id) - previousKeys} • 10% regular-battle drop • Drop x${window.InventorySystem.getDropMultiplier(context).toFixed(2)}.`, 'victory');
  const unclaimedTower=context.mode==='tower'?window.TowerSystem.getFloorRewardCards(window.ALL_CARDS,context.towerWeather).filter(c=>!state.achievementRewardReceipts?.[c.unlockRequirement]):[];
  const towerPrize = context.mode === 'tower' ? window.TowerSystem?.recordVictory(context.towerWeather, context.towerFloor,Math.random,context) : null;
  refreshAchievements();
  if (potionDrop?.dropped) log(`🧪 Potion drop: ${potionDrop.name} x${potionDrop.quantity || 1} (${Math.round(potionDrop.chance * 100)}% roll).`, 'victory');
  else if (potionDrop?.error) log(potionDrop.error,'status');
  else if (potionDrop) log(`🧪 No potion (${Math.round(potionDrop.chance * 100)}% chance) • Pity increased for next win.`, 'status');
  if (towerPrize?.awarded) log(`🏰 Floor ${context.towerFloor} cleared! +${towerPrize.coins} Tower Coins${towerPrize.elite ? ' • ELITE BONUS' : ''}.`, 'victory');
  renderPotionInventory(); renderTowerShop();

  // Persist the monetary reward before any card/level-up/rendering work.
  // A malformed legacy record must never erase a legitimate victory payout.
  saveState();
  updateStats();

  const levelUps = [];
  for (const entry of cardExperienceRewards) {
    const owner=(context.rewardOwners||context.playerTeam).find(unit=>unit.card?.id===entry.cardId);
    const result = grantCardExperience(entry.cardId, entry.experience,owner);
    state.experience=Math.max(0,(Number(state.experience)||0)+result.gained-entry.experience);
    experience+=result.gained-entry.experience;
    entry.experience=result.gained;
    log(`EXP: ${getCardById(entry.cardId)?.name || entry.cardId} +${entry.experience.toLocaleString('en-US')} (base ${entry.baseExperience.toLocaleString('en-US')} at Lv.${entry.level}; progressive EXP before bonuses).`, 'victory');
    if (result.levelUps > 0) levelUps.push(`${getCardById(entry.cardId)?.name || entry.cardId} Lv.${result.level}`);
  }
  saveState();
  updateStats();
  runtime?.onVictory?.(context);
  renderUpgradeShop();
  collectionNeedsRefresh = false;
  renderCollection();
  rememberBattleLoot(context,'currency','vnd',reward);rememberBattleLoot(context,'currency','exp',experience);
  if(potionDrop?.dropped)rememberBattleLoot(context,'item',potionDrop.id,potionDrop.quantity);
  if(towerPrize?.awarded)rememberBattleLoot(context,'currency','tower_coins',towerPrize.coins);
  for(const card of unclaimedTower)if(state.achievementRewardReceipts?.[card.unlockRequirement])rememberLootCard(context,{cardId:card.id,mutationIds:[]});
  return {baseRewardProfile,rewardProfile,reward,experience,dropRateBonus,potionDrop,towerPrize,levelUps};
}

function finishBattle(playerWon) {
  if (isSimulationActive() || battleState?.sandbox || battleState?.mode === 'sandbox') return;
  if (!battleState || battleState.finished) return;
  if(isRiftBattle()){finishRiftBattle(playerWon);return;}
  if(isSpookyBattle()){finishSpookyBattle(playerWon);return;}
  if (isTimeTrialBattle()) { finishTimeTrialBattle(playerWon); return; }
  if (isRaidBattle()) { finishRaidBattle(playerWon); return; }
  if (isBossEventBattle()) { finishBossEventBattle(playerWon); return; }
  // Even callers using endBattle() must wait for Tower's complete enemy queue.
  if (playerWon && battleState.mode === 'tower' && window.PassiveSystem?.checkBattleWinner?.(battleState) !== 'player') return;
  clearAutoContinueBattleTimer();

  clearBattleTurnTimer();
  clearBattleAnimationTimers();
  battleState.finished = true;
  battleState.isBattling = false;
  battleState.outcome = playerWon ? 'victory' : 'defeat';
  const malevolentAtCompletion = isWeatherActive('malevolent');
  renderBattleRewardMetricLabels(battleState.mode === 'tower');

  const safePlayerPower = Number.isFinite(Number(battleState.playerPower)) ? Math.max(0, Number(battleState.playerPower)) : 0;
  const safeEnemyPower = Number.isFinite(Number(battleState.enemyPower)) ? Math.max(0, Number(battleState.enemyPower)) : 0;
  battleState.playerPower = safePlayerPower;
  battleState.enemyPower = safeEnemyPower;

  try {
    if (playerWon) {
      const {baseRewardProfile,rewardProfile,reward,experience,dropRateBonus,potionDrop,towerPrize,levelUps}=settleArenaVictory(battleState);
      const modeLabel = rewardProfile.mode.toUpperCase();
      const levelNote = levelUps.length ? ` • Level Up: ${levelUps.join(', ')}` : '';

      const earningSummary = baseRewardProfile.damage
        ? `Combined damage ${baseRewardProfile.damage.total.toLocaleString('en-US')} (Player ${baseRewardProfile.damage.player.toLocaleString('en-US')} + Enemy ${baseRewardProfile.damage.enemy.toLocaleString('en-US')}) • 10 damage / VNĐ • Earned ${formatCurrency(reward)} • No Tower EXP.`
        : `Base ${formatCurrency(baseRewardProfile.baseValue)} • Time +${baseRewardProfile.timeBonusPercent}% • Level x${baseRewardProfile.levelDiffMultiplier.toFixed(2)} • Earned ${formatCurrency(reward)} • Progressive EXP awarded once per unique lineup card.`;
      appendBattleLog(`Victory! ${earningSummary}${levelNote}`, 'victory');
      if (els.battleResultTitle) els.battleResultTitle.textContent = '🏆 VICTORY!';
      if (els.battleResultText) els.battleResultText.textContent = `${modeLabel} cleared. ${towerPrize?.awarded ? `Tower Floor ${battleState.towerFloor}: +${towerPrize.coins} 🪙. ` : ''}${potionDrop?.dropped ? `Potion: ${potionDrop.name} x${potionDrop.quantity || 1}. ` : ''}${earningSummary}`;
      if (els.battleResultPower) {
        els.battleResultPower.textContent = `Player Power: ${safePlayerPower.toLocaleString('en-US')} vs Enemy Power: ${safeEnemyPower.toLocaleString('en-US')} • ${baseRewardProfile.durationSeconds.toFixed(1)}s battle`;
      }
      if (els.battleResultBaseValue) els.battleResultBaseValue.textContent = baseRewardProfile.damage ? baseRewardProfile.damage.total.toLocaleString('en-US') : formatCurrency(baseRewardProfile.baseValue);
      if (els.battleResultTimeBonus) els.battleResultTimeBonus.textContent = baseRewardProfile.damage ? baseRewardProfile.damage.player.toLocaleString('en-US') : `+${baseRewardProfile.timeBonusPercent}%`;
      if (els.battleResultLevelDiff) els.battleResultLevelDiff.textContent = baseRewardProfile.damage ? baseRewardProfile.damage.enemy.toLocaleString('en-US') : `x${baseRewardProfile.levelDiffMultiplier.toFixed(2)}`;
      if (els.battleResultCash) els.battleResultCash.textContent = `${formatCurrency(reward)}`;
      if (els.battleResultExp) els.battleResultExp.textContent = battleState.mode === 'tower' ? '0 EXP • Tower' : `+${experience.toLocaleString('en-US')} EXP`;
      if (els.battleResultDropRate) els.battleResultDropRate.textContent = `+${dropRateBonus.toFixed(2)}%`;
      if (els.battleResultLossStatus) els.battleResultLossStatus.textContent = 'N/A — Victory';
    } else {
      // Defeat ends the match only. Never delete, decrement, salvage, or otherwise
      // mutate the player's card collection as a battle-loss consequence.
      const notice = getBattleDefeatNotice();
      saveState();
      updateStats();
      collectionNeedsRefresh = false;
      renderCollection();
      renderUpgradeShop();

      appendBattleLog(notice, 'defeat');
      if (els.battleResultTitle) els.battleResultTitle.textContent = '💀 DEFEAT!';
      if (els.battleResultText) els.battleResultText.textContent = notice;
      if (els.battleResultPower) els.battleResultPower.textContent = `Player Power: ${safePlayerPower.toLocaleString('en-US')} vs Enemy Power: ${safeEnemyPower.toLocaleString('en-US')}`;
      const damage = battleState.mode === 'tower' ? window.TowerSystem.damageSummary(battleState) : null;
      if (els.battleResultBaseValue) els.battleResultBaseValue.textContent = damage ? damage.total.toLocaleString('en-US') : '💵 0';
      if (els.battleResultTimeBonus) els.battleResultTimeBonus.textContent = damage ? damage.player.toLocaleString('en-US') : '+0%';
      if (els.battleResultLevelDiff) els.battleResultLevelDiff.textContent = damage ? damage.enemy.toLocaleString('en-US') : 'x0.00';
      if (els.battleResultCash) els.battleResultCash.textContent = '💵 +0';
      if (els.battleResultExp) els.battleResultExp.textContent = '+0 EXP';
      if (els.battleResultDropRate) els.battleResultDropRate.textContent = '+0.00%';
      if (els.battleResultLossStatus) els.battleResultLossStatus.textContent = 'NONE — COLLECTION PRESERVED';
    }
  } catch (error) {
    // Battle resolution must always reach the end-game screen even if a
    // malformed legacy collection record is encountered during cleanup.
    console.error('Battle result rendering failed safely:', error);
    if (els.battleResultTitle) els.battleResultTitle.textContent = playerWon ? '🏆 VICTORY!' : '💀 DEFEAT!';
    if (els.battleResultText) els.battleResultText.textContent = playerWon ? 'Battle complete. Reward processed safely.' : 'Battle complete. Defeat penalty processed safely.';
    if (els.battleResultPower) els.battleResultPower.textContent = `Player Power: ${safePlayerPower.toLocaleString('en-US')} vs Enemy Power: ${safeEnemyPower.toLocaleString('en-US')}`;
  }

  try {
    const keyDrop=window.RaidSystem.claimShibuyaKey(battleState,malevolentAtCompletion);
    if(keyDrop.quantity){
      rememberBattleLoot(battleState,'item',window.RaidSystem.SHIBUYA_KEY.id,keyDrop.quantity);
      const message=`Shibuya Raid Key +${keyDrop.quantity} • Malevolent • Normal battle completion.`;
      appendBattleLog(message,'victory');
      if(els.battleResultText)els.battleResultText.textContent+=' '+message;
      renderPotionInventory();
    }else if(keyDrop.error)appendBattleLog(keyDrop.error,'status');
  }catch(error){console.warn('Normal battle Key reward failed safely:',error);}
  recordQuestBattleCompletion(battleState);
  renderBattleLoot(battleState);
  let replayable = false;
  try { replayable = canReplayBattleTeam(); } catch (error) { console.warn('Replay check failed safely:', error); }
  if (els.battleAutoAgainButton) {
    els.battleAutoAgainButton.disabled = !replayable;
    els.battleAutoAgainButton.textContent = replayable ? '⚔️ Battle Again' : 'Team Unavailable';
  }

  els.battleArena?.classList.add('hidden');
  setBattleModalLock(false);
  const battleResultView = els.battleVictory;
  if (battleResultView) {
    battleResultView.classList.remove('hidden', 'battle-result--neutral', 'battle-result--victory', 'battle-result--defeat');
    battleResultView.classList.add(playerWon ? 'battle-result--victory' : 'battle-result--defeat');
    battleResultView.setAttribute('aria-hidden', 'false');
  } else {
    console.warn('Battle result view is missing; result data was still processed.');
  }
  if (replayable) scheduleAutoContinueBattle();
}

// Explicit alias for integrations that expect an endBattle() API.
function endBattle(playerWon) {
  if (!battleState || battleState.finished) return;
  finishBattle(Boolean(playerWon));
}

function startBattle(useExistingSetup = true, autoStart = false) {
  renderBattleLoot(null);
  if(window.PortalsSystem?.active){if(window.PortalParty?.active){try{window.PortalParty.ready(window.PortalsSystem.getWires());}catch(error){window.PortalsSystem.message(error.message);}}else window.PortalsSystem.startSolo();return;}
  clearAutoContinueBattleTimer();
  if (isBattleMatchActive() || isImportingSave || gameInputLocked() || window.EquipmentSystem?.blocked) return;
  if (isBossEventBattle()) syncGameClockToNow();
  const setupTeam = useExistingSetup ? battleState?.setup?.team : null;
  if (isTowerBattle() && window.TowerSystem?.completed(getTowerWeatherMode())) return;
  if (!Array.isArray(setupTeam) || setupTeam.length !== getBattleTeamSize() || !isBattleSetupValid(setupTeam)) return;
  if (isTimeTrialBattle() && !window.TimeTrialSystem.canEnter(getBattleMode())) return;
  if (isBossEventBattle() && !window.BossEventSystem.canEnter(getBossEventType())) { renderBossEventControls(); return; }
  if(isSpookyBattle()){if(!window.SpookySystem.canEnter())return;if(!window.SpookySystem.ensureChoice()){showSpookyChoices();return;}}
  if (isRaidBattle() && !window.RaidSystem.canEnter(getRaidType())) return;
  if (isTowerBattle() && setupTeam.some(slot => !window.TowerSystem?.eligiblePlayerCard(getCardById(slot.cardId), getVariantEntries(slot.cardId).find(entry => entry.key === slot.variantKey), getTowerWeatherMode(), WEATHERS))) return;

  if(isRiftBattle()&&!window.RiftSystem.canEnter()){window.RiftSystem.renderControls(true);return;}
  const riftGuaranteed=isRiftBattle()?window.RiftSystem.chooseGuarantee(autoStart||autoContinueBattleEnabled):false;

  // Each attempt uses new unit objects. Tower preserves its floor blueprint
  // while Arena continues to select a fresh random opponent/team.
  clearBattleTurnTimer();
  clearBattleAnimationTimers();
  battleState = {
    ...(battleState || {}),
    currentOpponent: null,
    finished: false,
    isBattling: true,
    currentTurn: 0
  };

  const playerTeam = setupTeam.map(slot => {
    const card = getCardById(slot.cardId);
    const entry = getBattleVariantEntries(card.id).find(candidate => candidate.key === slot.variantKey);
    const display = getDisplayCard(card, entry.mutations);
    return {
      card,progressCardId:card.id,statPotential:display.statPotential,
      mutations: entry.mutations,
      variantKey: entry.key,
      cardInstance:{cardId:card.id,variantKey:entry.key,copy:slot.copy||0},
      display,
      hp: display.hp,
      maxHp: display.hp,
      atk: display.atk,
      defeated: false
    };
  });

  window.RelicSystem.attachTeam(playerTeam);
  window.ArtifactSystem.attachTeam(playerTeam);
  if (isTowerBattle() && window.TowerSystem?.completed(getTowerWeatherMode())) return;
  const towerFloor = isTowerBattle() ? window.TowerSystem.nextFloor(getTowerWeatherMode()) : null;
  const towerWeather = isTowerBattle() ? getTowerWeatherMode() : null;
  const raidType = isRaidBattle() ? getRaidType() : null;
  const bossEventType = isBossEventBattle() ? getBossEventType() : null;
  const riftType=isRiftBattle()?window.RiftSystem.rotation().type:null;
  const enemyTeam = isRiftBattle()?window.RiftSystem.enemies(Math.random,riftType):isSpookyBattle()?window.SpookySystem.enemies():isBossEventBattle() ? window.BossEventSystem.enemies(bossEventType) : isRaidBattle() ? window.RaidSystem.enemies(raidType) : isTimeTrialBattle() ? window.TimeTrialSystem.enemies(getBattleMode(), playerTeam[0]) : isTowerBattle() ? window.TowerSystem.getOpponents(ALL_CARDS, towerFloor, towerWeather, WEATHERS) : chooseBattleEnemyTeam(playerTeam);
  if (enemyTeam.length !== (isSpookyBattle() ? window.SpookySystem.ENEMY_TEAM_SIZE : isBossEventBattle() ? 1 : isRaidBattle() ? window.RaidSystem.TYPES[getRaidType()].enemies.length : playerTeam.length)) { battleState.isBattling = false; return; }
  const playerPower = calculateBattleTeamPower(playerTeam);
  const enemyPower = calculateBattleTeamPower(enemyTeam);

  const mode = getBattleMode();
  const teamSize = getBattleTeamSize();

  battleState = {
    mode,
    championChoices: { aqua: document.querySelector('input[name="aquaBattleMode"]:checked')?.value || 'hp' },
    towerFloor, towerWeather,riftType,
    currentOpponent: enemyTeam[0] || null,
    setup: { team: setupTeam.map(slot => ({ ...slot })), activeIndex: 0 },
    turn: 'player',
    finished: false,
    isBattling: true,
    currentTurn: 0,
    nextTurnAt: null,
    playerIndex: 0,
    enemyIndex: 0,
    playerTeam,
    enemyTeam,
    playerPower,
    enemyPower,
    startedAt: Date.now(),
    initialPlayerLevel: Math.max(1, playerTeam.length ? playerTeam.reduce((sum, unit) => sum + (Number(unit?.level) || 1), 0) / playerTeam.length : 1),
    initialEnemyLevel: Math.max(1, enemyTeam.length ? enemyTeam.reduce((sum, unit) => sum + (Number(unit?.level) || 1), 0) / enemyTeam.length : 1),
    enemyBaseValue: Math.max(0, enemyTeam.reduce((sum, unit) => sum + getSalvageValue(unit?.card, unit?.mutations || []), 0)),
    player: playerTeam[0],
    enemy: enemyTeam[0]
  };

  if(isRiftBattle()){try{window.RiftSystem.start(battleState,riftGuaranteed);}catch(error){battleState.isBattling=false;window.alert(error.message);renderBattleSelection();return;}}
  if(isSpookyBattle()){try{window.SpookySystem.start(battleState);}catch(error){battleState.isBattling=false;window.alert(error.message);renderBattleSelection();return;}}
  if (isBossEventBattle()) {
    try { window.BossEventSystem.start(battleState,bossEventType); }
    catch(error) { battleState.isBattling=false; window.alert(error.message); renderBattleSelection(); return; }
  }
  if (isRaidBattle()) {
    try { window.RaidSystem.start(battleState, raidType); }
    catch (error) { battleState.isBattling = false; window.alert(error.message); renderBattleSelection(); return; }
  }
  if (isTimeTrialBattle()) {
    try { window.TimeTrialSystem.start(battleState); }
    catch (error) {
      battleState.isBattling = false; window.alert(error.message); renderBattleSelection(); return;
    }
  }
  try { battleState.questContext = window.QuestSystem.battleContext(battleState, getActiveWeatherDefinitions().map(w => w.id)); }
  catch (error) { appendBattleLog(error.message, 'status'); }
  window.RollPerformanceSystem.cancel(paintBattleLog);pendingBattleLogs=[];window.BattleLogView.restore(document);
  window.ChristmasEvent.startCombat(battleState);
  window.PassiveSystem?.beginBattle?.(battleState);
  if (isTimeTrialBattle()) window.TimeTrialSystem.prepareAfterEntry(battleState);
  document.getElementById('timeTrialSummary')?.classList.add('hidden');
  document.getElementById('timeTrialResultShopButton')?.classList.add('hidden');
  document.getElementById('riftSummary')?.classList.add('hidden');
  document.getElementById('riftResultShopButton')?.classList.add('hidden');
  document.getElementById('bossEventSummary')?.classList.add('hidden');
  document.getElementById('bossEventResultShopButton')?.classList.add('hidden');
  document.getElementById('spookySummary')?.classList.add('hidden');
  document.getElementById('raidSummary')?.classList.add('hidden');
  document.getElementById('raidResultShopButton')?.classList.add('hidden');
  battleState.playerPower = calculateBattleTeamPower(battleState.playerTeam);
  battleState.enemyPower = calculateBattleTeamPower(battleState.enemyTeam);

  els.battleSetup?.classList.add('hidden');
  setBattleModalLock(true);
  els.battleVictory?.classList.add('hidden');
  els.battleVictory?.setAttribute('aria-hidden', 'true');
  els.battleArena?.classList.remove('hidden');
  window.BattleWeatherHud?.render();

  appendBattleLog(`${mode} battle begins: ${playerTeam[0].display.name} leads the line.`);
  appendBattleLog(isSpookyBattle()?`${getBattleModeLabel()} • Spooky Coins only • Auto Continue disabled.`:isBossEventBattle() ? `${getBattleModeLabel()} • 12-hour rotation window • Type-specific coins and exclusive drops only.` : isRaidBattle() ? `${getBattleModeLabel()} • ${window.RaidSystem.TYPES[getRaidType()].enemies.length} preset opponent(s) • Type-specific Coins and exclusive drops only.` : isTimeTrialBattle() ? `${getBattleModeLabel()} • ${window.TimeTrialSystem.remaining(battleState) / 1000}s limit • ${window.TimeTrialSystem.isExp(mode)?'Speed Battle Potion ignored':'Speed Battle Potion supported'}.` : isTowerBattle() ? `🏰 ${towerWeather.toUpperCase()} Tower • Floor ${towerFloor}${window.TowerSystem.isElite(towerFloor) ? ' • ELITE' : ''} • 3 Minions + 1 Boss. Stats scale with floor, never player stats.` : `Enemy levels are adaptive to your current team power. ${enemyTeam.map(unit => `Lv. ${unit.level}`).join(', ')}.`);
  if (!isTimeTrialBattle() && !isRaidBattle() && !isBossEventBattle() && !isSpookyBattle()) appendBattleLog(isTowerBattle() ? `Tower enemy elements follow the selected type; player native-weather / mutation entry rules remain separate.` : `Enemy mutations are active-weather boosted (70% roll chance).`);
  appendBattleLog(`First strike begins in ${getBattleTurnMs() / 1000} seconds. ${teamSize} player fighter${teamSize === 1 ? '' : 's'} vs ${enemyTeam.length} enemies.`, 'player');
  renderBattleStats();
  if (isBossEventBattle()) renderBossEventControls();
  if(isSpookyBattle())renderSpookyControls();
  scheduleNextBattleTurn();
}

function executeBattleTurn() {
  if (!battleState || battleState.finished || !battleState.playerTeam || !battleState.enemyTeam) return;
  if(isSpookyBattle()&&!window.SpookySystem.isOpen()){finishSpookyBattle(false);return;}
  if (isTimeTrialBattle() && window.TimeTrialSystem.expired(battleState)) { window.TimeTrialSystem.checkDeadline(); return; }

  try {
    battleState.currentTurn = Math.max(0, Number(battleState.currentTurn) || 0) + 1;
    appendBattleLog(`TURN ${battleState.currentTurn} • ${battleState.turn === 'player' ? 'PLAYER' : 'ENEMY'} ATTACK`, battleState.turn === 'player' ? 'player' : 'enemy');
    const actedSide = battleState.turn;
    window.ChristmasEvent.advanceCombat(battleState,battleState.scheduledTurnMs||getBattleTurnMs());
    let resolution = window.PassiveSystem?.resolveTurn?.(battleState) || { ended: false, winner: null };
    if (isTimeTrialBattle()) resolution = window.TimeTrialSystem.afterTurn(battleState, resolution, actedSide);

    battleState.playerPower = calculateBattleTeamPower(battleState.playerTeam);
    battleState.enemyPower = calculateBattleTeamPower(battleState.enemyTeam);

    renderBattleStats();

    if (resolution.ended) {
      finishBattle(resolution.winner === 'player');
      return;
    }

    scheduleNextBattleTurn();
  } catch (error) {
    console.error('Battle turn failed safely:', error);
    if(isSpookyBattle()){finishSpookyBattle(false);return;}
    if (isTimeTrialBattle()) { finishTimeTrialBattle(false, 'save-error'); return; }
    appendBattleLog('Battle turn encountered a recoverable error. The turn was skipped.', 'defeat');
    window.ArenaTurnView?.reportRecovery(battleState);
    if (battleState?.turn) {
      battleState.turn = battleState.turn === 'player' ? 'enemy' : 'player';
    }
    scheduleNextBattleTurn();
  }
}


// ============================================================
// MODULAR INVENTORY / TOWER UI ADAPTERS
// Only UI binding and coordination live here. All mechanics and storage are
// implemented in inventory.js and tower.js.
// ============================================================
function grantTimeTrialExperience(cardId, amount, owner, receipt) {
  const info = getCardLevelInfo(cardId);
  if(receipt&&state.trainingDummyRewardReceipt===receipt)return {gained:0,level:info.level,levelUps:0,duplicate:true};
  if (!amount || info.level >= CARD_LEVEL_MAX) return { gained: 0, level: info.level, levelUps: 0 };
  const before = JSON.parse(JSON.stringify(state));
  if(receipt)state.trainingDummyRewardReceipt=receipt;
  const oldMultiplier = getCardLevelStatMultiplier(cardId);
  const result = grantCardExperience(cardId, amount, owner);
  state.experience += result.gained;
  if (!saveState()) { state = before; return null; }
  const ratio = getCardLevelStatMultiplier(cardId) / oldMultiplier;
  window.PassiveSystem?.applyRuntimeLevelGrowth(owner, ratio);
  return result;
}

// The minigame owns no combat/roll state. Its store joins the existing cloud snapshot.
let penaltyReturnToArena=false;
function canPlayPenalty(){return !isImportingSave&&!saveTransferBusy&&!isSimulationActive()&&!isBattleMatchActive()&&!window.PortalsSystem?.active&&!window.InfinitySystem?.active&&!window.EquipmentSystem?.blocked&&!window.ExpFoodSystem?.blocked;}
function openPenalty(){
  if(!canPlayPenalty())return;
  penaltyReturnToArena=!els.battleModal?.classList.contains('hidden');
  if(window.PenaltyView.open())closeModal('battleModal');
}
document.getElementById('penaltyOpenButton')?.addEventListener('click',openPenalty);
// Rift adapters reuse standard Arena selection, results and auto-continue.
function grantRiftCard(drop,attemptId){
  const card=getCardById(drop.cardId);if(!card?.riftOnly||!/^\d+_\d+$/.test(String(attemptId)))return false;
  if(state.riftCardReceipt===attemptId)return true;const previous=JSON.parse(JSON.stringify(state));
  try{
    const ids=normalizeCardMutations(drop.mutationIds),key=canonicalVariantKey(card.id,ids);
    state.unlocked[card.id]=getUnlockedCountById(card.id)+1;
    state.mutations[key]=Math.max(0,Number(state.mutations[key])||0)+1;
    state.inventory[key]={id:card.id,cardId:card.id,mutationIds:ids,mutation:ids.join('+'),count:Math.max(0,Number(state.inventory[key]?.count)||0)+1};
    ensureCardProgress(card.id);state.riftCardReceipt=attemptId;if(!saveState())throw Error('Unable to save Rift card.');return true;
  }catch(error){state=previous;console.warn(error.message);return false;}
}
function finishRiftBattle(won){
  if(!battleState?.rift||battleState.finished)return;let summary;
  try{summary=window.RiftSystem.finish(battleState,won);}catch(error){summary={won:false,shards:0,error:error.message};appendBattleLog(error.message,'defeat');}
  if(!summary)return;
  if(!summary.error){battleState.questResultWon=summary.won;recordQuestBattleCompletion(battleState);}
  clearAutoContinueBattleTimer();clearBattleTurnTimer();clearBattleAnimationTimers();
  battleState.finished=true;battleState.isBattling=false;battleState.outcome=summary.won?'victory':'defeat';
  rememberBattleLoot(battleState,'item','rift_shard',summary.shards);rememberLootCard(battleState,summary.card);
  if(summary.item)rememberBattleLoot(battleState,'item',summary.item.id,summary.item.quantity||1);
  if(summary.relic?.metadata?.relic)rememberBattleLoot(battleState,'relic',summary.relic.metadata.relic.kind,1,{roll:summary.relic.metadata.relic,note:summary.relic.metadata.relic.rarity});
  renderBattleLoot(battleState);
  const card=summary.card?getCardById(summary.card.cardId):null,mutation=summary.card?.mutationIds.map(id=>MUTATION_BY_ID[id].name).join(' + '),relic=summary.relic;
  setViewText('riftSummary',`${window.RiftSystem.definition(summary.type||battleState.rift.type).name} • Rift Shards +${summary.shards}\n${card?`${mutation?'['+mutation+'] ':''}${card.name} x1\n`:''}${relic?`${relic.name} · ${relic.metadata.relic.rarity}${relic.metadata.relic.unique?' · UNIQUE':''}\n`:''}${summary.item?`${window.InventorySystem.getItem(summary.item.id)?.name||summary.item.id} x1\n`:''}${summary.guaranteed?'Guaranteed special drop\n':''}${summary.error||''}`);
  document.getElementById('riftSummary').classList.remove('hidden');document.getElementById('riftResultShopButton').classList.remove('hidden');
  els.battleResultTitle.textContent=summary.won?'RIFT CLEARED':'RIFT ATTEMPT ENDED';els.battleResultText.textContent=summary.error||(summary.won?'Rewards saved to Storage.':'Your cards are preserved.');els.battleResultPower.textContent=getBattleModeLabel();
  setViewText('battleResultBaseLabel','Rift Shards');setViewText('battleResultTimeLabel','Enemies');setViewText('battleResultLevelLabel','Special drops');
  window.InventorySystem.renderAmount(els.battleResultBaseValue,'rift_shard',summary.shards,'');els.battleResultTimeBonus.textContent='5';els.battleResultLevelDiff.textContent=summary.guaranteed?'Guaranteed':window.RiftSystem.dropText(summary.type||battleState.rift.type);
  els.battleResultCash.textContent='0 VNĐ';els.battleResultExp.textContent='0 EXP';els.battleResultDropRate.textContent='0%';els.battleResultLossStatus.textContent='NONE';
  refreshAchievements();updateStats();renderCollection();renderPotionInventory();window.RiftSystem.renderControls(true);
  els.battleArena.classList.add('hidden');setBattleModalLock(false);els.battleVictory.classList.remove('hidden','battle-result--neutral','battle-result--victory','battle-result--defeat');els.battleVictory.classList.add(summary.won?'battle-result--victory':'battle-result--defeat');els.battleVictory.setAttribute('aria-hidden','false');
  if(!summary.error&&canReplayBattleTeam())scheduleAutoContinueBattle();
}
document.getElementById('riftShopOpenButton')?.addEventListener('click',()=>openModal('riftShopModal'));
document.getElementById('riftResultShopButton')?.addEventListener('click',()=>openModal('riftShopModal'));
// Boss Event adapters: business rules and storage remain in boss_event.js.
function grantBossEventCard(drop,attemptId) {
  const card=getCardById(drop.cardId);
  if(!card?.bossEventOnly||!/^[0-9]+_[0-9]+$/.test(String(attemptId)))return false;
  const receipt=`boss_event_${attemptId}`;
  if(state.achievementRewardReceipts?.[receipt])return true;
  const previous=JSON.parse(JSON.stringify(state));
  try {
    const ids=normalizeCardMutations(drop.mutationIds),key=canonicalVariantKey(card.id,ids);
    state.unlocked[card.id]=getUnlockedCountById(card.id)+1;
    state.mutations[key]=Math.max(0,Number(state.mutations[key])||0)+1;
    state.inventory[key]={id:card.id,cardId:card.id,mutationIds:ids,mutation:ids.join('+'),count:Math.max(0,Number(state.inventory[key]?.count)||0)+1};
    ensureCardProgress(card.id);state.achievementRewardReceipts[receipt]=true;
    if(!saveState())throw Error('Không thể lưu thẻ Boss Event.');window.DropAudioSystem?.play(card.id);return true;
  } catch(error) {state=previous;console.warn(error.message);return false;}
}
function renderBossEventControls() {
  const event=window.BossEventSystem,active=isBossEventBattle(),type=getBossEventType();
  els.battleModal?.classList.toggle('boss-event-mode',active);
  document.getElementById('bossEventControls')?.classList.toggle('hidden',!active);
  if(!active)return;
  const progress=event.snapshot(type),range=event.coinRange(progress.difficulty),boss=event.enemies(type)[0];
  const def=event.TYPES[type],native=getCardById(def.cardId);
  const rotation=event.rotation();
  setViewText('bossEventActiveName',def.name);
  setViewText('bossEventAvailability',progress.available?`OPEN • Rotates in ${formatWeatherCountdown(rotation.remainingMs/1000)} • 00:00 / 12:00 UTC+7`:`ROTATED OUT • Active: ${event.TYPES[rotation.type].name}`);
  const slider=document.getElementById('bossEventDifficulty');if (!slider) return;slider.value=progress.difficulty;slider.disabled=isBattleMatchActive();
  syncDifficultyNumber('bossEvent', progress.difficulty);
  setViewText('bossEventDifficultyValue', `${progress.difficulty} • Boss Lv.${progress.difficulty}`);
  setViewText('bossEventBalance', `${progress.coins.toLocaleString('en-US')} ${def.coinName}`);
  const dropName=def.itemId?window.InventorySystem.getItem(def.itemId).name:native.name;
  setViewText('bossEventRules', `5 player cards vs 1 ${native.name} • No entry key or stat upgrade tree • Separate victory rolls shown below.`);
  setViewText('bossEventStats', `Boss HP ${boss.maxHp.toLocaleString('en-US')} • ATK ${boss.atk.toLocaleString('en-US')} • Speed Battle Potion applies. The active 12-hour Event is checked before every Continue.`);
  if(!isBattleMatchActive()){els.battleStartButton.disabled=!isBattleSetupValid()||!event.canEnter(type);els.battleStartButton.textContent=`Challenge ${def.name} • 5 cards`;renderBattleDropPreview();}
  if(battleState?.finished){const can=canReplayBattleTeam();els.battleAutoAgainButton.disabled=!can;els.battleAutoAgainButton.textContent=can?`Continue ${def.name}`:'Event rotated out — reopen Boss Event';if(!can)clearAutoContinueBattleTimer();}
}
function renderBossEventShop() {
  const event=window.BossEventSystem,type=getBossEventType();
  setViewText('bossEventShopTitle', `${event.TYPES[type].name} Shop`);
  setViewText('bossEventShopBalance', `${event.snapshot(type).coins.toLocaleString('en-US')} ${event.TYPES[type].coinName} • No stat upgrades`);
  event.renderShop(document.getElementById('bossEventShopGrid'),type,()=>{renderBossEventShop();renderBossEventControls();renderPotionInventory();});
}
function finishBossEventBattle(won) {
  if(!battleState?.bossEvent||battleState.finished)return;
  let summary;
  try {summary=window.BossEventSystem.finish(battleState,won);}
  catch(error){summary={won:false,coins:0,card:null,type:battleState.bossEvent.type,difficulty:battleState.bossEvent.difficulty,error:error.message};appendBattleLog(error.message,'defeat');}
  if(!summary)return;
  if (!summary.error) { battleState.questResultWon = summary.won; recordQuestBattleCompletion(battleState); }
  clearAutoContinueBattleTimer();clearBattleTurnTimer();clearBattleAnimationTimers();
  battleState.finished=true;battleState.isBattling=false;battleState.outcome=summary.won?'victory':'defeat';
  rememberBattleLoot(battleState,'currency','boss:'+summary.type,summary.coins);rememberLootCard(battleState,summary.card);
  if(summary.item)rememberBattleLoot(battleState,'item',summary.item.id,summary.item.quantity);
  if(summary.relic?.roll)rememberBattleLoot(battleState,'relic',summary.relic.roll.kind||'jackal_guns',1,{roll:summary.relic.roll,note:summary.relic.roll.rarity});
  renderBattleLoot(battleState);
  const card=summary.card?getCardById(summary.card.cardId):null,mutations=summary.card?.mutationIds.map(id=>MUTATION_BY_ID[id]?.name||id).join(' + ');
  const def=window.BossEventSystem.TYPES[summary.type],native=getCardById(def.cardId);
  const item=summary.item?window.InventorySystem.getItem(summary.item.id):null;
  const dropName=def.itemId?window.InventorySystem.getItem(def.itemId).name:native.name;
  const body=document.getElementById('bossEventSummary');
  body.textContent=`${def.name} • Difficulty ${summary.difficulty}\n${def.coinName}: +${summary.coins} • Drop x${(summary.dropMultiplier||1).toFixed(2)}\n${card?`Exclusive card: ${mutations?`[${mutations}] `:''}${card.name}\n`:''}${item?`${item.name} x${summary.item.quantity}\n`:''}${summary.relic?`Special Relic: Jackal Guns · ${summary.relic.roll.rarity}${summary.relic.roll.unique?' · UNIQUE':''} x1\n${window.RelicSystem.describe(summary.relic.roll)}\n`:''}No VNĐ • No EXP • No standard potion/key rolls${summary.error?`\n${summary.error}`:''}`;
  body.classList.remove('hidden');document.getElementById('bossEventResultShopButton')?.classList.remove('hidden');
  els.battleResultTitle.textContent=summary.won?'🩸 BOSS DEFEATED':'🩸 EVENT ATTEMPT ENDED';
  els.battleResultText.textContent=summary.error||(summary.won?`${native.name} and all remaining enemies were defeated.`:`Your collection is preserved. The active rotation is checked before the next attempt.`);
  els.battleResultPower.textContent=getBattleModeLabel();
  for(const [id,label]of Object.entries({battleResultBaseLabel:def.coinName,battleResultTimeLabel:'Boss level',battleResultLevelLabel:`${dropName} drop chance`}))setViewText(id, label);
  els.battleResultBaseValue.textContent=String(summary.coins);els.battleResultTimeBonus.textContent=`Lv.${summary.difficulty}`;els.battleResultLevelDiff.textContent=`${(window.BossEventSystem.dropChance(summary.difficulty,summary.type)*100).toFixed(2)}%`;
  els.battleResultCash.textContent='0 VNĐ';els.battleResultExp.textContent='0 EXP';els.battleResultDropRate.textContent='0%';els.battleResultLossStatus.textContent='NONE';
  refreshAchievements();updateStats();renderCollection();renderPotionInventory();renderBossEventControls();
  if(!document.getElementById('bossEventShopModal')?.classList.contains('hidden'))renderBossEventShop();
  els.battleArena.classList.add('hidden');setBattleModalLock(false);els.battleVictory.classList.remove('hidden','battle-result--neutral','battle-result--victory','battle-result--defeat');els.battleVictory.classList.add(summary.won?'battle-result--victory':'battle-result--defeat');els.battleVictory.setAttribute('aria-hidden','false');
  if(canReplayBattleTeam())scheduleAutoContinueBattle();
}
document.getElementById('bossEventShopOpenButton')?.addEventListener('click',()=>openModal('bossEventShopModal'));
document.getElementById('bossEventResultShopButton')?.addEventListener('click',()=>openModal('bossEventShopModal'));
document.getElementById('bossEventDifficulty')?.addEventListener('input',event=>{window.BossEventSystem.setDifficulty(getBossEventType(),event.target.value);renderBossEventControls();});

// New Raid rewards are repeatable. Legacy pending rewards keep their original
// one-time receipt semantics so installing mid-recovery cannot duplicate them.
function grantRaidSecret(drop,attemptId,version) {
  const card=getCardById(drop?.cardId);
  if(!card?.raidOnly||!window.RaidSystem.REWARD_CARDS.includes(card.id)||typeof attemptId!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(attemptId))return false;
  if(state.raidCardReceipts?.[card.id]===attemptId||card.id==='pain'&&state.akatsukiCardReceipt===attemptId)return true;
  if(version!==2&&card.id!=='pain'&&(getOwnedCardCount(card.id)>0||state.achievementRewardReceipts?.[card.unlockRequirement]===true))return true;
  const previous=JSON.parse(JSON.stringify(state));
  try{
    const ids=normalizeCardMutations(drop.mutationIds),key=canonicalVariantKey(card.id,ids);
    const owned=getOwnedCardCount(card.id),variant=Math.max(Number(state.mutations[key])||0,Number(state.inventory[key]?.count)||0);
    if(owned>=Number.MAX_SAFE_INTEGER||variant>=Number.MAX_SAFE_INTEGER)return false;
    state.unlocked[card.id]=owned+1;state.mutations[key]=variant+1;
    state.inventory[key]={id:card.id,cardId:card.id,mutation:ids.join('+'),mutationIds:ids,count:variant+1};
    ensureCardProgress(card.id);state.raidCardReceipts ||= {};state.raidCardReceipts[card.id]=attemptId;
    if(card.id==='pain')state.akatsukiCardReceipt=attemptId;
    else {state.achievementRewardReceipts ||= {};state.achievementRewardReceipts[card.unlockRequirement]=true;}
    if(!saveState(true))throw Error('Unable to save Raid card reward. Reward remains pending.');
    window.RollPerformanceSystem?.acquired(state,card.id,key);return true;
  }catch(error){state=previous;window.RollPerformanceSystem?.invalidateOwnership();console.warn(error.message);return false;}
}

function renderRaidControls() {
  const raid = window.RaidSystem;
  if (!raid) return;
  const controls = document.getElementById('raidControls'); controls?.classList.toggle('hidden', !isRaidBattle());
  const type = getRaidType(), progress = raid.snapshot(type), range = raid.coinRange(progress.difficulty);
  const typeSelect=document.getElementById('raidTypeSelect');if(typeSelect)typeSelect.disabled=isBattleMatchActive();
  const slider = document.getElementById('raidDifficulty'); if (!controls || !slider) return; slider.value = progress.difficulty; slider.disabled = isBattleMatchActive();
  syncDifficultyNumber('raid', progress.difficulty);
  setViewText('raidDifficultyValue', `${progress.difficulty} • Enemy Lv.${progress.difficulty}`);
  const def=raid.TYPES[type],material=raid.rewardItemId(type),dropName=material?window.InventorySystem.getItem(material)?.name:'secret card';
  setViewText('raidBalances', `${def.keyId?window.InventorySystem.quantity(def.keyId)+' Keys':'Free entry'} • ${progress.coins.toLocaleString('en-US')} ${def.coinName} • Team HP/ATK +${progress.upgradeLevel}%`);
  setViewText('raidRules', `4 player cards vs ${def.enemies.length} preset opponent(s) • ${def.keyId?'1 Key per entry':'Free entry'} • Exclusive card drops are repeatable • Speed Battle Potion applies.`);
  setViewText('raidEnemyPreviewTitle',`Preset boss lineup • ${def.enemies.length} opponent${def.enemies.length===1?'':'s'} • ${raid.ENEMY_ELEMENTS[type]} Element`);
  const list = document.getElementById('raidEnemyPreview'); if (!list) return; list.replaceChildren();
  for (const enemy of raid.preview(type)) { const li = document.createElement("li"); li.textContent = `${enemy.card.name} • Lv.${enemy.level} • HP ${enemy.hpMin.toLocaleString("en-US")}–${enemy.hpMax.toLocaleString("en-US")} • ATK ${enemy.atkMin.toLocaleString("en-US")}–${enemy.atkMax.toLocaleString("en-US")}`; list.append(li); }
  if (isRaidBattle() && !isBattleMatchActive()){els.battleStartButton.disabled = !isBattleSetupValid() || !raid.canEnter(type);renderBattleDropPreview();}
}

function renderRaidShop() {
  const raid = window.RaidSystem, type = getRaidType(), progress = raid.snapshot(type);
  setViewText('raidShopTitle', `${raid.TYPES[type].name} Shop`);
  setViewText('raidShopBalance', `${progress.coins.toLocaleString('en-US')} ${raid.TYPES[type].coinName} • Team HP/ATK +${progress.upgradeLevel}%`);
  raid.renderShop(document.getElementById('raidShopGrid'), type, () => {
    renderRaidShop(); renderRaidControls(); renderPotionInventory();
    if (battleState && !isBattleMatchActive()) renderBattleSelection();
  });
}

function finishRaidBattle(won) {
  if (!battleState?.raid || battleState.finished) return;
  if (won && window.PassiveSystem.checkBattleWinner(battleState) !== 'player') return;
  let summary;
  try { summary = window.RaidSystem.finish(battleState, won); }
  catch (error) { summary = { won: false, coins: 0, secret: null, type: battleState.raid.type, difficulty: battleState.raid.difficulty, error: error.message }; appendBattleLog(error.message, 'defeat'); }
  if (!summary) return;
  if (!summary.error) { battleState.questResultWon = summary.won; recordQuestBattleCompletion(battleState); }
  clearAutoContinueBattleTimer(); clearBattleTurnTimer(); clearBattleAnimationTimers();
  battleState.finished = true; battleState.isBattling = false; battleState.outcome = summary.won ? 'victory' : 'defeat';
  rememberBattleLoot(battleState,'currency','raid:'+summary.type,summary.coins);
  rememberLootCard(battleState,summary.secret);for(const drop of summary.cards||[])rememberLootCard(battleState,drop);
  if(summary.item)rememberBattleLoot(battleState,'item',summary.item.id,summary.item.quantity);
  renderBattleLoot(battleState);
  const secret = summary.secret ? getCardById(summary.secret.cardId) : null;
  const mutationLabel = summary.secret?.mutationIds.length ? ` [${summary.secret.mutationIds.map(id => MUTATION_BY_ID[id]?.name || id).join(' + ')}]` : '';
  const body = document.getElementById('raidSummary');
  body.textContent = `${window.RaidSystem.TYPES[summary.type].name} • Difficulty ${summary.difficulty}\n${window.RaidSystem.TYPES[summary.type].coinName}: +${summary.coins} • Drop x${(summary.dropMultiplier || 1).toFixed(2)}\n${secret ? `Exclusive card: ${secret.name}${mutationLabel}\n` : ''}${(summary.cards||[]).map(c=>`Exclusive card: ${getCardById(c.cardId)?.name}${c.mutationIds.length?' ['+c.mutationIds.map(id=>MUTATION_BY_ID[id]?.name||id).join(' + ')+']':''}\n`).join('')}${summary.item ? `${window.InventorySystem.getItem(summary.item.id)?.name||summary.item.id} +${summary.item.quantity}\n` : ''}No VNĐ • No EXP • No standard potion/key rolls${summary.error ? `\n${summary.error}` : ''}`; body.classList.remove('hidden');
  document.getElementById('raidResultShopButton')?.classList.remove('hidden');
  els.battleResultTitle.textContent = summary.won ? '⚓ RAID COMPLETE' : '⚓ RAID ENDED';
  els.battleResultText.textContent = summary.error || (summary.won ? 'The entire boss lineup and all remaining enemies were defeated.' : 'Your collection is preserved. A new entry costs another Key.');
  els.battleResultPower.textContent = getBattleModeLabel();
  for (const [id, label] of Object.entries({ battleResultBaseLabel: 'Raid Coins', battleResultTimeLabel: 'Enemy Level', battleResultLevelLabel: 'Raid Team HP/ATK' })) setViewText(id, label);
  els.battleResultBaseValue.textContent = String(summary.coins); els.battleResultTimeBonus.textContent = `Lv.${summary.difficulty}`; els.battleResultLevelDiff.textContent = `+${battleState.raid.upgradeLevel}%`;
  els.battleResultCash.textContent = '0 VNĐ'; els.battleResultExp.textContent = '0 EXP'; els.battleResultDropRate.textContent = '0%'; els.battleResultLossStatus.textContent = 'NONE';
  refreshAchievements(); updateStats(); renderCollection(); renderRaidControls(); renderPotionInventory();
  if (!document.getElementById('raidShopModal')?.classList.contains('hidden')) renderRaidShop();
  const replayable = canReplayBattleTeam(); els.battleAutoAgainButton.disabled = !replayable; els.battleAutoAgainButton.textContent = replayable ? 'Raid Again • 1 Key' : `Need ${window.InventorySystem.getItem(window.RaidSystem.TYPES[getRaidType()].keyId)?.name || 'Raid Key'}`;
  els.battleArena.classList.add('hidden'); setBattleModalLock(false); els.battleVictory.classList.remove('hidden', 'battle-result--neutral', 'battle-result--victory', 'battle-result--defeat'); els.battleVictory.classList.add(summary.won ? 'battle-result--victory' : 'battle-result--defeat'); els.battleVictory.setAttribute('aria-hidden', 'false');
  if (replayable) scheduleAutoContinueBattle();
}

function renderTimeTrialControls() {
  window.TrainingDummySystem.render(battleState);
  const trial = window.TimeTrialSystem;
  if (!trial) return;
  const mode = getBattleMode(), active = trial.isMode(mode), exp = trial.isExp(mode);
  const controls = document.getElementById('timeTrialControls');
  controls?.classList.toggle('hidden', !active);
  setViewText('timeTrialProgress', exp ? `${window.InventorySystem.quantity(trial.TICKET_ID)} EXP Tickets` : `Room ${trial.currentRoom(mode)} • Best cleared ${trial.bestRoomFor(mode)}${mode==='material-time-trial'?' • Material Tickets: '+window.InventorySystem.quantity(trial.MATERIAL_TICKET_ID):''}`);
  setViewText('timeTrialBalance', `${trial.shards.toLocaleString('en-US')} Shards`);
  const skip=document.getElementById('timeTrialSkipControls'),skipInput=document.getElementById('timeTrialSkipRoom'),skipButton=document.getElementById('timeTrialSkipButton');
  if(skip)skip.hidden=mode!==trial.MODES.normal;
  renderAutoSkipRoom();
  const cap=trial.skipCap(),canSkip=mode===trial.MODES.normal&&canEvolveNow()&&cap>trial.room;
  if(skipInput){skipInput.min=trial.room+1;skipInput.max=cap;skipInput.disabled=!canSkip;if(document.activeElement!==skipInput&&(!skipInput.value||Number(skipInput.value)<=trial.room||Number(skipInput.value)>cap))skipInput.value=cap>trial.room?cap:'';}
  if(skipButton)skipButton.disabled=!canSkip;
  setViewText('timeTrialSkipHint',`Skip cap: Room ${cap} (40% of Best ${trial.bestRoom}). Destination room still needs a win. No skipped-room loot.`);

  setViewText('timeTrialRules', mode==='material-time-trial'?'4v4 • 1 Material Ticket per run • Enemies x3 • 2s / 180s; Speed Battle Potion: 1s / 90s • Independent materials per defeated enemy • No Shards, EXP or VNĐ. Defeat resets Material Room 1.':exp
    ? '1-second turns • 1 Ticket per attempt • 300s • Infinite EXP Training Dummy • Fixed 1 ATK • EXP = floor(total damage × 0.15) • Global EXP bonuses do not apply • No VNĐ, Shards or standard potions. Auto Continue uses another Ticket.'
    : '2-second turns / 180s per room; Speed Battle Potion: 1-second turns / 90s while active • 3 minions + 1 boss • Shards per defeated enemy • No EXP or VNĐ. Defeat, timeout or exit resets to Room 1. EXP and Drop bonuses apply to their respective rewards.');
  const timer = document.getElementById('timeTrialTimer');
  timer?.classList.toggle('hidden', !active || !battleState?.trial || battleState.finished);
  if (timer && active && battleState?.trial) {
    const seconds = Math.ceil(trial.remaining(battleState) / 1000);
    timer.textContent = `TIME LEFT ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}${exp ? ' • DAMAGE TRAINING' : ''}`;
    timer.classList.toggle('is-urgent', seconds <= 30);
  }
  if (active && !battleState?.isBattling && els.battleStartButton) {
    els.battleStartButton.disabled = !isBattleSetupValid() || !trial.canEnter(mode);
  }
}

function renderTimeTrialShop() {
  const trial = window.TimeTrialSystem;
  setViewText('timeTrialShopBalance', `${trial.shards.toLocaleString('en-US')} Shards • Potions / EXP Ticket: 50 • Speed Battle Potion: 200 • Material Ticket: 1,000`);
  trial.renderShop(document.getElementById('timeTrialShopGrid'), () => {
    renderTimeTrialShop(); renderTimeTrialControls(); renderPotionInventory();
    if (battleState && !battleState.isBattling) renderBattleSelection();
    if (battleState?.finished && isTimeTrialBattle()) {
      const replayable = canReplayBattleTeam();
      els.battleAutoAgainButton.disabled = !replayable;
      els.battleAutoAgainButton.textContent = trial.isExp(getBattleMode()) ? replayable ? 'EXP Trial Again • 1 Ticket' : 'Need an EXP Ticket' : getBattleMode()==='material-time-trial'?(replayable?`Continue Material • Room ${trial.currentRoom(getBattleMode())}`:'Need a Material Ticket'):`Continue • Room ${trial.room}`;
    }
  });
}

function finishTimeTrialBattle(won, reason = '') {
  if (!battleState?.trial || battleState.finished) return;
  const trial = window.TimeTrialSystem;
  if (won && !trial.isExp(battleState.mode) && window.PassiveSystem.checkBattleWinner(battleState) !== 'player') return;
  let summary;
  try { summary = trial.finish(battleState, won, reason); }
  catch (error) {
    const run = battleState.trial;
    summary = { won: false, exp: trial.isExp(battleState.mode),material:battleState.mode==='material-time-trial',materials:{...run.materials}, room: run.room, nextRoom: trial.currentRoom(battleState.mode),
      shards: run.shardsEarned, monsters: run.monsters, totalDamage:run.totalDamage,convertedExperience:run.convertedExperience,dps:run.dps,bestDps:trial.bestDps,newDpsRecord:false, experience: run.experience,
      progressPercent: run.progressPercent, levelUps: run.levelUps, reason: 'save-error' };
    appendBattleLog(error.message, 'defeat');
  }
  if (!summary) return;
  if(summary.reason!=='save-error'){summary.portalDropped=window.PortalsSystem.dropTimeTrial(battleState,summary.won);summary.akatsukiKey=window.RaidSystem.claimTimeTrialKey(battleState,summary.won);}
  if (summary.reason !== 'save-error') { battleState.questResultWon = summary.won; recordQuestBattleCompletion(battleState); }
  clearAutoContinueBattleTimer(); clearBattleTurnTimer(); clearBattleAnimationTimers();
  battleState.finished = true; battleState.isBattling = false;
  battleState.outcome = summary.won ? 'victory' : 'defeat';
  battleState.trial.reason=summary.reason;
  rememberBattleLoot(battleState,'currency','trial_shards',summary.shards);rememberBattleLoot(battleState,'currency','exp',summary.experience);
  for(const [id,n]of Object.entries(summary.materials||{}))rememberBattleLoot(battleState,'item',id,n);
  for(const portal of battleState.trial.portalRewards||[])rememberBattleLoot(battleState,'portal',portal.type,1,{tier:portal.tier});
  if(summary.akatsukiKey?.quantity)rememberBattleLoot(battleState,'item',window.RaidSystem.AKATSUKI_KEY.id,summary.akatsukiKey.quantity);
  renderBattleLoot(battleState);
  refreshAchievements(); saveState(); updateStats(); renderCollection(); renderTimeTrialControls();
  const body = document.getElementById('timeTrialSummary');
  body.textContent = summary.material?`Material Room ${summary.room} ${summary.won?'Cleared':'Failed'}\n${Object.entries(summary.materials||{}).map(([id,n])=>(window.InventorySystem.getItem(id)?.name||id)+' +'+n).join('\n')||'No materials dropped.'}\nNo Shards • No EXP • No VNĐ\n${summary.won?'Next Material Room: '+summary.nextRoom:'Material progress reset to Room 1'}`:summary.exp
    ? `Total Damage Dealt: ${(summary.totalDamage||0).toLocaleString('en-US')}\nConverted EXP Earned: +${(summary.convertedExperience||0).toLocaleString('en-US')} EXP\nApplied: +${summary.experience.toLocaleString('en-US')} EXP • ${summary.levelUps} level-ups • Level 100 cap respected\nDPS: ${Math.floor(summary.dps||0).toLocaleString('en-US')} • Best: ${Math.floor(summary.bestDps||trial.bestDps).toLocaleString('en-US')}${summary.newDpsRecord?'\n★ NEW HIGHEST DPS RECORD!':''}\nNo global EXP multiplier • No VNĐ or Shards`
    : `Room ${summary.room} ${summary.won ? 'Cleared' : 'Failed'}\nTime Trial Shards: +${summary.shards} • Drop x${window.InventorySystem.getDropMultiplier(battleState).toFixed(2)}\n${summary.won ? `Next: Room ${summary.nextRoom}` : 'Progress reset to Room 1'}\nNo EXP • No VNĐ • Victory: 1–3 Bread`;
  if(summary.portalDropped)body.textContent+='\n'+(battleState.trial.portalRewards||[]).map(p=>window.PortalRules.definition(p).name+' · '+window.PortalRules.tierName(p.tier)).join(' • ')+' received — open Storage → Portals.';
  if(summary.akatsukiKey?.quantity)body.textContent+=`\nAkatsuki Raid Key +${summary.akatsukiKey.quantity}`;
  body.classList.remove('hidden');body.classList.toggle('is-new-dps-record',Boolean(summary.exp&&summary.newDpsRecord));
  document.getElementById('timeTrialResultShopButton')?.classList.remove('hidden');
  els.battleResultTitle.textContent = summary.won ? '🏆 TIME TRIAL COMPLETE' : '⏱ TIME TRIAL ENDED';
  els.battleResultText.textContent = summary.reason === 'time-limit' ? 'Time limit reached.' : summary.won ? 'All room enemies defeated.' : 'Attempt ended. Your collection is preserved.';
  els.battleResultPower.textContent = `${getBattleModeLabel()} • ${Math.min(trial.LIMITS[battleState.mode] / 1000, (Date.now() - battleState.trial.startedAt) / 1000).toFixed(1)}s`;
  for (const [id, text] of Object.entries({ battleResultBaseLabel: summary.material?'Materials earned':summary.exp ? 'Total Damage' : 'Shards earned',
    battleResultTimeLabel: 'Time limit', battleResultLevelLabel: 'Turn interval' })) setViewText(id, text);
  els.battleResultBaseValue.textContent = summary.material?String(Object.values(summary.materials||{}).reduce((a,b)=>a+b,0)):summary.exp?(summary.totalDamage||0).toLocaleString('en-US'):String(summary.shards);
  els.battleResultTimeBonus.textContent = `${trial.LIMITS[battleState.mode] / 1000}s`;
  els.battleResultLevelDiff.textContent = `${trial.turnMs(battleState.mode)/1000}s • fixed`; els.battleResultCash.textContent = '0 VNĐ';
  els.battleResultExp.textContent = summary.exp ? `+${summary.experience} EXP` : '0 EXP';
  els.battleResultDropRate.textContent = '+0.00%'; els.battleResultLossStatus.textContent = 'NONE — COLLECTION PRESERVED';
  const replayable = canReplayBattleTeam();
  els.battleAutoAgainButton.disabled = !replayable;
  els.battleAutoAgainButton.textContent = summary.exp ? replayable ? 'EXP Trial Again • 1 Ticket' : 'Need an EXP Ticket' : getBattleMode()==='material-time-trial'?(replayable?`Continue Material • Room ${trial.currentRoom(getBattleMode())}`:'Need a Material Ticket'):`Continue • Room ${trial.room}`;
  els.battleArena.classList.add('hidden'); setBattleModalLock(false);
  els.battleVictory.classList.remove('hidden', 'battle-result--neutral', 'battle-result--victory', 'battle-result--defeat');
  els.battleVictory.classList.add(summary.won ? 'battle-result--victory' : 'battle-result--defeat');
  els.battleVictory.setAttribute('aria-hidden', 'false');
  if (replayable&&summary.reason!=='save-error'&&autoSkipAfterDefeat(battleState)) scheduleAutoContinueBattle();
}

const hubResourceNodes=['hubGems','hubRiftShards','hubOre','hubDropValue'].map(id=>document.getElementById(id));
const compactHubAmount=new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1});
function refreshHubResources() {
  const inventory=window.InventorySystem;
  if(!inventory)return;
  for(const [i,id] of ['gems','rift_shard','silver_ore'].entries()){
    const amount=inventory.quantity(id);
    if(hubResourceNodes[i]?.dataset.amount!==String(amount)){
      const node=hubResourceNodes[i];if(!node)continue;
      node.dataset.amount=String(amount);
      const exact=amount.toLocaleString('en-US');
      node.title=exact;
      setCachedText(node,amount>=1e6?compactHubAmount.format(amount):exact);
    }
  }
  setCachedText(hubResourceNodes[3],inventory.getDropMultiplier().toFixed(2)+'x');
}
for(const icon of document.querySelectorAll('.hub-resource__icon img')){
  const fallback=()=>{icon.hidden=true;};
  icon.addEventListener('error',fallback,{once:true});
  if(icon.complete&&!icon.naturalWidth)fallback();
}

function renderPotionInventory() {
  refreshHubResources();
  if (!els.inventoryModal || els.inventoryModal.classList.contains('hidden')) return;
  window.StorageSystem?.render(els.inventoryModal);
}

function renderTowerControls() {
  const tower = window.TowerSystem;
  if (!tower) return;
  const isTower = isTowerBattle();
  els.towerBattleControls?.classList.toggle('hidden', !isTower);
  const selector = els.towerWeatherSelect;
  if (selector && !selector.options.length) {
    for (const weather of tower.weatherList(WEATHERS)) {
      const option = document.createElement('option'); option.value = weather.id; option.textContent = weather.name; selector.appendChild(option);
    }
  }
  const mode = getTowerWeatherMode();
  const floor = tower.nextFloor(mode);
  if (els.towerFloorDisplay) els.towerFloorDisplay.textContent = `Floor ${floor} • ∞${tower.isElite(floor) ? ' • ELITE' : ''}`;
  const hints=tower.describeType(mode,WEATHERS);
  setCachedText(els.towerWeatherRules,hints.player);
  setViewText('towerEnemyRules',hints.enemies);
  setViewText('towerRewardHint',hints.reward);
  if (els.battleStartButton && isTower && tower.completed(mode)) els.battleStartButton.disabled = true;
}
function renderTowerShop() {
  const tower = window.TowerSystem, inventory = window.InventorySystem;
  if (!tower || !inventory) return;
  if (els.towerCoinBalance) els.towerCoinBalance.textContent = `🪙 ${tower.coins.toLocaleString('en-US')} Tower Coins • Speed Battle Potion: 100 coins`;
  const grid = els.towerShopItems;
  if (!grid || document.getElementById('towerShopModal')?.classList.contains('hidden')) return;
  grid.replaceChildren();
  for (const offer of tower.SHOP_ITEMS) {
    const potion = inventory.getItem(offer.id); if (!potion) continue;
    const card = document.createElement('article'); card.className = 'module-item';
    const name = document.createElement('strong'); name.textContent = `${potion.icon} ${potion.name}`;
    const detail = document.createElement('p'); detail.textContent = `${potion.description} • Owned: ${potion.quantity}`;
    const button = document.createElement('button'); button.type = 'button'; button.textContent = `Purchase • ${offer.cost} 🪙`; button.disabled = window.ShopBulkSystem.blocked;
    button.addEventListener('click', () => { if (tower.purchasePotion(potion.id, inventory, window.ShopBulkSystem.requested(grid))) { renderTowerShop(); renderPotionInventory(); } });
    card.append(name, detail, button); grid.appendChild(card);
  }
}

// ============================================================
// PROTECTED SAVE TRANSPORT (integrity + Base64, not encryption).
// A client-side embedded key cannot provide server-grade anti-cheat.
// ============================================================
const SECRET_SALT = 'ANIME_CARD_RNG_SECURE_SECRET_KEY_2026';
// Accepted only for old-save compatibility; never exported, enforced or updated.
const LEGACY_SAVE_TRANSFER_KEYS = Object.freeze(['save_cooldown_export','save_cooldown_import']);
const SAVE_TRANSFER_LOCK = 'anime_card_rng_save_transfer';
const SAVE_DATA_MAX_BYTES = 10 * 1024 * 1024;
const SAVE_FILE_MAX_BYTES = 32 * 1024 * 1024;
const PROTECTED_SAVE_FORMAT = 'anime-card-rng-protected-save';
const SAVE_TAMPER_MESSAGE = 'Phát hiện dữ liệu đã bị chỉnh sửa trái phép!';
let saveTransferBusy = false;
let saveChecksumKeyPromise = null;

function saveIntegrityError() {
  const error = new Error(SAVE_TAMPER_MESSAGE); error.code = 'SAVE_TAMPERED'; return error;
}
function assertSaveCryptoSupport() {
  if (!window.crypto?.subtle || typeof TextEncoder !== 'function' || typeof TextDecoder !== 'function') {
    throw new Error('Trình duyệt không hỗ trợ Web Crypto. Hãy dùng trình duyệt hiện đại trong ngữ cảnh an toàn (HTTPS, localhost hoặc file được trình duyệt tin cậy).');
  }
}
async function calculateSaveChecksum(dataString) {
  assertSaveCryptoSupport();
  try {
    saveChecksumKeyPromise ||= window.crypto.subtle.importKey('raw', new TextEncoder().encode(SECRET_SALT), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const key = await saveChecksumKeyPromise;
    const signed = await window.crypto.subtle.sign('HMAC', key, new TextEncoder().encode(dataString));
    return Array.from(new Uint8Array(signed), byte => byte.toString(16).padStart(2, '0')).join('');
  } catch (_) {
    saveChecksumKeyPromise = null;
    const error = new Error('Không thể tính checksum bảo vệ save. Chưa thay đổi dữ liệu.'); error.code = 'SAVE_CRYPTO_ERROR'; throw error;
  }
}
function encodeSaveBase64(text) {
  const bytes = new TextEncoder().encode(text); let binary = '';
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return window.btoa(binary);
}
function decodeSaveBase64(encoded) {
  if (typeof encoded !== 'string' || !encoded.length || encoded.length > SAVE_FILE_MAX_BYTES || encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) throw saveIntegrityError();
  const binary = window.atob(encoded);
  // Reject ignored padding bits, whitespace, BOM and alternate encodings.
  if (window.btoa(binary) !== encoded) throw saveIntegrityError();
  const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
}
function saveChecksumsMatch(actual, expected) {
  if (typeof expected !== 'string' || !/^[0-9a-f]{64}$/.test(expected)) return false;
  let difference = 0;
  for (let i = 0; i < actual.length; i++) difference |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return difference === 0;
}
async function encryptGameSave(dataString) {
  if (typeof dataString !== 'string' || new TextEncoder().encode(dataString).length > SAVE_DATA_MAX_BYTES) throw new Error('Dữ liệu save vượt giới hạn 10 MiB.');
  const checksum = await calculateSaveChecksum(dataString);
  return encodeSaveBase64(JSON.stringify({ format: PROTECTED_SAVE_FORMAT, version: 1, data: dataString, checksum }));
}
async function authenticateSaveText(decoded, payload = JSON.parse(decoded)) {
  assertSaveCryptoSupport();
  try {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || payload.format !== PROTECTED_SAVE_FORMAT || payload.version !== 1 || typeof payload.data !== 'string' || new TextEncoder().encode(payload.data).length > SAVE_DATA_MAX_BYTES) throw saveIntegrityError();
    // Require the exact outer serialization as well as authenticated data.
    if (decoded !== JSON.stringify({ format: PROTECTED_SAVE_FORMAT, version: 1, data: payload.data, checksum: payload.checksum })) throw saveIntegrityError();
    const actual = await calculateSaveChecksum(payload.data);
    if (!saveChecksumsMatch(actual, payload.checksum)) throw saveIntegrityError();
    return payload.data;
  } catch (error) { if (error.code === 'SAVE_CRYPTO_ERROR') throw error; throw saveIntegrityError(); }
}
async function decryptGameSave(encoded) {
  try { return await authenticateSaveText(decodeSaveBase64(encoded)); }
  catch (error) { if (error.code === 'SAVE_CRYPTO_ERROR') throw error; throw saveIntegrityError(); }
}
async function decodeCloudSaveText(code) {
  let text, payload;
  try {
    const wire = await window.CloudSaveCodec.unpack(code);
    text = wire.trimStart().startsWith('{') ? wire.trim() : decodeSaveBase64(wire);
    payload = JSON.parse(text);
  } catch (_) { throw saveIntegrityError(); }
  if (payload?.format === PROTECTED_SAVE_FORMAT) return authenticateSaveText(text,payload);
  // Older JSON exports (including JSON wrapped in Base64) have no protected
  // envelope. Accept only the complete legacy schema, never a damaged HMAC save.
  if (payload?.format !== 'anime-card-rng-save' || payload.version !== 1 ||
      Object.hasOwn(payload,'checksum') || Object.hasOwn(payload,'data') ||
      window.CloudSaveCodec.size(text) > SAVE_DATA_MAX_BYTES) throw saveIntegrityError();
  return text;
}
function showSaveTransferError(error) {
  const message = error?.message || String(error);
  setSaveTransferStatus(message, true); window.alert(message);
}
function renderSaveTransferAvailability() {
  for (const id of ['saveExportAvailability','saveImportAvailability']) {
    const label=document.getElementById(id);if(label)label.textContent='Không có thời gian chờ giữa các lần chuyển save.';
  }
}
function setSaveTransferBusy(busy) {
  saveTransferBusy = busy;
  for (const id of ['exportSaveButton', 'importSaveButton']) { const button = document.getElementById(id); if (button) button.disabled = busy; }
  document.getElementById('saveManagerModal')?.setAttribute('aria-busy', String(busy));
}
async function withSaveTransfer(action, operation) {
  if (isSimulationActive()) { setSaveTransferStatus('Thoát Sandbox trước khi chuyển save.',true); return false; }
  if (saveTransferBusy) { showSaveTransferError(new Error('Đang xử lý chuyển save. Vui lòng đợi hoàn tất.')); return false; }
  setSaveTransferBusy(true);
  try {
    assertSaveCryptoSupport();
    if (!navigator.locks?.request) throw new Error('Trình duyệt chưa hỗ trợ Web Locks để khóa chuyển save giữa các tab. Thao tác đã bị chặn an toàn.');
    return await navigator.locks.request(SAVE_TRANSFER_LOCK, { ifAvailable: true }, async lock => {
      if (!lock) throw new Error('Một tab khác đang chuyển save. Vui lòng đợi rồi thử lại.');
      return await operation();
    });
  } catch (error) { showSaveTransferError(error); return false; }
  finally { setSaveTransferBusy(false); renderSaveTransferAvailability(); }
}

// ============================================================
// COMPLETE JSON SAVE TRANSFER
// Validate every store before writing; pagehide must not overwrite an import.
// ============================================================
function getGameSaveKeys() {
  return [window.PenaltyStatsSystem.KEY,window.RiftSystem.KEY,window.PortalsSystem.KEY,window.InfinitySystem.KEY,window.InfinitySystem.WEEKLY_KEY,window.ShopBulkSystem.KEY,STORAGE_KEY, window.InventorySystem.KEY, window.TowerSystem.KEY, window.AchievementSystem.KEY, window.ExpFoodSystem.KEY, window.TimeTrialSystem.KEY, window.RaidSystem.KEY, window.BossEventSystem.KEY, window.EvolutionSystem.KEY, window.QuestSystem.KEY, window.QuestsSystem.KEY, window.DropAudioSystem.KEY, window.DropAudioSystem.VOLUME_KEY, window.BackgroundActivitySystem.VOLUME_KEY, window.PotionHudSystem.KEY, window.SettingsSystem.KEY, window.EquipmentSystem.KEY, window.SpookySystem.KEY, (window.RollViewSystem?.KEY || 'anime_card_rng_hide_rolling_card'), window.BackgroundActivitySystem.MUSIC_KEY, ...LEGACY_STORAGE_KEYS, AUTO_CONTINUE_STORAGE_KEY];
}
function setSaveTransferStatus(message, failed = false) {
  const status = document.getElementById('saveTransferStatus');
  if (status) { status.textContent = message; status.classList.toggle('is-error', failed); }
}
function buildCloudSaveBundle() {
  if(window.InventorySystem.hasGodValleyReceipt&&!window.GodValleyRewards.recover().ok)throw new Error('A previous opening could not be read. This backup was not changed.');
  if(window.InventorySystem.pendingHextech()&&!window.HextechSystem.recover().ok)throw new Error('Recover your paid Hextech reward in the Vault before transferring this save.');
  syncGameClockToNow(); refreshAchievements(); window.InventorySystem?.tick();
  if (![window.PenaltyStatsSystem.flush(),window.RiftSystem.flush(),window.PortalsSystem.flush(),window.ExpFoodSystem.flush(), window.InventorySystem.flush(), window.TowerSystem.flush(), window.AchievementSystem.flush(), window.TimeTrialSystem.flush(), window.RaidSystem.flush(), window.BossEventSystem.flush(), window.EvolutionSystem.flush(), window.EquipmentSystem.flush(), window.QuestSystem.flush(), window.QuestsSystem.flush(),window.SpookySystem.flush()].every(Boolean)) throw new Error('Your progress could not be saved. Please try again.');
  if (!window.InfinitySystem.flush() || !window.ShopBulkSystem.flush() || !saveState()) throw new Error('Your progress could not be saved. Please try again.');
  const storage = {};
  // Explicit allowlist: no session storage, battle logs, replay caches, old
  // mirrored save, Auto Chess match or Sailing Sea state/settings.
  const boostWall=Date.now();
  for (const key of getGameSaveKeys().filter(key=>!LEGACY_STORAGE_KEYS.includes(key))) {
    const value = LocalSave.read(key);
    if (value !== null) {
      const record=window.BoostClockSystem.translate(key,JSON.parse(value),true,boostWall);
      storage[key]=record;
    }
  }
  const itemKey=window.InventorySystem.KEY;
  storage[itemKey]=window.InventorySystem.compactForCloud(storage[itemKey],[storage[window.EquipmentSystem.KEY]?.equipped]);
  storage[STORAGE_KEY]=compactAccount(storage[STORAGE_KEY],false);
  // No exportedAt timestamp or duplicate Infinity metadata: that metadata is
  // already in its validated progression store. Compression retains all
  // meaningful quantities, relic rolls, pending receipts and locked encounters.
  return { format: 'anime-card-rng-save', version: 1, storage };
}
function validateSaveRecord(key, value) {
  const object = item => Boolean(item && typeof item === 'object' && !Array.isArray(item));
  const ensure = (condition, message) => { if (!condition) throw new Error(`Invalid ${key}: ${message}`); };
  const number = (item, label, integer = true) => ensure((typeof item === 'number' || (typeof item === 'string' && item.trim() !== '')) && Number.isFinite(Number(item)) && Number(item) >= 0 && (!integer || Number.isSafeInteger(Number(item))), `${label} must be a nonnegative ${integer ? 'integer' : 'number'}.`);
  const flags = (map, label) => { ensure(object(map), `${label} must be an object.`); for (const flag of Object.values(map)) ensure(typeof flag === 'boolean', `${label} flags must be true or false.`); };
  const counts = (map, label) => { ensure(object(map), `${label} must be an object.`); for (const n of Object.values(map)) number(n, label); };
  if ([window.BackgroundActivitySystem.VOLUME_KEY, window.DropAudioSystem.VOLUME_KEY].includes(key)) { ensure(typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1, 'Audio volume must be between 0 and 1.'); return value; }
  if(key===window.PortalsSystem.KEY){ensure(window.PortalsSystem.validSave(value),'invalid Portal items or unfinished transaction.');return value;}
  if(key===window.InfinitySystem.WEEKLY_KEY){ensure(window.InfinitySystem.validWeeklySave(value),'unfinished weekly reward.');return value;}
  if(key===window.InfinitySystem.KEY){ensure(window.InfinitySystem.validSave(value),'invalid Infinity progression.');return value;}
  if(key===window.ShopBulkSystem.KEY){ensure(window.ShopBulkSystem.validSave(value),'unfinished bulk purchase.');return value;}
  if(key===window.ExpFoodSystem.KEY){ensure(window.ExpFoodSystem.validSave(value),'unfinished or invalid feeding transaction.');return value;}
  if(key===window.SettingsSystem.KEY){ensure(window.SettingsSystem.validSave(value),'invalid Luck / Speed Up settings.');return value;}
  if (key === AUTO_CONTINUE_STORAGE_KEY || key === (window.RollViewSystem?.KEY || 'anime_card_rng_hide_rolling_card') || key === window.BackgroundActivitySystem.MUSIC_KEY || key === window.DropAudioSystem.KEY || key === window.PotionHudSystem.KEY) { ensure(typeof value === 'boolean', 'Auto Continue must be a boolean.'); return value; }
  ensure(object(value), 'expected a JSON object.');
  if (key === STORAGE_KEY || LEGACY_STORAGE_KEYS.includes(key)) {
    ensure(Boolean(parseStoredSave(JSON.stringify(value))), 'not a recognized game save.');
    for (const field of ['totalRolls', 'currency', 'experience', 'battleDropRateBonus', 'dropChance']) if (field in value) number(value[field], field, field !== 'battleDropRateBonus' && field !== 'dropChance');
    for (const field of ['unlocked', 'unlockedCards']) if (field in value) {
      ensure(object(value[field]) || Array.isArray(value[field]), `${field} must contain card records.`);
      if (object(value[field])) for (const n of Object.values(value[field])) if (n !== true && n !== false) number(n, field);
    }
    ensure(window.CardSkinSystem.valid(value),'invalid cosmetic ownership or equipped skin');
    if('hextechUnlocks' in value){flags(value.hextechUnlocks,'Hextech unlocks');ensure(Object.keys(value.hextechUnlocks).every(id=>getCardById(id)?.hextechExclusive),'unknown Hextech card');}
    if('godValleyReceipt' in value)ensure(typeof value.godValleyReceipt==='string'&&/^(?:[a-f0-9]{32})?$/.test(value.godValleyReceipt),'invalid God Valley receipt');
    if('hextechReceipt' in value)ensure(typeof value.hextechReceipt==='string'&&/^(?:[a-f0-9]{32})?$/.test(value.hextechReceipt),'invalid Hextech receipt');
    if('teamLoadouts' in value)ensure(window.StorageSystem.validTeamLoadouts(value.teamLoadouts),'invalid team presets');
    if('trainingDummyRewardReceipt' in value)ensure(typeof value.trainingDummyRewardReceipt==='string'&&/^[a-zA-Z0-9_-]{0,100}$/.test(value.trainingDummyRewardReceipt),'invalid training EXP receipt');
    if ('mutations' in value) counts(value.mutations, 'mutations');
    if ('inventory' in value) {
      ensure(object(value.inventory) || Array.isArray(value.inventory), 'inventory must contain card variants.');
      for (const entry of Object.values(value.inventory)) { ensure(object(entry), 'invalid card variant.'); if ('count' in entry) number(entry.count, 'variant count'); }
    }
    for (const field of ['cardProgress', 'cardLevels', 'levels']) if (field in value) {
      ensure(object(value[field]), `${field} must be an object.`);
      for (const entry of Object.values(value[field])) {
        if (object(entry)) { if ('level' in entry) number(entry.level, 'level'); if ('exp' in entry) number(entry.exp, 'EXP'); }
        else number(entry, 'level');
      }
    }
    if ('upgrades' in value) counts(value.upgrades, 'upgrades');
    if ('equipment' in value) ensure(Array.isArray(value.equipment), 'equipment must be an array.');
    if ('autochess_profile_stats' in value) ensure(window.AutoChessProfile.valid(value.autochess_profile_stats), 'invalid Auto Chess lifetime profile');
    if ('autochessRank' in value) ensure(window.AutoChessRanked.validProfile(value.autochessRank), 'invalid Auto Chess rank');
    if ('achievementRewardReceipts' in value) flags(value.achievementRewardReceipts, 'reward receipts');
    if('raidCardReceipts' in value){ensure(object(value.raidCardReceipts),'invalid raid card receipts');for(const [id,receipt]of Object.entries(value.raidCardReceipts))ensure(window.RaidSystem.REWARD_CARDS.includes(id)&&typeof receipt==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(receipt),'invalid raid card receipt');}
    if('spookyRewardReceipt' in value)ensure(typeof value.spookyRewardReceipt==='string'&&/^[a-zA-Z0-9_-]{0,100}$/.test(value.spookyRewardReceipt),'invalid Spooky reward receipt');
    if ('migrations' in value) flags(value.migrations, 'save migrations');
    if ('weather' in value) {
      ensure(object(value.weather), 'weather must be an object.');
      for (const field of ['gameSeconds', 'lastRealTimestamp', 'lastSchedulerSecond', 'gameMinutes', 'lastSchedulerMinute']) if (field in value.weather) number(value.weather[field], field, false);
      if ('active' in value.weather) {
        ensure(Array.isArray(value.weather.active), 'active weather must be an array.');
        for (const entry of value.weather.active) { ensure(object(entry) && typeof entry.weatherId === 'string', 'invalid active weather.'); number(entry.expiresAt, 'weather expiry', false); if ('startedAt' in entry) number(entry.startedAt, 'weather start', false); }
      }
    }
  } else if (key === window.InventorySystem.KEY) {
    if ('version' in value) ensure([1, 2, 3].includes(value.version), 'unsupported item save version.');
    ensure(object(value.items) || Array.isArray(value.items), 'items must contain item stacks.');
    if('statPotential' in value)ensure(window.StatPotential.validSave(value.statPotential),'invalid Stat Potential grades or Worthiness.');
    if('winter' in value)ensure(window.ChristmasEvent.validProgress(value.winter),'invalid Winter Wonderland progression.');
    if('treasureChests' in value)ensure(Number.isSafeInteger(value.treasureChests)&&value.treasureChests>=0,'Treasure Chests must be a nonnegative integer.');
    for (const entry of Object.values(value.items)) {
      if (object(entry)) {
        ensure('quantity' in entry || 'count' in entry, 'item is missing its quantity.'); number(entry.quantity ?? entry.count, 'item quantity');
        for (const field of ['id', 'name', 'description', 'type', 'icon', 'image', 'tier']) if (field in entry) ensure(typeof entry[field] === 'string', `${field} must be text.`);
      } else number(entry, 'item quantity');
    }
    if(value.godValleyPending!=null)ensure(window.GodValleyRewards.validPlan(value.godValleyPending),'invalid pending loot opening receipt');
    ensure(window.ArtifactSystem.validItems(value.items),'invalid Artifact or duplicate Artifact slot');
    if(value.hextechPending!=null)ensure(window.HextechSystem.validPlan(value.hextechPending),'invalid paid Hextech reward');
    ensure(window.RelicSystem.validItems(value.items),'invalid or duplicate Relic binding');
    if ('buffs' in value) counts(value.buffs, 'potion expiry');
    if ('receipts' in value) { ensure(object(value.receipts),'invalid item receipts'); for(const [stream,receipt]of Object.entries(value.receipts))ensure(/^[a-z0-9_]{1,40}$/.test(stream)&&typeof receipt==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(receipt),'invalid item receipt'); }
    if ('paused' in value) counts(value.paused, 'paused potion duration');
    if ('misses' in value) number(value.misses, 'pity');
  } else if (key === window.TowerSystem.KEY) {
    if ('version' in value) ensure(value.version === 1, 'unsupported Tower save version.');
    if ('coins' in value) number(value.coins, 'Tower Coins');
    if ('victories' in value) number(value.victories, 'Tower victories');
    ensure(object(value.cleared), 'cleared floors must be an object.'); counts(value.cleared, 'cleared floors');
    if ('encounters' in value) {
      ensure(object(value.encounters), 'Tower encounters must be an object.');
      for (const [mode, record] of Object.entries(value.encounters)) {
        ensure(window.TowerSystem.validMode(mode) && window.TowerSystem.isEncounterRecord(record, mode), 'invalid locked Tower lineup.');
        ensure(record.floor === (Number(value.cleared[mode]) || 0) + 1, 'locked lineup must match the next uncleared floor.');
      }
    }
  } else if (key === window.TimeTrialSystem.KEY) {
    ensure(window.TimeTrialSystem.validSave(value), 'invalid Time Trial progression, fractional EXP or active attempt.');
  } else if (key === window.QuestsSystem.KEY) {
    ensure(window.QuestsSystem.validSave(value), 'invalid Daily / Weekly quest board or timed reward.');
  } else if (key === window.QuestSystem.KEY) {
    ensure(window.QuestSystem.validSave(value), 'invalid accepted quest progress or reward receipt.');
  } else if (key === window.EquipmentSystem.KEY) {
    ensure(window.EquipmentSystem.validSave(value), 'invalid equipment slot or unfinished crafting transaction.');
  } else if (key === window.EvolutionSystem.KEY) {
    ensure(window.EvolutionSystem.validSave(value), "unfinished or invalid evolution transaction.");
  } else if (key === window.PenaltyStatsSystem.KEY) {
    ensure(window.PenaltyStatsSystem.validSave(value),'invalid Penalty wallet, upgrades or session.');
  } else if (key === window.RiftSystem.KEY) {
    ensure(window.RiftSystem.validSave(value),'invalid Rift progression or pending rewards.');
  } else if (key === window.BossEventSystem.KEY) {
    ensure(window.BossEventSystem.validSave(value), "invalid Boss Event progression or pending reward.");
  } else if (key === window.RaidSystem.KEY) {
    ensure(window.RaidSystem.validSave(value), 'invalid Raid wallet, upgrades, difficulty or pending reward.');
  } else if(key===window.SpookySystem.KEY){
    ensure(window.SpookySystem.validSave(value),'invalid Spooky run, choices or pending rewards.');
  } else if (key === window.AchievementSystem.KEY) {
    if ('version' in value) ensure(value.version === 1, 'unsupported achievement save version.');
    ensure(object(value.stats), 'achievement stats must be an object.'); counts(value.stats, 'achievement stats');
    for (const field of ['claimed', 'unlockedRequirements']) if (field in value) flags(value[field], field);
    if ('towerProgress' in value) counts(value.towerProgress, 'achievement Tower progress');
  }
  return value;
}
function parseCloudSaveBundle(text) {
  if (typeof text !== 'string' || text.length > 10 * 1024 * 1024) throw new Error('Save files must be valid JSON smaller than 10 MB.');
  let file; try { file = JSON.parse(text); } catch (_) { throw new Error('This file is not valid JSON.'); }
  const object = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
  if (!object(file)) throw new Error('This is not an Anime Card RNG save.');
  // Reject unsafe record names and non-finite numbers before any normalization.
  function validateTree(value, depth = 0) {
    if (depth > 50) throw new Error('Save data is nested too deeply.');
    if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Save contains an invalid number.');
    if (value && typeof value === 'object') for (const [key, entry] of Object.entries(value)) {
      if (['__proto__', 'prototype', 'constructor'].includes(key)) throw new Error('Save contains an invalid record name.');
      validateTree(entry, depth + 1);
    }
  }
  validateTree(file);
  let storage;
  if ('format' in file || 'storage' in file) {
    if (file.format !== 'anime-card-rng-save' || file.version !== 1 || !object(file.storage)) throw new Error('Unsupported save format or version.');
    storage = file.storage;
    const keys = getGameSaveKeys();
    for (const key of Object.keys(storage)) if (!keys.includes(key) && !LEGACY_SAVE_TRANSFER_KEYS.includes(key) && !['anime_card_rng_sailing_sea_v1','anime_card_rng_sailing_sea_settings_v1'].includes(key)) throw new Error(`Unsupported game store: ${key}`);
    for (const key of [STORAGE_KEY, window.InventorySystem.KEY, window.TowerSystem.KEY, window.AchievementSystem.KEY]) if (!(key in storage)) throw new Error('The save is incomplete: a game data store is missing.');
    if(file.infinityMetadata!=null){
      if(!window.InfinitySystem.validMetadata(file.infinityMetadata))throw Error('Invalid Infinity reward metadata.');
      const infinity=storage[window.InfinitySystem.KEY];
      if(infinity?.infinityMetadata&&(infinity.infinityMetadata.lastClaimedWeek!==file.infinityMetadata.lastClaimedWeek||infinity.infinityMetadata.lastWeekHighestWave!==file.infinityMetadata.lastWeekHighestWave))throw Error('Inconsistent Infinity reward metadata.');
      if(infinity)infinity.infinityMetadata={...file.infinityMetadata};
    }
  } else { throw new Error('Save bảo vệ phải chứa đầy đủ gói dữ liệu game.'); }
  const result = {};
  for (const [key, entry] of Object.entries(storage)) if(!LEGACY_SAVE_TRANSFER_KEYS.includes(key)&&getGameSaveKeys().includes(key)) result[key] = JSON.stringify(validateSaveRecord(key, entry));
  // Use the existing migration/ownership sanitizer for the authoritative card save.
  result[STORAGE_KEY] = JSON.stringify(normalizeState(JSON.parse(result[STORAGE_KEY])));
  for (const legacyKey of LEGACY_STORAGE_KEYS) if (result[legacyKey]) result[legacyKey] = JSON.stringify(normalizeState(JSON.parse(result[legacyKey])));
  const itemKey = window.InventorySystem.KEY;
  result[itemKey] = JSON.stringify(window.InventorySystem.restoreCloudItems(JSON.parse(result[itemKey])));
  const equipment = storage[window.EquipmentSystem.KEY];
  if(equipment?.equipped){const items=JSON.parse(result[itemKey]).items;const owned=Array.isArray(items)?items.find(item=>item.id===equipment.equipped):items[equipment.equipped];if(Number(typeof owned==='object'?owned?.quantity??owned?.count:owned)<1||!owned)throw Error('Equipped item is not owned in this save.');}
  return result;
}
// Evolution changes a cloned save first; no live ownership changes before commit.
function canEvolveNow() { return !window.PenaltyView?.active && !window.PortalsSystem?.active && !window.ExpFoodSystem?.blocked && !window.EquipmentSystem?.blocked && !isSimulationActive() && !isImportingSave && !saveTransferBusy && !isBattleMatchActive() && window.EvolutionSystem.flush(); }
function prepareEquipmentCraft(recipe, selected) {
  if(!canEvolveNow()||state.currency<recipe.cost)throw Error('Finish the current battle or check VNĐ.');
  if(!saveState()||!window.InventorySystem.flush())throw Error('Unable to save before crafting.');
  const mainBefore=LocalSave.read(STORAGE_KEY),itemsBefore=LocalSave.read(window.InventorySystem.KEY),original=state;
  let mainAfter;
  try{
    state=normalizeState(JSON.parse(mainBefore));syncOwnershipRecords();
    recipe.cards.forEach((requirement,index)=>{
      const variant=getVariantEntries(requirement.cardId).find(v=>v.key===selected[index]?.key&&v.count>=requirement.quantity);
      if(!variant||!window.EquipmentSystem.matches(requirement,variant)||decrementOwnershipVariant(requirement.cardId,variant.key,requirement.quantity)!==requirement.quantity)throw Error('Required card variant is no longer available.');
    });
    state.currency-=recipe.cost;syncOwnershipRecords();mainAfter=JSON.stringify(compactAccount(state));
  }finally{state=original;window.RollPerformanceSystem?.invalidateOwnership();}
  const items=JSON.parse(itemsBefore),entry=items.items[recipe.id];
  if(!entry||entry.quantity>=Number.MAX_SAFE_INTEGER)throw Error('Equipment stack unavailable.');
  entry.quantity++;
  return {mainBefore,mainAfter,itemsBefore,itemsAfter:JSON.stringify(items)};
}
function evolutionComplete(recipe) { return state.achievementRewardReceipts?.['evolution_' + recipe.id] === true || getOwnedCardCount(recipe.id) > 0; }
function prepareEvolution(recipe, variantKey) {
  if (!canEvolveNow()) throw new Error('Game đang bận.');
  const variant = getVariantEntries(recipe.baseId).find(v => v.key === variantKey && v.count > 0);
  if (!variant || getCardLevelInfo(recipe.baseId).level < recipe.level || window.InventorySystem.quantity(recipe.itemId)<(recipe.itemCount||1)) throw new Error('Cần đúng biến thể Lv.100+ và vật phẩm tiến hóa.');
  if (!saveState() || !window.InventorySystem.flush()) throw new Error('Không thể lưu tiến độ hiện tại.');
  const mainBefore = LocalSave.read(STORAGE_KEY), itemsBefore = LocalSave.read(window.InventorySystem.KEY), original = state;
  let mainAfter, resultLevel;
  try {
    state = normalizeState(JSON.parse(mainBefore));syncOwnershipRecords();
    const targetKnown = Boolean(state.cardProgress[recipe.id]);
    resultLevel = targetKnown ? getCardLevelInfo(recipe.id).level : window.EvolutionSystem.resultLevel(recipe);
    if (getOwnedCardCount(recipe.id) >= Number.MAX_SAFE_INTEGER) throw Error('Target card storage is full.');
    if (decrementOwnershipVariant(recipe.baseId,variant.key,1) !== 1) throw new Error('Không thể tiêu thẻ gốc.');
    const ids = normalizeCardMutations(variant.mutations), key = canonicalVariantKey(recipe.id,ids);
    state.mutations[key] = (Number(state.mutations[key]) || 0) + 1; state.unlocked[recipe.id] = getUnlockedCountById(recipe.id) + 1;
    state.inventory[key] = {id:recipe.id,cardId:recipe.id,mutationIds:ids,mutation:ids.join('+'),count:(Number(state.inventory[key]?.count)||0)+1};
    if (!targetKnown) state.cardProgress[recipe.id] = {level:resultLevel,exp:0};
    state.achievementRewardReceipts['evolution_' + recipe.id] = true;
    // Equipment may only refer to copies that still exist after the sacrifice.
    syncOwnershipRecords(); mainAfter = JSON.stringify(compactAccount(state));
  } finally { state = original; }
  const items = JSON.parse(itemsBefore); items.items[recipe.itemId].quantity-=(recipe.itemCount||1);
  return {mainBefore,mainAfter,itemsBefore,itemsAfter:JSON.stringify(items),resultLevel};
}
function onEvolutionCommitted() {
  window.CloudSaveSystem?.markDirty();
  state = loadState(); window.RelicSystem?.reconcile(); syncOwnershipRecords(); refreshAchievements(); updateStats(); renderCollection(); renderAvailableCards(); renderPotionInventory();
}

// ============================================================
// ACHIEVEMENT COORDINATION (tracking/storage/rendering in achievements.js)
// ============================================================
function getAchievementSnapshot() {
  const penalty=window.PenaltyStatsSystem.snapshot();
  return {...window.ChristmasEvent.achievementSource(window.InventorySystem.winterProgress()),penaltyPerfectSessions:penalty.totals.perfectSessions,penaltyAccuracy:penalty.upgrades.accuracy,penaltyTopCorners:penalty.totals.topCorners, uniqueCards: getUniqueCount(), totalRolls: state.totalRolls, currency: state.currency,
    spookyRuns:window.SpookySystem?.snapshot().runs||0,spookyEvolution:state.achievementRewardReceipts?.['evolution_jason-13th']?1:0,spookyCollection:(window.SpookySystem?.COLLECTION||[]).filter(id=>window.RollPerformanceSystem.hasCard(state,id)).length,
    knownBossWins: window.BossEventSystem?.totalWins() || 0, knownBattleWins: window.TowerSystem?.victories || 0, knownRaidWins: window.RaidSystem?.totalWins() || 0, towerProgress: window.TowerSystem?.getProgressSnapshot() || {}, timeTrialRoom: window.TimeTrialSystem?.bestRoom || 0 };
}
function recordEarnedCurrency(amount,source="other") {
  window.AchievementSystem?.recordCurrencyEarned(amount);
  window.QuestSystem?.currencyEarned(amount,source);
}
function applyQuestBoardReward(receipt,reward) {
  if(!canEvolveNow())return false;
  if(state.achievementRewardReceipts?.[receipt])return true;
  const previous=JSON.parse(JSON.stringify(state));
  try {
    let earned=0;
    if(reward.money){earned=Math.min(Number.MAX_SAFE_INTEGER-state.currency,window.EquipmentSystem.scaleMoney(state.currency*reward.money));state.currency+=earned;}
    if(reward.weather){
      const choices=WEATHERS.filter(w=>reward.weather.includes(w.tier));
      const weather=choices[Math.floor(Math.random()*choices.length)];if(!weather)return false;
      const now=state.weather.gameSeconds,existing=state.weather.active.find(e=>e.weatherId===weather.id),until=now+reward.hours*3600;
      if(existing)existing.expiresAt=Math.max(existing.expiresAt,until);else state.weather.active.push({weatherId:weather.id,startedAt:now,expiresAt:until});
    }
    state.achievementRewardReceipts ||= {};state.achievementRewardReceipts[receipt]=true;
    if(!saveState())throw Error('Unable to save quest reward.');
    if(earned)recordEarnedCurrency(earned);return true;
  }catch(error){state=previous;console.warn(error.message);return false;}
}

function applyAchievementReward(achievement) {
  state.achievementRewardReceipts ||= {};
  if (state.achievementRewardReceipts[achievement.id] === true) return true;
  const previous = JSON.parse(JSON.stringify(state));
  try {
    const reward = achievement.reward || {};
    if (reward.cardId) {
      const card = getCardById(reward.cardId);
      if (!card) return false;
      const id = normalizeCardId(card.id), key = canonicalVariantKey(id, []);
      state.unlocked[id] = getUnlockedCountById(id) + 1;
      state.mutations[key] = Math.max(0, Number(state.mutations[key]) || 0) + 1;
      state.inventory[key] = { id, cardId: id, mutation: '', mutationIds: [], count: Math.max(0, Number(state.inventory[key]?.count) || 0) + 1 };
    }
    const currency = window.EquipmentSystem.scaleMoney(Math.max(0, Number(reward.currency) || 0));
    state.currency += currency;
    state.achievementRewardReceipts[achievement.id] = true;
    if (!saveState()) throw new Error('The reward could not be saved.');
    if (currency) recordEarnedCurrency(currency);
    if(reward.cardId)window.DropAudioSystem?.play(reward.cardId);
    return true;
  } catch (error) { state = previous; console.warn('Achievement reward save failed', error); return false; }
}
function refreshAchievements(render = true) {
  const achievements = window.AchievementSystem;
  if (!achievements || isImportingSave) return;
  achievements.sync(getAchievementSnapshot());
  if (!render) return;
  const ready = achievements.list().filter(item => item.complete && !item.claimed && !item.automatic).length;
  const badge = els.achievementReadyCount;
  setCachedText(badge, ready ? String(ready) : ''); if (badge && badge.hidden !== (ready === 0)) badge.hidden = ready === 0;
  if (els.achievementModal && !els.achievementModal.classList.contains('hidden')) renderAchievements();
}
function renderAchievements() {
  const achievements = window.AchievementSystem;
  if (!achievements) return;
  const category = document.getElementById('achievementCategory')?.value || 'all';
  const items = achievements.list();
  const unlocked = items.filter(item => item.complete || item.claimed).length;
  const claimed = items.filter(item => item.claimed).length;
  const ready = items.filter(item => item.complete && !item.claimed && !item.automatic).length;
  const meter = document.getElementById('achievementCompletion');
  setCachedText(document.getElementById('achievementSummary'), `Unlocked ${unlocked} / ${items.length}`);
  if(meter){
    const max=items.length || 1;
    if(meter.max!==max)meter.max=max;
    if(meter.value!==unlocked||!meter.hasAttribute('value'))meter.value=unlocked;
  }
  setCachedText(document.getElementById('achievementRewardStatus'), `${ready} ready to claim · ${claimed} rewards received`);
  const receipts=state.achievementRewardReceipts;
  setCachedText(document.getElementById('achievementBonuses'), `EXP +${achievements.getExpBonus(receipts)} · VNĐ +${achievements.getCoinBonus(receipts)} · Drops x${achievements.getDropMultiplier(receipts).toFixed(2)} · Roll Speed +${Math.round(achievements.getSpeedBonus(receipts)*100)}% · Candy Canes +${Math.round(achievements.getCandyBonus(receipts)*100)}%`);
  achievements.render(document.getElementById('achievementList'), category, () => {
    saveState(); updateStats(); renderUpgradeShop(); renderAvailableCards(); renderCollection(); refreshAchievements();
  });
}

// ============================================================
// GLOBAL LOOP
// ============================================================

// Quest progress receives only fresh, completed gameplay events.
function recordQuestBattleCompletion(battle,log=appendBattleLog) {
  if (battle?.sandbox || battle?.mode === 'sandbox' || isSimulationActive()) return;
  const bread=window.ExpFoodSystem.rewardVictory(battle);
  if(bread){rememberBattleLoot(battle,'item','bread',bread);log(`Bread +${bread} · EXP Food in Storage.`, 'victory');}
  if (!battle?.questContext || battle.questCompletionRecorded || ['surrender', 'aborted'].includes(battle.outcome)) return;
  battle.questCompletionRecorded = true;
  window.QuestSystem.record('battle', { ...battle.questContext, won: battle.questResultWon ?? (battle.outcome === 'victory'), room: battle.trial?.room, turns:Math.max(0,Math.floor(Number(battle.turnCount??battle.turnCounter)||0)), teamElements: battle.questContext.teamElements });
}
function recordStatTakedown(battle,victim,source){
  if(!battle||battle.sandbox||battle.pvp||isSimulationActive())return false;
  const credit=window.StatPotential.creditOriginal(battle,source,victim);
  return credit?window.InventorySystem.creditWorthiness({[credit.id]:1}):false;
}
function recordQuestEnemyDefeat(battle, victim, source,log=appendBattleLog) {
  if(!isSimulationActive()){
    const canes=window.ChristmasEvent.defeat(battle,victim,source);
    if(canes)rememberBattleLoot(battle,'item',window.ChristmasEvent.CANDY,canes);
  }
  const materials=window.MaterialSystem.recordKill(battle,victim);
  if(materials.length)log(materials.map(row=>window.InventorySystem.getItem(row.id).name+' +'+row.quantity).join(' • '),'victory');
  const spookyCoins=window.SpookySystem.recordKill(battle,victim);
  if(spookyCoins)log(`🎃 Enemy defeated: +${spookyCoins} Spooky Coins.`, 'victory');
  const keys=window.RaidSystem.rollFateKey(battle,victim,source);
  if(keys){rememberBattleLoot(battle,'item',window.RaidSystem.GRAIL_KEY.id,keys);log(`Holy Grail Raid Key +${keys} • Fate enemy drop.`, 'victory');}
  if (battle?.sandbox || battle?.mode === 'sandbox' || isSimulationActive()) return;
  if (!battle?.questContext || !battle.enemyTeam.includes(victim) || !battle.playerTeam.includes(source) || victim.isClone || victim.isSummoned || victim.isTemporaryAlly) return;
  const seen = battle.questDefeatSeen ||= new WeakSet();
  if (seen.has(victim)) return;
  seen.add(victim);
  const context = battle.questContext;
  window.QuestSystem.record('defeat', { ...context, id: `${context.id}_${++context.defeatSequence}`, cardId: victim.card.id, cardCategories:[...(victim.card.category||[])], weatherIds: getActiveWeatherDefinitions().map(w => w.id) });
}
function syncDifficultyNumber(prefix, value) {
  const input = document.getElementById(prefix + 'DifficultyNumber');
  if (!input) return;
  if (document.activeElement !== input) input.value = String(value);
  input.disabled = isBattleMatchActive();
}
function wireDifficultyNumber(prefix, system, getType, render) {
  const input = document.getElementById(prefix + 'DifficultyNumber');
  if (!input || !system) return;
  const commit = () => {
    if (isBattleMatchActive()) return;
    const previous = system.snapshot(getType()).difficulty;
    const parsed = input.value.trim() === '' ? previous : Number(input.value);
    const next = Number.isFinite(parsed) ? Math.max(1, Math.min(1000, Math.floor(parsed))) : previous;
    system.setDifficulty(getType(), next);
    input.value = String(system.snapshot(getType()).difficulty); render();
  };
  input.addEventListener('change', commit);
  input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); commit(); input.blur(); } });
  document.getElementById(prefix + 'Difficulty')?.addEventListener('input', () => { input.value = String(system.snapshot(getType()).difficulty); });
}
wireDifficultyNumber('raid', window.RaidSystem, getRaidType, renderRaidControls);
wireDifficultyNumber('bossEvent', window.BossEventSystem, getBossEventType, renderBossEventControls);
document.getElementById('questOpenButton')?.addEventListener('click', () => { openModal('questModal'); window.QuestsSystem.open(); });
document.getElementById('craftingOpenButton')?.addEventListener('click',()=>{openModal('craftingModal');window.CraftingSystem.open(document.getElementById('craftingModal'));});
document.getElementById('settingsOpenButton')?.addEventListener('click',()=>{openModal('settingsModal');window.SettingsSystem?.render();window.PotionHudSystem?.render();});
document.getElementById('questCloseButton')?.addEventListener('click', () => closeModal('questModal'));


function globalTick() {
  window.ArenaTurnView?.refresh(battleState,window.PassiveSystem);
  if(window.EquipmentSystem?.blocked)return;
  if (isImportingSave) return;
  window.PotionHudSystem?.render();
  if(window.InfinitySystem?.active||window.PortalsSystem?.active){window.PortalCombatView?.refreshTiming();window.PortalsSystem?.refreshTiming();const now=Date.now(),previous=Number(state.weather.lastRealTimestamp);state.weather.lastRealTimestamp=now;advanceGameClock(Number.isFinite(previous)?Math.max(0,(now-previous)/1000):0);window.QuestsSystem?.tick(state.weather.gameSeconds);window.InventorySystem.tick(now);renderClockAndWeather(false);saveState(true,false);return;}
  if (gameInputLocked()) return;
  refreshAchievements(!(window.RollViewSystem?.enabled && isAutoRolling));
  const now = Date.now();
  const previous = Number(state.weather.lastRealTimestamp);
  const deltaSeconds = Number.isFinite(previous)
    ? Math.max(0, (now - previous) / 1000)
    : 0;
  state.weather.lastRealTimestamp = now;

  advanceGameClock(deltaSeconds);
  window.QuestsSystem?.tick(state.weather.gameSeconds);

  if(window.InventorySystem?.tick(now))updateStats();
  window.TimeTrialSystem?.checkDeadline();
  window.RiftSystem.renderControls(isRiftBattle());
  if(isRiftBattle()&&!isBattleMatchActive()&&els.battleStartButton)els.battleStartButton.disabled=!isBattleSetupValid()||!window.RiftSystem.canEnter();
  if(els.battleModal&&!els.battleModal.classList.contains('hidden'))window.RecommendTeamView?.refreshEntry();
  const bossRotation=window.BossEventSystem.rotation();
  setViewText('bossEventRotationHint',`${window.BossEventSystem.TYPES[bossRotation.type].name} • ${formatWeatherCountdown(bossRotation.remainingMs/1000)} • 5 vs 1`);
  if (els.battleModal && !els.battleModal.classList.contains('hidden')) { renderTimeTrialControls(); if(isSpookyBattle())renderSpookyControls(); if (isBossEventBattle()) renderBossEventControls(); renderBattleDropPreview(); }
  renderPotionInventory();
  window.CraftingSystem?.refresh();
  completeCooldown(false);
  renderClockAndWeather(false);
  renderCooldownUI(now);
  // Available Rolls is driven by Weather eligibility, so it is explicitly
  // refreshed whenever the global ticker runs and immediately after weather changes.
  renderAvailableCards();

  // Only the clock changes here; ownership is already canonical. Persist each
  // tick without rebuilding every variant in the player's collection.
  saveState(true,false);

  // Global tick is the second authoritative Auto-Roll safety net.
  if (isAutoRolling && !isCooldownActive) attemptAutoRoll();
}

function startGlobalLoop() {
  if (window.GameStartup?.failed) return;
  if (globalTickTimer !== null) window.clearInterval(globalTickTimer);
  globalTickTimer = window.setInterval(globalTick, GLOBAL_TICK_MS);
}

function recoverElapsedRealTime() {
  const now = Date.now();
  const previous = Number(state.weather.lastRealTimestamp);
  const elapsedSeconds = Number.isFinite(previous)
    ? Math.max(0, (now - previous) / 1000)
    : 0;

  if (elapsedSeconds > 0) advanceGameClock(elapsedSeconds);
  state.weather.lastRealTimestamp = now;
  pruneExpiredWeathers();
  saveState();
}

// ============================================================
// MODALS + RESET
// ============================================================

function isBattleMatchActive() {
  if(window.PortalCombatView?.battle?.isBattling&&!window.PortalCombatView.battle.finished)return true;
  return Boolean(
    battleState &&
    battleState.finished !== true &&
    battleState.isBattling === true &&
    els.battleArena &&
    !els.battleArena.classList.contains('hidden')
  );
}

function setBattleModalLock(active) {
  if(!active||window.PortalCombatView?.active||window.InfinityViewSystem?.active)window.ArenaTurnView?.hide();
  if(!active)window.CloudSaveSystem?.afterActivity();
  window.BattleWeatherHud?.render();
  const sandboxButton = document.getElementById('sandboxOpenButton');
  if (sandboxButton) sandboxButton.disabled = Boolean(active);
  const isActive = Boolean(active);
  document.body.classList.toggle('battle-lock', isActive);
  els.battleModal?.classList.toggle('battle-modal--active', isActive);
}

function openModal(id) {
  if(id==='sailingSeaModal'){window.SailingSea?.open();return;}
  if(window.SailingSea?.active)return;
  if(id==='autochessModal'){openAutoChess();return;}
  if(window.AutoChessView?.active)return;
  if(id==='penaltyModal'){openPenalty();return;}
  if(window.PenaltyView?.active)return;
  if(window.PortalsSystem?.active&&!['portalModal','arenaMutationModal','passiveDetailModal','elementChartModal'].includes(id))return;
  if (window.SandboxSystem?.active && id !== 'sandboxModal') return;
  if (window.PvPSystem?.active && id !== 'pvpModal') return;
  if (window.InfinitySystem?.active && !['infinityModal','leaderboardModal',...(window.InfinityViewSystem?.active?['passiveDetailModal','elementChartModal']:[])].includes(id)) return;
  const modal = document.getElementById(id);
  if (!modal) return;
  document.getElementById('utilityMenu')?.removeAttribute('open');
  flushRollUi(true);
  modal.classList.remove("hidden");
  document.body.classList.add("modal-open");
  if (id === "collectionModal") {
    collectionNeedsRefresh = false;
    renderCollection();
  }
  if (id === "upgradesModal") renderUpgradeShop();
  if (id === "inventoryModal") renderPotionInventory();
  if (id === "achievementModal") refreshAchievements();
  if (id === "riftShopModal") window.RiftSystem.renderShop();
  if (id === "towerShopModal") renderTowerShop();
  if (id === "timeTrialShopModal") renderTimeTrialShop();
  if(id==="spookyShopModal")renderSpookyShop();
  if(id==="spookyInfoModal")window.SpookySystem.renderInfo(document.getElementById('spookyInfoList'),battleState);
  if (id === "raidShopModal") renderRaidShop();
  if (id === "bossEventShopModal") renderBossEventShop();
  if (id === "timeTrialModeModal") {
    modal.querySelectorAll('[data-time-trial-type]').forEach(button => {
      const selected = button.dataset.timeTrialType === getBattleMode();
      button.classList.toggle('is-selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    setViewText('timeTrialModeTickets', `${window.InventorySystem.quantity(window.TimeTrialSystem.TICKET_ID)} EXP Tickets • ${window.InventorySystem.quantity(window.TimeTrialSystem.MATERIAL_TICKET_ID)} Material Tickets in Storage • Select a type, then choose your lineup in Arena.`);
    modal.querySelector('[data-time-trial-type]')?.focus();
  }

  if (id === "cardPreviewModal") renderPreview();
  if (id === "battleModal") resetBattleView();
}

function returnToLobby() {
  if(window.PortalsSystem?.active){window.PortalsSystem.exit();return;}
  window.TrainingDummySystem.hide();
  window.TimeTrialSystem?.abort(battleState, 'exit');
  window.SpookySystem?.abort(battleState);
  window.RaidSystem?.abort(battleState);
  window.BossEventSystem?.abort(battleState);window.RiftSystem?.abort(battleState);
  clearAutoContinueBattleTimer();
  try {
    clearBattleTurnTimer();
    clearBattleAnimationTimers();
    setBattleModalLock(false);
    const modal = els.battleModal || document.getElementById('battleModal');
    modal?.classList.add('hidden');
    modal?.classList.remove('battle-modal--active');
    els.battleArena?.classList.add('hidden');
    els.battleVictory?.classList.add('hidden');
    els.battleVictory?.setAttribute('aria-hidden', 'true');
    els.battleSetup?.classList.remove('hidden');
    window.BattleLogView.restore(document);
    if (els.battleStatus) els.battleStatus.textContent = 'PREPARING';
    battleState = null;
    document.body.classList.remove('battle-lock', 'modal-open');
  } catch (error) {
    console.error('Return to Lobby cleanup failed safely:', error);
    try {
      document.getElementById('battleModal')?.classList.add('hidden');
      document.body.classList.remove('battle-lock', 'modal-open');
      battleState = null;
    } catch (fallbackError) {
      console.error('Return to Lobby fallback cleanup failed:', fallbackError);
    }
  }
}

function surrenderBattle() {
  if(window.PortalsSystem?.active){window.PortalsSystem.exit();return;}
  window.TrainingDummySystem.hide();
  window.TimeTrialSystem?.abort(battleState, 'surrender');
  window.SpookySystem?.abort(battleState);
  window.RaidSystem?.abort(battleState);
  window.BossEventSystem?.abort(battleState);window.RiftSystem?.abort(battleState);
  clearAutoContinueBattleTimer();
  if (!battleState) {
    closeModal('battleModal');
    return;
  }

  const wasActive = isBattleMatchActive();
  clearBattleTurnTimer();
  clearBattleAnimationTimers();

  if (wasActive) {
    battleState.finished = true;
    battleState.isBattling = false;
    battleState.outcome = 'surrendered';
    battleState.exitReason = 'player-surrender';
    lastBattleOutcome = { outcome: 'surrendered', at: Date.now() };
    appendBattleLog('Battle exited by player — match surrendered. No battle rewards were granted.', 'defeat');
  }

  els.battleArena?.classList.add('hidden');
  els.battleVictory?.classList.add('hidden');
  els.battleVictory?.setAttribute('aria-hidden', 'true');
  els.battleSetup?.classList.remove('hidden');
  if (els.battleStatus) els.battleStatus.textContent = 'PREPARING';
  setBattleModalLock(false);
  els.battleModal?.classList.add('hidden');
  els.battleModal?.classList.remove('battle-modal--active');
  document.body.classList.remove('battle-lock', 'modal-open');
  battleState = null;
}

function closeModal(id) {
  if(id==='sailingSeaModal'){window.SailingSea?.close();return;}
  if(id==='autochessModal'){window.AutoChessView.close();return;}
  if(id==='penaltyModal'){window.PenaltyView.close();return;}
  if(id==='relicFusionModal'&&window.RelicFusionSystem?.dialogOpen){window.RelicFusionSystem.closeDialog();return;}
  if(id==='inventoryModal'&&window.RelicFusionSystem?.active)window.RelicFusionSystem.cancel();
  if(id==='inventoryModal'){
    const search=document.getElementById('inventorySearch');
    if(search?.dataset.archivePortal){if(search.value===search.dataset.archivePortal)search.value='';delete search.dataset.archivePortal;}
  }
  if(id==='evolutionModal'&&window.EvolutionSystem?.active){window.EvolutionSystem.close();return;}
  if(id==='portalModal'){window.PortalsSystem.exit();return;}
  if(id==='battleModal'&&window.PortalCombatView?.active)return;
  if(id==='battleModal' && window.InfinityViewSystem?.active)return;
  if (id === 'infinityRewardModal') window.InfinitySystem?.dismissReward();
  if(id==='arenaMutationModal')window.UIPerformanceSystem.closePicker();
  if (id === 'sandboxModal') { window.SandboxSystem?.exit?.(); return; }
  if (id === 'infinityModal') { window.InfinitySystem?.exit(); return; }
  if (id === 'pvpModal') { window.PvPSystem?.exit?.(); return; }
  const modal = document.getElementById(id);
  if (!modal) return;

  // Active combat can only exit through the dedicated battle [X] surrender path.
  if (id === "battleModal" && isBattleMatchActive()) return;

  modal.classList.add("hidden");
  if(["cardPreviewModal","battleModal"].includes(id))window.DropAudioSystem?.stop();
  if (id === "cardPreviewModal") closeVariantMenu();
  if (id === "battleModal") {
    clearAutoContinueBattleTimer();
    clearBattleTurnTimer();
    clearBattleAnimationTimers();
    setBattleModalLock(false);
    try {
      els.battleArena?.classList.add('hidden');
      els.battleVictory?.classList.add('hidden');
      els.battleVictory?.setAttribute('aria-hidden', 'true');
      els.battleSetup?.classList.remove('hidden');
      if (els.battleStatus) els.battleStatus.textContent = 'PREPARING';
    } catch (error) {
      console.warn('Battle modal cleanup failed safely:', error);
    }
    battleState = null;
  }

  const anyOpen = [...document.querySelectorAll(".modal-backdrop")]
    .some(node => !node.classList.contains("hidden"));
  if (!anyOpen) document.body.classList.remove("modal-open");
}

function resetGame() {
  const confirmed = window.confirm("Reset rolls, 💵 upgrades, collection, mutations, weather, equipment, items, achievements, Tower and Time Trial progress? This cannot be undone.");
  if (!confirmed) return;
  pendingRollPresentation = null; rollUiDirty = false; rollUiCanPaint = true;
  window.RollPerformanceSystem?.cancel(flushRollUi);
  clearAutoContinueBattleTimer();
  autoContinueBattleEnabled = false;
  try { localStorage.removeItem(AUTO_CONTINUE_STORAGE_KEY);localStorage.removeItem(AUTO_SKIP_ROOM_KEY); } catch (_) {}
  autoSkipRoomEnabled=false;renderAutoSkipRoom();
  renderAutoContinueBattleToggle();
  returnToLobby();
  window.PenaltyStatsSystem?.reset();window.RiftSystem?.reset(); window.InfinitySystem?.reset(); window.PortalsSystem?.reset(); window.InventorySystem?.reset(); window.ExpFoodSystem?.reset(); window.SpookySystem?.reset(); window.EquipmentSystem?.reset(); window.TowerSystem?.reset(); window.TimeTrialSystem?.reset(); window.RaidSystem?.reset(); window.BossEventSystem?.reset(); window.AchievementSystem?.reset(); window.EvolutionSystem?.reset(); window.QuestSystem?.reset(); window.QuestsSystem?.reset(); window.RollViewSystem?.reset?.(); window.MaterialSystem.register();window.RelicSystem.register();window.RiftSystem.register();

  clearCooldownExpiryTimer();
  clearBattleTurnTimer();
  clearTimeout(toastTimer);
  isCooldownActive = false;
  cooldownUntil = 0;
  cooldownDurationMs = 0;
  isAutoRolling = false;
  if (els.autoRollToggle) els.autoRollToggle.checked = false;
  previewSelection = null;

  state = cloneDefaultState();
  window.SettingsSystem.reset();
  weatherHudSignature = "";
  lastClockSecondRendered = -1;

  saveState();
  updateStats();
  renderAvailableCards();
  renderCollection();
  renderUpgradeShop();
  renderClockAndWeather(true);

  els.resultCard?.classList.add("hidden");
  els.missState?.classList.add("hidden");
  els.emptyState?.classList.remove("hidden");
  els.resultMutationBadges && (els.resultMutationBadges.innerHTML = "");
  applyCardMutationVisual(els.resultCard, []);
  renderCooldownUI(Date.now());
}

function getCardPassiveCopy(card) {
  const value = card?.passives || card?.passive;
  return Array.isArray(value) ? { name: value.map(section => section.name || 'Passive').join(' + '), description: value } : value || { name: 'No passive', description: '' };
}
function normalizePassiveText(value) {
  if (Array.isArray(value)) return value.map(section => typeof section === 'object' ? `${section.name || ''}\n${normalizePassiveText(section.description)}` : normalizePassiveText(section)).join('\n\n');
  return String(value || 'No additional combat passive.').replace(/<br\s*\/?\s*>/gi, '\n').replace(/\\n/g, '\n');
}
function createPassiveExpandButton(name, description, cardId=null) {
  const button = document.createElement('button'); button.type = 'button'; button.className = 'passive-expand-button';
  button.textContent = '+'; button.setAttribute('aria-label', 'Read full passive'); button.dataset.passiveExpand = 'true';
  if(cardId)button.dataset.passiveCardId=cardId;
  button.dataset.passiveName = name || 'Passive'; button.dataset.passiveDescription = normalizePassiveText(description);
  button.addEventListener('click', event => { event.stopPropagation(); openPassiveDetails(button); }); return button;
}
function renderPassiveCopy(node, name, description, cardId=null) {
  if (!node) return; node.textContent = normalizePassiveText(description); node.classList.add('passive-copy');
  node.parentElement?.querySelector('.passive-expand-button')?.remove();
  if (description) node.after(createPassiveExpandButton(name, description, cardId));
}
function openPassiveDetails(button) {
  setViewText('passiveDetailTitle', button.dataset.passiveName);
  const text=document.getElementById('passiveDetailText'),id=button.dataset.passiveCardId;
  window.PassiveScalingView.annotate(text,normalizePassiveText(button.dataset.passiveDescription),id,id?window.StatPotential.snapshot(id)[1]:0);
  openModal('passiveDetailModal'); document.querySelector('#passiveDetailModal .modal-close')?.focus();
}
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !document.getElementById('passiveDetailModal')?.classList.contains('hidden')) {
    event.preventDefault(); event.stopImmediatePropagation(); closeModal('passiveDetailModal');
  }
}, true);

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}


// ============================================================
// PASSIVE SYSTEM HOST BRIDGE
// passives.js owns combat mechanics; app.js supplies persistence/UI
// callbacks and the live Weather database.
// ============================================================

function addCombatWeather(durationSeconds = 180) {
      const candidates = Object.values(WEATHER_TIERS)
        .filter(tier => tier?.id === 'common' || tier?.id === 'uncommon')
        .flatMap(tier => Array.isArray(tier?.weatherIds) ? tier.weatherIds : [])
        .map(id => WEATHER_BY_ID?.[id])
        .filter(Boolean);

      if (!candidates.length) return false;

      const weather = candidates[Math.floor(Math.random() * candidates.length)];
      const now = Math.floor(Number(state?.weather?.gameSeconds) || 0);
      const expiresAt = now + Math.max(1, Math.floor(Number(durationSeconds) || 180));
      const existing = state.weather.active.find(entry => entry.weatherId === weather.id);

      if (existing) {
        existing.expiresAt = Math.max(existing.expiresAt, expiresAt);
      } else {
        state.weather.active.push({
          weatherId: weather.id,
          startedAt: now,
          expiresAt
        });
      }

      showWeatherToast(weather);
      saveState();
      renderClockAndWeather(true);
      renderAvailableCards();
      return true;
}

if (window.PassiveSystem?.configureHost) {
  window.PassiveSystem.configureHost({
    getCardById:id=>{const card=getCardById(id);return ['tower','raid','boss-event','spooky-hunt','time-trial','material-time-trial'].includes(getBattleMode())?window.EnemyStatsSystem.card(card):card;},
    ownedPassiveIds:()=>ALL_CARDS.filter(c=>isCardOwned(c.id)).map(c=>c.id),
    onUnitDefeated:(battle,victim,source,...args)=>{if(battle===getArenaBattleState()&&!isSimulationActive())window.MainGameAudio?.play('knockout');return recordQuestEnemyDefeat(battle,victim,source,...args);},
    onTakedown:recordStatTakedown,
    onCombatShieldImpact:(battle,u,v,n,broken)=>{if(battle===getArenaBattleState()&&!isSimulationActive())window.MainGameAudio?.play(broken?'shield_break':'shield_hit');},
    appendBattleLog,
    showBattleFloatingText,
    renderBattleStats,
    renderCollection,
    isWeatherActive,
    addRandomCommonUncommonWeather:addCombatWeather
  });
}

// ============================================================
// EVENT WIRING
// ============================================================

function setupBattlePassiveTooltipDelegation() {
  if (document.getElementById('battlePassiveTooltip')) return;

  const tooltip = document.createElement('div');
  tooltip.id = 'battlePassiveTooltip';
  tooltip.className = 'battle-passive-tooltip';
  tooltip.hidden = true;

  const icon = document.createElement('span');
  icon.className = 'battle-passive-tooltip__icon';
  icon.textContent = '◇';
  const content = document.createElement('div');
  content.className = 'battle-passive-tooltip__content';
  const title = document.createElement('strong');
  const status = document.createElement('span');
  status.className = 'battle-passive-tooltip__status';
  const description = document.createElement('p');
  content.append(title, status, description);
  tooltip.append(icon, content);
  document.body.appendChild(tooltip);

  let activeTarget = null;

  const hide = () => {
    activeTarget = null;
    tooltip.hidden = true;
    tooltip.classList.remove('is-visible');
  };

  const show = target => {
    if (!target?.dataset?.passiveTooltip) return;
    document.dispatchEvent(new Event('arena-passive-open'));
    activeTarget = target;
    title.textContent = String(target.dataset.passiveTooltipName || 'Passive');
    status.textContent = String(target.dataset.passiveTooltipStatus || 'Active');
    description.textContent = String(target.dataset.passiveTooltipDescription || '');
    tooltip.hidden = false;

    requestAnimationFrame(() => {
      if (!activeTarget) return;
      const rect = activeTarget.getBoundingClientRect();
      const width = tooltip.offsetWidth;
      const left = Math.min(
        Math.max(8, rect.left),
        Math.max(8, window.innerWidth - width - 8)
      );
      const top = Math.max(8, rect.top - tooltip.offsetHeight - 10);
      tooltip.style.left = `${left}px`;
      tooltip.style.top = `${top}px`;
      tooltip.classList.add('is-visible');
    });
  };

  document.addEventListener('pointerover', event => {
    const target = event.target?.closest?.('[data-passive-tooltip]');
    if (target && !event.target?.closest?.('[data-status-inspect]')) show(target);
  });

  document.addEventListener('pointerout', event => {
    const target = event.target?.closest?.('[data-passive-tooltip]');
    if (!target || target.contains(event.relatedTarget)) return;
    if (target === activeTarget) hide();
  });

  document.addEventListener('focusin', event => {
    const target = event.target?.closest?.('[data-passive-tooltip]');
    if (target && !event.target?.closest?.('[data-status-inspect]')) show(target);
  });

  document.addEventListener('focusout', event => {
    const target = event.target?.closest?.('[data-passive-tooltip]');
    if (target && target === activeTarget) hide();
  });

  document.addEventListener('arena-status-open',hide);
  window.addEventListener('resize', hide, { passive: true });
  window.addEventListener('scroll', hide, { passive: true, capture: true });
}

setupBattlePassiveTooltipDelegation();
window.ArenaStatusView.mount(els.battleArena);
window.upgrade = upgrade;

els.buySpeedButton?.addEventListener("click", () => purchaseUpgrade("rollSpeed"));
els.buyLuckButton?.addEventListener("click", () => purchaseUpgrade("luck"));
els.buyExpMultiButton?.addEventListener("click", () => purchaseUpgrade("expMulti"));
els.buyCoinMultiButton?.addEventListener("click", () => purchaseUpgrade("coinMulti"));
els.collectionButton?.addEventListener("click", () => openModal("collectionModal"));
els.upgradesButton?.addEventListener("click", () => openModal("upgradesModal"));
els.battleButton?.addEventListener("click", openBattleModal);
els.battleCloseButton?.addEventListener("click", event => { event.preventDefault(); if(window.PortalCombatView?.active){window.PortalsSystem.exit();return;}if(window.InfinityViewSystem?.active){window.InfinitySystem.exit();return;} surrenderBattle(); });
els.resetButton?.addEventListener("click", resetGame);
for(const id of ['timeTrialAutoSkip','timeTrialAutoSkipHud'])document.getElementById(id)?.addEventListener('change',event=>{
  autoSkipRoomEnabled=Boolean(event.target.checked);
  try{localStorage.setItem(AUTO_SKIP_ROOM_KEY,String(autoSkipRoomEnabled));}catch(_){}
  renderAutoSkipRoom();if(autoContinueBattleEnabled&&battleState?.finished)scheduleAutoContinueBattle();
});
els.autoContinueBattleToggle?.addEventListener('change', () => {
  if(isSpookyBattle()){renderAutoContinueBattleToggle();return;}
  autoContinueBattleEnabled = els.autoContinueBattleToggle.checked;
  try { localStorage.setItem(AUTO_CONTINUE_STORAGE_KEY, JSON.stringify(autoContinueBattleEnabled)); window.CloudSaveSystem?.markDirty(); }
  catch (error) { console.warn('Auto Continue preference could not be persisted:', error); }
  renderAutoContinueBattleToggle();
  if (autoContinueBattleEnabled) scheduleAutoContinueBattle();
  else clearAutoContinueBattleTimer();
});
window.addEventListener('storage', event => {
  if(event.key===AUTO_SKIP_ROOM_KEY||event.key===null){autoSkipRoomEnabled=event.newValue==='true';renderAutoSkipRoom();}
  if (event.key !== AUTO_CONTINUE_STORAGE_KEY && event.key !== null) return;
  autoContinueBattleEnabled = event.key === null ? false : event.newValue === 'true';
  renderAutoContinueBattleToggle();
  if (!autoContinueBattleEnabled) clearAutoContinueBattleTimer();
});
const utilityMenu = document.getElementById('utilityMenu');
document.addEventListener('click', event => {
  if (utilityMenu?.open && (!utilityMenu.contains(event.target) || event.target.closest('button'))) utilityMenu.open = false;
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && utilityMenu?.open) { utilityMenu.open = false; utilityMenu.querySelector('summary')?.focus(); }
});

document.getElementById('teamLoadouts')?.addEventListener('click',event=>{const button=event.target.closest('[data-team-preset]');if(!button||!canManageTeamLoadout())return;activeTeamPreset=button.dataset.teamPreset;renderTeamLoadouts();});
document.getElementById('saveTeamLoadout')?.addEventListener('click',saveCurrentTeamLoadout);
document.getElementById('loadTeamLoadout')?.addEventListener('click',loadCurrentTeamLoadout);
els.battleStartButton?.addEventListener("click", () => startBattle(true));
els.battleModePicker?.querySelectorAll("[data-battle-mode]").forEach(button => {
  button.addEventListener("click", () => setBattleMode(button.dataset.battleMode));
});
document.getElementById('timeTrialOpenButton')?.addEventListener('click', () => {
  if (!isBattleMatchActive()) openModal('timeTrialModeModal');
});
document.querySelectorAll('[data-time-trial-type]').forEach(button => {
  button.addEventListener('click', () => {
    if (isBattleMatchActive()) return;
    if (getBattleMode() !== button.dataset.timeTrialType) setBattleMode(button.dataset.timeTrialType);
    closeModal('timeTrialModeModal');
    document.getElementById('timeTrialOpenButton')?.focus();
  });
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || (document.getElementById('timeTrialModeModal')?.classList.contains('hidden') ?? true)) return;
  event.preventDefault(); event.stopImmediatePropagation();
  closeModal('timeTrialModeModal');
  document.getElementById('timeTrialOpenButton')?.focus();
}, true);
document.getElementById("elementChartOpenButton")?.addEventListener("click", () => {
  openModal("elementChartModal");
  document.querySelector('#elementChartModal .modal-close')?.focus();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !document.getElementById('elementChartModal')?.classList.contains('hidden')) {
    event.preventDefault(); event.stopImmediatePropagation(); closeModal('elementChartModal');
    document.getElementById('elementChartOpenButton')?.focus();
  }
}, true);
els.battleElementFilter?.addEventListener("change", () => populateBattleFighterSelect());
els.cardSearchInput?.addEventListener("input", () => window.UIPerformanceSystem.debounce("arena-search",()=>{if(!isBattleMatchActive()&&(!els.battleModal?.classList.contains("hidden")||window.PortalsSystem?.active))populateBattleFighterSelect();}));
els.cardSortSelect?.addEventListener("change", () => populateBattleFighterSelect());
els.battleAutoAgainButton?.addEventListener("click", () => {
  if (!canReplayBattleTeam()) return;
  startBattle(true);
});
els.battleChangeFighterButton?.addEventListener("click", () => {
  clearBattleTurnTimer();
  clearBattleAnimationTimers();
  battleState = { mode: getBattleMode(), setup: { team: [], activeIndex: 0 }, isBattling: false, turn: null };
  resetBattleView(getBattleMode());
});
els.battleCloseResultButton?.addEventListener("click", event => {
  event.preventDefault();
  returnToLobby();
});
els.rollButton?.addEventListener("click", () => rollCard("manual"));
els.searchInput?.addEventListener("input", () => window.UIPerformanceSystem.debounce('collection-search',()=>{collectionNeedsRefresh=false;renderCollection();}));
els.mutationFilter?.addEventListener("change", () => {
  collectionNeedsRefresh = false;
  renderCollection();
});

els.autoRollToggle?.addEventListener("change", () => {
  isAutoRolling = Boolean(els.autoRollToggle.checked);
  if (isAutoRolling) attemptAutoRoll();
  else { flushRollUi(true); renderCooldownUI(Date.now()); }
});

els.previewSalvageButton?.addEventListener("click", handlePreviewSalvage);
els.previewSalvageExtrasButton?.addEventListener("click", handlePreviewSalvageExtras);
els.salvageAllExtraDuplicatesButton?.addEventListener("click", () => {
  const result = salvageAllExtraDuplicates();
  if (result.removed <= 0) {
    showCurrencyToast(0, "No extra duplicates to salvage");
    return;
  }
  saveState();
  updateStats();
  collectionNeedsRefresh = false;
  renderCollection();
  showCurrencyToast(result.cash, `Salvaged ${result.removed.toLocaleString("en-US")} extra duplicate cards`);
});

els.previewVariantMenuButton?.addEventListener("click", event => {
  event.stopPropagation();
  toggleVariantMenu();
});

document.addEventListener("click", event => {
  if (!els.previewVariantMenu || !els.previewVariantMenuButton) return;
  if (!els.previewVariantMenu.contains(event.target) && !els.previewVariantMenuButton.contains(event.target)) {
    closeVariantMenu();
  }
});

document.querySelectorAll("[data-close-modal]").forEach(button => {
  button.addEventListener("click", () => closeModal(button.dataset.closeModal));
});

document.querySelectorAll(".modal-backdrop").forEach(backdrop => {
  backdrop.addEventListener("click", event => {
    if (event.target !== backdrop) return;
    if (backdrop.id === 'battleModal' && isBattleMatchActive()) return;
    closeModal(backdrop.id);
  });
});

document.addEventListener("keydown", event => {
  if(window.AutoChessView?.active||window.SailingSea?.active||window.ChristmasView?.active||window.WinterCapsule?.active)return;
  if (event.key !== "Escape") return;
  closeVariantMenu();
  if (isBattleMatchActive()) {
    event.preventDefault();
    return;
  }
  document.querySelectorAll(".modal-backdrop").forEach(modal => {
    if (!modal.classList.contains("hidden")) closeModal(modal.id);
  });
});

function resumeGameRuntime() {
  window.CloudSaveSystem?.afterActivity();
  if (isImportingSave || gameInputLocked()) return;
  recoverElapsedRealTime();
  window.InventorySystem.tick(Date.now());
  window.TimeTrialSystem.checkDeadline();
  completeCooldown(false);
  renderClockAndWeather(true); renderCooldownUI(Date.now()); renderPotionInventory();
  if (isBossEventBattle()) renderBossEventControls();
  startGlobalLoop(); // Clears the old interval before replacing it.
  if (isBattleMatchActive()) {
    const dueAt = Number(battleState.nextTurnAt);
    scheduleNextBattleTurn(Number.isFinite(dueAt) ? Math.max(0, dueAt - Date.now()) : undefined);
  }
}

// Recover real time on background/foreground and before the page unloads.
document.addEventListener("visibilitychange", () => {
  if (isImportingSave || gameInputLocked()) return;
  if (document.visibilityState === "visible") {
    resumeGameRuntime();
  } else {
    syncGameClockToNow();
    saveState();
  }
});

window.addEventListener("pagehide", () => {
  if (isImportingSave || gameInputLocked()) return;
  syncGameClockToNow();
  saveState();
});

// Modular feature entry points. These do not attach extra global/battle timers.
els.inventoryOpenButton?.addEventListener('click', () => openModal('inventoryModal'));
document.getElementById('inventorySearch')?.addEventListener('input',()=>window.UIPerformanceSystem.debounce('storage-search',renderPotionInventory));
document.getElementById('inventoryCategory')?.addEventListener('change', renderPotionInventory);
els.towerShopOpenButton?.addEventListener('click', () => openModal('towerShopModal'));
els.towerWeatherSelect?.addEventListener('change', () => {
  if (!isTowerBattle() || battleState?.isBattling) return;
  clearAutoContinueBattleTimer();
  battleState.setup = { team: [], activeIndex: 0 };
  renderBattleModePicker(); populateBattleFighterSelect();
});

document.getElementById('timeTrialSkipButton')?.addEventListener('click',()=>{
  const input=document.getElementById('timeTrialSkipRoom');
  const result=window.TimeTrialSystem.skipRoom(input?.value.trim()?Number(input.value):NaN);
  setViewText('timeTrialSkipStatus',result.message);
  if(result.ok){clearAutoContinueBattleTimer();renderBattleSelection();renderTimeTrialControls();}
});
document.getElementById('timeTrialShopOpenButton')?.addEventListener('click', () => openModal('timeTrialShopModal'));
document.getElementById('timeTrialResultShopButton')?.addEventListener('click', () => openModal('timeTrialShopModal'));
document.getElementById('raidShopOpenButton')?.addEventListener('click', () => openModal('raidShopModal'));
document.getElementById('raidResultShopButton')?.addEventListener('click', () => openModal('raidShopModal'));
document.getElementById('raidTypeSelect')?.addEventListener('change', event => { if(isBattleMatchActive()){event.target.value=battleState.raid.type;return;} clearAutoContinueBattleTimer();if(battleState)delete battleState.raid;renderBattleModePicker();renderBattleSelection(); });
document.getElementById('raidDifficulty')?.addEventListener('input', event => {
  window.RaidSystem.setDifficulty(getRaidType(), event.target.value); renderRaidControls();
});

document.getElementById('achievementOpenButton')?.addEventListener('click', () => openModal('achievementModal'));
document.getElementById('achievementCategory')?.addEventListener('change', renderAchievements);
// ============================================================
// INITIALIZE
// ============================================================

renderAutoContinueBattleToggle();
clearAutoContinueBattleTimer();

// Battle must always start dormant. This also neutralizes any stale modal
// classes/timers left by a previous hot-reload or browser restore.
clearBattleTurnTimer();
clearBattleAnimationTimers();
battleState = null;
setBattleModalLock(false);
els.battleModal?.classList.add('hidden');
els.battleModal?.classList.remove('battle-modal--active');
els.battleArena?.classList.add('hidden');
els.battleVictory?.classList.add('hidden');
els.battleVictory?.setAttribute('aria-hidden', 'true');
els.battleSetup?.classList.remove('hidden');

function initializeGameViews() {
  try {
    window.RollViewSystem?.configure?.({showResult,showMiss,onModeChange:onRollViewModeChange});
  } catch (error) { window.GameStartup?.report('roll-ui', 'Roll display initialization failed.', error); }
  try {
    window.SandboxSystem?.configure?.({
  canEnter: () => Boolean(els.battleModal) && !isBattleMatchActive() && !isImportingSave && !saveTransferBusy && !gameInputLocked(),
  onEnter: () => {
    clearAutoContinueBattleTimer();
    els.battleModal?.classList.add('hidden');
    document.body?.classList.add('modal-open');
  },
  onExit: () => {
    els.battleModal?.classList.remove('hidden');
    document.body?.classList.add('modal-open');
    resumeGameRuntime(); flushRollUi(true);
    if (battleState?.finished) scheduleAutoContinueBattle();
    if (isAutoRolling && !isCooldownActive) attemptAutoRoll();
  }
});
  } catch (error) { window.GameStartup?.report('sandbox-ui', 'Sandbox initialization failed.', error); }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initializeGameViews, {once:true});
else initializeGameViews();
if(window.EquipmentSystem?.blocked)window.GameStartup?.report('equipment-save','Storage unavailable. Reload to recover the pending equipment craft before playing.');
window.EvolutionSystem.configure({
  canAct:canEvolveNow,prepare:prepareEvolution,onCommit:onEvolutionCommitted,
  describe:recipe=>({baseName:getCardById(recipe.baseId)?.name,level:getCardLevelInfo(recipe.baseId).level,completed:evolutionComplete(recipe),targetLevel:state.cardProgress[recipe.id]?.level,variants:getVariantEntries(recipe.baseId).map(v=>({...v,label:v.mutations.map(m=>m.name).join(' + ')||'Normal'}))}),
  display:(card,variant,level,isBase)=>isBase?window.RelicSystem.preview(card,getDisplayCard(card,variant.mutations,level),variant.key):getDisplayCard(card,variant.mutations,level),
  passive:getCardPassiveCopy,open:()=>openModal('evolutionModal'),
  onEvolved:(recipe,mutations)=>{openCardPreview(recipe.id,canonicalVariantKey(recipe.id,mutations));window.ShopBulkSystem.notify(`Evolved into ${recipe.name} · Lv.${getCardLevelInfo(recipe.id).level} · mutations preserved.`);}
});
let lastSpookyTurnMs=window.SettingsSystem.spookySpeedUp?1000:2000;
window.SettingsSystem.configure({maxBaseLuck:getMaximumBaseLuck,totalLuck:getLuckMultiplier,canAct:()=>!isImportingSave&&!saveTransferBusy&&!isSimulationActive(),onChange:()=>{
  const next=window.SettingsSystem.spookySpeedUp?1000:2000;
  if(isSpookyBattle()&&isBattleMatchActive()&&next!==lastSpookyTurnMs){const remaining=Math.max(0,(battleState.nextTurnAt||Date.now()+lastSpookyTurnMs)-Date.now());scheduleNextBattleTurn(Math.min(1,remaining/lastSpookyTurnMs)*next);}
  lastSpookyTurnMs=next;updateStats();if(isSpookyBattle())renderSpookyControls();
}});
// Pause changes the device-local boost clock only; do not dirty the cloud save.
window.addEventListener('boost-pause-changed',event=>{
  const at=event.detail?.at||Date.now();
  if(isCooldownActive&&cooldownDurationMs>0){const fraction=Math.max(0,Math.min(1,(cooldownUntil-at)/cooldownDurationMs));cooldownDurationMs=getCooldownMs();cooldownUntil=at+fraction*cooldownDurationMs;renderCooldownUI(at);clearCooldownExpiryTimer();cooldownExpiryTimer=window.setTimeout(()=>completeCooldown(),Math.max(0,cooldownUntil-Date.now())+10);}
  if(window.PortalCombatView?.active)window.PortalCombatView.refreshTiming();
  if(window.InfinitySystem?.active)window.InfinitySystem.refreshBoostTiming?.();
  if(battleState?.isBattling&&!battleState.finished&&!window.PortalCombatView?.active){
    if(isTimeTrialBattle())window.TimeTrialSystem.remaining(battleState,at);
    else if(!isSpookyBattle()){const next=getBattleTurnMs(),old=battleState.scheduledTurnMs||next;if(next!==old){const remaining=Math.max(0,(battleState.nextTurnAt||at+old)-at);scheduleNextBattleTurn(Math.min(1,remaining/old)*next);}}
  }
  updateStats();renderUpgradeShop();renderAvailableCards();renderPotionInventory();window.PotionHudSystem.render();window.QuestsSystem?.render();
});
window.InventorySystem.configure({ canRerollPotential:id=>isCardOwned(id)&&!gameInputLocked()&&canEvolveNow(), getDropMultiplier: () => (window.AchievementSystem?.getDropMultiplier(state.achievementRewardReceipts) || 1) + (window.QuestsSystem?.bonus('drop') || 0) + (window.EquipmentSystem?.bonuses().drop || 0) });
window.EquipmentSystem.configure({canAct:canEvolveNow,money:()=>state.currency,variants:getVariantEntries,prepare:prepareEquipmentCraft,onCommit:onEvolutionCommitted,onChange:()=>{updateStats();renderUpgradeShop();renderClockAndWeather(true);renderPotionInventory();},onBlocked:()=>{isAutoRolling=false;clearCooldownExpiryTimer();window.GameStartup?.report('equipment-save','Storage unavailable. Reload to recover your pending equipment craft.');}});
window.ExpFoodSystem.configure({
  canAct:canEvolveNow, expMultiplier:id=>getExpMultiplier('all')*(window.RelicSystem?.expMultiplier(id)||1),
  describe:id=>{const card=getCardById(id);return card&&isCardOwned(id)?{...getCardLevelInfo(id),name:card.name,image:card.image}:null;},
  open:()=>openModal('feedFoodModal'),
  prepare:(id,rows,amount)=>{
    if(!canEvolveNow()||!isCardOwned(id)||getCardLevelInfo(id).maxed)throw Error('Choose an owned card below Lvl 100.');
    if(!saveState()||!window.InventorySystem.flush())throw Error('Unable to save current progress.');
    const mainBefore=LocalSave.read(STORAGE_KEY),itemsBefore=LocalSave.read(window.InventorySystem.KEY);
    const main=normalizeState(JSON.parse(mainBefore)),items=JSON.parse(itemsBefore),card=getCardById(id);
    for(const row of rows){if(!(items.items[row.id]?.quantity>=row.quantity))throw Error('Not enough EXP Food.');items.items[row.id].quantity-=row.quantity;}
    main.cardProgress ||= {};const progress=main.cardProgress[id] ||= {level:1,exp:0};
    const result=window.CardLevelSystem.grant(progress,card,amount);if(!result.gained)throw Error('No EXP can be gained.');
    main.experience=Math.min(Number.MAX_SAFE_INTEGER,(Number(main.experience)||0)+result.gained);
    return{mainBefore,itemsBefore,mainAfter:JSON.stringify(compactAccount(main)),itemsAfter:JSON.stringify(items),result};
  },
  onCommit:()=>{window.CloudSaveSystem?.markDirty();state=loadState();window.RollPerformanceSystem?.invalidateOwnership();syncOwnershipRecords();updateStats();renderPreview();renderCollection();renderAvailableCards();renderPotionInventory();}
});
document.getElementById('previewFeedButton')?.addEventListener('click',()=>{if(previewSelection)window.ExpFoodSystem.open(previewSelection.cardId);});
window.StatPotentialView.configure({
  card:getCardById,owned:isCardOwned,cards:()=>ALL_CARDS.filter(c=>isCardOwned(c.id)),
  level:id=>getCardLevelInfo(id).level,canAct:()=>!gameInputLocked()&&canEvolveNow(),
  changed:()=>{collectionNeedsRefresh=true;renderCollection();if(!els.previewModal.classList.contains('hidden'))renderPreview();renderPotionInventory();updateStats();}
});
window.StorageSystem.configure({canAct:canEvolveNow,canUse:()=>!isSimulationActive()&&!isImportingSave&&!saveTransferBusy,openSource:()=>openModal('itemSourceModal'),onUse:id=>{updateStats();renderUpgradeShop();window.PotionHudSystem?.render();if(id==='speed_battle_potion'&&window.PortalCombatView?.active)window.PortalCombatView.refreshTiming();if(id==='speed_battle_potion'&&battleState?.isBattling&&!battleState.finished&&!window.PortalCombatView?.active){if(['time-trial','material-time-trial'].includes(getBattleMode()))window.TimeTrialSystem.remaining(battleState);else if(!isTimeTrialBattle()&&!isSpookyBattle())scheduleNextBattleTurn();}}});
// Cosmetic ownership and Hextech unlocks stay in the canonical account save.
window.CardSkinSystem.configure({get:()=>state,equip:(cardId,skinId)=>{
 const previous={...state.equippedSkins};if(skinId)state.equippedSkins[cardId]=skinId;else delete state.equippedSkins[cardId];
 if(saveGame(AUTO_CHESS_REWARD_SAVE)){window.GameAudio?.play('card_equip','main');return true;}state.equippedSkins=previous;return false;
},onChange:()=>{collectionNeedsRefresh=true;renderCollection();if(previewSelection)renderPreview();if(!isBattleMatchActive())renderBattleTeamSlots();window.AutoChessView?.render();}});
window.HextechSystem.configure({get:()=>state,refresh:()=>{const saved=LocalSave.read(STORAGE_KEY);if(saved)state=normalizeState(JSON.parse(saved));},owner:()=>window.CloudSaveSystem.activeUser?.uid||'local',mutations:rollMutations,
 canBuy:()=>!window.PenaltyView?.active&&!window.PortalsSystem?.active&&!window.InfinitySystem?.active&&!window.SandboxSystem?.active&&!window.PvPSystem?.active&&!isBattleMatchActive()&&!isImportingSave&&!saveTransferBusy&&!window.ExpFoodSystem?.blocked&&!window.EquipmentSystem?.blocked&&!window.ShopBulkSystem?.blocked,
 grant:plan=>{
  if(state.hextechReceipt===plan.id)return true;const previous=JSON.parse(JSON.stringify(state));
  try{if(plan.type==='skin')state.unlockedSkins[plan.rewardId]=true;
   else {const card=getCardById(plan.rewardId);if(!card?.hextechExclusive)return false;const ids=normalizeCardMutations(plan.mutationIds),key=canonicalVariantKey(card.id,ids);
    state.hextechUnlocks[card.id]=true;state.unlocked[card.id]=getUnlockedCountById(card.id)+1;state.mutations[key]=(Number(state.mutations[key])||0)+1;
    state.inventory[key]={id:card.id,cardId:card.id,mutationIds:ids,mutation:ids.join('+'),count:(Number(state.inventory[key]?.count)||0)+1};ensureCardProgress(card.id);
   }state.hextechReceipt=plan.id;if(!saveGame(AUTO_CHESS_REWARD_SAVE))throw Error('Unable to save Hextech reward.');return true;
  }catch(_){state=previous;return false;}
 },onChange:()=>{collectionNeedsRefresh=true;renderCollection();renderPotionInventory();updateStats();if(previewSelection)renderPreview();}
});
document.getElementById('previewSkinButton')?.addEventListener('click',()=>{if(previewSelection)window.CardSkinSystem.open(previewSelection.cardId);});
document.getElementById('inventoryHextechButton')?.addEventListener('click',()=>window.HextechSystem.open());
// Resume only a paid purchase receipt, never an unfinished Auto Chess match.
if(window.InventorySystem.pendingHextech())window.HextechSystem.recover();
window.RelicSystem.configure({count:getOwnedCardCount,canAct:canEvolveNow,cards:()=>ALL_CARDS.filter(card=>isCardOwned(card.id)),variants:getVariantEntries,onChange:()=>{renderPotionInventory();if(previewSelection)renderPreview();if(!isBattleMatchActive())populateBattleFighterSelect();}});
window.StorageSales.configure({canAct:canEvolveNow,onChange:()=>{renderPotionInventory();}});
window.RelicFusionSystem.configure({canAct:canEvolveNow,begin:id=>window.StorageSystem.beginFusion(id),end:id=>window.StorageSystem.endFusion(id),refresh:()=>window.StorageSystem.refresh()});
window.CraftingSystem.configure({canAct:canEvolveNow,onChange:()=>{renderPotionInventory();updateStats();}});
window.QuestsSystem.mount(document.getElementById('questModal'));
window.QuestsSystem.configure({clock:()=>state.weather.gameSeconds,snapshot:()=>({rolls:state.totalRolls,bestRoom:window.TimeTrialSystem.bestRoom}),canAct:canEvolveNow,isImporting:()=>isImportingSave,reward:applyQuestBoardReward,onChange:()=>{updateStats();renderClockAndWeather(true);refreshAchievements();}});
window.BackgroundActivitySystem.configure({ onResume: resumeGameRuntime, onFreeze: () => { if (!isImportingSave && !gameInputLocked()) { syncGameClockToNow(); saveState(); } } });
window.BattleWeatherHud.configure({snapshot:()=>{const sandbox=window.SandboxSystem?.weatherSnapshot;if(sandbox)return sandbox;return {active:isBattleMatchActive()||Boolean(window.InfinitySystem?.battle&&!window.InfinitySystem.battle.finished),seconds:state.weather.gameSeconds,weathers:getActiveWeatherEntries().map(entry=>{const def=WEATHER_BY_ID[entry.weatherId];return {...entry,id:def.id,name:def.name,icon:def.icon,color:def.color,description:window.WeatherSystem.describe(def)};})};}});
window.RaidSystem?.configure({ grantSecret: grantRaidSecret, rollMutations });
window.BossEventSystem.configure({ rollMutations, grantCard:grantBossEventCard });
window.PenaltyStatsSystem.configure({canAct:canPlayPenalty,onChange:()=>{refreshAchievements();window.PenaltyView?.refresh();}});
window.PenaltyView.configure({canOpen:canPlayPenalty,onExit:()=>{if(penaltyReturnToArena){penaltyReturnToArena=false;openModal('battleModal');}refreshAchievements();}});

window.RiftSystem.configure({getBattle:()=>battleState,rollMutations,grantCard:grantRiftCard,canAct:canEvolveNow,onChange:()=>{updateStats();renderPotionInventory();window.RiftSystem.renderControls(isRiftBattle());}});
window.TimeTrialSystem?.configure({clock:()=>state.weather.gameSeconds,canSkip:()=>getBattleMode()==='time-trial'&&canEvolveNow(),onSkip:event=>window.QuestsSystem.recordTrialSkip(event), resolveCompanions: (battle,advanceEnemy) => window.PassiveSystem.resolveTrialCompanions(battle,advanceEnemy), getLevelInfo: getCardLevelInfo, grantExperience: grantTimeTrialExperience, onTimingChange:(battle,oldMs,newMs)=>{if(battleState!==battle||!battle.isBattling||battle.finished)return;const fraction=Math.max(0,Math.min(1,((battle.nextTurnAt||Date.now()+oldMs)-Date.now())/oldMs));scheduleNextBattleTurn(fraction*newMs);}, onTimeout: (battle, won) => { if (!isImportingSave && battleState === battle && !battle.finished) finishTimeTrialBattle(won, 'time-limit'); } });
window.QuestSystem.configure({ weatherIds:()=>getActiveWeatherDefinitions().map(w=>w.id), canAccept: canEvolveNow, grantCard: id => { const card = getCardById(id); return Boolean(card?.questOnly && applyAchievementReward({ id: card.unlockRequirement, reward: {cardId: id} })); } });
window.SpookySystem.configure({canAct:canEvolveNow,grantCards:grantSpookyCards,rollMutations,hasJudgement:()=>window.AchievementSystem.isUnlocked('tower_floor_100_heavenly')||state.achievementRewardReceipts?.tower_floor_100_heavenly===true,onChange:queueSpookyUi,onCapsule:showSpookyCapsule});
window.AchievementSystem?.configure({ cards: ALL_CARDS, towerTypes: window.TowerSystem?.weatherList(WEATHERS) || [], getSnapshot: getAchievementSnapshot, applyReward: applyAchievementReward });
refreshAchievements();
recoverElapsedRealTime();
pruneExpiredWeathers();
renderClockAndWeather(true);
window.PotionHudSystem?.render();
updateStats();
renderAvailableCards();
renderCollection();
renderUpgradeShop();
renderCooldownUI(Date.now());
startGlobalLoop();

// Registry-driven filters include future categories without duplicated HTML options.
window.CategorySystem.mount(els.battleCategoryFilter);
els.battleCategoryFilter?.addEventListener("change",populateBattleFighterSelect);


// Halloween adapters: state, reward math and run choices remain in spooky.js.
function grantSpookyCards(cards,receipt,kind){
  if(isSimulationActive()||typeof receipt!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(receipt))return false;
  if(state.spookyRewardReceipt===receipt)return true;
  const plans=cards.map(drop=>{const card=getCardById(drop.cardId);if(!card)throw Error('Unknown Spooky card');const ids=normalizeCardMutations(drop.mutationIds);return {card,ids,key:canonicalVariantKey(card.id,ids)};});
  const oldReceipt=state.spookyRewardReceipt,before=plans.map(({card,key})=>({id:card.id,key,unlocked:state.unlocked[card.id],mutations:state.mutations[key],inventory:state.inventory[key],progress:state.cardProgress?.[card.id]?{...state.cardProgress[card.id]}:undefined}));
  try{
    for(const {card,ids,key}of plans){
      if(kind==='capsule'&&window.RollPerformanceSystem.hasCard(state,card.id)&&Number(state.cardProgress?.[card.id]?.level||1)<CARD_LEVEL_MAX)grantCardExperience(card.id,Math.max(1,Math.floor(getCardLevelInfo(card.id).required*.10)));
      state.unlocked[card.id]=getUnlockedCountById(card.id)+1;state.mutations[key]=Math.max(0,Number(state.mutations[key])||0)+1;
      state.inventory[key]={id:card.id,cardId:card.id,mutationIds:ids,mutation:ids.join('+'),count:Math.max(0,Number(state.inventory[key]?.count)||0)+1};ensureCardProgress(card.id);
    }
    state.spookyRewardReceipt=receipt;if(!saveState(true))throw Error('Không thể lưu thẻ Spooky.');for(const {card,key}of plans)window.RollPerformanceSystem.acquired(state,card.id,key);return true;
  }catch(error){for(const previous of before)for(const [store,key,value]of [[state.unlocked,previous.id,previous.unlocked],[state.mutations,previous.key,previous.mutations],[state.inventory,previous.key,previous.inventory],[state.cardProgress,previous.id,previous.progress]]){if(value===undefined)delete store[key];else store[key]=value;}state.spookyRewardReceipt=oldReceipt;window.RollPerformanceSystem.invalidateOwnership();console.warn(error.message);return false;}
}
var spookyUiKinds;
function queueSpookyUi(kind='wave'){spookyUiKinds ||= new Set();spookyUiKinds.add(kind);window.RollPerformanceSystem.schedule(flushSpookyUi);}
function flushSpookyUi(){
  const ownership=spookyUiKinds.has('capsule')||spookyUiKinds.has('wave');spookyUiKinds.clear();
  if(ownership){refreshAchievements();updateStats();renderCollection();}
  renderPotionInventory();renderSpookyControls();
  if(!document.getElementById('spookyShopModal')?.classList.contains('hidden'))renderSpookyShop();
}

function renderSpookyControls(){
  const system=window.SpookySystem;if(!system)return;const active=isSpookyBattle(),open=system.isOpen();
  els.battleModal?.classList.toggle('spooky-hunt-mode',active);
  const button=document.getElementById('spookyModeButton');if(button){button.disabled=false;button.title=open?'October event is open':'View dashboard and shop; battles open October 1–31, Asia/Bangkok';}
  setViewText('spookyModeHint',open?'OPEN • 6vs3 • 50 waves':'CLOSED • Dashboard / Shop');
  document.getElementById('spookyControls')?.classList.toggle('hidden',!active);
  document.getElementById('spookyInfoBattleButton')?.classList.toggle('hidden',!active||!isBattleMatchActive());document.getElementById('spookyLiveCoins')?.classList.toggle('hidden',!active||!isBattleMatchActive());
  document.getElementById('spookySpeedUpControl')?.classList.toggle('hidden',!active);
  if(active)window.SettingsSystem.render();
  if(!active)return;if(open&&!battleState?.isBattling)system.syncSeason();const info=system.snapshot(),range=system.coinRange(info.wave),kills=system.coinRange(info.wave,true);
  setViewText('spookyAvailability',open?'OPEN • October event':'CLOSED • October 1–31 only');setViewText('spookyWaveDisplay',`Wave ${info.wave} / 50 • ${info.runs} full clears`);setViewText('spookyBalance',`${info.coins.toLocaleString('en-US')} Spooky Coins`);setViewText('spookyLiveCoins',`🎃 ${info.coins.toLocaleString('en-US')}`);
  setViewText('spookyRewardPreview',`Coin multiplier x${(system.coinMultiplier()*system.seasonalMultiplier()).toFixed(3)}${system.isHalloween()?' • OCT 31: x2 Coins / x2 Wave 50 drops':''} • Special card and item drops on Wave 50 only.`);
  document.getElementById('spookyChooseButton')?.classList.toggle('hidden',!system.needsChoice()||battleState?.isBattling===true);
  if(!isBattleMatchActive()&&els.battleStartButton)els.battleStartButton.disabled=!isBattleSetupValid()||!system.canEnter();
  if(battleState?.finished){const can=canReplayBattleTeam();els.battleAutoAgainButton.disabled=!can;els.battleAutoAgainButton.textContent=can?`Continue manually · Wave ${info.wave}`:'Spooky Hunt unavailable';}
  renderAutoContinueBattleToggle();
}
function showSpookyChoices(){
  if(!window.SpookySystem.isOpen()||isBattleMatchActive())return;
  window.SpookySystem.renderChoices(document.getElementById('spookyChoiceGrid'),()=>{closeModal('spookyChoiceModal');renderSpookyControls();});
  if(window.SpookySystem.snapshot().pendingChoice){setViewText('spookyChoiceTitle',`Wave ${window.SpookySystem.snapshot().wave} · Choose 1 Run Modifier`);openModal('spookyChoiceModal');}
}
function renderSpookyShop(){
  const system=window.SpookySystem,info=system.snapshot();setViewText('spookyShopBalance',`${info.coins.toLocaleString('en-US')} Spooky Coins • Open purchased Capsules in Storage → Items. Shop remains available after the arena season.`);
  system.renderShop(document.getElementById('spookyShopGrid'));
}
function showSpookyCapsule(result){
  window.StorageSystem.showCapsuleResult(result);
}
function finishSpookyBattle(won){
  if(!battleState?.spooky||battleState.finished)return;
  if(won&&window.PassiveSystem.checkBattleWinner(battleState)!=='player')return;
  let summary;try{summary=window.SpookySystem.finish(battleState,won);}catch(error){summary={won:false,wave:battleState.spooky.wave,coins:0,killCoins:battleState.spooky.killCoins,items:[],cards:[],error:error.message};}
  if(!summary)return;
  if(!summary.error){battleState.questResultWon=summary.won;recordQuestBattleCompletion(battleState);}
  clearAutoContinueBattleTimer();clearBattleTurnTimer();clearBattleAnimationTimers();battleState.finished=true;battleState.isBattling=false;battleState.outcome=summary.won?'victory':'defeat';
  rememberBattleLoot(battleState,'currency','spooky_coins',(summary.coins||0)+(summary.killCoins||0));
  for(const row of summary.items||[])rememberBattleLoot(battleState,'item',row.id,row.quantity);
  for(const row of summary.cards||[])rememberLootCard(battleState,row);
  renderBattleLoot(battleState);
  const drops=[...(summary.items||[]).map(row=>`${window.InventorySystem.getItem(row.id)?.name||row.id} +${row.quantity}`),...(summary.cards||[]).map(row=>getCardById(row.cardId)?.name||row.cardId)];
  setViewText('spookySummary',`Wave ${summary.wave} ${summary.won?'cleared':'ended'}\nWave Coins: +${summary.coins} • Kill Coins: +${summary.killCoins||0}\n${drops.length?'Drops: '+drops.join(' • ')+'\n':''}${summary.completedRun?'50-wave run complete! Buffs cleared; next run starts at Wave 1.':summary.won?'Next: Wave '+summary.nextWave:'Run reset to Wave 1; buffs cleared.'}\nNo VNĐ • No EXP • Auto Continue OFF${summary.error?'\n'+summary.error:''}`);
  document.getElementById('spookySummary')?.classList.remove('hidden');
  els.battleResultTitle.textContent=summary.won?'🎃 SPOOKY WAVE CLEARED':'🎃 SPOOKY RUN ENDED';els.battleResultText.textContent=summary.error||'Continue manually when ready. Your collection is preserved.';els.battleResultPower.textContent=getBattleModeLabel();
  for(const [id,label]of Object.entries({battleResultBaseLabel:'Wave Coins',battleResultTimeLabel:'Kill Coins',battleResultLevelLabel:'Wave'}))setViewText(id,label);
  els.battleResultBaseValue.textContent=String(summary.coins);els.battleResultTimeBonus.textContent='+'+(summary.killCoins||0);els.battleResultLevelDiff.textContent=summary.wave+' / 50';els.battleResultCash.textContent='0 VNĐ';els.battleResultExp.textContent='0 EXP';els.battleResultDropRate.textContent='EVENT ONLY';els.battleResultLossStatus.textContent='NONE';
  refreshAchievements();updateStats();renderCollection();renderPotionInventory();els.battleArena.classList.add('hidden');setBattleModalLock(false);els.battleVictory.classList.remove('hidden','battle-result--neutral','battle-result--victory','battle-result--defeat');els.battleVictory.classList.add(summary.won?'battle-result--victory':'battle-result--defeat');els.battleVictory.setAttribute('aria-hidden','false');renderSpookyControls();
}
document.getElementById('spookyShopOpenButton')?.addEventListener('click',()=>openModal('spookyShopModal'));
for(const id of ['spookyInfoSetupButton','spookyInfoBattleButton'])document.getElementById(id)?.addEventListener('click',()=>openModal('spookyInfoModal'));
document.getElementById('spookyChooseButton')?.addEventListener('click',showSpookyChoices);


// Online modules receive narrow read/serialize/lifecycle adapters only.
async function applyCloudProgress(payload,options={}){
  if(options.manual!==true)throw Error('Cloud progress is loaded only through the optional Load Cloud Save action.');
  if(isBattleMatchActive()||isSimulationActive()||window.InfinitySystem?.active||window.PortalsSystem?.active||isImportingSave)throw Error('Finish the current activity before loading a Cloud copy.');
  if(options.canApply&&options.canApply()!==true)throw Error('Local progress changed before Cloud restore.');
  const imported=parseCloudSaveBundle(await decodeCloudSaveText(payload));
  const gameKeys=getGameSaveKeys(),boostWall=Date.now(),records=Object.fromEntries(gameKeys.map(key=>[key,Object.hasOwn(imported,key)?JSON.stringify(window.BoostClockSystem.translate(key,JSON.parse(imported[key]),false,boostWall)):null]));
  if(options.canApply&&options.canApply()!==true)throw Error('Local progress changed before Cloud restore.');
  const keys=[...gameKeys,window.CloudSaveSystem.META_KEY],previous=Object.fromEntries(keys.map(key=>[key,LocalSave.read(key)])),previousAutoRoll=isAutoRolling;
  isImportingSave=true;isAutoRolling=false;clearCooldownExpiryTimer();clearAutoContinueBattleTimer();clearBattleTurnTimer();
  try{
    LocalSave.write(window.CloudSaveSystem.RESTORE_KEY,{version:1,previous});
    LocalSave.restore(records);
    if(options.meta)localStorage.setItem(window.CloudSaveSystem.META_KEY,JSON.stringify(options.meta));
    localStorage.removeItem(window.CloudSaveSystem.RESTORE_KEY);
  }catch(error){
    let restored=true;try{LocalSave.restore(previous);}catch(_){restored=false;}
    if(restored)localStorage.removeItem(window.CloudSaveSystem.RESTORE_KEY);
    isImportingSave=!restored;if(restored){isAutoRolling=previousAutoRoll;if(els.autoRollToggle)els.autoRollToggle.checked=previousAutoRoll;}else window.CloudSaveSystem.blockForRecovery('Storage unavailable. Reload to recover the interrupted manual restore.');
    throw Error(restored?'Cloud restore failed; local progress was recovered.':'Storage unavailable. Reload to recover the interrupted manual restore.');
  }
  // This reload belongs only to the player's explicit Load Cloud Save action.
  if(globalTickTimer!==null){clearInterval(globalTickTimer);globalTickTimer=null;}window.TimeTrialSystem.detach();window.location.reload();
}

function cloudProgressSummary(){
  let strongestPower=0,strongestCardLevel=0;
  for(const card of ALL_CARDS){if(!isCardOwned(card.id))continue;for(const variant of getVariantEntries(card.id)){
    const stats=getDisplayCard(card,variant.mutations),power=Math.min(Number.MAX_SAFE_INTEGER,Math.floor(stats.hp+stats.atk*2));
    if(power>strongestPower||power===strongestPower&&stats.level>strongestCardLevel){strongestPower=power;strongestCardLevel=stats.level;}
  }}
  return{totalRolls:Math.min(Number.MAX_SAFE_INTEGER,state.totalRolls||0),strongestPower,strongestCardLevel,timeTrialRoom:window.TimeTrialSystem.bestRoom||0,uniqueCards:getUniqueCount()};
}
window.CloudSaveSystem.configure({
  open:openModal,storageKeys:getGameSaveKeys,summary:cloudProgressSummary,
  canRestore:()=>!window.ChristmasView?.inGame&&!window.WinterCapsule?.active&&!isAutoRolling&&!window.PenaltyView?.active&&!isBattleMatchActive()&&!isSimulationActive()&&!window.PortalsSystem?.active&&!window.InfinitySystem?.active&&!isImportingSave,
  canSnapshot:()=>!window.PortalsSystem.blocked&&!window.ShopBulkSystem.blocked&&!window.InfinitySystem.blocked&&!isSimulationActive()&&!isImportingSave&&!window.ExpFoodSystem.blocked&&!window.EquipmentSystem.blocked&&window.EvolutionSystem.flush(),
  mainKey:STORAGE_KEY,
  capture:()=>({bundle:buildCloudSaveBundle(),summary:cloudProgressSummary()}),
  encode:async bundle=>window.CloudSaveCodec.pack(await encryptGameSave(window.OnlineUtils.stable(bundle))),
  decode:async payload=>JSON.parse(await decodeCloudSaveText(payload)),
  validate:async payload=>parseCloudSaveBundle(await decodeCloudSaveText(payload)),apply:applyCloudProgress
});
window.LeaderboardSystem.configure({open:openModal});
window.PvPSystem.configure({
  canEnter:()=>!isBattleMatchActive()&&!isImportingSave&&!gameInputLocked(),
  ownedCards:()=>ALL_CARDS.filter(card=>isCardOwned(card.id)),
  loadTeam:size=>savedArenaTeam('online-pvp:'+size,size,slot=>isCardOwned(slot.cardId)?slot:null).map(slot=>slot?.cardId||null),
  saveTeam:(team,size)=>rememberArenaTeam('online-pvp:'+size,team.map(id=>id?{cardId:id,variantKey:id}:null),size),
  displayName:()=>window.CloudSaveSystem.publicName||'Player',
  open:openModal,close:id=>{document.getElementById(id)?.classList.add('hidden');},
  onEnter:()=>{clearAutoContinueBattleTimer();clearCooldownExpiryTimer();els.battleModal?.classList.add('hidden');},
  onExit:()=>{els.battleModal?.classList.remove('hidden');document.body.classList.add('modal-open');resumeGameRuntime();if(isAutoRolling&&!isCooldownActive)attemptAutoRoll();}
});

// Infinity retains its continuous battle state and shares the Arena renderer.
window.ShopBulkSystem.configure({canAct:()=>!isImportingSave&&!isSimulationActive()&&!window.InfinitySystem.active&&!window.EquipmentSystem.blocked&&!window.ExpFoodSystem.blocked});
window.InfinityViewSystem.configure({
  render:renderBattleStats, log:appendBattleLog, float:showBattleFloatingText,
  attack:animateBattleAttack, promote:animateBattlePromotion, lock:setBattleModalLock,
  clear:()=>{window.RollPerformanceSystem.cancel(paintBattleStats);window.RollPerformanceSystem.cancel(paintBattleLog);pendingBattleLogs=[];clearBattleAnimationTimers();for(const node of [els.battlePlayerFloatingText,els.battleEnemyFloatingText])node?.replaceChildren();for(const node of [els.battlePlayerCard,els.battleEnemyCard])node?.classList.remove('battle-lunge-player','battle-lunge-enemy','battle-hit','battle-promote');}
});
window.InfinitySystem.configure({
  decorate:(node,mutations)=>applyMutationStyleTokens(node,mutations),
  loadTeam:category=>window.ArenaLoadouts.slots(state.arenaTeams?.['infinity:'+category],4),
  saveTeam:(category,team)=>rememberArenaTeam('infinity:'+category,team,4),
  canEnter:()=>!isBattleMatchActive()&&!isImportingSave&&!gameInputLocked()&&!window.EquipmentSystem.blocked&&!window.ExpFoodSystem.blocked,
  cards:()=>ALL_CARDS.filter(card=>isCardOwned(card.id)),
  variants:id=>getVariantEntries(id).filter(v=>v.count>0),
  describe:(card,variant,copy=0)=>({...window.RelicSystem.preview(card,getDisplayCard(card,variant.mutations),variant.key,copy),level:getCardLevelInfo(card.id).level}),
  units:slots=>window.ArtifactSystem.attachTeam(slots.map(slot=>{const card=getCardById(slot.cardId),variant=getVariantEntries(card.id).find(v=>v.key===slot.variantKey);if(!variant)throw Error('Owned card variant unavailable.');const display=getDisplayCard(card,variant.mutations);return{card:JSON.parse(JSON.stringify(card)),progressCardId:card.id,statPotential:display.statPotential,display:{...display},mutations:[...variant.mutations],variantKey:variant.key,cardInstance:{cardId:card.id,variantKey:variant.key,copy:slot.copy||0},level:getCardLevelInfo(card.id).level,hp:display.hp,maxHp:display.hp,atk:display.atk,defeated:false};})),
  open:openModal,
  onEnter:()=>{clearAutoContinueBattleTimer();clearCooldownExpiryTimer();els.battleModal?.classList.add('hidden');},
  onExit:()=>{els.battleModal?.classList.remove('hidden');document.body.classList.add('modal-open');window.BattleWeatherHud?.render();window.CloudSaveSystem.afterActivity();resumeGameRuntime();if(isAutoRolling&&!isCooldownActive)attemptAutoRoll();},
  isWeatherActive,addWeather:addCombatWeather,
  prepare:battle=>{window.ChristmasEvent.startCombat(battle);battle.questContext=window.QuestSystem.battleContext(battle,getActiveWeatherDefinitions().map(w=>w.id));},
  onUnitDefeated:recordQuestEnemyDefeat,onTakedown:recordStatTakedown,
  onReward:()=>{saveState();updateStats();},
  onEnd:battle=>{if(battle.playerTeam.some(u=>u.hp>0&&!u.defeated))return;battle.questResultWon=false;battle.outcome='defeat';recordQuestBattleCompletion(battle);saveState();}
});

window.GameStartup.ready(()=>{resumeGameRuntime();window.InfinitySystem.presentReward();void window.InfinitySystem.report();});


// Portal adapters: progression, visual selection and shared Arena rendering remain modular.
function preparePortalCard(cardId,mutationIds){
  const card=getCardById(cardId);if(!card?.portalOnly)throw Error('Unknown Portal-exclusive reward.');
  if(!saveState(true))throw Error('Unable to save current progress.');
  const original=state;try{
    state=normalizeState(JSON.parse(LocalSave.read(STORAGE_KEY)));syncOwnershipRecords();const ids=normalizeCardMutations(mutationIds),key=canonicalVariantKey(cardId,ids);
    state.unlocked[cardId]=getUnlockedCountById(cardId)+1;state.mutations[key]=(Number(state.mutations[key])||0)+1;
    state.inventory[key]={id:cardId,cardId,mutationIds:ids,mutation:ids.join('+'),count:(Number(state.inventory[key]?.count)||0)+1};ensureCardProgress(cardId);return JSON.stringify(compactAccount(state));
  }finally{state=original;window.RollPerformanceSystem.invalidateOwnership();}
}
window.PortalCombatView.configure({render:renderBattleStats,log:appendBattleLog,float:showBattleFloatingText,attack:animateBattleAttack,promote:animateBattlePromotion,lock:setBattleModalLock,
 clear:()=>{window.RollPerformanceSystem.cancel(paintBattleStats);window.RollPerformanceSystem.cancel(paintBattleLog);pendingBattleLogs=[];clearBattleAnimationTimers();for(const node of [els.battlePlayerFloatingText,els.battleEnemyFloatingText])node?.replaceChildren();for(const node of [els.battlePlayerCard,els.battleEnemyCard])node?.classList.remove('battle-lunge-player','battle-lunge-enemy','battle-hit','battle-promote');}});
window.PortalsSystem.configure({
 canEnter:()=>!isBattleMatchActive()&&!gameInputLocked()&&!isImportingSave&&!window.ExpFoodSystem.blocked&&!window.EquipmentSystem.blocked,
 cards:()=>ALL_CARDS.filter(card=>isCardOwned(card.id)),variants:id=>getVariantEntries(id).filter(v=>v.count>0),
 describe:(card,variant,copy=0)=>({...window.RelicSystem.preview(card,getDisplayCard(card,variant.mutations),variant.key,copy),level:getCardLevelInfo(card.id).level}),
 displayName:()=>window.CloudSaveSystem.publicName||'Player',weather:()=>getActiveWeatherDefinitions().map(w=>w.name),rollMutations,prepareCard:preparePortalCard,
 open:openModal,notify:message=>window.ShopBulkSystem.notify(message),
 selection:()=>getBattleSetupTeam(),selector:renderPortalStandardSelector,
 onEnter:()=>{clearAutoContinueBattleTimer();clearCooldownExpiryTimer();clearBattleTurnTimer();document.getElementById('inventoryModal')?.classList.add('hidden');saveState();},
 onExit:()=>{releasePortalStandardSelector();document.getElementById('battleModal')?.classList.add('hidden');document.getElementById('inventoryModal')?.classList.remove('hidden');document.body.classList.add('modal-open');window.BattleWeatherHud.render();renderPotionInventory();updateStats();refreshAchievements();window.CloudSaveSystem.afterActivity();resumeGameRuntime();if(isAutoRolling&&!isCooldownActive)attemptAutoRoll();},
 onReward:()=>{state=loadState();window.RollPerformanceSystem.invalidateOwnership();window.CloudSaveSystem.markDirty();}
});

let portalSelectorHome=null,portalSavedBattle=null,portalSelectorHidden=[];
function renderPortalStandardSelector(size,reset,locked){
 const portal=window.PortalsSystem.selected;if(portal)window.PortalRules.renderIcon(document.getElementById('portalInspectorImage'),portal);
 const node=els.battleSetup,root=document.getElementById('portalStandardSelector');if(!node||!root||size<1)return;
 if(!portalSelectorHome){portalSelectorHome={parent:node.parentNode,next:node.nextSibling};portalSavedBattle=battleState;battleState={mode:'4v4',setup:{team:[],activeIndex:0},finished:true};arenaDeckKey='';root.append(node);
 for(const id of ['battleModePicker','teamLoadouts']){const n=document.getElementById(id);if(n){portalSelectorHidden.push([n,n.classList.contains('hidden')]);n.classList.add('hidden');}}}
 const old=battleState.setup?.team||[];if(reset||old.length!==size)battleState.setup={team:Array.from({length:size},(_,i)=>reset?null:old[i]||null),activeIndex:0};
 node.classList.remove('hidden');renderBattleSelection();populateBattleFighterSelect();
 for(const id of ['battleTeamSlots','battleFighterGrid','battleVariantGrid']){const n=document.getElementById(id);if(n){n.style.pointerEvents=locked?'none':'';n.inert=Boolean(locked);}}
 els.battleStartButton.textContent=window.PortalParty?.active?'Lock In / Ready':'Start Portal · '+window.PortalRules.turnMs()/1000+'s turns';els.battleStartButton.disabled=Boolean(locked)||!isBattleSetupValid();
 document.getElementById('teamLoadouts')?.classList.add('hidden');
}
function releasePortalStandardSelector(){if(!portalSelectorHome)return;const n=els.battleSetup;portalSelectorHome.parent.insertBefore(n,portalSelectorHome.next);for(const [node,hidden]of portalSelectorHidden)node.classList.toggle('hidden',hidden);portalSelectorHidden=[];for(const id of ['battleTeamSlots','battleFighterGrid','battleVariantGrid']){const node=document.getElementById(id);if(node){node.style.pointerEvents='';node.inert=false;}}battleState=portalSavedBattle;arenaDeckKey='';portalSelectorHome=null;portalSavedBattle=null;}

window.CardDetailsSystem.configure({
 owned:isCardOwned,canAct:canEvolveNow,
 selectVariant:key=>{if(previewSelection){previewSelection.variantKey=key;renderPreview();}},
 toggleLock:id=>{state.cardLocks ||= {};if(isCardLocked(id))delete state.cardLocks[id];else state.cardLocks[id]=true;saveState();renderPreview();},
 notify:message=>window.ShopBulkSystem.notify(message)
});

window.IndexFilterSystem.configure({onApply:()=>{collectionNeedsRefresh=false;renderCollection();}});

// Auto Chess owns its lobby/Gold/units and only commits a completed placement reward.
let chessReturnsToArena=false;
function openAutoChess(){
  if(window.AutoChessView.active||window.PenaltyView?.active||!canPlayPenalty())return;
  chessReturnsToArena=!!els.battleModal&&!els.battleModal.classList.contains('hidden');
  saveGame();
  if(window.AutoChessView.open({requestLandscape:true}))els.battleModal?.classList.add('hidden');
}
document.getElementById('autochessOpenButton')?.addEventListener('click',openAutoChess);
document.getElementById('hubChessButton')?.addEventListener('click',openAutoChess);
document.getElementById('hubSummonButton')?.addEventListener('click',()=>{if(els.rollButton?.disabled)els.autoRollToggle?.focus();else els.rollButton?.focus();});
document.getElementById('hubNormalButton')?.addEventListener('click',()=>{
  if(gameInputLocked()||isBattleMatchActive())return;
  openBattleModal();els.battleModePicker?.querySelector('[data-battle-mode="4v4"]')?.focus();
});
document.getElementById('hubTrialButton')?.addEventListener('click',()=>{
  if(gameInputLocked()||isBattleMatchActive())return;
  openBattleModal();
  if(!els.battleModal?.classList.contains('hidden'))document.getElementById('timeTrialOpenButton')?.click();
});
// Use the normal entry points so archive links never start a fight or consume an item.
function canOpenUpdateLogs(){
  return !gameInputLocked()&&!isBattleMatchActive()&&!isImportingSave&&!saveTransferBusy;
}
function jumpFromUpdateLogs(destination){
  if(!canOpenUpdateLogs())return false;
  const el=id=>document.getElementById(id);
  const click=id=>{const button=el(id);if(!button||button.disabled)return false;button.click();return true;};
  const show=id=>{openModal(id);const node=el(id);if(!node||node.classList.contains('hidden'))return false;node.querySelector('.modal-close')?.focus();return true;};
  const buttons={winter:'hubChristmasButton',craft:'craftingOpenButton',quests:'questOpenButton',index:'collectionButton',autochess:'hubChessButton',ball:'hubBallButton',sailing:'hubSailingButton',summon:'hubSummonButton'};
  if(Object.hasOwn(buttons,destination))return click(buttons[destination]);
  if(destination==='winter-shop')return window.ChristmasView.openShop();
  if(destination==='achievements')return show('achievementModal');
  if(destination==='inventory')return show('inventoryModal');
  if(destination==='hextech')return window.HextechSystem.open();
  if(destination==='penalty'){openPenalty();return Boolean(window.PenaltyView.active);}
  if(destination==='elements'){show('battleModal');return click('elementChartOpenButton');}
  if(['pvp','infinity','sandbox'].includes(destination)){
    if(!show('battleModal'))return false;
    return click({pvp:'pvpOpenButton',infinity:'infinityOpenButton',sandbox:'sandboxOpenButton'}[destination]);
  }
  if(Object.hasOwn(window.PortalRules.TYPES,destination)){
    const portal=window.InventorySystem.list().find(item=>item.type==='portal'&&item.quantity>0&&window.PortalRules.typeOf(item)===destination&&window.PortalsSystem.get(item.id));
    if(portal&&window.PortalsSystem.open(portal.id))return true;
    if(!show('inventoryModal'))return false;
    const search=el('inventorySearch');
    search.value=window.PortalRules.TYPES[destination].name;search.dataset.archivePortal=search.value;
    document.querySelector('#inventoryModal [data-storage-tab="portals"]')?.click();
    search.focus();
    return true;
  }
  const raid=Object.hasOwn(window.RaidSystem.TYPES,destination),rift=Object.hasOwn(window.RiftSystem.TYPES,destination);
  const battleModes={arena:'4v4',tower:'tower',trial:'time-trial',exp:'exp-time-trial',material:'material-time-trial',boss:'boss-event',spooky:'spooky-hunt'};
  const mode=raid?'raid':rift?'rift':Object.hasOwn(battleModes,destination)?battleModes[destination]:null;
  if(!mode||!show('battleModal'))return false;
  if(raid){el('raidTypeSelect').value=destination;}
  setBattleMode(mode);
  if(rift){
    const preview=el('riftArchivePreview'),data=window.RiftSystem.preview(destination);
    preview.querySelector('[data-rift-archive-title]').textContent=data.name+' · Reward Preview';
    window.RewardPreview.render(preview.querySelector('[data-rift-archive-drops]'),window.RewardPreview.rift(destination),{title:'Archived Rift Drops',note:'Natural rates; Guarantee Shard rates are shown separately.'});
    preview.hidden=false;
    preview.tabIndex=-1;preview.focus();
  }else if(raid)el('raidTypeSelect')?.focus();
  else els.battleModePicker?.querySelector('[data-battle-mode="'+mode+'"]')?.focus();
  return true;
}
window.UpdateLogs?.mount({canOpen:canOpenUpdateLogs,navigate:jumpFromUpdateLogs});
function recommendationContext(){
  // The planner is forbidden in simulations, Portals and other random-roster modes.
  if(window.PortalsSystem?.active||window.InfinitySystem?.active||isSimulationActive())return null;
  const mode=getBattleMode(),type=mode==='raid'?getRaidType():mode==='boss-event'?getBossEventType():mode==='rift'?window.RiftSystem.rotation().type:'';
  const difficulty=mode==='raid'?window.RaidSystem.snapshot(type).difficulty:mode==='boss-event'?window.BossEventSystem.snapshot(type).difficulty:1;
  return {mode,type,difficulty,weather:getActiveWeatherDefinitions().map(w=>w.name),
    aqua:document.querySelector('input[name="aquaBattleMode"]:checked')?.value||'hp',turnMs:getBattleTurnMs()};
}
function canOpenRecommendation(){
  return !isBattleMatchActive()&&!gameInputLocked()&&!isImportingSave&&!saveTransferBusy&&!window.PortalsSystem?.active;
}
function sameRecommendationEncounter(spec){
  const c=recommendationContext();
  return Boolean(c&&spec&&c.mode===spec.mode&&c.type===spec.type&&c.difficulty===spec.difficulty&&window.RecommendTeam.eligible(c.mode,c.type));
}
function recommendationVariant(cardId,mutationIds){
  const wanted=[...mutationIds].sort().join('+');
  return getBattleVariantEntries(cardId).find(entry=>entry.count>0&&entry.mutations.map(m=>m.id).sort().join('+')===wanted)||null;
}
function applyOwnedRecommendation(team,spec,matchRelic){
  if(!canOpenRecommendation()||!sameRecommendationEncounter(spec)||!canEvolveNow()||!battleState?.setup||team.length!==getBattleTeamSize())return {ok:false,message:'Choose this encounter and difficulty in Arena before applying.'};
  const selected=team.map(row=>{
    const card=getCardById(row.cardId),entry=card&&recommendationVariant(card.id,row.mutationIds);
    return entry?{card,row,slot:{cardId:card.id,variantKey:entry.key,copy:0}}:null;
  });
  const ready=selected.filter(Boolean);
  if(!ready.length)return {ok:false,message:'No matching card variants are owned yet.'};
  let equipped=0,missingRelics=0,lowLevels=0;
  for(const item of ready){
    if(getCardLevelInfo(item.card.id).level<item.row.level)lowLevels++;
    if(!item.row.relic)continue;
    const owned=matchRelic(item.card,item.row.relic);
    if(owned&&(owned.metadata.binding?.cardId===item.card.id||window.RelicSystem.bind(owned.id,{cardId:item.card.id})))equipped++;
    else missingRelics++;
  }
  clearAutoContinueBattleTimer();arenaDeckKey=arenaTeamKey();
  battleState.setup={team:selected.map(item=>item?.slot||null),activeIndex:Math.max(0,selected.findIndex(item=>!item))};
  renderBattleSelection();
  return {ok:true,message:`Applied ${ready.length}/${team.length} matching cards · ${equipped} Relics equipped${lowLevels?' · '+lowLevels+' below target level':''}${missingRelics?' · '+missingRelics+' Relics still needed':''}. Review open slots before starting.`};
}
window.RecommendTeamView=window.RecommendTeam?.mount({
  context:recommendationContext,canOpen:canOpenRecommendation,canApply:spec=>canOpenRecommendation()&&sameRecommendationEncounter(spec),
  difficulty:(mode,type)=>mode==='raid'?window.RaidSystem.snapshot(type).difficulty:mode==='boss-event'?window.BossEventSystem.snapshot(type).difficulty:1,
  variant:recommendationVariant,level:id=>getCardLevelInfo(id).level,owned:isCardOwned,apply:applyOwnedRecommendation,
  message:value=>window.ShopBulkSystem.notify(value),
  jump:(where,kind)=>{
    if(where==='index'){
      openModal('collectionModal');
      const card=getCardById(kind);if(card&&els.searchInput){els.searchInput.value=card.name;collectionNeedsRefresh=false;renderCollection();els.searchInput.focus();}
    }
    else if(where==='craft'){
      document.getElementById('craftingOpenButton')?.click();
      const recipe=window.RelicSystem.DEFINITIONS.find(d=>d.kind===kind),search=document.getElementById('craftingSearch');
      if(recipe&&search){search.value=recipe.name;search.dispatchEvent(new Event('input',{bubbles:true}));search.focus();}
    }
  }
});

window.AutoChessRanked.configure({getProfile:()=>state.autochessRank});
window.AutoChessProfile.configure({get:()=>state.autochess_profile_stats,rank:()=>state.autochessRank,commit:profile=>{
 const previous=state.autochess_profile_stats;state.autochess_profile_stats=profile;
 if(!saveGame(AUTO_CHESS_REWARD_SAVE)){state.autochess_profile_stats=previous;return false;}
 window.AutoChessProfile.refresh();return true;
}});
// Ball Arena uses the real owned variants, bound Relics and standard adaptive matchmaking.
let ballMatchContext=null;
const settledBallMatches=new WeakMap();
function ballCollection(){
  return ALL_CARDS.filter(c=>getOwnedCardCount(c.id)>0).flatMap(card=>getVariantEntries(card.id).filter(v=>v.count>0).map(v=>{
    const display=getDisplayCard(card,v.mutations);
    return {card,variantKey:v.key,mutations:v.mutations,count:v.count,level:display.level,display};
  })).sort((a,b)=>a.card.name.localeCompare(b.card.name)||a.variantKey.localeCompare(b.variantKey));
}
function prepareBallMatch(mode,slots){
  if(!window.BallArena.active||!['1v1','4v4'].includes(mode.id)||slots.length!==mode.teamSize)throw Error('The selected mode is unavailable.');
  const detach=card=>({...card,stats:{...card.stats},category:[...(card.category||[])],passive:{...card.passive}});
  const used=new Set(),playerTeam=slots.map(slot=>{
    const card=getCardById(slot.cardId),variant=card&&getVariantEntries(card.id).find(v=>v.key===slot.variantKey);
    const key=slot.variantKey+'|'+slot.copy;
    if(!variant||!Number.isSafeInteger(slot.copy)||slot.copy<0||slot.copy>=variant.count||used.has(key))throw Error('An owned card copy is no longer available.');
    used.add(key);
    const display=getDisplayCard(card,variant.mutations);
    return {card:detach(card),progressCardId:card.id,statPotential:display.statPotential,mutations:[...variant.mutations],variantKey:variant.key,cardInstance:{...slot},display:{...display},level:display.level,hp:display.hp,maxHp:display.hp,atk:display.atk,defeated:false};
  });
  window.RelicSystem.attachTeam(playerTeam);
  window.ArtifactSystem.attachTeam(playerTeam);
  const enemyTeam=chooseBattleEnemyTeam(playerTeam,mode.id,mode.teamSize).filter(Boolean).map(u=>({...u,card:detach(u.card),display:{...u.display},mutations:[...(u.mutations||[])]}));
  if(enemyTeam.length!==mode.teamSize)throw Error('No opponent is available for this lineup.');
  const average=team=>Math.max(1,team.reduce((n,u)=>n+(u.level||1),0)/team.length);
  const context={mode:mode.id,setup:{team:slots.map(s=>({...s}))},playerTeam,enemyTeam,startedAt:Date.now(),
    initialPlayerLevel:average(playerTeam),initialEnemyLevel:average(enemyTeam),playerPower:calculateBattleTeamPower(playerTeam),enemyPower:calculateBattleTeamPower(enemyTeam),
    rewardBaseValue:enemyTeam.reduce((n,u)=>n+getSalvageValue(u.card,u.mutations||[]),0)};
  context.questContext=window.QuestSystem.battleContext(context,getActiveWeatherDefinitions().map(w=>w.id));
  const receipt=window.OnlineUtils.token(),defeats=[],worthiness={};
  const weatherIds=new Set(getActiveWeatherDefinitions().map(w=>String(w.id).toLowerCase()));
  ballMatchContext={context,receipt,defeats,worthiness};
  return {teamSize:mode.teamSize,playerTeam,enemyTeam,seed:Math.floor(Math.random()*4294967296),
    mimicPools:{player:window.PassiveSystem.ownedMimicPool(),enemy:enemyTeam.map(u=>u.card.id)},
    championChoices:{aqua:document.querySelector('input[name="aquaBattleMode"]:checked')?.value||'hp'},
    isWeatherActive:id=>weatherIds.has(String(id).toLowerCase()),addRandomCommonUncommonWeather:addCombatWeather,
    onDefeat:(victim,source)=>{if(!defeats.some(d=>d.victim===victim))defeats.push({victim,source});},
    onTakedown:(battle,victim,source)=>{const credit=window.StatPotential.creditOriginal(battle,source,victim);if(credit)worthiness[credit.id]=(worthiness[credit.id]||0)+1;}};
}
function settleBallMatch(fight,mode,playedSeconds){
  if(settledBallMatches.has(fight))return settledBallMatches.get(fight);
  const pending=ballMatchContext,out=fight.outcome();
  if(!pending||!fight.done||fight!==window.BallArena.fight||pending.context.mode!==mode.id||!pending.context.playerTeam.every((u,i)=>fight.originalPlayer[i]===u))throw Error('This match is not ready for rewards.');
  const context={...fight.battle,...pending.context,playerTeam:fight.battle.playerTeam,enemyTeam:fight.battle.enemyTeam,rewardOwners:fight.originalPlayer,rewardEnemies:fight.originalEnemy,
    mode:mode.id,sandbox:false,finished:true,isBattling:false,outcome:out.winner==='player'?'victory':out.winner==='enemy'?'defeat':'draw',durationSeconds:fight.time};
  const log=(message,tone)=>fight.writeLog('player',message,tone),gems=out.winner==='player'?Math.floor(Math.random()*6):0,rewards={currency:0,experience:0,gems};
  // The isolated runtime never writes progress during physics. This completion
  // boundary is the only authorised payout; the shared inventory receipt
  // commits the unscaled Gem bonus once, including a zero-Gem roll.
  if(out.winner==='player'&&!window.InventorySystem.transactOnce('ball_arena',pending.receipt,gems?[{id:'gems',quantity:gems}]:[]))throw Error('Unable to save the Gem reward.');
  settledBallMatches.set(fight,rewards);
  ballRewardApplying=true;
  try{
    if(out.winner==='player'){
      const paid=settleArenaVictory(context,fight.engine,log);rewards.currency=paid.reward;rewards.experience=paid.experience;
      log('Bonus Gems +'+gems+' · no drop multiplier.','victory');
    }
    if(out.winner==='player'||out.winner==='enemy'){
      for(const {victim,source} of pending.defeats)recordQuestEnemyDefeat(context,victim,source,log);
      const key=window.RaidSystem.claimShibuyaKey(context,isWeatherActive('malevolent'));
      if(key.quantity)log('Shibuya Raid Key +'+key.quantity+'.','victory');
      recordQuestBattleCompletion(context,log);
    }
    const originalKills=pending.defeats.filter(({victim,source})=>fight.originalEnemy.includes(victim)&&fight.battle.playerTeam.includes(source)).length;
    rewards.candy=window.ChristmasEvent.settleCombat(fight,playedSeconds??fight.time,Math.max(originalKills,fight.originalEnemy.filter(u=>u.defeated).length),{stream:'winter_ball',id:pending.receipt});
    if(!window.InventorySystem.creditWorthiness(pending.worthiness))log('Worthiness could not be saved.','status');
    if(!saveState())throw Error('Account progress could not be saved.');
    updateStats();renderPotionInventory();window.CloudSaveSystem?.markDirty();return rewards;
  }finally{ballRewardApplying=false;}
}
window.BallArena.configure({
  canOpen:()=>canOpenUpdateLogs()&&canPlayPenalty(),
  collection:ballCollection,defaultTeam:id=>state.arenaTeams?.['ball:'+id]||state.arenaTeams?.[id],
  prepare:prepareBallMatch,reward:settleBallMatch,rewardContext:()=>({dropStat:state.dropChance,malevolent:isWeatherActive('malevolent')}),
  onEnter(){clearAutoContinueBattleTimer();clearBattleTurnTimer();clearCooldownExpiryTimer();window.CloudSaveSystem?.holdAutoChess();},
  onExit(){ballMatchContext=null;window.CloudSaveSystem?.releaseAutoChess();resumeGameRuntime();updateStats();}
});
document.getElementById('hubBallButton')?.addEventListener('click',()=>window.BallArena.open());
// Standalone naval voyage. Only its completed placement reward enters account inventory.
window.SailingSea.configure({
 canOpen:()=>canOpenUpdateLogs()&&canPlayPenalty(),
 name:()=> 'You',
 onEnter(){clearAutoContinueBattleTimer();clearBattleTurnTimer();clearCooldownExpiryTimer();},
 onExit(){resumeGameRuntime();updateStats();}
});
document.getElementById('hubSailingButton')?.addEventListener('click',()=>window.SailingSea.open());
function prepareGodValleyCards(plan){
  if(state.godValleyReceipt===plan.id)return {record:compactAccount(state),apply(){}};
  const openingPack=Boolean(window.GodValleyRewards.pack(plan.source)),events=[],finishXp=new Set(),unlockAudio=[];
  const draft={...state,unlocked:{...state.unlocked},mutations:{...state.mutations},inventory:{...state.inventory},cardProgress:structuredClone(state.cardProgress)};
  if(openingPack&&draft.totalRolls>Number.MAX_SAFE_INTEGER-plan.rows.length)return null;
    for(const row of plan.rows){
      if(openingPack)draft.totalRolls++;
      if(row.kind==='card'){
        const card=getCardById(row.id),mutations=normalizeMutationObjects(row.mutationIds);
        const result=acquireRolledCard(draft,card,mutations);
        if(result.levelResult.level>=CARD_LEVEL_MAX)finishXp.add(card.id);
        if(result.firstCardUnlock)unlockAudio.push(card);
      }else if(row.kind==='miss')draft.lastResultId=null;
      if(openingPack)events.push({id:String(draft.totalRolls),startedAt:plan.startedAt,weatherIds:plan.weatherIds,cardId:row.kind==='card'?row.id:null,mutationIds:row.mutationIds||[]});
    }
  draft.godValleyReceipt=plan.id;
  return {record:compactAccount(draft),apply(){
    state=draft;window.RollPerformanceSystem.invalidateOwnership();
    // Derived quests and visuals are outside the atomic reward delivery.
    for(const id of finishXp)window.TimeTrialSystem?.clearXpCarry(id);
    for(const event of events)window.QuestSystem.record('roll',event);
    if(unlockAudio.length)window.DropAudioSystem?.revealRoll(unlockAudio.sort((a,b)=>b.chance-a.chance)[0],true);
  }};
}
function refreshGodValley(){
  if(window.ChristmasView?.active||window.WinterCapsule?.active)window.ChristmasView.changed();
  collectionNeedsRefresh=true;refreshAchievements(false);renderCollection();
  renderAvailableCards();renderPotionInventory();updateStats();if(previewSelection)renderPreview();
}
window.ArtifactSystem.configure({owned:isCardOwned,canAct:canEvolveNow,onChange:()=>{renderPotionInventory();if(previewSelection)renderPreview();}});
window.GodValleyRewards.configure({
  canOpen:()=>canEvolveNow()&&!window.SailingSea?.active&&!window.BallArena?.active&&!window.InstantPack?.active&&!window.HextechSystem?.active,
  prepare:()=>{syncGameClockToNow();return window.EvolutionSystem.flush();},roll:drawCardFromPool,
  mutations:()=>rollMutations().map(m=>m.id),weather:()=>getActiveWeatherDefinitions().map(w=>w.id),
  prepareCards:prepareGodValleyCards,changed:refreshGodValley
});
window.InstantPack.configure({changed:renderPotionInventory});
window.ChristmasEvent.configure({
  canCredit:()=>!isImportingSave&&!saveTransferBusy&&!isSimulationActive(),
  canSpend:()=>canEvolveNow()&&!window.ChristmasView.inGame&&!window.SailingSea.active&&!window.AutoChessView.active&&!window.BallArena.active&&!window.WinterCapsule.active,
  receipts:()=>state.achievementRewardReceipts,changed:()=>window.ChristmasView.changed()
});
window.ChristmasView.configure({
  canOpen:()=>canOpenUpdateLogs()&&canPlayPenalty(),
  canStart:()=>canEvolveNow(),
  canOpenChild:()=>canEvolveNow(),
  cards:()=>ALL_CARDS.filter(c=>isCardOwned(c.id)),
  onPlay(){clearAutoContinueBattleTimer();clearCooldownExpiryTimer();},
  onLeave(){resumeGameRuntime();if(isAutoRolling&&!isCooldownActive)attemptAutoRoll();},
  openAchievements(){const filter=document.getElementById('achievementCategory');if(filter)filter.value='winter';openModal('achievementModal');},
  onAward(){renderPotionInventory();refreshAchievements();updateStats();}
});
if(window.InventorySystem.hasGodValleyReceipt)window.GameStartup.ready(()=>{
  const result=window.GodValleyRewards.recover();
  if(!result.ok||result.plan)window.ShopBulkSystem.notify(result.message||'Rewards from your previous opening are now in Storage.');
});
window.giveTreasureChests=(count=5)=>{
  if(!canEvolveNow()||!Number.isSafeInteger(count)||count<1)return false;
  const ok=window.InventorySystem.grant('treasure_chest',count);if(ok)renderPotionInventory();return ok;
};
window.giveInstantPacks=(size=5,count=1)=>{
  if(!canEvolveNow()||![5,10,25].includes(size)||!Number.isSafeInteger(count)||count<1)return false;
  const ok=window.InventorySystem.grant('instant_pack_'+size,count);if(ok)renderPotionInventory();return ok;
};
window.giveGenkotsuMeteor=()=>window.ArtifactSystem.grant();

window.AutoChessView.configure({
 canOpen:()=>!window.PenaltyView?.active&&canPlayPenalty(),
 name:()=>window.CloudSaveSystem?.publicName||'You',
 onEnter:()=>{window.CloudSaveSystem.holdAutoChess();clearAutoContinueBattleTimer();clearBattleTurnTimer();clearCooldownExpiryTimer();saveState();},
 onExit:()=>{if(chessReturnsToArena){els.battleModal?.classList.remove('hidden');document.body.classList.add('modal-open');}
  chessReturnsToArena=false;window.CloudSaveSystem.releaseAutoChess();resumeGameRuntime();updateStats();},
 rewardQuote:(rank,match)=>window.AutoChessSystem.reward(rank,{vnd:getCoinMultiplier(true,'autochess'),drop:window.InventorySystem.getDropMultiplier(),tactical:window.AutoChessStrategy.forPlayer(match)},match),
 reward:(match,rewards)=>{
  const chess=window.AutoChessSystem;
  if(!match.finished||!chess.validate(match)||!chess.validReward(rewards,chess.get(match).rank,match))return false;
  // Inventory grants/receipt share one write. A failed main-save write can retry safely.
  const grants=[{id:'star_orb',quantity:rewards.orbs.total},...(rewards.gems?[{id:'gems',quantity:rewards.gems}]:[])];
  const receipt='autochess_'+match.id,accountPaid=state.achievementRewardReceipts?.[receipt]===true;
  if(!accountPaid&&(state.currency>Number.MAX_SAFE_INTEGER-rewards.vnd.total||state.experience>Number.MAX_SAFE_INTEGER-(rewards.exp||0)))return false;
  let itemsPaid=false;try{itemsPaid=JSON.parse(LocalSave.read(window.InventorySystem.KEY)||'null')?.receipts?.['ac_'+match.id]==='placement_v2';}catch(_){return false;}
  if(!itemsPaid&&grants.some(row=>window.InventorySystem.quantity(row.id)>Number.MAX_SAFE_INTEGER-row.quantity))return false;
  if(!window.InventorySystem.transactOnce('ac_'+match.id,'placement_v2',grants))return false;
  if(accountPaid){
   const recorded=state.autochessRank?.receipts?.[match.id];if(rewards.version===2&&recorded)match.reward.elo={...recorded};const previous=state.autochess_profile_stats;state.autochess_profile_stats=window.AutoChessProfile.record(previous,match,state.autochessRank);if(!saveGame(AUTO_CHESS_REWARD_SAVE)){state.autochess_profile_stats=previous;return false;}window.AutoChessProfile.refresh();return true;
  }
  // Only Elo is rebased if another completed run changed the rating; currency
  // multipliers remain the original frozen quote. Save before account mutation.
  if(rewards.version===2){rewards.elo=window.AutoChessRanked.rebaseQuote(rewards.elo,state.autochessRank?.elo||0);match.reward.elo={...rewards.elo};if(!chess.save(match))return false;}
  const before=JSON.parse(JSON.stringify(state));
  state.currency=Math.min(Number.MAX_SAFE_INTEGER,state.currency+rewards.vnd.total);
  state.experience=Math.min(Number.MAX_SAFE_INTEGER,state.experience+(rewards.exp||0));
  if(rewards.version===2)state.autochessRank=window.AutoChessRanked.applyProfile(state.autochessRank,match.id,rewards.elo);
  state.autochess_profile_stats=window.AutoChessProfile.record(state.autochess_profile_stats,match,state.autochessRank);
  state.achievementRewardReceipts ||= {};state.achievementRewardReceipts[receipt]=true;
  if(!saveGame(AUTO_CHESS_REWARD_SAVE)){state=before;return false;}
  window.AutoChessProfile.refresh();window.AutoChessRanked.invalidateLeaderboard();updateStats();renderPotionInventory();window.CloudSaveSystem.markDirty();return true;
 }
});
