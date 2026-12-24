"use strict";

(() => {
  const panel = document.querySelector(".activity");
  const grid = panel.querySelector(".days");
  const amount = panel.querySelector("#amount");
  const dateLabel = panel.querySelector("#day-label");
  const models = panel.querySelector("#model-list");
  const toggle = panel.querySelector(".show-models");
  const trend = panel.querySelector(".trend");
  const tip = panel.querySelector(".mix-tip");
  const narrow = matchMedia("(max-width: 46rem)");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const endpoint = new URL("/api/usage", amount.closest("a").href);
  const day = 86400000;
  const families = ["GPT", "Gemini", "Claude", "Other"];
  const colors = ["#90cdb0", "#9fbff5", "#ffb98c", "#bbbfc6"];
  const full = new Intl.NumberFormat("en-US");
  const compact = new Intl.NumberFormat("en-US", {notation: "compact", maximumSignificantDigits: 3});
  const shortDate = new Intl.DateTimeFormat("en-US", {month: "short", day: "numeric", timeZone: "UTC"});
  const shortMonth = new Intl.DateTimeFormat("en-US", {month: "short", timeZone: "UTC"});
  const sum = values => values.reduce((a,b) => a + b, 0);
  const percent = (part, total) => {
    if (!part) return "0%";
    if (part === total) return "100%";
    const value = part * 100 / total;
    return value < .1 ? "<0.1%" : value > 99.9 ? ">99.9%" : value.toFixed(1) + "%";
  };
  function modelName(id) {
    if (id === "codex-auto-review") return "Codex Auto Review";
    if (id === "unknown") return "Unspecified";
    if (id.startsWith("gpt-")) return id.slice(4).replace(/-[a-z]/g, s => s.toUpperCase());
    return id.replace(/^(claude|gemini)-/, "").replace(/(\d)-(\d)$/, "$1.$2")
      .replaceAll("-", " ").replace(/\b[a-z]/g, s => s.toUpperCase());
  }

  // Eight Monday-first weeks. During the first eight weeks, pad the right
  // side with unrecorded dates instead of letting the calendar change shape.
  function read(data) {
    const {version, mode, labels, daily, levels, updatedAt} = data;
    const end = Date.parse(updatedAt.slice(0, 10));
    if (version !== 1 || mode !== "exact" || !Number.isFinite(end) || !Array.isArray(labels) ||
        !labels.length || !labels.every(s => typeof s === "string") ||
        !Array.isArray(data.families) || data.families.length !== labels.length ||
        !Array.isArray(daily[updatedAt.slice(0, 10)])) return null;
    const family = data.families.map(name => {
      const index = families.indexOf(name);
      return index === -1 ? 3 : index;
    });
    const monday = t => t - ((new Date(t).getUTCDay() + 6) % 7) * day;
    const first = Date.parse(Object.keys(daily).sort()[0]);
    if (!Number.isFinite(first) || first > end) return null;
    const start = Math.max(monday(first), monday(end) - 49 * day);
    const breakdown = values => {
      const mix = families.map(() => 0);
      values.forEach((n, i) => { mix[family[i]] += n; });
      return {values, mix, total: sum(mix)};
    };
    const cells = [];
    for (let i = 0; i < 56; i++) {
      const time = start + i * day;
      const key = new Date(time).toISOString().slice(0,10);
      if (time < first || time > end) {
        cells.push(null);
        continue;
      }
      const row = daily[key], level = levels[key];
      if (!Array.isArray(row) || row.length !== labels.length ||
          !row.every(n => Number.isSafeInteger(n) && n >= 0) ||
          !Number.isInteger(level) || level < 0 || level > 5 || !!sum(row) !== !!level) return null;
      cells.push({time, key, level, ...breakdown(row)});
    }
    // The grid spans eight weeks. Summarize only the latest UTC calendar month.
    const month = updatedAt.slice(0, 7);
    const monthRows = cells.filter(row => row && row.key.slice(0, 7) === month);
    const totals = labels.map((_, i) => sum(monthRows.map(row => row.values[i])));
    return {cells, labels, family, monthRows, overview: {...breakdown(totals), month, time: end}};
  }

  function cellPaint(row) {
    const count = sum(row.mix.slice(0,3));
    const mix = count ? row.mix.slice(0,3) : [0,0,0,row.total];
    let offset = 0;
    const stops = [];
    mix.forEach((n,i) => {
      if (!n) return;
      const width = 100*n / (count || row.total);
      const feather = Math.min(width / 3, 9);
      stops.push(colors[i] + " " + (offset+feather) + "% " + (offset+width-feather) + "%");
      offset += width;
    });
    if (stops.length === 1) return colors[mix.findIndex(Boolean)];
    return "linear-gradient(90deg, " + stops.join(",") + ")";
  }

  // Cumulative boundaries share the same curves, so the areas meet exactly.
  function drawTrend(rows) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 720 100");
    svg.setAttribute("preserveAspectRatio", "none");
    const peak = Math.max(1, ...rows.map(r => r.total));
    const values = rows.length === 1 ? [rows[0], rows[0]] : rows;
    const step = 720/(values.length-1);
    for (let i = families.length-1; i >= 0; i--) {
      const y = values.map(r => 100 - 97*sum(r.mix.slice(0,i+1))/peak);
      let path = "M0 100 V" + y[0];
      for (let j=1; j<y.length; j++) {
        const middle = step*(j-.5);
        path += " C"+middle+" "+y[j-1]+" "+middle+" "+y[j]+" "+j*step+" "+y[j];
      }
      const layer = document.createElementNS(svg.namespaceURI, "path");
      layer.setAttribute("d",path+" V100 Z");
      layer.setAttribute("fill",colors[i]);
      svg.append(layer);
    }
    trend.replaceChildren(svg);
  }

  let report, current = null, refreshing = false;
  let dayTimer, tipTimer, point = 0;
  const all = "overview";
  function show(key) {
    clearTimeout(dayTimer);
    hideTip();
    if (!report) return;
    const row = report.cells.find(r => r?.key === key) || report.overview;
    const expanded = key !== null;
    const changingDay = current && current !== all && row.key && current !== row.key;
    current = key;
    amount.textContent = compact.format(row.total);
    const link = amount.closest("a");
    dateLabel.dateTime = row.key || row.month;
    dateLabel.textContent = row.key ? shortDate.format(row.time) : shortMonth.format(row.time);
    const year = new Date(row.time).getUTCFullYear();
    const period = dateLabel.textContent + (row.key ? ", " : " ") + year;
    if (!row.key) {
      const suffix = document.createElement("span");
      suffix.textContent = " " + year;
      dateLabel.append(suffix);
    }
    link.title = full.format(row.total) + " tokens used · " + period + " · Full history ↗";
    link.setAttribute("aria-label", link.title);
    if (expanded) {
      const content = document.createDocumentFragment();
      families.forEach((name,i) => {
        if (!row.mix[i]) return;
        const line = document.createElement("div");
        line.className = "family";
        line.style.setProperty("--swatch",colors[i]);
        const heading = document.createElement("strong");
        heading.textContent = name;
        const ratio = document.createElement("span");
        ratio.textContent = percent(row.mix[i],row.total);
        const names = document.createElement("div");
        names.className = "model-names";
        report.labels.map((id,j) => ({id, amount:row.values[j], index:j}))
          .filter(m => report.family[m.index] === i && m.amount)
          .sort((a,b) => b.amount - a.amount)
          .forEach(m => {
            const model = document.createElement("span");
            model.textContent = modelName(m.id);
            model.title = m.id+" · "+percent(m.amount,row.total)+" · "+full.format(m.amount)+" tokens";
            names.append(model);
          });
        line.append(heading,ratio,names);
        content.append(line);
      });
      if (!row.total) content.append("No recorded tokens");
      models.replaceChildren(content);
      if (changingDay && !reducedMotion.matches) {
        models.animate([{opacity:.68}, {opacity:1}], {duration:120, easing:"ease-out"});
      }
    }
    panel.classList.toggle("show-mix",expanded);
    toggle.setAttribute("aria-expanded",String(expanded));
    toggle.querySelector("span").textContent = expanded ? "Overview" : "Models";
    models.setAttribute("aria-hidden",String(!expanded));
    grid.querySelectorAll("button").forEach(button => {
      button.classList.toggle("is-current",button.dataset.date === row.key);
    });
  }

  function render(next) {
    const focused = grid.querySelector(":focus")?.dataset.date;
    const reading = !tip.hidden && trend.matches(":hover, :focus-visible") && !tipTimer;
    const selected = reading ? report.monthRows[point].key : null;
    const last = grid.querySelector('[tabindex="0"]')?.dataset.date;
    const records = next.cells.filter(Boolean);
    const valid = key => records.some(r => r.key === key);
    const tabStop = valid(last) ? last : records.at(-1).key;
    const fragment = document.createDocumentFragment();
    for (const row of next.cells) {
      if (!row) {
        const ghost = document.createElement("span");
        ghost.setAttribute("aria-hidden","true");
        fragment.append(ghost);
        continue;
      }
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.date = row.key;
      button.tabIndex = row.key === tabStop ? 0 : -1;
      button.setAttribute("aria-label",row.key+" · "+full.format(row.total)+" tokens");
      button.setAttribute("aria-controls","model-list");
      if (row.total) {
        button.style.setProperty("--paint",cellPaint(row));
        button.style.setProperty("--strength",[0,.25,.45,.65,.82,1][row.level]);
      }
      fragment.append(button);
    }
    report = next;
    refreshing = true;
    grid.replaceChildren(fragment);
    drawTrend(next.monthRows);
    trend.tabIndex = 0;
    trend.setAttribute("aria-valuemax",next.monthRows.length);
    const inspecting = grid.matches(":focus-visible, :hover") || grid.querySelector(":focus-visible");
    show(current === all || (inspecting && valid(current)) ? current : null);
    const index = next.monthRows.findIndex(row => row.key === selected);
    if (index >= 0) readPoint(index);
    else describePoint(next.monthRows.length - 1);
    if (focused) grid.querySelector('[tabindex="0"]').focus({preventScroll:true});
    refreshing = false;
  }

  // Calendar dates preview individual model names. Only Models opens the monthly list.
  grid.addEventListener("pointerover",e => {
    if (e.pointerType !== "mouse") return;
    clearTimeout(dayTimer);
    const key = e.target.dataset.date;
    if (!key) {
      if (current && current !== all) show(null);
    } else if (key !== current) {
      dayTimer = setTimeout(() => show(key),current ? 65 : 125);
    }
  });
  grid.addEventListener("pointerleave",e => {
    if (e.pointerType !== "mouse") return;
    clearTimeout(dayTimer);
    if (current && current !== all) show(null);
  });
  toggle.addEventListener("click",() => show(current ? null : all));
  grid.addEventListener("click",e => {
    const key = e.target.dataset.date;
    if (!key) return;
    show(key);
    if (e.pointerType === "touch" || matchMedia("(hover:none)").matches) {
      dayTimer = setTimeout(() => show(null),2600);
    }
  });
  grid.addEventListener("focusin",e => {
    if (refreshing) return;
    grid.querySelector('[tabindex="0"]').tabIndex = -1;
    e.target.tabIndex = 0;
    if (e.target.matches(":focus-visible")) show(e.target.dataset.date);
  });
  grid.addEventListener("keydown",e => {
    const step = {ArrowLeft:-7, ArrowRight:7, ArrowUp:-1, ArrowDown:1};
    const buttons = [...grid.querySelectorAll("button")];
    let index = buttons.indexOf(e.target);
    if (Object.hasOwn(step,e.key)) index += step[e.key];
    else if (e.key === "Home") index = 0;
    else if (e.key === "End") index = buttons.length-1;
    else return;
    e.preventDefault();
    buttons[index]?.focus({preventScroll:true});
  });
  grid.addEventListener("focusout",e => {
    if (!refreshing && current && current !== all && !grid.contains(e.relatedTarget)) show(null);
  });

  // The curve uses one evenly spaced point per UTC day, independent of the calendar.
  function describePoint(index) {
    point = index;
    const row = report.monthRows[index];
    const lines = [];
    row.mix.forEach((n,i) => {
      if (!n) return;
      const share = Math.round(100 * n / row.total);
      lines.push({name:families[i], color:colors[i], text:share ? share+"%" : "<1%"});
    });
    const date = shortDate.format(row.time), total = compact.format(row.total);
    trend.setAttribute("aria-valuenow",index+1);
    trend.setAttribute("aria-valuetext",[date,total+" tokens",...lines.map(d => d.name+" "+d.text)].join(", "));
    return {date, total, lines};
  }
  function hideTip() {
    clearTimeout(tipTimer);
    tipTimer = null;
    tip.hidden = true;
    trend.classList.remove("reading");
  }
  function readPoint(index) {
    clearTimeout(tipTimer);
    tipTimer = null;
    if (point === index && !tip.hidden) return;
    const {date, total, lines} = describePoint(index);
    const heading = document.createElement("p");
    const stamp = document.createElement("b");
    stamp.textContent = date;
    heading.append(stamp,total);
    tip.replaceChildren(heading);
    for (const {name, color, text} of lines) {
      const line = document.createElement("div");
      const ratio = document.createElement("span");
      ratio.textContent = text;
      line.style.setProperty("--swatch",color);
      line.append(name,ratio);
      tip.append(line);
    }
    if (!lines.length) tip.append("No tokens");
    const last = report.monthRows.length-1;
    const fraction = last ? index/last : .5;
    trend.style.setProperty("--point",fraction*100+"%");
    trend.classList.add("reading");
    tip.hidden = false;
    // Align the date consistently and keep the label clear of the pointer.
    const x = trend.offsetLeft + trend.offsetWidth*fraction;
    const width = tip.offsetWidth, gap = 18;
    const left = narrow.matches ? (grid.offsetWidth-width)/2 :
      (x+gap+width <= panel.clientWidth ? x+gap : x-gap-width);
    tip.style.left = Math.max(0,Math.min(panel.clientWidth-width,left))+"px";
    tip.style.top = narrow.matches ?
      "max("+grid.offsetTop+"px, "+(grid.offsetTop+grid.offsetHeight/2)+"px - 3.6rem)" :
      trend.offsetTop+"px";
  }
  function inspectCurve(e) {
    if (!report || !e.isPrimary) return;
    if (current && current !== all) show(null);
    const bounds = trend.getBoundingClientRect();
    const fraction = Math.min(1,Math.max(0,(e.clientX-bounds.left)/bounds.width));
    readPoint(Math.round(fraction*(report.monthRows.length-1)));
  }
  trend.addEventListener("pointerenter",e => { if (e.pointerType !== "touch") inspectCurve(e); });
  trend.addEventListener("pointermove",inspectCurve);
  trend.addEventListener("pointerdown",e => {
    if (e.pointerType === "touch") trend.setPointerCapture(e.pointerId);
    inspectCurve(e);
  });
  trend.addEventListener("pointerleave",e => { if (e.pointerType !== "touch") hideTip(); });
  trend.addEventListener("pointerup",e => {
    if (e.pointerType === "touch") tipTimer = setTimeout(hideTip,850);
  });
  trend.addEventListener("pointercancel",hideTip);
  trend.addEventListener("focus",() => {
    if (report && trend.matches(":focus-visible")) readPoint(point);
  });
  trend.addEventListener("blur",hideTip);
  trend.addEventListener("keydown",e => {
    if (!report) return;
    const last = report.monthRows.length-1;
    const moves = {ArrowLeft:point-1, ArrowRight:point+1, ArrowDown:point-1, ArrowUp:point+1, Home:0, End:last};
    if (!Object.hasOwn(moves,e.key)) return;
    e.preventDefault();
    readPoint(Math.max(0,Math.min(last,moves[e.key])));
  });
  document.addEventListener("keydown",e => {
    if (e.key === "Escape" && (current || !tip.hidden || grid.matches(":hover"))) show(null);
  });
  document.addEventListener("pointerdown",e => {
    if (!trend.contains(e.target)) hideTip();
    if (!panel.contains(e.target) && current) show(null);
  });
  window.addEventListener("resize",hideTip);

  let lastUpdate = 0, timer, request;
  async function load(source,signal) {
    const res = await fetch(source,{signal,credentials:"omit",referrerPolicy:"no-referrer",cache:"no-cache"});
    if (!res.ok || signal?.aborted) return;
    const data = await res.json();
    const stamp = Date.parse(data.updatedAt);
    if (signal?.aborted || !(stamp > lastUpdate)) return;
    const next = read(data);
    if (next) {
      render(next);
      lastUpdate = stamp;
    }
  }
  function refresh() {
    request?.abort();
    const controller = request = new AbortController();
    const timeout = setTimeout(() => controller.abort(),15000);
    load(endpoint,controller.signal).catch(() => {}).finally(() => clearTimeout(timeout));
  }
  function schedule() {
    clearInterval(timer);
    if (document.hidden) return request?.abort();
    refresh();
    timer = setInterval(refresh,300000);
  }
  load("usage-fallback.json").catch(() => {});
  document.addEventListener("visibilitychange",schedule);
  schedule();
})();
