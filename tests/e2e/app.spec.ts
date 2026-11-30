import { test, expect } from "@playwright/test";
test("painel, filtros e atualização manual", async ({ page }, testInfo) => {
  await page.goto("/dashboard");
  await expect(
    page.getByRole("heading", { name: "Jornada", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Atualizar", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByText("Modo demonstração", { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: `docs/screenshots/dashboard-${testInfo.project.name}.png`,
    fullPage: true,
  });
  await page.getByLabel("Pipeline", { exact: true }).selectOption("3");
  await expect(
    page.getByRole("button", { name: "Atualizar", exact: true }),
  ).toBeEnabled();
  const responsePromise = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/dashboard") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Atualizar", exact: true }).click();
  const data = await (await responsePromise).json();
  expect(
    data.movements.every(
      (m: { entry: { CATEGORY_ID: number } }) => m.entry.CATEGORY_ID === 3,
    ),
  ).toBeTruthy();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("visão geral cabe em iframe estreito e lembra a transparência reduzida", async ({
  page,
}) => {
  await page.route("**/preview-iframe", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<iframe title="Jornada" src="/dashboard" style="width:320px;height:680px;border:0"></iframe>',
    }),
  );
  await page.goto("/preview-iframe");
  const frame = page.frameLocator('iframe[title="Jornada"]');
  const toggle = frame.getByRole("button", {
    name: "Sempre reduzir transparência",
  });
  const movement = frame.locator(".stat-blue");
  const headerArt = frame.locator(".overview-hero-art");

  await expect(movement).toBeVisible();
  await expect(headerArt).toBeVisible();
  await expect(headerArt.locator("img")).toHaveJSProperty("naturalWidth", 1100);
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  expect(
    await frame.locator("html").evaluate((html) => html.scrollWidth),
  ).toBeLessThanOrEqual(320);

  await toggle.focus();
  await page.keyboard.press("Space");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(frame.locator(".topnav")).toHaveCSS("backdrop-filter", "none");
  await expect(movement).toHaveCSS("background-image", "none");
  await expect(headerArt).toBeHidden();

  await page.reload();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await frame.getByRole("link", { name: "Movimentações", exact: true }).click();
  await expect(
    frame.getByRole("heading", { name: "Movimentações", exact: true }),
  ).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(frame.locator(".topnav")).toHaveCSS("backdrop-filter", "none");
});

