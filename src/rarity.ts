import type { AppState, Character, Component, Fact, Species } from "./types";
import { BLOOD_LEVELS, DEFAULT_PAIR } from "./data";
import { clamp, pairKey, primarySpeciesId, raceShareList, speciesShares } from "./utils";

export interface BirthFactor {
  key: string;
  label: string;
  value: string; // что именно учтено
  p: number; // вероятность этого фактора, 0..1
  detail?: string;
}

export interface RarityTier {
  label: string;
  color: string;
  short: string;
}

export interface BirthChance {
  p: number;
  factors: BirthFactor[];
  tier: RarityTier;
  impossible: boolean; // по текущим правилам такой исход не предусмотрен (создан вручную)
}

const FLOOR = 0.0005;

const TIERS: { min: number; tier: RarityTier }[] = [
  { min: 0.25, tier: { label: "Обычный", short: "ОБЫЧ.", color: "#b9c2bb" } },
  { min: 0.08, tier: { label: "Нередкий", short: "НЕРЕДК.", color: "#a6e3bd" } },
  { min: 0.02, tier: { label: "Редкий", short: "РЕДК.", color: "#8fd0ec" } },
  { min: 0.004, tier: { label: "Очень редкий", short: "ОЧ. РЕДК.", color: "#c3a4f0" } },
  { min: 0.0008, tier: { label: "Исключительный", short: "ИСКЛ.", color: "#ffb86b" } },
  { min: 0, tier: { label: "Уникальный", short: "УНИК.", color: "#ff7770" } },
];

export const tierFor = (p: number): RarityTier => (TIERS.find((t) => p >= t.min) ?? TIERS[TIERS.length - 1]).tier;

export function formatPercent(p: number): string {
  const v = p * 100;
  if (v >= 10) return `${Math.round(v)}%`;
  if (v >= 1) return `${v.toFixed(1)}%`;
  if (v >= 0.1) return `${v.toFixed(2)}%`;
  return `${v.toFixed(3)}%`;
}

export function formatOneIn(p: number): string {
  if (p >= 0.9) return "почти всегда";
  return `1 из ${Math.max(2, Math.round(1 / p)).toLocaleString("ru-RU")}`;
}

const compSig = (c: Component[]) =>
  c
    .map((x) => `${x.speciesId}:${x.race}:${x.percent}`)
    .sort()
    .join("|");

const bloodShare = (sp: Species | undefined, blood: string) => {
  const total = BLOOD_LEVELS.reduce((n, g) => n + Math.max(0, Number(sp?.bloodFreq?.[g]) || 0), 0);
  if (total <= 0) return 1 / BLOOD_LEVELS.length;
  return Math.max(0, Number(sp?.bloodFreq?.[blood]) || 0) / total;
};

/**
 * Оценка шанса появления такого персонажа на свет при текущих правилах видов и пар:
 * состав (раса / химера), насыщенность крови и её редкость, совместимость родителей,
 * градиент и выпавшие факты. Для основателей без родителей считается «шанс среди рождённых этого вида».
 */
