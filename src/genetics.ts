import type { AppState, CharDraft, CharFact, Character, Component, PairRule, Species } from "./types";
import { BLOOD_LEVELS, DEFAULT_PAIR, SCENT_TRAITS } from "./data";
import { adjustColor, describeColorMix, finishColorMix, mixColorsByRule, resolveColorMix } from "./colorMix";
import {
  blend,
  chance,
  clamp,
  jitterColor,
  normalizeComp,
  pairKey,
  pick,
  primarySpeciesId,
  rnd,
  speciesShares,
  uid,
  bloodColorForLevel,
  randomBloodColor,
  snapToBloodZone,
  clampScent,
  pickRaceWeighted,
} from "./utils";

export function getPairRule(state: AppState, a: string, b: string): PairRule {
  const key = pairKey(a, b);
  return state.pairRules.find((p) => p.key === key) || { key, ...DEFAULT_PAIR, facts: [] };
}

export function weightedBlood(freq: Record<string, number>) {
  const entries = BLOOD_LEVELS.map((g) => ({ g, w: Math.max(0, Number(freq?.[g]) || 0) }));
  const total = entries.reduce((n, e) => n + e.w, 0);
  if (total <= 0) return pick(BLOOD_LEVELS);
  let roll = Math.random() * total;
  for (const e of entries) {
    roll -= e.w;
    if (roll <= 0) return e.g;
  }
  return entries[entries.length - 1].g;
}

export interface RollInput {
  parents: Character[];
  speciesId: string;
  race: string; // "__any__" — случайная раса вида
  blood: string; // "auto" либо конкретная насыщенность
  birthYear?: number;
}

export type RollResult = Pick<
  CharDraft,
  "comp" | "blood" | "color" | "color2" | "gradient" | "viscosity" | "toxicity" | "scent" | "scentIntensity" | "scentPersistence" | "scentTraits" | "facts" | "condition" | "geneticNote" | "birthYear"
>;

const compSig = (c: Component[]) =>
  c
    .map((x) => `${x.speciesId}:${x.race}:${x.percent}`)
    .sort()
    .join("|");

