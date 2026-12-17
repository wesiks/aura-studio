(function () {
  let config = null;

  function applyPopupTheme(cfg) {
    const app = (cfg && cfg.appearance) || {};
    document.body.classList.toggle("theme-light", app.tone === "light");
    document.body.classList.toggle("theme-dark", app.tone !== "light");
    const accent = window.AuraStorage.sanitizeHexColor(app.accent, "#d8c0a8");
    const clean = accent.replace("#", "");
    const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
    const num = parseInt(full, 16);
    if (!Number.isNaN(num)) {
      document.documentElement.style.setProperty("--accent", accent);
      document.documentElement.style.setProperty(
        "--accent-rgb",
        `${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}`
      );
    }
  }

  function renderPowerState(isOn) {
    const pill = document.getElementById("power-toggle-btn");
    const pillText = document.getElementById("power-pill-text");
    const dot = document.getElementById("status-dot");
    const title = document.getElementById("status-title");
    const sub = document.getElementById("status-sub");

    pill.classList.toggle("is-on", isOn);
    pill.classList.toggle("is-off", !isOn);
    pill.setAttribute("aria-checked", String(isOn));
    pillText.textContent = isOn ? "Вкл" : "Выкл";

    dot.classList.toggle("is-on", isOn);
    title.textContent = isOn ? "Включено" : "Выключено";
    sub.textContent = isOn ? "Aura Studio активна" : "Стандартная страница браузера";
  }

  function syncActiveTab(isOn) {
    if (typeof chrome === "undefined" || !chrome.tabs || !chrome.runtime) return;
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs && tabs[0];
      if (!tab || !tab.id || !tab.url) return;
      const extNewtab = chrome.runtime.getURL("newtab.html");
      if (!isOn && (tab.url.startsWith(extNewtab) || tab.url.startsWith("chrome://newtab"))) {
        chrome.tabs.update(tab.id, { url: "chrome://new-tab-page" }, () => {
          if (chrome.runtime.lastError) {
            chrome.tabs.update(tab.id, { url: extNewtab }, () => {
              void chrome.runtime.lastError;
            });
          }
        });
      } else if (isOn && tab.url.startsWith("chrome://new-tab-page")) {
        chrome.tabs.update(tab.id, { url: "chrome://newtab" }, () => {
          void chrome.runtime.lastError;
        });
      }
    });
  }

  function renderUpdateNotice(cfg) {
    const btn = document.getElementById("popup-update-btn");
    if (!btn) return;
    const currentVersion =
      typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.getManifest
        ? (chrome.runtime.getManifest().version || "1.4.0")
        : "1.4.0";
    const latest = cfg.updates && cfg.updates.latestVersion ? cfg.updates.latestVersion : "";
    if (latest && window.AuraStorage.compareSemver(latest, currentVersion) > 0) {
      btn.textContent = `Доступна v${latest} · Обновить`;
      btn.classList.remove("hidden");
    } else {
      btn.classList.add("hidden");
    }
  }

  async function init() {
    config = await window.AuraStorage.loadConfig();
    applyPopupTheme(config);
    renderPowerState(config.enabled !== false);
    renderUpdateNotice(config);

    document.getElementById("power-toggle-btn").addEventListener("click", async () => {
      config.enabled = config.enabled === false;
      renderPowerState(config.enabled);
      await window.AuraStorage.saveConfig(config);
      syncActiveTab(config.enabled);
    });

    document.getElementById("open-settings-page-btn").addEventListener("click", () => {
      if (typeof chrome !== "undefined" && chrome.tabs && chrome.runtime) {
        chrome.tabs.create({ url: chrome.runtime.getURL("newtab.html#settings") });
      }
    });

    const updateBtn = document.getElementById("popup-update-btn");
    if (updateBtn) {
      updateBtn.addEventListener("click", () => {
        if (typeof chrome !== "undefined" && chrome.tabs && chrome.runtime) {
          chrome.tabs.create({ url: chrome.runtime.getURL("newtab.html#updates") });
        }
      });
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