export function birthChance(state: AppState, c: Character): BirthChance {
  const sp = (id: string) => state.species.find((s) => s.id === id);
  const byId = new Map(state.characters.map((x) => [x.id, x]));
  const parents = c.parents.map((id) => byId.get(id)).filter((x): x is Character => !!x && x.id !== c.id);
  const factors: BirthFactor[] = [];
  let impossible = false;
  const add = (f: BirthFactor) => {
    if (f.p < FLOOR) {
      impossible = true;
      f = { ...f, p: FLOOR };
    }
    factors.push({ ...f, p: Math.min(1, f.p) });
  };

  const mainId = primarySpeciesId(c);
  const ms = sp(mainId);
  const shares = speciesShares(c.comp);
  const label = (x: Component) => `${x.race || sp(x.speciesId)?.single || "?"}${x.race ? ` (${sp(x.speciesId)?.single ?? "?"})` : ""}`;

  /* ---------- состав / раса ---------- */
  let pairRules: { key: string; rule: ReturnType<typeof ruleFor> }[] = [];
  function ruleFor(a: string, b: string) {
    const key = pairKey(a, b);
    return state.pairRules.find((r) => r.key === key) || { key, ...DEFAULT_PAIR, facts: [] as Fact[] };
  }

  if (parents.length < 2) {
    if (parents.length === 1) {
      const same = compSig(parents[0].comp) === compSig(c.comp);
      add({
        key: "comp",
        label: "Состав крови",
        value: same ? "как у родителя" : "отличается от родителя",
        p: same ? 1 : FLOOR,
        detail: same ? "Единственный родитель передаёт состав целиком." : "При одном родителе состав обычно повторяется — такой исход не предусмотрен.",
      });
    }
  } else {
    const parentSpecies = parents.map((x) => primarySpeciesId(x));
    const allSame = parentSpecies.every((id) => id === parentSpecies[0]);
    const sigs = parents.map((x) => compSig(x.comp));
    const allSigSame = sigs.every((x) => x === sigs[0]);
    const idx: [number, number][] = [];
    for (let i = 0; i < parents.length; i++) for (let j = i + 1; j < parents.length; j++) idx.push([i, j]);
    pairRules = idx
      .filter(([i, j]) => parentSpecies[i] !== parentSpecies[j])
      .map(([i, j]) => ({ key: pairKey(parentSpecies[i], parentSpecies[j]), rule: ruleFor(parentSpecies[i], parentSpecies[j]) }));

    let pMix: number;
    let mixWhy: string;
    if (allSame) {
      pMix = allSigSame ? 0 : (sp(parentSpecies[0])?.raceMixChance ?? 50) / 100;
      mixWhy = allSigSame ? "родители одного состава — смешивать нечего" : `шанс смешения рас внутри вида ${Math.round(pMix * 100)}%`;
    } else {
      const allowed = pairRules.every((x) => x.rule.chimeraAllowed);
      const avg = pairRules.length ? pairRules.reduce((n, x) => n + x.rule.chimeraChance, 0) / pairRules.length : 0;
      pMix = allowed ? avg / 100 : 0;
      mixWhy = allowed ? `шанс химеры для пары видов ${Math.round(avg)}%` : "химера для этой пары видов запрещена";
    }
    const sig = compSig(c.comp);
    const matches = sigs.filter((x) => x === sig).length;
    let p: number;
    let value: string;
    let detail: string;
    if (matches > 0) {
      p = allSigSame ? 1 : (matches / parents.length) * (1 - pMix);
      value = allSigSame ? "как у родителей" : "унаследован от одного из родителей";
      detail = allSigSame ? "Состав родителей совпадает." : `Кровь одного из родителей (${matches} из ${parents.length}) × шанс, что смешения не будет (${Math.round((1 - pMix) * 100)}%).`;
    } else {
      p = pMix;
      value = c.comp.length > 1 ? "смесь крови родителей" : "не совпадает с родителями";
      detail = `Смешение: ${mixWhy}.`;
    }
    add({ key: "comp", label: parents.length > 2 ? "Состав крови (3 родителя)" : "Состав крови", value, p, detail });

    // совместимость
    if (pairRules.length) {
      const h = pairRules.reduce((n, x) => n * clamp(x.rule.healthyChance, 0, 100) / 100, 1);
      const weak = c.condition !== "Здоров";
      add({
        key: "health",
        label: "Совместимость родителей",
        value: weak ? "Ослаблен" : "Здоров",
        p: weak ? 1 - h : h,
        detail: `Шанс здорового потомка у этой пары кровей — ${Math.round(h * 100)}%.`,
      });
    }
  }

  /* ---------- раса (учитывается всегда: и у основателей, и у потомков) ---------- */
  {
    const parts = c.comp.filter((x) => x.percent > 0);
    let p = 1;
    const names: string[] = [];
    parts.forEach((part) => {
      const s = sp(part.speciesId);
      const list = s ? raceShareList(s) : [];
      const entry = part.race ? list.find((x) => x.race === part.race) : undefined;
      // раса не задана / нет в списке рас вида — доля 100% (не снижает шанс), но фактор всё равно показываем
      const share = entry ? entry.percent / 100 : 1;
      p *= share;
      const who = `${part.race || "раса не указана"} (${s?.single ?? "?"})`;
      names.push(`${who} — ${entry ? `${Math.round(entry.percent * 10) / 10}%` : "100%"}`);
    });
    const inherited = parents.length > 0;
    add({
      key: "race",
      label: parts.length > 1 ? "Расы химеры" : "Раса",
      value: parts.map(label).join(" + ") || "—",
      p,
      detail: `Доля расы внутри вида: ${names.join("; ") || "—"}.${parts.length > 1 ? " Для химеры учитывается совпадение всех компонентов." : ""}${inherited ? " Учитывается и у потомков — наравне с наследованием состава." : ""}`,
    });
  }

  /* ---------- насыщенность и редкость крови ---------- */
  const freq = bloodShare(ms, c.blood);
  let pBlood = freq;
  let bloodDetail = `Доля ${c.blood} среди особей вида «${ms?.single ?? "?"}» — ${Math.round(freq * 1000) / 10}%.`;
  if (parents.length) {
    const inh = parents.length === 2 ? 0.6 : 0.7;
    const frac = parents.filter((x) => x.blood === c.blood).length / parents.length;
    pBlood = inh * frac + (1 - inh) * freq;
    bloodDetail += ` Родители с такой же кровью: ${parents.filter((x) => x.blood === c.blood).length} из ${parents.length} (наследование ${Math.round(inh * 100)}%).`;
  }
  add({ key: "blood", label: "Насыщенность крови", value: c.blood, p: pBlood, detail: bloodDetail });

  /* ---------- градиент ---------- */
  const anyVisc = shares.some((x) => sp(x.speciesId)?.viscosityEnabled);
  if (c.gradient && anyVisc && ms) {
    const pg = clamp(ms.gradientChance * (0.35 + (c.viscosity / 10) * 0.65), 0, 100) / 100;
    const inherit = parents.length ? parents.filter((x) => x.gradient).length / parents.length : 0;
    const p = pg + (1 - pg) * (1 - (ms.colorBlendChance ?? 0) / 100) * inherit;
    add({
      key: "gradient",
      label: "Градиент крови",
      value: "есть",
      p,
      detail: `Базовый шанс градиента при вязкости ${c.viscosity}/10 — ${Math.round(pg * 100)}%${inherit ? "; родители с градиентом повышают шанс" : ""}.`,
    });
  }

  /* ---------- факты ---------- */
  const lookupChance = (f: { id: string }) => {
    for (const s of state.species) {
      const x = s.facts.find((q) => q.id === f.id);
      if (x) return x.chance;
    }
    for (const r of state.pairRules) {
      const x = r.facts.find((q) => q.id === f.id);
      if (x) return x.chance;
    }
    return 50;
  };
  c.facts.forEach((f) => {
    const sources: number[] = [];
    parents.forEach((par) => {
      if (par.facts.some((q) => q.id === f.id)) sources.push(lookupChance(f) / 100);
    });
    shares.forEach((sh) => {
      sp(sh.speciesId)?.facts.forEach((q) => {
        if (q.id === f.id) sources.push((q.chance * (parents.length ? 0.25 : 1) * (sh.percent / 100)) / 100);
      });
    });
    pairRules.forEach(({ rule }) => {
      rule.facts.forEach((q) => {
        if (q.id === f.id) sources.push(q.chance / 100);
      });
    });
    if (!sources.length) return; // добавлен вручную — вероятность не определена
    const p = 1 - sources.reduce((n, x) => n * (1 - clamp(x, 0, 1)), 1);
    add({
      key: `fact-${f.id}`,
      label: f.sentiment === "negative" ? "Негативный факт" : f.sentiment === "positive" ? "Позитивный факт" : "Факт",
      value: f.text,
      p,
      detail: f.source ? `Источник: ${f.source}.` : undefined,
    });
  });

  const total = factors.reduce((n, f) => n * f.p, 1);
  const p = Math.max(total, 1e-9);
  return { p, factors, tier: impossible ? { label: "Вне правил", short: "ВНЕ ПРАВИЛ", color: "#ff7770" } : tierFor(p), impossible };
}

/** Редкость всех персонажей разом (для древа и списков). */
export function birthChanceMap(state: AppState): Map<string, BirthChance> {
  return new Map(state.characters.map((c) => [c.id, birthChance(state, c)]));
}
