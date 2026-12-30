import type { AppState, BloodColorRange, Character, Component, Species } from "./types";

export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
export const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);
export const chance = (p: number) => Math.random() * 100 < p;
export const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
export const uid = (p = "f") => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export function normColor(hex?: string, fallback = "#ff6f69") {
  return /^#[0-9a-f]{6}$/i.test(hex || "") ? (hex as string) : fallback;
}
const toRgb = (hex: string) => [1, 3, 5].map((i) => parseInt(normColor(hex).slice(i, i + 2), 16));
const toHex = (rgb: number[]) =>
  "#" + rgb.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0")).join("");
export function blend(a: string, b: string, t = 0.5) {
  const x = toRgb(a), y = toRgb(b);
  return toHex(x.map((v, i) => v * (1 - t) + y[i] * t));
}
export function jitterColor(hex: string, amount = 14) {
  return toHex(toRgb(hex).map((v) => v + rnd(-amount, amount)));
}

export function spectrumTones(hex: string): string[] {
  const [r, g, b] = toRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const delta = max - min;
  let h = 0;
  if (delta) {
    if (max === r) h = ((g - b) / delta) % 6;
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
    h *= 60;
  }
  h = (h + 360) % 360;
  const l = (max + min) / 2;
  const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * l - 1));
  return [0.18, 0.25, 0.32, 0.40, 0.48, 0.56, 0.64, 0.73, 0.82].map((lightness) => {
    const c = (1 - Math.abs(2 * lightness - 1)) * saturation;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = lightness - c / 2;
    const [rr, gg, bb] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return toHex([(rr + m) * 255, (gg + m) * 255, (bb + m) * 255]);
  });
}

type HslColor = { h: number; s: number; l: number };

export function hexToHsl(hex: string): HslColor {
  const [r, g, b] = toRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const delta = max - min;
  let h = 0;
  if (delta) {
    if (max === r) h = ((g - b) / delta) % 6;
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
    h *= 60;
  }
  const l = (max + min) / 2;
  const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * l - 1));
  return { h: (h + 360) % 360, s: saturation, l };
}

export function hslToHex({ h, s, l }: HslColor): string {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  const [rr, gg, bb] = hue < 60 ? [c, x, 0] : hue < 120 ? [x, c, 0] : hue < 180 ? [0, c, x] : hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x];
  return toHex([(rr + m) * 255, (gg + m) * 255, (bb + m) * 255]);
}

/**
 * Получает цвет в произвольной точке спектра.
 * forward проходит цветовой круг по возрастанию hue (например, жёлтый → зелёный → синий),
 * backward — в обратную сторону (например, жёлтый → красный → фиолетовый → синий).
 */
export function colorAtBloodRange(range: BloodColorRange, position: number): string {
  const t = clamp(Number(position) / 100, 0, 1);
  const a = hexToHsl(normColor(range.start));
  const b = hexToHsl(normColor(range.end));
  // Для почти серых цветов берём hue второго цветного края, чтобы избежать случайного скачка оттенка.
  const ah = a.s < 0.015 ? b.h : a.h;
  const bh = b.s < 0.015 ? ah : b.h;
  const forward = (bh - ah + 360) % 360;
  let delta = range.direction === "backward" ? (forward === 0 ? 0 : forward - 360) : forward;
  // «Полный оборот» растягивает диапазон ещё на весь цветовой круг (360°) в выбранную сторону.
  if (range.fullTurn) delta += range.direction === "backward" ? -360 : 360;
  return hslToHex({
    h: ah + delta * t,
    s: a.s + (b.s - a.s) * t,
    l: a.l + (b.l - a.l) * t,
  });
}

export function bloodRangeGradient(range: BloodColorRange): string {
  const stopCount = 9;
  const stops = Array.from({ length: stopCount }, (_, i) => {
    const position = (i / (stopCount - 1)) * 100;
    return `${colorAtBloodRange(range, position)} ${position}%`;
  });
  return `linear-gradient(90deg, ${stops.join(", ")})`;
}

function legacyBloodColorForLevel(species: Species, blood: string): string {
  const group = blood.replace(/[+-]$/, "") as "R" | "RE" | "E";
  const base = normColor(species.bloodBaseColors?.[group], species.bloodColor);
  const { h, s, l } = hexToHsl(base);
  const isPlus = blood.endsWith("+");
  return hslToHex({
    h: h + (isPlus ? -3 : 5),
    s,
    l: clamp(l + (isPlus ? 0.13 : -0.13), 0.12, 0.9),
  });
}

export type BloodZone = { from: number; to: number };

