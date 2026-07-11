(() => {
  "use strict";
  const csrfToken = document.querySelector('meta[name="csrf-token"]')?.content || "";
  const money = (value) => `৳${Number(value || 0).toLocaleString()}`;
  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const dataNode = document.getElementById("dashboard-data");
  if (dataNode && window.Chart) {
    const data = JSON.parse(dataNode.textContent);
    const styles = getComputedStyle(document.documentElement);
    const chartText = styles.getPropertyValue("--muted").trim() || "#9ab8c4";
    const chartGrid = styles.getPropertyValue("--chart-grid").trim() || "rgba(47,112,139,.12)";
    const tooltipBackground = styles.getPropertyValue("--chart-tooltip").trim() || "#173b49";
    const tooltipText = styles.getPropertyValue("--chart-tooltip-text").trim() || "#f5ffff";
    const formatCompact = (value) => `৳${Math.round(Number(value) / 1000)}k`;
    Chart.defaults.font.family = '"Segoe UI", "Nirmala UI", Arial, sans-serif';
    Chart.defaults.color = chartText;
    const sharedOptions = {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { intersect: false, mode: "index" },
      animation: { duration: 550 },
      plugins: {
        legend: { position: "bottom", align: "start", labels: { color: chartText, usePointStyle: true, pointStyleWidth: 9, boxWidth: 8, boxHeight: 8, padding: 18 } },
        tooltip: { backgroundColor: tooltipBackground, borderColor: "rgba(91,147,176,.35)", borderWidth: 1, titleColor: tooltipText, bodyColor: tooltipText, padding: 12, displayColors: true, callbacks: { label: (context) => ` ${context.dataset.label}: ${money(context.parsed.y)}` } },
      },
      scales: {
        x: { ticks: { color: chartText, padding: 8 }, grid: { display: false }, border: { color: chartGrid } },
        y: { ticks: { color: chartText, padding: 8, callback: formatCompact }, grid: { color: chartGrid, drawTicks: false }, border: { display: false }, beginAtZero: true },
      },
    };
    const pointStyles = ["circle", "rectRounded", "triangle"];
    new Chart(document.getElementById("providerRunwayChart"), {
      type: "line",
      data: { labels: data.labels, datasets: data.providers.map((provider, index) => ({ label: provider.name, data: provider.values, borderColor: provider.color, backgroundColor: provider.color, fill: false, tension: 0.28, pointRadius: 3, pointHoverRadius: 6, pointStyle: pointStyles[index % pointStyles.length], borderWidth: 2.5 })) },
      options: sharedOptions,
    });
    new Chart(document.getElementById("cashRunwayChart"), {
      type: "line",
      data: { labels: data.labels, datasets: [{ label: data.cash.name, data: data.cash.values, borderColor: data.cash.color, backgroundColor: "rgba(156,217,222,.16)", fill: true, tension: 0.26, pointRadius: 2.5, pointHoverRadius: 5, borderWidth: 2.5 }] },
      options: { ...sharedOptions, plugins: { ...sharedOptions.plugins, legend: { display: false } }, scales: { ...sharedOptions.scales, x: { ...sharedOptions.scales.x, ticks: { ...sharedOptions.scales.x.ticks, maxRotation: 0, autoSkip: true, maxTicksLimit: 4 } }, y: { ...sharedOptions.scales.y, ticks: { ...sharedOptions.scales.y.ticks, maxTicksLimit: 4 } } } },
    });
  }

  document.querySelectorAll(".filter").forEach((button) => button.addEventListener("click", () => {
    document.querySelectorAll(".filter").forEach((item) => { item.classList.remove("active"); item.setAttribute("aria-pressed", "false"); });
    button.classList.add("active"); button.setAttribute("aria-pressed", "true");
    document.querySelectorAll(".alert-detail").forEach((card) => { card.hidden = button.dataset.filter !== "all" && card.dataset.provider !== button.dataset.filter; });
  }));

  const simulationForm = document.getElementById("simulationForm");
  const demandRange = document.getElementById("demandMultiplier");
  if (demandRange) demandRange.addEventListener("input", () => { document.getElementById("demandValue").value = `${Number(demandRange.value).toFixed(1)}×`; });
  if (simulationForm) simulationForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const stateNode = document.getElementById("simState"); const resultsNode = document.getElementById("simulationResults");
    stateNode.textContent = "Running…"; stateNode.className = "status watch"; resultsNode.replaceChildren(element("p", "muted", "Evaluating bounded synthetic scenario…"));
    try {
      const response = await fetch("/api/simulate", { method: "POST", headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken }, body: JSON.stringify(Object.fromEntries(new FormData(simulationForm))) });
      if (!response.ok) throw new Error("Simulation could not be completed");
      const payload = await response.json(); resultsNode.replaceChildren();
      payload.data.forEach((provider) => {
        const row = element("div", "sim-row"); const summary = element("div"); summary.append(element("strong", "", provider.name), element("span", "", provider.shortageHour ? `Possible shortage in about ${provider.shortageHour}h` : "No shortage within 6h"));
        if (provider.fallback) summary.append(element("small", "", provider.fallback));
        const confidence = element("div", "sim-confidence"); confidence.append(element("b", "", `${Math.round(provider.confidence * 100)}%`), element("span", "", "confidence"));
        const chart = element("div", "sim-chart");
        const bars = element("div", "spark-bars"); bars.setAttribute("role", "img"); bars.setAttribute("aria-label", `${provider.name} projected balances: ${provider.projection.map(money).join(", ")}`);
        const scale = Math.max(provider.balance, ...provider.projection, 1);
        provider.projection.forEach((value, index) => { const bar = element("i"); bar.style.height = `${Math.min(52, Math.max(value === 0 ? 2 : 4, value / scale * 52))}px`; bar.title = `Hour ${index + 1}: ${money(value)}`; bar.setAttribute("aria-label", `Hour ${index + 1}: ${money(value)}`); bars.append(bar); });
        const endpoints = element("span", "sim-endpoints", `Now ${money(provider.balance)}  →  +6h ${money(provider.projection.at(-1))}`);
        chart.append(bars, endpoints); row.append(summary, confidence, chart); resultsNode.append(row);
      });
      stateNode.textContent = "Complete"; stateNode.className = "status resolved";
    } catch (error) { stateNode.textContent = "Safe fallback"; stateNode.className = "status escalated"; resultsNode.replaceChildren(element("p", "text-danger", `${error.message}. No state was changed.`)); }
  });

  document.querySelectorAll(".ai-explain").forEach((button) => button.addEventListener("click", async () => {
    const output = document.getElementById(`ai-${button.dataset.alertId}`); output.hidden = false; output.replaceChildren(element("p", "muted", "Creating an evidence-grounded bilingual briefing…")); button.disabled = true;
    try {
      const response = await fetch(`/api/alerts/${encodeURIComponent(button.dataset.alertId)}/explain`, { method: "POST", headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken }, body: "{}" });
      const payload = await response.json(); if (!response.ok) throw new Error(payload.error || "Briefing unavailable");
      const result = payload.data; const heading = element("div", "ai-output-head"); heading.append(element("strong", "", result.mode === "ai" ? "OpenAI-assisted briefing" : "Safe deterministic briefing"), element("span", "status healthy", payload.cached ? "cached" : result.mode));
      const english = element("div"); english.append(element("span", "eyebrow", "English"), element("p", "", result.english));
      const bangla = element("div"); bangla.lang = "bn"; bangla.append(element("span", "eyebrow", "বাংলা"), element("p", "", result.bangla));
      const next = element("div"); next.append(element("span", "eyebrow", "Deterministic safe next step"), element("p", "", result.safeNextStep));
      if (result.banglaNextStep) { const banglaNext = element("p", "", result.banglaNextStep); banglaNext.lang = "bn"; next.append(banglaNext); }
      const caveats = element("ul", "ai-caveats"); result.caveats.forEach((caveat) => caveats.append(element("li", "", caveat)));
      output.replaceChildren(heading, english, bangla, next, caveats);
    } catch (error) { output.replaceChildren(element("p", "text-danger", error.message)); }
    finally { button.disabled = false; }
  }));

  const providerSelect = document.getElementById("provider");
  if (providerSelect) {
    const syncProviderFields = () => {
      const option = providerSelect.selectedOptions[0];
      document.getElementById("balance").value = option.dataset.balance || 0;
      document.getElementById("alternateBalance").value = option.dataset.alt || "";
      document.getElementById("feedStatus").value = option.dataset.status || "healthy";
      document.getElementById("updatedMinutesAgo").value = option.dataset.age || 0;
    };
    providerSelect.addEventListener("change", syncProviderFields); syncProviderFields();
  }

  const areaSelect = document.querySelector(".area-select");
  if (areaSelect) areaSelect.addEventListener("change", () => areaSelect.form.submit());
})();
