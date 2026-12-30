import type { AppState, Character, ColorMixGradientOrder, ColorMixMode, ColorMixRule, ColorMixScope, ColorMixTone, ColorMixWeight, Component } from "./types";
import { COLOR_MIX_DEFAULT } from "./data";
import { blend, clamp, hexToHsl, hslToHex, jitterColor, normColor, pairKey, primarySpeciesId, speciesShares } from "./utils";

/* ───────── подписи для интерфейса ───────── */

export const COLOR_MIX_MODES: { value: ColorMixMode; label: string; hint: string }[] = [
  { value: "default", label: "Как обычно (по шансам вида)", hint: "Прежняя логика: шанс градиента, шанс смешать цвета, иначе цвет одного из родителей." },
  { value: "blend", label: "Всегда сплошной смешанный цвет", hint: "Цвета родителей всегда смешиваются в один сплошной цвет, без градиента." },
  { value: "gradient", label: "Только через градиент", hint: "Смесь всегда получает градиент из цветов родителей — даже без вязкости." },
  { value: "dominant", label: "Цвет доминирующего родителя", hint: "Цвета не смешиваются: берётся цвет родителя с большим весом." },
];

export const COLOR_MIX_TONES: { value: ColorMixTone; label: string }[] = [
  { value: "none", label: "Без изменений" },
  { value: "darken", label: "Затемнение" },
  { value: "lighten", label: "Осветление" },
];

export const COLOR_MIX_WEIGHTS: { value: ColorMixWeight; label: string }[] = [
  { value: "random", label: "Случайная (25–75%)" },
  { value: "equal", label: "Поровну (50/50)" },
  { value: "strong", label: "Один родитель сильнее (≈70/30)" },
];

export const COLOR_MIX_SCOPES: { value: ColorMixScope; label: string }[] = [
  { value: "mix", label: "Только для смесей (в составе 2+ части)" },
  { value: "all", label: "Для любого потомка двух и более родителей" },
];

export const COLOR_MIX_GRADIENT_ORDERS: { value: ColorMixGradientOrder; label: string }[] = [
  { value: "dominant", label: "Сначала цвет доминирующего родителя" },
  { value: "random", label: "Случайный порядок" },
];

/** Короткое текстовое описание правила для сайдбара и списков. */
export function describeColorMix(rule?: ColorMixRule | null): string {
  if (!rule || !rule.enabled) return "";
  const parts: string[] = [];
  const mode = { default: "по шансам", blend: "сплошной", gradient: "только градиент", dominant: "цвет доминанта" }[rule.mode];
  parts.push(mode);
  if (rule.tone === "darken") parts.push(`затемнение ${rule.toneStrength}%`);
  if (rule.tone === "lighten") parts.push(`осветление ${rule.toneStrength}%`);
  if (rule.saturationShift) parts.push(`насыщ. ${rule.saturationShift > 0 ? "+" : ""}${rule.saturationShift}`);
  if (rule.hueShift) parts.push(`тон ${rule.hueShift > 0 ? "+" : ""}${rule.hueShift}°`);
  return parts.join(" · ");
}

/* ───────── нормализация (в том числе старых сохранений) ───────── */

const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);
const num = (v: unknown, fallback: number, min: number, max: number) =>
  clamp(Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : fallback, min, max);

export function normalizeColorMix(raw: unknown): ColorMixRule {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<ColorMixRule>;
  const d = COLOR_MIX_DEFAULT;
  return {
    enabled: r.enabled === true,
    mode: oneOf(r.mode, ["default", "blend", "gradient", "dominant"] as const, d.mode),
    tone: oneOf(r.tone, ["none", "darken", "lighten"] as const, d.tone),
    toneStrength: Math.round(num(r.toneStrength, d.toneStrength, 0, 100)),
    weight: oneOf(r.weight, ["random", "equal", "strong"] as const, d.weight),
    gradientOrder: oneOf(r.gradientOrder, ["dominant", "random"] as const, d.gradientOrder),
    saturationShift: Math.round(num(r.saturationShift, d.saturationShift, -60, 60)),
    hueShift: Math.round(num(r.hueShift, d.hueShift, -90, 90)),
    jitter: Math.round(num(r.jitter, d.jitter, 0, 30)),
    scope: oneOf(r.scope, ["mix", "all"] as const, d.scope),
    priority: Math.round(num(r.priority, d.priority, 0, 10)),
  };
}

/* ───────── выбор действующего правила ───────── */

export interface ResolvedColorMix {
  rule: ColorMixRule;
  source: string; // человекочитаемое: «вид Ливры» / «сочетание Ливры × Икки»
}

/**
 * Находит правило, которое действует для потомка.
 * 1) правило конкретного сочетания видов (из состава потомка и видов родителей);
 * 2) правила видов: выше приоритет → побеждает; при равенстве — вид с большей долей в составе.
 */
