import { useMemo } from "react";
import type { AppState, Character } from "./types";
import { birthChance, formatOneIn, formatPercent } from "./rarity";

/** Блок «Шанс родиться таким» для карточки персонажа: итог, редкость и разбор по факторам. */
export default function BirthChancePanel({ state, char }: { state: AppState; char: Character }) {
  const info = useMemo(() => birthChance(state, char), [state, char]);
  const { tier } = info;
  // шкала редкости: чем шанс меньше, тем полнее полоса (логарифмически, 1 из 10 000 = 100%)
  const meter = Math.min(100, Math.max(4, (Math.log10(1 / info.p) / 4) * 100));
  return (
    <div className="mt-4 border-t border-[#454545] pt-3">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <div className="text-[16px] font-bold uppercase">Шанс родиться таким</div>
        <span className="border px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide" style={{ color: tier.color, borderColor: tier.color }}>
          {tier.label}
        </span>
      </div>
      <div className="flex items-baseline gap-2 uppercase">
        <b className="text-[22px] leading-none" style={{ color: tier.color }}>{info.impossible ? "≈ 0%" : formatPercent(info.p)}</b>
        <span className="text-[13px] text-[#cfcac9]">{info.impossible ? "по текущим правилам не выпадает" : formatOneIn(info.p)}</span>
      </div>
      <div className="mt-2 h-1.5 w-full bg-[#2e2e2e]">
        <div className="h-full" style={{ width: `${meter}%`, background: tier.color }} />
      </div>
      <div className="mt-2 space-y-1.5">
        {info.factors.map((f) => (
          <div key={f.key} className="text-[12px] leading-snug" title={f.detail}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="min-w-0 uppercase">
                <span className="text-[#9c9998]">{f.label}:</span> <b className="break-words">{f.value}</b>
              </span>
              <b className="shrink-0 tabular-nums" style={{ color: f.p < 0.1 ? "#ffb86b" : f.p < 0.4 ? "#e6c27a" : "#a6e3bd" }}>
                {formatPercent(f.p)}
              </b>
            </div>
            {f.detail && <div className="text-[11px] normal-case text-[#8d8a89]">{f.detail}</div>}
          </div>
        ))}
      </div>
      <div className="mt-2 text-[10px] leading-snug text-[#7d7a79]">
        Итог — произведение факторов: состав и раса, редкость насыщенности, совместимость родителей, градиент и выпавшие факты.
        Расчёт по текущим настройкам видов и пар; факты, добавленные вручную, не учитываются.
      </div>
    </div>
  );
}
