export type Sentiment = "positive" | "neutral" | "negative";

export interface Fact {
  id: string;
  text: string;
  sentiment: Sentiment;
  chance: number; // шанс выпасть / передаться потомку, %
}

export type BloodGrade = "R" | "RE" | "E";
export type SpectrumDirection = "forward" | "backward";

/** Гибкий цветовой диапазон для одной градации крови. */
export interface BloodColorRange {
  start: string;
  end: string;
  direction: SpectrumDirection;
  fullTurn?: boolean; // добавить полный оборот по цветовому кругу — диапазон охватывает весь спектр
  /** Допустимый участок спектра (0..100 %) для насыщенности со знаком «−». По умолчанию — первая половина. */
  minusFrom: number;
  minusTo: number;
  /** Допустимый участок спектра (0..100 %) для насыщенности со знаком «+». По умолчанию — вторая половина. */
  plusFrom: number;
  plusTo: number;
}

/** Как именно смешивается цвет крови у потомка-смеси. */
export type ColorMixMode = "default" | "blend" | "gradient" | "dominant";
/** Тональная коррекция итогового цвета смеси. */
export type ColorMixTone = "none" | "darken" | "lighten";
/** Пропорция родительских цветов при смешении. */
export type ColorMixWeight = "random" | "equal" | "strong";
/** К каким потомкам применяется правило. */
export type ColorMixScope = "mix" | "all";
/** Порядок цветов в градиенте. */
export type ColorMixGradientOrder = "dominant" | "random";

/** Правило смешения цветов — задаётся на уровне вида или конкретного сочетания видов. */
export interface ColorMixRule {
  enabled: boolean;
  /** default — прежняя логика шансов; blend — всегда сплошной смешанный цвет; gradient — только градиент; dominant — цвет доминирующего родителя. */
  mode: ColorMixMode;
  tone: ColorMixTone;
  toneStrength: number; // 0..100 — сила затемнения / осветления
  weight: ColorMixWeight;
  gradientOrder: ColorMixGradientOrder;
  saturationShift: number; // -60..60, пункты насыщенности
  hueShift: number; // -90..90, градусы по цветовому кругу
  jitter: number; // 0..30, случайный разброс цвета
  scope: ColorMixScope; // mix — только если потомок реально смесь (в составе 2+ частей); all — любой потомок двух и более родителей
  priority: number; // 0..10 — побеждает при конфликте правил разных видов
}

export interface Species {
  id: string;
  name: string; // во множественном числе — для списка
  single: string; // в единственном — над именем на древе
  color: string; // цвет строки в инструментарии
  bloodColor: string; // основной тон спектра крови вида
  bloodBaseColors?: { R: string; RE: string; E: string }; // legacy: базовые цвета старого формата
  bloodRanges?: Record<BloodGrade, BloodColorRange>; // независимые настраиваемые спектры R / RE / E
  races: string[];
  /** Доля каждой расы внутри вида, % (ключ — название расы). Сумма нормализуется до 100. */
  raceShares?: Record<string, number>;
  bloodFreq: Record<string, number>; // R+, R-, RE+, ...
  viscosityEnabled: boolean;
  viscosity: number; // 0..10
  viscosityRandom: number; // разброс, 0..10
  gradientChance: number; // %
  toxicity: number; // 0..10
  toxicityRandom: number;
  scents: string[];
  scentIntensity?: number; // базовая интенсивность запаха, 1..5
  scentIntensityRandom?: number; // разброс интенсивности, 0..4
  scentPersistence?: number; // базовая стойкость запаха, 1..5
  scentPersistenceRandom?: number; // разброс стойкости, 0..4
  scentTraits?: string[]; // возможные характеры запаха вида
  colorBlendChance: number; // шанс смешать цвета родителей, %
  raceMixChance: number; // шанс смешения рас внутри вида, %
  colorMix?: ColorMixRule; // правило смешения цветов для всех смесей с участием этого вида
  facts: Fact[];
}

export interface PairRule {
  key: string;
  healthyChance: number;
  chimeraChance: number;
  chimeraAllowed: boolean;
  debuffChance: number;
  facts: Fact[];
  colorMix?: ColorMixRule; // особое правило смешения цветов именно для этой пары видов (приоритетнее правил видов)
}

export interface Component {
  speciesId: string;
  race: string;
  percent: number;
}

export type SocialRelationType =
  | "adoptive-parent"
  | "adopted-child"
  | "step-parent"
  | "step-child"
  | "guardian"
  | "ward"
  | "godparent"
  | "godchild"
  | "milk-sibling"
  | "named-sibling";

export interface SocialRelation {
  characterId: string;
  type: SocialRelationType;
}

export interface CharFact {
  id: string;
  text: string;
  sentiment: Sentiment;
  source?: string;
}

export interface Character {
  id: string;
  name: string;
  surname: string;
  comp: Component[];
  blood: string;
  color: string;
  color2: string;
  gradient: boolean;
  viscosity: number;
  toxicity: number;
  scent: string;
  scentIntensity?: number; // интенсивность запаха, 1..5
  scentPersistence?: number; // стойкость запаха, 1..5
  scentTraits?: string[]; // характер запаха: резкий, мягкий, тяжёлый, сухой, влажный
  facts: CharFact[];
  condition: "Здоров" | "Ослаблен";
  parents: string[];
  partners: string[];
  socialRelations?: SocialRelation[];
  birthYear?: number;
  /** Номер строки поколения (1-based), если пользователь явно включил ручное размещение. */
  generationOverride?: number;
  deathYear?: number;
  notes: string;
  geneticNote: string;
}

export type CharDraft = Omit<Character, "id">;

export interface AppState {
  version: 2;
  species: Species[];
  pairRules: PairRule[];
  characters: Character[];
  nextId: number;
}
