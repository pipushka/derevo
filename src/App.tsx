import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CreateDialog, EditDialog } from "./CharacterDialogs";
import DetailPopup from "./DetailPopup";
import Sidebar from "./Sidebar";
import { PairDialog, SpeciesDialog } from "./SpeciesDialogs";
import TreeCanvas, { type View } from "./TreeCanvas";
import { NODE_H, NODE_W, computeLayout } from "./layout";
import { loadState, parseState, saveState } from "./storage";
import {
  addCharacter,
  deleteCharacter,
  deletePairRule,
  savePairRule,
  updateCharacter,
  updateSpecies,
} from "./store";
import type { AppState, CharDraft } from "./types";
import { clamp, primarySpeciesId, racesForSpecies, speciesShares } from "./utils";

type Dialog =
  | { t: "create"; parents?: string[]; partners?: string[]; speciesId?: string }
  | { t: "edit"; id: string }
  | { t: "species"; id: string }
  | { t: "pairs"; startA?: string; startB?: string }
  | null;

export default function App() {
  const [state, setState] = useState<AppState>(loadState);
  const [view, setViewState] = useState<View>({ x: 60, y: 80, s: 1 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [popupId, setPopupId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [speciesSel, setSpeciesSel] = useState<string | null>(null);
  const [treeSpeciesId, setTreeSpeciesId] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const [box, setBox] = useState({ w: 800, h: 600 });
  const [pendingCenter, setPendingCenter] = useState<string | null>(null);
  const wsRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<number>(0);
  const fitted = useRef(false);

  const setView = useCallback((f: (v: View) => View) => setViewState(f), []);
  // Гибридные персонажи попадают в каждое дерево, в составе которого есть их вид.
  // Режим «Общее древо» по-прежнему включает абсолютно всех персонажей.
  const treeCharacters = useMemo(
    () => treeSpeciesId
      ? state.characters.filter((character) => speciesShares(character.comp).some((part) => part.speciesId === treeSpeciesId))
      : state.characters,
    [state.characters, treeSpeciesId],
  );
  const layout = useMemo(() => computeLayout(treeCharacters, state.species), [treeCharacters, state.species]);

  useEffect(() => saveState(state), [state]);

  useEffect(() => {
    const el = wsRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const showToast = (m: string) => {
    setToast(m);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2200);
  };

  const fit = useCallback(() => {
    if (!treeCharacters.length) return setViewState({ x: 60, y: 80, s: 1 });
    const s = clamp(Math.min((box.w - 60) / layout.width, (box.h - 120) / layout.height), 0.3, 1);
    setViewState({ s, x: (box.w - layout.width * s) / 2, y: Math.max(50, (box.h - layout.height * s) / 2 + 20) });
  }, [box, layout, treeCharacters.length]);

  useEffect(() => {
    if (!fitted.current && box.w > 100 && treeCharacters.length) {
      fitted.current = true;
      fit();
    }
  }, [box, fit, treeCharacters.length]);

  const changeTree = (speciesId: string | null) => {
    if (speciesId === treeSpeciesId) return;
    setTreeSpeciesId(speciesId);
    setSelectedId(null);
    setPopupId(null);
    setViewState({ x: 60, y: 80, s: 1 });
    fitted.current = false;
  };

  const centerOn = useCallback(
    (id: string) => {
      const p = layout.pos[id];
      if (!p) return;
      setViewState((v) => ({ ...v, x: box.w / 2 - (p.x + NODE_W / 2) * v.s, y: box.h / 2 - (p.y + NODE_H / 2) * v.s }));
    },
    [layout, box],
  );

  useEffect(() => {
    if (pendingCenter && layout.pos[pendingCenter]) {
      centerOn(pendingCenter);
      setPendingCenter(null);
    }
  }, [pendingCenter, layout, centerOn]);

  const zoomBy = (k: number) =>
    setViewState((v) => {
      const s2 = clamp(v.s * k, 0.25, 2.2);
      const mx = box.w / 2, my = box.h / 2;
      return { s: s2, x: mx - (mx - v.x) * (s2 / v.s), y: my - (my - v.y) * (s2 / v.s) };
    });

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || dialog) return;
      if (popupId) setPopupId(null);
      else setSelectedId(null);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [popupId, dialog]);

  const onNodeClick = (id: string) => {
    if (selectedId === id) setPopupId(id);
    else {
      setSelectedId(id);
      setPopupId(null);
    }
  };
  const onEmptyClick = () => {
    if (dialog) return;
    // Один щелчок по пустому полю закрывает карточку и снимает подсветку.
    // Раньше popup закрывался отдельно, из-за чего выбранная родословная
    // оставалась затемнённой до второго щелчка.
    if (popupId || selectedId) {
      setPopupId(null);
      setSelectedId(null);
      return;
    }
    setDialog({ t: "create", speciesId: treeSpeciesId || undefined });
  };

  const jump = (id: string) => {
    setSelectedId(id);
    setPopupId(id);
    if (!treeCharacters.some((character) => character.id === id)) {
      setTreeSpeciesId(null);
      fitted.current = false;
      setPendingCenter(id);
    } else {
      centerOn(id);
    }
  };

  const handleCreate = (d: CharDraft) => {
    const r = addCharacter(state, d);
    const created = r.state.characters.find((character) => character.id === r.id);
    if (treeSpeciesId && created && !speciesShares(created.comp).some((part) => part.speciesId === treeSpeciesId)) {
      // Если случайный генетический результат не содержит выбранный вид,
      // показываем новую запись в общем древе, чтобы она не пропала из поля.
      setTreeSpeciesId(null);
      fitted.current = false;
    }
    setState(r.state);
    setDialog(null);
    setSelectedId(r.id);
    setPopupId(null);
    setPendingCenter(r.id);
    showToast("Персонаж добавлен в древо");
  };

  const handleDelete = (id: string) => {
    const kids = state.characters.filter((c) => c.parents.includes(id)).length;
    const msg = kids ? `У персонажа потомков: ${kids}. Удалить и убрать связь с ними?` : "Удалить персонажа?";
    if (!confirm(msg)) return;
    setState(deleteCharacter(state, id));
    setSelectedId(null);
    setPopupId(null);
    showToast("Персонаж удалён");
  };

  const addChild = (id: string) => {
    const c = state.characters.find((x) => x.id === id);
    const parents = c && c.partners.length === 1 ? [id, c.partners[0]] : [id];
    setDialog({ t: "create", parents, speciesId: treeSpeciesId || (c ? primarySpeciesId(c) : undefined) });
  };

  const exportData = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "blood-archive-backup.json";
    a.click();
    URL.revokeObjectURL(url);
    showToast("Файл архива сохранён");
  };
  const importData = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const p = parseState(JSON.parse(String(reader.result)));
        if (!p) throw new Error("bad");
        if (!confirm("Импорт заменит текущие данные в этом браузере. Продолжить?")) return;
        setState(p);
        setSelectedId(null);
        setPopupId(null);
        setSpeciesSel(null);
        setTreeSpeciesId(null);
        fitted.current = false;
        showToast("Архив импортирован");
      } catch {
        alert("Не удалось прочитать архив. Проверьте JSON-файл.");
      }
    };
    reader.readAsText(file);
  };

  const popupChar = popupId ? state.characters.find((c) => c.id === popupId) : null;
  const editChar = dialog?.t === "edit" ? state.characters.find((c) => c.id === dialog.id) : null;
  const speciesIdx = dialog?.t === "species" ? state.species.findIndex((s) => s.id === dialog.id) : -1;

  return (
    <div className="flex h-full flex-col md:flex-row">
      <div className="h-[40vh] shrink-0 md:h-full">
        <Sidebar
          state={state}
          selectedSpeciesId={speciesSel}
          onSelectSpecies={setSpeciesSel}
          onEditSpecies={(id) => setDialog({ t: "species", id })}
          onOpenPairs={(id, secondId) => setDialog({ t: "pairs", startA: id, startB: secondId })}
          onJump={jump}
        />
      </div>

      <main ref={wsRef} className="relative min-h-[420px] min-w-0 flex-1 overflow-hidden">
        <TreeCanvas
          state={state}
          characters={treeCharacters}
          layout={layout}
          view={view}
          setView={setView}
          selectedId={selectedId}
          search={search}
          onNodeClick={onNodeClick}
          onEmptyClick={onEmptyClick}
        />

        <div className="pointer-events-none absolute left-3 right-3 top-3 z-20 flex flex-wrap items-start justify-between gap-2">
          <div className="pointer-events-auto flex max-w-[52%] shrink-0 gap-1 overflow-x-auto rounded border border-[#666] bg-[#292929]/95 p-1 shadow-lg">
            <button
              className={`btn btn-sm shrink-0 ${treeSpeciesId === null ? "btn-primary" : ""}`}
              onClick={() => changeTree(null)}
            >
              Общее древо
            </button>
            {state.species.map((species) => (
              <button
                key={species.id}
                className={`btn btn-sm shrink-0 ${treeSpeciesId === species.id ? "btn-primary" : ""}`}
                style={treeSpeciesId === species.id ? undefined : { borderColor: species.color, color: species.color }}
                onClick={() => changeTree(species.id)}
                title={`Древо: ${species.name}`}
              >
                {species.name}
              </button>
            ))}
          </div>
          <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5">
          <input
            className="inp pointer-events-auto !w-[170px]"
            type="search"
            placeholder="Найти персонажа…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                const q = search.trim().toLocaleLowerCase("ru");
                const f = state.characters.find((c) => `${c.name} ${c.surname}`.toLocaleLowerCase("ru").includes(q));
                if (f) jump(f.id);
              }
            }}
          />
          <button className="btn btn-primary pointer-events-auto" onClick={() => setDialog({ t: "create", speciesId: treeSpeciesId || undefined })}>
            ＋ Персонаж
          </button>
          <div className="pointer-events-auto flex gap-1">
            <button className="btn" onClick={() => zoomBy(1 / 1.2)} title="Уменьшить">
              −
            </button>
            <button className="btn min-w-[58px]" onClick={() => setViewState((v) => ({ ...v, s: 1 }))} title="Масштаб 100%">
              {Math.round(view.s * 100)}%
            </button>
            <button className="btn" onClick={() => zoomBy(1.2)} title="Увеличить">
              ＋
            </button>
            <button className="btn" onClick={fit} title="Показать всё">
              ⌗
            </button>
          </div>
          <button className="btn pointer-events-auto" onClick={exportData}>
            Экспорт
          </button>
          <button className="btn pointer-events-auto" onClick={() => fileRef.current?.click()}>
            Импорт
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              importData(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          </div>
        </div>

        <div className="pointer-events-none absolute bottom-3 left-4 z-10 hidden text-[11px] uppercase tracking-wider text-[#8d8a89] sm:block">
          ЛКМ + тяни — двигать · колесо — масштаб · клик по пустому — новый персонаж · клик по персонажу — выделить, второй клик — карточка
        </div>

        {popupChar && (
          <DetailPopup
            state={state}
            char={popupChar}
            layout={layout}
            view={view}
            box={box}
            onClose={() => setPopupId(null)}
            onAddPartner={(id) => setDialog({ t: "create", partners: [id] })}
            onAddChild={addChild}
            onEdit={(id) => setDialog({ t: "edit", id })}
            onDelete={handleDelete}
            onJump={jump}
          />
        )}
      </main>

      {dialog?.t === "create" && (
        <CreateDialog state={state} init={dialog} onCreate={handleCreate} onClose={() => setDialog(null)} />
      )}
      {dialog?.t === "edit" && editChar && (
        <EditDialog
          state={state}
          char={editChar}
          currentGenerationRow={layout.generationRows[editChar.id] ?? 1}
          onClose={() => setDialog(null)}
          onSave={(d) => {
            const updated = updateCharacter(state, editChar.id, d);
            if (treeSpeciesId && !speciesShares(d.comp).some((part) => part.speciesId === treeSpeciesId)) {
              setTreeSpeciesId(null);
              fitted.current = false;
              setPendingCenter(editChar.id);
            }
            setState(updated);
            setDialog(null);
            showToast("Изменения сохранены");
          }}
        />
      )}
      {dialog?.t === "species" && speciesIdx >= 0 && (
        <SpeciesDialog
          species={state.species[speciesIdx]}
          index={speciesIdx}
          knownRaces={racesForSpecies(state.species[speciesIdx].id, state.species, state.characters)}
          onClose={() => setDialog(null)}
          onSave={(s) => {
            setState(updateSpecies(state, s));
            setDialog(null);
            showToast("Параметры вида сохранены");
          }}
        />
      )}
      {dialog?.t === "pairs" && (
        <PairDialog
          state={state}
          startA={dialog.startA}
          startB={dialog.startB}
          onClose={() => setDialog(null)}
          onSave={(r) => {
            setState(savePairRule(state, r));
            showToast("Правило сохранено");
          }}
          onDelete={(k) => setState(deletePairRule(state, k))}
        />
      )}

      <div
        className={`pointer-events-none fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 bg-[#f1e7e5] px-4 py-2 text-[13px] font-bold uppercase text-[#272326] shadow-xl transition-all ${
          toast ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"
        }`}
      >
        {toast}
      </div>
    </div>
  );
}
