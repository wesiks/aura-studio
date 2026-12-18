(function () {
  const STORAGE_KEY = "aura_studio_config_v3";

  const DEFAULT_CONFIG = {
    enabled: true,
    widgets: {
      clock: true,
      search: true,
      tabs: true,
      weather: true,
      music: true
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
      glassStyle: "matte",
      monoIcons: true,
      parallax: true,
      accent: "#d8c0a8",
      glassBlur: 22,
      glassOpacity: 46,
      radius: 14
    },
    updates: {
      autoCheck: true,
      lastCheckedAt: 0,
      latestVersion: "",
      releaseUrl: "",
      dismissedVersion: ""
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

  function safeHttpUrl(rawUrl, fallback, options) {
    const httpsOnly = Boolean(options && options.httpsOnly);
    const trimmed = typeof rawUrl === "string" ? rawUrl.trim().replace(/^\/+/, "") : "";
    if (!trimmed) return fallback !== undefined ? fallback : "https://example.com";
    if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
      return fallback !== undefined ? fallback : "https://example.com";
    }
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    try {
      const parsed = new URL(candidate);
      if (httpsOnly) {
        return parsed.protocol === "https:" ? parsed.href : (fallback !== undefined ? fallback : "https://example.com");
      }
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

  function sanitizeSemver(val) {
    const str = typeof val === "string" ? val.trim() : "";
    const match = str.match(/^v?(\d+)\.(\d+)\.(\d+)$/);
    return match ? `${Number(match[1])}.${Number(match[2])}.${Number(match[3])}` : "";
  }

  function compareSemver(a, b) {
    const sa = sanitizeSemver(a);
    const sb = sanitizeSemver(b);
    if (!sa || !sb) return 0;
    const pa = sa.split(".").map(Number);
    const pb = sb.split(".").map(Number);
    for (let i = 0; i < 3; i++) {
      if (pa[i] > pb[i]) return 1;
      if (pa[i] < pb[i]) return -1;
    }
    return 0;
  }

  function sanitizeGithubReleaseUrl(rawUrl) {
    const safe = safeHttpUrl(rawUrl, "", { httpsOnly: true });
    return safe.startsWith("https://github.com/wesiks/aura-studio/") ? safe : "";
  }

  const ALLOWED_ENGINES = new Set(["google", "yandex", "duckduckgo", "bing", "youtube"]);
  const ALLOWED_GREETINGS = new Set(["time", "welcome", "custom", "hidden"]);
  const ALLOWED_FONTS = new Set(["editorial", "modern", "classic"]);
  const ALLOWED_DENSITIES = new Set(["compact", "balanced", "expanded"]);
  const ALLOWED_TONES = new Set(["dark", "light"]);
  const ALLOWED_GLASS_STYLES = new Set(["matte", "liquid"]);
  const ALLOWED_WP_TYPES = new Set(["builtin", "live", "custom", "url"]);

  function sanitizeWeatherCache(raw) {
    if (!isPlainObject(raw) || !isPlainObject(raw.current)) return null;
    const cur = raw.current;
    const cleanCurrent = {
      temperature_2m: typeof cur.temperature_2m === "number" && Number.isFinite(cur.temperature_2m) ? cur.temperature_2m : null,
      relative_humidity_2m: typeof cur.relative_humidity_2m === "number" && Number.isFinite(cur.relative_humidity_2m) ? cur.relative_humidity_2m : null,
      apparent_temperature: typeof cur.apparent_temperature === "number" && Number.isFinite(cur.apparent_temperature) ? cur.apparent_temperature : null,
      weather_code: typeof cur.weather_code === "number" && Number.isFinite(cur.weather_code) ? cur.weather_code : 0,
      wind_speed_10m: typeof cur.wind_speed_10m === "number" && Number.isFinite(cur.wind_speed_10m) ? cur.wind_speed_10m : null
    };

    let cleanHourly = null;
    if (
      isPlainObject(raw.hourly) &&
      Array.isArray(raw.hourly.time) &&
      Array.isArray(raw.hourly.temperature_2m) &&
      Array.isArray(raw.hourly.weather_code)
    ) {
      const len = Math.min(raw.hourly.time.length, raw.hourly.temperature_2m.length, raw.hourly.weather_code.length, 240);
      cleanHourly = {
        time: raw.hourly.time.slice(0, len).map((t) => (typeof t === "string" ? t.slice(0, 32) : "")),
        temperature_2m: raw.hourly.temperature_2m.slice(0, len).map((v) => (typeof v === "number" && Number.isFinite(v) ? v : null)),
        weather_code: raw.hourly.weather_code.slice(0, len).map((v) => (typeof v === "number" && Number.isFinite(v) ? v : 0))
      };
    }

    let cleanDaily = null;
    if (
      isPlainObject(raw.daily) &&
      Array.isArray(raw.daily.time) &&
      Array.isArray(raw.daily.temperature_2m_max) &&
      Array.isArray(raw.daily.temperature_2m_min) &&
      Array.isArray(raw.daily.weather_code)
    ) {
      const len = Math.min(
        raw.daily.time.length,
        raw.daily.temperature_2m_max.length,
        raw.daily.temperature_2m_min.length,
        raw.daily.weather_code.length,
        14
      );
      cleanDaily = {
        time: raw.daily.time.slice(0, len).map((t) => (typeof t === "string" ? t.slice(0, 32) : "")),
        temperature_2m_max: raw.daily.temperature_2m_max.slice(0, len).map((v) => (typeof v === "number" && Number.isFinite(v) ? v : null)),
        temperature_2m_min: raw.daily.temperature_2m_min.slice(0, len).map((v) => (typeof v === "number" && Number.isFinite(v) ? v : null)),
        weather_code: raw.daily.weather_code.slice(0, len).map((v) => (typeof v === "number" && Number.isFinite(v) ? v : 0))
      };
    }

    return {
      current: cleanCurrent,
      hourly: cleanHourly,
      daily: cleanDaily,
      utc_offset_seconds: typeof raw.utc_offset_seconds === "number" && Number.isFinite(raw.utc_offset_seconds)
        ? clampNum(raw.utc_offset_seconds, -50400, 50400, 0)
        : 0
    };
  }

  function deepMerge(target, source) {
    if (!isPlainObject(source)) return structuredClone(target);
    const out = structuredClone(target);
    for (const key of Object.keys(source)) {
      if (FORBIDDEN_KEYS.has(key) || !Object.hasOwn(target, key)) continue;
      const val = source[key];
      const defVal = target[key];
      if (key === "tabs") {
        out.tabs = sanitizeTabs(val);
      } else if (key === "cachedData") {
        out.cachedData = sanitizeWeatherCache(val);
      } else if (isPlainObject(defVal)) {
        out[key] = isPlainObject(val) ? deepMerge(defVal, val) : structuredClone(defVal);
      } else if (typeof defVal === "boolean") {
        if (typeof val === "boolean") out[key] = val;
      } else if (typeof defVal === "number") {
        if (typeof val === "number" && Number.isFinite(val)) out[key] = val;
      } else if (typeof defVal === "string") {
        if (typeof val === "string") out[key] = val.slice(0, 256);
      } else if (defVal === null) {
        if (val === null || isPlainObject(val)) out[key] = val ? structuredClone(val) : null;
      }
    }
    if (isPlainObject(out.clock)) {
      if (!ALLOWED_GREETINGS.has(out.clock.greetingMode)) out.clock.greetingMode = DEFAULT_CONFIG.clock.greetingMode;
      out.clock.userName = out.clock.userName.slice(0, 80);
      out.clock.customGreeting = out.clock.customGreeting.slice(0, 120);
    }
    if (isPlainObject(out.search)) {
      if (!ALLOWED_ENGINES.has(out.search.engine)) out.search.engine = DEFAULT_CONFIG.search.engine;
    }
    if (isPlainObject(out.appearance)) {
      if (!ALLOWED_FONTS.has(out.appearance.fontStyle)) out.appearance.fontStyle = DEFAULT_CONFIG.appearance.fontStyle;
      if (!ALLOWED_DENSITIES.has(out.appearance.density)) out.appearance.density = DEFAULT_CONFIG.appearance.density;
      if (!ALLOWED_TONES.has(out.appearance.tone)) out.appearance.tone = DEFAULT_CONFIG.appearance.tone;
      if (!ALLOWED_GLASS_STYLES.has(out.appearance.glassStyle)) out.appearance.glassStyle = DEFAULT_CONFIG.appearance.glassStyle;
      out.appearance.accent = sanitizeHexColor(out.appearance.accent, DEFAULT_CONFIG.appearance.accent);
      out.appearance.glassBlur = clampNum(out.appearance.glassBlur, 0, 36, DEFAULT_CONFIG.appearance.glassBlur);
      out.appearance.glassOpacity = clampNum(out.appearance.glassOpacity, 8, 80, DEFAULT_CONFIG.appearance.glassOpacity);
      out.appearance.radius = clampNum(out.appearance.radius, 4, 28, DEFAULT_CONFIG.appearance.radius);
    }
    if (isPlainObject(out.wallpaper)) {
      if (!ALLOWED_WP_TYPES.has(out.wallpaper.type)) out.wallpaper.type = DEFAULT_CONFIG.wallpaper.type;
      out.wallpaper.blur = clampNum(out.wallpaper.blur, 0, 40, DEFAULT_CONFIG.wallpaper.blur);
      out.wallpaper.dim = clampNum(out.wallpaper.dim, 0, 80, DEFAULT_CONFIG.wallpaper.dim);
      out.wallpaper.grain = clampNum(out.wallpaper.grain, 0, 45, DEFAULT_CONFIG.wallpaper.grain);
      out.wallpaper.url = out.wallpaper.url ? safeHttpUrl(out.wallpaper.url, "", { httpsOnly: true }) : "";
    }
    if (isPlainObject(out.weather)) {
      out.weather.city = out.weather.city.slice(0, 100);
      out.weather.latitude = clampNum(out.weather.latitude, -90, 90, DEFAULT_CONFIG.weather.latitude);
      out.weather.longitude = clampNum(out.weather.longitude, -180, 180, DEFAULT_CONFIG.weather.longitude);
      out.weather.cachedAt = clampNum(out.weather.cachedAt, 0, Number.MAX_SAFE_INTEGER, 0);
    }
    if (isPlainObject(out.updates)) {
      out.updates.autoCheck = out.updates.autoCheck !== false;
      out.updates.lastCheckedAt = clampNum(out.updates.lastCheckedAt, 0, Number.MAX_SAFE_INTEGER, 0);
      out.updates.latestVersion = sanitizeSemver(out.updates.latestVersion);
      out.updates.dismissedVersion = sanitizeSemver(out.updates.dismissedVersion);
      out.updates.releaseUrl = sanitizeGithubReleaseUrl(out.updates.releaseUrl);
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
  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => { dbPromise = null; };
        db.onversionchange = () => {
          dbPromise = null;
          db.close();
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        reject(req.error);
      };
      req.onblocked = () => {
        dbPromise = null;
      };
    });
    return dbPromise;
  }

  async function listCustomWallpapers() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
    });
  }

  async function saveCustomWallpaper(item) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
    });
  }

  async function getCustomWallpaper(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
    });
  }

  async function deleteCustomWallpaper(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
    });
  }

  async function clearCustomWallpapers() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
    });
  }

  window.AuraStorage = {
    STORAGE_KEY,
    DEFAULT_CONFIG,
    isPlainObject,
    safeHttpUrl,
    sanitizeHexColor,
    sanitizeSemver,
    compareSemver,
    sanitizeGithubReleaseUrl,
    sanitizeWeatherCache,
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
