import { useRef, useState } from "react";
import { BLOOD_LEVELS, SCENT_TRAITS, equalRaceShares, makeSpecies } from "./data";
import { getPairRule } from "./genetics";
import type { AppState, BloodColorRange, BloodGrade, Fact, PairRule, Sentiment, Species } from "./types";
import { bloodColorForLevel, bloodRangeGradient, clamp, colorAtBloodRange, integerRaceShares, normColor, pairKey, raceShareList, uid } from "./utils";
import { Field, Modal, NumberInput, Section, TraitChips } from "./ui";

function FactRows({ facts, onChange, hint }: { facts: Fact[]; onChange: (f: Fact[]) => void; hint: string }) {
  const upd = (i: number, p: Partial<Fact>) => onChange(facts.map((f, k) => (k === i ? { ...f, ...p } : f)));
  return (
    <div className="sm:col-span-2">
      <div className="mb-2 text-[12px] leading-snug text-[#a9a5a4]">{hint}</div>
      {facts.map((f, i) => (
        <div key={f.id} className="mb-2 grid grid-cols-[1fr_120px_70px_auto] gap-2">
          <input className="inp" value={f.text} placeholder="Текст особенности" onChange={(e) => upd(i, { text: e.target.value })} />
          <select className="inp" value={f.sentiment} onChange={(e) => upd(i, { sentiment: e.target.value as Sentiment })}>
            <option value="positive">Положит.</option>
            <option value="neutral">Нейтрал.</option>
            <option value="negative">Негатив.</option>
          </select>
          <input
            className="inp"
            type="number"
            min={0}
            max={100}
            title="Шанс, %"
            value={f.chance}
            onChange={(e) => upd(i, { chance: clamp(Number(e.target.value) || 0, 0, 100) })}
          />
          <button className="btn btn-sm btn-danger" onClick={() => onChange(facts.filter((_, k) => k !== i))}>
            ×
          </button>
        </div>
      ))}
      <button className="btn btn-sm" onClick={() => onChange([...facts, { id: uid("f"), text: "", sentiment: "neutral", chance: 30 }])}>
        ＋ Добавить факт
      </button>
      <span className="ml-2 text-[11px] text-[#8d8a89]">шанс — справа от типа, %</span>
    </div>
  );
}

/**
 * Большая полоса спектра: захватываемые маркеры «−» и «+» можно перетаскивать по всему диапазону (0–100%).
 * Область между маркерами подсвечивается, всё остальное слегка затемняется.
 */
