import { describe, expect, it } from "vitest";
import {
  buildComparison,
  comparisonWindow,
  flowStats,
  snapshotStats,
} from "@/lib/comparison";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import type { Deal, HistoryEntry, Settings } from "@/lib/types";

const H = 3600000;
const DAY = 24 * H;
const NOW = Date.parse("2026-11-30T20:00:00.000Z");
const iso = (t: number) => new Date(t).toISOString();
const settings: Settings = { ...DEFAULT_SETTINGS, stalledHours: 72 };
let nextId = 1;
const entry = (
  owner: number,
  at: number,
  stage = "NEW",
  semantic = "P",
  category = 0,
): HistoryEntry => ({
  ID: nextId++,
  OWNER_ID: owner,
  CATEGORY_ID: category,
  STAGE_ID: stage,
  STAGE_SEMANTIC_ID: semantic,
  CREATED_TIME: iso(at),
});
const deal = (
  id: number,
  stageId: string,
  extra: Partial<Deal> = {},
): Deal => ({
  id,
  title: `Negócio ${id}`,
  categoryId: 0,
  stageId,
  stageSemanticId: "P",
  ...extra,
});

describe("janela de comparação", () => {
  it("7 dias compara com os 7 dias anteriores", () => {
    const w = comparisonWindow({ from: iso(NOW - 7 * DAY), to: iso(NOW) });
    expect(w.from).toBe(iso(NOW - 14 * DAY));
    expect(w.to).toBe(iso(NOW - 7 * DAY));
    expect(w.label).toBe("vs. 7 dias anteriores");
    expect(w.snapshotLabel).toBe("vs. 7 dias atrás");
  });
  it("hoje compara com ontem até o mesmo horário", () => {
    const from = Date.parse("2026-11-30T03:00:00.000Z");
    const w = comparisonWindow({ from: iso(from), to: iso(NOW) });
    expect(w.from).toBe(iso(from - DAY));
    expect(w.to).toBe(iso(NOW - DAY));
    expect(w.label).toBe("vs. ontem até este horário");
    expect(w.snapshotLabel).toBe("vs. início do dia");
  });
  it("período personalizado de N dias compara com os N dias antes", () => {
    const w = comparisonWindow({
      from: "2026-11-01T03:00:00.000Z",
      to: "2026-11-11T02:59:59.999Z",
    });
    expect(w.label).toBe("vs. 10 dias anteriores");
    expect(w.from).toBe("2026-10-22T03:00:00.000Z");
  });
});

describe("fluxo da janela", () => {
  it("conta as passagens e mede até a próxima ou até o fim da janela", () => {
    const start = NOW - 10 * H;
    const rows = [
      entry(1, NOW - 9 * H, "NEW"),
      entry(1, NOW - 6 * H, "PREPARATION"), // fica até o fim: 6h
      entry(2, NOW - 8 * H, "NEW"),
      entry(2, NOW - 7 * H, "WON", "S"), // ganho conta zero
      entry(3, NOW - 20 * H, "NEW"), // fora da janela
    ];
    const stats = flowStats(
      rows,
      start,
      NOW,
      { from: iso(start), to: iso(NOW) },
      settings,
    );
    expect(stats.count).toBe(4);
    // (3h + 6h + 1h + 0) / 4
    expect(stats.average).toBe((10 * H) / 4);
  });
  it("respeita o filtro de pipeline, mas a passagem termina na movimentação seguinte de qualquer etapa", () => {
    const rows = [
      entry(1, NOW - 5 * H, "C3:NEW", "P", 3),
      entry(1, NOW - 4 * H, "NEW", "P", 0),
    ];
    const stats = flowStats(
      rows,
      NOW - 6 * H,
      NOW,
      { from: iso(NOW - 6 * H), to: iso(NOW), pipeline: 3 },
      settings,
    );
    expect(stats).toMatchObject({ count: 1, average: H });
    expect([...stats.stages.keys()]).toEqual(["3:C3:NEW"]);
  });
});

describe("fotografia do início do período", () => {
  it("reconstrói em andamento e parados a partir do histórico", () => {
    const at = NOW - 7 * DAY;
    const deals = [
      // Ativo sem histórico lido: estava na etapa atual desde movedTime.
      deal(1, "NEW", { movedTime: iso(NOW - 20 * DAY) }),
      // Movido no período: no início estava em NEW desde 10 dias atrás.
      deal(2, "PREPARATION"),
      // Criado no período: não existia no início.
      deal(3, "NEW"),
      // Ganho no período: estava em andamento no início, há 1 dia.
      deal(4, "WON", { stageSemanticId: "S" }),
    ];
    const history = [
      entry(2, NOW - 10 * DAY, "NEW"),
      entry(2, NOW - 2 * DAY, "PREPARATION"),
      entry(3, NOW - 1 * DAY, "NEW"),
      entry(4, NOW - 8 * DAY, "NEW"),
      entry(4, NOW - 3 * DAY, "WON", "S"),
    ];
    const snap = snapshotStats(
      deals,
      history,
      { from: iso(at), to: iso(NOW) },
      settings,
      at,
    );
    expect(snap).toEqual({ active: 3, stalled: 2 });
  });
});

describe("comparação completa", () => {
  const filters = { from: iso(NOW - 7 * DAY), to: iso(NOW) };
  const window = comparisonWindow(filters);
  it("traz fluxo e fotografia quando os dados estão completos", () => {
    const rows = [entry(1, NOW - 2 * DAY), entry(1, NOW - DAY, "PREPARATION")];
    const previous = [entry(1, NOW - 10 * DAY)];
    const result = buildComparison({
      filters,
      settings,
      window,
      now: NOW,
      currentRows: rows,
      previousRows: previous,
      snapshot: {
        deals: [deal(1, "PREPARATION")],
        history: [...previous, ...rows],
      },
    });
    expect(result.movements).toEqual({ current: 2, previous: 1 });
    expect(result.average?.previous).toBe(3 * DAY);
    expect(result.active).toEqual({ previous: 1 });
    // Por etapa: NEW teve passagens nos dois períodos; PREPARATION só agora.
    expect(result.stages).toEqual({
      "0:NEW": { current: DAY, previous: 3 * DAY },
    });
    expect(result.flowUnavailable).toBeUndefined();
    expect(result.snapshotUnavailable).toBeUndefined();
  });
  it("não compara com dados parciais, filtro de etapa ou filtro de negócio", () => {
    const base = {
      settings,
      window,
      now: NOW,
      currentRows: [],
      previousRows: [],
    };
    expect(
      buildComparison({
        ...base,
        filters,
        partial: true,
        snapshot: { deals: [], history: [] },
      }).active,
    ).toBeUndefined();
    const staged = buildComparison({
      ...base,
      filters: { ...filters, stage: "NEW" },
    });
    expect(staged.snapshotUnavailable).toMatch(/etapa/);
    const scoped = buildComparison({
      ...base,
      filters: { ...filters, assignedById: 1 },
    });
    expect(scoped.movements).toBeUndefined();
    expect(scoped.flowUnavailable).toMatch(/responsável/);
    const truncated = buildComparison({
      ...base,
      filters,
      previousRows: undefined,
    });
    expect(truncated.flowUnavailable).toMatch(/demais/);
  });
});
