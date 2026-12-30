import { useMemo, useState } from "react";
import { COLOR_MIX_DEFAULT } from "./data";
import {
  COLOR_MIX_GRADIENT_ORDERS,
  COLOR_MIX_MODES,
  COLOR_MIX_SCOPES,
  COLOR_MIX_TONES,
  COLOR_MIX_WEIGHTS,
  finishColorMix,
  mixColorsByRule,
} from "./colorMix";
import type { Character, ColorMixRule } from "./types";
import { normColor, plateBackground } from "./utils";
import { Field, Section } from "./ui";

const slider = "inp !p-0";

function Preview({ rule, colorA, colorB }: { rule: ColorMixRule; colorA: string; colorB: string }) {
  const [seed, setSeed] = useState(0);
  const [a, setA] = useState(normColor(colorA, "#ff6f69"));
  const [b, setB] = useState(normColor(colorB, "#4f7fe0"));
  const samples = useMemo(() => {
    const pa = { color: a, color2: a, gradient: false } as Character;
    const pb = { color: b, color2: b, gradient: false } as Character;
    return Array.from({ length: 6 }, () => {
      const wA = 0.25 + Math.random() * 0.5;
      // для пробы всегда показываем итог, даже если выбран режим «как обычно»
      const probe: ColorMixRule = rule.mode === "default" ? { ...rule, mode: "blend" } : rule;
      return finishColorMix(mixColorsByRule([pa, pb], probe, wA, true), probe);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rule, a, b, seed]);
  return (
    <div className="sm:col-span-2 border border-[#555] bg-[#303030] p-3">
      <div className="mb-2 flex flex-wrap items-center gap-3 text-[12px] uppercase">
        <span className="font-bold text-[#d6a3a0]">Проба</span>
        <label className="flex items-center gap-1.5">
          Родитель 1
          <input type="color" value={a} onChange={(e) => setA(e.target.value)} className="h-7 w-9 cursor-pointer border border-[#666] bg-transparent p-0" />
        </label>
        <label className="flex items-center gap-1.5">
          Родитель 2
          <input type="color" value={b} onChange={(e) => setB(e.target.value)} className="h-7 w-9 cursor-pointer border border-[#666] bg-transparent p-0" />
        </label>
        <button type="button" className="btn btn-sm" onClick={() => setSeed((n) => n + 1)}>
          Перебросить
        </button>
        {rule.mode === "default" && <span className="text-[11px] normal-case text-[#a9a5a4]">в режиме «как обычно» показан сплошной вариант</span>}
      </div>
      <div className="grid grid-cols-6 gap-2">
        {samples.map((s, i) => (
          <div key={i} className="h-12 border border-white/25" style={{ background: plateBackground(s) }} title={s.gradient ? `${s.color} → ${s.color2}` : s.color} />
        ))}
      </div>
    </div>
  );
}

/**
 * Редактор правила смешения цветов. Используется и для вида («все смеси с этим видом»),
 * и для конкретного сочетания видов.
 */
export function ColorMixEditor({
  value,
  onChange,
  variant,
  sampleColors,
}: {
  value?: ColorMixRule;
  onChange: (r: ColorMixRule) => void;
  variant: "species" | "pair";
  sampleColors: [string, string];
}) {
  const rule = value ?? COLOR_MIX_DEFAULT;
  const set = (p: Partial<ColorMixRule>) => onChange({ ...rule, ...p });
  const mode = COLOR_MIX_MODES.find((m) => m.value === rule.mode);
  return (
    <>
      <Section>{variant === "species" ? "Смешение цветов в смесях с этим видом" : "Смешение цветов для этого сочетания"}</Section>
      <label className="flex items-start gap-2 text-[13px] uppercase sm:col-span-2">
        <input type="checkbox" className="mt-0.5" checked={rule.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
        <span>
          {variant === "species" ? "Задать правила цвета для всех смесей с участием этого вида" : "Особое правило цвета для этой пары (приоритетнее правил видов)"}
          <span className="mt-0.5 block text-[11px] normal-case leading-snug text-[#a9a5a4]">
            {variant === "species"
              ? "Правило действует на потомка, если вид входит в его состав или он есть среди видов родителей. Если у вида правило выключено, цвет считается по обычным шансам."
              : "Если выключено — используются правила видов, а при их отсутствии — обычные шансы."}
          </span>
        </span>
      </label>

      {rule.enabled && (
        <>
          <Field label="Способ смешения" className="sm:col-span-2">
            <select className="inp" value={rule.mode} onChange={(e) => set({ mode: e.target.value as ColorMixRule["mode"] })}>
              {COLOR_MIX_MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
            {mode && <div className="mt-1 text-[11px] leading-snug text-[#a9a5a4]">{mode.hint}</div>}
          </Field>

          <Field label="Тон смеси">
            <select className="inp" value={rule.tone} onChange={(e) => set({ tone: e.target.value as ColorMixRule["tone"] })}>
              {COLOR_MIX_TONES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label={`Сила ${rule.tone === "lighten" ? "осветления" : "затемнения"}: ${rule.toneStrength}%`}>
            <input className={slider} type="range" min={0} max={100} disabled={rule.tone === "none"} value={rule.toneStrength} onChange={(e) => set({ toneStrength: Number(e.target.value) })} />
          </Field>

          <Field label="Пропорция родительских цветов">
            <select className="inp" value={rule.weight} onChange={(e) => set({ weight: e.target.value as ColorMixRule["weight"] })}>
              {COLOR_MIX_WEIGHTS.map((w) => (
                <option key={w.value} value={w.value}>
                  {w.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Порядок цветов в градиенте">
            <select className="inp" disabled={rule.mode !== "gradient"} value={rule.gradientOrder} onChange={(e) => set({ gradientOrder: e.target.value as ColorMixRule["gradientOrder"] })}>
              {COLOR_MIX_GRADIENT_ORDERS.map((w) => (
                <option key={w.value} value={w.value}>
                  {w.label}
                </option>
              ))}
            </select>
          </Field>

          <Field label={`Сдвиг насыщенности: ${rule.saturationShift > 0 ? "+" : ""}${rule.saturationShift}`}>
            <input className={slider} type="range" min={-60} max={60} value={rule.saturationShift} onChange={(e) => set({ saturationShift: Number(e.target.value) })} />
          </Field>
          <Field label={`Сдвиг оттенка: ${rule.hueShift > 0 ? "+" : ""}${rule.hueShift}°`}>
            <input className={slider} type="range" min={-90} max={90} value={rule.hueShift} onChange={(e) => set({ hueShift: Number(e.target.value) })} />
          </Field>
          <Field label={`Случайный разброс цвета: ±${rule.jitter}`}>
            <input className={slider} type="range" min={0} max={30} value={rule.jitter} onChange={(e) => set({ jitter: Number(e.target.value) })} />
          </Field>
          <Field label={`Приоритет при конфликте правил: ${rule.priority}/10`}>
            <input className={slider} type="range" min={0} max={10} value={rule.priority} onChange={(e) => set({ priority: Number(e.target.value) })} />
          </Field>

          <Field label="Когда применять" className="sm:col-span-2">
            <select className="inp" value={rule.scope} onChange={(e) => set({ scope: e.target.value as ColorMixRule["scope"] })}>
              {COLOR_MIX_SCOPES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </Field>
          <div className="text-[11px] leading-snug text-[#a9a5a4] sm:col-span-2">
            Если у потомка совпали правила нескольких видов, побеждает вид с большим приоритетом, при равенстве — с большей долей в составе. Правило сочетания видов всегда сильнее правил видов.
            Затемнение и осветление применяются после привязки к зоне насыщенности крови.
          </div>
          <Preview rule={rule} colorA={sampleColors[0]} colorB={sampleColors[1]} />
        </>
      )}
    </>
  );
}