/** Зоны по умолчанию: «−» занимает первую половину спектра, «+» — вторую. */
export const DEFAULT_MINUS_ZONE: BloodZone = { from: 0, to: 50 };
export const DEFAULT_PLUS_ZONE: BloodZone = { from: 50, to: 100 };

const zoneNum = (v: unknown, fallback: number) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? clamp(Number(v), 0, 100) : fallback);

/** Допустимый участок спектра для знака «−» или «+» внутри заданной градации. */
export function bloodZone(range: BloodColorRange, sign: "minus" | "plus"): BloodZone {
  const def = sign === "minus" ? DEFAULT_MINUS_ZONE : DEFAULT_PLUS_ZONE;
  const a = zoneNum(sign === "minus" ? range.minusFrom : range.plusFrom, def.from);
  const b = zoneNum(sign === "minus" ? range.minusTo : range.plusTo, def.to);
  return { from: Math.min(a, b), to: Math.max(a, b) };
}

export function bloodZoneForLevel(species: Species, blood: string): { range: BloodColorRange; zone: BloodZone } | null {
  const group = blood.replace(/[+-]$/, "") as "R" | "RE" | "E";
  const range = species.bloodRanges?.[group];
  if (!range) return null;
  return { range, zone: bloodZone(range, blood.endsWith("+") ? "plus" : "minus") };
}

/** Базовый (центральный) цвет допустимой зоны градации. */
export function bloodColorForLevel(species: Species, blood: string): string {
  const found = bloodZoneForLevel(species, blood);
  if (found) return colorAtBloodRange(found.range, (found.zone.from + found.zone.to) / 2);
  // Совместимость со старыми сохранениями: до настройки нового спектра цвета остаются прежними.
  return legacyBloodColorForLevel(species, blood);
}

/** Случайный цвет строго внутри допустимой зоны градации (для генерации потомков). */
export function randomBloodColor(species: Species, blood: string): string {
  const found = bloodZoneForLevel(species, blood);
  if (!found) return legacyBloodColorForLevel(species, blood);
  const { zone, range } = found;
  return colorAtBloodRange(range, zone.from + Math.random() * (zone.to - zone.from));
}

/** Ряд оттенков, равномерно взятых по допустимой зоне градации. */
export function bloodZoneTones(species: Species, blood: string, count = 11): string[] {
  const found = bloodZoneForLevel(species, blood);
  if (!found) return spectrumTones(legacyBloodColorForLevel(species, blood));
  const { zone, range } = found;
  return Array.from({ length: count }, (_, i) => colorAtBloodRange(range, zone.from + ((zone.to - zone.from) * i) / Math.max(1, count - 1)));
}

/**
 * Если цвет выходит за допустимую зону градации — возвращает ближайший допустимый оттенок
 * (чуть заглубляясь в зону), иначе оставляет цвет как есть.
 */
export function snapToBloodZone(species: Species, blood: string, hex: string): string {
  const found = bloodZoneForLevel(species, blood);
  if (!found) return hex;
  const { zone, range } = found;
  const src = toRgb(hex);
  let best = 0, bestDist = Infinity;
  for (let i = 0; i <= 200; i++) {
    const rgb = toRgb(colorAtBloodRange(range, i / 2));
    const dist = rgb.reduce((n, v, k) => n + (v - src[k]) ** 2, 0);
    if (dist < bestDist) { bestDist = dist; best = i / 2; }
  }
  if (best >= zone.from - 0.01 && best <= zone.to + 0.01) return hex;
  const width = zone.to - zone.from;
  const inward = Math.random() * Math.min(width, 100) * 0.15;
  const pos = best < zone.from ? zone.from + inward : zone.to - inward;
  return colorAtBloodRange(range, pos);
}

