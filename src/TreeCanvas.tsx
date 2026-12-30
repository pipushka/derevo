import { memo, useEffect, useMemo, useRef } from "react";
import { LABEL_H, NODE_H, NODE_W, PLATE_H, type Layout } from "./layout";
import type { AppState, Character } from "./types";
import { clamp, fullName, plateBackground, speciesLabel, textOn } from "./utils";
import { kinshipNetworkIds } from "./kinship";
import { birthChanceMap, formatPercent } from "./rarity";

export interface View {
  x: number;
  y: number;
  s: number;
}

interface ContentProps {
  chars: Character[];
  state: AppState;
  layout: Layout;
  s: number;
  selectedId: string | null;
  lineage: Set<string> | null;
  matches: Set<string> | null;
}

// Линии намеренно строгие: только прямые горизонтальные и вертикальные
// сегменты с прямыми углами. Никаких кривых Безье и «верёвочных» изгибов.
const EDGE = "#A7AAA5";
const PARTNER_EDGE = "#B9B7AD";
const PLUS_COLOR = "#D8D5CC";

const TreeContent = memo(function TreeContent({ chars, state, layout, s, selectedId, lineage, matches }: ContentProps) {
  const R = Math.round;
  const N = (value: number) => Number((value * s).toFixed(2));
  const lineWidth = Math.max(0.75, 1.15 * s);
  const dimmed = (id: string) => (selectedId !== null && lineage !== null && !lineage.has(id)) || (matches !== null && !matches.has(id));
  // Линии остаются серыми и видимыми всегда, даже если один из концов
  // не является родственником выбранного персонажа.
  const edgeOpacity = (ids: string[]) => ids.every((id) => !dimmed(id)) ? 0.85 : 0.45;
  const paths: React.ReactNode[] = [];
  const plus = (x: number, y: number, key: string, opacity: number) => (
    <text key={key} x={N(x)} y={N(y)} textAnchor="middle" dominantBaseline="central"
      fill={PLUS_COLOR} fontSize={Math.max(8, 11 * s)} fontWeight="700"
      stroke="#323232" strokeWidth={Math.max(0.6, 0.9 * s)} paintOrder="stroke" opacity={opacity}>+</text>
  );
  const orthogonal = (key: string, d: string, color: string, opacity: number, dashed = false) => (
    <path key={key} d={d} fill="none" stroke={color} strokeWidth={lineWidth}
      strokeDasharray={dashed ? `${N(5)} ${N(3.5)}` : undefined}
      strokeLinecap="butt" strokeLinejoin="miter" opacity={opacity} />
  );

  const segPath = (segments: [number, number, number, number][]) =>
    segments.map(([x1, y1, x2, y2]) => `M${N(x1)} ${N(y1)}L${N(x2)} ${N(y2)}`).join(" ");

  // Партнёрские связи: «+» между партнёрами и (для разных рядов / не соседей)
  // прямоугольная пунктирная трасса по свободным проходам.
  layout.partnerLinks.forEach((link) => {
    const key = [link.a, link.b].sort().join("|");
    const opacity = edgeOpacity([link.a, link.b]);
    if (link.segments.length) {
      paths.push(orthogonal(`pair-${key}`, segPath(link.segments), PARTNER_EDGE, opacity, link.dashed));
    }
    if (link.plus) paths.push(plus(link.plus.x, link.plus.y, `plus-${key}`, opacity));
  });

  // Семейные трассы: у каждой семьи собственные дорожки, рассчитанные в layout,
  // поэтому линии разных семей не сливаются и не проходят сквозь чужие карточки.
  layout.familyRoutes.forEach(({ parentIds, childIds, segments }) => {
    paths.push(orthogonal(
      `family-route-${parentIds.join("-")}-${childIds.join("-")}`,
      segPath(segments), EDGE, edgeOpacity([...parentIds, ...childIds]),
    ));
  });

  const chances = useMemo(() => birthChanceMap(state), [state]);
  const labelSize = Math.max(6, 10.5 * s);
  const nameSize = Math.max(7, 16 * s);
  return (
    <>
      <svg
        style={{ position: "absolute", left: 0, top: 0, overflow: "visible", pointerEvents: "none" }}
        width={R(layout.width * s)}
        height={R(layout.height * s)}
      >
        {paths}
      </svg>
      {chars.map((c) => {
        const p = layout.pos[c.id];
        if (!p) return null;
        const sel = c.id === selectedId;
        const chance = chances.get(c.id);
        return (
          <div
            key={c.id}
            data-node={c.id}
            style={{
              position: "absolute",
              left: R(p.x * s),
              top: R(p.y * s),
              width: R(NODE_W * s),
              height: R(NODE_H * s),
              opacity: dimmed(c.id) ? 0.2 : 1,
              cursor: "pointer",
              zIndex: sel ? 5 : 1,
              transition: "opacity .15s",
              userSelect: "none",
            }}
          >
            <div
              style={{
                height: R(LABEL_H * s),
                fontSize: labelSize,
                lineHeight: `${R(LABEL_H * s)}px`,
                display: "flex",
                justifyContent: "space-between",
                color: "#e8e4e3",
                fontWeight: 500,
                letterSpacing: "0.03em",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                textTransform: "uppercase",
              }}
            >
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>
                {speciesLabel(c, state.species)} <span style={{ color: "#ffb3af" }}>{c.blood}</span>
              </span>
              {chance && (
                <span
                  title={`Шанс родиться таким: ${chance.impossible ? "≈0%" : formatPercent(chance.p)} · ${chance.tier.label}`}
                  style={{ flexShrink: 0, marginLeft: R(4 * s), color: chance.tier.color, fontWeight: 700 }}
                >
                  ◆ {chance.impossible ? "≈0%" : formatPercent(chance.p)}
                </span>
              )}
            </div>
            <div
              style={{
                height: R(PLATE_H * s),
                background: plateBackground(c),
                color: textOn(c.color),
                display: "flex",
                alignItems: "center",
                padding: `0 ${R(8 * s)}px`,
                fontSize: nameSize,
                fontWeight: 700,
                textTransform: "uppercase",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                boxShadow: sel ? `0 0 0 ${Math.max(2, R(2 * s))}px #fff, 0 0 ${R(18 * s)}px ${R(4 * s)}px rgba(190,205,196,.55)` : "none",
              }}
              title={fullName({ ...c, surname: "" })}
            >
              <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{c.name}</span>
            </div>
          </div>
        );
      })}
    </>
  );
});

