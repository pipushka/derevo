import type { AppState, Character, Component, Species } from "./types";
import { BLOOD_LEVELS } from "./data";
import { primarySpeciesId, raceShareList } from "./utils";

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

const bloodShare = (sp: Species | undefined, blood: string) => {
  const total = BLOOD_LEVELS.reduce((n, g) => n + Math.max(0, Number(sp?.bloodFreq?.[g]) || 0), 0);
  if (total <= 0) return 1 / BLOOD_LEVELS.length;
  return Math.max(0, Number(sp?.bloodFreq?.[blood]) || 0) / total;
};

/**
 * Шанс появления такого персонажа на свет — только по «деталям» самого персонажа:
 * вид и раса (доля расы внутри вида) × насыщенность крови (доля насыщенности внутри вида).
 * Родители, то, от кого и с какой вероятностью мог родиться ребёнок, а также факты,
 * градиент и совместимость в расчёте не участвуют.
 */
export function birthChance(state: AppState, c: Character): BirthChance {
  const sp = (id: string) => state.species.find((s) => s.id === id);
  const factors: BirthFactor[] = [];
  let impossible = false;
  const add = (f: BirthFactor) => {
    if (f.p < FLOOR) {
      impossible = true;
      f = { ...f, p: FLOOR };
    }
    factors.push({ ...f, p: Math.min(1, f.p) });
  };

  const ms = sp(primarySpeciesId(c));
  const label = (x: Component) => `${x.race || sp(x.speciesId)?.single || "?"}${x.race ? ` (${sp(x.speciesId)?.single ?? "?"})` : ""}`;

  /* ---------- вид и раса в виде ---------- */
  {
    const parts = c.comp.filter((x) => x.percent > 0);
    let p = 1;
    const names: string[] = [];
    parts.forEach((part) => {
      const s = sp(part.speciesId);
      const list = s ? raceShareList(s) : [];
      const entry = part.race ? list.find((x) => x.race === part.race) : undefined;
      // раса не задана / нет в списке рас вида — доля 100% (шанс не снижает)
      const share = entry ? entry.percent / 100 : 1;
      p *= share;
      const who = `${part.race || "раса не указана"} (${s?.single ?? "?"})`;
      names.push(`${who} — ${entry ? `${Math.round(entry.percent * 10) / 10}%` : "100%"}`);
    });
    add({
      key: "race",
      label: parts.length > 1 ? "Вид и расы химеры" : "Вид и раса",
      value: parts.map(label).join(" + ") || "—",
      p,
      detail: `Доля расы внутри вида: ${names.join("; ") || "—"}.${parts.length > 1 ? " Для химеры перемножаются доли всех компонентов." : ""}`,
    });
  }

  /* ---------- насыщенность в виде ---------- */
  const freq = bloodShare(ms, c.blood);
  add({
    key: "blood",
    label: "Насыщенность крови",
    value: c.blood,
    p: freq,
    detail: `Доля ${c.blood} среди особей вида «${ms?.single ?? "?"}» — ${Math.round(freq * 1000) / 10}%.`,
  });

  const total = factors.reduce((n, f) => n * f.p, 1);
  const p = Math.max(total, 1e-9);
  return { p, factors, tier: impossible ? { label: "Вне правил", short: "ВНЕ ПРАВИЛ", color: "#ff7770" } : tierFor(p), impossible };
}

/** Редкость всех персонажей разом (для древа и списков). */
export function birthChanceMap(state: AppState): Map<string, BirthChance> {
  return new Map(state.characters.map((c) => [c.id, birthChance(state, c)]));
}