test("jornada mostra timeline e dados próprios do histórico", async ({
  page,
}, testInfo) => {
  await page.goto("/deal/8061/journey");
  await expect(
    page.getByRole("heading", { name: "Acme · Expansão comercial" }),
  ).toBeVisible();
  await expect(page.getByText("Você está aqui")).toBeVisible();
  await expect(page.locator(".timeline-item")).toHaveCount(4);
  await expect(
    page.getByText("Movido por Mariana Silva").first(),
  ).toBeVisible();
  await expect(
    page.locator(".journey-heading .pipeline-context"),
  ).toHaveText("Enterprise");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: `docs/screenshots/journey-${testInfo.project.name}.png`,
    fullPage: true,
  });
});
test("configurações persistem e afetam o painel", async ({ page }) => {
  await page.goto("/settings");
  await page
    .getByRole("spinbutton", { name: "Limite de horas para card parado" })
    .fill("24");
  await page
    .getByRole("switch", { name: "Movimentações", exact: true })
    .uncheck();
  await page.getByRole("button", { name: "Salvar preferências" }).click();
  await expect(page.getByRole("status")).toContainText("Preferências salvas");
  await page.reload();
  await expect(page.getByRole("spinbutton")).toHaveValue("24");
  await page.goto("/dashboard");
  await expect(
    page.getByRole("button", { name: "Atualizar", exact: true }),
  ).toBeEnabled();
  await expect(page.locator(".stat-card")).toHaveCount(3);
});
test("carregamento, erro com nova tentativa e lista vazia", async ({
  page,
}) => {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/dashboard", async (route) => {
    await gate;
    await route.fulfill({
      status: 403,
      json: {
        error:
          "Você não tem permissão para consultar o histórico desses negócios.",
        code: "ACCESS_DENIED",
      },
    });
  });
  await page.goto("/dashboard");
  await expect(
    page.getByRole("status", { name: "Carregando dados" }),
  ).toBeVisible();
  release();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Você não tem permissão",
  );
  await page.unroute("**/api/dashboard");
  await page.route("**/api/dashboard", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    await route.fulfill({
      json: {
        ...data,
        movements: [],
        stalled: [],
        retention: [],
        activeCount: 0,
        average: 0,
      },
    });
  });
  await page.getByRole("button", { name: "Tentar novamente" }).click();
  await expect(
    page.locator(".movements-panel").getByRole("heading", {
      name: "Nenhuma movimentação encontrada",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByText("Tudo fluindo por aqui")).toBeVisible();
});
test("telas de gestão, instalação e estado de negócio ausente", async ({
  page,
}) => {
  for (const [path, title] of [
    ["movements", "Movimentações"],
    ["stalled", "Negócios parados"],
    ["stages", "Etapas"],
  ]) {
    await page.goto(`/dashboard/${path}`);
    await expect(
      page.getByRole("heading", { name: title, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Atualizar", exact: true }),
    ).toBeEnabled();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
  await page.goto("/install");
  await expect(
    page.getByRole("button", { name: "Registrar placements" }),
  ).toBeDisabled();
  await page.goto("/deal/999999/journey");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Negócio não encontrado",
  );
});
test("valida período personalizado sem enviar consultas inválidas", async ({
  page,
}) => {
  await page.goto("/dashboard");
  await page.getByLabel("Período", { exact: true }).selectOption("custom");
  await expect(
    page.getByText("Escolha um período", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Data inicial").fill("2020-01-01");
  await page.getByLabel("Data final").fill("2020-01-02");
  await expect(
    page.locator(".movements-panel").getByRole("heading", {
      name: "Nenhuma movimentação encontrada",
      exact: true,
    }),
  ).toBeVisible();
});
test("histórico vazio e erro de consulta na aba do card", async ({ page }) => {
  await page.route("**/api/deal/8061", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    await route.fulfill({
      json: { ...data, visits: [], totalDuration: 0, lastMovement: null },
    });
  });
  await page.goto("/deal/8061/journey");
  await expect(
    page.getByText(
      "Nenhum histórico de etapas foi retornado para este negócio.",
      { exact: false },
    ),
  ).toBeVisible();
  await page.unroute("**/api/deal/8061");
  await page.route("**/api/deal/8061", (route) =>
    route.fulfill({
      status: 502,
      json: { error: "O Bitrix24 não respondeu a tempo.", code: "NETWORK" },
    }),
  );
  await page
    .getByRole("button", { name: "Atualizar jornada", exact: true })
    .first()
    .click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "O Bitrix24 não respondeu a tempo",
  );
});

test("navega pelo menu e usa a paginação das movimentações", async ({
  page,
}) => {
  await page.goto("/dashboard");
  await page
    .getByRole("navigation", { name: "Navegação principal" })
    .getByRole("link", { name: "Movimentações", exact: true })
    .click();
  await expect(page).toHaveURL("/dashboard/movements");
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  await expect(
    page.getByRole("button", { name: "Atualizar", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Próxima página" }).click();
  await expect(page.locator(".pagination")).toContainText("Página 2");
  await page.getByRole("button", { name: "Página anterior" }).click();
  await expect(page.locator(".pagination")).toContainText("Página 1");
});
test("autópsia aparece só em negócio fechado, com desvios e publicação", async ({
  page,
}, testInfo) => {
  await page.goto("/deal/8061/journey");
  await expect(page.getByText("Você está aqui")).toBeVisible();
  await expect(page.getByText("Autópsia do negócio")).toHaveCount(0);

  await page.goto("/deal/9001/journey");
  const panel = page.locator(".autopsy-panel");
  await expect(
    panel.getByRole("heading", { name: "Autópsia do negócio" }),
  ).toBeVisible();
  await expect(panel.locator(".outcome.won")).toBeVisible();
  await expect(panel.getByText("Negociação")).toBeVisible();
  await expect(
    panel.getByText("Proposta enviada → Qualificação"),
  ).toBeVisible();
  await expect(panel.getByText(/negócios ganhos deste funil/)).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: `docs/screenshots/autopsy-${testInfo.project.name}.png`,
    fullPage: true,
  });

  const request = page.waitForRequest(
    (r) => r.url().endsWith("/api/deal/9001/autopsy") && r.method() === "POST",
  );
  await panel.getByRole("button", { name: "Publicar na timeline" }).click();
  await request;
  await expect(panel.getByRole("status")).toContainText("Publicação simulada");
  await expect(panel.getByRole("button", { name: "Publicada" })).toBeDisabled();

  await page.goto("/deal/9005/journey");
  await expect(panel.locator(".outcome.lost")).toBeVisible();
  await expect(panel.getByText("Etapas puladas")).toBeVisible();
});
test("card aberto pelo painel tem botão para voltar ao painel", async ({
  page,
}) => {
  await page.goto("/dashboard/stalled");
  await page.locator('a[href*="/journey?source=dashboard"]').first().click();
  await expect(page).toHaveURL(/\/deal\/\d+\/journey\?source=dashboard/);
  const back = page.getByRole("link", { name: "Voltar ao painel" });
  await expect(back).toBeVisible();
  await back.click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("link", { name: "Visão geral" })).toBeVisible();
});
test("card aberto dentro do Bitrix24 não mostra o botão de voltar", async ({
  page,
}) => {
  await page.goto("/deal/8061/journey");
  await expect(
    page.getByRole("heading", { name: "Acme · Expansão comercial" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Voltar ao painel" }),
  ).toHaveCount(0);
});
test("card aberto dentro do Bitrix24 tem a logo da Jornada que leva ao painel completo", async ({
  page,
}) => {
  await page.goto("/deal/8061/journey");
  const logo = page.getByRole("link", {
    name: "Abrir o painel completo da Jornada",
  });
  await expect(logo).toBeVisible();
  await expect(logo).toHaveText("Jornada");
  // Fica no cabeçalho, ao lado do botão de atualizar.
  await expect(
    page.locator(".journey-heading .heading-actions").getByRole("button", {
      name: "Atualizar jornada",
    }),
  ).toBeVisible();
  // Abre o painel no mesmo quadro (a sessão só existe dentro dele).
  await logo.click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("link", { name: "Visão geral" })).toBeVisible();
  // Por ali, o painel tem o botão de voltar ao card de origem, que continua
  // ao trocar de aba do painel.
  const back = page.getByRole("link", { name: "Voltar ao card" });
  await expect(back).toBeVisible();
  await page.getByRole("link", { name: "Movimentações" }).click();
  await expect(page).toHaveURL(/\/dashboard\/movements$/);
  await expect(back).toBeVisible();
  await back.click();
  await expect(page).toHaveURL(/\/deal\/8061\/journey$/);
  await expect(
    page.getByRole("heading", { name: "Acme · Expansão comercial" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Abrir o painel completo da Jornada" }),
  ).toBeVisible();
});
test("painel aberto pelo menu (sem passar pela logo do card) não tem Voltar ao card", async ({
  page,
}) => {
  await page.goto("/dashboard");
  await expect(page.getByRole("link", { name: "Visão geral" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Voltar ao card" })).toHaveCount(
    0,
  );
  // Abrir um negócio pelo painel e voltar também não cria o botão.
  await page.goto("/dashboard/stalled");
  await page.locator('a[href*="/journey?source=dashboard"]').first().click();
  await page.getByRole("link", { name: "Voltar ao painel" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("link", { name: "Voltar ao card" })).toHaveCount(
    0,
  );
});
test("card aberto pelo painel não repete a logo ao lado de Voltar ao painel", async ({
  page,
}) => {
  await page.goto("/deal/8061/journey?source=dashboard");
  await expect(
    page.getByRole("link", { name: "Voltar ao painel" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Abrir o painel completo da Jornada" }),
  ).toHaveCount(0);
});
test("Movimentações e Parados buscam só a página aberta", async ({ page }) => {
  const full: string[] = [];
  const pages: { kind: string; page: number }[] = [];
  page.on("request", (request) => {
    if (request.method() !== "POST") return;
    if (request.url().endsWith("/api/dashboard")) full.push(request.url());
    if (request.url().endsWith("/api/dashboard/page"))
      pages.push(request.postDataJSON());
  });
  await page.goto("/dashboard/movements");
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  await expect(page.locator(".pagination")).toContainText("Página 1");
  await page.getByRole("button", { name: "Próxima página" }).click();
  await expect(page.locator(".pagination")).toContainText("Página 2");
  // Voltar para uma página já vista não busca de novo.
  const before = pages.length;
  await page.getByRole("button", { name: "Página anterior" }).click();
  await expect(page.locator(".pagination")).toContainText("Página 1");
  expect(pages.length).toBe(before);
  expect(pages.every((body) => body.kind === "movements")).toBe(true);
  expect(pages.map((body) => body.page)).toContain(2);
  await page.goto("/dashboard/stalled");
  await expect(
    page.getByRole("heading", { name: "Negócios parados", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".stalled-panel")).toBeVisible();
  expect(pages.at(-1)?.kind).toBe("stalled");
  // Nenhuma das duas abas pediu o painel completo.
  expect(full).toHaveLength(0);
});

// Lê uma coluna da tabela de Movimentações pelo título.
async function column(page: import("@playwright/test").Page, title: string) {
  return page.evaluate((name) => {
    const headers = [...document.querySelectorAll("thead th")];
    const index = headers.findIndex((th) => th.textContent?.trim() === name);
    return [...document.querySelectorAll("tbody tr")].map(
      (row) => row.children[index]?.textContent?.trim() ?? "",
    );
  }, title);
}
const reais = (text: string) =>
  Number(text.replace(/[^\d,]/g, "").replace(",", "."));
const DEFAULT_COLUMNS = [
  "Negócio",
  "Pipeline",
  "Movimentação",
  "Quando",
  "Movido por",
  "Pessoa responsável",
  "Faturamento",
];

test("Movimentações: filtros por responsável e faturamento", async ({
  page,
}) => {
  await page.goto("/dashboard/movements");
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  await expect(page.locator("thead th")).toHaveText(DEFAULT_COLUMNS);
  await expect
    .poll(async () => (await column(page, "Faturamento")).length)
    .toBeGreaterThan(0);
  const everyone = await page
    .locator(".count-badge")
    .filter({ hasText: "registros" })
    .textContent();
  const names = await column(page, "Pessoa responsável");
  expect(names.every((name) => name && name !== "Não informado")).toBe(true);

  await page
    .getByLabel("Responsável", { exact: true })
    .selectOption({ label: "Pedro Santos" });
  await expect
    .poll(async () => {
      const rows = await column(page, "Pessoa responsável");
      return rows.length > 0 && rows.every((name) => name === "Pedro Santos");
    })
    .toBe(true);
  await expect(
    page.locator(".count-badge").filter({ hasText: "registros" }),
  ).not.toHaveText(everyone ?? "");

  await page.getByRole("button", { name: "Limpar" }).click();
  await page.getByLabel("Faturamento mínimo").fill("50.000");
  await expect
    .poll(async () => {
      const rows = await column(page, "Faturamento");
      return rows.length > 0 && rows.every((text) => reais(text) >= 50000);
    })
    .toBe(true);
  await page.getByLabel("Faturamento máximo").fill("100000");
  await expect
    .poll(async () => {
      const rows = (await column(page, "Faturamento")).map(reais);
      return rows.length > 0 && rows.every((v) => v >= 50000 && v <= 100000);
    })
    .toBe(true);
  // Faixa invertida não consulta e explica o motivo.
  await page.getByLabel("Faturamento mínimo").fill("200000");
  await expect(
    page.getByText("O faturamento mínimo não pode ser maior"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Limpar" }).click();
  await expect(page.getByLabel("Faturamento mínimo")).toHaveValue("");
  await expect(page.getByLabel("Faturamento máximo")).toHaveValue("");
  await expect
    .poll(async () => (await column(page, "Faturamento")).length)
    .toBeGreaterThan(0);
});

test("Movimentações: seta do faturamento alterna maior→menor e menor→maior", async ({
  page,
}) => {
  await page.goto("/dashboard/movements");
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  await expect
    .poll(async () => (await column(page, "Faturamento")).length)
    .toBeGreaterThan(0);
  const header = page.locator("th", { hasText: "Faturamento" });
  await expect(header).toHaveAttribute("aria-sort", "none");
  const sortButton = header.locator(".sort-button");
  const sortedValues = async (direction: "desc" | "asc") => {
    await expect(header).toHaveAttribute(
      "aria-sort",
      direction === "desc" ? "descending" : "ascending",
    );
    return (await column(page, "Faturamento")).map(reais);
  };
  await sortButton.click();
  const desc = await expect
    .poll(async () => {
      const values = (await column(page, "Faturamento")).map(reais);
      return (
        values.length > 1 && values.every((v, i) => !i || values[i - 1] >= v)
      );
    })
    .toBe(true)
    .then(() => sortedValues("desc"));
  await sortButton.click();
  await expect
    .poll(async () => {
      const values = (await column(page, "Faturamento")).map(reais);
      return (
        values.length > 1 && values.every((v, i) => !i || values[i - 1] <= v)
      );
    })
    .toBe(true);
  const asc = await sortedValues("asc");
  // O maior valor de todas as páginas vem primeiro na ordem decrescente.
  expect(desc[0]).toBeGreaterThanOrEqual(asc.at(-1)!);
  expect(asc[0]).toBeLessThanOrEqual(desc.at(-1)!);
  // A ordenação vale para todas as páginas, não só a visível.
  await page.getByRole("button", { name: "Próxima página" }).click();
  await expect(page.locator(".pagination")).toContainText("Página 2");
  const second = (await column(page, "Faturamento")).map(reais);
  expect(second[0]).toBeGreaterThanOrEqual(asc.at(-1)!);
});

test("Movimentações: colunas se reorganizam pelo teclado e a ordem fica salva", async ({
  page,
}) => {
  await page.goto("/dashboard/movements");
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  await expect(page.locator("thead th")).toHaveText(DEFAULT_COLUMNS);
  await page.getByRole("button", { name: "Mover coluna Faturamento" }).focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  const moved = [
    "Negócio",
    "Pipeline",
    "Movimentação",
    "Quando",
    "Faturamento",
    "Movido por",
    "Pessoa responsável",
  ];
  await expect(page.locator("thead th")).toHaveText(moved);
  // Os valores acompanham o título.
  expect((await column(page, "Faturamento")).every((v) => /\d/.test(v))).toBe(
    true,
  );
  await page.reload();
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  await expect(page.locator("thead th")).toHaveText(moved);
  await page.getByRole("button", { name: "Restaurar colunas" }).click();
  await expect(page.locator("thead th")).toHaveText(DEFAULT_COLUMNS);
  await expect(
    page.getByRole("button", { name: "Restaurar colunas" }),
  ).toHaveCount(0);
});

test("Movimentações: arrastar acompanha o ponteiro, as vizinhas deslizam e a coluna assenta", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "arraste com mouse");
  await page.goto("/dashboard/movements");
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  await expect(page.locator("thead th")).toHaveText(DEFAULT_COLUMNS);
  const grip = page.getByRole("button", { name: "Mover coluna Pipeline" });
  const header = (await page
    .locator('th[data-column="pipeline"]')
    .boundingBox())!;
  const neighbour = (await page
    .locator('th[data-column="movement"]')
    .boundingBox())!;
  const from = (await grip.boundingBox())!;
  // A coluna assenta onde fica o seu centro: andar a metade de cada largura
  // leva o centro de Pipeline até o meio de Movimentação.
  const distance = (header.width + neighbour.width) / 2;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    from.x + from.width / 2 + distance,
    from.y + from.height / 2,
    { steps: 8 },
  );
  // Durante o arraste a coluna (cabeçalho e linhas) segue o ponteiro...
  const dragged = page.locator('th[data-column="pipeline"]');
  await expect(dragged).toHaveClass(/col-dragged/);
  await expect(page.locator("tbody tr:first-child td.col-dragged")).toHaveCount(
    1,
  );
  const moved = (await dragged.boundingBox())!;
  expect(moved.x).toBeGreaterThan(from.x + 50);
  // ...e a vizinha desliza para a casa que ficou livre.
  await expect(page.locator('th[data-column="movement"]')).toHaveCSS(
    "transform",
    /matrix\(1, 0, 0, 1, -\d+/,
  );
  await page.mouse.up();
  await expect(page.locator("thead th")).toHaveText([
    "Negócio",
    "Movimentação",
    "Pipeline",
    "Quando",
    "Movido por",
    "Pessoa responsável",
    "Faturamento",
  ]);
  // Depois de assentar, nada fica deslocado nem marcado como arrastado.
  await expect(page.locator(".col-dragged, .col-shift")).toHaveCount(0);
  await expect(page.locator('th[data-column="pipeline"]')).toHaveCSS(
    "transform",
    "none",
  );
});

test("Movimentações: arrastar pelo texto do título funciona e um clique não troca nada", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "arraste com mouse");
  await page.goto("/dashboard/movements");
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  await expect(page.locator("thead th")).toHaveText(DEFAULT_COLUMNS);
  await page.locator("th", { hasText: "Quando" }).getByText("Quando").click();
  await expect(page.locator("thead th")).toHaveText(DEFAULT_COLUMNS);
  const label = (await page
    .locator("th", { hasText: "Faturamento" })
    .getByText("Faturamento")
    .boundingBox())!;
  const first = (await page
    .locator("th", { hasText: "Negócio" })
    .boundingBox())!;
  await page.mouse.move(label.x + 5, label.y + label.height / 2);
  await page.mouse.down();
  await page.mouse.move(first.x + 20, first.y + first.height / 2, {
    steps: 12,
  });
  await page.mouse.up();
  await expect(page.locator("thead th")).toHaveText([
    "Faturamento",
    "Negócio",
    "Pipeline",
    "Movimentação",
    "Quando",
    "Movido por",
    "Pessoa responsável",
  ]);
});
// Datas (ms) da coluna "Quando" da página aberta, lidas do <time datetime>.
const whenStamps = (page: import("@playwright/test").Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('tbody td[data-column="when"] time')].map(
      (time) => Date.parse(time.getAttribute("datetime") ?? ""),
    ),
  );
const isOrdered = (values: number[], dir: "asc" | "desc") =>
  values.length > 1 &&
  values.every(
    (v, i) => !i || (dir === "asc" ? values[i - 1] <= v : values[i - 1] >= v),
  );

test("Movimentações: seta de Quando alterna da mais antiga para a mais recente e o contrário", async ({
  page,
}) => {
  await page.goto("/dashboard/movements");
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  await expect
    .poll(async () => (await whenStamps(page)).length)
    .toBeGreaterThan(1);
  const header = page.locator("th", { hasText: "Quando" });
  await expect(header).toHaveAttribute("aria-sort", "none");
  // Sem ordenação escolhida, a lista já vem da mais recente para a mais antiga.
  await expect
    .poll(async () => isOrdered(await whenStamps(page), "desc"))
    .toBe(true);
  const newest = (await whenStamps(page))[0];
  const sortButton = header.locator(".sort-button");
  // Primeiro clique: da mais antiga para a mais recente, em todas as páginas.
  await sortButton.click();
  await expect(header).toHaveAttribute("aria-sort", "ascending");
  await expect
    .poll(async () => isOrdered(await whenStamps(page), "asc"))
    .toBe(true);
  const firstAsc = await whenStamps(page);
  expect(firstAsc[0]).toBeLessThan(newest);
  await page.getByRole("button", { name: "Próxima página" }).click();
  await expect(page.locator(".pagination")).toContainText("Página 2");
  await expect
    .poll(async () => (await whenStamps(page))[0])
    .toBeGreaterThanOrEqual(firstAsc.at(-1)!);
  expect(isOrdered(await whenStamps(page), "asc")).toBe(true);
  // Segundo clique: volta à mais recente primeiro (e à primeira página).
  await sortButton.click();
  await expect(header).toHaveAttribute("aria-sort", "descending");
  await expect(page.locator(".pagination")).toContainText("Página 1");
  await expect
    .poll(async () => (await whenStamps(page))[0])
    .toBe(newest);
  expect(isOrdered(await whenStamps(page), "desc")).toBe(true);
  await sortButton.click();
  await expect(header).toHaveAttribute("aria-sort", "ascending");
  // Só uma ordenação por vez: escolher Faturamento solta a de Quando.
  await page
    .locator("th", { hasText: "Faturamento" })
    .locator(".sort-button")
    .click();
  await expect(
    page.locator("th", { hasText: "Faturamento" }),
  ).toHaveAttribute("aria-sort", "descending");
  await expect(header).toHaveAttribute("aria-sort", "none");
  // "Limpar" volta à ordem padrão.
  await page.getByRole("button", { name: "Limpar" }).click();
  await expect(
    page.locator("th", { hasText: "Faturamento" }),
  ).toHaveAttribute("aria-sort", "none");
});

const STALLED_COLUMNS = [
  "Negócio",
  "Pipeline",
  "Etapa atual",
  "Tempo parado",
  "Movido por",
  "Pessoa responsável",
  "Faturamento",
];

test("Parados: mesmas colunas de Movimentações, sem Quando, com os dados de cada uma", async ({
  page,
}) => {
  await page.goto("/dashboard/stalled");
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  await expect(page.locator("thead th")).toHaveText(STALLED_COLUMNS);
  await expect(page.locator("thead th", { hasText: "Quando" })).toHaveCount(0);
  // Só Tempo parado e Faturamento têm seta de ordenação.
  await expect(page.locator("thead .sort-button")).toHaveCount(2);
  for (const name of ["Tempo parado", "Faturamento"])
    await expect(
      page.locator("th", { hasText: name }).locator(".sort-button"),
    ).toHaveCount(1);
  const rows = page.locator("tbody tr");
  await expect(rows.first()).toBeVisible();
  for (const name of ["Pipeline", "Movido por", "Pessoa responsável"])
    expect((await column(page, name)).every((v) => v.length > 0)).toBe(true);
  expect((await column(page, "Faturamento")).every((v) => /\d/.test(v))).toBe(
    true,
  );
  expect(
    (await column(page, "Tempo parado")).every((v) => /\d/.test(v)),
  ).toBe(true);
});

// Negócios (título) da página aberta de Parados, na ordem da tabela.
const dealTitles = (page: import("@playwright/test").Page) =>
  column(page, "Negócio");

test("Parados: seta do faturamento alterna maior→menor e menor→maior", async ({
  page,
}) => {
  await page.goto("/dashboard/stalled");
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  const header = page.locator("th", { hasText: "Faturamento" });
  await expect(header).toHaveAttribute("aria-sort", "none");
  await expect
    .poll(async () => (await column(page, "Faturamento")).length)
    .toBeGreaterThan(0);
  const sortButton = header.locator(".sort-button");
  const inOrder = async (direction: "desc" | "asc") => {
    const values = (await column(page, "Faturamento")).map(reais);
    return (
      values.length > 1 &&
      values.every((v, i) =>
        !i
          ? true
          : direction === "desc"
            ? values[i - 1] >= v
            : values[i - 1] <= v,
      )
    );
  };
  await sortButton.click();
  await expect(header).toHaveAttribute("aria-sort", "descending");
  await expect.poll(() => inOrder("desc")).toBe(true);
  const biggest = reais((await column(page, "Faturamento"))[0]);
  await sortButton.click();
  await expect(header).toHaveAttribute("aria-sort", "ascending");
  await expect.poll(() => inOrder("asc")).toBe(true);
  const smallest = reais((await column(page, "Faturamento"))[0]);
  expect(smallest).toBeLessThanOrEqual(biggest);
  // Só uma ordenação por vez, e "Limpar" volta à ordem padrão.
  await page
    .locator("th", { hasText: "Tempo parado" })
    .locator(".sort-button")
    .click();
  await expect(header).toHaveAttribute("aria-sort", "none");
  await page.getByRole("button", { name: "Limpar" }).click();
  await expect(page.locator("th", { hasText: "Tempo parado" })).toHaveAttribute(
    "aria-sort",
    "none",
  );
});

test("Parados: seta do tempo parado inverte a ordem padrão (maior→menor)", async ({
  page,
}) => {
  await page.goto("/dashboard/stalled");
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  const header = page.locator("th", { hasText: "Tempo parado" });
  await expect(header).toHaveAttribute("aria-sort", "none");
  await expect
    .poll(async () => (await dealTitles(page)).length)
    .toBeGreaterThan(0);
  // Sem ordenação escolhida, a lista já vem do mais para o menos tempo parado.
  const longest = (await dealTitles(page))[0];
  const sortButton = header.locator(".sort-button");
  await sortButton.click();
  await expect(header).toHaveAttribute("aria-sort", "ascending");
  await expect.poll(async () => (await dealTitles(page))[0]).not.toBe(longest);
  // Crescente é o inverso exato da padrão: o mais parado fica na última página.
  const pagination = page.locator(".pagination");
  while (
    await page.getByRole("button", { name: "Próxima página" }).isEnabled()
  ) {
    await page.getByRole("button", { name: "Próxima página" }).click();
    await expect(pagination).toContainText("Página");
  }
  await expect.poll(async () => (await dealTitles(page)).at(-1)).toBe(longest);
  // Segundo clique volta ao mais parado primeiro, na primeira página.
  await sortButton.click();
  await expect(header).toHaveAttribute("aria-sort", "descending");
  await expect(pagination).toContainText("Página 1");
  await expect.poll(async () => (await dealTitles(page))[0]).toBe(longest);
});

test("Parados: colunas se reorganizam pelo teclado e a ordem fica salva", async ({
  page,
}) => {
  await page.goto("/dashboard/stalled");
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  await expect(page.locator("thead th")).toHaveText(STALLED_COLUMNS);
  await page.getByRole("button", { name: "Mover coluna Faturamento" }).focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  const moved = [
    "Negócio",
    "Pipeline",
    "Etapa atual",
    "Tempo parado",
    "Faturamento",
    "Movido por",
    "Pessoa responsável",
  ];
  await expect(page.locator("thead th")).toHaveText(moved);
  // Os valores acompanham o título.
  expect((await column(page, "Faturamento")).every((v) => /\d/.test(v))).toBe(
    true,
  );
  await page.reload();
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  await expect(page.locator("thead th")).toHaveText(moved);
  // A ordem de Parados é independente da de Movimentações.
  await page.goto("/dashboard/movements");
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  await expect(page.locator("thead th")).toHaveText(DEFAULT_COLUMNS);
  await page.goto("/dashboard/stalled");
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  await page.getByRole("button", { name: "Restaurar colunas" }).click();
  await expect(page.locator("thead th")).toHaveText(STALLED_COLUMNS);
  await expect(
    page.getByRole("button", { name: "Restaurar colunas" }),
  ).toHaveCount(0);
});

test("Parados: arrastar pelo texto do título troca a coluna de lugar", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "arraste com mouse");
  await page.goto("/dashboard/stalled");
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  await expect(page.locator("thead th")).toHaveText(STALLED_COLUMNS);
  const label = (await page
    .locator("th", { hasText: "Faturamento" })
    .getByText("Faturamento")
    .boundingBox())!;
  const first = (await page
    .locator("th", { hasText: "Negócio" })
    .boundingBox())!;
  await page.mouse.move(label.x + 5, label.y + label.height / 2);
  await page.mouse.down();
  await page.mouse.move(first.x + 20, first.y + first.height / 2, {
    steps: 12,
  });
  await page.mouse.up();
  await expect(page.locator("thead th")).toHaveText([
    "Faturamento",
    "Negócio",
    "Pipeline",
    "Etapa atual",
    "Tempo parado",
    "Movido por",
    "Pessoa responsável",
  ]);
  await expect(page.locator(".col-dragged, .col-shift")).toHaveCount(0);
});

test("etapas mostram o tempo médio no funil e a análise detalhada", async ({
  page,
}, testInfo) => {
  await page.goto("/dashboard/stages");
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  const panel = page.locator(".stage-time-panel");
  await expect(
    panel.getByRole("heading", { name: "Tempo médio no funil" }),
  ).toBeVisible();
  await expect(panel.locator(".stage-column").first()).toBeVisible();
  await expect(panel).toContainText("segura os negócios por mais tempo");
  await panel.getByRole("button", { name: "Ver mais detalhes" }).click();
  const dialog = page.getByRole("dialog", { name: "Tempo médio por etapa" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Faturamento em análise")).toBeVisible();
  await expect(dialog.getByText("Responsáveis no funil")).toBeVisible();
  await expect(dialog.getByText("Mariana Silva").first()).toBeVisible();
  // Clicar numa etapa troca o detalhamento.
  await dialog.locator(".range-row").first().click();
  await expect(dialog.locator(".range-row").first()).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(
    dialog.getByText("Negócios que mais demoraram nesta etapa"),
  ).toBeVisible();
  expect(
    await page.evaluate(() => {
      const body = document.querySelector(".insight-body")!;
      return body.scrollWidth <= body.clientWidth;
    }),
  ).toBe(true);
  await page.screenshot({
    path: `docs/screenshots/stages-details-${testInfo.project.name}.png`,
  });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("etapas alternam o gráfico entre colunas e pizza", async ({
  page,
}, testInfo) => {
  await page.goto("/dashboard/stages");
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  const panel = page.locator(".stage-time-panel");
  await expect(panel.locator(".stage-column").first()).toBeVisible();
  await expect(panel.locator(".pie-chart")).toHaveCount(0);
  await panel.getByRole("button", { name: "Pizza" }).click();
  await expect(panel.locator(".pie-chart")).toBeVisible();
  await expect(panel.locator(".stage-column")).toHaveCount(0);
  const slices = panel.locator(".pie-slice");
  expect(await slices.count()).toBeGreaterThanOrEqual(2);
  // Os percentuais da legenda somam 100,0%.
  const shares = await panel.locator(".pie-legend-share").allTextContents();
  const sum = shares
    .map((text) => Number(text.replace("%", "").replace(",", ".")))
    .reduce((a, b) => a + b, 0);
  expect(Math.round(sum * 10) / 10).toBe(100);
  await expect(panel.locator(".pie-note")).toContainText("soma dos tempos");
  // A escolha vale também na janela de detalhes.
  await panel.getByRole("button", { name: "Ver mais detalhes" }).click();
  const dialog = page.getByRole("dialog", { name: "Tempo médio por etapa" });
  await expect(dialog.locator(".pie-chart")).toBeVisible();
  await expect(dialog.locator(".pie-table")).toContainText("Soma das etapas");
  expect(
    await page.evaluate(() => {
      const body = document.querySelector(".insight-body")!;
      return body.scrollWidth <= body.clientWidth;
    }),
  ).toBe(true);
  await page.screenshot({
    path: `docs/screenshots/stages-pie-${testInfo.project.name}.png`,
  });
  // Clicar numa linha da tabela seleciona a etapa.
  await dialog.locator(".pie-table tbody tr").nth(1).click();
  await expect(dialog.locator(".pie-table tbody tr").nth(1)).toHaveClass(
    /is-selected/,
  );
  await dialog.getByRole("button", { name: "Colunas" }).click();
  await expect(dialog.locator(".range-row").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel.locator(".stage-column").first()).toBeVisible();
});

const STAGE_TABLE_COLUMNS = [
  "Etapa / pipeline",
  "Tempo médio",
  "Maior tempo",
  "Negócios na amostra",
  "Atuais",
  "Acima do limite",
];

test("Etapas: Detalhamento por etapa tem colunas arrastáveis e a ordem fica salva", async ({
  page,
}) => {
  await page.goto("/dashboard/stages");
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  const panel = page
    .locator("section.panel")
    .filter({
      has: page.getByRole("heading", { name: "Detalhamento por etapa" }),
    });
  await expect(panel.locator("thead th")).toHaveText(STAGE_TABLE_COLUMNS);
  await panel.getByRole("button", { name: "Mover coluna Maior tempo" }).focus();
  await page.keyboard.press("ArrowLeft");
  const moved = [
    "Etapa / pipeline",
    "Maior tempo",
    "Tempo médio",
    "Negócios na amostra",
    "Atuais",
    "Acima do limite",
  ];
  await expect(panel.locator("thead th")).toHaveText(moved);
  await page.reload();
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  await expect(panel.locator("thead th")).toHaveText(moved);
  await panel.getByRole("button", { name: "Restaurar colunas" }).click();
  await expect(panel.locator("thead th")).toHaveText(STAGE_TABLE_COLUMNS);
  await expect(
    panel.getByRole("button", { name: "Restaurar colunas" }),
  ).toHaveCount(0);
});

test("Etapas: setas de Tempo médio e Maior tempo ordenam o Detalhamento por etapa", async ({
  page,
}) => {
  await page.goto("/dashboard/stages");
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  const panel = page
    .locator("section.panel")
    .filter({
      has: page.getByRole("heading", { name: "Detalhamento por etapa" }),
    });
  const average = panel.locator("th", { hasText: "Tempo médio" });
  const maximum = panel.locator("th", { hasText: "Maior tempo" });
  await expect(panel.locator("tbody tr").first()).toBeVisible();
  // Padrão: Decrescente pelo tempo médio, igual ao seletor ao lado.
  await expect(average).toHaveAttribute("aria-sort", "descending");
  await expect(maximum).toHaveAttribute("aria-sort", "none");
  // Tempo médio alterna Decrescente / Crescente e acompanha o seletor.
  await average.locator(".sort-button").click();
  await expect(average).toHaveAttribute("aria-sort", "ascending");
  await expect(
    panel.getByRole("button", { name: "Crescente", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  // Maior tempo: primeiro clique do maior para o menor, depois alterna.
  await maximum.locator(".sort-button").click();
  await expect(maximum).toHaveAttribute("aria-sort", "descending");
  await expect(average).toHaveAttribute("aria-sort", "none");
  const first = (await panel.locator("tbody tr").first().textContent()) ?? "";
  await maximum.locator(".sort-button").click();
  await expect(maximum).toHaveAttribute("aria-sort", "ascending");
  await expect
    .poll(
      async () => (await panel.locator("tbody tr").first().textContent()) ?? "",
    )
    .not.toBe(first);
  // Escolher uma opção do seletor solta a ordenação por Maior tempo.
  await panel.getByRole("button", { name: "Funil", exact: true }).click();
  await expect(maximum).toHaveAttribute("aria-sort", "none");
  await expect(average).toHaveAttribute("aria-sort", "none");
});

test("Etapas: trocar a ordem não rola a página", async ({
  page,
}, testInfo) => {
  // Na emulação mobile o Playwright rola sozinho para acertar o clique.
  test.skip(testInfo.project.name !== "desktop", "clique com mouse");
  await page.goto("/dashboard/stages");
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  const panel = page.locator("section.panel").filter({
    has: page.getByRole("heading", { name: "Detalhamento por etapa" }),
  });
  await expect(panel.locator("tbody tr").first()).toBeVisible();
  const toggle = panel.getByRole("button", { name: "Crescente", exact: true });
  // Posiciona o seletor no meio da janela, sem rolagem suave.
  await toggle.evaluate((el) => {
    document.documentElement.style.scrollBehavior = "auto";
    el.scrollIntoView({ block: "center" });
  });
  const scrollY = () => page.evaluate(() => Math.round(window.scrollY));
  const before = await scrollY();
  expect(before).toBeGreaterThan(0);
  // Uma reordenação completa (Crescente) e depois a ordenação pelas colunas.
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(500);
  expect(await scrollY()).toBe(before);
  await panel.getByRole("button", { name: "Funil", exact: true }).click();
  await page.waitForTimeout(500);
  expect(await scrollY()).toBe(before);
  await panel
    .locator("th", { hasText: "Maior tempo" })
    .locator(".sort-button")
    .click();
  await page.waitForTimeout(500);
  expect(await scrollY()).toBe(before);
});

test("Etapas: seletor de tipo de etapa começa em Em andamento, mostra as etapas de conclusão e lembra a escolha", async ({
  page,
}) => {
  await page.goto("/dashboard/stages");
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  const group = page.getByRole("group", { name: "Tipo de etapa" });
  const open = group.getByRole("button", { name: "Em andamento", exact: true });
  const closed = group.getByRole("button", {
    name: "Finalizados",
    exact: true,
  });
  const all = group.getByRole("button", {
    name: "Em andamento + finalizados",
    exact: true,
  });
  await expect(open).toHaveAttribute("aria-pressed", "true");
  const list = page.locator("section.panel").filter({
    has: page.getByRole("heading", { name: "Tempo médio por etapa" }),
  });
  const row = (name: string) =>
    list.locator(".retention-row", { hasText: name }).first();
  // Em andamento: só etapas normais (as de conclusão não entram).
  await expect(row("Qualificação")).toBeVisible();
  await expect(
    list.locator(".retention-row", { hasText: "Perdido" }),
  ).toHaveCount(0);
  const openLabel = await row("Qualificação")
    .locator(".retention-label")
    .innerText();
  // Finalizados: só etapas de conclusão; a etapa final (Perdido) fica sem tempo.
  const request = page.waitForRequest(
    (r) =>
      r.url().endsWith("/api/dashboard") &&
      r.method() === "POST" &&
      r.postDataJSON().filters.stageStatus === "closed",
  );
  await closed.click();
  await request;
  await expect(closed).toHaveAttribute("aria-pressed", "true");
  await expect(row("Perdido")).toBeVisible();
  // Sem tempo na etapa: mostra o ciclo médio e o resumo de conclusão.
  await expect(row("Perdido").locator(".retention-value")).toContainText(
    "ciclo médio",
  );
  const summary = row("Perdido").locator(".retention-extra");
  await expect(summary).toContainText("Faturamento");
  await expect(summary).toContainText("Ciclo: mediana");
  await expect(summary).toContainText("Vieram de");
  await expect(summary).toContainText("Por responsável");
  await expect(
    list.locator(".retention-row", { hasText: "Qualificação" }),
  ).toHaveCount(0);
  // Em andamento + finalizados: as duas; a etapa normal não muda de valor.
  await all.click();
  await expect(all).toHaveAttribute("aria-pressed", "true");
  await expect(row("Perdido")).toBeVisible();
  await expect(row("Qualificação")).toBeVisible();
  expect(await row("Qualificação").locator(".retention-label").innerText()).toBe(
    openLabel,
  );
  // A janela de detalhes traz o painel completo das etapas de conclusão.
  await page.getByRole("button", { name: "Ver mais detalhes" }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: "Etapas de conclusão" }),
  ).toBeVisible();
  const card = dialog.locator(".final-stage-card", { hasText: "Perdido" });
  await expect(card).toContainText("Ticket médio");
  await expect(card).toContainText("Ciclo médio até concluir");
  await expect(card.getByRole("heading", { name: "De onde vieram" })).toBeVisible();
  await expect(card.getByRole("heading", { name: "Por responsável" })).toBeVisible();
  await dialog.getByRole("button", { name: "Fechar detalhes" }).click();
  // A escolha fica salva ao recarregar.
  await page.reload();
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  await expect(
    page
      .getByRole("group", { name: "Tipo de etapa" })
      .getByRole("button", { name: "Em andamento + finalizados", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("Visão geral não envia o filtro de situação das Etapas", async ({ page }) => {
  const request = page.waitForRequest(
    (r) => r.url().endsWith("/api/dashboard") && r.method() === "POST",
  );
  await page.goto("/dashboard");
  const body = (await request).postDataJSON();
  expect(body.filters.stageStatus).toBeUndefined();
});

test("Etapas: funil de conversão mostra o destino de cada entrada e explica o filtro de finalizados", async ({
  page,
}, testInfo) => {
  await page.goto("/dashboard/stages");
  await page.getByLabel("Período", { exact: true }).selectOption("30d");
  const panel = page.locator(".funnel-panel");
  await expect(
    panel.getByRole("heading", { name: "Conversão no funil" }),
  ).toBeVisible();
  const rows = panel.locator(".funnel-row");
  await expect(rows.first()).toBeVisible();
  // Cada linha traz os números da etapa em texto, não só em cor.
  await expect(rows.first()).toHaveAttribute("aria-label", /entradas/);
  await expect(panel.locator(".funnel-legend")).toContainText("Avançou");
  // Na ordem do funil, só com etapas em andamento (sem ganho/perda).
  await expect(panel.locator(".funnel-row", { hasText: "Perdido" })).toHaveCount(
    0,
  );
  if (testInfo.project.name === "desktop") {
    await rows.nth(1).hover();
    await expect(page.getByRole("tooltip")).toContainText(
      "avanço (dos que saíram)",
    );
  }
  expect(
    await page.evaluate(() => {
      const list = document.querySelector(".funnel-list")!;
      return list.scrollWidth <= list.clientWidth;
    }),
  ).toBe(true);
  // Só finalizados: não há conversão entre etapas para mostrar, e a tela explica.
  await page
    .getByRole("group", { name: "Tipo de etapa" })
    .getByRole("button", { name: "Finalizados", exact: true })
    .click();
  await expect(panel).toContainText("O funil usa as etapas em andamento");
  await expect(panel.locator(".funnel-row")).toHaveCount(0);
  await expect(
    page
      .getByRole("group", { name: "Tipo de etapa" })
      .getByRole("button", { name: "Finalizados", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("Visão geral compara cada indicador com uma referência", async ({
  page,
  isMobile,
}) => {
  await page.goto("/dashboard");
  const cards = page.locator(".stat-grid .stat-card");
  await expect(cards.first().locator(".stat-compare")).toBeVisible();
  await expect(page.locator(".stat-grid .stat-compare")).toHaveCount(4);
  // Fluxo contra o período anterior; fotografia contra o início do período.
  await expect(page.locator(".stat-blue .stat-compare")).toContainText(
    "vs. 7 dias anteriores",
  );
  await expect(page.locator(".stat-mint .stat-compare")).toContainText(
    "vs. 7 dias atrás",
  );
  await expect(page.locator(".stat-coral .stat-detail")).toContainText(
    "% dos ativos",
  );
  // Cada variação tem um tom (bom, ruim ou neutro).
  for (const compare of await page.locator(".stat-grid .stat-compare").all())
    await expect(compare).toHaveAttribute("data-tone", /good|bad|neutral/);
  // A dica abre ao passar o mouse (ou ao focar/tocar) e mostra a referência.
  const tip = page.getByRole("tooltip");
  const movement = page.locator(".stat-blue .stat-compare");
  if (isMobile) await movement.tap();
  else await movement.hover();
  await expect(tip).toBeVisible();
  await expect(tip).toContainText("Movimentações antes");
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
  // A lista "Tempo médio por etapa" também compara cada etapa.
  const stageCompare = page.locator(".retention-panel .stat-compare").first();
  await expect(stageCompare).toBeVisible();
  await stageCompare.focus();
  await expect(tip).toContainText("Média antes");
});

test("comparação some com filtro de etapa e diz o motivo", async ({ page }) => {
  await page.goto("/dashboard");
  const response = await page.request.post("/api/dashboard", {
    headers: { origin: "http://localhost:3000" },
    data: {
      filters: {
        from: new Date(Date.now() - 7 * 86400000).toISOString(),
        to: new Date().toISOString(),
        stage: "NEW",
      },
      settings: {
        stalledHours: 72,
        monitoredPipelines: [],
        ignoredStages: [],
        defaultPeriod: "7d",
        indicators: { movements: true, active: true, stalled: true, average: true },
      },
    },
  });
  const data = await response.json();
  expect(data.comparison.movements).toBeDefined();
  expect(data.comparison.active).toBeUndefined();
  expect(data.comparison.snapshotUnavailable).toMatch(/etapa/);
});