export function rollCharacter(state: AppState, input: RollInput): RollResult {
  const sp = (id: string): Species | undefined => state.species.find((s) => s.id === id);
  const { parents } = input;
  const [A, B] = parents;
  let comp: Component[];
  let healthy = true;
  let dampened = false;
  let wA = 0.5;
  let rule: PairRule | null = null;
  let multiParentRules: PairRule[] = [];
  const notes: string[] = [];

  if (!parents.length) {
    const s = sp(input.speciesId) || state.species[0];
    const race = input.race === "__any__" ? pickRaceWeighted(s) : input.race;
    comp = [{ speciesId: s.id, race, percent: 100 }];
  } else if (parents.length === 1) {
    comp = A.comp.map((c) => ({ ...c }));
  } else if (parents.length === 2) {
    const sa = primarySpeciesId(A);
    const sb = primarySpeciesId(B);
    const same = sa === sb;
    let mix: boolean;
    if (same) {
      mix = compSig(A.comp) !== compSig(B.comp) && chance(sp(sa)?.raceMixChance ?? 50);
    } else {
      rule = getPairRule(state, sa, sb);
      healthy = chance(rule.healthyChance);
      mix = rule.chimeraAllowed && chance(rule.chimeraChance);
    }
    wA = rnd(0.25, 0.75);
    if (mix) {
      comp = normalizeComp([
        ...A.comp.map((c) => ({ ...c, percent: c.percent * wA })),
        ...B.comp.map((c) => ({ ...c, percent: c.percent * (1 - wA) })),
      ]);
      notes.push("Кровь родителей смешалась");
    } else {
      const domA = Math.random() < 0.5;
      comp = (domA ? A : B).comp.map((c) => ({ ...c }));
      wA = domA ? 0.8 : 0.2;
      if (rule && !rule.chimeraAllowed) {
        dampened = true;
        notes.push("Химера невозможна: повторилась кровь одного из родителей, показатели подавлены");
      } else if (!same) {
        notes.push("Химера не образовалась: унаследована кровь одного из родителей");
      }
    }
    if (!healthy) notes.push("Низкая совместимость родительских кровей");
  } else {
    // У мистранцев три биологических родителя. Каждый вносит равную долю
    // наследственного состава; совместимость проверяется для всех пар видов.
    const parentSpecies = parents.map((parent) => primarySpeciesId(parent));
    const pairIndexes: [number, number][] = [];
    for (let i = 0; i < parents.length; i++) {
      for (let j = i + 1; j < parents.length; j++) pairIndexes.push([i, j]);
    }
    multiParentRules = pairIndexes
      .filter(([i, j]) => parentSpecies[i] !== parentSpecies[j])
      .map(([i, j]) => getPairRule(state, parentSpecies[i], parentSpecies[j]));

    const allSameSpecies = parentSpecies.every((id) => id === parentSpecies[0]);
    let mix = false;
    if (allSameSpecies) {
      const signature = compSig(parents[0].comp);
      const hasDifferentComposition = parents.some((parent) => compSig(parent.comp) !== signature);
      mix = hasDifferentComposition && chance(sp(parentSpecies[0])?.raceMixChance ?? 50);
    } else {
      healthy = multiParentRules.every((pairRule) => chance(pairRule.healthyChance));
      const chimeraAllowed = multiParentRules.every((pairRule) => pairRule.chimeraAllowed);
      const chimeraChance = multiParentRules.length
        ? multiParentRules.reduce((sum, pairRule) => sum + pairRule.chimeraChance, 0) / multiParentRules.length
        : 0;
      mix = chimeraAllowed && chance(chimeraChance);
      if (!healthy) notes.push("Низкая совместимость одной или нескольких пар родительских кровей");
      if (!mix) {
        dampened = multiParentRules.some((pairRule) => !pairRule.chimeraAllowed);
        notes.push(dampened
          ? "Химера невозможна для одной из пар видов: унаследован состав одного родителя"
          : "Химера не образовалась: унаследован состав одного родителя");
      }
    }
    if (mix) {
      const share = 1 / parents.length;
      comp = normalizeComp(parents.flatMap((parent) => parent.comp.map((part) => ({ ...part, percent: part.percent * share }))));
      notes.push("Кровь трёх родителей смешалась в равных долях");
    } else {
      comp = pick(parents).comp.map((part) => ({ ...part }));
    }
  }

  const mainId = primarySpeciesId({ comp });
  const ms = sp(mainId) || state.species[0];
  const shares = speciesShares(comp);

  /* насыщенность */
  const forced = input.blood && input.blood !== "auto" ? input.blood : "";
  let blood: string;
  if (forced && !parents.length) blood = forced;
  else if (parents.length) blood = chance(parents.length === 2 ? 60 : 70) ? pick(parents).blood : weightedBlood(ms.bloodFreq);
  else blood = weightedBlood(ms.bloodFreq);
  if (forced && parents.length) blood = forced;

  /* консистенция */
  const mixNum = (key: "viscosity" | "toxicity") => {
    if (parents.length === 1) return A[key];
    if (parents.length === 2) return A[key] * wA + B![key] * (1 - wA);
    return parents.reduce((sum, parent) => sum + parent[key], 0) / parents.length;
  };
  const anyVisc = shares.some((s) => sp(s.speciesId)?.viscosityEnabled);
  let viscosity = 0;
  if (anyVisc) {
    const base = parents.length ? mixNum("viscosity") : ms.viscosity;
    viscosity = clamp(Math.round(base + rnd(-ms.viscosityRandom, ms.viscosityRandom)), 0, 10);
  }
  const tBase = parents.length ? mixNum("toxicity") : ms.toxicity;
  let toxicity = clamp(Math.round(tBase + rnd(-ms.toxicityRandom, ms.toxicityRandom)), 0, 10);
  if (dampened) {
    viscosity = Math.round(viscosity * 0.6);
    toxicity = Math.round(toxicity * 0.6);
  }

  /* цвет */
  const pg = anyVisc ? clamp(ms.gradientChance * (0.35 + (viscosity / 10) * 0.65), 0, 100) : 0;
  let color: string, color2: string, gradient = false;
  const eff = (p: Character) => (p.gradient ? blend(p.color, p.color2, 0.5) : p.color);
  const hasZones = !!ms.bloodRanges?.[blood.replace(/[+-]$/, "") as "R" | "RE" | "E"];
  const colorRule = resolveColorMix(state, parents, comp);
  const ruleOwnsColor = !!colorRule && colorRule.rule.mode !== "default";
  const gradeColor = hasZones ? randomBloodColor(ms, blood) : bloodColorForLevel(ms, blood);
  if (!parents.length) {
    color = hasZones ? gradeColor : jitterColor(gradeColor, 12);
    color2 = jitterColor(blend(gradeColor, "#e9d5d3", 0.45), 10);
    gradient = chance(pg);
  } else if (parents.length === 1) {
    color = jitterColor(A.color, 8);
    color2 = jitterColor(A.color2 || A.color, 8);
    gradient = A.gradient;
  } else if (colorRule && colorRule.rule.mode !== "default") {
    // Настроенное правило смешения цветов (вид или сочетание видов) полностью заменяет шансы вида.
    ({ color, color2, gradient } = mixColorsByRule(parents, colorRule.rule, wA, anyVisc));
  } else if (parents.length === 2) {
    const dom = wA >= 0.5 ? A : B;
    if (chance(pg)) {
      gradient = true;
      color = jitterColor(wA >= 0.5 ? A.color : B.color, 6);
      color2 = jitterColor(wA >= 0.5 ? (B.gradient ? B.color2 : B.color) : (A.gradient ? A.color2 : A.color), 6);
    } else if (chance(ms.colorBlendChance)) {
      color = jitterColor(blend(eff(A), eff(B), 1 - wA), 8);
      color2 = color;
    } else {
      color = jitterColor(dom.color, 6);
      color2 = jitterColor(dom.color2 || dom.color, 6);
      gradient = dom.gradient && anyVisc;
    }
  } else {
    const averageColor = (getColor: (parent: Character) => string) =>
      parents.slice(1).reduce((mixed, parent, index) => blend(mixed, getColor(parent), 1 / (index + 2)), getColor(parents[0]));
    const allColor = averageColor((parent) => parent.color);
    const allColor2 = averageColor((parent) => parent.gradient ? parent.color2 : parent.color);
    if (chance(pg)) {
      gradient = true;
      color = jitterColor(allColor, 6);
      color2 = jitterColor(allColor2, 6);
    } else if (chance(ms.colorBlendChance)) {
      color = jitterColor(allColor, 8);
      color2 = color;
    } else {
      const dominant = pick(parents);
      color = jitterColor(dominant.color, 6);
      color2 = jitterColor(dominant.color2 || dominant.color, 6);
      gradient = dominant.gradient && anyVisc;
    }
  }

  // Градация насыщенности задаёт допустимый участок спектра: если унаследованный цвет
  // выходит за его пределы, он сдвигается к ближайшей допустимой границе.
  // Для старых видов без настроенных спектров сохраняется прежнее мягкое смешивание.
  if (colorRule && parents.length > 1 && colorRule.rule.mode === "default" && colorRule.rule.hueShift) {
    color = adjustColor(color, colorRule.rule, { hue: true, tone: false });
    color2 = adjustColor(color2, colorRule.rule, { hue: true, tone: false });
  }
  if (parents.length) {
    if (hasZones) {
      color = snapToBloodZone(ms, blood, color);
      color2 = gradient ? snapToBloodZone(ms, blood, color2 || color) : color;
    } else if (!ruleOwnsColor) {
      color = jitterColor(blend(color, gradeColor, 0.22), 5);
      color2 = gradient ? jitterColor(blend(color2 || color, gradeColor, 0.16), 5) : color;
    }
  }

  // Тональная коррекция (затемнение / осветление / насыщенность) идёт после привязки к зоне крови,
  // чтобы зона не «съедала» результат.
  if (colorRule && parents.length > 1) {
    ({ color, color2 } = finishColorMix({ color, color2, gradient }, colorRule.rule));
    notes.push(`Цвет смешан по правилу: ${colorRule.source} (${describeColorMix(colorRule.rule)})`);
  }

  /* запах */
  const scentPool = ms.scents.length ? ms.scents : [""];
  let scent: string;
  if (parents.length && chance(88)) {
    const list = parents.map((p) => p.scent).filter(Boolean);
    scent = list.length
      ? parents.length === 2 && list.length === 2
        ? (Math.random() < wA ? list[0] : list[1])
        : pick(list)
      : pick(scentPool);
  } else scent = pick(scentPool);

  // интенсивность и стойкость: средневзвешенное родителей либо базовые значения вида, плюс разброс
  const scentScale = (key: "scentIntensity" | "scentPersistence", base: number | undefined, spread: number | undefined) => {
    const own = clampScent(base, 3);
    const spr = spread ?? 1;
    let v: number;
    if (parents.length === 1) v = clampScent(A[key], own);
    else if (parents.length === 2) v = clampScent(A[key], own) * wA + clampScent(B![key], own) * (1 - wA);
    else if (parents.length > 2) v = parents.reduce((n, p) => n + clampScent(p[key], own), 0) / parents.length;
    else v = own;
    return clampScent(v + rnd(-spr, spr), own);
  };
  let scentIntensity = scentScale("scentIntensity", ms.scentIntensity, ms.scentIntensityRandom);
  let scentPersistence = scentScale("scentPersistence", ms.scentPersistence, ms.scentPersistenceRandom);
  if (dampened) {
    scentIntensity = Math.max(1, Math.round(scentIntensity * 0.7));
    scentPersistence = Math.max(1, Math.round(scentPersistence * 0.7));
  }
  const traitPool = ms.scentTraits?.length ? ms.scentTraits : SCENT_TRAITS;
  let scentTraits: string[] = [];
  if (parents.length) {
    const inherited = Array.from(new Set(parents.flatMap((p) => p.scentTraits || [])));
    scentTraits = inherited.filter(() => chance(65));
    if (!scentTraits.length && inherited.length) scentTraits = [pick(inherited)];
  }
  if (!scentTraits.length) {
    const count = Math.random() < 0.35 && traitPool.length > 1 ? 2 : 1;
    const bag = [...traitPool];
    while (scentTraits.length < count && bag.length) scentTraits.push(bag.splice(Math.floor(Math.random() * bag.length), 1)[0]);
  }

  /* факты */
  const facts: CharFact[] = [];
  const seen = new Set<string>();
  const add = (f: CharFact) => {
    const k = f.text.trim().toLowerCase();
    if (!k || seen.has(k)) return;
    seen.add(k);
    facts.push(f);
  };
  const lookupChance = (f: CharFact) => {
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
  parents.forEach((p) => p.facts.forEach((f) => chance(lookupChance(f)) && add({ ...f })));
  shares.forEach((sh) => {
    const s = sp(sh.speciesId);
    s?.facts.forEach((f) => {
      const factor = parents.length ? 0.25 : 1;
      if (chance(f.chance * factor * (sh.percent / 100))) add({ id: f.id, text: f.text, sentiment: f.sentiment, source: s.single.toUpperCase() });
    });
  });
  if (rule) {
    const sa = sp(primarySpeciesId(A))?.single.toUpperCase();
    const sb = sp(primarySpeciesId(B))?.single.toUpperCase();
    rule.facts.forEach((f) => chance(f.chance) && add({ id: f.id, text: f.text, sentiment: f.sentiment, source: `${sa}×${sb}` }));
    if (!healthy && chance(rule.debuffChance)) {
      add({ id: uid("d"), text: "Нестабильная кровь (несовместимость родителей)", sentiment: "negative", source: `${sa}×${sb}` });
    }
  }
  multiParentRules.forEach((pairRule) => {
    const [saId, sbId] = pairRule.key.split("|");
    const sa = sp(saId)?.single.toUpperCase() || saId;
    const sb = sp(sbId)?.single.toUpperCase() || sbId;
    pairRule.facts.forEach((fact) => chance(fact.chance) && add({ id: fact.id, text: fact.text, sentiment: fact.sentiment, source: `${sa}×${sb}` }));
    if (!healthy && chance(pairRule.debuffChance)) {
      add({ id: uid("d"), text: "Нестабильная кровь (несовместимость родителей)", sentiment: "negative", source: `${sa}×${sb}` });
    }
  });

  /* год рождения */
  const years = parents.map((p) => p.birthYear).filter((y): y is number => typeof y === "number");
  const birthYear = years.length ? Math.round(years.reduce((a, b) => a + b, 0) / years.length + rnd(20, 32)) : input.birthYear;

  return {
    comp,
    blood,
    color,
    color2,
    gradient,
    viscosity,
    toxicity,
    scent,
    scentIntensity,
    scentPersistence,
    scentTraits,
    facts,
    condition: healthy ? "Здоров" : "Ослаблен",
    geneticNote: notes.join(". "),
    birthYear,
  };
}
