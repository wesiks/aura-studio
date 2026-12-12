(function () {
  const STORAGE_KEY = "aura_studio_config_v3";

  const DEFAULT_CONFIG = {
    enabled: true,
    widgets: {
      clock: true,
      search: true,
      tabs: true,
      weather: true
    },
    clock: {
      userName: "",
      greetingMode: "time",
      customGreeting: "",
      showBigClock: false,
      use24h: true
    },
    search: {
      engine: "google",
      showEngineSwitcher: true
    },
    weather: {
      city: "Москва",
      latitude: 55.7558,
      longitude: 37.6173,
      cachedAt: 0,
      cachedData: null
    },
    wallpaper: {
      type: "builtin",
      id: "travertine-courtyard",
      url: "",
      blur: 0,
      dim: 18,
      grain: 12
    },
    appearance: {
      fontStyle: "editorial",
      density: "balanced",
      tone: "dark",
      monoIcons: true,
      parallax: true,
      accent: "#d8c0a8",
      glassBlur: 22,
      glassOpacity: 46,
      radius: 14
    },
    tabs: [
      { id: "tab-1", title: "Google", url: "https://www.google.com", badge: "", color: "#3b82f6", useFavicon: true },
      { id: "tab-2", title: "GitHub", url: "https://github.com", badge: "", color: "#27272a", useFavicon: true },
      { id: "tab-3", title: "YouTube", url: "https://www.youtube.com", badge: "", color: "#dc2626", useFavicon: true },
      { id: "tab-4", title: "Gemini", url: "https://gemini.google.com", badge: "", color: "#4f46e5", useFavicon: true },
      { id: "tab-5", title: "Figma", url: "https://www.figma.com", badge: "", color: "#18181b", useFavicon: true },
      { id: "tab-6", title: "Wikipedia", url: "https://ru.wikipedia.org", badge: "", color: "#3f3f46", useFavicon: true },
      { id: "tab-7", title: "Notion", url: "https://www.notion.so", badge: "", color: "#1c1917", useFavicon: true }
    ]
  };

  const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

  function sanitizeHexColor(val, fallback) {
    const str = typeof val === "string" ? val.trim() : "";
    return /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(str) ? str : fallback;
  }

  function safeHttpUrl(rawUrl, fallback) {
    const trimmed = typeof rawUrl === "string" ? rawUrl.trim().replace(/^\/+/, "") : "";
    if (!trimmed) return fallback !== undefined ? fallback : "https://example.com";
    if (/^(javascript|data|vbscript|file|blob|chrome|chrome-extension|about):/i.test(trimmed)) {
      return fallback !== undefined ? fallback : "https://example.com";
    }
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.href;
      }
    } catch {
    }
    return fallback !== undefined ? fallback : "https://example.com";
  }

  function sanitizeTabs(tabs) {
    if (!Array.isArray(tabs)) return structuredClone(DEFAULT_CONFIG.tabs);
    return tabs
      .filter((t) => t && typeof t === "object")
      .slice(0, 120)
      .map((t, i) => ({
        id: typeof t.id === "string" && t.id ? t.id.slice(0, 48) : `tab-${Date.now()}-${i}`,
        title: typeof t.title === "string" && t.title.trim() ? t.title.trim().slice(0, 60) : "Сайт",
        url: safeHttpUrl(t.url, "https://example.com"),
        badge: typeof t.badge === "string" ? t.badge.trim().slice(0, 4) : "",
        color: sanitizeHexColor(t.color, "#27272a"),
        useFavicon: t.useFavicon !== false
      }));
  }

  function isPlainObject(v) {
    return Boolean(v) && typeof v === "object" && !Array.isArray(v);
  }

  function clampNum(val, min, max, fallback) {
    return typeof val === "number" && Number.isFinite(val) ? Math.max(min, Math.min(max, val)) : fallback;
  }

  function deepMerge(target, source) {
    if (!isPlainObject(source)) return structuredClone(target);
    const out = { ...target };
    for (const key of Object.keys(source)) {
      if (FORBIDDEN_KEYS.has(key) || !Object.hasOwn(target, key)) continue;
      const val = source[key];
      const defVal = target[key];
      if (key === "tabs") {
        out.tabs = sanitizeTabs(val);
      } else if (isPlainObject(defVal)) {
        out[key] = isPlainObject(val) ? deepMerge(defVal, val) : structuredClone(defVal);
      } else if (typeof defVal === "boolean") {
        if (typeof val === "boolean") out[key] = val;
      } else if (typeof defVal === "number") {
        if (typeof val === "number" && Number.isFinite(val)) out[key] = val;
      } else if (typeof defVal === "string") {
        if (typeof val === "string") out[key] = val;
      } else if (defVal === null) {
        if (val === null || isPlainObject(val)) out[key] = val ? structuredClone(val) : null;
      }
    }
    if (isPlainObject(out.appearance)) {
      out.appearance.accent = sanitizeHexColor(out.appearance.accent, DEFAULT_CONFIG.appearance.accent);
      out.appearance.glassBlur = clampNum(out.appearance.glassBlur, 0, 36, DEFAULT_CONFIG.appearance.glassBlur);
      out.appearance.glassOpacity = clampNum(out.appearance.glassOpacity, 8, 80, DEFAULT_CONFIG.appearance.glassOpacity);
      out.appearance.radius = clampNum(out.appearance.radius, 4, 28, DEFAULT_CONFIG.appearance.radius);
    }
    if (isPlainObject(out.wallpaper)) {
      out.wallpaper.blur = clampNum(out.wallpaper.blur, 0, 40, DEFAULT_CONFIG.wallpaper.blur);
      out.wallpaper.dim = clampNum(out.wallpaper.dim, 0, 80, DEFAULT_CONFIG.wallpaper.dim);
      out.wallpaper.grain = clampNum(out.wallpaper.grain, 0, 45, DEFAULT_CONFIG.wallpaper.grain);
      out.wallpaper.url = out.wallpaper.url ? safeHttpUrl(out.wallpaper.url, "") : "";
    }
    if (isPlainObject(out.weather)) {
      out.weather.latitude = clampNum(out.weather.latitude, -90, 90, DEFAULT_CONFIG.weather.latitude);
      out.weather.longitude = clampNum(out.weather.longitude, -180, 180, DEFAULT_CONFIG.weather.longitude);
    }
    return out;
  }

  function hasChromeStorage() {
    return typeof chrome !== "undefined" && chrome.storage && chrome.storage.local;
  }

  async function loadConfig() {
    if (hasChromeStorage()) {
      return new Promise((resolve) => {
        chrome.storage.local.get([STORAGE_KEY], (res) => {
          const raw = res && res[STORAGE_KEY];
          resolve(raw ? deepMerge(DEFAULT_CONFIG, raw) : structuredClone(DEFAULT_CONFIG));
        });
      });
    }
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? deepMerge(DEFAULT_CONFIG, JSON.parse(raw)) : structuredClone(DEFAULT_CONFIG);
    } catch {
      return structuredClone(DEFAULT_CONFIG);
    }
  }

  async function saveConfig(config) {
    if (hasChromeStorage()) {
      return new Promise((resolve) => {
        chrome.storage.local.set({ [STORAGE_KEY]: config }, () => resolve());
      });
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
    }
  }

  const DB_NAME = "aura_wallpapers_db";
  const STORE_NAME = "custom_wallpapers";

  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function listCustomWallpapers() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveCustomWallpaper(item) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function getCustomWallpaper(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function deleteCustomWallpaper(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function clearCustomWallpapers() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  window.AuraStorage = {
    STORAGE_KEY,
    DEFAULT_CONFIG,
    safeHttpUrl,
    sanitizeHexColor,
    deepMerge,
    loadConfig,
    saveConfig,
    listCustomWallpapers,
    saveCustomWallpaper,
    getCustomWallpaper,
    deleteCustomWallpaper,
    clearCustomWallpapers
  };
})();
