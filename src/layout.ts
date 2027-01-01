import type { Character, Species } from "./types";
import { pairKey, primarySpeciesId } from "./utils";

export const NODE_W = 148;
export const LABEL_H = 15;
export const PLATE_H = 34;
export const NODE_H = LABEL_H + PLATE_H;

/** Ширина одного фиксированного календарного интервала для автоматического поколения. */
export const SAME_ROW_YEAR_GAP = 25;

const ROW_GAP = 42;
const BLOCK_GAP = 24;
/** Зазор между разными независимыми семьями одного вида. */
const FAMILY_GAP = 112;
/** Зазор между разными семьями (разными наборами родителей) внутри одной связной компоненты. */
const NEAR_FAMILY_GAP = 64;
/** Зазор между семьями разных видов: виды стоят обособленно и сближаются только через союзы. */
const SPECIES_GAP = 170;
export const PARTNER_GAP = 20;
const PARTNER_STACK_GAP = 8;
const PAD = 48;

export interface Layout {
  pos: Record<string, { x: number; y: number }>;
  /** Номер фактической строки поколения для каждого персонажа, начиная с 1. */
  generationRows: Record<string, number>;
  width: number;
  height: number;
  partnerPairs: [string, string][];
  partnerGroups: { hub: string; partners: string[] }[];
  /** Готовые прямоугольные маршруты «родители → дети» (отрезки x1,y1,x2,y2). */
  familyRoutes: { parentIds: string[]; childIds: string[]; segments: [number, number, number, number][] }[];
  /** Готовые маршруты партнёрских связей и позиции маркеров «+». */
  partnerLinks: {
    a: string;
    b: string;
    segments: [number, number, number, number][];
    dashed: boolean;
    grouped: boolean;
    plus: { x: number; y: number } | null;
  }[];
}

interface Block {
  members: string[];
  generation: number;
  left: number;
  width: number;
  height: number;
  offsets: Record<string, { x: number; y: number }>;
  componentRank: number;
  /** Индекс основного вида блока (для разведения видов по горизонтали). */
  speciesRank: number;
  /** Ключ набора родителей, если у блока ровно один такой набор (иначе null). */
  parentKey: string | null;
  firstOrder: number;
}

class DSU {
  private parent = new Map<string, string>();

  find(id: string): string {
    if (!this.parent.has(id)) this.parent.set(id, id);
    let root = id;
    while (this.parent.get(root) !== root) root = this.parent.get(root)!;
    let current = id;
    while (this.parent.get(current) !== root) {
      const next = this.parent.get(current)!;
      this.parent.set(current, root);
      current = next;
    }
    return root;
  }

  union(a: string, b: string) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(rb, ra);
  }
}

/**
 * Строит древо по поколениям и отдельным партнёрским группам.
 * Важно: партнёрские отношения больше НЕ склеивают всю семью в один большой
 * блок. Каждый персонаж рисуется ровно один раз, а расположение группы зависит
 * от количества партнёров у её наиболее связанного персонажа.
 */
