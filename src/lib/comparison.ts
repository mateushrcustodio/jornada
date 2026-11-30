// Comparação dos indicadores da Visão geral com um ponto de referência, para o
// número dizer se melhorou ou piorou:
//
// - Fluxo (Movimentações e Tempo médio por etapa): período atual contra o
//   período anterior do mesmo tamanho. Os dois lados são calculados do mesmo
//   jeito, só com a lista do histórico de cada janela (`flowStats`), para a
//   variação ser justa mesmo quando o número do card vem de um cálculo mais
//   detalhado.
// - Fotografia (Em andamento e Parados): agora contra o início do período,
//   reconstruído com o histórico que o painel já leu (`snapshotStats`), sem
//   nenhuma chamada extra ao Bitrix24.
import {
  hasDealFilters,
  isClosed,
  matchesDealFilters,
  stageFilters,
  stageKey,
} from "./calculations";
import type {
  DashboardComparison,
  Deal,
  Filters,
  HistoryEntry,
  Settings,
} from "./types";

const DAY = 86400000;
const MINUTE = 60000;

export interface ComparisonWindow {
  from: string;
  to: string;
  // Rótulo da comparação de fluxo ("vs. 7 dias anteriores").
  label: string;
  // Rótulo da comparação de fotografia ("vs. 7 dias atrás").
  snapshotLabel: string;
}

// Janela anterior: o período deslocado para trás em dias inteiros. "Hoje"
// (menos de um dia) compara com ontem até o mesmo horário; 7 e 30 dias com os 7
// e 30 dias anteriores; um período personalizado de N dias com os N dias antes.
export function comparisonWindow(filters: Filters): ComparisonWindow {
  const from = Date.parse(filters.from);
  const to = Date.parse(filters.to);
  const length = to - from;
  const days = Math.max(1, Math.ceil((length - MINUTE) / DAY));
  const shift = days * DAY;
  const partialDay = length < DAY - MINUTE;
  const exactDays = Math.abs(length - days * DAY) < MINUTE;
  const plural = (n: number) => (n === 1 ? "1 dia" : `${n} dias`);
  return {
    from: new Date(from - shift).toISOString(),
    to: new Date(to - shift).toISOString(),
    label: partialDay
      ? "vs. ontem até este horário"
      : days === 1
        ? "vs. 24h anteriores"
        : `vs. ${plural(days)} anteriores`,
    snapshotLabel: partialDay
      ? "vs. início do dia"
      : !exactDays
        ? "vs. início do período"
        : days === 1
          ? "vs. 24h atrás"
          : `vs. ${plural(days)} atrás`,
  };
}

const time = (entry: HistoryEntry) => Date.parse(entry.CREATED_TIME);
const byTime = (a: HistoryEntry, b: HistoryEntry) =>
  time(a) - time(b) || a.ID - b.ID;

export interface FlowStats {
  count: number;
  average: number;
  // Tempo médio por etapa (chave `categoria:etapa`, a mesma de `stageKey`).
  stages: Map<string, { count: number; average: number }>;
}

// Movimentações e tempo médio por passagem numa janela, só com as linhas do
// histórico dessa janela. A passagem termina na movimentação seguinte do mesmo
// negócio; se ela não está na janela, a passagem ainda estava em andamento no
// fim da janela e conta até lá (ganho/perda conta zero, como no painel).
export function flowStats(
  rows: HistoryEntry[],
  start: number,
  end: number,
  filters: Filters,
  settings: Settings,
): FlowStats {
  const { enabledStage } = stageFilters(filters, settings);
  const byOwner = new Map<number, HistoryEntry[]>();
  const seen = new Set<number>();
  for (const entry of rows) {
    const at = time(entry);
    if (!Number.isFinite(at) || at < start || at > end || seen.has(entry.ID))
      continue;
    seen.add(entry.ID);
    const list = byOwner.get(entry.OWNER_ID);
    if (list) list.push(entry);
    else byOwner.set(entry.OWNER_ID, [entry]);
  }
  let count = 0;
  let total = 0;
  const perStage = new Map<string, { count: number; total: number }>();
  for (const list of byOwner.values()) {
    list.sort(byTime);
    list.forEach((entry, i) => {
      if (!enabledStage(entry.CATEGORY_ID, entry.STAGE_ID)) return;
      const next = list[i + 1];
      const finish = next
        ? time(next)
        : ["S", "F"].includes(entry.STAGE_SEMANTIC_ID)
          ? time(entry)
          : end;
      const spent = Math.max(0, finish - time(entry));
      count += 1;
      total += spent;
      const key = stageKey(entry.CATEGORY_ID, entry.STAGE_ID);
      const stage = perStage.get(key) ?? { count: 0, total: 0 };
      stage.count += 1;
      stage.total += spent;
      perStage.set(key, stage);
    });
  }
  const stages = new Map(
    [...perStage].map(([key, s]) => [
      key,
      { count: s.count, average: s.total / s.count },
    ]),
  );
  return { count, average: count ? total / count : 0, stages };
}