function SpectrumBar({ range, onChange }: { range: BloodColorRange; onChange: (patch: Partial<BloodColorRange>) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const active = useRef<"minus" | "plus" | null>(null);
  const posFrom = (clientX: number) => {
    const rect = ref.current!.getBoundingClientRect();
    return Math.round(clamp(((clientX - rect.left) / rect.width) * 100, 0, 100) * 2) / 2;
  };
  const apply = (which: "minus" | "plus", pos: number) =>
    onChange(which === "minus" ? { minusPosition: pos } : { plusPosition: pos });
  const lo = Math.min(range.minusPosition, range.plusPosition);
  const hi = Math.max(range.minusPosition, range.plusPosition);
  // Крупные маркеры-«окна»: широкая рамка захватывает заметный участок спектра,
  // цвет внутри остаётся видимым, а «−»/«+» вынесены на крупные плашки сверху и снизу.
  const handle = (which: "minus" | "plus") => {
    const pos = which === "minus" ? range.minusPosition : range.plusPosition;
    const isMinus = which === "minus";
    const frame = isMinus ? "border-white" : "border-black";
    const badge = isMinus ? "bg-white text-black" : "bg-black text-white";
    return (
      <div
        key={which}
        className="pointer-events-none absolute top-0 z-10 h-full w-[clamp(72px,12%,120px)] -translate-x-1/2"
        style={{ left: `${pos}%` }}
      >
        <div className={`relative flex h-full flex-col justify-between border-[5px] ${frame} shadow-[0_0_0_2px_rgba(255,255,255,0.35),0_0_0_4px_rgba(0,0,0,0.45)]`}>
          <div className={`flex h-9 items-center justify-center text-[30px] font-black leading-none ${badge}`}>{isMinus ? "−" : "+"}</div>
          <div className={`absolute inset-y-9 left-1/2 w-px -translate-x-1/2 ${isMinus ? "bg-white/80" : "bg-black/80"}`} />
          <div className={`flex h-9 items-center justify-center text-[30px] font-black leading-none ${badge}`}>{isMinus ? "−" : "+"}</div>
        </div>
      </div>
    );
  };
  return (
    <div className="px-14">
      <div
        ref={ref}
        className="relative h-36 cursor-ew-resize touch-none select-none rounded border border-white/40"
        style={{ background: bloodRangeGradient(range) }}
        onPointerDown={(e) => {
          const pos = posFrom(e.clientX);
          const dm = Math.abs(pos - range.minusPosition);
          const dp = Math.abs(pos - range.plusPosition);
          const which = dm < dp || (dm === dp && pos <= range.minusPosition) ? "minus" : "plus";
          active.current = which;
          e.currentTarget.setPointerCapture(e.pointerId);
          apply(which, pos);
        }}
        onPointerMove={(e) => active.current && apply(active.current, posFrom(e.clientX))}
        onPointerUp={() => (active.current = null)}
        onPointerCancel={() => (active.current = null)}
      >
        <div className="pointer-events-none absolute inset-y-0 left-0 bg-black/55" style={{ width: `${lo}%` }} />
        <div className="pointer-events-none absolute inset-y-0 right-0 bg-black/55" style={{ width: `${100 - hi}%` }} />
        <div className="pointer-events-none absolute inset-y-0 border-y-[3px] border-white/80" style={{ left: `${lo}%`, width: `${hi - lo}%` }} />
        {handle("minus")}
        {handle("plus")}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-[#9e9795]">
        <span>0% · начало</span>
        <span>выделено {Math.round((hi - lo) * 10) / 10}% спектра</span>
        <span>конец · 100%</span>
      </div>
    </div>
  );
}

export function SpeciesDialog({
  species,
  index,
  onSave,
  onClose,
}: {
  species: Species;
  index: number;
  onSave: (s: Species) => void;
  onClose: () => void;
}) {
  const [s, setS] = useState<Species>({ ...species, bloodFreq: { ...species.bloodFreq }, facts: species.facts.map((f) => ({ ...f })) });
  const [racesText, setRacesText] = useState(() => species.races.join("\n"));
  const [scentsText, setScentsText] = useState(() => species.scents.join("\n"));
  const set = (p: Partial<Species>) => setS((x) => ({ ...x, ...p }));
  // Не преобразуем текст при каждом нажатии клавиши: иначе завершающий перенос строки
  // сразу удаляется из controlled textarea и курсор перескакивает назад.
  const lines = (v: string) => v.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const raceNames = Array.from(new Set(lines(racesText)));
  const raceVal = (r: string) => (Number.isFinite(Number(s.raceShares?.[r])) ? Number(s.raceShares![r]) : Math.round(100 / (raceNames.length || 1)));
  const draftShares: Record<string, number> = Object.fromEntries(raceNames.map((r) => [r, raceVal(r)]));
  const raceTotal = raceNames.reduce((n, r) => n + raceVal(r), 0);
  const freqTotal = BLOOD_LEVELS.reduce((n, b) => n + (Number(s.bloodFreq[b]) || 0), 0);
  // Для старых сохранений строим начальный диапазон из прежних цветов «−» и «+».
  // После первого изменения все три независимых диапазона сохраняются в новой структуре.
  const legacySpecies = { ...s, bloodRanges: undefined };
  const legacyRange = (grade: BloodGrade): BloodColorRange => ({
    start: bloodColorForLevel(legacySpecies, `${grade}-`),
    end: bloodColorForLevel(legacySpecies, `${grade}+`),
    direction: "forward",
    minusPosition: 0,
    plusPosition: 100,
  });
  const ranges: Record<BloodGrade, BloodColorRange> = {
    R: s.bloodRanges?.R ?? legacyRange("R"),
    RE: s.bloodRanges?.RE ?? legacyRange("RE"),
    E: s.bloodRanges?.E ?? legacyRange("E"),
  };
  const setRange = (grade: BloodGrade, patch: Partial<BloodColorRange>) =>
    set({ bloodRanges: { ...ranges, [grade]: { ...ranges[grade], ...patch } } });
  const previewSpecies: Species = { ...s, bloodRanges: ranges };
  return (
    <Modal
      wide
      kicker="Справочник видов · золотой стандарт"
      title={s.name || "Вид"}
      onClose={onClose}
      footer={
        <>
          <button
            className="btn btn-danger"
            onClick={() => {
              if (confirm("Вернуть параметры вида к исходным (факты сохранятся)?")) {
                const d = makeSpecies(index);
                setS({ ...d, id: s.id, name: s.name, single: s.single, races: lines(racesText), raceShares: equalRaceShares(lines(racesText)), facts: s.facts });
                // Поле рас сохраняется при сбросе остальных параметров вида.
                // Оставляем его исходный текст, включая незавершённый перенос строки.
                setScentsText(d.scents.join("\n"));
              }
            }}
          >
            Сбросить
          </button>
          <div className="flex gap-2">
            <button className="btn" onClick={onClose}>
              Отмена
            </button>
            <button
              className="btn btn-primary"
              onClick={() =>
                onSave({
                  ...s,
                  name: s.name.trim() || "Без названия",
                  single: s.single.trim() || s.name.trim(),
                  races: raceNames,
                  raceShares: integerRaceShares({ races: raceNames, raceShares: draftShares }),
                  scents: lines(scentsText),
                  facts: s.facts.filter((f) => f.text.trim()),
                })
              }
            >
              Сохранить вид
            </button>
          </div>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
        <Section>Основное</Section>
        <Field label="Название (мн. число, для списка)">
          <input className="inp" value={s.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="Название (ед. число, над именем)">
          <input className="inp" value={s.single} onChange={(e) => set({ single: e.target.value })} />
        </Field>
        <Field label="Цвет строки в списке">
          <input className="inp" type="color" value={normColor(s.color)} onChange={(e) => set({ color: e.target.value })} />
        </Field>
        <Section>Цветовые спектры насыщенности</Section>
        <div className="sm:col-span-2 border border-[#5b5b5b] bg-[#2b2b2b] p-3">
          <div className="mb-2 text-[12px] leading-relaxed text-[#c5bfbd]">
            Для каждой градации настрой собственный диапазон между <b>любыми двумя цветами</b> — например, от жёлтого до синего.
            Цвета внутри него смешиваются по цветовому кругу, а положения «−» и «+» можно поставить в любую точку диапазона.
            Направление позволяет выбрать, через какие оттенки пройдёт переход.
          </div>
          <div className="grid grid-cols-1 gap-4">
            {(["R", "RE", "E"] as const).map((grade) => {
              const range = ranges[grade];
              const minusColor = colorAtBloodRange(range, range.minusPosition);
              const plusColor = colorAtBloodRange(range, range.plusPosition);
              return (
                <div key={grade} className="space-y-3 border border-[#56504f] bg-[#33302f] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[14px] font-bold uppercase tracking-[0.12em] text-[#f0c4c0]">Градация {grade}</div>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setRange(grade, { minusPosition: 0, plusPosition: 100 })}
                      title="Поставить «−» в начало, а «+» в конец спектра"
                    >
                      Захватить весь спектр
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <label className="text-[10px] text-[#bdb6b4]">
                      Начало диапазона
                      <input className="inp mt-1 !h-9 !p-1" type="color" value={normColor(range.start)} onChange={(e) => setRange(grade, { start: e.target.value })} />
                      <span className="block font-mono">{range.start.toUpperCase()}</span>
                    </label>
                    <label className="text-[10px] text-[#bdb6b4]">
                      Конец диапазона
                      <input className="inp mt-1 !h-9 !p-1" type="color" value={normColor(range.end)} onChange={(e) => setRange(grade, { end: e.target.value })} />
                      <span className="block font-mono">{range.end.toUpperCase()}</span>
                    </label>
                    <label className="col-span-2 block text-[10px] text-[#bdb6b4]">
                      Путь между оттенками
                      <select className="inp mt-1" value={range.direction} onChange={(e) => setRange(grade, { direction: e.target.value as BloodColorRange["direction"] })}>
                        <option value="forward">Через зелёный / голубой (вперёд)</option>
                        <option value="backward">Через красный / фиолетовый (назад)</option>
                      </select>
                      <span className="mt-1 flex items-center gap-1.5 text-[10px]">
                        <input type="checkbox" checked={!!range.fullTurn} onChange={(e) => setRange(grade, { fullTurn: e.target.checked })} />
                        Добавить полный оборот цветового круга (шире спектр)
                      </span>
                    </label>
                  </div>

                  <SpectrumBar range={range} onChange={(patch) => setRange(grade, patch)} />

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {(["minus", "plus"] as const).map((kind) => {
                      const isMinus = kind === "minus";
                      const pos = isMinus ? range.minusPosition : range.plusPosition;
                      const col = isMinus ? minusColor : plusColor;
                      const key = isMinus ? "minusPosition" : "plusPosition";
                      return (
                        <div key={kind} className="block text-[11px] text-[#ded8d6]">
                          <span className="flex items-center justify-between gap-2">
                            <span>{grade}{isMinus ? "−" : "+"} · положение в спектре</span>
                            <span className="flex items-center gap-1">
                              <input
                                className="inp !h-7 !w-16 !p-1 text-right"
                                type="number"
                                min={0}
                                max={100}
                                step={0.5}
                                value={pos}
                                onChange={(e) => setRange(grade, { [key]: clamp(Number(e.target.value) || 0, 0, 100) })}
                              />
                              <b>%</b>
                            </span>
                          </span>
                          <input className="inp mt-1 !p-0" type="range" min={0} max={100} step={0.5} value={pos} onChange={(e) => setRange(grade, { [key]: Number(e.target.value) })} />
                          <span className="mt-1 flex items-center gap-2">
                            <i className="h-5 w-10 rounded border border-white/30" style={{ background: col }} />
                            <span className="font-mono text-[10px] text-[#aaa3a1]">{col.toUpperCase()}</span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-[10px] uppercase">
                    <div className="border border-white/20 p-1"><span className="mb-1 block">Итог {grade}−</span><div className="h-5" style={{ background: bloodColorForLevel(previewSpecies, `${grade}-`) }} /></div>
                    <div className="border border-white/20 p-1"><span className="mb-1 block">Итог {grade}+</span><div className="h-5" style={{ background: bloodColorForLevel(previewSpecies, `${grade}+`) }} /></div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-3 text-[10px] leading-relaxed text-[#9e9795]">
            Пример: выбери жёлтый в начале и синий в конце, затем поставь R− на 15%, а R+ на 85%. Тогда обе насыщенности получат разные оттенки из одного непрерывного спектра. Знак «+» больше не обязан просто осветлять, а «−» — затемнять: решают выбранные тобой позиции.
          </div>
        </div>
        <Field label="Расы внутри вида (каждая с новой строки)" className="sm:col-span-2">
          <textarea
            className="inp"
            rows={4}
            value={racesText}
            onChange={(e) => setRacesText(e.target.value)}
            placeholder={"Криксперы\nАлкаалиты"}
            spellCheck={false}
          />
        </Field>
        <div className="sm:col-span-2 border border-[#5b5b5b] bg-[#2f2f2f] p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="text-[12px] font-bold uppercase tracking-[0.12em] text-[#f0c4c0]">Проценты рас в виде</div>
            <button
              type="button"
              className="btn btn-sm"
              disabled={!raceNames.length}
              onClick={() => set({ raceShares: equalRaceShares(raceNames) })}
            >
              Разделить поровну
            </button>
          </div>
          {raceNames.length ? (
            <>
              <div className="mb-2 flex h-4 overflow-hidden rounded border border-white/25">
                {raceNames.map((r, i) => (
                  <div
                    key={r}
                    title={`${r}: ${Math.round(raceShareList({ races: raceNames, raceShares: draftShares }).find((x) => x.race === r)?.percent ?? 0)}%`}
                    style={{
                      width: `${raceShareList({ races: raceNames, raceShares: draftShares }).find((x) => x.race === r)?.percent ?? 0}%`,
                      background: `hsl(${(i * 67 + 8) % 360} 45% 55%)`,
                    }}
                  />
                ))}
              </div>
              <div className="space-y-1.5">
                {raceNames.map((r, i) => (
                  <div key={r} className="grid grid-cols-[minmax(80px,1fr)_2fr_72px] items-center gap-2 text-[12px] uppercase">
                    <span className="flex items-center gap-1.5 truncate">
                      <i className="inline-block h-3 w-3 shrink-0 rounded-sm" style={{ background: `hsl(${(i * 67 + 8) % 360} 45% 55%)` }} />
                      <span className="truncate">{r}</span>
                    </span>
                    <input
                      className="inp !p-0"
                      type="range"
                      min={0}
                      max={100}
                      value={raceVal(r)}
                      onChange={(e) => set({ raceShares: { ...draftShares, [r]: Number(e.target.value) } })}
                    />
                    <div className="flex items-center gap-1">
                      <input
                        className="inp !h-8 !p-1 text-right"
                        type="number"
                        min={0}
                        max={100}
                        value={raceVal(r)}
                        onChange={(e) => set({ raceShares: { ...draftShares, [r]: clamp(Number(e.target.value) || 0, 0, 100) } })}
                      />
                      <b>%</b>
                    </div>
                  </div>
                ))}
              </div>
              <div className={`mt-2 text-[11px] ${raceTotal === 100 ? "text-[#9fd8b4]" : "text-[#e6c27a]"}`}>
                Сумма: {raceTotal}%{raceTotal !== 100 && " — при сохранении проценты будут пересчитаны пропорционально до 100%"}
              </div>
              <div className="mt-1 text-[10px] text-[#9e9795]">
                Проценты определяют, как часто раса выпадает при случайном создании персонажа этого вида.
              </div>
            </>
          ) : (
            <div className="text-[11px] text-[#9e9795]">Добавьте расы в поле выше — здесь появятся их проценты.</div>
          )}
        </div>

        <Section>Насыщенность крови — частоты в случайном потомке</Section>
        {BLOOD_LEVELS.map((b) => (
          <Field key={b} label={`${b} · %`}>
            <NumberInput value={Number(s.bloodFreq[b]) || 0} onChange={(n) => set({ bloodFreq: { ...s.bloodFreq, [b]: n } })} />
          </Field>
        ))}
        <div className="text-[11px] text-[#a9a5a4] sm:col-span-2">Сумма: {freqTotal} (значения — веса, нормализуются автоматически)</div>

        <Section>Консистенция</Section>
        <label className="flex items-center gap-2 text-[13px] uppercase sm:col-span-2">
          <input type="checkbox" checked={s.viscosityEnabled} onChange={(e) => set({ viscosityEnabled: e.target.checked })} />
          Предрасположенность к вязкости (даёт градиенты)
        </label>
        <Field label={`Вязкость: ${s.viscosity}/10`}>
          <input className="inp !p-0" type="range" min={0} max={10} value={s.viscosity} onChange={(e) => set({ viscosity: Number(e.target.value) })} />
        </Field>
        <Field label={`Разброс вязкости: ±${s.viscosityRandom}`}>
          <input className="inp !p-0" type="range" min={0} max={10} value={s.viscosityRandom} onChange={(e) => set({ viscosityRandom: Number(e.target.value) })} />
        </Field>
        <Field label={`Токсичность: ${s.toxicity}/10`}>
          <input className="inp !p-0" type="range" min={0} max={10} value={s.toxicity} onChange={(e) => set({ toxicity: Number(e.target.value) })} />
        </Field>
        <Field label={`Разброс токсичности: ±${s.toxicityRandom}`}>
          <input className="inp !p-0" type="range" min={0} max={10} value={s.toxicityRandom} onChange={(e) => set({ toxicityRandom: Number(e.target.value) })} />
        </Field>
        <Field label={`Шанс градиента (при вязкости): ${s.gradientChance}%`}>
          <input className="inp !p-0" type="range" min={0} max={100} value={s.gradientChance} onChange={(e) => set({ gradientChance: Number(e.target.value) })} />
        </Field>
        <Field label={`Шанс смешать цвета родителей: ${s.colorBlendChance}%`}>
          <input className="inp !p-0" type="range" min={0} max={100} value={s.colorBlendChance} onChange={(e) => set({ colorBlendChance: Number(e.target.value) })} />
        </Field>
        <Field label={`Шанс смешения рас внутри вида: ${s.raceMixChance}%`}>
          <input className="inp !p-0" type="range" min={0} max={100} value={s.raceMixChance} onChange={(e) => set({ raceMixChance: Number(e.target.value) })} />
        </Field>
        <Field label="Варианты запаха (с новой строки)">
          <textarea
            className="inp"
            rows={4}
            value={scentsText}
            onChange={(e) => setScentsText(e.target.value)}
            placeholder={"Например, хвоя\nМокрый камень\nМеталл"}
            spellCheck={false}
          />
        </Field>
        <Field label={`Интенсивность запаха: ${s.scentIntensity ?? 3}/5`}>
          <input className="inp !p-0" type="range" min={1} max={5} value={s.scentIntensity ?? 3} onChange={(e) => set({ scentIntensity: Number(e.target.value) })} />
        </Field>
        <Field label={`Разброс интенсивности: ±${s.scentIntensityRandom ?? 1}`}>
          <input className="inp !p-0" type="range" min={0} max={4} value={s.scentIntensityRandom ?? 1} onChange={(e) => set({ scentIntensityRandom: Number(e.target.value) })} />
        </Field>
        <Field label={`Стойкость запаха: ${s.scentPersistence ?? 3}/5`}>
          <input className="inp !p-0" type="range" min={1} max={5} value={s.scentPersistence ?? 3} onChange={(e) => set({ scentPersistence: Number(e.target.value) })} />
        </Field>
        <Field label={`Разброс стойкости: ±${s.scentPersistenceRandom ?? 1}`}>
          <input className="inp !p-0" type="range" min={0} max={4} value={s.scentPersistenceRandom ?? 1} onChange={(e) => set({ scentPersistenceRandom: Number(e.target.value) })} />
        </Field>
        <Field label="Характер запаха — возможные варианты для вида" className="sm:col-span-2">
          <TraitChips options={SCENT_TRAITS} value={s.scentTraits ?? []} onChange={(scentTraits) => set({ scentTraits })} />
          <div className="mt-1 text-[10px] text-[#9e9795]">Новому персонажу вида случайно достаётся 1–2 характера из выбранных; у потомков они наследуются от родителей.</div>
        </Field>

        <Section>Факты крови</Section>
        <FactRows
          facts={s.facts}
          onChange={(facts) => set({ facts })}
          hint="Заготовленные особенности вида. Могут выпасть персонажу при рандоме и передаются потомкам с указанным шансом."
        />
      </div>
    </Modal>
  );
}

export function PairDialog({
  state,
  startA,
  startB,
  onSave,
  onDelete,
  onClose,
}: {
  state: AppState;
  startA?: string;
  startB?: string;
  onSave: (r: PairRule) => void;
  onDelete: (key: string) => void;
  onClose: () => void;
}) {
  const sp = state.species;
  const initialA = startA || sp[0].id;
  const initialB = startB || sp.find((s) => s.id !== initialA)?.id || sp[0].id;
  const [a, setA] = useState(initialA);
  const [b, setB] = useState(initialB);
  const [rule, setRule] = useState<PairRule>(() => getPairRule(state, initialA, initialB));
  const load = (x: string, y: string) => {
    setA(x);
    setB(y);
    const r = getPairRule(state, x, y);
    setRule({ ...r, facts: r.facts.map((f) => ({ ...f })) });
  };
  const set = (p: Partial<PairRule>) => setRule((r) => ({ ...r, ...p }));
  const name = (id: string) => sp.find((s) => s.id === id)?.name || id;
  return (
    <Modal wide kicker="Толерантность к смешиванию" title="Правила смешения кровей" onClose={onClose}>
      <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
        <Field label="Первый вид">
          <select className="inp" value={a} onChange={(e) => load(e.target.value, b)}>
            {sp.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Второй вид">
          <select className="inp" value={b} onChange={(e) => load(a, e.target.value)}>
            {sp.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Шанс здорового потомка, %">
          <NumberInput value={rule.healthyChance} onChange={(n) => set({ healthyChance: n })} />
        </Field>
        <Field label="Шанс дебаффов при нездоровом, %">
          <NumberInput value={rule.debuffChance} onChange={(n) => set({ debuffChance: n })} />
        </Field>
        <Field label="Химеры допустимы?">
          <select className="inp" value={String(rule.chimeraAllowed)} onChange={(e) => set({ chimeraAllowed: e.target.value === "true" })}>
            <option value="true">Да</option>
            <option value="false">Нет — только чистое повторение родителя (статы подавлены)</option>
          </select>
        </Field>
        <Field label="Шанс химеры, %">
          <NumberInput value={rule.chimeraChance} onChange={(n) => set({ chimeraChance: n })} />
        </Field>
        <Section>Факты этой связи (приколы смешения)</Section>
        <FactRows
          facts={rule.facts}
          onChange={(facts) => set({ facts })}
          hint="Особенности, которые могут появиться у потомков именно этой пары видов."
        />
        <div className="sm:col-span-2">
          <button
            className="btn btn-primary"
            onClick={() => {
              if (a === b) return alert("Выберите два разных вида");
              onSave({ ...rule, key: pairKey(a, b), facts: rule.facts.filter((f) => f.text.trim()) });
            }}
          >
            Сохранить сочетание
          </button>
        </div>
        <Section>Заданные правила</Section>
        <div className="sm:col-span-2">
          {state.pairRules.map((r) => {
            const [x, y] = r.key.split("|");
            return (
              <div key={r.key} className="mb-1.5 flex items-center gap-2 border border-[#555] bg-[#333] px-3 py-1.5 text-[13px] uppercase">
                <button className="flex-1 text-left" onClick={() => load(x, y)}>
                  <b>{name(x)}</b> × <b>{name(y)}</b>
                  <span className="ml-2 text-[11px] text-[#a9a5a4]">
                    здоровых {r.healthyChance}% · химера {r.chimeraAllowed ? r.chimeraChance + "%" : "запрещена"} · дебафф {r.debuffChance}%
                  </span>
                </button>
                <button className="btn btn-sm btn-danger" onClick={() => onDelete(r.key)}>
                  ×
                </button>
              </div>
            );
          })}
          {!state.pairRules.length && (
            <div className="text-[12px] text-[#a9a5a4]">
              Правил пока нет. Для незаданных сочетаний: 70% здорового потомка, 45% шанс химеры, 30% дебаффов.
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