export function computeLayout(chars: Character[], species: Species[]): Layout {
  if (!chars.length) return { pos: {}, generationRows: {}, width: 360, height: 240, partnerPairs: [], partnerGroups: [], familyRoutes: [], partnerLinks: [] };

  const byId = new Map(chars.map((character) => [character.id, character]));
  const order = new Map(chars.map((character, index) => [character.id, index]));
  const validParents = (character: Character) =>
    Array.from(new Set((character.parents || []).filter((id) => id !== character.id && byId.has(id))));

  // Собираем реальные партнёрские связи и пары родителей каждого ребёнка.
  const pairMap = new Map<string, [string, string]>();
  const addPair = (a: string, b: string) => {
    if (a === b || !byId.has(a) || !byId.has(b)) return;
    const key = pairKey(a, b);
    if (!pairMap.has(key)) pairMap.set(key, [a, b]);
  };
  chars.forEach((character) => {
    (character.partners || []).forEach((partnerId) => addPair(character.id, partnerId));
    const parents = validParents(character);
    // Два записанных родителя традиционно считаются партнёрами дерева.
    // Три родителя мистранца не означают, что все они являются партнёрами друг другу.
    if (parents.length === 2) addPair(parents[0], parents[1]);
  });
  const partnerPairs = Array.from(pairMap.values());

  const partnerAdjacency = new Map<string, string[]>();
  const connectPartner = (a: string, b: string) => {
    partnerAdjacency.set(a, [...(partnerAdjacency.get(a) || []), b]);
    partnerAdjacency.set(b, [...(partnerAdjacency.get(b) || []), a]);
  };
  partnerPairs.forEach(([a, b]) => connectPartner(a, b));
  partnerAdjacency.forEach((list, id) => partnerAdjacency.set(id, Array.from(new Set(list))));

  // Компоненты нужны только для компактной сортировки независимых семей.
  // Они больше не используются для объединения всех партнёров в один узел.
  const componentDsu = new DSU();
  chars.forEach((character) => {
    componentDsu.find(character.id);
    validParents(character).forEach((parentId) => componentDsu.union(character.id, parentId));
  });
  partnerPairs.forEach(([a, b]) => componentDsu.union(a, b));
  const components = new Map<string, string[]>();
  chars.forEach((character) => {
    const root = componentDsu.find(character.id);
    components.set(root, [...(components.get(root) || []), character.id]);
  });

  const speciesIndex = (id: string) => {
    const index = species.findIndex((item) => item.id === id);
    return index < 0 ? species.length : index;
  };
  const componentInfo = Array.from(components.entries()).map(([root, ids]) => {
    const tally = new Map<number, number>();
    ids.forEach((id) => {
      const index = speciesIndex(primarySpeciesId(byId.get(id)!));
      tally.set(index, (tally.get(index) || 0) + 1);
    });
    const dominantSpecies = Array.from(tally.entries()).sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 0;
    const firstOrder = Math.min(...ids.map((id) => order.get(id)!));
    return { root, ids, dominantSpecies, firstOrder };
  }).sort((a, b) => a.dominantSpecies - b.dominantSpecies || a.firstOrder - b.firstOrder);
  const componentRankByRoot = new Map(componentInfo.map((item, index) => [item.root, index]));
  const componentRank = (id: string) => componentRankByRoot.get(componentDsu.find(id)) ?? 0;

  // Год рождения — единственный источник ряда, когда он указан.
  // Каждая группа ограничена 25 годами от САМОГО раннего года группы.
  // Нельзя сравнивать только с предыдущим годом: цепочка
  // 2859 → 2878 → 2901 → 2920 иначе ошибочно склеится в один ряд,
  // хотя весь диапазон составляет 61 год. При этом не используем
  // календарные границы вроде 2874/2875: персонажи с разницей в один год
  // не должны разъезжаться по разным поколениям только из-за границы века.
  const generation = new Map<string, number>();
  const knownYears = Array.from(new Set(
    chars
      .map((character) => character.birthYear)
      .filter((year): year is number => typeof year === "number" && Number.isFinite(year)),
  )).sort((a, b) => a - b);
  const rowOfYear = new Map<number, number>();
  let currentRow = 0;
  let currentRowStartYear: number | undefined;
  knownYears.forEach((year) => {
    if (currentRowStartYear === undefined) {
      currentRowStartYear = year;
    } else if (year - currentRowStartYear >= SAME_ROW_YEAR_GAP) {
      currentRow++;
      currentRowStartYear = year;
    }
    rowOfYear.set(year, currentRow);
  });
  chars.forEach((character) => {
    const year = character.birthYear;
    if (typeof year === "number" && Number.isFinite(year)) {
      generation.set(character.id, rowOfYear.get(year)!);
    }
  });

  const resolving = new Set<string>();
  const inferGeneration = (id: string): number => {
    const known = generation.get(id);
    if (known !== undefined) return known;
    // Защита от ошибочных циклических родительских связей в старых сохранениях.
    if (resolving.has(id)) return 0;

    resolving.add(id);
    const character = byId.get(id);
    const parents = character ? validParents(character) : [];
    const inferred = parents.length
      ? Math.max(...parents.map(inferGeneration)) + 1
      : 0;
    resolving.delete(id);
    generation.set(id, inferred);
    return inferred;
  };
  chars.forEach((character) => inferGeneration(character.id));

  // Ручное поколение — независимая абсолютная строка выбранного персонажа.
  // Оно не сдвигает автоматически его родителей, детей или других родственников.
  const minAutomaticGeneration = Math.min(...Array.from(generation.values()));
  chars.forEach((character) => {
    const manualRow = character.generationOverride;
    const row = typeof manualRow === "number" && Number.isFinite(manualRow)
      ? Math.max(1, Math.min(1000, Math.round(manualRow))) - 1
      : generation.get(character.id)! - minAutomaticGeneration;
    generation.set(character.id, row);
  });
  const generationRows: Record<string, number> = {};
  generation.forEach((row, id) => { generationRows[id] = row + 1; });

  // Формируем блоки размещения. Один персонаж может входить только в один блок,
  // чтобы при нескольких партнёрах не дублировать карточки на поле.
  const blocks: Block[] = [];
  const assigned = new Set<string>();
  const makeBlock = (members: string[], offsets: Record<string, { x: number; y: number }>, width: number, height: number) => {
    const validMembers = members.filter((id) => !assigned.has(id));
    if (!validMembers.length) return;
    validMembers.forEach((id) => assigned.add(id));
    const actualOffsets: Record<string, { x: number; y: number }> = {};
    validMembers.forEach((id) => (actualOffsets[id] = offsets[id] || { x: 0, y: 0 }));
    const maxRight = Math.max(...validMembers.map((id) => actualOffsets[id].x + NODE_W));
    const maxBottom = Math.max(...validMembers.map((id) => actualOffsets[id].y + NODE_H));
    blocks.push({
      members: validMembers,
      // Все участники одного layout-блока обязаны принадлежать одному ряду.
      // Межпоколенные партнёры размещаются независимо и соединяются линией.
      generation: generation.get(validMembers[0])!,
      left: 0,
      width: Math.max(width, maxRight),
      height: Math.max(height, maxBottom),
      offsets: actualOffsets,
      componentRank: Math.min(...validMembers.map(componentRank)),
      speciesRank: speciesIndex(primarySpeciesId(byId.get(validMembers[0])!)),
      parentKey: (() => {
        const keys = new Set(validMembers.map((id) => validParents(byId.get(id)!).sort().join("|")).filter(Boolean));
        return keys.size === 1 ? Array.from(keys)[0] : null;
      })(),
      firstOrder: Math.min(...validMembers.map((id) => order.get(id)!)),
    });
  };

  // Группируем в сетку только партнёров, у которых совпадает поколенческий ряд
  // с основным персонажем. Партнёры другого года остаются в собственных рядах:
  // связь между ними будет нарисована отдельной межпоколенной линией.
  const partnerGroups: { hub: string; partners: string[] }[] = [];
  // Цепочки партнёров одного поколения (X — A — B — Y): если у каждого не больше двух
  // партнёров в этом же ряду, вся цепочка выстраивается в одну строку по порядку связей.
  // Так никто из партнёров не выпадает из ряда и не уходит в отдельный обходной маршрут.
  const sameGenNeighbors = (id: string) => (partnerAdjacency.get(id) || [])
    .filter((other) => other !== id && generation.get(other) === generation.get(id));
  const visitedChain = new Set<string>();
  const columnStepChain = NODE_W + PARTNER_GAP;
  chars.forEach((start) => {
    if (visitedChain.has(start.id) || sameGenNeighbors(start.id).length === 0) return;

    const component: string[] = [];
    const stack = [start.id];
    visitedChain.add(start.id);
    while (stack.length) {
      const id = stack.pop()!;
      component.push(id);
      sameGenNeighbors(id).forEach((other) => {
        if (!visitedChain.has(other)) {
          visitedChain.add(other);
          stack.push(other);
        }
      });
    }

    const edgeCount = component.reduce((sum, id) => sum + sameGenNeighbors(id).length, 0) / 2;
    const isChain = component.every((id) => sameGenNeighbors(id).length <= 2) && edgeCount === component.length - 1;
    if (!isChain || component.some((id) => assigned.has(id))) return;

    // Начинаем с конца цепочки, который раньше стоит в списке персонажей.
    const ends = component
      .filter((id) => sameGenNeighbors(id).length === 1)
      .sort((a, b) => order.get(a)! - order.get(b)!);
    if (ends.length === 0) return;
    const sequence: string[] = [];
    let current: string | undefined = ends[0];
    while (current !== undefined) {
      const currentId: string = current;
      sequence.push(currentId);
      current = sameGenNeighbors(currentId).find((id) => !sequence.includes(id));
    }

    const offsets: Record<string, { x: number; y: number }> = {};
    sequence.forEach((id, index) => { offsets[id] = { x: columnStepChain * index, y: 0 }; });
    makeBlock(sequence, offsets, NODE_W * sequence.length + PARTNER_GAP * (sequence.length - 1), NODE_H);
  });

  const hubs = chars
    .map((character) => ({ id: character.id, partners: (partnerAdjacency.get(character.id) || []).filter((id) => id !== character.id) }))
    .filter((item) => item.partners.length >= 2)
    .sort((a, b) => b.partners.length - a.partners.length || order.get(a.id)! - order.get(b.id)!);

  hubs.forEach(({ id: hub, partners }) => {
    if (assigned.has(hub)) return;

    const hubGeneration = generation.get(hub)!;
    const available = partners
      .filter((id) => !assigned.has(id) && generation.get(id) === hubGeneration)
      .sort((a, b) => order.get(a)! - order.get(b)!);

    // Ни один партнёр из другого поколения не попадёт в блок основного персонажа.
    if (available.length === 0) return;

    const offsets: Record<string, { x: number; y: number }> = {};
    const columnStep = NODE_W + PARTNER_GAP;

    if (available.length === 1) {
      // Одна партнёрская связь: два персонажа стоят рядом в своём временном ряду.
      offsets[hub] = { x: 0, y: 0 };
      offsets[available[0]] = { x: columnStep, y: 0 };
      makeBlock([hub, available[0]], offsets, NODE_W * 2 + PARTNER_GAP, NODE_H);
      return;
    }

    // Две связи: партнёр 1 | основной персонаж | партнёр 2.
    if (available.length === 2) {
      offsets[available[0]] = { x: 0, y: 0 };
      offsets[hub] = { x: columnStep, y: 0 };
      offsets[available[1]] = { x: columnStep * 2, y: 0 };
      partnerGroups.push({ hub, partners: [...available] });
      makeBlock([available[0], hub, available[1]], offsets, NODE_W * 3 + PARTNER_GAP * 2, NODE_H);
      return;
    }

    // Три и более партнёров одного поколения: дополнительные пары идут ниже.
    const stackStep = NODE_H + PARTNER_STACK_GAP;
    const additionalPartners = available.length - 2;
    const additionalRows = Math.ceil(additionalPartners / 2);

    offsets[available[0]] = { x: 0, y: 0 };
    offsets[hub] = { x: columnStep, y: 0 };
    offsets[available[1]] = { x: columnStep * 2, y: 0 };

    available.slice(2).forEach((partnerId, index) => {
      const row = Math.floor(index / 2) + 1;
      const column = index % 2 === 0 ? 0 : 2;
      offsets[partnerId] = { x: columnStep * column, y: row * stackStep };
    });

    partnerGroups.push({ hub, partners: [...available] });
    const height = NODE_H + additionalRows * stackStep;
    makeBlock([available[0], hub, available[1], ...available.slice(2)], offsets, NODE_W * 3 + PARTNER_GAP * 2, height);
  });

  // Оставшиеся партнёрские пары объединяются в карточный блок только при
  // совпадении года/поколенческого ряда. Межпоколенные пары остаются раздельными.
  partnerPairs.forEach(([a, b]) => {
    if (assigned.has(a) || assigned.has(b)) return;
    if (generation.get(a) !== generation.get(b)) return;

    makeBlock(
      [a, b],
      { [a]: { x: 0, y: 0 }, [b]: { x: NODE_W + PARTNER_GAP, y: 0 } },
      NODE_W * 2 + PARTNER_GAP,
      NODE_H,
    );
  });

  // Все, кто не вошёл в партнёрскую пару или звезду, остаются одиночными узлами.
  chars.forEach((character) => {
    if (!assigned.has(character.id)) {
      makeBlock([character.id], { [character.id]: { x: 0, y: 0 } }, NODE_W, NODE_H);
    }
  });

  // Ряды по кластерам годов рождения.
  const maxGeneration = Math.max(...blocks.map((block) => block.generation));
  const rowCount = maxGeneration + 1;
  const rows: Block[][] = Array.from({ length: rowCount }, () => []);
  blocks.forEach((block) => rows[block.generation].push(block));

  const childrenByParent = new Map<string, string[]>();
  chars.forEach((character) => {
    validParents(character).forEach((parentId) => {
      childrenByParent.set(parentId, [...(childrenByParent.get(parentId) || []), character.id]);
    });
  });

  const blockOf = new Map<string, Block>();
  blocks.forEach((block) => block.members.forEach((id) => blockOf.set(id, block)));
  const personCenterX = (id: string) => {
    const block = blockOf.get(id)!;
    return block.left + block.offsets[id].x + NODE_W / 2;
  };

  const rowHeights = rows.map((row) => Math.max(NODE_H, ...row.map((block) => block.height)));

  // Расстояние между соседними блоками в ряду: внутри одной связной семьи (родство или союз)
  // блоки стоят близко, независимые семьи одного вида — чуть дальше, а семьи разных видов —
  // заметно поодаль. Виды «переплетаются» только там, где образовался союз и семья стала общей.
  const blockGap = (a: Block, b: Block) => {
    if (a.componentRank === b.componentRank) {
      // Только родные братья/сёстры (один и тот же набор родителей) стоят вплотную.
      // Дети разных родителей всегда разделены заметным пустым пространством.
      return a.parentKey && a.parentKey === b.parentKey ? BLOCK_GAP : NEAR_FAMILY_GAP;
    }
    return a.speciesRank === b.speciesRank ? FAMILY_GAP : SPECIES_GAP;
  };

  // Начальная раскладка: независимые семьи группируются по доминирующему виду.
  rows.forEach((row) => {
    row.sort((a, b) => a.componentRank - b.componentRank || a.firstOrder - b.firstOrder);
    let cursor = 0;
    let prev: Block | undefined;
    row.forEach((block) => {
      block.left = prev ? cursor + blockGap(prev, block) : cursor;
      cursor = block.left + block.width;
      prev = block;
    });
  });

  const placeRow = (row: Block[], desired: Map<Block, number>) => {
    // Дети одной и той же пары родителей сначала собираются в единый кластер.
    // Так несколько братьев/сестёр остаются центрированы под своей парой,
    // а не выстраиваются длинной цепочкой вправо от родительского центра.
    type RowUnit = { blocks: Block[]; width: number; target: number; rank: number; first: number; species: number };
    const siblingGroups = new Map<string, Block[]>();
    const looseBlocks: Block[] = [];

    row.forEach((block) => {
      if (block.parentKey) {
        siblingGroups.set(block.parentKey, [...(siblingGroups.get(block.parentKey) || []), block]);
        return;
      }
      looseBlocks.push(block);
    });

    const units: RowUnit[] = [];
    siblingGroups.forEach((group) => {
      group.sort((a, b) => a.firstOrder - b.firstOrder);
      const width = group.reduce((sum, block) => sum + block.width, 0) + BLOCK_GAP * Math.max(0, group.length - 1);
      units.push({
        blocks: group,
        width,
        target: group.reduce((sum, block) => sum + (desired.get(block) ?? block.left + block.width / 2), 0) / group.length,
        rank: Math.min(...group.map((block) => block.componentRank)),
        first: Math.min(...group.map((block) => block.firstOrder)),
        species: group[0].speciesRank,
      });
    });
    looseBlocks.forEach((block) => units.push({
      blocks: [block],
      width: block.width,
      target: desired.get(block) ?? block.left + block.width / 2,
      rank: block.componentRank,
      first: block.firstOrder,
      species: block.speciesRank,
    }));

    units.sort((a, b) => a.target - b.target || a.rank - b.rank || a.first - b.first);
    let cursor = 0;
    let prevUnit: RowUnit | undefined;
    units.forEach((unit) => {
      // Центрируем целую группу под родителями; если места не хватает,
      // сдвигаем группу целиком, сохраняя порядок и расстояния между детьми.
      const minLeft = prevUnit ? cursor + blockGap(prevUnit.blocks[prevUnit.blocks.length - 1], unit.blocks[0]) : cursor;
      const unitLeft = Math.max(minLeft, unit.target - unit.width / 2);
      let blockLeft = unitLeft;
      unit.blocks.forEach((block) => {
        block.left = blockLeft;
        blockLeft += block.width + BLOCK_GAP;
      });
      cursor = unitLeft + unit.width;
      prevUnit = unit;
    });
  };

  const crossGenerationPartners = (block: Block) => {
    const ownMembers = new Set(block.members);
    return Array.from(new Set(block.members.flatMap((id) => partnerAdjacency.get(id) || [])))
      .filter((id) => !ownMembers.has(id) && generation.get(id) !== block.generation);
  };
  const averageCenterX = (ids: string[]) => ids.reduce((sum, id) => sum + personCenterX(id), 0) / ids.length;
  const desiredFromParents = (block: Block) => {
    const parentIds = Array.from(new Set(block.members.flatMap((id) => validParents(byId.get(id)!))));
    if (parentIds.length) return averageCenterX(parentIds);
    const partnerIds = crossGenerationPartners(block);
    return partnerIds.length ? averageCenterX(partnerIds) : block.left + block.width / 2;
  };
  const desiredFromChildren = (block: Block) => {
    const childIds = Array.from(new Set(block.members.flatMap((id) => childrenByParent.get(id) || [])));
    if (childIds.length) return averageCenterX(childIds);
    const partnerIds = crossGenerationPartners(block);
    return partnerIds.length ? averageCenterX(partnerIds) : block.left + block.width / 2;
  };

  // Несколько проходов уменьшают пересечения: сначала вниз к родителям, затем вверх к детям.
  for (let pass = 0; pass < 5; pass++) {
    for (let rowIndex = 1; rowIndex < rows.length; rowIndex++) {
      const desired = new Map<Block, number>();
      rows[rowIndex].forEach((block) => desired.set(block, desiredFromParents(block)));
      placeRow(rows[rowIndex], desired);
    }
    for (let rowIndex = rows.length - 2; rowIndex >= 0; rowIndex--) {
      const desired = new Map<Block, number>();
      rows[rowIndex].forEach((block) => desired.set(block, desiredFromChildren(block)));
      placeRow(rows[rowIndex], desired);
    }
  }
  // Финальный проход закрепляет потомков под центром их родительской пары.
  for (let rowIndex = 1; rowIndex < rows.length; rowIndex++) {
    const desired = new Map<Block, number>();
    rows[rowIndex].forEach((block) => desired.set(block, desiredFromParents(block)));
    placeRow(rows[rowIndex], desired);
  }

  // ───────────────────────── Маршрутизация линий ─────────────────────────
  // Каждая семья (набор родителей + их дети в одном ряду) получает собственные
  // горизонтальные «дорожки»: одну под родителями и одну над детьми. Семьи с
  // пересекающимися по горизонтали диапазонами никогда не делят одну дорожку,
  // поэтому линии разных семей не сливаются. Длинные вертикали, идущие через
  // промежуточные ряды, прокладываются только в свободных проходах между карточками.
  const minLeft = Math.min(...blocks.map((block) => block.left));
  const xOf = (id: string) => {
    const block = blockOf.get(id)!;
    return PAD + block.left - minLeft + block.offsets[id].x;
  };
  const rowOf = (id: string) => blockOf.get(id)!.generation;
  const centerX = (id: string) => xOf(id) + NODE_W / 2;

  const rowTop: number[] = [];
  const gapTopY: number[] = [];
  const gapBottomY: number[] = [];
  const yOf = (id: string) => rowTop[rowOf(id)] + blockOf.get(id)!.offsets[id].y;
  const topOf = (id: string) => yOf(id);
  const bottomOf = (id: string) => yOf(id) + NODE_H;

  const rowCards: { l: number; r: number }[][] = rows.map(() => []);
  chars.forEach((character) => {
    const x = xOf(character.id);
    rowCards[rowOf(character.id)].push({ l: x, r: x + NODE_W });
  });

  const CHANNEL_PAD = 9;
  const CLAIM_GAP = 8;
  const claims: { x: number; a: number; b: number }[] = [];
  /** Ближайший к pref x, где вертикаль не заденет карточки рядов a..b и чужие вертикали. */
  const clearX = (pref: number, a: number, b: number): number => {
    if (a > b) return pref;
    const blocked = (x: number) => {
      if (x < 8) return true;
      for (let r = a; r <= b; r++) {
        for (const card of rowCards[r]) if (x > card.l - CHANNEL_PAD && x < card.r + CHANNEL_PAD) return true;
      }
      return claims.some((claim) => claim.a <= b && a <= claim.b && Math.abs(claim.x - x) < CLAIM_GAP);
    };
    let found = pref;
    if (blocked(pref)) {
      for (let d = 4; d < 6000; d += 4) {
        if (!blocked(pref - d)) { found = pref - d; break; }
        if (!blocked(pref + d)) { found = pref + d; break; }
      }
    }
    claims.push({ x: found, a, b });
    return found;
  };

  type Seg = [number, number, number, number];
  interface Lane { gap: number; role: "P" | "C"; l: number; r: number; track: number }
  const lanes: Lane[] = [];
  const makeLane = (gap: number, role: "P" | "C", xs: number[]): Lane | null => {
    const l = Math.min(...xs);
    const r = Math.max(...xs);
    if (r - l < 0.5) return null;
    const lane: Lane = { gap, role, l, r, track: 0 };
    lanes.push(lane);
    return lane;
  };
  const LANE_STEP = 10;
  const laneY = (lane: Lane) => lane.role === "P"
    ? gapTopY[lane.gap + 1] + 14 + lane.track * LANE_STEP
    : gapBottomY[lane.gap + 1] - 12 - lane.track * LANE_STEP;
  const pushSeg = (out: Seg[], x1: number, y1: number, x2: number, y2: number) => {
    if (Math.abs(x1 - x2) > 0.01 || Math.abs(y1 - y2) > 0.01) out.push([x1, y1, x2, y2]);
  };

  // Семьи: все дети одной родительской пары/тройки в одном ряду.
  type FamilyDraft = { parentIds: string[]; childIds: string[] };
  const familyDrafts = new Map<string, FamilyDraft>();
  chars.forEach((child) => {
    const parentIds = validParents(child).sort();
    if (!parentIds.length) return;
    const key = `${parentIds.join("|")}::${rowOf(child.id)}`;
    const existing = familyDrafts.get(key);
    if (existing) existing.childIds.push(child.id);
    else familyDrafts.set(key, { parentIds, childIds: [child.id] });
  });

  const familyBuilders: (() => { parentIds: string[]; childIds: string[]; segments: Seg[] })[] = [];
  Array.from(familyDrafts.values())
    .sort((a, b) => Math.min(...a.parentIds.map(centerX)) - Math.min(...b.parentIds.map(centerX)))
    .forEach((family) => {
      const parentRow = Math.max(...family.parentIds.map(rowOf));
      const childRow = rowOf(family.childIds[0]);
      const gapParent = parentRow;
      const gapChild = childRow - 1;
      const lo = Math.min(gapParent, gapChild);
      const hi = Math.max(gapParent, gapChild);
      const parentXs = family.parentIds.map(centerX);
      const hub = (Math.min(...parentXs) + Math.max(...parentXs)) / 2;
      const trunkX = clearX(hub, lo + 1, hi);

      const drops = family.parentIds.map((id) => ({
        id,
        x: centerX(id),
        dropX: clearX(centerX(id), rowOf(id) + 1, parentRow),
      }));
      const childXs = family.childIds.map(centerX);
      const parentLane = makeLane(gapParent, "P", [...drops.map((drop) => drop.dropX), trunkX]);
      const childLane = makeLane(gapChild, "C", [...childXs, trunkX]);

      familyBuilders.push(() => {
        const segments: Seg[] = [];
        let trunkStartY = 0;
        drops.forEach((drop) => {
          const bottom = bottomOf(drop.id);
          let startY = bottom;
          if (Math.abs(drop.dropX - drop.x) > 0.01) {
            const jogY = bottom + 6;
            pushSeg(segments, drop.x, bottom, drop.x, jogY);
            pushSeg(segments, drop.x, jogY, drop.dropX, jogY);
            startY = jogY;
          }
          if (parentLane) pushSeg(segments, drop.dropX, startY, drop.dropX, laneY(parentLane));
          else trunkStartY = startY;
        });
        if (parentLane) {
          const y = laneY(parentLane);
          pushSeg(segments, parentLane.l, y, parentLane.r, y);
          trunkStartY = y;
        }
        const trunkEndY = childLane ? laneY(childLane) : topOf(family.childIds[0]);
        pushSeg(segments, trunkX, trunkStartY, trunkX, trunkEndY);
        if (childLane) {
          const y = laneY(childLane);
          pushSeg(segments, childLane.l, y, childLane.r, y);
          family.childIds.forEach((id) => pushSeg(segments, centerX(id), y, centerX(id), topOf(id)));
        }
        return { parentIds: family.parentIds, childIds: [...family.childIds].sort((a, b) => xOf(a) - xOf(b)), segments };
      });
    });

  // Партнёрские связи.
  interface PartnerLink { a: string; b: string; segments: Seg[]; dashed: boolean; plus: { x: number; y: number } | null; grouped: boolean }
  const linkBuilders: (() => PartnerLink)[] = [];
  const groupedPairKeys = new Set<string>();
  partnerGroups.forEach(({ hub, partners }) => {
    partners.forEach((partnerId) => {
      groupedPairKeys.add(pairKey(hub, partnerId));
      linkBuilders.push(() => {
        const segments: Seg[] = [];
        if (Math.abs(yOf(hub) - yOf(partnerId)) < 1) {
          // Партнёр в том же ряду: короткая горизонталь между карточками с «+».
          const left = xOf(partnerId) < xOf(hub) ? partnerId : hub;
          const right = left === hub ? partnerId : hub;
          const y = yOf(hub) + LABEL_H + PLATE_H / 2;
          pushSeg(segments, xOf(left) + NODE_W, y, xOf(right), y);
        } else {
          // Партнёр во втором ряду: уголок от его сбоку-карточки к низу основного персонажа.
          const partnerY = yOf(partnerId) + LABEL_H + PLATE_H / 2;
          const edgeX = xOf(partnerId) < xOf(hub) ? xOf(partnerId) + NODE_W : xOf(partnerId);
          const hubCx = centerX(hub);
          pushSeg(segments, edgeX, partnerY, hubCx, partnerY);
          pushSeg(segments, hubCx, partnerY, hubCx, bottomOf(hub));
        }
        return { a: hub, b: partnerId, segments, dashed: false, grouped: true, plus: plusOnLongest(segments) };
      });
    });
  });
  const plusOnLongest = (segments: Seg[]) => {
    let best: Seg | null = null;
    let bestScore = -1;
    segments.forEach((sg) => {
      const horizontal = Math.abs(sg[1] - sg[3]) < 0.01;
      const len = Math.abs(sg[0] - sg[2]) + Math.abs(sg[1] - sg[3]);
      const score = len + (horizontal && len >= 28 ? 1000 : 0);
      if (score > bestScore) { bestScore = score; best = sg; }
    });
    const sg = best as Seg | null;
    return sg ? { x: (sg[0] + sg[2]) / 2, y: (sg[1] + sg[3]) / 2 } : null;
  };

  partnerPairs.forEach(([a, b]) => {
    if (groupedPairKeys.has(pairKey(a, b))) return;
    const ra = rowOf(a);
    const rb = rowOf(b);
    const sameBlock = blockOf.get(a) === blockOf.get(b);
    const adjacent = sameBlock && ra === rb
      && Math.abs(blockOf.get(a)!.offsets[a].y - blockOf.get(b)!.offsets[b].y) < 1
      && Math.abs(Math.abs(xOf(a) - xOf(b)) - NODE_W - PARTNER_GAP) < 1;
    if (adjacent) {
      linkBuilders.push(() => {
        const left = xOf(a) < xOf(b) ? a : b;
        const right = left === a ? b : a;
        const y = yOf(left) + LABEL_H + PLATE_H / 2;
        const x1 = xOf(left) + NODE_W;
        const x2 = xOf(right);
        const segments: Seg[] = [];
        pushSeg(segments, x1, y, x2, y);
        return { a, b, segments, dashed: false, grouped: false, plus: { x: (x1 + x2) / 2, y } };
      });
      return;
    }

    const upper = ra < rb || (ra === rb && xOf(a) <= xOf(b)) ? a : b;
    const lower = upper === a ? b : a;
    const ru = rowOf(upper);
    const rl = rowOf(lower);
    const ux = centerX(upper);
    const lx = centerX(lower);

    if (rl - 1 <= ru) {
      // Один ряд (U-образная скоба под рядом) или соседние ряды (одна дорожка).
      const lane = makeLane(ru, "P", [ux, lx]);
      linkBuilders.push(() => {
        const segments: Seg[] = [];
        const startY = bottomOf(upper);
        if (lane) {
          const y = laneY(lane);
          pushSeg(segments, ux, startY, ux, y);
          pushSeg(segments, lane.l, y, lane.r, y);
          pushSeg(segments, lx, y, lx, rl === ru ? bottomOf(lower) : topOf(lower));
        } else {
          pushSeg(segments, ux, startY, ux, topOf(lower));
        }
        return { a, b, segments, dashed: true, grouped: false, plus: plusOnLongest(segments) };
      });
      return;
    }

    // Партнёры в далёких рядах: вертикаль идёт по свободному проходу.
    const chX = clearX(lx, ru + 1, rl - 1);
    const startLane = makeLane(ru, "P", [ux, chX]);
    const endLane = makeLane(rl - 1, "C", [chX, lx]);
    linkBuilders.push(() => {
      const segments: Seg[] = [];
      const startY = bottomOf(upper);
      let fromY = startY;
      if (startLane) {
        const y = laneY(startLane);
        pushSeg(segments, ux, startY, ux, y);
        pushSeg(segments, startLane.l, y, startLane.r, y);
        fromY = y;
      }
      const toY = endLane ? laneY(endLane) : topOf(lower);
      pushSeg(segments, chX, fromY, chX, toY);
      if (endLane) {
        pushSeg(segments, endLane.l, toY, endLane.r, toY);
        pushSeg(segments, lx, toY, lx, topOf(lower));
      }
      return { a, b, segments, dashed: true, grouped: false, plus: plusOnLongest(segments) };
    });
  });

  // Раскраска дорожек: пересекающиеся по x (с запасом) получают разные уровни.
  const LANE_MARGIN = 18;
  const pools = new Map<string, Lane[]>();
  lanes.forEach((lane) => {
    const key = `${lane.gap}:${lane.role}`;
    pools.set(key, [...(pools.get(key) || []), lane]);
  });
  const trackCount = new Map<string, number>();
  pools.forEach((pool, key) => {
    const ends: number[] = [];
    pool.sort((a, b) => a.l - b.l || a.r - b.r).forEach((lane) => {
      let track = ends.findIndex((end) => end + LANE_MARGIN < lane.l);
      if (track < 0) track = ends.length;
      lane.track = track;
      ends[track] = lane.r;
    });
    trackCount.set(key, ends.length);
  });

  // Высота каждого промежутка зависит от числа дорожек в нём.
  // Индекс gap + 1: промежуток -1 — над первым рядом, rowCount - 1 — под последним.
  const gapHeights: number[] = [];
  for (let gap = -1; gap < rowCount; gap++) {
    const p = trackCount.get(`${gap}:P`) || 0;
    const c = trackCount.get(`${gap}:C`) || 0;
    const edge = gap === -1 || gap === rowCount - 1;
    const base = edge ? 0 : ROW_GAP;
    gapHeights.push(p + c > 0 ? Math.max(base, 28 + (p + c) * LANE_STEP) : base);
  }
  let cursor = PAD;
  gapTopY[0] = cursor;
  cursor += gapHeights[0];
  gapBottomY[0] = cursor;
  rowHeights.forEach((height, index) => {
    rowTop[index] = cursor;
    cursor += height;
    gapTopY[index + 1] = cursor;
    cursor += gapHeights[index + 1];
    gapBottomY[index + 1] = cursor;
  });
  const totalHeight = cursor + PAD;

  const positions: Record<string, { x: number; y: number }> = {};
  let maxRight = 0;
  blocks.forEach((block) => {
    block.members.forEach((id) => {
      positions[id] = { x: xOf(id), y: yOf(id) };
    });
    maxRight = Math.max(maxRight, PAD + block.left - minLeft + block.width);
  });
  claims.forEach((claim) => { maxRight = Math.max(maxRight, claim.x + 10); });

  return {
    pos: positions,
    generationRows,
    width: Math.max(360, maxRight + PAD),
    height: Math.max(240, totalHeight),
    partnerPairs,
    partnerGroups,
    familyRoutes: familyBuilders.map((build) => build()),
    partnerLinks: linkBuilders.map((build) => build()),
  };
}