export function textOn(hex: string) {
  const [r, g, b] = toRgb(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#241c1d" : "#fff6f4";
}
export function plateBackground(c: Pick<Character, "color" | "color2" | "gradient">) {
  const a = normColor(c.color);
  return c.gradient ? `linear-gradient(90deg, ${a} 0%, ${a} 30%, ${normColor(c.color2, a)} 100%)` : a;
}

export function pairKey(a: string, b: string) {
  return [a, b].sort().join("|");
}

export function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

/* ---------- состав крови ---------- */
export function normalizeComp(comp: Component[]): Component[] {
  const merged = new Map<string, Component>();
  comp.forEach((c) => {
    if (!(c.percent > 0)) return;
    const k = c.speciesId + "::" + c.race;
    const ex = merged.get(k);
    if (ex) ex.percent += c.percent;
    else merged.set(k, { ...c });
  });
  const list = Array.from(merged.values());
  if (!list.length) return comp.length ? [{ ...comp[0], percent: 100 }] : [];
  const total = list.reduce((n, c) => n + c.percent, 0);
  list.forEach((c) => (c.percent = (c.percent / total) * 100));
  list.sort((a, b) => b.percent - a.percent);
  // целые проценты, сумма 100
  const ints = list.map((c) => Math.floor(c.percent));
  let rest = 100 - ints.reduce((n, v) => n + v, 0);
  const order = list.map((c, i) => ({ i, f: c.percent - Math.floor(c.percent) })).sort((a, b) => b.f - a.f);
  for (let k = 0; rest > 0 && k < order.length; k++, rest--) ints[order[k].i]++;
  return list.map((c, i) => ({ ...c, percent: ints[i] })).filter((c) => c.percent > 0);
}

export function speciesShares(comp: Component[]) {
  const m = new Map<string, number>();
  comp.forEach((c) => m.set(c.speciesId, (m.get(c.speciesId) || 0) + c.percent));
  return Array.from(m.entries())
    .map(([speciesId, percent]) => ({ speciesId, percent }))
    .sort((a, b) => b.percent - a.percent);
}
export const primarySpeciesId = (c: { comp: Component[] }) => speciesShares(c.comp)[0]?.speciesId || "";
export const isPure = (c: { comp: Component[] }) => c.comp.length <= 1;

/**
 * Мистранцы могут иметь трёх биологических родителей.
 * Проверяем название вида и расы, чтобы правило продолжало работать,
 * даже если пользователь переименовал вид или завёл мистранцев как расу.
 */
export function supportsThreeParents(character: { comp: Component[]; parents?: string[] }, species: Species[]): boolean {
  // Если в сохранении уже записаны три родителя, не теряем третью связь
  // при повторной загрузке или изменении состава крови персонажа.
  if ((character.parents || []).length > 2) return true;
  return (character.comp || []).some((part) => {
    const speciesName = species.find((item) => item.id === part.speciesId);
    const identity = `${speciesName?.name || ""} ${speciesName?.single || ""} ${part.race || ""}`.toLocaleLowerCase("ru");
    return identity.includes("мистран") || identity.includes("mistran");
  });
}

export function maxParentsFor(character: { comp: Component[]; parents?: string[] }, species: Species[]): number {
  return supportsThreeParents(character, species) ? 3 : 2;
}

export function speciesLabel(c: Character, species: Species[]) {
  const byId = (id: string) => species.find((s) => s.id === id);
  return speciesShares(c.comp)
    .filter((s) => s.percent >= 5 || speciesShares(c.comp).length === 1)
    .map((s) => (byId(s.speciesId)?.single ?? "?").toUpperCase())
    .join("-");
}

export function compText(c: Character, species: Species[]) {
  const byId = (id: string) => species.find((s) => s.id === id);
  const main = primarySpeciesId(c);
  const label = (x: Component) => {
    const sp = byId(x.speciesId);
    const base = x.race || sp?.single || "?";
    return x.race && x.speciesId !== main ? `${base} (${sp?.single})` : base;
  };
  if (c.comp.length <= 1) return `ЧИСТЫЙ${c.comp[0] ? ` (${label(c.comp[0])})` : ""}`.toUpperCase();
  return `ХИМЕРА (${c.comp.map((x) => `${x.percent}% ${label(x)}`).join(", ")})`.toUpperCase();
}

/* ---------- родственные связи ---------- */
export function ancestorsOf(chars: Character[], id: string) {
  const map = new Map(chars.map((c) => [c.id, c]));
  const seen = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const cur = map.get(stack.pop()!);
    cur?.parents.forEach((p) => {
      if (!seen.has(p) && map.has(p)) {
        seen.add(p);
        stack.push(p);
      }
    });
  }
  return seen;
}
export function descendantsOf(chars: Character[], id: string) {
  const seen = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    chars.forEach((c) => {
      if (c.parents.includes(cur) && !seen.has(c.id)) {
        seen.add(c.id);
        stack.push(c.id);
      }
    });
  }
  return seen;
}
/** Кровные родственники по прямой линии: сам персонаж, все его предки
 * (родители, бабушки/дедушки и выше) и все потомки (дети, внуки и ниже).
 * Партнёры и те, кто пришёл в семью (муж дочери, жена сына и т.д.), а также
 * боковые ветви родственниками не считаются.
 */
