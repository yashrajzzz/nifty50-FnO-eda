(function () {
  const API_BASE = window.FNO_API_BASE || "http://localhost:8000/api/v1";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const inr = n => Math.round(n).toLocaleString("en-IN");
  const f1 = n => Number(n).toFixed(1);
  const sign = (n, d = 1) => (n >= 0 ? "+" : "−") + Math.abs(n).toFixed(d);

  const C = {
    brand: "#3D3BF3", sky: "#2AA7E1", amber: "#F2A31B", up: "#0E9F7E", down: "#E5484D",
    ink: "#0F1836", muted: "#68729A", grid: "#E9ECF5", mid: "#D5DAEA"
  };

  /* ---------- helpers ---------- */
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, b, t) => {
    const A = hex(a), B = hex(b), u = Math.max(0, Math.min(1, t));
    return `rgb(${A.map((x, i) => Math.round(x + (B[i] - x) * u)).join(",")})`;
  };
  const lum = rgb => {
    const [r, g, b] = rgb.match(/\d+/g).map(Number);
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  };
  const div = (v, max) => {
    const t = Math.min(1, Math.abs(v) / (max || 1));
    return v >= 0 ? mix("#EEF0F6", "#0E9F7E", t) : mix("#EEF0F6", "#E5484D", t);
  };
  const seq = (v, lo, hi) => mix("#EEF0FF", "#3D3BF3", (v - lo) / (hi - lo || 1));
  const ink = bg => (lum(bg) < 0.58 ? "#fff" : C.ink);

  const tip = $("#tip");
  function showTip(e, html) {
    tip.innerHTML = html;
    tip.classList.add("show");
    tip.style.left = e.clientX + "px";
    tip.style.top = e.clientY + "px";
  }
  const hideTip = () => tip.classList.remove("show");

  /* Chart.js defaults */
  Chart.defaults.font.family = "'Figtree','Segoe UI',system-ui,sans-serif";
  Chart.defaults.font.size = 12;
  Chart.defaults.color = C.muted;
  Chart.defaults.borderColor = C.grid;
  Chart.defaults.animation.duration = 700;
  Chart.defaults.plugins.legend.labels.usePointStyle = true;
  Chart.defaults.plugins.legend.labels.boxWidth = 8;
  Chart.defaults.plugins.legend.labels.boxHeight = 8;
  Chart.defaults.plugins.legend.labels.padding = 16;
  Object.assign(Chart.defaults.plugins.tooltip, {
    backgroundColor: C.ink, titleColor: "#fff", bodyColor: "#E5E9FF", padding: 10, cornerRadius: 9,
    boxPadding: 4, titleFont: { weight: "700" }, usePointStyle: true
  });
  Chart.defaults.elements.point.radius = 0;
  Chart.defaults.elements.point.hoverRadius = 5;
  Chart.defaults.elements.line.borderWidth = 2;
  Chart.defaults.elements.line.tension = 0.15;

  const crosshair = {
    id: "crosshair",
    afterDatasetsDraw(ch) {
      const a = ch.tooltip && ch.tooltip.getActiveElements && ch.tooltip.getActiveElements();
      if (!ch.options.plugins.crosshair || !a || !a.length) return;
      const { ctx, chartArea: ca } = ch, x = a[0].element.x;
      ctx.save();
      ctx.strokeStyle = C.mid;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(x, ca.top);
      ctx.lineTo(x, ca.bottom);
      ctx.stroke();
      ctx.restore();
    }
  };
  Chart.register(crosshair);

  const mo = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const fmtDate = s => {
    const d = new Date(s);
    return `${d.getUTCDate()} ${mo[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  };
  const yearTick = labels => function (v) {
    const s = labels[v];
    if (!s) return "";
    const prev = labels[v - 1];
    return (!prev || prev.slice(0, 4) !== s.slice(0, 4)) ? s.slice(0, 4) : "";
  };

  const charts = {};
  function mk(id, cfg) {
    const el = document.getElementById(id);
    if (!el) return null;
    if (charts[id]) {
      charts[id].destroy();
    }
    cfg.options = cfg.options || {};
    cfg.options.responsive = true;
    cfg.options.maintainAspectRatio = false;
    charts[id] = new Chart(el, cfg);
    return charts[id];
  }

  function grad(ctx, c) {
    const a = ctx.chart.chartArea;
    if (!a) return c;
    const g = ctx.chart.ctx.createLinearGradient(0, a.top, 0, a.bottom);
    g.addColorStop(0, c);
    g.addColorStop(1, "rgba(255,255,255,0)");
    return g;
  }

  const timeAxis = labels => ({
    grid: { display: false },
    border: { color: C.mid },
    ticks: { callback: yearTick(labels), autoSkip: false, maxRotation: 0, align: "start" }
  });
  const yAxis = (title, extra = {}) => Object.assign({
    grid: { color: C.grid },
    border: { display: false },
    title: title ? { display: true, text: title, color: C.muted } : undefined
  }, extra);
  const idx = { mode: "index", intersect: false };

  /* ---------- heatmap builder ---------- */
  function heat(el, { rows, cols, vals, color, fmt, tipFn, corner = "" }) {
    el.style.gridTemplateColumns = `auto repeat(${cols.length},minmax(0,1fr))`;
    let h = `<div class="lbl">${corner}</div>` + cols.map(c => `<div class="lbl">${c}</div>`).join("");
    rows.forEach((r, i) => {
      h += `<div class="lbl rl">${r}</div>`;
      cols.forEach((c, j) => {
        const v = vals[i][j];
        if (v == null) { h += '<div class="cell"></div>'; return; }
        const bg = color(v, i, j);
        h += `<div class="cell" style="background:${bg};color:${ink(bg)}" data-t="${tipFn(v, r, c).replace(/"/g, "&quot;")}">${fmt(v)}</div>`;
      });
    });
    el.innerHTML = h;
    $$(".cell[data-t]", el).forEach(c => {
      c.addEventListener("mousemove", e => showTip(e, c.dataset.t));
      c.addEventListener("mouseleave", hideTip);
    });
  }

  /* =====================================================
     PAGE BUILDERS (100% live FastAPI data)
  ===================================================== */
  let F = null;
  const built = {};
  const B = {};

  B.overview = () => {
    const s = F.stats;
    $("#heroMini").innerHTML = `
      <div><dt>Trading days</dt><dd>${inr(s.days)}</dd></div>
      <div><dt>Latest 20d volatility</dt><dd>${f1(F.last.rv)}%</dd></div>
      <div><dt>Latest put–call ratio</dt><dd>${F.last.pcr.toFixed(2)}</dd></div>`;

    $("#kpis").innerHTML = [
      [inr(F.last.c), "NIFTY 50 futures, last close"],
      [sign(s.ret, 0) + "%", "change since Jan 2021"],
      [f1(s.avgRv) + "%", "average 20-day volatility"],
      [f1(s.maxRv) + "%", "highest 20-day volatility"],
      [s.avgPcr.toFixed(2), "average put–call ratio"]
    ].map(([b, t]) => `<div class="kpi"><b>${b}</b><span>${t}</span></div>`).join("");

    const L = F.weekly.map(x => x.d);
    mk("c-price", {
      type: "line",
      data: {
        labels: L,
        datasets: [{
          label: "NIFTY 50 Futures",
          data: F.weekly.map(x => x.c),
          borderColor: C.brand,
          backgroundColor: ctx => grad(ctx, "rgba(61,59,243,.22)"),
          fill: true
        }]
      },
      options: {
        interaction: idx,
        plugins: { crosshair: 1, legend: { display: false }, tooltip: { callbacks: { title: i => fmtDate(L[i[0].dataIndex]), label: c => " " + inr(c.parsed.y) } } },
        scales: { x: timeAxis(L), y: yAxis(null, { ticks: { callback: v => inr(v) } }) }
      }
    });

    mk("c-volume", {
      type: "bar",
      data: {
        labels: L,
        datasets: [{
          label: "Volume",
          data: F.weekly.map(x => x.vol),
          backgroundColor: C.sky,
          borderRadius: 2,
          barPercentage: 1,
          categoryPercentage: 1
        }]
      },
      options: {
        interaction: idx,
        plugins: { crosshair: 1, legend: { display: false }, tooltip: { callbacks: { title: i => fmtDate(L[i[0].dataIndex]), label: c => " " + f1(c.parsed.y) + " million contracts" } } },
        scales: { x: timeAxis(L), y: yAxis(null) }
      }
    });

    const years = [2021, 2022, 2023, 2024, 2025, 2026];
    const vals = years.map(y => mo.map((_, m) => {
      const r = F.monthly.find(z => z.y === y && z.m === m);
      return r ? r.ret : null;
    }));
    heat($("#h-monthly"), {
      rows: years,
      cols: mo,
      vals,
      color: v => div(v, 9),
      fmt: v => v.toFixed(1),
      tipFn: (v, r, c) => `${c} ${r}: <b>${sign(v, 2)}%</b>`
    });

    const T = F.turnover, cols = [C.brand, C.up, C.amber];
    mk("c-turnover", {
      type: "doughnut",
      data: {
        labels: T.map(t => t.name),
        datasets: [{ data: T.map(t => t.val), backgroundColor: cols, borderColor: "#fff", borderWidth: 3, hoverOffset: 6 }]
      },
      options: {
        cutout: "66%",
        plugins: { legend: { position: "bottom" }, tooltip: { callbacks: { label: c => ` ${c.label}: ${c.parsed}%` } } }
      }
    });

    mk("c-vix", {
      type: "line",
      data: {
        labels: L,
        datasets: [{
          label: "20-day realised volatility",
          data: F.weekly.map(x => x.rv),
          borderColor: C.amber,
          backgroundColor: ctx => grad(ctx, "rgba(242,163,27,.25)"),
          fill: true,
          spanGaps: true
        }]
      },
      options: {
        interaction: idx,
        plugins: { crosshair: 1, legend: { display: false }, tooltip: { callbacks: { title: i => fmtDate(L[i[0].dataIndex]), label: c => " " + f1(c.parsed.y) + "%" } } },
        scales: { x: timeAxis(L), y: yAxis(null, { ticks: { callback: v => v + "%" } }) }
      }
    });
  };

  B.futures = () => {
    const last = F.basisDaily, L = last.map(x => x.d);
    mk("c-basis", {
      type: "line",
      data: {
        labels: L,
        datasets: [{
          label: "Premium",
          data: last.map(x => x.basis),
          borderColor: C.brand,
          backgroundColor: ctx => grad(ctx, "rgba(61,59,243,.2)"),
          fill: true
        }]
      },
      options: {
        interaction: idx,
        plugins: {
          crosshair: 1,
          legend: { display: false },
          tooltip: {
            callbacks: {
              title: i => fmtDate(L[i[0].dataIndex]),
              label: c => ` ${c.parsed.y.toFixed(2)}% of spot (${inr(last[c.dataIndex].basisPts)} pts)`
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { maxTicksLimit: 8, callback(v) { return L[v] ? mo[new Date(L[v]).getUTCMonth()] + " '" + L[v].slice(2, 4) : ""; }, maxRotation: 0 }
          },
          y: yAxis("% of spot", { ticks: { callback: v => v.toFixed(1) + "%" } })
        }
      }
    });

    const L2 = F.weekly.map(x => x.d);
    mk("c-oi", {
      type: "line",
      data: {
        labels: L2,
        datasets: [{
          label: "Open interest",
          data: F.weekly.map(x => x.oi),
          borderColor: C.sky,
          backgroundColor: ctx => grad(ctx, "rgba(42,167,225,.25)"),
          fill: true
        }]
      },
      options: {
        interaction: idx,
        plugins: { crosshair: 1, legend: { display: false }, tooltip: { callbacks: { title: i => fmtDate(L2[i[0].dataIndex]), label: c => " " + f1(c.parsed.y) + " lakh" } } },
        scales: { x: timeAxis(L2), y: yAxis("lakh contracts") }
      }
    });

    const rl = F.rollover;
    mk("c-roll", {
      type: "bar",
      data: {
        labels: rl.map(r => mo[+r.k.slice(5, 7) - 1] + " '" + r.k.slice(2, 4)),
        datasets: [{ label: "Rollover", data: rl.map(r => r.val), backgroundColor: C.brand, borderRadius: 5 }]
      },
      options: {
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ` ${c.parsed.y.toFixed(1)}% rolled` } } },
        scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 8 } }, y: yAxis(null, { min: 40, max: 100, ticks: { callback: v => v + "%" } }) }
      }
    });

    const tc = [C.up, C.brand, C.down];
    mk("c-term", {
      type: "line",
      data: {
        labels: ["1st month", "2nd month", "3rd month"],
        datasets: F.term.map((t, i) => ({
          label: `${t.name} (Vol ${f1(t.rv)}%, ${t.date})`,
          data: t.pts,
          borderColor: tc[i],
          backgroundColor: tc[i],
          pointRadius: 5,
          pointHoverRadius: 7,
          pointBorderColor: "#fff",
          pointBorderWidth: 2
        }))
      },
      options: {
        interaction: idx,
        plugins: { legend: { position: "bottom" }, tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${c.parsed.y.toFixed(2)}%` } } },
        scales: { x: { grid: { display: false } }, y: yAxis("annualised premium", { ticks: { callback: v => v + "%" } }) }
      }
    });

    const qc = { "Long buildup": C.up, "Short covering": C.sky, "Short buildup": C.down, "Long unwinding": C.amber };
    mk("c-quad", {
      type: "scatter",
      data: {
        datasets: Object.keys(F.quad).map(k => ({
          label: k,
          data: F.quad[k],
          backgroundColor: qc[k] + "AA",
          pointRadius: 3.2,
          pointHoverRadius: 6
        }))
      },
      options: {
        plugins: {
          legend: { position: "bottom" },
          tooltip: {
            callbacks: {
              label: c => ` ${c.dataset.label} (${c.raw.d}): price ${sign(c.parsed.x, 2)}%, OI ${sign(c.parsed.y, 1)}%`
            }
          }
        },
        scales: { x: yAxis("NIFTY daily return %", { grid: { color: C.grid } }), y: yAxis("Open interest change %") }
      }
    });
  };

  B.options = () => {
    $("#optDate").textContent = fmtDate(F.lastDate);
    $("#smileDate").textContent = fmtDate(F.lastDate);

    const ch = F.chain, lbl = ch.map(o => inr(o.k));
    mk("c-strike", {
      type: "bar",
      data: {
        labels: lbl,
        datasets: [
          { label: "Call open interest", data: ch.map(o => o.call), backgroundColor: ch.map(o => o.k === F.maxPain ? C.up : C.up + "CC"), borderRadius: 3 },
          { label: "Put open interest", data: ch.map(o => o.put), backgroundColor: C.down + "CC", borderRadius: 3 }
        ]
      },
      options: {
        interaction: idx,
        plugins: {
          legend: { position: "top", align: "end" },
          tooltip: { callbacks: { title: i => "Strike " + lbl[i[0].dataIndex], label: c => ` ${c.dataset.label}: ${f1(c.parsed.y)} lakh` } }
        },
        scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 12 } }, y: yAxis("lakh contracts") }
      }
    });

    const pr = F.painRows;
    mk("c-pain", {
      type: "bar",
      data: {
        labels: pr.map(p => inr(p.k)),
        datasets: [{ label: "Payout", data: pr.map(p => p.pain), backgroundColor: pr.map(p => p.k === F.maxPain ? C.amber : C.brand + "99"), borderRadius: 3 }]
      },
      options: {
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              title: i => (pr[i[0].dataIndex].k === F.maxPain ? "Max pain · " : "Settle at ") + inr(pr[i[0].dataIndex].k),
              label: c => " Payout index: " + inr(c.parsed.y)
            }
          }
        },
        scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 8, maxRotation: 0 } }, y: yAxis(null, { ticks: { display: false } }) }
      }
    });

    const sc = [C.down, C.brand, C.sky];
    mk("c-smile", {
      type: "line",
      data: {
        labels: F.smileM.map(m => (m > 0 ? "+" : "") + Math.round(m * 100) + "%"),
        datasets: F.smile.map((s, i) => ({ label: s.d + " days", data: s.pts, borderColor: sc[i % sc.length], tension: 0.35, spanGaps: true }))
      },
      options: {
        interaction: idx,
        plugins: { crosshair: 1, legend: { position: "bottom" }, tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${f1(c.parsed.y)}%` } } },
        scales: { x: { grid: { display: false }, title: { display: true, text: "strike vs spot" } }, y: yAxis("implied volatility %") }
      }
    });

    const flat = F.surface.flat().filter(v => v != null);
    const lo = Math.min(...flat), hi = Math.max(...flat);
    heat($("#h-surface"), {
      rows: F.expiries.map(d => d + " d"),
      cols: F.moneyness.map(m => (m > 0 ? "+" : "") + Math.round(m * 100) + "%"),
      vals: F.surface,
      color: v => seq(v, lo, hi),
      fmt: v => v.toFixed(1),
      tipFn: (v, r, c) => `${r} · strike ${c}: <b>${v.toFixed(1)}%</b> IV`
    });

    const bins = [0, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 99], names = ["<0.25", "0.25–0.5", "0.5–0.75", "0.75–1", "1–1.5", "1.5–2", "2–3", "3+"];
    const cnt = names.map((_, i) => F.thursdays.filter(x => x >= bins[i] && x < bins[i + 1]).length);
    mk("c-thu", {
      type: "bar",
      data: { labels: names, datasets: [{ label: "Thursdays", data: cnt, backgroundColor: C.brand, borderRadius: 5 }] },
      options: {
        plugins: { legend: { display: false }, tooltip: { callbacks: { title: i => "Move of " + names[i[0].dataIndex] + "%", label: c => ` ${c.parsed.y} Thursdays` } } },
        scales: { x: { grid: { display: false }, title: { display: true, text: "absolute move %" } }, y: yAxis(null) }
      }
    });

    const L = F.weekly.map(x => x.d);
    mk("c-pcr", {
      type: "line",
      data: {
        labels: L,
        datasets: [
          { label: "Put–call ratio (OI)", data: F.weekly.map(x => x.pcr), borderColor: C.brand },
          { label: "Neutral (1.0)", data: L.map(() => 1), borderColor: C.muted, borderDash: [5, 5], borderWidth: 1.2, pointHoverRadius: 0 }
        ]
      },
      options: {
        interaction: idx,
        plugins: { crosshair: 1, legend: { position: "top", align: "end" }, tooltip: { callbacks: { title: i => fmtDate(L[i[0].dataIndex]), label: c => ` ${c.dataset.label}: ${c.parsed.y.toFixed(2)}` } } },
        scales: { x: timeAxis(L), y: yAxis(null) }
      }
    });
  };

  B.analytics = () => {
    const r = F.dailyReturns, n = r.length, mean = r.reduce((a, b) => a + b, 0) / n;
    const sd = Math.sqrt(r.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
    const w = 0.25, bins = [];
    for (let b = -4; b < 4; b += w) bins.push(b);
    const cnt = bins.map(b => r.filter(x => x >= b && x < b + w).length);
    const pdf = bins.map(b => {
      const x = b + w / 2;
      return n * w * Math.exp(-0.5 * ((x - mean) / sd) ** 2) / (sd * Math.sqrt(2 * Math.PI));
    });
    const hl = bins.map(b => (b + w / 2).toFixed(2));
    mk("c-hist", {
      data: {
        labels: hl,
        datasets: [
          { type: "bar", label: "Actual days", data: cnt, backgroundColor: C.brand + "CC", borderRadius: 2, barPercentage: 1, categoryPercentage: 0.94, order: 2 },
          { type: "line", label: "Normal curve", data: pdf, borderColor: C.amber, borderWidth: 2.4, tension: 0.4, order: 1 }
        ]
      },
      options: {
        interaction: idx,
        plugins: { legend: { position: "top", align: "end" }, tooltip: { callbacks: { title: i => `Return near ${hl[i[0].dataIndex]}%`, label: c => ` ${c.dataset.label}: ${Math.round(c.parsed.y)} days` } } },
        scales: { x: { grid: { display: false }, ticks: { callback(v) { const x = +hl[v]; return Number.isInteger(x) ? x + "%" : ""; }, autoSkip: false, maxRotation: 0 } }, y: yAxis("days") }
      }
    });

    const L = F.weekly.map(x => x.d);
    mk("c-rv", {
      type: "line",
      data: {
        labels: L,
        datasets: [
          { label: "20-day realised", data: F.weekly.map(x => x.rv), borderColor: C.brand, spanGaps: true },
          { label: "60-day realised", data: F.weekly.map(x => x.rv60), borderColor: C.amber, spanGaps: true }
        ]
      },
      options: {
        interaction: idx,
        plugins: { crosshair: 1, legend: { position: "top", align: "end" }, tooltip: { callbacks: { title: i => fmtDate(L[i[0].dataIndex]), label: c => ` ${c.dataset.label}: ${f1(c.parsed.y)}%` } } },
        scales: { x: timeAxis(L), y: yAxis("annualised %") }
      }
    });

    mk("c-vixrv", {
      type: "scatter",
      data: {
        datasets: [
          { label: "Days", data: F.volScatter, backgroundColor: C.brand + "77", pointRadius: 3, pointHoverRadius: 6 },
          { type: "line", label: "Equal volatility", data: [{ x: 5, y: 5 }, { x: 35, y: 35 }], borderColor: C.amber, borderWidth: 2, borderDash: [6, 5], pointRadius: 0, pointHoverRadius: 0 }
        ]
      },
      options: {
        plugins: { legend: { position: "top", align: "end" }, tooltip: { callbacks: { label: c => ` Today ${f1(c.parsed.x)}% → next 20d ${f1(c.parsed.y)}%` } } },
        scales: { x: yAxis("20-day vol today %", { min: 5 }), y: yAxis("realised vol, next 20 days %", { min: 5 }) }
      }
    });

    const dn = ["Mon", "Tue", "Wed", "Thu", "Fri"];
    mk("c-dow", {
      type: "bar",
      data: { labels: dn, datasets: [{ label: "Avg return", data: F.dow.map(d => d.mean), backgroundColor: F.dow.map(d => d.mean >= 0 ? C.up : C.down), borderRadius: 6 }] },
      options: {
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ` Average ${sign(c.parsed.y, 3)}%`, afterLabel: c => ` Up on ${f1(F.dow[c.dataIndex].up)}% of days` } } },
        scales: { x: { grid: { display: false } }, y: yAxis("% per day", { ticks: { callback: v => v.toFixed(2) } }) }
      }
    });

    const shortCols = ["Return", "20d RV", "Fut OI", "Fut Vol", "Opt Vol", "PCR"];
    heat($("#h-corr"), {
      rows: F.corrNames,
      cols: shortCols,
      vals: F.corr,
      color: (v, i, j) => (i === j ? "#DCE0EE" : div(v, 0.7)),
      fmt: v => v.toFixed(2),
      tipFn: (v, r, c) => `${r} vs ${c}: <b>${v.toFixed(2)}</b>`
    });
  };

  B.ml = () => {
    const M = F.ml;
    $("#mlNote").textContent =
      `Live evaluation artifacts loaded · Selected model: ${M.selectedModel} (${M.featureCount} features) · Test accuracy: ${M.testAccuracy.toFixed(2)}% across ${M.testRows} chronological test days (Macro F1: ${M.testMacroF1.toFixed(4)}).`;

    mk("c-models", {
      type: "bar",
      data: {
        labels: M.models.map(m => m.name),
        datasets: [{
          label: "Validation Accuracy %",
          data: M.models.map(m => m.acc),
          backgroundColor: M.models.map(m => m.selected ? C.brand : C.brand + "55"),
          borderRadius: 6
        }]
      },
      options: {
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: c => ` Validation Accuracy ${c.parsed.y}%`,
              afterLabel: c => ` Macro F1 ${M.models[c.dataIndex].macroF1} · Log Loss ${M.models[c.dataIndex].logLoss}`
            }
          }
        },
        scales: { x: { grid: { display: false } }, y: yAxis("accuracy %", { min: 25, max: 55, ticks: { callback: v => v + "%" } }) }
      }
    });

    mk("c-feat", {
      type: "bar",
      data: {
        labels: M.features.map(f => f.name),
        datasets: [{ label: "Gini Importance %", data: M.features.map(f => f.importance), backgroundColor: C.brand, borderRadius: 4 }]
      },
      options: {
        indexAxis: "y",
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ` ${c.parsed.x.toFixed(2)}% of split importance` } } },
        scales: { x: yAxis(null, { ticks: { callback: v => v + "%" } }), y: { grid: { display: false } } }
      }
    });

    mk("c-pred", {
      data: {
        labels: M.dates,
        datasets: [
          { type: "line", label: "Bullish Tilt (P(Up) − P(Down) %)", data: M.netSignal, borderColor: C.brand, yAxisID: "y" },
          { type: "bar", label: "Session Return %", data: M.actualReturn, backgroundColor: M.actualReturn.map(v => v >= 0 ? C.up + "77" : C.down + "77"), yAxisID: "y1" }
        ]
      },
      options: {
        interaction: idx,
        plugins: {
          crosshair: 1,
          legend: { position: "top", align: "end" },
          tooltip: {
            callbacks: {
              title: i => fmtDate(M.dates[i[0].dataIndex]),
              label: c => ` ${c.dataset.label}: ${sign(c.parsed.y, 2)}%`
            }
          }
        },
        scales: {
          x: { grid: { display: false }, ticks: { maxTicksLimit: 6, maxRotation: 0, callback(v) { return M.dates[v] ? M.dates[v].slice(5) : ""; } } },
          y: yAxis("net prob %", { position: "left" }),
          y1: yAxis("return %", { position: "right", grid: { display: false } })
        }
      }
    });

    const cm = M.confusion, tot = cm.flat().reduce((a, b) => a + b, 0);
    heat($("#h-conf"), {
      rows: M.confusionLabels,
      cols: M.confusionLabels,
      vals: cm,
      color: (v, i, j) => (i === j ? mix("#E3F6F0", "#0E9F7E", v / 30) : mix("#FCEBEC", "#E5484D", v / 30)),
      fmt: v => `${v}<small>${(v / tot * 100).toFixed(0)}%</small>`,
      tipFn: (v, r, c) => `Actual ${r}, Predicted ${c}: <b>${v}</b> days`
    });

    // Wire live inference tester against /ml/sample & /ml/predict
    const runBtn = $("#runInferBtn");
    if (runBtn && !runBtn.dataset.wired) {
      runBtn.dataset.wired = "1";
      runBtn.addEventListener("click", runLiveInference);
      runLiveInference();
    }
  };

  async function runLiveInference() {
    const idxInput = $("#sampleIdx");
    const meta = $("#inferMeta");
    const out = $("#inferOut");
    const indexVal = Math.max(0, Math.min(116, parseInt(idxInput.value || "0", 10)));
    idxInput.value = indexVal;
    meta.textContent = "Running saved Extra Trees pipeline…";
    try {
      const sampleRes = await fetch(`${API_BASE}/ml/sample?split=test&index=${indexVal}`);
      const sampleJson = await sampleRes.json();
      if (!sampleRes.ok || !sampleJson.success) throw new Error(sampleJson.message || "Failed to fetch sample");
      const sample = sampleJson.data;

      const predRes = await fetch(`${API_BASE}/ml/predict`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ features: sample.features })
      });
      const predJson = await predRes.json();
      if (!predRes.ok || !predJson.success) throw new Error(predJson.message || "Prediction failed");
      const pred = predJson.data;

      const actText = sample.actual_direction === 1 ? "Up (+1)" : sample.actual_direction === -1 ? "Down (−1)" : "Sideways (0)";
      meta.textContent = `Session ${sample.date} → Target ${sample.target_date} · Actual: ${actText}`;
      const cls = pred.predicted_direction === 1 ? "up" : pred.predicted_direction === -1 ? "down" : "side";
      out.hidden = false;
      out.innerHTML = `
        <div class="ml-stat ${cls}"><span>Predicted Direction</span><b>${pred.predicted_label} (${pred.predicted_direction > 0 ? "+1" : pred.predicted_direction})</b></div>
        <div class="ml-stat down"><span>P(Down)</span><b>${(pred.probabilities.down * 100).toFixed(1)}%</b></div>
        <div class="ml-stat side"><span>P(Sideways)</span><b>${(pred.probabilities.sideways * 100).toFixed(1)}%</b></div>
        <div class="ml-stat up"><span>P(Up)</span><b>${(pred.probabilities.up * 100).toFixed(1)}%</b></div>`;
    } catch (err) {
      meta.textContent = "Error: " + (err && err.message ? err.message : "Could not run live inference");
    }
  }

  B.about = () => {
    $("#aDays").textContent = inr(F.stats.days);
    $("#aRows").textContent = (F.stats.totalRecords / 1e6).toFixed(2) + "M";
  };

  /* =====================================================
     ROUTER & API BOOTSTRAP
  ===================================================== */
  const routes = ["overview", "futures", "options", "analytics", "ml", "about"];
  const titles = { overview: "Overview", futures: "Futures", options: "Options", analytics: "Analytics", ml: "ML models", about: "About" };

  function currentRoute() {
    let r = (location.hash.replace(/^#\/?/, "") || "overview").split("?")[0];
    return routes.includes(r) ? r : "overview";
  }

  function route() {
    const r = currentRoute();
    $$(".page").forEach(p => p.classList.toggle("on", p.dataset.page === r));
    $$("#nav a").forEach(a => {
      const on = a.dataset.r === r;
      a.classList.toggle("on", on);
      on ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
    });
    document.title = (r === "overview" ? "" : titles[r] + " · ") + "NIFTY 50 F&O Analytics";
    if (F && !built[r]) {
      built[r] = true;
      B[r] && B[r]();
    }
    window.scrollTo(0, 0);
  }

  async function loadDashboard() {
    const box = $("#statusBox");
    const titleEl = $("#statusTitle");
    const msgEl = $("#statusMsg");
    const retryBtn = $("#retryBtn");
    const badge = $("#apiBadge");

    box.hidden = false;
    box.classList.remove("error");
    retryBtn.hidden = true;
    titleEl.textContent = "Loading NIFTY 50 derivatives corpus…";
    msgEl.textContent = `Fetching real historical analytics from ${API_BASE}/dashboard`;
    badge.className = "badge";
    badge.textContent = "Connecting to backend…";

    try {
      const res = await fetch(`${API_BASE}/dashboard`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status} from backend`);
      const json = await res.json();
      if (!json.success || !json.data) throw new Error(json.message || "Invalid payload");
      F = window.FNO = json.data;

      box.hidden = true;
      badge.className = "badge live";
      badge.textContent = "Live NSE data · not financial advice";
      badge.title = `Connected to ${API_BASE} (${inr(F.stats.totalRecords)} cleaned records)`;

      Object.keys(built).forEach(k => delete built[k]);
      route();
    } catch (err) {
      box.hidden = false;
      box.classList.add("error");
      retryBtn.hidden = false;
      titleEl.textContent = "Unable to connect to the FastAPI backend";
      msgEl.innerHTML = `${err.message || "Connection failed"} — ensure backend is running at <code>${API_BASE}</code> (e.g. <code>uvicorn backend.app.main:app --port 8000</code>).`;
      badge.className = "badge err";
      badge.textContent = "Backend offline";
    }
  }

  $("#retryBtn").addEventListener("click", loadDashboard);
  window.addEventListener("hashchange", route);

  route();
  loadDashboard();
})();