export function resolveColorMix(state: AppState, parents: Character[], comp: Component[]): ResolvedColorMix | null {
  if (parents.length < 2) return null;
  const isMix = comp.length > 1;
  const applies = (rule: ColorMixRule) => rule.enabled && (rule.scope === "all" || isMix);
  const name = (id: string) => state.species.find((s) => s.id === id)?.name || id;

  const shares = speciesShares(comp);
  const parentSpecies = parents.map((p) => primarySpeciesId(p));
  const involved = Array.from(new Set([...shares.map((s) => s.speciesId), ...parentSpecies]));

  // 1. сочетания
  const pairHits: { rule: ColorMixRule; key: string }[] = [];
  for (let i = 0; i < involved.length; i++) {
    for (let j = i + 1; j < involved.length; j++) {
      const key = pairKey(involved[i], involved[j]);
      const pr = state.pairRules.find((p) => p.key === key);
      if (pr?.colorMix && applies(pr.colorMix)) pairHits.push({ rule: pr.colorMix, key });
    }
  }
  if (pairHits.length) {
    pairHits.sort((a, b) => b.rule.priority - a.rule.priority);
    const hit = pairHits[0];
    const [x, y] = hit.key.split("|");
    return { rule: hit.rule, source: `сочетание ${name(x)} × ${name(y)}` };
  }

  // 2. виды
  const shareOf = (id: string) => shares.find((s) => s.speciesId === id)?.percent ?? 0;
  const hits = involved
    .map((id) => ({ id, rule: state.species.find((s) => s.id === id)?.colorMix }))
    .filter((h): h is { id: string; rule: ColorMixRule } => !!h.rule && applies(h.rule))
    .sort((a, b) => b.rule.priority - a.rule.priority || shareOf(b.id) - shareOf(a.id));
  if (!hits.length) return null;
  return { rule: hits[0].rule, source: `вид ${name(hits[0].id)}` };
}

/* ───────── цветовые операции ───────── */

/** Тон (затемнение / осветление), насыщенность и сдвиг оттенка. */
export function adjustColor(hex: string, rule: Pick<ColorMixRule, "tone" | "toneStrength" | "saturationShift" | "hueShift">, opts: { hue?: boolean; tone?: boolean } = { hue: true, tone: true }): string {
  const hsl = hexToHsl(normColor(hex));
  if (opts.hue) hsl.h += rule.hueShift;
  if (opts.tone) {
    const k = rule.toneStrength / 100;
    if (rule.tone === "darken") hsl.l = hsl.l * (1 - 0.65 * k);
    if (rule.tone === "lighten") hsl.l = hsl.l + (1 - hsl.l) * 0.65 * k;
    hsl.s = clamp(hsl.s + rule.saturationShift / 100, 0, 1);
  }
  hsl.l = clamp(hsl.l, 0.03, 0.97);
  return hslToHex(hsl);
}

const effective = (p: Character) => (p.gradient ? blend(p.color, p.color2, 0.5) : p.color);
const second = (p: Character) => (p.gradient ? p.color2 : p.color);

/** Веса родителей для смешения. Сумма = 1. */
export function parentWeights(count: number, mode: ColorMixWeight, wA: number): number[] {
  if (mode === "equal" || (mode === "random" && count > 2)) return Array(count).fill(1 / count);
  if (count === 2) {
    if (mode === "random") return [wA, 1 - wA];
    const strongFirst = wA >= 0.5;
    return strongFirst ? [0.7, 0.3] : [0.3, 0.7];
  }
  // «strong» для трёх и более родителей: один случайный родитель сильнее остальных
  const lead = Math.floor(Math.random() * count);
  const rest = 0.3 / (count - 1);
  return Array.from({ length: count }, (_, i) => (i === lead ? 0.7 : rest));
}

function weightedBlend(colors: string[], weights: number[]): string {
  let acc = colors[0];
  let cum = weights[0];
  for (let i = 1; i < colors.length; i++) {
    cum += weights[i];
    acc = blend(acc, colors[i], cum > 0 ? weights[i] / cum : 0.5);
  }
  return acc;
}

export interface MixedColor {
  color: string;
  color2: string;
  gradient: boolean;
}

/**
 * Применяет правило к родительским цветам. Тональная коррекция (затемнение, осветление, насыщенность)
 * не выполняется здесь — её нужно применить после привязки к зоне крови: finishColorMix().
 */
export function mixColorsByRule(parents: Character[], rule: ColorMixRule, wA: number, anyVisc: boolean): MixedColor {
  const w = parentWeights(parents.length, rule.weight, wA);
  const domIdx = w.indexOf(Math.max(...w));
  const dom = parents[domIdx];
  const j = (hex: string) => (rule.jitter > 0 ? jitterColor(hex, rule.jitter) : hex);
  const hue = (hex: string) => adjustColor(hex, rule, { hue: true, tone: false });

  if (rule.mode === "gradient") {
    const order = parents.map((_, i) => i);
    order.sort((a, b) => w[b] - w[a]);
    if (rule.gradientOrder === "random") order.sort(() => Math.random() - 0.5);
    const first = parents[order[0]];
    const rest = order.slice(1).map((i) => parents[i]);
    const restColor = weightedBlend(rest.map(second), rest.map((p) => w[parents.indexOf(p)] || 1));
    return { color: hue(j(first.color)), color2: hue(j(restColor)), gradient: true };
  }
  if (rule.mode === "blend") {
    const c = hue(j(weightedBlend(parents.map(effective), w)));
    return { color: c, color2: c, gradient: false };
  }
  // dominant
  const useGradient = dom.gradient && anyVisc;
  const c1 = hue(j(dom.color));
  return { color: c1, color2: useGradient ? hue(j(dom.color2 || dom.color)) : c1, gradient: useGradient };
}

/** Финальная тональная коррекция уже привязанного к зоне цвета. */
export function finishColorMix(mixed: MixedColor, rule: ColorMixRule): MixedColor {
  const tone = (hex: string) => adjustColor(hex, rule, { hue: false, tone: true });
  const color = tone(mixed.color);
  return { ...mixed, color, color2: mixed.gradient ? tone(mixed.color2) : color };
}