export function lineageOf(chars: Character[], id: string) {
  const byId = new Map(chars.map((character) => [character.id, character]));
  if (!byId.has(id)) return new Set<string>();

  const childrenOf = new Map<string, string[]>();
  chars.forEach((character) => {
    (character.parents || []).forEach((parentId) => {
      if (parentId === character.id || !byId.has(parentId)) return;
      childrenOf.set(parentId, [...(childrenOf.get(parentId) || []), character.id]);
    });
  });

  const relatives = new Set<string>([id]);
  const walk = (start: string, next: (cid: string) => string[]) => {
    const seen = new Set<string>([start]);
    const stack = [start];
    while (stack.length) {
      const cur = stack.pop()!;
      next(cur).forEach((n) => {
        if (seen.has(n)) return;
        seen.add(n);
        relatives.add(n);
        stack.push(n);
      });
    }
  };
  // Только вверх по родителям.
  walk(id, (cid) => (byId.get(cid)?.parents || []).filter((p) => p !== cid && byId.has(p)));
  // Только вниз по детям.
  walk(id, (cid) => childrenOf.get(cid) || []);
  return relatives;
}

export function fullName(c: Character) {
  return `${c.name}${c.surname ? " " + c.surname : ""}`;
}

/* ---------- расы: проценты внутри вида ---------- */
/** Нормализованные до 100% доли рас вида. Расы без заданной доли получают равную долю. */
export function raceShareList(sp: Pick<Species, "races" | "raceShares">): { race: string; percent: number }[] {
  const races = sp.races || [];
  if (!races.length) return [];
  const given = races.filter((r) => Number.isFinite(Number(sp.raceShares?.[r])));
  const fallback = given.length ? given.reduce((n, r) => n + Number(sp.raceShares![r]), 0) / given.length : 100 / races.length;
  const raw = races.map((race) => ({ race, w: Math.max(0, Number.isFinite(Number(sp.raceShares?.[race])) ? Number(sp.raceShares![race]) : fallback) }));
  const total = raw.reduce((n, r) => n + r.w, 0);
  if (total <= 0) return raw.map((r) => ({ race: r.race, percent: 100 / races.length }));
  return raw.map((r) => ({ race: r.race, percent: (r.w / total) * 100 }));
}

/** Случайная раса с учётом процентов. */
export function pickRaceWeighted(sp: Pick<Species, "races" | "raceShares">): string {
  const list = raceShareList(sp);
  if (!list.length) return "";
  let r = Math.random() * 100;
  for (const item of list) {
    r -= item.percent;
    if (r <= 0) return item.race;
  }
  return list[list.length - 1].race;
}

/** Целые проценты с суммой ровно 100 для сохранения. */
export function integerRaceShares(sp: Pick<Species, "races" | "raceShares">): Record<string, number> {
  const list = raceShareList(sp);
  const ints = list.map((x) => Math.floor(x.percent));
  let rest = 100 - ints.reduce((n, v) => n + v, 0);
  const order = list.map((x, i) => ({ i, f: x.percent - Math.floor(x.percent) })).sort((a, b) => b.f - a.f);
  for (let k = 0; list.length && rest > 0; k = (k + 1) % order.length, rest--) ints[order[k].i]++;
  return Object.fromEntries(list.map((x, i) => [x.race, ints[i]]));
}

/* ---------- запах ---------- */
export const SCENT_SCALE_MAX = 5;
export const clampScent = (n: unknown, fallback = 3) => clamp(Math.round(Number.isFinite(Number(n)) && n !== null && n !== "" ? Number(n) : fallback), 1, SCENT_SCALE_MAX);

export function sanitizeState(s: AppState): AppState {
  const ids = new Set(s.characters.map((c) => c.id));
  s.characters.forEach((c) => {
    c.scentIntensity = clampScent(c.scentIntensity);
    c.scentPersistence = clampScent(c.scentPersistence);
    c.scentTraits = Array.isArray(c.scentTraits) ? Array.from(new Set(c.scentTraits.filter((t) => typeof t === "string" && t.trim()))) : [];
    c.parents = Array.from(new Set((c.parents || []).filter((p) => ids.has(p) && p !== c.id)))
      .slice(0, maxParentsFor(c, s.species));
    c.partners = (c.partners || []).filter((p) => ids.has(p) && p !== c.id);
    c.facts = c.facts || [];
    c.socialRelations = Array.isArray(c.socialRelations)
      ? c.socialRelations.filter((r) => r && ids.has(r.characterId) && r.characterId !== c.id)
      : [];
    c.comp = c.comp?.length ? c.comp : [];
    if (typeof c.generationOverride === "number" && Number.isFinite(c.generationOverride)) {
      c.generationOverride = clamp(Math.round(c.generationOverride), 1, 1000);
    } else {
      delete c.generationOverride;
    }
  });
  return s;
}
