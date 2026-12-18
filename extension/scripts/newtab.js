(function () {
  let config = null;
  let toastTimer = null;
  let persistChain = Promise.resolve();
  const recentSavedJsons = [];
  let textPersistTimer = null;
  let gridsInitialized = false;
  const uiState = {
    editingTabs: false
  };
  const customThumbUrls = [];

  const ALLOWED_WP_IMAGE_TYPES = new Set([
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
    "image/avif"
  ]);
  const ALLOWED_WP_VIDEO_TYPES = new Set([
    "video/mp4",
    "video/webm"
  ]);
  const MAX_IMAGE_WP_BYTES = 25 * 1024 * 1024;
  const MAX_VIDEO_WP_BYTES = 80 * 1024 * 1024;
  const MAX_IMPORT_JSON_BYTES = 2 * 1024 * 1024;
  const GITHUB_RELEASE_API = "https://api.github.com/repos/wesiks/aura-studio/releases/latest";
  const GITHUB_RELEASES_PAGE = "https://github.com/wesiks/aura-studio/releases/latest";
  const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
  let updateCheckInFlight = false;
  let autoUpdateCheckedInSession = false;
  let renderAllSeq = 0;
  let parallaxRaf = 0;

  function getCurrentVersion() {
    if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.getManifest) {
      const manifest = chrome.runtime.getManifest();
      if (manifest && manifest.version) return manifest.version;
    }
    return "1.4.6";
  }

  function isUpdateAvailable() {
    const latest = config && config.updates ? config.updates.latestVersion : "";
    return Boolean(latest && window.AuraStorage.compareSemver(latest, getCurrentVersion()) > 0);
  }

  function renderUpdateUI() {
    const cur = getCurrentVersion();
    const upd = (config && config.updates) || {};
    const available = isUpdateAvailable();

    const toggleEl = document.getElementById("toggle-auto-updates");
    if (toggleEl) toggleEl.checked = upd.autoCheck !== false;

    const statusEl = document.getElementById("update-status-label");
    if (statusEl) {
      if (available) {
        statusEl.textContent = `Установлена v${cur} (beta) · Доступна новая версия v${upd.latestVersion}`;
      } else if (upd.lastCheckedAt) {
        const checkedTime = new Date(upd.lastCheckedAt).toLocaleTimeString("ru-RU", {
          hour: "2-digit",
          minute: "2-digit"
        });
        statusEl.textContent = `Установлена v${cur} (beta) · Актуально (проверено в ${checkedTime})`;
      } else {
        statusEl.textContent = `Установлена версия v${cur} (beta)`;
      }
    }

    const openBtn = document.getElementById("btn-open-release");
    if (openBtn) openBtn.classList.toggle("hidden", !available);

    const banner = document.getElementById("update-banner");
    const bannerText = document.getElementById("update-banner-text");
    if (banner && bannerText) {
      const showBanner = available && upd.latestVersion !== upd.dismissedVersion;
      banner.classList.toggle("hidden", !showBanner);
      if (showBanner) {
        bannerText.textContent = `Доступна Aura Studio v${upd.latestVersion}`;
      }
    }
  }

  async function checkForUpdates(manual) {
    if (updateCheckInFlight || !config) return;
    updateCheckInFlight = true;
    const checkBtn = document.getElementById("btn-check-updates");
    if (checkBtn && manual) checkBtn.disabled = true;

    const ctrl = new AbortController();
    const timeoutId = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(GITHUB_RELEASE_API, {
        headers: { Accept: "application/vnd.github+json" },
        signal: ctrl.signal
      });
      if (!res.ok) throw new Error("HTTP error");
      const data = await res.json();
      const latest = window.AuraStorage.sanitizeSemver(data && data.tag_name);
      if (!latest) throw new Error("Invalid version");
      const relUrl = window.AuraStorage.sanitizeGithubReleaseUrl(data && data.html_url) || GITHUB_RELEASES_PAGE;
      config.updates.lastCheckedAt = Date.now();
      config.updates.latestVersion = latest;
      config.updates.releaseUrl = relUrl;
      await persist();
      renderUpdateUI();
      if (manual) {
        showToast(isUpdateAvailable() ? `Доступна версия v${latest}` : "У вас актуальная версия");
      }
    } catch {
      if (manual) showToast("Не удалось проверить обновления");
    } finally {
      clearTimeout(timeoutId);
      updateCheckInFlight = false;
      if (checkBtn) checkBtn.disabled = false;
    }
  }

  function showToast(message) {
    const el = document.getElementById("toast");
    el.textContent = message;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 2600);
  }

  function hexToRgb(hex) {
    const clean = (hex || "#d8c0a8").replace("#", "");
    const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
    const num = parseInt(full, 16);
    if (Number.isNaN(num)) return "216, 192, 168";
    return `${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}`;
  }

  function applyAppearance(cfg) {
    const app = cfg.appearance;
    document.body.classList.toggle("theme-light", app.tone === "light");
    document.body.classList.toggle("theme-dark", app.tone !== "light");

    const fontStyle = app.fontStyle || "editorial";
    document.body.classList.toggle("font-modern", fontStyle === "modern");
    document.body.classList.toggle("font-classic", fontStyle === "classic");
    document.body.classList.toggle("font-editorial", fontStyle === "editorial" || fontStyle === "classic");

    const density = app.density || "balanced";
    document.body.classList.toggle("density-compact", density === "compact");
    document.body.classList.toggle("density-balanced", density === "balanced");
    document.body.classList.toggle("density-expanded", density === "expanded");

    const glassStyle = app.glassStyle === "liquid" ? "liquid" : "matte";
    document.body.classList.toggle("glass-liquid", glassStyle === "liquid");

    document.body.classList.toggle("mono-icons", app.monoIcons !== false);
    document.body.classList.toggle("use-spotlight", app.parallax !== false);

    if (app.parallax === false) {
      if (parallaxRaf) {
        cancelAnimationFrame(parallaxRaf);
        parallaxRaf = 0;
      }
      document.documentElement.style.setProperty("--px", "0px");
      document.documentElement.style.setProperty("--py", "0px");
    }

    document.documentElement.style.setProperty("--accent", app.accent);
    document.documentElement.style.setProperty("--accent-rgb", hexToRgb(app.accent));
    document.documentElement.style.setProperty("--glass-blur", `${app.glassBlur}px`);
    document.documentElement.style.setProperty("--glass-opacity", (app.glassOpacity / 100).toFixed(2));
    document.documentElement.style.setProperty("--radius", `${app.radius}px`);
    if (window.AuraWidgets && typeof window.AuraWidgets.syncTabOverflow === "function") {
      window.AuraWidgets.syncTabOverflow(document.getElementById("widget-tabs"));
    }
    if (window.AuraLiquidGlass) {
      window.AuraLiquidGlass.sync(glassStyle === "liquid" && cfg.enabled !== false, { glassBlur: app.glassBlur });
    }
    if (glassStyle !== "liquid" || cfg.enabled === false) {
      document.body.classList.add("lg-ready");
    }
    try {
      const wp = cfg.wallpaper || {};
      localStorage.setItem("aura_boot_snap", JSON.stringify({
        enabled: cfg.enabled !== false,
        tone: app.tone === "light" ? "light" : "dark",
        fontStyle,
        density,
        glassStyle,
        monoIcons: app.monoIcons !== false,
        parallax: app.parallax !== false,
        accent: app.accent,
        glassBlur: app.glassBlur,
        glassOpacity: app.glassOpacity,
        radius: app.radius,
        wpBlur: wp.blur,
        wpDim: wp.dim,
        wpGrain: wp.grain
      }));
    } catch (_) {}
  }

  function persist() {
    const snapshot = structuredClone(config);
    const json = JSON.stringify(snapshot);
    recentSavedJsons.push(json);
    if (recentSavedJsons.length > 16) recentSavedJsons.shift();
    if (snapshot.enabled === false) {
      try {
        localStorage.setItem("aura_boot_snap", JSON.stringify({ enabled: false }));
      } catch (_) {}
    }
    persistChain = persistChain
      .then(() => window.AuraStorage.saveConfig(snapshot))
      .catch(() => {});
    return persistChain;
  }

  function scheduleTextPersist() {
    clearTimeout(textPersistTimer);
    textPersistTimer = setTimeout(() => {
      persist();
    }, 180);
  }

  function openCommand() {
    hideContextMenu();
    window.AuraCommand.openPalette({
      getConfig: () => config,
      onClose: () => maybeHideBackdrop(),
      onAddTab: () => openTabModal(null),
      onToggleWidget: async (key) => {
        config.widgets[key] = !config.widgets[key];
        await persist();
        await renderAll();
      },
      onToggleTone: async () => {
        config.appearance.tone = config.appearance.tone === "dark" ? "light" : "dark";
        await persist();
        applyAppearance(config);
        syncControlsFromConfig();
      },
      onToggleFont: async () => {
        config.appearance.fontStyle = config.appearance.fontStyle === "editorial" ? "modern" : "editorial";
        await persist();
        applyAppearance(config);
        syncControlsFromConfig();
      },
      onOpenSettings: (tab) => openDrawer(tab)
    });
    if (window.AuraLiquidGlass) window.AuraLiquidGlass.refreshTargets();
  }

  function hideContextMenu() {
    const menu = document.getElementById("context-menu");
    if (window.AuraUI) window.AuraUI.hideEl(menu, 160);
    else if (menu) menu.classList.add("hidden");
  }

  function showContextMenu(x, y, items) {
    const menu = document.getElementById("context-menu");
    menu.replaceChildren();

    items.forEach((item) => {
      if (item.divider) {
        const div = document.createElement("div");
        div.className = "ctx-divider";
        menu.appendChild(div);
        return;
      }
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `ctx-btn${item.danger ? " danger" : ""}`;
      const label = document.createElement("span");
      label.textContent = item.label;
      btn.appendChild(label);
      if (item.hint) {
        const hint = document.createElement("span");
        hint.className = "cmd-item-sub";
        hint.textContent = item.hint;
        btn.appendChild(hint);
      }
      btn.addEventListener("click", () => {
        hideContextMenu();
        item.action();
      });
      menu.appendChild(btn);
    });

    if (window.AuraUI) window.AuraUI.showEl(menu);
    else menu.classList.remove("hidden");
    const rect = menu.getBoundingClientRect();
    const clampedX = Math.max(12, Math.min(x, window.innerWidth - rect.width - 12));
    const clampedY = Math.max(12, Math.min(y, window.innerHeight - rect.height - 12));
    menu.style.left = `${clampedX}px`;
    menu.style.top = `${clampedY}px`;
    const originX = clampedX < x ? "right" : "left";
    const originY = clampedY < y ? "bottom" : "top";
    menu.style.transformOrigin = `${originY} ${originX}`;
    menu.style.animation = "none";
    void menu.offsetWidth;
    menu.style.animation = "";
    if (window.AuraLiquidGlass) window.AuraLiquidGlass.refreshTargets();
  }

  function renderTabsSection() {
    window.AuraWidgets.renderTabs(document.getElementById("widget-tabs"), config, uiState, {
      onAddTab: () => openTabModal(null),
      onEditTab: (tab) => openTabModal(tab),
      onReorderTabs: async (fromId, toId) => {
        const fromIdx = config.tabs.findIndex((t) => t.id === fromId);
        const toIdx = config.tabs.findIndex((t) => t.id === toId);
        if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;
        const [moved] = config.tabs.splice(fromIdx, 1);
        config.tabs.splice(toIdx, 0, moved);
        await persist();
        renderTabsSection();
      },
      onContextMenuTab: (e, tab) => {
        showContextMenu(e.clientX, e.clientY, [
          {
            label: "Открыть в новой вкладке",
            action: () => window.open(window.AuraWidgets.normalizeUrl(tab.url), "_blank", "noopener")
          },
          {
            label: "Редактировать карточку",
            action: () => openTabModal(tab)
          },
          {
            label: "Копировать ссылку",
            action: async () => {
              try {
                await navigator.clipboard.writeText(window.AuraWidgets.normalizeUrl(tab.url));
                showToast("Ссылка скопирована");
              } catch {
                showToast("Не удалось скопировать");
              }
            }
          },
          { divider: true },
          {
            label: "Удалить",
            danger: true,
            action: async () => {
              config.tabs = config.tabs.filter((t) => t.id !== tab.id);
              await persist();
              renderTabsSection();
              showToast("Вкладка удалена");
            }
          }
        ]);
      }
    });
  }

  function redirectToStandardNewTab() {
    if (typeof chrome !== "undefined" && chrome.tabs && chrome.tabs.getCurrent) {
      chrome.tabs.getCurrent((tab) => {
        if (tab && tab.id) {
          chrome.tabs.update(tab.id, { url: "chrome://new-tab-page" }, () => {
            if (chrome.runtime.lastError) {
              document.getElementById("disabled-screen").classList.remove("hidden");
            }
          });
        } else {
          document.getElementById("disabled-screen").classList.remove("hidden");
        }
      });
    } else {
      document.getElementById("disabled-screen").classList.remove("hidden");
    }
  }

  async function renderAll() {
    const myRenderSeq = ++renderAllSeq;
    const isEnabled = config.enabled !== false;
    document.body.classList.toggle("aura-disabled", !isEnabled);

    if (!isEnabled) {
      if (window.AuraLiquidGlass) {
        window.AuraLiquidGlass.sync(false);
      }
      if (window.AuraWallpapers && window.AuraWallpapers.stopAllMedia) {
        window.AuraWallpapers.stopAllMedia();
      }
      if (window.AuraWidgets && window.AuraWidgets.clearClockTimer) {
        window.AuraWidgets.clearClockTimer();
      }
      if (window.AuraMusic) {
        window.AuraMusic.renderMusic(document.getElementById("music-player"), { widgets: { music: false } });
      }
      window.AuraWidgets.closeWeatherPopover();
      document.getElementById("floating-weather").classList.add("hidden");
      redirectToStandardNewTab();
      return;
    }

    document.getElementById("disabled-screen").classList.add("hidden");
    applyAppearance(config);
    const wallpaperPromise = window.AuraWallpapers.applyWallpaper(config);

    window.AuraWidgets.renderClock(document.getElementById("widget-clock"), config);

    const handleEngineChange = async (engine) => {
      config.search.engine = engine;
      const selEl = document.getElementById("select-search-engine");
      selEl.value = engine;
      if (window.AuraUI) window.AuraUI.syncEnhancedSelect(selEl);
      await persist();
      window.AuraWidgets.renderSearch(
        document.getElementById("widget-search"),
        config,
        handleEngineChange,
        openCommand
      );
    };
    window.AuraWidgets.renderSearch(
      document.getElementById("widget-search"),
      config,
      handleEngineChange,
      openCommand
    );

    renderTabsSection();
    syncControlsFromConfig();

    const weatherPromise = window.AuraWidgets.updateWeather(config, async (currentData) => {
      config.weather.cachedData = currentData;
      config.weather.cachedAt = Date.now();
      await persist();
    });

    const musicPromise = window.AuraMusic
      ? window.AuraMusic.renderMusic(document.getElementById("music-player"), config)
      : Promise.resolve();

    await wallpaperPromise;
    if (myRenderSeq !== renderAllSeq) return;
    await Promise.race([
      musicPromise,
      new Promise((resolve) => setTimeout(resolve, 450))
    ]);
    if (myRenderSeq !== renderAllSeq) return;
    if (config.appearance && config.appearance.glassStyle === "liquid" && window.AuraLiquidGlass) {
      window.AuraLiquidGlass.refreshTargets();
      await Promise.race([
        window.AuraLiquidGlass.whenReady(),
        new Promise((resolve) => setTimeout(resolve, 900))
      ]);
      if (myRenderSeq !== renderAllSeq) return;
      document.body.classList.add("lg-ready");
    } else {
      document.body.classList.add("lg-ready");
    }

    if (!gridsInitialized) {
      gridsInitialized = true;
      await renderAllWallpaperGrids();
    }

    await weatherPromise;
    await musicPromise;
    if (myRenderSeq !== renderAllSeq) return;

    if (
      !autoUpdateCheckedInSession &&
      config.updates &&
      config.updates.autoCheck !== false &&
      Date.now() - (config.updates.lastCheckedAt || 0) >= UPDATE_CHECK_INTERVAL_MS
    ) {
      autoUpdateCheckedInSession = true;
      checkForUpdates(false);
    }
  }

  function updateRangeProgress(el) {
    if (!el) return;
    const min = Number(el.min || 0);
    const max = Number(el.max || 100);
    const val = Number(el.value || 0);
    const pct = max > min ? Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100)) : 0;
    el.style.setProperty("--range-pct", `${pct.toFixed(1)}%`);
  }

  function syncControlsFromConfig() {
    document.getElementById("toggle-clock").checked = config.widgets.clock;
    document.getElementById("toggle-search").checked = config.widgets.search;
    document.getElementById("toggle-tabs").checked = config.widgets.tabs;
    document.getElementById("toggle-weather").checked = config.widgets.weather;
    document.getElementById("toggle-music").checked = config.widgets.music !== false;

    document.getElementById("select-greeting-mode").value = config.clock.greetingMode || "time";
    document.getElementById("input-user-name").value = config.clock.userName || "";
    document.getElementById("input-custom-greeting").value = config.clock.customGreeting || "";
    document.getElementById("toggle-hero-big-clock").checked = Boolean(config.clock.showBigClock);
    document.getElementById("toggle-24h").checked = config.clock.use24h;

    document.getElementById("select-search-engine").value = config.search.engine;
    document.getElementById("toggle-search-switcher").checked = config.search.showEngineSwitcher;

    document.getElementById("current-weather-city-label").textContent =
      `Текущий город: ${config.weather.city || "Москва"}`;

    document.getElementById("range-bg-blur").value = config.wallpaper.blur;
    document.getElementById("val-bg-blur").textContent = `${config.wallpaper.blur}px`;
    document.getElementById("range-bg-dim").value = config.wallpaper.dim;
    document.getElementById("val-bg-dim").textContent = `${config.wallpaper.dim}%`;
    document.getElementById("range-bg-grain").value = config.wallpaper.grain;
    document.getElementById("val-bg-grain").textContent = `${config.wallpaper.grain}%`;

    document.getElementById("range-glass-blur").value = config.appearance.glassBlur;
    document.getElementById("val-glass-blur").textContent = `${config.appearance.glassBlur}px`;
    document.getElementById("range-glass-opacity").value = config.appearance.glassOpacity;
    document.getElementById("val-glass-opacity").textContent = `${config.appearance.glassOpacity}%`;
    document.getElementById("range-radius").value = config.appearance.radius;
    document.getElementById("val-radius").textContent = `${config.appearance.radius}px`;

    const rangeIds = [
      "range-bg-blur",
      "range-bg-dim",
      "range-bg-grain",
      "range-glass-blur",
      "range-glass-opacity",
      "range-radius"
    ];
    rangeIds.forEach((id) => updateRangeProgress(document.getElementById(id)));

    document.getElementById("select-icon-style").value = config.appearance.monoIcons !== false ? "mono" : "color";
    document.getElementById("toggle-parallax").checked = config.appearance.parallax !== false;

    document.querySelectorAll("#font-style-control .seg3-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.font === (config.appearance.fontStyle || "editorial"));
    });
    document.querySelectorAll("#density-control .seg3-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.density === (config.appearance.density || "balanced"));
    });
    document.querySelectorAll("#glass-tone-control .seg3-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tone === config.appearance.tone);
    });
    document.querySelectorAll("#glass-style-control .seg3-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.glassStyle === (config.appearance.glassStyle === "liquid" ? "liquid" : "matte"));
    });
    document.querySelectorAll("#accent-swatches .swatch").forEach((sw) => {
      sw.style.background = sw.dataset.color;
      sw.classList.toggle("active", sw.dataset.color.toLowerCase() === (config.appearance.accent || "").toLowerCase());
    });
    if (window.AuraUI) {
      ["select-greeting-mode", "select-search-engine", "select-icon-style"].forEach((id) => {
        window.AuraUI.syncEnhancedSelect(document.getElementById(id));
      });
      syncVisibleDrawerIndicators();
    }
    renderUpdateUI();
  }

  function renderBuiltinWallpapersGrid() {
    const grid = document.getElementById("builtin-wallpapers-grid");
    grid.replaceChildren();

    window.AuraWallpapers.BUILTIN_WALLPAPERS.forEach((wp) => {
      const card = document.createElement("button");
      card.type = "button";
      const isActive = config.wallpaper.type === "builtin" && config.wallpaper.id === wp.id;
      card.className = `backdrop-thumb${isActive ? " active" : ""}`;
      if (wp.image) {
        card.style.backgroundImage = `url("${wp.image}")`;
      } else {
        card.style.background = wp.css;
      }

      if (isActive) {
        const check = document.createElement("span");
        check.className = "backdrop-check";
        check.textContent = "✓";
        card.appendChild(check);
      }

      const label = document.createElement("span");
      label.className = "backdrop-thumb-label";
      label.textContent = wp.name;

      card.appendChild(label);
      card.addEventListener("click", async () => {
        config.wallpaper.type = "builtin";
        config.wallpaper.id = wp.id;
        await persist();
        await window.AuraWallpapers.applyWallpaper(config);
        await renderAllWallpaperGrids();
      });

      grid.appendChild(card);
    });
  }

  function renderLiveWallpapersGrid() {
    const grid = document.getElementById("builtin-live-grid");
    if (!grid) return;
    grid.replaceChildren();

    (window.AuraWallpapers.LIVE_WALLPAPERS || []).forEach((wp) => {
      const card = document.createElement("button");
      card.type = "button";
      const isActive = config.wallpaper.type === "live" && config.wallpaper.id === wp.id;
      card.className = `backdrop-thumb backdrop-thumb-live${isActive ? " active" : ""}`;
      card.style.background = wp.previewCss;

      if (isActive) {
        const check = document.createElement("span");
        check.className = "backdrop-check";
        check.textContent = "✓";
        card.appendChild(check);
      } else {
        const dot = document.createElement("span");
        dot.className = "live-badge-dot";
        card.appendChild(dot);
      }

      const label = document.createElement("span");
      label.className = "backdrop-thumb-label";
      label.textContent = wp.name;

      card.appendChild(label);
      card.addEventListener("click", async () => {
        config.wallpaper.type = "live";
        config.wallpaper.id = wp.id;
        await persist();
        await window.AuraWallpapers.applyWallpaper(config);
        await renderAllWallpaperGrids();
      });

      grid.appendChild(card);
    });
  }

  async function renderAllWallpaperGrids() {
    renderBuiltinWallpapersGrid();
    renderLiveWallpapersGrid();
    await renderCustomWallpapersGrid();
  }

  async function makeThumbnailBlob(file) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const maxW = 280;
          const maxH = 160;
          const scale = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight, 1);
          const w = Math.max(1, Math.round(img.naturalWidth * scale));
          const h = Math.max(1, Math.round(img.naturalHeight * scale));
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);
          canvas.toBlob((blob) => {
            URL.revokeObjectURL(url);
            resolve(blob || null);
          }, "image/webp", 0.82);
        } catch {
          URL.revokeObjectURL(url);
          resolve(null);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      img.src = url;
    });
  }

  let customGridSeq = 0;

  async function renderCustomWallpapersGrid() {
    const mySeq = ++customGridSeq;
    const grid = document.getElementById("custom-wallpapers-grid");

    let items = [];
    try {
      items = await window.AuraStorage.listCustomWallpapers();
    } catch {
      items = [];
    }
    if (mySeq !== customGridSeq) return;

    while (customThumbUrls.length) {
      URL.revokeObjectURL(customThumbUrls.pop());
    }
    grid.replaceChildren();
    grid.classList.toggle("hidden", items.length === 0);
    if (!items.length) return;

    items.forEach((item) => {
      if (!item || !item.id) return;
      const hasBlob = item.blob instanceof Blob;
      const isVideo = item.kind === "video" || (hasBlob && item.blob.type && item.blob.type.startsWith("video/"));
      const previewBlob = item.thumbBlob instanceof Blob ? item.thumbBlob : (hasBlob ? item.blob : null);
      const thumbUrl = !isVideo && previewBlob ? URL.createObjectURL(previewBlob) : "";
      if (thumbUrl) customThumbUrls.push(thumbUrl);

      const wrap = document.createElement("div");
      wrap.className = "backdrop-thumb-wrap";

      const card = document.createElement("button");
      card.type = "button";
      const isActive = config.wallpaper.type === "custom" && config.wallpaper.id === item.id;
      card.className = `backdrop-thumb${isActive ? " active" : ""}`;
      if (isVideo || !thumbUrl) {
        card.style.background = "linear-gradient(145deg, #1b1917 0%, #2d2722 100%)";
      } else {
        card.style.backgroundImage = `url("${thumbUrl}")`;
      }

      if (isActive) {
        const check = document.createElement("span");
        check.className = "backdrop-check";
        check.textContent = "✓";
        card.appendChild(check);
      }

      const label = document.createElement("span");
      label.className = "backdrop-thumb-label";
      label.textContent = item.name || "Мои обои";

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "wallpaper-delete-btn";
      delBtn.textContent = "✕";
      delBtn.title = "Удалить обои";
      delBtn.setAttribute("aria-label", `Удалить обои ${item.name || ""}`.trim());
      delBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        try {
          await window.AuraStorage.deleteCustomWallpaper(item.id);
        } catch {
          showToast("Не удалось удалить обои");
          return;
        }
        if (config.wallpaper.type === "custom" && config.wallpaper.id === item.id) {
          config.wallpaper.type = "builtin";
          config.wallpaper.id = "travertine-courtyard";
          await persist();
          await window.AuraWallpapers.applyWallpaper(config);
        }
        renderBuiltinWallpapersGrid();
        renderLiveWallpapersGrid();
        await renderCustomWallpapersGrid();
      });

      card.addEventListener("click", async () => {
        config.wallpaper.type = "custom";
        config.wallpaper.id = item.id;
        await persist();
        await window.AuraWallpapers.applyWallpaper(config);
        await renderAllWallpaperGrids();
      });

      card.appendChild(label);
      wrap.append(card, delBtn);
      grid.appendChild(wrap);
    });
  }

  function syncVisibleDrawerIndicators() {
    if (!window.AuraUI) return;
    const drawer = document.getElementById("settings-drawer");
    if (!drawer || drawer.classList.contains("hidden")) return;
    window.AuraUI.syncSlidingIndicator(document.querySelector(".drawer-tabs"), ".drawer-tab.active");
    ["font-style-control", "density-control", "glass-tone-control", "glass-style-control"].forEach((id) => {
      window.AuraUI.syncSlidingIndicator(document.getElementById(id), ".seg3-btn.active");
    });
  }

  function openDrawer(tabName) {
    hideContextMenu();
    const backdrop = document.getElementById("backdrop");
    const drawer = document.getElementById("settings-drawer");
    if (window.AuraUI) {
      window.AuraUI.showEl(backdrop);
      window.AuraUI.showEl(drawer);
    } else {
      backdrop.classList.remove("hidden");
      drawer.classList.remove("hidden");
    }
    if (tabName) switchDrawerTab(tabName);
    requestAnimationFrame(() => syncVisibleDrawerIndicators());
    if (window.AuraLiquidGlass) window.AuraLiquidGlass.refreshTargets();
  }

  function closeDrawer() {
    const drawer = document.getElementById("settings-drawer");
    if (window.AuraUI) window.AuraUI.hideEl(drawer, 240);
    else drawer.classList.add("hidden");
    maybeHideBackdrop();
  }

  function isOverlayClosedOrClosing(el) {
    return !el || el.classList.contains("hidden") || el.classList.contains("is-closing");
  }

  function maybeHideBackdrop() {
    const drawerHidden = isOverlayClosedOrClosing(document.getElementById("settings-drawer"));
    const tabHidden = isOverlayClosedOrClosing(document.getElementById("tab-modal"));
    const cmdHidden = isOverlayClosedOrClosing(document.getElementById("cmd-palette"));
    if (drawerHidden && tabHidden && cmdHidden) {
      const backdrop = document.getElementById("backdrop");
      if (window.AuraUI) window.AuraUI.hideEl(backdrop, 220);
      else backdrop.classList.add("hidden");
    }
  }

  function switchDrawerTab(tabName) {
    document.querySelectorAll(".drawer-tab").forEach((t) => {
      const isActive = t.dataset.tab === tabName;
      t.classList.toggle("active", isActive);
      t.setAttribute("aria-selected", String(isActive));
      t.setAttribute("tabindex", isActive ? "0" : "-1");
    });
    document.querySelectorAll(".drawer-pane").forEach((p) => {
      p.classList.toggle("active", p.dataset.pane === tabName);
    });
    requestAnimationFrame(() => syncVisibleDrawerIndicators());
  }

  function setTabModalColor(hex) {
    const clean = hex || "#27272a";
    document.getElementById("tab-input-color").value = clean;
    document.getElementById("tab-color-dot").style.background = clean;
    document.getElementById("tab-color-hex").textContent = clean;
  }

  function openTabModal(tab) {
    hideContextMenu();
    const modal = document.getElementById("tab-modal");
    const backdrop = document.getElementById("backdrop");
    const titleEl = document.getElementById("tab-modal-title");
    const delBtn = document.getElementById("btn-delete-tab");

    document.getElementById("tab-edit-id").value = tab ? tab.id : "";
    document.getElementById("tab-input-url").value = tab ? tab.url : "";
    document.getElementById("tab-input-title").value = tab ? tab.title : "";
    document.getElementById("tab-input-badge").value = tab ? (tab.badge || "") : "";
    setTabModalColor(tab ? (tab.color || "#27272a") : "#27272a");
    document.getElementById("tab-input-use-favicon").checked = tab ? tab.useFavicon !== false : true;

    titleEl.textContent = tab ? "Редактировать вкладку" : "Новая вкладка";
    delBtn.classList.toggle("hidden", !tab);

    if (window.AuraUI) {
      window.AuraUI.showEl(backdrop);
      window.AuraUI.showEl(modal);
    } else {
      backdrop.classList.remove("hidden");
      modal.classList.remove("hidden");
    }
    if (window.AuraLiquidGlass) window.AuraLiquidGlass.refreshTargets();
    document.getElementById("tab-input-url").focus();
  }

  function closeTabModal() {
    if (window.AuraUI) {
      window.AuraUI.closeColorPicker();
      window.AuraUI.hideEl(document.getElementById("tab-modal"), 200);
    } else {
      document.getElementById("tab-modal").classList.add("hidden");
    }
    maybeHideBackdrop();
  }

  function bindEvents() {
    document.getElementById("btn-reenable-aura").addEventListener("click", async () => {
      config.enabled = true;
      await persist();
      await renderAll();
    });

    document.getElementById("corner-settings-btn").addEventListener("click", () => openDrawer("appearance"));
    document.getElementById("close-settings-btn").addEventListener("click", closeDrawer);
    document.getElementById("btn-done-drawer").addEventListener("click", closeDrawer);
    document.getElementById("corner-add-btn").addEventListener("click", () => openTabModal(null));

    document.getElementById("floating-weather").addEventListener("click", () => {
      window.AuraWidgets.openWeatherPopover(config, {
        onRefresh: async () => {
          await window.AuraWidgets.updateWeather(config, async (bundle) => {
            config.weather.cachedData = bundle;
            config.weather.cachedAt = Date.now();
            await persist();
          }, true);
        },
        onSelectCity: async (loc) => {
          config.weather.city = loc.name;
          config.weather.latitude = loc.latitude;
          config.weather.longitude = loc.longitude;
          config.weather.cachedAt = 0;
          config.weather.cachedData = null;
          await persist();
          await renderAll();
          showToast(`Погода: ${loc.name}`);
        }
      });
    });

    const editToggleBtn = document.getElementById("edit-tabs-toggle");
    editToggleBtn.addEventListener("click", () => {
      uiState.editingTabs = !uiState.editingTabs;
      document.body.classList.toggle("editing-tabs", uiState.editingTabs);
      editToggleBtn.classList.toggle("active", uiState.editingTabs);
      renderTabsSection();
    });

    document.getElementById("backdrop").addEventListener("click", () => {
      closeDrawer();
      closeTabModal();
      window.AuraCommand.closePalette();
    });

    let latestMouseX = 0;
    let latestMouseY = 0;
    let latestHoverCard = null;
    const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");

    document.addEventListener("mousemove", (e) => {
      if (!config || config.appearance.parallax === false) return;
      if (reducedMotion && reducedMotion.matches) return;
      latestMouseX = e.clientX;
      latestMouseY = e.clientY;
      latestHoverCard = e.target.closest(".tab-tile");
      if (parallaxRaf) return;
      parallaxRaf = requestAnimationFrame(() => {
        parallaxRaf = 0;
        const dx = (latestMouseX / window.innerWidth - 0.5) * -10;
        const dy = (latestMouseY / window.innerHeight - 0.5) * -10;
        document.documentElement.style.setProperty("--px", `${dx.toFixed(1)}px`);
        document.documentElement.style.setProperty("--py", `${dy.toFixed(1)}px`);
        if (latestHoverCard) {
          const rect = latestHoverCard.getBoundingClientRect();
          latestHoverCard.style.setProperty("--mx", `${latestMouseX - rect.left}px`);
          latestHoverCard.style.setProperty("--my", `${latestMouseY - rect.top}px`);
        }
      });
    });

    document.addEventListener("contextmenu", (e) => {
      if (e.target.closest("input, textarea, select, .settings-drawer, .modal, .cmd-palette")) return;
      e.preventDefault();
      showContextMenu(e.clientX, e.clientY, [
        { label: "Палитра команд", hint: "Ctrl+K", action: openCommand },
        { label: "Добавить карточку сайта", action: () => openTabModal(null) },
        {
          label: uiState.editingTabs ? "Завершить правку вкладок" : "Редактировать вкладки",
          action: () => editToggleBtn.click()
        },
        { divider: true },
        { label: "Фон и обои", action: () => openDrawer("appearance") },
        { label: "Модули и макет", action: () => openDrawer("modules") }
      ]);
    });

    document.addEventListener("click", (e) => {
      if (!e.target.closest("#context-menu")) hideContextMenu();
    });

    const drawerTabs = [...document.querySelectorAll(".drawer-tab")];
    drawerTabs.forEach((btn, idx) => {
      btn.addEventListener("click", () => switchDrawerTab(btn.dataset.tab));
      btn.addEventListener("keydown", (e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          const dir = e.key === "ArrowRight" ? 1 : -1;
          const next = drawerTabs[(idx + dir + drawerTabs.length) % drawerTabs.length];
          if (next) {
            switchDrawerTab(next.dataset.tab);
            next.focus();
          }
        }
      });
    });

    const widgetToggleMap = {
      "toggle-clock": "clock",
      "toggle-search": "search",
      "toggle-tabs": "tabs",
      "toggle-weather": "weather",
      "toggle-music": "music"
    };
    Object.entries(widgetToggleMap).forEach(([elId, key]) => {
      document.getElementById(elId).addEventListener("change", async (e) => {
        config.widgets[key] = e.target.checked;
        await persist();
        await renderAll();
      });
    });

    document.getElementById("select-greeting-mode").addEventListener("change", async (e) => {
      config.clock.greetingMode = e.target.value;
      await persist();
      window.AuraWidgets.renderClock(document.getElementById("widget-clock"), config);
    });
    document.getElementById("input-user-name").addEventListener("input", (e) => {
      config.clock.userName = e.target.value.slice(0, 80);
      window.AuraWidgets.renderClock(document.getElementById("widget-clock"), config);
      scheduleTextPersist();
    });
    document.getElementById("input-custom-greeting").addEventListener("input", (e) => {
      config.clock.customGreeting = e.target.value.slice(0, 120);
      config.clock.greetingMode = "custom";
      document.getElementById("select-greeting-mode").value = "custom";
      if (window.AuraUI) window.AuraUI.syncEnhancedSelect(document.getElementById("select-greeting-mode"));
      window.AuraWidgets.renderClock(document.getElementById("widget-clock"), config);
      scheduleTextPersist();
    });
    document.getElementById("toggle-hero-big-clock").addEventListener("change", async (e) => {
      config.clock.showBigClock = e.target.checked;
      await persist();
      window.AuraWidgets.renderClock(document.getElementById("widget-clock"), config);
    });
    document.getElementById("toggle-24h").addEventListener("change", async (e) => {
      config.clock.use24h = e.target.checked;
      await persist();
      window.AuraWidgets.renderClock(document.getElementById("widget-clock"), config);
    });

    document.getElementById("select-search-engine").addEventListener("change", async (e) => {
      config.search.engine = e.target.value;
      await persist();
      await renderAll();
    });
    document.getElementById("toggle-search-switcher").addEventListener("change", async (e) => {
      config.search.showEngineSwitcher = e.target.checked;
      await persist();
      await renderAll();
    });

    document.getElementById("select-icon-style").addEventListener("change", async (e) => {
      config.appearance.monoIcons = e.target.value === "mono";
      await persist();
      applyAppearance(config);
    });
    document.getElementById("toggle-parallax").addEventListener("change", async (e) => {
      config.appearance.parallax = e.target.checked;
      await persist();
      applyAppearance(config);
    });

    let settingsCitySeq = 0;
    let settingsCityAbort = null;

    async function searchCity() {
      const q = document.getElementById("input-weather-city").value.trim();
      if (!q) return;
      const mySeq = ++settingsCitySeq;
      if (settingsCityAbort) settingsCityAbort.abort();
      settingsCityAbort = new AbortController();
      const resultsEl = document.getElementById("weather-city-results");
      resultsEl.classList.remove("hidden");
      resultsEl.textContent = "Поиск города...";
      try {
        const res = await fetch(
          `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=5&language=ru&format=json`,
          { signal: settingsCityAbort.signal }
        );
        if (!res.ok) throw new Error("HTTP error");
        const data = await res.json();
        if (mySeq !== settingsCitySeq) return;
        resultsEl.replaceChildren();
        if (!data.results || !data.results.length) {
          resultsEl.textContent = "Город не найден.";
          return;
        }
        data.results.forEach((loc) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "city-option-btn";
          btn.textContent = [loc.name, loc.admin1, loc.country].filter(Boolean).join(", ");
          btn.addEventListener("click", async () => {
            config.weather.city = loc.name;
            config.weather.latitude = loc.latitude;
            config.weather.longitude = loc.longitude;
            config.weather.cachedAt = 0;
            config.weather.cachedData = null;
            resultsEl.classList.add("hidden");
            await persist();
            await renderAll();
            showToast(`Погода обновлена: ${loc.name}`);
          });
          resultsEl.appendChild(btn);
        });
      } catch (err) {
        if (err && err.name === "AbortError") return;
        if (mySeq === settingsCitySeq) resultsEl.textContent = "Ошибка поиска города.";
      }
    }

    document.getElementById("btn-find-city").addEventListener("click", searchCity);
    document.getElementById("input-weather-city").addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        searchCity();
      }
    });

    document.getElementById("input-wallpaper-file").addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const mime = (file.type || "").toLowerCase();
      const lowerName = (file.name || "").toLowerCase();
      const isAllowedVideo = ALLOWED_WP_VIDEO_TYPES.has(mime) || (!mime && /\.(mp4|webm)$/.test(lowerName));
      const isAllowedImage = ALLOWED_WP_IMAGE_TYPES.has(mime) || (!mime && /\.(jpe?g|png|webp|gif|avif)$/.test(lowerName));
      if (!isAllowedVideo && !isAllowedImage) {
        e.target.value = "";
        showToast("Поддерживаются только JPG, PNG, WebP, GIF, AVIF, MP4 и WebM");
        return;
      }
      const maxBytes = isAllowedVideo ? MAX_VIDEO_WP_BYTES : MAX_IMAGE_WP_BYTES;
      if (file.size > maxBytes) {
        e.target.value = "";
        showToast(isAllowedVideo ? "Видео не должно превышать 80 МБ" : "Изображение не должно превышать 25 МБ");
        return;
      }
      const id = `wp-${Date.now()}`;
      try {
        const thumbBlob = isAllowedVideo ? null : await makeThumbnailBlob(file);
        await window.AuraStorage.saveCustomWallpaper({
          id,
          kind: isAllowedVideo ? "video" : "image",
          name: (isAllowedVideo ? "▶ " : "") + file.name.replace(/\.[^/.]+$/, "").slice(0, 12),
          blob: file,
          thumbBlob
        });
        config.wallpaper.type = "custom";
        config.wallpaper.id = id;
        await persist();
        await window.AuraWallpapers.applyWallpaper(config);
        await renderAllWallpaperGrids();
        showToast(isAllowedVideo ? "Видео-обои загружены" : "Обои загружены");
      } catch {
        showToast("Не удалось сохранить обои");
      } finally {
        e.target.value = "";
      }
    });

    document.getElementById("btn-clear-custom-wallpapers").addEventListener("click", async () => {
      try {
        await window.AuraStorage.clearCustomWallpapers();
      } catch {
        showToast("Не удалось очистить обои");
        return;
      }
      if (config.wallpaper.type === "custom") {
        config.wallpaper.type = "builtin";
        config.wallpaper.id = "travertine-courtyard";
        await persist();
        await window.AuraWallpapers.applyWallpaper(config);
      }
      await renderAllWallpaperGrids();
      showToast("Свои обои удалены");
    });

    document.getElementById("btn-apply-wallpaper-url").addEventListener("click", async () => {
      const rawUrl = document.getElementById("input-wallpaper-url").value.trim();
      const url = window.AuraStorage.safeHttpUrl(rawUrl, "", { httpsOnly: true });
      if (!url) {
        showToast("Введите корректную ссылку https://");
        return;
      }
      config.wallpaper.type = "url";
      config.wallpaper.url = url;
      await persist();
      await window.AuraWallpapers.applyWallpaper(config);
      await renderAllWallpaperGrids();
      showToast("Фон по ссылке применён");
    });

    function bindSlider(id, valId, suffix, setter, onLive) {
      const el = document.getElementById(id);
      if (window.AuraUI && window.AuraUI.enhanceRangeSlider) {
        window.AuraUI.enhanceRangeSlider(el);
      }
      el.addEventListener("input", () => {
        const rounded = Math.round(Number(el.value));
        setter(rounded);
        document.getElementById(valId).textContent = `${rounded}${suffix}`;
        updateRangeProgress(el);
        onLive();
      });
      el.addEventListener("change", () => persist());
    }

    bindSlider("range-bg-blur", "val-bg-blur", "px",
      (v) => { config.wallpaper.blur = v; },
      () => document.documentElement.style.setProperty("--bg-blur", `${config.wallpaper.blur}px`)
    );
    bindSlider("range-bg-dim", "val-bg-dim", "%",
      (v) => { config.wallpaper.dim = v; },
      () => document.documentElement.style.setProperty("--bg-dim", (config.wallpaper.dim / 100).toFixed(2))
    );
    bindSlider("range-bg-grain", "val-bg-grain", "%",
      (v) => { config.wallpaper.grain = v; },
      () => document.documentElement.style.setProperty("--bg-grain", (config.wallpaper.grain / 100).toFixed(2))
    );

    bindSlider("range-glass-blur", "val-glass-blur", "px",
      (v) => { config.appearance.glassBlur = v; },
      () => applyAppearance(config)
    );
    bindSlider("range-glass-opacity", "val-glass-opacity", "%",
      (v) => { config.appearance.glassOpacity = v; },
      () => applyAppearance(config)
    );
    bindSlider("range-radius", "val-radius", "px",
      (v) => { config.appearance.radius = v; },
      () => applyAppearance(config)
    );

    document.querySelectorAll("#font-style-control .seg3-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        config.appearance.fontStyle = btn.dataset.font;
        await persist();
        applyAppearance(config);
        syncControlsFromConfig();
      });
    });

    document.querySelectorAll("#density-control .seg3-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        config.appearance.density = btn.dataset.density;
        await persist();
        applyAppearance(config);
        syncControlsFromConfig();
      });
    });

    document.querySelectorAll("#glass-tone-control .seg3-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        config.appearance.tone = btn.dataset.tone;
        await persist();
        applyAppearance(config);
        syncControlsFromConfig();
      });
    });

    document.querySelectorAll("#glass-style-control .seg3-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        config.appearance.glassStyle = btn.dataset.glassStyle === "liquid" ? "liquid" : "matte";
        await persist();
        applyAppearance(config);
        syncControlsFromConfig();
      });
    });

    document.querySelectorAll("#accent-swatches .swatch").forEach((sw) => {
      sw.addEventListener("click", async () => {
        config.appearance.accent = sw.dataset.color;
        await persist();
        applyAppearance(config);
        syncControlsFromConfig();
      });
    });

    const accentCustomBtn = document.getElementById("accent-custom-trigger");
    accentCustomBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      window.AuraUI.openColorPicker({
        anchorEl: accentCustomBtn,
        initialColor: config.appearance.accent || "#d8c0a8",
        onInput: (hex) => {
          config.appearance.accent = hex;
          applyAppearance(config);
          syncControlsFromConfig();
        },
        onChange: () => persist()
      });
    });

    const tabColorBtn = document.getElementById("tab-color-trigger");
    tabColorBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      window.AuraUI.openColorPicker({
        anchorEl: tabColorBtn,
        initialColor: document.getElementById("tab-input-color").value || "#27272a",
        onInput: (hex) => setTabModalColor(hex),
        onChange: (hex) => setTabModalColor(hex)
      });
    });

    document.getElementById("btn-export-config").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(config, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "aura-studio-settings.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast("Настройки экспортированы");
    });

    document.getElementById("input-import-config").addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        if (file.size > MAX_IMPORT_JSON_BYTES) {
          throw new Error("Config file too large");
        }
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!window.AuraStorage.isPlainObject(parsed)) {
          throw new Error("Invalid config root");
        }
        config = window.AuraStorage.deepMerge(window.AuraStorage.DEFAULT_CONFIG, parsed);
        config.weather.cachedAt = 0;
        config.weather.cachedData = null;
        config.updates.lastCheckedAt = 0;
        config.updates.latestVersion = "";
        config.updates.releaseUrl = "";
        config.updates.dismissedVersion = "";
        await persist();
        await renderAll();
        await renderAllWallpaperGrids();
        showToast("Настройки импортированы");
      } catch {
        showToast("Некорректный JSON-файл");
      }
      e.target.value = "";
    });

    document.getElementById("btn-reset-config").addEventListener("click", async () => {
      config = structuredClone(window.AuraStorage.DEFAULT_CONFIG);
      await persist();
      await renderAll();
      await renderAllWallpaperGrids();
      showToast("Настройки сброшены");
    });

    document.getElementById("toggle-auto-updates").addEventListener("change", async (e) => {
      config.updates.autoCheck = e.target.checked;
      await persist();
      renderUpdateUI();
      if (e.target.checked) checkForUpdates(false);
    });

    document.getElementById("btn-check-updates").addEventListener("click", () => {
      checkForUpdates(true);
    });

    document.getElementById("btn-open-release").addEventListener("click", () => {
      const targetUrl =
        window.AuraStorage.sanitizeGithubReleaseUrl(config.updates && config.updates.releaseUrl) ||
        GITHUB_RELEASES_PAGE;
      window.open(targetUrl, "_blank", "noopener");
    });

    document.getElementById("btn-copy-update-path").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText('cmd /c "%LOCALAPPDATA%\\AuraStudio\\update.bat"');
        showToast("Команда скопирована — вставьте в Win+R");
      } catch {
        showToast("Не удалось скопировать");
      }
    });

    const reloadExtBtn = document.getElementById("btn-reload-extension");
    if (reloadExtBtn) {
      reloadExtBtn.addEventListener("click", () => {
        if (typeof chrome !== "undefined" && chrome.runtime && typeof chrome.runtime.reload === "function") {
          chrome.runtime.reload();
        } else {
          showToast("Перезагрузка доступна внутри расширения Chrome");
        }
      });
    }

    document.getElementById("btn-banner-update").addEventListener("click", () => {
      openDrawer("settings");
    });

    document.getElementById("btn-banner-dismiss").addEventListener("click", async () => {
      if (config.updates && config.updates.latestVersion) {
        config.updates.dismissedVersion = config.updates.latestVersion;
        await persist();
      }
      renderUpdateUI();
    });

    document.getElementById("close-tab-modal").addEventListener("click", closeTabModal);
    document.getElementById("btn-cancel-tab").addEventListener("click", closeTabModal);

    document.getElementById("tab-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = document.getElementById("tab-edit-id").value;
      const url = window.AuraWidgets.normalizeUrl(document.getElementById("tab-input-url").value);
      const title = document.getElementById("tab-input-title").value.trim().slice(0, 60) || "Сайт";
      const badge = document.getElementById("tab-input-badge").value.trim().slice(0, 4);
      const color = window.AuraStorage.sanitizeHexColor(document.getElementById("tab-input-color").value, "#27272a");
      const useFavicon = document.getElementById("tab-input-use-favicon").checked;

      if (id) {
        const idx = config.tabs.findIndex((t) => t.id === id);
        if (idx !== -1) {
          config.tabs[idx] = { ...config.tabs[idx], url, title, badge, color, useFavicon };
        }
      } else {
        config.tabs.push({
          id: `tab-${Date.now()}`,
          url,
          title,
          badge,
          color,
          useFavicon
        });
      }

      await persist();
      closeTabModal();
      renderTabsSection();
      showToast(id ? "Вкладка обновлена" : "Вкладка добавлена");
    });

    document.getElementById("btn-delete-tab").addEventListener("click", async () => {
      const id = document.getElementById("tab-edit-id").value;
      if (!id) return;
      config.tabs = config.tabs.filter((t) => t.id !== id);
      await persist();
      closeTabModal();
      renderTabsSection();
      showToast("Вкладка удалена");
    });

    document.addEventListener("keydown", (e) => {
      const activeTag = document.activeElement && document.activeElement.tagName;
      const typing = activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT";

      if ((e.ctrlKey || e.metaKey) && e.code === "KeyK") {
        e.preventDefault();
        if (window.AuraCommand.isOpen()) {
          window.AuraCommand.closePalette();
        } else {
          openCommand();
        }
        return;
      }

      if (e.key === "/" && !typing && !window.AuraCommand.isOpen()) {
        const searchInput = document.getElementById("main-search-input");
        if (searchInput) {
          e.preventDefault();
          searchInput.focus();
        }
      } else if (e.key === "Escape") {
        if (window.AuraUI) {
          const closedPicker = window.AuraUI.closeColorPicker();
          const closedSelect = window.AuraUI.closeSelectMenu();
          if (closedPicker || closedSelect) return;
        }
        const ctxMenu = document.getElementById("context-menu");
        if (ctxMenu && !ctxMenu.classList.contains("hidden") && !ctxMenu.classList.contains("is-closing")) {
          hideContextMenu();
          return;
        }
        if (window.AuraWidgets.isWeatherPopoverOpen()) {
          window.AuraWidgets.closeWeatherPopover();
          return;
        }
        if (window.AuraMusic) {
          const closedLauncher = window.AuraMusic.closeLauncherPopover();
          const collapsedIsland = window.AuraMusic.collapseIsland();
          if (closedLauncher || collapsedIsland) return;
        }
        closeDrawer();
        closeTabModal();
        window.AuraCommand.closePalette();
      }
    });

    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener(async (changes, area) => {
        if (area === "local" && changes[window.AuraStorage.STORAGE_KEY]) {
          const incoming = changes[window.AuraStorage.STORAGE_KEY].newValue;
          if (incoming) {
            const incomingJson = JSON.stringify(incoming);
            const matchIdx = recentSavedJsons.indexOf(incomingJson);
            if (matchIdx !== -1) {
              recentSavedJsons.splice(matchIdx, 1);
              return;
            }
          }
          config = await window.AuraStorage.loadConfig();
          await renderAll();
          if (gridsInitialized) await renderAllWallpaperGrids();
        }
      });
    }
  }

  async function init() {
    config = await window.AuraStorage.loadConfig();
    if (window.AuraUI) {
      ["select-greeting-mode", "select-search-engine", "select-icon-style"].forEach((id) => {
        window.AuraUI.enhanceSelect(document.getElementById(id));
      });
    }
    bindEvents();

    const openSettingsFromHash = window.location.hash === "#settings";
    const openUpdatesFromHash = window.location.hash === "#updates";
    if ((openSettingsFromHash || openUpdatesFromHash) && config.enabled === false) {
      config.enabled = true;
      await persist();
    } else if (config.enabled === false) {
      document.body.classList.add("aura-disabled");
      redirectToStandardNewTab();
      return;
    }

    await renderAll();
    if (openSettingsFromHash || openUpdatesFromHash) {
      openDrawer(openUpdatesFromHash ? "settings" : "appearance");
      history.replaceState(null, "", "newtab.html");
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
