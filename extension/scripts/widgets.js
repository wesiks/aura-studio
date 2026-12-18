(function () {
  const SEARCH_ENGINES = {
    google: { label: "Google", url: "https://www.google.com/search?q=" },
    yandex: { label: "Яндекс", url: "https://yandex.ru/search/?text=" },
    duckduckgo: { label: "DuckDuckGo", url: "https://duckduckgo.com/?q=" },
    bing: { label: "Bing", url: "https://www.bing.com/search?q=" },
    youtube: { label: "YouTube", url: "https://www.youtube.com/results?search_query=" }
  };

  let clockTimerId = null;

  function clearClockTimer() {
    if (clockTimerId) {
      clearInterval(clockTimerId);
      clockTimerId = null;
    }
  }

  function getAutoGreeting(hour) {
    if (hour >= 5 && hour < 12) return "Доброе утро";
    if (hour >= 12 && hour < 17) return "Добрый день";
    if (hour >= 17 && hour < 23) return "Добрый вечер";
    return "Доброй ночи";
  }

  function renderClock(heroContainer, config) {
    clearClockTimer();

    if (!config.widgets.clock) {
      heroContainer.classList.add("hidden");
      heroContainer.replaceChildren();
      return;
    }

    heroContainer.classList.remove("hidden");
    const dateLabel = document.createElement("div");
    dateLabel.className = "hero-date-label";

    const greetEl = document.createElement("h1");
    greetEl.className = "hero-greeting";

    const bigClockEl = document.createElement("div");
    bigClockEl.className = `hero-big-clock${config.clock.showBigClock ? "" : " hidden"}`;

    heroContainer.replaceChildren(dateLabel, greetEl, bigClockEl);

    function tick() {
      if (document.hidden) return;
      const now = new Date();
      const timeStr = now.toLocaleTimeString("ru-RU", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: !config.clock.use24h
      });
      const fullDateStr = now.toLocaleDateString("ru-RU", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric"
      }).replace(/\s*г\.$/, "").replace(/\.+$/, "");

      dateLabel.textContent = fullDateStr;

      const mode = config.clock.greetingMode || "time";
      greetEl.replaceChildren();
      if (mode === "hidden") {
        greetEl.classList.add("hidden");
      } else {
        greetEl.classList.remove("hidden");
        let base = getAutoGreeting(now.getHours());
        if (mode === "welcome") base = "С возвращением";
        else if (mode === "custom" && (config.clock.customGreeting || "").trim()) {
          base = config.clock.customGreeting.trim();
        }
        base = base.replace(/\.+$/, "");
        const name = (config.clock.userName || "").trim().replace(/\.+$/, "");
        if (name) {
          greetEl.append(document.createTextNode(`${base}, `));
          const em = document.createElement("em");
          em.textContent = name;
          greetEl.append(em);
        } else {
          greetEl.textContent = base;
        }
      }

      bigClockEl.textContent = timeStr;
    }

    tick();
    clockTimerId = setInterval(tick, 1000);
  }

  function isIpv4Host(text) {
    const match = text.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?::\d{1,5})?(?:[/?#].*)?$/);
    if (!match) return false;
    return [match[1], match[2], match[3], match[4]].every((oct) => Number(oct) <= 255);
  }

  function looksLikeUrl(text) {
    if (/\s/.test(text)) return false;
    if (/^https?:\/\//i.test(text)) return true;
    if (/^localhost(:\d{1,5})?([/?#].*)?$/i.test(text)) return true;
    if (isIpv4Host(text)) return true;
    return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.(?:[a-z]{2,}|xn--[a-z0-9-]+)(:\d{1,5})?([/?#].*)?$/i.test(text);
  }

  function resolveTypedUrl(raw) {
    if (!looksLikeUrl(raw)) return "";
    const isLocalTarget = /^localhost(:\d{1,5})?([/?#].*)?$/i.test(raw) || isIpv4Host(raw);
    const defaultProto = isLocalTarget ? "http://" : "https://";
    const candidate = /^https?:\/\//i.test(raw) ? raw : `${defaultProto}${raw}`;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.href;
      }
    } catch {
    }
    return "";
  }

  async function fetchWebSuggestions(query, engineKey, signal) {
    let url = "";
    if (engineKey === "youtube") {
      url = `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=ru&q=${encodeURIComponent(query)}`;
    } else if (engineKey === "yandex") {
      url = `https://suggest.yandex.ru/suggest-ya.cgi?v=4&part=${encodeURIComponent(query)}`;
    } else if (engineKey === "duckduckgo") {
      url = `https://duckduckgo.com/ac/?q=${encodeURIComponent(query)}&type=list`;
    } else if (engineKey === "bing") {
      url = `https://api.bing.com/osjson.aspx?query=${encodeURIComponent(query)}`;
    } else {
      url = `https://suggestqueries.google.com/complete/search?client=firefox&hl=ru&q=${encodeURIComponent(query)}`;
    }

    try {
      const res = await fetch(url, { signal });
      if (!res.ok) return [];
      const data = await res.json();
      const list = Array.isArray(data) && Array.isArray(data[1]) ? data[1] : [];
      return list
        .map((item) => (typeof item === "string" ? item : Array.isArray(item) ? String(item[0] || "") : ""))
        .filter(Boolean)
        .slice(0, 6);
    } catch {
      return [];
    }
  }

  async function queryBrowserMatches(query, config) {
    const lower = query.toLowerCase();
    const seen = new Set();
    const results = [];

    function pushSite(title, rawUrl, sourceLabel, kind) {
      const norm = normalizeUrl(rawUrl);
      const key = norm.replace(/\/+$/, "").toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      results.push({
        kind,
        title: title || extractDomain(norm),
        sub: extractDomain(norm),
        badge: sourceLabel,
        url: norm
      });
    }

    (config.tabs || []).forEach((t) => {
      if ((t.title || "").toLowerCase().includes(lower) || (t.url || "").toLowerCase().includes(lower)) {
        pushSite(t.title, t.url, "Карточка", "site");
      }
    });

    const bookmarkPromise =
      typeof chrome !== "undefined" && chrome.bookmarks && chrome.bookmarks.search
        ? new Promise((resolve) => {
            chrome.bookmarks.search(query, (nodes) => {
              resolve((nodes || []).filter((n) => n.url && /^https?:\/\//i.test(n.url)).slice(0, 3));
            });
          })
        : Promise.resolve([]);

    const historyPromise =
      typeof chrome !== "undefined" && chrome.history && chrome.history.search
        ? new Promise((resolve) => {
            chrome.history.search({ text: query, maxResults: 4 }, (items) => {
              resolve((items || []).filter((h) => h.url && /^https?:\/\//i.test(h.url)));
            });
          })
        : Promise.resolve([]);

    const [bookmarks, historyItems] = await Promise.all([bookmarkPromise, historyPromise]);
    bookmarks.forEach((b) => pushSite(b.title, b.url, "Закладка", "bookmark"));
    historyItems.forEach((h) => pushSite(h.title, h.url, "История", "history"));

    return results.slice(0, 3);
  }

  function getSuggestionIconSvg(kind) {
    if (kind === "url" || kind === "site") {
      return `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>`;
    }
    if (kind === "bookmark") {
      return `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;
    }
    if (kind === "history") {
      return `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`;
    }
    return `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>`;
  }

  let searchOutsideHandler = null;
  let searchCleanup = null;

  function renderSearch(container, config, onEngineChange, onOpenCommand) {
    if (searchOutsideHandler) {
      document.removeEventListener("mousedown", searchOutsideHandler);
      searchOutsideHandler = null;
    }
    if (searchCleanup) {
      searchCleanup();
      searchCleanup = null;
    }

    if (!config.widgets.search) {
      container.classList.add("hidden");
      container.replaceChildren();
      return;
    }
    container.classList.remove("hidden");

    const wrap = document.createElement("div");
    wrap.className = "search-box-wrap";

    const form = document.createElement("form");
    form.className = "search-form";

    const leading = document.createElement("span");
    leading.className = "search-leading-icon";
    leading.innerHTML = `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>`;

    const input = document.createElement("input");
    input.type = "text";
    input.className = "search-input";
    input.id = "main-search-input";
    const engineLabel = (SEARCH_ENGINES[config.search.engine] || SEARCH_ENGINES.google).label;
    input.placeholder = `Поиск в ${engineLabel} или введите адрес сайта...`;
    input.autocomplete = "off";

    const rightTools = document.createElement("div");
    rightTools.className = "search-right-tools";

    if (config.search.showEngineSwitcher) {
      const select = document.createElement("select");
      select.className = "engine-select";
      select.setAttribute("aria-label", "Поисковая система");
      for (const [key, info] of Object.entries(SEARCH_ENGINES)) {
        const opt = document.createElement("option");
        opt.value = key;
        opt.textContent = info.label;
        if (key === config.search.engine) opt.selected = true;
        select.appendChild(opt);
      }
      select.addEventListener("change", () => onEngineChange(select.value));
      rightTools.appendChild(select);
    }

    const dropdown = document.createElement("div");
    dropdown.className = "search-suggestions glass-panel hidden";
    dropdown.setAttribute("role", "listbox");

    let suggestions = [];
    let activeIdx = -1;
    let originalQuery = "";
    let debounceTimer = null;
    let reqSeq = 0;
    let abortCtrl = null;

    searchCleanup = () => {
      clearTimeout(debounceTimer);
      if (abortCtrl) abortCtrl.abort();
      reqSeq += 1;
    };

    function navigateWithQuery(raw) {
      const query = (raw || "").trim();
      if (!query) return;
      if (query.startsWith(">")) {
        if (onOpenCommand) onOpenCommand();
        return;
      }
      const targetUrl = resolveTypedUrl(query);
      if (targetUrl) {
        window.location.href = targetUrl;
        return;
      }
      const engine = SEARCH_ENGINES[config.search.engine] || SEARCH_ENGINES.google;
      window.location.href = engine.url + encodeURIComponent(query);
    }

    function executeSuggestion(item) {
      if (!item) return;
      if (item.url) {
        window.location.href = item.url;
      } else {
        navigateWithQuery(item.title);
      }
    }

    function closeDropdown() {
      if (window.AuraUI) window.AuraUI.hideEl(dropdown, 170);
      else dropdown.classList.add("hidden");
      form.classList.remove("has-suggestions");
      activeIdx = -1;
    }

    function updateSelectionVisual() {
      const rows = dropdown.querySelectorAll(".suggestion-row");
      rows.forEach((r, i) => r.classList.toggle("active", i === activeIdx));
      if (activeIdx >= 0 && suggestions[activeIdx]) {
        const chosen = suggestions[activeIdx];
        input.value = chosen.url ? chosen.url.replace(/^https?:\/\//, "") : chosen.title;
      } else {
        input.value = originalQuery;
      }
    }

    function renderDropdown() {
      dropdown.replaceChildren();
      if (!suggestions.length) {
        closeDropdown();
        return;
      }

      suggestions.forEach((item, idx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `suggestion-row${idx === activeIdx ? " active" : ""}`;
        btn.setAttribute("role", "option");

        const left = document.createElement("div");
        left.className = "suggestion-left";

        const icon = document.createElement("span");
        icon.className = "suggestion-icon";
        icon.innerHTML = getSuggestionIconSvg(item.kind);

        const textWrap = document.createElement("div");
        textWrap.className = "suggestion-text-wrap";

        const title = document.createElement("span");
        title.className = "suggestion-title";
        title.textContent = item.title;
        textWrap.appendChild(title);

        if (item.sub) {
          const sub = document.createElement("span");
          sub.className = "suggestion-sub";
          sub.textContent = item.sub;
          textWrap.appendChild(sub);
        }

        left.append(icon, textWrap);

        const badge = document.createElement("span");
        badge.className = "suggestion-badge";
        badge.textContent = item.badge || "";

        btn.append(left, badge);
        btn.addEventListener("mouseenter", () => {
          activeIdx = idx;
          dropdown.querySelectorAll(".suggestion-row").forEach((r, i) => r.classList.toggle("active", i === idx));
        });
        btn.addEventListener("mousedown", (e) => {
          e.preventDefault();
          executeSuggestion(item);
        });
        dropdown.appendChild(btn);
      });

      if (window.AuraUI) window.AuraUI.showEl(dropdown);
      else dropdown.classList.remove("hidden");
      form.classList.add("has-suggestions");
      if (window.AuraLiquidGlass) window.AuraLiquidGlass.refreshTargets();
    }

    async function loadSuggestions(query) {
      const mySeq = ++reqSeq;
      if (abortCtrl) abortCtrl.abort();
      abortCtrl = new AbortController();

      const q = query.trim();
      if (!q || q.startsWith(">")) {
        suggestions = [];
        closeDropdown();
        return;
      }

      const typedUrl = resolveTypedUrl(q);
      const isUrlOrScheme = Boolean(typedUrl) || /^[a-z][a-z0-9+.-]*:/i.test(q);

      const [browserMatches, webTerms] = await Promise.all([
        queryBrowserMatches(q, config),
        isUrlOrScheme ? Promise.resolve([]) : fetchWebSuggestions(q, config.search.engine, abortCtrl.signal)
      ]);

      if (mySeq !== reqSeq) return;

      const combined = [];
      if (typedUrl) {
        combined.push({
          kind: "url",
          title: q,
          sub: typedUrl,
          badge: "Сайт",
          url: typedUrl
        });
      }

      combined.push(...browserMatches);

      const seenText = new Set(combined.map((x) => x.title.toLowerCase()));
      webTerms.forEach((term) => {
        if (seenText.has(term.toLowerCase())) return;
        seenText.add(term.toLowerCase());
        combined.push({
          kind: "search",
          title: term,
          sub: "",
          badge: engineLabel
        });
      });

      suggestions = combined.slice(0, 8);
      activeIdx = -1;
      renderDropdown();
    }

    input.addEventListener("input", () => {
      originalQuery = input.value;
      activeIdx = -1;
      dropdown.querySelectorAll(".suggestion-row").forEach((r) => r.classList.remove("active"));
      clearTimeout(debounceTimer);
      if (!originalQuery.trim()) {
        suggestions = [];
        closeDropdown();
        return;
      }
      debounceTimer = setTimeout(() => loadSuggestions(originalQuery), 110);
    });

    input.addEventListener("focus", () => {
      if (input.value.trim() && suggestions.length) {
        if (window.AuraUI) window.AuraUI.showEl(dropdown);
        else dropdown.classList.remove("hidden");
        form.classList.add("has-suggestions");
      } else if (input.value.trim()) {
        originalQuery = input.value;
        loadSuggestions(originalQuery);
      }
    });

    input.addEventListener("keydown", (e) => {
      if (dropdown.classList.contains("hidden") || !suggestions.length) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        activeIdx = activeIdx < suggestions.length - 1 ? activeIdx + 1 : -1;
        updateSelectionVisual();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        activeIdx = activeIdx > -1 ? activeIdx - 1 : suggestions.length - 1;
        updateSelectionVisual();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        input.value = originalQuery;
        closeDropdown();
      }
    });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (activeIdx >= 0 && suggestions[activeIdx]) {
        executeSuggestion(suggestions[activeIdx]);
      } else {
        navigateWithQuery(input.value);
      }
    });

    searchOutsideHandler = (e) => {
      if (!wrap.contains(e.target)) {
        closeDropdown();
      }
    };
    document.addEventListener("mousedown", searchOutsideHandler);

    form.append(leading, input, rightTools);
    wrap.append(form, dropdown);
    container.replaceChildren(wrap);
    if (config.search.showEngineSwitcher && window.AuraUI) {
      const sel = rightTools.querySelector(".engine-select");
      if (sel) window.AuraUI.enhanceSelect(sel);
    }
    if (window.AuraLiquidGlass) window.AuraLiquidGlass.refreshTargets();
  }

  function normalizeUrl(rawUrl) {
    if (window.AuraStorage && window.AuraStorage.safeHttpUrl) {
      return window.AuraStorage.safeHttpUrl(rawUrl, "https://example.com");
    }
    const trimmed = (rawUrl || "").trim().replace(/^\/+/, "");
    if (!trimmed) return "https://example.com";
    return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  }

  function extractDomain(urlStr) {
    try {
      return new URL(normalizeUrl(urlStr)).hostname.replace(/^www\./i, "");
    } catch {
      return urlStr || "";
    }
  }

  let defaultFaviconProbePromise = null;

  function sampleImgPixels16(img) {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 16;
      canvas.height = 16;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return null;
      ctx.clearRect(0, 0, 16, 16);
      ctx.drawImage(img, 0, 0, 16, 16);
      return ctx.getImageData(0, 0, 16, 16).data;
    } catch {
      return null;
    }
  }

  function getDefaultChromeFaviconPixels() {
    if (defaultFaviconProbePromise) return defaultFaviconProbePromise;
    if (typeof chrome === "undefined" || !chrome.runtime || !chrome.runtime.id) {
      defaultFaviconProbePromise = Promise.resolve(null);
      return defaultFaviconProbePromise;
    }
    defaultFaviconProbePromise = new Promise((resolve) => {
      const probe = new Image();
      probe.onload = () => resolve(sampleImgPixels16(probe));
      probe.onerror = () => resolve(null);
      probe.src = `${chrome.runtime.getURL("_favicon/")}?pageUrl=${encodeURIComponent("https://aura-missing-probe.invalid/")}&size=64`;
    });
    return defaultFaviconProbePromise;
  }

  async function isDefaultChromeFavicon(img) {
    const probePixels = await getDefaultChromeFaviconPixels();
    if (!probePixels) return false;
    const imgPixels = sampleImgPixels16(img);
    if (!imgPixels || imgPixels.length !== probePixels.length) return false;
    let matches = 0;
    const total = imgPixels.length / 4;
    for (let i = 0; i < imgPixels.length; i += 4) {
      if (
        Math.abs(imgPixels[i] - probePixels[i]) <= 4 &&
        Math.abs(imgPixels[i + 1] - probePixels[i + 1]) <= 4 &&
        Math.abs(imgPixels[i + 2] - probePixels[i + 2]) <= 4 &&
        Math.abs(imgPixels[i + 3] - probePixels[i + 3]) <= 8
      ) {
        matches += 1;
      }
    }
    return matches / total >= 0.96;
  }

  function getFaviconCandidates(urlStr) {
    const candidates = [];
    const seen = new Set();
    function push(url, isChromeFavicon) {
      if (!url || seen.has(url)) return;
      seen.add(url);
      candidates.push({ url, isChromeFavicon });
    }
    try {
      const normalized = normalizeUrl(urlStr);
      const parsed = new URL(normalized);
      if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.id) {
        const base = chrome.runtime.getURL("_favicon/");
        push(`${base}?pageUrl=${encodeURIComponent(normalized)}&size=64`, true);
        const rootUrl = `${parsed.origin}/`;
        if (rootUrl !== normalized) {
          push(`${base}?pageUrl=${encodeURIComponent(rootUrl)}&size=64`, true);
        }
        const host = parsed.hostname.toLowerCase();
        if (host.startsWith("www.")) {
          push(`${base}?pageUrl=${encodeURIComponent(`${parsed.protocol}//${host.slice(4)}/`)}&size=64`, true);
        } else if (host.includes(".")) {
          push(`${base}?pageUrl=${encodeURIComponent(`${parsed.protocol}//www.${host}/`)}&size=64`, true);
        }
      }
      const lowerHost = parsed.hostname.toLowerCase();
      const isLocalOrIp = lowerHost === "localhost" || isIpv4Host(lowerHost) || !lowerHost.includes(".");
      if (!isLocalOrIp) {
        push(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(parsed.hostname)}&sz=64`, false);
        push(`https://icons.duckduckgo.com/ip3/${encodeURIComponent(parsed.hostname)}.ico`, false);
      }
      push(`${parsed.origin}/favicon.ico`, false);
    } catch {
    }
    return candidates;
  }

  function createTabIcon(tab) {
    const wrap = document.createElement("div");
    wrap.className = "tab-icon-wrap";
    wrap.style.background = tab.color || "#27272a";

    const fallbackText = (tab.badge || "").trim() || (tab.title || "?").trim().charAt(0).toUpperCase();

    if (!tab.useFavicon) {
      wrap.textContent = fallbackText;
      return wrap;
    }

    const candidates = getFaviconCandidates(tab.url);
    if (!candidates.length) {
      wrap.textContent = fallbackText;
      return wrap;
    }

    let idx = 0;
    const img = document.createElement("img");
    img.alt = "";
    img.draggable = false;
    img.referrerPolicy = "no-referrer";

    function advanceCandidate() {
      idx += 1;
      if (idx < candidates.length) {
        wrap.classList.remove("has-favicon");
        img.src = candidates[idx].url;
      } else {
        wrap.classList.remove("has-favicon");
        wrap.style.background = tab.color || "#27272a";
        wrap.replaceChildren(document.createTextNode(fallbackText));
      }
    }

    img.addEventListener("load", async () => {
      const loadedIdx = idx;
      if (!img.naturalWidth || !img.naturalHeight) {
        advanceCandidate();
        return;
      }
      if (candidates[loadedIdx] && candidates[loadedIdx].isChromeFavicon) {
        const isDefault = await isDefaultChromeFavicon(img);
        if (idx !== loadedIdx || !wrap.isConnected) return;
        if (isDefault) {
          advanceCandidate();
          return;
        }
      }
      wrap.classList.add("has-favicon");
    });

    img.addEventListener("error", () => {
      advanceCandidate();
    });

    img.src = candidates[idx].url;
    wrap.appendChild(img);
    return wrap;
  }

  let draggedTabId = null;

  function syncTabOverflow(container) {
    if (!container) return;
    requestAnimationFrame(() => {
      container.querySelectorAll(".tab-title, .tab-domain").forEach((el) => {
        el.classList.toggle("is-clipped", el.scrollWidth > el.clientWidth + 1);
      });
    });
  }

  function renderTabs(container, config, uiState, callbacks) {
    if (!config.widgets.tabs) {
      container.classList.add("hidden");
      container.replaceChildren();
      return;
    }
    container.classList.remove("hidden");
    container.replaceChildren();

    const tabs = config.tabs || [];
    const grid = document.createElement("div");
    grid.className = "tabs-grid";

    tabs.forEach((tab) => {
      const tile = document.createElement("a");
      tile.className = "tab-tile";
      tile.href = normalizeUrl(tab.url);
      tile.title = `${tab.title} — ${tab.url} (перетащите или нажмите ПКМ)`;
      tile.draggable = true;

      tile.addEventListener("click", (e) => {
        if (uiState.editingTabs) {
          e.preventDefault();
          callbacks.onEditTab(tab);
        }
      });

      tile.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (callbacks.onContextMenuTab) callbacks.onContextMenuTab(e, tab);
      });

      tile.addEventListener("dragstart", (e) => {
        draggedTabId = tab.id;
        tile.classList.add("dragging");
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", tab.id);
      });

      tile.addEventListener("dragend", () => {
        draggedTabId = null;
        tile.classList.remove("dragging");
        grid.querySelectorAll(".drag-over").forEach((el) => el.classList.remove("drag-over"));
      });

      tile.addEventListener("dragover", (e) => {
        if (!draggedTabId || draggedTabId === tab.id) return;
        e.preventDefault();
        tile.classList.add("drag-over");
      });

      tile.addEventListener("dragleave", () => {
        tile.classList.remove("drag-over");
      });

      tile.addEventListener("drop", (e) => {
        e.preventDefault();
        tile.classList.remove("drag-over");
        const fromId = draggedTabId;
        draggedTabId = null;
        if (fromId && fromId !== tab.id && callbacks.onReorderTabs) {
          callbacks.onReorderTabs(fromId, tab.id);
        }
      });

      const iconWrap = createTabIcon(tab);

      const labels = document.createElement("div");
      labels.className = "tab-labels";

      const title = document.createElement("span");
      title.className = "tab-title";
      title.textContent = tab.title || "Сайт";

      const domain = document.createElement("span");
      domain.className = "tab-domain";
      domain.textContent = extractDomain(tab.url);

      labels.append(title, domain);

      const actions = document.createElement("div");
      actions.className = "tab-edit-actions";

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "mini-action-btn";
      editBtn.textContent = "✎";
      editBtn.title = "Изменить вкладку";
      editBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        callbacks.onEditTab(tab);
      });
      actions.appendChild(editBtn);

      tile.append(iconWrap, labels, actions);
      grid.appendChild(tile);
    });

    if (uiState.editingTabs || tabs.length === 0) {
      const addTile = document.createElement("button");
      addTile.type = "button";
      addTile.className = "tab-tile tab-tile-add";
      addTile.addEventListener("click", () => callbacks.onAddTab());

      const addIcon = document.createElement("div");
      addIcon.className = "tab-icon-wrap";
      addIcon.style.background = "rgba(255,255,255,0.10)";
      addIcon.textContent = "+";

      const labels = document.createElement("div");
      labels.className = "tab-labels";
      const addTitle = document.createElement("span");
      addTitle.className = "tab-title";
      addTitle.textContent = "Добавить";
      const addSub = document.createElement("span");
      addSub.className = "tab-domain";
      addSub.textContent = "сайт";
      labels.append(addTitle, addSub);

      addTile.append(addIcon, labels);
      grid.appendChild(addTile);
    }

    container.appendChild(grid);
    syncTabOverflow(grid);
    if (window.AuraLiquidGlass) window.AuraLiquidGlass.refreshTargets();
  }

  function decodeWeatherCode(code) {
    if (code === 0) return { label: "Ясно", detail: "Чистое небо", kind: "clear" };
    if ([1, 2].includes(code)) return { label: "Малооблачно", detail: "Лёгкие облака", kind: "partly" };
    if (code === 3) return { label: "Пасмурно", detail: "Облачно", kind: "cloud" };
    if ([45, 48].includes(code)) return { label: "Туман", detail: "Дымка", kind: "fog" };
    if ([51, 53, 55, 56, 57].includes(code)) return { label: "Морось", detail: "Слабый дождь", kind: "rain" };
    if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return { label: "Дождь", detail: "Осадки", kind: "rain" };
    if ([71, 73, 75, 77, 85, 86].includes(code)) return { label: "Снег", detail: "Снегопад", kind: "snow" };
    if ([95, 96, 99].includes(code)) return { label: "Гроза", detail: "Шторм", kind: "storm" };
    return { label: "Переменно", detail: "Облачно", kind: "partly" };
  }

  function getWeatherSvg(code, size) {
    const kind = decodeWeatherCode(code).kind;
    const s = size || 24;
    if (kind === "clear") {
      return `<svg viewBox="0 0 32 32" width="${s}" height="${s}" fill="none"><circle cx="16" cy="16" r="6.5" fill="#f5c97b"/><g stroke="#f5c97b" stroke-width="2" stroke-linecap="round"><path d="M16 3.5v3M16 25.5v3M3.5 16h3M25.5 16h3M7.2 7.2l2.1 2.1M22.7 22.7l2.1 2.1M24.8 7.2l-2.1 2.1M9.3 22.7l-2.1 2.1"/></g></svg>`;
    }
    if (kind === "partly") {
      return `<svg viewBox="0 0 32 32" width="${s}" height="${s}" fill="none"><circle cx="11.5" cy="11.5" r="4.8" fill="#f5c97b"/><path d="M10.5 23.5h12.2a4.3 4.3 0 0 0 .5-8.6 6 6 0 0 0-11.5-1.3 4.8 4.8 0 0 0-1.2 9.9Z" fill="rgba(226,232,240,0.85)"/></svg>`;
    }
    if (kind === "snow") {
      return `<svg viewBox="0 0 32 32" width="${s}" height="${s}" fill="none"><path d="M8.5 20.5h14.5a4.5 4.5 0 0 0 .6-9 6.2 6.2 0 0 0-11.9-1.4A4.8 4.8 0 0 0 8.5 20.5Z" fill="rgba(203,213,225,0.88)"/><g fill="#93c5fd"><circle cx="11.5" cy="25" r="1.4"/><circle cx="16" cy="26.5" r="1.4"/><circle cx="20.5" cy="25" r="1.4"/></g></svg>`;
    }
    if (kind === "rain") {
      return `<svg viewBox="0 0 32 32" width="${s}" height="${s}" fill="none"><path d="M8.5 20h14.5a4.5 4.5 0 0 0 .6-9 6.2 6.2 0 0 0-11.9-1.4A4.8 4.8 0 0 0 8.5 20Z" fill="rgba(203,213,225,0.85)"/><g stroke="#60a5fa" stroke-width="2" stroke-linecap="round"><path d="M12 23.5l-1 3M16.5 23.5l-1 3M21 23.5l-1 3"/></g></svg>`;
    }
    if (kind === "storm") {
      return `<svg viewBox="0 0 32 32" width="${s}" height="${s}" fill="none"><path d="M8.5 19.5h14.5a4.5 4.5 0 0 0 .6-9 6.2 6.2 0 0 0-11.9-1.4A4.8 4.8 0 0 0 8.5 19.5Z" fill="rgba(148,163,184,0.88)"/><path d="M16.5 20.5l-2.8 4.5h2.7l-1.1 4 3.7-5.2h-2.7l.2-3.3Z" fill="#fbbf24"/></svg>`;
    }
    return `<svg viewBox="0 0 32 32" width="${s}" height="${s}" fill="none"><path d="M8.5 22.5h14.5a4.5 4.5 0 0 0 .6-9 6.2 6.2 0 0 0-11.9-1.4A4.8 4.8 0 0 0 8.5 22.5Z" fill="rgba(203,213,225,0.85)"/></svg>`;
  }

  let weatherReqSeq = 0;
  let weatherAbortCtrl = null;

  async function updateWeather(config, onSaveWeatherCache, forceRefresh) {
    const mySeq = ++weatherReqSeq;
    const weatherBtn = document.getElementById("floating-weather");
    if (!weatherBtn) return null;

    if (!config.widgets.weather) {
      if (weatherAbortCtrl) {
        weatherAbortCtrl.abort();
        weatherAbortCtrl = null;
      }
      weatherBtn.classList.add("hidden");
      closeWeatherPopover();
      if (window.AuraLiquidGlass) window.AuraLiquidGlass.refreshTargets();
      return null;
    }

    weatherBtn.classList.remove("hidden");

    const applyText = (bundle) => {
      if (mySeq !== weatherReqSeq || !config.widgets.weather) return;
      const cur = bundle.current || bundle;
      const info = decodeWeatherCode(cur.weather_code);
      const tempText = Number.isFinite(cur.temperature_2m) ? `${Math.round(cur.temperature_2m)}°C` : "—";
      weatherBtn.textContent = `${config.weather.city || "Москва"} · ${tempText} · ${info.label}`;
      if (window.AuraLiquidGlass) window.AuraLiquidGlass.refreshTargets();
    };

    const cached = config.weather.cachedData;
    const hasFullForecast = cached && cached.current && cached.hourly && cached.daily && typeof cached.utc_offset_seconds === "number";
    const now = Date.now();
    const isFresh = !forceRefresh && hasFullForecast && now - config.weather.cachedAt < 20 * 60 * 1000;
    if (isFresh) {
      applyText(cached);
      return cached;
    }

    if (cached && cached.current) {
      applyText(cached);
    } else {
      weatherBtn.textContent = `${config.weather.city || "Москва"} · ...`;
    }

    if (weatherAbortCtrl) weatherAbortCtrl.abort();
    const ctrl = new AbortController();
    weatherAbortCtrl = ctrl;
    const timeoutId = setTimeout(() => ctrl.abort(), 8000);
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${config.weather.latitude}&longitude=${config.weather.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&hourly=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min&wind_speed_unit=ms&forecast_days=5&timezone=auto`;
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error("HTTP error");
      const json = await res.json();
      if (!json.current) throw new Error("No weather data");
      if (mySeq !== weatherReqSeq || !config.widgets.weather) return null;
      const bundle = {
        current: json.current,
        hourly: json.hourly || null,
        daily: json.daily || null,
        utc_offset_seconds: typeof json.utc_offset_seconds === "number" ? json.utc_offset_seconds : 0
      };
      await onSaveWeatherCache(bundle);
      applyText(bundle);
      return bundle;
    } catch {
      if (mySeq !== weatherReqSeq || !config.widgets.weather) return null;
      if (cached) {
        applyText(cached);
        return cached;
      }
      weatherBtn.textContent = `${config.weather.city || "Москва"} · оффлайн`;
      return null;
    } finally {
      clearTimeout(timeoutId);
      if (weatherAbortCtrl === ctrl) weatherAbortCtrl = null;
    }
  }

  let weatherOutsideHandler = null;
  let weatherOutsideTimer = null;

  function isWeatherPopoverOpen() {
    const pop = document.getElementById("weather-popover");
    return pop && !pop.classList.contains("hidden") && !pop.classList.contains("is-closing");
  }

  function closeWeatherPopover() {
    const pop = document.getElementById("weather-popover");
    if (window.AuraUI) window.AuraUI.hideEl(pop, 180);
    else if (pop) pop.classList.add("hidden");
    if (weatherOutsideTimer) {
      clearTimeout(weatherOutsideTimer);
      weatherOutsideTimer = null;
    }
    if (weatherOutsideHandler) {
      document.removeEventListener("mousedown", weatherOutsideHandler);
      weatherOutsideHandler = null;
    }
  }

  function openWeatherPopover(config, callbacks) {
    const pop = document.getElementById("weather-popover");
    const anchor = document.getElementById("floating-weather");
    if (!pop) return;

    if (!pop.classList.contains("hidden") && !pop.classList.contains("is-closing")) {
      closeWeatherPopover();
      return;
    }

    renderWeatherPopoverContents(pop, config, callbacks);
    if (window.AuraUI) window.AuraUI.showEl(pop);
    else pop.classList.remove("hidden");
    if (window.AuraLiquidGlass) window.AuraLiquidGlass.refreshTargets();

    if (weatherOutsideTimer) {
      clearTimeout(weatherOutsideTimer);
      weatherOutsideTimer = null;
    }
    if (weatherOutsideHandler) document.removeEventListener("mousedown", weatherOutsideHandler);
    weatherOutsideHandler = (e) => {
      if (!pop.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) {
        closeWeatherPopover();
      }
    };
    weatherOutsideTimer = setTimeout(() => {
      weatherOutsideTimer = null;
      if (weatherOutsideHandler) document.addEventListener("mousedown", weatherOutsideHandler);
    }, 0);
  }

  function renderWeatherPopoverContents(pop, config, callbacks) {
    pop.replaceChildren();
    const bundle = config.weather.cachedData;
    const cur = bundle && (bundle.current || bundle);

    const header = document.createElement("div");
    header.className = "wp-pop-header";

    const locWrap = document.createElement("div");
    const locBtn = document.createElement("button");
    locBtn.type = "button";
    locBtn.className = "wp-city-btn";
    locBtn.title = "Сменить город";
    locBtn.innerHTML = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/></svg>`;
    const citySpan = document.createElement("span");
    citySpan.textContent = config.weather.city || "Москва";
    locBtn.appendChild(citySpan);

    const updatedEl = document.createElement("div");
    updatedEl.className = "wp-updated";
    const updTime = config.weather.cachedAt
      ? new Date(config.weather.cachedAt).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })
      : "--:--";
    updatedEl.textContent = `Обновлено ${updTime}`;
    locWrap.append(locBtn, updatedEl);

    const actions = document.createElement("div");
    actions.className = "wp-head-actions";

    const refreshBtn = document.createElement("button");
    refreshBtn.type = "button";
    refreshBtn.className = "wp-icon-btn";
    refreshBtn.title = "Обновить";
    refreshBtn.textContent = "↻";
    refreshBtn.addEventListener("click", async () => {
      await callbacks.onRefresh();
      renderWeatherPopoverContents(pop, config, callbacks);
    });

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "wp-icon-btn";
    closeBtn.title = "Закрыть";
    closeBtn.textContent = "✕";
    closeBtn.addEventListener("click", closeWeatherPopover);

    actions.append(refreshBtn, closeBtn);
    header.append(locWrap, actions);
    pop.appendChild(header);

    const cityBox = document.createElement("div");
    cityBox.className = "wp-city-box hidden";
    const cityRow = document.createElement("div");
    cityRow.className = "city-search-row";
    const cityInput = document.createElement("input");
    cityInput.type = "text";
    cityInput.className = "glass-input";
    cityInput.placeholder = "Введите город (напр. Москва)...";
    const cityFindBtn = document.createElement("button");
    cityFindBtn.type = "button";
    cityFindBtn.className = "inline-action-btn";
    cityFindBtn.textContent = "Найти";
    const cityResults = document.createElement("div");
    cityResults.className = "city-results hidden";

    let popCitySeq = 0;
    let popCityAbort = null;

    async function doSearch() {
      const q = cityInput.value.trim();
      if (!q) return;
      const mySeq = ++popCitySeq;
      if (popCityAbort) popCityAbort.abort();
      popCityAbort = new AbortController();
      cityResults.classList.remove("hidden");
      cityResults.textContent = "Поиск...";
      try {
        const r = await fetch(
          `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=4&language=ru&format=json`,
          { signal: popCityAbort.signal }
        );
        if (!r.ok) throw new Error("HTTP error");
        const data = await r.json();
        if (mySeq !== popCitySeq) return;
        cityResults.replaceChildren();
        if (!data.results || !data.results.length) {
          cityResults.textContent = "Город не найден";
          return;
        }
        data.results.forEach((loc) => {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "city-option-btn";
          b.textContent = [loc.name, loc.admin1, loc.country].filter(Boolean).join(", ");
          b.addEventListener("click", async () => {
            await callbacks.onSelectCity(loc);
            renderWeatherPopoverContents(pop, config, callbacks);
          });
          cityResults.appendChild(b);
        });
      } catch (err) {
        if (err && err.name === "AbortError") return;
        if (mySeq === popCitySeq) cityResults.textContent = "Ошибка сети";
      }
    }

    cityFindBtn.addEventListener("click", doSearch);
    cityInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        doSearch();
      }
    });

    cityRow.append(cityInput, cityFindBtn);
    cityBox.append(cityRow, cityResults);
    pop.appendChild(cityBox);

    locBtn.addEventListener("click", () => {
      cityBox.classList.toggle("hidden");
      if (!cityBox.classList.contains("hidden")) cityInput.focus();
    });

    if (!cur) {
      const empty = document.createElement("p");
      empty.className = "hint-text";
      empty.textContent = "Нет данных о погоде. Нажмите ↻ или смените город.";
      pop.appendChild(empty);
      return;
    }

    const info = decodeWeatherCode(cur.weather_code);

    const hero = document.createElement("div");
    hero.className = "wp-hero";
    const iconBox = document.createElement("div");
    iconBox.className = "wp-hero-icon";
    iconBox.innerHTML = getWeatherSvg(cur.weather_code, 54);

    const tempWrap = document.createElement("div");
    const tempVal = document.createElement("div");
    tempVal.className = "wp-hero-temp";
    tempVal.textContent = Number.isFinite(cur.temperature_2m) ? `${Math.round(cur.temperature_2m)}°C` : "—";
    const feelsEl = document.createElement("div");
    feelsEl.className = "wp-hero-feels";
    const feelsStr = Number.isFinite(cur.apparent_temperature) ? `${Math.round(cur.apparent_temperature)}°C` : "—";
    feelsEl.textContent = `${info.label} · Ощущается как ${feelsStr}`;
    tempWrap.append(tempVal, feelsEl);
    hero.append(iconBox, tempWrap);
    pop.appendChild(hero);

    const pillBar = document.createElement("div");
    pillBar.className = "wp-metrics-pill";
    const windStr = Number.isFinite(cur.wind_speed_10m) ? `${cur.wind_speed_10m.toFixed(1)} м/с` : "—";
    const humStr = Number.isFinite(cur.relative_humidity_2m) ? `${cur.relative_humidity_2m}%` : "—";
    pillBar.textContent = `${windStr}  ·  ${humStr}  ·  ${info.detail}`;
    pop.appendChild(pillBar);

    if (
      bundle.hourly &&
      Array.isArray(bundle.hourly.time) &&
      Array.isArray(bundle.hourly.weather_code) &&
      Array.isArray(bundle.hourly.temperature_2m)
    ) {
      const hrDiv = document.createElement("div");
      hrDiv.className = "wp-divider";
      pop.appendChild(hrDiv);

      const hourlyRow = document.createElement("div");
      hourlyRow.className = "wp-hourly-row";
      hourlyRow.title = "Листайте колёсиком влево и вправо";

      const offsetSec = typeof bundle.utc_offset_seconds === "number" ? bundle.utc_offset_seconds : 0;
      const cityNowIsoHour = new Date(Date.now() + offsetSec * 1000).toISOString().slice(0, 13);
      let startIdx = bundle.hourly.time.findIndex((t) => typeof t === "string" && t.slice(0, 13) >= cityNowIsoHour);
      if (startIdx < 0) startIdx = 0;

      const maxHourlyLen = Math.min(
        bundle.hourly.time.length,
        bundle.hourly.weather_code.length,
        bundle.hourly.temperature_2m.length
      );
      for (let i = 0; i < 24; i++) {
        const idx = startIdx + i;
        if (idx >= maxHourlyLen) break;
        const tStr = bundle.hourly.time[idx];
        const hh = i === 0 ? "Сейчас" : (typeof tStr === "string" && tStr.length >= 16 ? tStr.slice(11, 16) : "");
        const hCode = bundle.hourly.weather_code[idx];
        const rawT = bundle.hourly.temperature_2m[idx];
        const hTemp = Number.isFinite(rawT) ? `${Math.round(rawT)}°` : "—";

        const slot = document.createElement("div");
        slot.className = "wp-hour-slot";
        const timeEl = document.createElement("span");
        timeEl.className = "wp-hour-time";
        timeEl.textContent = hh;
        const icEl = document.createElement("span");
        icEl.className = "wp-hour-icon";
        icEl.innerHTML = getWeatherSvg(hCode, 22);
        const tempEl = document.createElement("span");
        tempEl.className = "wp-hour-temp";
        tempEl.textContent = hTemp;
        slot.append(timeEl, icEl, tempEl);
        hourlyRow.appendChild(slot);
      }

      let targetScroll = 0;
      let currentScroll = 0;
      let scrollRaf = null;

      function animateScroll() {
        currentScroll += (targetScroll - currentScroll) * 0.16;
        hourlyRow.scrollLeft = currentScroll;
        if (Math.abs(targetScroll - currentScroll) > 0.4) {
          scrollRaf = requestAnimationFrame(animateScroll);
        } else {
          hourlyRow.scrollLeft = targetScroll;
          scrollRaf = null;
        }
      }

      hourlyRow.addEventListener("wheel", (e) => {
        const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
        if (delta !== 0) {
          e.preventDefault();
          if (!scrollRaf) {
            currentScroll = hourlyRow.scrollLeft;
            targetScroll = currentScroll;
          }
          const maxScroll = Math.max(0, hourlyRow.scrollWidth - hourlyRow.clientWidth);
          targetScroll = Math.max(0, Math.min(maxScroll, targetScroll + delta * 0.85));
          if (!scrollRaf) {
            scrollRaf = requestAnimationFrame(animateScroll);
          }
        }
      }, { passive: false });

      pop.appendChild(hourlyRow);
    }

    if (
      bundle.daily &&
      Array.isArray(bundle.daily.time) &&
      Array.isArray(bundle.daily.temperature_2m_max) &&
      Array.isArray(bundle.daily.temperature_2m_min) &&
      Array.isArray(bundle.daily.weather_code)
    ) {
      const dDiv = document.createElement("div");
      dDiv.className = "wp-divider";
      pop.appendChild(dDiv);

      const dailyGrid = document.createElement("div");
      dailyGrid.className = "wp-daily-grid";

      const weekdays = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
      const maxDailyLen = Math.min(
        bundle.daily.time.length,
        bundle.daily.temperature_2m_max.length,
        bundle.daily.temperature_2m_min.length,
        bundle.daily.weather_code.length
      );
      for (let d = 1; d <= 4 && d < maxDailyLen; d++) {
        const dateStr = typeof bundle.daily.time[d] === "string" ? bundle.daily.time[d] : "";
        const dateObj = new Date(`${dateStr}T12:00:00`);
        const dayName = Number.isNaN(dateObj.getTime()) ? "—" : weekdays[dateObj.getDay()];
        const rawMax = bundle.daily.temperature_2m_max[d];
        const rawMin = bundle.daily.temperature_2m_min[d];
        const tMax = Number.isFinite(rawMax) ? `${Math.round(rawMax)}°` : "—";
        const tMin = Number.isFinite(rawMin) ? `${Math.round(rawMin)}°` : "—";
        const dCode = bundle.daily.weather_code[d];

        const cell = document.createElement("div");
        cell.className = "wp-daily-cell";
        const nameEl = document.createElement("span");
        nameEl.className = "wp-day-name";
        nameEl.textContent = dayName;
        const rangeEl = document.createElement("span");
        rangeEl.className = "wp-day-range";
        rangeEl.textContent = `${tMax}..${tMin}`;
        const iconEl = document.createElement("span");
        iconEl.className = "wp-day-icon";
        iconEl.innerHTML = getWeatherSvg(dCode, 18);

        cell.append(nameEl, rangeEl, iconEl);
        dailyGrid.appendChild(cell);
      }
      pop.appendChild(dailyGrid);
    }

    const footer = document.createElement("div");
    footer.className = "wp-footer";
    const changeBtn = document.createElement("button");
    changeBtn.type = "button";
    changeBtn.className = "wp-footer-btn";
    changeBtn.textContent = "Прогноз на 5 дней · Сменить город";
    changeBtn.addEventListener("click", () => {
      cityBox.classList.remove("hidden");
      cityInput.focus();
    });
    footer.appendChild(changeBtn);
    pop.appendChild(footer);
  }

  window.AuraWidgets = {
    SEARCH_ENGINES,
    normalizeUrl,
    clearClockTimer,
    renderClock,
    renderSearch,
    renderTabs,
    syncTabOverflow,
    updateWeather,
    openWeatherPopover,
    closeWeatherPopover,
    isWeatherPopoverOpen
  };
})();