interface Props {
  state: AppState;
  characters: Character[];
  layout: Layout;
  view: View;
  setView: (f: (v: View) => View) => void;
  selectedId: string | null;
  search: string;
  onNodeClick: (id: string) => void;
  onEmptyClick: () => void;
}

export default function TreeCanvas({ state, characters, layout, view, setView, selectedId, search, onNodeClick, onEmptyClick }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; vx: number; vy: number; moved: boolean; node: string | null } | null>(null);

  const lineage = useMemo(
    () => (selectedId && state.characters.some((character) => character.id === selectedId) ? kinshipNetworkIds(state.characters, selectedId) : null),
    [state.characters, selectedId],
  );
  const matches = useMemo(() => {
    const q = search.trim().toLocaleLowerCase("ru");
    if (!q) return null;
    return new Set(
      characters
        .filter((c) => `${c.name} ${c.surname} ${speciesLabel(c, state.species)}`.toLocaleLowerCase("ru").includes(q))
        .map((c) => c.id),
    );
  }, [search, characters, state.species]);

  useEffect(() => {
    const el = ref.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left, my = e.clientY - rect.top;
      setView((v) => {
        const s2 = clamp(v.s * (e.deltaY < 0 ? 1.1 : 1 / 1.1), 0.25, 2.2);
        const k = s2 / v.s;
        return { s: s2, x: mx - (mx - v.x) * k, y: my - (my - v.y) * k };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [setView]);

  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const node = (e.target as HTMLElement).closest("[data-node]")?.getAttribute("data-node") || null;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false, node };
    ref.current!.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) > 5) d.moved = true;
    if (d.moved) setView((v) => ({ ...v, x: d.vx + dx, y: d.vy + dy }));
  };
  const up = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (d.moved) return;
    if (d.node) onNodeClick(d.node);
    else onEmptyClick();
  };

  return (
    <div
      ref={ref}
      className="canvas-bg absolute inset-0 cursor-grab touch-none overflow-hidden active:cursor-grabbing"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => (drag.current = null)}
    >
      <div style={{ position: "absolute", left: 0, top: 0, transform: `translate(${Math.round(view.x)}px, ${Math.round(view.y)}px)` }}>
        <TreeContent
          chars={characters}
          state={state}
          layout={layout}
          s={view.s}
          selectedId={selectedId}
          lineage={lineage}
          matches={matches}
        />
      </div>
      {!characters.length && (
        <div className="pointer-events-none absolute left-1/2 top-1/2 w-[min(380px,80%)] -translate-x-1/2 -translate-y-1/2 text-center">
          <div className="text-[22px] font-bold uppercase">В этом древе пока нет персонажей</div>
          <div className="mt-2 text-[13px] uppercase leading-relaxed text-[#9c9998]">
            Добавьте персонажа выбранного вида или переключитесь на общее древо. Двигайте древо, зажав левую кнопку мыши.
          </div>
        </div>
      )}
    </div>
  );
}