// Negócios em andamento e parados num instante passado (`at`), com a mesma
// regra do painel. Quem tem histórico lido usa a última etapa antes de `at`
// (sem nenhuma, o negócio ainda não existia). Quem não tem é ativo que não se
// moveu no período: estava na etapa atual desde `movedTime`.
export function snapshotStats(
  deals: Deal[],
  history: HistoryEntry[],
  filters: Filters,
  settings: Settings,
  at: number,
): { active: number; stalled: number } {
  const { enabledStage } = stageFilters(filters, settings);
  const byOwner = new Map<number, HistoryEntry[]>();
  for (const entry of history) {
    const list = byOwner.get(entry.OWNER_ID);
    if (list) list.push(entry);
    else byOwner.set(entry.OWNER_ID, [entry]);
  }
  const threshold = settings.stalledHours * 3600000;
  let active = 0;
  let stalled = 0;
  for (const deal of deals) {
    if (!matchesDealFilters(deal, filters)) continue;
    const entries = byOwner.get(deal.id);
    let categoryId = deal.categoryId;
    let stageId = deal.stageId;
    let open = !isClosed(deal);
    let enteredAt = deal.movedTime ? Date.parse(deal.movedTime) : NaN;
    if (entries?.length) {
      const before = entries
        .filter((entry) => Number.isFinite(time(entry)) && time(entry) < at)
        .sort(byTime)
        .at(-1);
      if (!before) continue;
      categoryId = before.CATEGORY_ID;
      stageId = before.STAGE_ID;
      open = !["S", "F"].includes(before.STAGE_SEMANTIC_ID);
      enteredAt = time(before);
    }
    if (!open || !enabledStage(categoryId, stageId)) continue;
    active += 1;
    if (Number.isFinite(enteredAt) && at - enteredAt >= threshold) stalled += 1;
  }
  return { active, stalled };
}

export interface ComparisonInput {
  filters: Filters;
  settings: Settings;
  window: ComparisonWindow;
  now: number;
  // Linhas do histórico do período atual e do anterior; ausentes quando a
  // leitura veio truncada (a comparação de fluxo fica indisponível).
  currentRows?: HistoryEntry[];
  previousRows?: HistoryEntry[];
  // Negócios e históricos completos do painel; ausentes quando o painel é
  // parcial (a fotografia do início do período não seria confiável).
  snapshot?: { deals: Deal[]; history: HistoryEntry[] };
  partial?: boolean;
}

export function buildComparison(input: ComparisonInput): DashboardComparison {
  const { filters, settings, window, now } = input;
  const result: DashboardComparison = {
    from: window.from,
    to: window.to,
    label: window.label,
    snapshotLabel: window.snapshotLabel,
  };
  const start = Date.parse(filters.from);
  const end = Math.min(Date.parse(filters.to), now);
  if (hasDealFilters(filters))
    result.flowUnavailable =
      "Sem comparação com filtro de responsável ou faturamento.";
  else if (!input.currentRows || !input.previousRows)
    result.flowUnavailable =
      "Sem comparação: o período tem movimentações demais para comparar.";
  else {
    const current = flowStats(input.currentRows, start, end, filters, settings);
    const previous = flowStats(
      input.previousRows,
      Date.parse(window.from),
      Date.parse(window.to),
      filters,
      settings,
    );
    result.movements = { current: current.count, previous: previous.count };
    if (current.count && previous.count)
      result.average = {
        current: current.average,
        previous: previous.average,
      };
    // Por etapa: só as que tiveram passagens nos dois períodos.
    const stages: Record<string, { current: number; previous: number }> = {};
    for (const [key, now] of current.stages) {
      const before = previous.stages.get(key);
      if (before)
        stages[key] = { current: now.average, previous: before.average };
    }
    result.stages = stages;
  }
  if (filters.stage)
    result.snapshotUnavailable = "Sem comparação com filtro de etapa.";
  else if (Date.parse(filters.to) < now - 10 * MINUTE)
    result.snapshotUnavailable =
      "Sem comparação: só para períodos que terminam agora.";
  else if (input.partial || !input.snapshot)
    result.snapshotUnavailable =
      "Sem comparação: os dados do painel são parciais.";
  else {
    const before = snapshotStats(
      input.snapshot.deals,
      input.snapshot.history,
      filters,
      settings,
      start,
    );
    result.active = { previous: before.active };
    result.stalled = { previous: before.stalled };
  }
  return result;
}
