(function () {
  const DEDICATED_MUSIC_HOSTS = {
    "music.youtube.com": "YouTube Music",
    "open.spotify.com": "Spotify",
    "music.yandex.ru": "Яндекс Музыка",
    "music.yandex.com": "Яндекс Музыка",
    "soundcloud.com": "SoundCloud",
    "music.apple.com": "Apple Music",
    "www.deezer.com": "Deezer"
  };

  const GENERAL_MEDIA_HOSTS = {
    "www.youtube.com": "YouTube",
    "vk.com": "VK",
    "vk.ru": "VK"
  };

  const LAUNCHER_SERVICES = [
    { label: "YouTube Music", url: "https://music.youtube.com" },
    { label: "Spotify", url: "https://open.spotify.com" },
    { label: "Яндекс Музыка", url: "https://music.yandex.ru" },
    { label: "SoundCloud", url: "https://soundcloud.com" },
    { label: "VK Музыка", url: "https://vk.com/audio" }
  ];

  const LAST_TAB_STORAGE_KEY = "aura_last_media_tab_id";
  const RING_CIRCUMFERENCE = 97.4;

  let lastMediaTabId = null;
  let activeContainer = null;
  let activeEnabled = false;
  let isExpanded = false;
  let pollTimerId = null;
  let tickTimerId = null;
  let refreshSeq = 0;
  let listenersBound = false;
  let launcherOutsideHandler = null;
  let islandOutsideHandler = null;
  let currentState = null;
  let currentRenderKey = "";
  let liveProgressSec = 0;
  let liveDurationSec = 0;
  let liveVolumePct = 100;
  let isDraggingSeek = false;
  let isDraggingVolume = false;
  let lastVolumeSentAt = 0;
  let domRefs = null;

  function loadRememberedTabId() {
    if (lastMediaTabId !== null) return Promise.resolve(lastMediaTabId);
    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.session) {
      return new Promise((resolve) => {
        chrome.storage.session.get([LAST_TAB_STORAGE_KEY], (res) => {
          void chrome.runtime.lastError;
          const id = res && typeof res[LAST_TAB_STORAGE_KEY] === "number" ? res[LAST_TAB_STORAGE_KEY] : null;
          lastMediaTabId = id;
          resolve(id);
        });
      });
    }
    return Promise.resolve(null);
  }

  function saveRememberedTabId(tabId) {
    lastMediaTabId = typeof tabId === "number" ? tabId : null;
    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.session) {
      if (lastMediaTabId === null) {
        chrome.storage.session.remove([LAST_TAB_STORAGE_KEY], () => {
          void chrome.runtime.lastError;
        });
      } else {
        chrome.storage.session.set({ [LAST_TAB_STORAGE_KEY]: lastMediaTabId }, () => {
          void chrome.runtime.lastError;
        });
      }
    }
  }

  function parseHost(urlStr) {
    try {
      const parsed = new URL(urlStr);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
      return parsed.hostname.toLowerCase();
    } catch {
      return "";
    }
  }

  function isSupportedScriptHost(urlStr) {
    try {
      const parsed = new URL(urlStr);
      if (parsed.protocol !== "https:") return false;
      const host = parsed.hostname.toLowerCase();
      return Boolean(DEDICATED_MUSIC_HOSTS[host] || GENERAL_MEDIA_HOSTS[host]);
    } catch {
      return false;
    }
  }

  function getServiceName(urlStr) {
    const host = parseHost(urlStr);
    if (!host) return "";
    return DEDICATED_MUSIC_HOSTS[host] || GENERAL_MEDIA_HOSTS[host] || host.replace(/^www\./, "");
  }

  function formatTime(sec) {
    const s = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
    const mins = Math.floor(s / 60);
    const rem = s % 60;
    return `${mins}:${String(rem).padStart(2, "0")}`;
  }

  function pageMediaController(action, value) {
    const host = (location.hostname || "").toLowerCase();
    const selectorsByHost = {
      "music.youtube.com": {
        toggle: ["#play-pause-button", "tp-yt-paper-icon-button.play-pause-button"],
        next: [".next-button"],
        prev: [".previous-button"],
        shuffle: ["tp-yt-paper-icon-button.shuffle", 'button[aria-label*="Shuffle" i]', 'button[aria-label*="Перемеш" i]'],
        repeat: ["tp-yt-paper-icon-button.repeat", 'button[aria-label*="Repeat" i]', 'button[aria-label*="Повтор" i]'],
        title: [".title.ytmusic-player-bar"],
        artist: [".byline.ytmusic-player-bar"]
      },
      "www.youtube.com": {
        toggle: [".ytp-play-button"],
        next: [".ytp-next-button"],
        prev: [".ytp-prev-button"],
        title: ["h1.ytd-watch-metadata yt-formatted-string", ".ytp-title-link"],
        artist: ["#owner #channel-name a", ".ytd-channel-name a"]
      },
      "open.spotify.com": {
        toggle: ['[data-testid="control-button-playpause"]'],
        next: ['[data-testid="control-button-skip-forward"]'],
        prev: ['[data-testid="control-button-skip-back"]'],
        shuffle: ['[data-testid="control-button-shuffle"]'],
        repeat: ['[data-testid="control-button-repeat"]'],
        title: ['[data-testid="context-item-info-title"]'],
        artist: ['[data-testid="context-item-info-subtitles"]']
      },
      "music.yandex.ru": {
        toggle: ['[data-test-id="PAUSE_BUTTON"]', '[data-test-id="PLAY_BUTTON"]', ".player-controls__btn_play"],
        next: ['[data-test-id="NEXT_TRACK_BUTTON"]', ".player-controls__btn_next"],
        prev: ['[data-test-id="PREVIOUS_TRACK_BUTTON"]', ".player-controls__btn_prev"],
        shuffle: ['[data-test-id="SHUFFLE_BUTTON"]', 'button[class*="Shuffle"]', 'button[aria-label*="Перемеш" i]'],
        repeat: ['[data-test-id="REPEAT_BUTTON"]', 'button[class*="Repeat"]', 'button[aria-label*="Повтор" i]'],
        title: ['[class*="PlayerBarTitle_title"]', ".track__title"],
        artist: ['[class*="PlayerBarTitle_artists"]', ".track__artists"]
      },
      "music.yandex.com": {
        toggle: ['[data-test-id="PAUSE_BUTTON"]', '[data-test-id="PLAY_BUTTON"]', ".player-controls__btn_play"],
        next: ['[data-test-id="NEXT_TRACK_BUTTON"]', ".player-controls__btn_next"],
        prev: ['[data-test-id="PREVIOUS_TRACK_BUTTON"]', ".player-controls__btn_prev"],
        shuffle: ['[data-test-id="SHUFFLE_BUTTON"]', 'button[class*="Shuffle"]', 'button[aria-label*="Перемеш" i]'],
        repeat: ['[data-test-id="REPEAT_BUTTON"]', 'button[class*="Repeat"]', 'button[aria-label*="Повтор" i]'],
        title: ['[class*="PlayerBarTitle_title"]', ".track__title"],
        artist: ['[class*="PlayerBarTitle_artists"]', ".track__artists"]
      },
      "soundcloud.com": {
        toggle: [".playControls__play"],
        next: [".playControls__next"],
        prev: [".playControls__prev"],
        shuffle: [".shuffleControl"],
        repeat: [".repeatControl"],
        title: [".playbackSoundBadge__titleLink"],
        artist: [".playbackSoundBadge__lightLink"]
      },
      "vk.com": {
        toggle: ['[data-testid="audio-player-play-pause"]', ".audio_page_player_play", ".top_audio_player_play"],
        next: ['[data-testid="audio-player-next"]', ".audio_page_player_next", ".top_audio_player_next"],
        prev: ['[data-testid="audio-player-prev"]', ".audio_page_player_prev", ".top_audio_player_prev"],
        shuffle: ['[data-testid="audio-player-shuffle"]', ".audio_page_player_shuffle", 'button[aria-label*="Перемеш" i]'],
        repeat: ['[data-testid="audio-player-repeat"]', ".audio_page_player_repeat", 'button[aria-label*="Повтор" i]'],
        title: [".audio_page_player_title_song", ".top_audio_player_title"],
        artist: [".audio_page_player_title_performer"]
      },
      "vk.ru": {
        toggle: ['[data-testid="audio-player-play-pause"]', ".audio_page_player_play", ".top_audio_player_play"],
        next: ['[data-testid="audio-player-next"]', ".audio_page_player_next", ".top_audio_player_next"],
        prev: ['[data-testid="audio-player-prev"]', ".audio_page_player_prev", ".top_audio_player_prev"],
        shuffle: ['[data-testid="audio-player-shuffle"]', ".audio_page_player_shuffle", 'button[aria-label*="Перемеш" i]'],
        repeat: ['[data-testid="audio-player-repeat"]', ".audio_page_player_repeat", 'button[aria-label*="Повтор" i]'],
        title: [".audio_page_player_title_song", ".top_audio_player_title"],
        artist: [".audio_page_player_title_performer"]
      },
      "music.apple.com": {
        toggle: ["amp-playback-controls-play", ".playback-play__play", ".playback-play__pause"],
        next: [".playback-controls__next"],
        prev: [".playback-controls__previous"],
        shuffle: [".playback-controls__shuffle"],
        repeat: [".playback-controls__repeat"],
        title: [".playback-metadata__song-name"],
        artist: [".playback-metadata__artist-name"]
      },
      "www.deezer.com": {
        toggle: ['[data-testid="play_button_pause"]', '[data-testid="play_button_play"]'],
        next: ['[data-testid="next_track_button"]'],
        prev: ['[data-testid="previous_track_button"]'],
        shuffle: ['[data-testid="shuffle_button"]'],
        repeat: ['[data-testid="repeat_button"]'],
        title: ['[data-testid="item_title"] a', '[data-testid="item_title"]'],
        artist: ['[data-testid="item_subtitle"] a', '[data-testid="item_subtitle"]']
      }
    };

    const site = selectorsByHost[host] || {};

    function findControl(list) {
      if (!Array.isArray(list)) return null;
      for (const sel of list) {
        const el = document.querySelector(sel);
        if (el && !el.disabled && el.getAttribute("aria-disabled") !== "true") {
          return el;
        }
      }
      return null;
    }

    function readText(list) {
      if (!Array.isArray(list)) return "";
      for (const sel of list) {
        const el = document.querySelector(sel);
        const txt = el && el.textContent ? el.textContent.trim() : "";
        if (txt) return txt;
      }
      return "";
    }

    function isControlActive(btn) {
      if (!btn) return false;
      const ariaChecked = btn.getAttribute("aria-checked");
      const ariaPressed = btn.getAttribute("aria-pressed");
      if (ariaChecked === "true" || ariaPressed === "true") return true;
      if (ariaChecked === "false" || ariaPressed === "false") return false;
      if (btn.getAttribute("data-active") === "true") return true;
      const cls = typeof btn.className === "string" ? btn.className.toLowerCase() : "";
      if (cls.includes("--active") || cls.includes("_active") || cls.includes("m-active") || cls.includes("shuffle--enabled")) {
        return true;
      }
      return /\b(active|enabled|on)\b/.test(cls) && !/\boff\b/.test(cls);
    }

    function getAllMediaEls() {
      return [...document.querySelectorAll("audio, video")];
    }

    function getActiveMediaEl() {
      const els = getAllMediaEls();
      if (!els.length) return null;
      const playing = els.find((el) => !el.paused && !el.ended);
      if (playing) return playing;
      return els.find((el) => el.readyState > 0 || el.currentSrc) || els[0];
    }

    function parseClockText(str) {
      if (!str) return NaN;
      const parts = String(str).trim().split(":").map(Number);
      if (parts.some((n) => !Number.isFinite(n))) return NaN;
      if (parts.length === 2) return parts[0] * 60 + parts[1];
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
      return NaN;
    }

    if (action === "toggle" || action === "next" || action === "prev" || action === "shuffle" || action === "repeat") {
      const btn = findControl(site[action]);
      if (btn) {
        btn.click();
      } else if (action === "toggle") {
        const mediaEl = getActiveMediaEl();
        if (mediaEl) {
          if (mediaEl.paused) {
            Promise.resolve(mediaEl.play()).catch(() => {});
          } else {
            mediaEl.pause();
          }
        }
      }
    } else if (action === "seek" && typeof value === "number" && Number.isFinite(value)) {
      const mediaEl = getActiveMediaEl();
      if (mediaEl && Number.isFinite(mediaEl.duration) && mediaEl.duration > 0) {
        mediaEl.currentTime = Math.max(0, Math.min(mediaEl.duration, value));
      } else if (host === "open.spotify.com") {
        const bar = document.querySelector('[data-testid="playback-progressbar"]');
        const durEl = document.querySelector('[data-testid="playback-duration"]');
        const durSec = parseClockText(durEl && durEl.textContent);
        if (bar && Number.isFinite(durSec) && durSec > 0) {
          const rect = bar.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, value / durSec));
          const x = rect.left + rect.width * ratio;
          const y = rect.top + rect.height / 2;
          bar.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientX: x, clientY: y }));
          bar.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: x, clientY: y }));
          bar.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: x, clientY: y }));
        }
      }
    } else if (action === "volume" && typeof value === "number" && Number.isFinite(value)) {
      const vol = Math.max(0, Math.min(1, value));
      const els = getAllMediaEls();
      els.forEach((el) => {
        el.volume = vol;
        el.muted = vol === 0;
      });
    }

    const media = getActiveMediaEl();
    const ms = navigator.mediaSession;
    const meta = ms && ms.metadata ? ms.metadata : null;
    const toggleBtn = findControl(site.toggle);
    const nextBtn = findControl(site.next);
    const prevBtn = findControl(site.prev);
    const shuffleBtn = findControl(site.shuffle);
    const repeatBtn = findControl(site.repeat);

    let title = meta && meta.title ? String(meta.title).trim() : "";
    let artist = meta && meta.artist ? String(meta.artist).trim() : "";
    let artwork = "";
    if (meta && Array.isArray(meta.artwork) && meta.artwork.length) {
      const best = meta.artwork[meta.artwork.length - 1];
      if (best && best.src) artwork = String(best.src);
    }

    if (!title) title = readText(site.title);
    if (!artist) artist = readText(site.artist);

    let isPlaying = false;
    if (media && !media.paused && !media.ended) {
      isPlaying = true;
    } else if (ms && ms.playbackState === "playing") {
      isPlaying = true;
    } else if (toggleBtn) {
      const tid = toggleBtn.getAttribute("data-test-id") || toggleBtn.getAttribute("data-testid") || "";
      const label = (toggleBtn.getAttribute("aria-label") || toggleBtn.getAttribute("title") || "").toLowerCase();
      if (
        tid === "PAUSE_BUTTON" ||
        tid === "play_button_pause" ||
        toggleBtn.classList.contains("playing") ||
        label.includes("pause") ||
        label.includes("пауза") ||
        label.includes("приостановить")
      ) {
        isPlaying = true;
      }
    }

    let duration = media && Number.isFinite(media.duration) && media.duration > 0 ? media.duration : 0;
    let currentTime = media && Number.isFinite(media.currentTime) && media.currentTime >= 0 ? media.currentTime : 0;
    if (!duration && host === "open.spotify.com") {
      const posEl = document.querySelector('[data-testid="playback-position"]');
      const durEl = document.querySelector('[data-testid="playback-duration"]');
      const d = parseClockText(durEl && durEl.textContent);
      const p = parseClockText(posEl && posEl.textContent);
      if (Number.isFinite(d) && d > 0) duration = d;
      if (Number.isFinite(p) && p >= 0) currentTime = p;
    }

    const volume = media && typeof media.volume === "number" ? media.volume : 1;
    const isMediaMuted = Boolean(media && media.muted);
    const hasMedia = Boolean(meta || media || toggleBtn);

    return {
      title,
      artist,
      artwork,
      isPlaying,
      hasMedia,
      canToggle: Boolean(toggleBtn || media),
      canNext: Boolean(nextBtn),
      canPrev: Boolean(prevBtn),
      canShuffle: Boolean(shuffleBtn),
      shuffleActive: isControlActive(shuffleBtn),
      canRepeat: Boolean(repeatBtn),
      repeatActive: isControlActive(repeatBtn),
      canSeek: Boolean(duration > 0),
      currentTime,
      duration,
      volume,
      isMediaMuted
    };
  }

  async function runTabMediaAction(tabId, action, value) {
    if (typeof chrome === "undefined" || !chrome.scripting || !chrome.scripting.executeScript) {
      return null;
    }
    try {
      const res = await chrome.scripting.executeScript({
        target: { tabId },
        world: "MAIN",
        func: pageMediaController,
        args: value === undefined ? [action] : [action, value]
      });
      return res && res[0] ? res[0].result : null;
    } catch {
      return null;
    }
  }

  function queryAllTabs() {
    if (typeof chrome === "undefined" || !chrome.tabs || !chrome.tabs.query) {
      return Promise.resolve([]);
    }
    return new Promise((resolve) => {
      chrome.tabs.query({}, (tabs) => {
        void chrome.runtime.lastError;
        resolve(Array.isArray(tabs) ? tabs : []);
      });
    });
  }

  function scoreTab(tab, rememberedId) {
    if (!tab || !tab.url) return -1;
    const host = parseHost(tab.url);
    if (!host) return -1;
    if (tab.audible) return 1000 + (tab.id === rememberedId ? 50 : 0);
    if (tab.id === rememberedId && (DEDICATED_MUSIC_HOSTS[host] || GENERAL_MEDIA_HOSTS[host])) return 700;
    if (DEDICATED_MUSIC_HOSTS[host]) return 500;
    if (GENERAL_MEDIA_HOSTS[host]) return 200;
    return -1;
  }

  async function inspectCandidateTabs() {
    const [tabs, rememberedId] = await Promise.all([queryAllTabs(), loadRememberedTabId()]);
    const scored = tabs
      .map((tab) => ({ tab, score: scoreTab(tab, rememberedId) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score);

    if (!scored.length) return { primary: null, all: [] };

    const inspectLimit = scored.slice(0, 4);
    const inspected = [];

    for (const entry of inspectLimit) {
      const t = entry.tab;
      const supported = isSupportedScriptHost(t.url);
      let meta = null;
      if (supported) {
        meta = await runTabMediaAction(t.id, "inspect");
      }

      const host = parseHost(t.url);
      if (!t.audible && GENERAL_MEDIA_HOSTS[host] && t.id !== rememberedId && (!meta || !meta.hasMedia)) {
        continue;
      }

      const rawTitle = (meta && meta.title) || t.title || getServiceName(t.url);
      const cleanTitle = String(rawTitle || "Музыка")
        .replace(/\s*[-–|•]\s*(YouTube Music|YouTube|Spotify|Яндекс Музыка|SoundCloud|VK|Apple Music|Deezer)\s*$/i, "")
        .trim()
        .slice(0, 120);
      const cleanArtist = meta && meta.artist ? String(meta.artist).trim().slice(0, 100) : "";
      const safeArt =
        meta && meta.artwork && window.AuraStorage
          ? window.AuraStorage.safeHttpUrl(meta.artwork, "", { httpsOnly: true })
          : "";
      const fallbackIcon =
        typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.id
          ? `${chrome.runtime.getURL("_favicon/")}?pageUrl=${encodeURIComponent(t.url)}&size=64`
          : "";

      const tabMuted = Boolean(t.mutedInfo && t.mutedInfo.muted);
      const rawVol = meta && typeof meta.volume === "number" ? meta.volume : 1;
      const effectiveMuted = tabMuted || Boolean(meta && meta.isMediaMuted) || rawVol === 0;

      inspected.push({
        tab: t,
        supported,
        service: getServiceName(t.url),
        title: cleanTitle || getServiceName(t.url),
        artist: cleanArtist,
        artwork: safeArt || fallbackIcon,
        hasRichArt: Boolean(safeArt),
        isPlaying: Boolean(t.audible || (meta && meta.isPlaying)),
        isMuted: effectiveMuted,
        volumePct: effectiveMuted ? 0 : Math.round(rawVol * 100),
        canToggle: Boolean(supported && (!meta || meta.canToggle)),
        canPrev: Boolean(supported && meta && meta.canPrev),
        canNext: Boolean(supported && meta && meta.canNext),
        canShuffle: Boolean(supported && meta && meta.canShuffle),
        shuffleActive: Boolean(meta && meta.shuffleActive),
        canRepeat: Boolean(supported && meta && meta.canRepeat),
        repeatActive: Boolean(meta && meta.repeatActive),
        canSeek: Boolean(supported && meta && meta.canSeek),
        currentTime: meta && typeof meta.currentTime === "number" ? meta.currentTime : 0,
        duration: meta && typeof meta.duration === "number" ? meta.duration : 0
      });
    }

    if (!inspected.length) return { primary: null, all: [] };

    inspected.sort((a, b) => {
      if (a.isPlaying !== b.isPlaying) return a.isPlaying ? -1 : 1;
      if (a.tab.id === rememberedId && b.tab.id !== rememberedId) return -1;
      if (b.tab.id === rememberedId && a.tab.id !== rememberedId) return 1;
      return 0;
    });

    return { primary: inspected[0], all: inspected };
  }

  function createIconSvg(kind) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    const size = kind === "toggle-hero" ? "16" : kind === "toggle" ? "14" : "14";
    svg.setAttribute("width", size);
    svg.setAttribute("height", size);
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");

    if (kind === "prev") {
      const p1 = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
      p1.setAttribute("points", "19 20 9 12 19 4 19 20");
      p1.setAttribute("fill", "currentColor");
      const l = document.createElementNS("http://www.w3.org/2000/svg", "line");
      l.setAttribute("x1", "5"); l.setAttribute("y1", "19"); l.setAttribute("x2", "5"); l.setAttribute("y2", "5");
      svg.append(p1, l);
    } else if (kind === "next") {
      const p1 = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
      p1.setAttribute("points", "5 4 15 12 5 20 5 4");
      p1.setAttribute("fill", "currentColor");
      const l = document.createElementNS("http://www.w3.org/2000/svg", "line");
      l.setAttribute("x1", "19"); l.setAttribute("y1", "5"); l.setAttribute("x2", "19"); l.setAttribute("y2", "19");
      svg.append(p1, l);
    } else if (kind === "pause") {
      const r1 = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      r1.setAttribute("x", "6"); r1.setAttribute("y", "4"); r1.setAttribute("width", "4"); r1.setAttribute("height", "16");
      r1.setAttribute("fill", "currentColor");
      const r2 = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      r2.setAttribute("x", "14"); r2.setAttribute("y", "4"); r2.setAttribute("width", "4"); r2.setAttribute("height", "16");
      r2.setAttribute("fill", "currentColor");
      svg.append(r1, r2);
    } else if (kind === "play") {
      const p = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
      p.setAttribute("points", "7 4 20 12 7 20 7 4");
      p.setAttribute("fill", "currentColor");
      svg.appendChild(p);
    } else if (kind === "shuffle") {
      const p1 = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
      p1.setAttribute("points", "16 3 21 3 21 8");
      const l1 = document.createElementNS("http://www.w3.org/2000/svg", "line");
      l1.setAttribute("x1", "4"); l1.setAttribute("y1", "20"); l1.setAttribute("x2", "21"); l1.setAttribute("y2", "3");
      const p2 = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
      p2.setAttribute("points", "21 16 21 21 16 21");
      const l2 = document.createElementNS("http://www.w3.org/2000/svg", "line");
      l2.setAttribute("x1", "15"); l2.setAttribute("y1", "15"); l2.setAttribute("x2", "21"); l2.setAttribute("y2", "21");
      const l3 = document.createElementNS("http://www.w3.org/2000/svg", "line");
      l3.setAttribute("x1", "4"); l3.setAttribute("y1", "4"); l3.setAttribute("x2", "9"); l3.setAttribute("y2", "9");
      svg.append(p1, l1, p2, l2, l3);
    } else if (kind === "repeat") {
      const p1 = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
      p1.setAttribute("points", "17 1 21 5 17 9");
      const a1 = document.createElementNS("http://www.w3.org/2000/svg", "path");
      a1.setAttribute("d", "M3 11V9a4 4 0 0 1 4-4h14");
      const p2 = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
      p2.setAttribute("points", "7 23 3 19 7 15");
      const a2 = document.createElementNS("http://www.w3.org/2000/svg", "path");
      a2.setAttribute("d", "M21 13v2a4 4 0 0 1-4 4H3");
      svg.append(p1, a1, p2, a2);
    } else if (kind === "mute") {
      const p = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
      p.setAttribute("points", "11 5 6 9 2 9 2 15 6 15 11 19 11 5");
      const l1 = document.createElementNS("http://www.w3.org/2000/svg", "line");
      l1.setAttribute("x1", "22"); l1.setAttribute("y1", "9"); l1.setAttribute("x2", "16"); l1.setAttribute("y2", "15");
      const l2 = document.createElementNS("http://www.w3.org/2000/svg", "line");
      l2.setAttribute("x1", "16"); l2.setAttribute("y1", "9"); l2.setAttribute("x2", "22"); l2.setAttribute("y2", "15");
      svg.append(p, l1, l2);
    } else if (kind === "sound") {
      const p = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
      p.setAttribute("points", "11 5 6 9 2 9 2 15 6 15 11 19 11 5");
      const a1 = document.createElementNS("http://www.w3.org/2000/svg", "path");
      a1.setAttribute("d", "M15.54 8.46a5 5 0 0 1 0 7.07");
      const a2 = document.createElementNS("http://www.w3.org/2000/svg", "path");
      a2.setAttribute("d", "M19.07 4.93a10 10 0 0 1 0 14.14");
      svg.append(p, a1, a2);
    } else if (kind === "collapse") {
      const p = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
      p.setAttribute("points", "18 15 12 9 6 15");
      svg.appendChild(p);
    } else if (kind === "expand") {
      const p = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
      p.setAttribute("points", "6 9 12 15 18 9");
      svg.appendChild(p);
    } else if (kind === "external") {
      const p1 = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p1.setAttribute("d", "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6");
      const p2 = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
      p2.setAttribute("points", "15 3 21 3 21 9");
      const l = document.createElementNS("http://www.w3.org/2000/svg", "line");
      l.setAttribute("x1", "10"); l.setAttribute("y1", "14"); l.setAttribute("x2", "21"); l.setAttribute("y2", "3");
      svg.append(p1, p2, l);
    } else {
      const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("d", "M9 18V5l12-2v13");
      const c1 = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      c1.setAttribute("cx", "6"); c1.setAttribute("cy", "18"); c1.setAttribute("r", "3");
      const c2 = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      c2.setAttribute("cx", "18"); c2.setAttribute("cy", "16"); c2.setAttribute("r", "3");
      svg.append(p, c1, c2);
    }
    return svg;
  }

  function createProgressRingSvg() {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 36 36");
    svg.setAttribute("class", "music-ring-svg");
    svg.setAttribute("aria-hidden", "true");
    const track = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    track.setAttribute("cx", "18"); track.setAttribute("cy", "18"); track.setAttribute("r", "15.5");
    track.setAttribute("class", "music-ring-track");
    const fill = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    fill.setAttribute("cx", "18"); fill.setAttribute("cy", "18"); fill.setAttribute("r", "15.5");
    fill.setAttribute("class", "music-ring-fill");
    fill.style.strokeDasharray = String(RING_CIRCUMFERENCE);
    fill.style.strokeDashoffset = String(RING_CIRCUMFERENCE);
    svg.append(track, fill);
    return { svg, fill };
  }

  function createEqualizerEl() {
    const eq = document.createElement("span");
    eq.className = "music-eq";
    eq.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 3; i++) {
      const bar = document.createElement("span");
      bar.className = "music-eq-bar";
      eq.appendChild(bar);
    }
    return eq;
  }

  function closeLauncherPopover() {
    const pop = document.getElementById("music-launcher-popover");
    if (pop) pop.classList.add("hidden");
    if (launcherOutsideHandler) {
      document.removeEventListener("mousedown", launcherOutsideHandler);
      launcherOutsideHandler = null;
    }
  }

  function toggleLauncherPopover(anchorEl) {
    const pop = document.getElementById("music-launcher-popover");
    if (!pop) return;
    if (!pop.classList.contains("hidden")) {
      closeLauncherPopover();
      return;
    }
    pop.replaceChildren();
    const title = document.createElement("div");
    title.className = "music-pop-title";
    title.textContent = "Открыть музыкальный сервис";
    pop.appendChild(title);

    LAUNCHER_SERVICES.forEach((srv) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "music-launch-btn";
      btn.textContent = srv.label;
      btn.addEventListener("click", () => {
        closeLauncherPopover();
        if (typeof chrome !== "undefined" && chrome.tabs && chrome.tabs.create) {
          chrome.tabs.create({ url: srv.url });
        } else {
          window.open(srv.url, "_blank", "noopener");
        }
      });
      pop.appendChild(btn);
    });

    pop.classList.remove("hidden");
    if (window.AuraLiquidGlass) window.AuraLiquidGlass.refreshTargets();
    if (launcherOutsideHandler) document.removeEventListener("mousedown", launcherOutsideHandler);
    launcherOutsideHandler = (e) => {
      if (!pop.contains(e.target) && (!anchorEl || !anchorEl.contains(e.target))) {
        closeLauncherPopover();
      }
    };
    setTimeout(() => document.addEventListener("mousedown", launcherOutsideHandler), 0);
  }

  function focusMediaTab(tab) {
    if (!tab || typeof chrome === "undefined" || !chrome.tabs) return;
    saveRememberedTabId(tab.id);
    chrome.tabs.update(tab.id, { active: true }, () => {
      void chrome.runtime.lastError;
    });
    if (chrome.windows && tab.windowId) {
      chrome.windows.update(tab.windowId, { focused: true }, () => {
        void chrome.runtime.lastError;
      });
    }
  }

  function detachIslandOutsideHandler() {
    if (islandOutsideHandler) {
      document.removeEventListener("mousedown", islandOutsideHandler);
      islandOutsideHandler = null;
    }
  }

  function attachIslandOutsideHandler() {
    detachIslandOutsideHandler();
    islandOutsideHandler = (e) => {
      const pop = document.getElementById("music-launcher-popover");
      if (
        activeContainer &&
        !activeContainer.contains(e.target) &&
        (!pop || !pop.contains(e.target))
      ) {
        collapseIsland();
      }
    };
    setTimeout(() => document.addEventListener("mousedown", islandOutsideHandler), 0);
  }

  function collapseIsland() {
    if (!isExpanded) return;
    isExpanded = false;
    detachIslandOutsideHandler();
    if (currentState && currentState.primary && activeContainer && activeEnabled) {
      renderActiveState(activeContainer, currentState);
    }
  }

  function expandIsland() {
    if (isExpanded) return;
    isExpanded = true;
    closeLauncherPopover();
    attachIslandOutsideHandler();
    if (currentState && currentState.primary && activeContainer && activeEnabled) {
      renderActiveState(activeContainer, currentState);
    }
    refreshMusic();
  }

  function renderIdleState(container) {
    isExpanded = false;
    detachIslandOutsideHandler();
    currentState = null;
    currentRenderKey = "";
    domRefs = null;
    stopTickTimer();

    container.className = "music-widget is-idle";
    container.replaceChildren();

    const pill = document.createElement("button");
    pill.type = "button";
    pill.className = "music-idle-pill";
    pill.title = "Открыть музыкальный сервис";
    pill.setAttribute("aria-label", "Музыка не играет, открыть сервис");

    const icon = document.createElement("span");
    icon.className = "music-idle-icon";
    icon.appendChild(createIconSvg("note"));

    const label = document.createElement("span");
    label.textContent = "Музыка · не запущена";

    pill.append(icon, label);
    pill.addEventListener("click", () => toggleLauncherPopover(pill));
    container.appendChild(pill);
    if (window.AuraLiquidGlass) window.AuraLiquidGlass.refreshTargets();
  }

  function setRangePct(inputEl, pct) {
    if (!inputEl) return;
    const clamped = Math.max(0, Math.min(100, pct));
    inputEl.style.setProperty("--range-pct", `${clamped.toFixed(1)}%`);
  }

  function updateLiveElements(primary) {
    if (!domRefs || !primary) return;

    activeContainer.classList.toggle("is-playing", primary.isPlaying);

    if (domRefs.playBtn) {
      const wantPlayIcon = primary.supported ? (primary.isPlaying ? "pause" : "play") : (primary.isMuted ? "mute" : "sound");
      if (domRefs.playIconKind !== wantPlayIcon) {
        domRefs.playBtn.replaceChildren(createIconSvg(wantPlayIcon));
        if (domRefs.ringFill && domRefs.ringWrap) {
          domRefs.playBtn.appendChild(domRefs.ringWrap);
        }
        domRefs.playIconKind = wantPlayIcon;
      }
      const label = primary.supported
        ? (primary.isPlaying ? "Пауза" : "Воспроизвести")
        : (primary.isMuted ? "Включить звук" : "Выключить звук");
      domRefs.playBtn.title = label;
      domRefs.playBtn.setAttribute("aria-label", label);
    }

    if (domRefs.ringFill) {
      const frac = liveDurationSec > 0 ? Math.max(0, Math.min(1, liveProgressSec / liveDurationSec)) : 0;
      domRefs.ringFill.style.strokeDashoffset = String((RING_CIRCUMFERENCE * (1 - frac)).toFixed(2));
    }

    if (domRefs.shuffleBtn) {
      domRefs.shuffleBtn.classList.toggle("is-active", primary.shuffleActive);
      domRefs.shuffleBtn.setAttribute("aria-pressed", String(primary.shuffleActive));
    }

    if (domRefs.repeatBtn) {
      domRefs.repeatBtn.classList.toggle("is-active", primary.repeatActive);
      domRefs.repeatBtn.setAttribute("aria-pressed", String(primary.repeatActive));
    }

    if (domRefs.muteBtn) {
      const muted = isDraggingVolume ? liveVolumePct === 0 : primary.isMuted;
      const wantMuteIcon = muted ? "mute" : "sound";
      if (domRefs.muteIconKind !== wantMuteIcon) {
        domRefs.muteBtn.replaceChildren(createIconSvg(wantMuteIcon));
        domRefs.muteIconKind = wantMuteIcon;
      }
      const mLabel = muted ? "Включить звук" : "Выключить звук";
      domRefs.muteBtn.title = mLabel;
      domRefs.muteBtn.setAttribute("aria-label", mLabel);
    }

    if (domRefs.seekInput && !isDraggingSeek) {
      const dur = liveDurationSec > 0 ? liveDurationSec : 1;
      const pos = Math.max(0, Math.min(dur, liveProgressSec));
      domRefs.seekInput.max = String(Math.max(1, Math.round(dur)));
      domRefs.seekInput.value = String(Math.round(pos));
      setRangePct(domRefs.seekInput, liveDurationSec > 0 ? (pos / dur) * 100 : 0);
    }

    if (domRefs.curTimeEl && !isDraggingSeek) {
      domRefs.curTimeEl.textContent = formatTime(liveProgressSec);
    }
    if (domRefs.durTimeEl) {
      domRefs.durTimeEl.textContent = formatTime(liveDurationSec);
    }

    if (domRefs.volInput && !isDraggingVolume) {
      domRefs.volInput.value = String(liveVolumePct);
      setRangePct(domRefs.volInput, liveVolumePct);
    }
    if (domRefs.volLabelEl && !isDraggingVolume) {
      domRefs.volLabelEl.textContent = `${liveVolumePct}%`;
    }
  }

  function startTickTimer() {
    stopTickTimer();
    tickTimerId = setInterval(() => {
      if (document.hidden || !activeEnabled || !currentState || !currentState.primary) return;
      const p = currentState.primary;
      if (p.isPlaying && liveDurationSec > 0 && !isDraggingSeek) {
        liveProgressSec = Math.min(liveDurationSec, liveProgressSec + 1);
        updateLiveElements(p);
      }
    }, 1000);
  }

  function stopTickTimer() {
    if (tickTimerId) {
      clearInterval(tickTimerId);
      tickTimerId = null;
    }
  }

  function makeArtBox(primary, clsName) {
    const artWrap = document.createElement("span");
    artWrap.className = clsName;
    if (primary.artwork) {
      const img = document.createElement("img");
      img.alt = "";
      img.referrerPolicy = "no-referrer";
      img.src = primary.artwork;
      img.addEventListener("error", () => {
        artWrap.replaceChildren(createIconSvg("note"));
      });
      artWrap.appendChild(img);
    } else {
      artWrap.appendChild(createIconSvg("note"));
    }
    return artWrap;
  }

  function renderCollapsedIsland(container, state) {
    const { primary } = state;
    container.className = `music-widget is-collapsed${primary.isPlaying ? " is-playing" : ""}`;
    container.replaceChildren();

    const triggerBtn = document.createElement("button");
    triggerBtn.type = "button";
    triggerBtn.className = "music-island-trigger";
    triggerBtn.title = "Развернуть плеер";
    triggerBtn.setAttribute("aria-label", `${primary.title} — развернуть плеер`);
    triggerBtn.setAttribute("aria-expanded", "false");
    triggerBtn.addEventListener("click", expandIsland);

    const artWrap = makeArtBox(primary, "music-art-wrap");

    const meta = document.createElement("span");
    meta.className = "music-meta";
    const titleEl = document.createElement("span");
    titleEl.className = "music-title";
    titleEl.textContent = primary.title;
    meta.appendChild(titleEl);
    if (primary.artist || primary.service) {
      const subEl = document.createElement("span");
      subEl.className = "music-sub";
      subEl.textContent = primary.artist || primary.service;
      meta.appendChild(subEl);
    }

    const eq = createEqualizerEl();
    triggerBtn.append(artWrap, meta, eq);

    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "music-ctrl-btn music-ring-btn";
    const ring = createProgressRingSvg();
    playBtn.append(createIconSvg("play"), ring.svg);

    playBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      saveRememberedTabId(primary.tab.id);
      if (primary.supported) {
        await runTabMediaAction(primary.tab.id, "toggle");
        setTimeout(() => refreshMusic(), 150);
      } else if (typeof chrome !== "undefined" && chrome.tabs) {
        chrome.tabs.update(primary.tab.id, { muted: !primary.isMuted }, () => {
          void chrome.runtime.lastError;
          refreshMusic();
        });
      }
    });

    const expandHintBtn = document.createElement("button");
    expandHintBtn.type = "button";
    expandHintBtn.className = "music-ctrl-btn music-expand-btn";
    expandHintBtn.title = "Развернуть управление";
    expandHintBtn.setAttribute("aria-label", "Развернуть управление плеером");
    expandHintBtn.appendChild(createIconSvg("expand"));
    expandHintBtn.addEventListener("click", expandIsland);

    container.append(triggerBtn, playBtn, expandHintBtn);

    domRefs = {
      playBtn,
      playIconKind: "",
      ringWrap: ring.svg,
      ringFill: ring.fill
    };
  }

  function renderExpandedIsland(container, state) {
    const { primary, all } = state;
    container.className = `music-widget is-expanded${primary.isPlaying ? " is-playing" : ""}`;
    container.replaceChildren();

    if (primary.hasRichArt && primary.artwork) {
      const ambient = document.createElement("img");
      ambient.className = "music-ambient-art";
      ambient.alt = "";
      ambient.referrerPolicy = "no-referrer";
      ambient.src = primary.artwork;
      container.appendChild(ambient);
    }

    const head = document.createElement("div");
    head.className = "music-island-head";

    const infoBtn = document.createElement("button");
    infoBtn.type = "button";
    infoBtn.className = "music-island-info";
    infoBtn.title = `Перейти на вкладку ${primary.service}`;
    infoBtn.setAttribute("aria-label", `Перейти на вкладку ${primary.service}`);
    infoBtn.addEventListener("click", () => focusMediaTab(primary.tab));

    const artWrap = makeArtBox(primary, "music-art-lg");
    const meta = document.createElement("span");
    meta.className = "music-meta";

    const titleEl = document.createElement("span");
    titleEl.className = "music-title-lg";
    titleEl.textContent = primary.title;

    const subEl = document.createElement("span");
    subEl.className = "music-sub-lg";
    subEl.textContent = primary.artist ? `${primary.artist} · ${primary.service}` : primary.service;

    meta.append(titleEl, subEl);
    infoBtn.append(artWrap, meta);

    const headActions = document.createElement("div");
    headActions.className = "music-head-actions";

    if (all.length > 1) {
      const idx = all.findIndex((item) => item.tab.id === primary.tab.id);
      const switchBtn = document.createElement("button");
      switchBtn.type = "button";
      switchBtn.className = "music-switch-btn";
      switchBtn.textContent = `${idx + 1}/${all.length}`;
      switchBtn.title = "Переключить вкладку с музыкой";
      switchBtn.setAttribute("aria-label", `Переключить вкладку (${idx + 1} из ${all.length})`);
      switchBtn.addEventListener("click", () => {
        const nextEntry = all[(idx + 1) % all.length];
        if (nextEntry) {
          saveRememberedTabId(nextEntry.tab.id);
          refreshMusic();
        }
      });
      headActions.appendChild(switchBtn);
    }

    const collapseBtn = document.createElement("button");
    collapseBtn.type = "button";
    collapseBtn.className = "music-ctrl-btn";
    collapseBtn.title = "Свернуть плеер";
    collapseBtn.setAttribute("aria-label", "Свернуть плеер");
    collapseBtn.setAttribute("aria-expanded", "true");
    collapseBtn.appendChild(createIconSvg("collapse"));
    collapseBtn.addEventListener("click", collapseIsland);
    headActions.appendChild(collapseBtn);

    head.append(infoBtn, headActions);
    container.appendChild(head);

    let seekInput = null;
    let curTimeEl = null;
    let durTimeEl = null;
    if (primary.supported && primary.canSeek) {
      const seekWrap = document.createElement("div");
      seekWrap.className = "music-seek-row";

      curTimeEl = document.createElement("span");
      curTimeEl.className = "music-time";
      curTimeEl.textContent = formatTime(liveProgressSec);

      seekInput = document.createElement("input");
      seekInput.type = "range";
      seekInput.className = "music-range";
      seekInput.min = "0";
      seekInput.max = String(Math.max(1, Math.round(liveDurationSec)));
      seekInput.value = String(Math.round(liveProgressSec));
      seekInput.setAttribute("aria-label", "Перемотка трека");

      seekInput.addEventListener("pointerdown", () => { isDraggingSeek = true; });
      seekInput.addEventListener("input", () => {
        isDraggingSeek = true;
        const val = Number(seekInput.value);
        liveProgressSec = val;
        curTimeEl.textContent = formatTime(val);
        setRangePct(seekInput, liveDurationSec > 0 ? (val / liveDurationSec) * 100 : 0);
      });
      const commitSeek = async () => {
        isDraggingSeek = false;
        const targetSec = Number(seekInput.value);
        await runTabMediaAction(primary.tab.id, "seek", targetSec);
        setTimeout(() => refreshMusic(), 160);
      };
      seekInput.addEventListener("change", commitSeek);
      seekInput.addEventListener("pointerup", () => { isDraggingSeek = false; });

      durTimeEl = document.createElement("span");
      durTimeEl.className = "music-time";
      durTimeEl.textContent = formatTime(liveDurationSec);

      seekWrap.append(curTimeEl, seekInput, durTimeEl);
      container.appendChild(seekWrap);
    }

    async function sendAction(action, value) {
      saveRememberedTabId(primary.tab.id);
      await runTabMediaAction(primary.tab.id, action, value);
      setTimeout(() => refreshMusic(), 150);
    }

    const deck = document.createElement("div");
    deck.className = "music-deck";

    let shuffleBtn = null;
    if (primary.canShuffle) {
      shuffleBtn = document.createElement("button");
      shuffleBtn.type = "button";
      shuffleBtn.className = "music-ctrl-btn";
      shuffleBtn.title = "Перемешать";
      shuffleBtn.setAttribute("aria-label", "Перемешать треки");
      shuffleBtn.appendChild(createIconSvg("shuffle"));
      shuffleBtn.addEventListener("click", () => sendAction("shuffle"));
      deck.appendChild(shuffleBtn);
    } else {
      const spacer = document.createElement("span");
      spacer.className = "music-deck-spacer";
      deck.appendChild(spacer);
    }

    const transport = document.createElement("div");
    transport.className = "music-transport";

    if (primary.supported && primary.canPrev) {
      const prevBtn = document.createElement("button");
      prevBtn.type = "button";
      prevBtn.className = "music-ctrl-btn";
      prevBtn.title = "Предыдущий трек";
      prevBtn.setAttribute("aria-label", "Предыдущий трек");
      prevBtn.appendChild(createIconSvg("prev"));
      prevBtn.addEventListener("click", () => sendAction("prev"));
      transport.appendChild(prevBtn);
    }

    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "music-ctrl-btn music-hero-play";
    playBtn.appendChild(createIconSvg("toggle-hero"));
    playBtn.addEventListener("click", () => {
      if (primary.supported) {
        sendAction("toggle");
      } else if (typeof chrome !== "undefined" && chrome.tabs) {
        saveRememberedTabId(primary.tab.id);
        chrome.tabs.update(primary.tab.id, { muted: !primary.isMuted }, () => {
          void chrome.runtime.lastError;
          refreshMusic();
        });
      }
    });
    transport.appendChild(playBtn);

    if (primary.supported && primary.canNext) {
      const nextBtn = document.createElement("button");
      nextBtn.type = "button";
      nextBtn.className = "music-ctrl-btn";
      nextBtn.title = "Следующий трек";
      nextBtn.setAttribute("aria-label", "Следующий трек");
      nextBtn.appendChild(createIconSvg("next"));
      nextBtn.addEventListener("click", () => sendAction("next"));
      transport.appendChild(nextBtn);
    }

    deck.appendChild(transport);

    let repeatBtn = null;
    if (primary.canRepeat) {
      repeatBtn = document.createElement("button");
      repeatBtn.type = "button";
      repeatBtn.className = "music-ctrl-btn";
      repeatBtn.title = "Повтор";
      repeatBtn.setAttribute("aria-label", "Повтор трека");
      repeatBtn.appendChild(createIconSvg("repeat"));
      repeatBtn.addEventListener("click", () => sendAction("repeat"));
      deck.appendChild(repeatBtn);
    } else {
      const focusBtn = document.createElement("button");
      focusBtn.type = "button";
      focusBtn.className = "music-ctrl-btn";
      focusBtn.title = "Перейти на вкладку";
      focusBtn.setAttribute("aria-label", `Перейти на вкладку ${primary.service}`);
      focusBtn.appendChild(createIconSvg("external"));
      focusBtn.addEventListener("click", () => focusMediaTab(primary.tab));
      deck.appendChild(focusBtn);
    }

    container.appendChild(deck);

    const volRow = document.createElement("div");
    volRow.className = "music-volume-row";

    const muteBtn = document.createElement("button");
    muteBtn.type = "button";
    muteBtn.className = "music-ctrl-btn";
    muteBtn.appendChild(createIconSvg("sound"));
    muteBtn.addEventListener("click", async () => {
      saveRememberedTabId(primary.tab.id);
      const nextMuted = !primary.isMuted;
      if (primary.supported) {
        await runTabMediaAction(primary.tab.id, "volume", nextMuted ? 0 : Math.max(0.5, (liveVolumePct || 75) / 100));
      }
      if (typeof chrome !== "undefined" && chrome.tabs) {
        chrome.tabs.update(primary.tab.id, { muted: nextMuted }, () => {
          void chrome.runtime.lastError;
          refreshMusic();
        });
      } else {
        refreshMusic();
      }
    });

    let volInput = null;
    let volLabelEl = null;
    if (primary.supported) {
      volInput = document.createElement("input");
      volInput.type = "range";
      volInput.className = "music-range";
      volInput.min = "0";
      volInput.max = "100";
      volInput.value = String(liveVolumePct);
      volInput.setAttribute("aria-label", "Громкость");

      volLabelEl = document.createElement("span");
      volLabelEl.className = "music-vol-label";
      volLabelEl.textContent = `${liveVolumePct}%`;

      volInput.addEventListener("pointerdown", () => { isDraggingVolume = true; });
      volInput.addEventListener("input", () => {
        isDraggingVolume = true;
        const val = Number(volInput.value);
        liveVolumePct = val;
        volLabelEl.textContent = `${val}%`;
        setRangePct(volInput, val);
        const now = Date.now();
        if (now - lastVolumeSentAt >= 75) {
          lastVolumeSentAt = now;
          runTabMediaAction(primary.tab.id, "volume", val / 100);
        }
      });
      const commitVol = async () => {
        isDraggingVolume = false;
        const val = Number(volInput.value);
        await runTabMediaAction(primary.tab.id, "volume", val / 100);
        if (typeof chrome !== "undefined" && chrome.tabs && primary.tab.mutedInfo) {
          const shouldMute = val === 0;
          if (Boolean(primary.tab.mutedInfo.muted) !== shouldMute) {
            chrome.tabs.update(primary.tab.id, { muted: shouldMute }, () => {
              void chrome.runtime.lastError;
            });
          }
        }
        setTimeout(() => refreshMusic(), 120);
      };
      volInput.addEventListener("change", commitVol);
      volInput.addEventListener("pointerup", () => { isDraggingVolume = false; });

      volRow.append(muteBtn, volInput, volLabelEl);
    } else {
      const hint = document.createElement("span");
      hint.className = "music-unsupported-note";
      hint.textContent = primary.isMuted ? "Звук выключен" : "Внешняя звуковая вкладка";
      volRow.append(muteBtn, hint);
    }

    container.appendChild(volRow);

    domRefs = {
      playBtn,
      playIconKind: "",
      shuffleBtn,
      repeatBtn,
      muteBtn,
      muteIconKind: "",
      seekInput,
      curTimeEl,
      durTimeEl,
      volInput,
      volLabelEl
    };
  }

  function renderActiveState(container, state) {
    closeLauncherPopover();
    currentState = state;
    const { primary, all } = state;

    if (!isDraggingSeek) {
      liveDurationSec = primary.duration || 0;
      liveProgressSec = primary.currentTime || 0;
    }
    if (!isDraggingVolume) {
      liveVolumePct = primary.volumePct;
    }

    const nextKey = [
      isExpanded ? "E" : "C",
      primary.tab.id,
      primary.supported ? 1 : 0,
      primary.service,
      primary.title,
      primary.artist,
      primary.artwork,
      all.length,
      primary.canPrev ? 1 : 0,
      primary.canNext ? 1 : 0,
      primary.canShuffle ? 1 : 0,
      primary.canRepeat ? 1 : 0,
      primary.canSeek ? 1 : 0
    ].join("|");

    if (nextKey !== currentRenderKey) {
      currentRenderKey = nextKey;
      if (isExpanded) {
        renderExpandedIsland(container, state);
      } else {
        renderCollapsedIsland(container, state);
      }
      if (window.AuraLiquidGlass) window.AuraLiquidGlass.refreshTargets();
    }

    updateLiveElements(primary);
    startTickTimer();
  }

  async function refreshMusic() {
    if (!activeEnabled || !activeContainer || document.hidden) return;
    const mySeq = ++refreshSeq;
    const state = await inspectCandidateTabs();
    if (mySeq !== refreshSeq || !activeEnabled || !activeContainer) return;

    if (!state.primary) {
      renderIdleState(activeContainer);
      return;
    }
    if (state.primary.isPlaying) {
      saveRememberedTabId(state.primary.tab.id);
    }
    renderActiveState(activeContainer, state);
  }

  function startPolling() {
    stopPolling();
    pollTimerId = setInterval(() => {
      if (!document.hidden && activeEnabled) refreshMusic();
    }, 3000);
  }

  function stopPolling() {
    if (pollTimerId) {
      clearInterval(pollTimerId);
      pollTimerId = null;
    }
  }

  function onTabEvent() {
    if (activeEnabled && !document.hidden) refreshMusic();
  }

  function onVisibilityChange() {
    if (document.hidden) {
      stopPolling();
      stopTickTimer();
    } else if (activeEnabled) {
      refreshMusic();
      startPolling();
    }
  }

  function bindGlobalListeners() {
    if (listenersBound) return;
    listenersBound = true;
    document.addEventListener("visibilitychange", onVisibilityChange);
    if (typeof chrome !== "undefined" && chrome.tabs) {
      if (chrome.tabs.onUpdated) chrome.tabs.onUpdated.addListener(onTabEvent);
      if (chrome.tabs.onRemoved) chrome.tabs.onRemoved.addListener(onTabEvent);
      if (chrome.tabs.onActivated) chrome.tabs.onActivated.addListener(onTabEvent);
    }
  }

  function unbindGlobalListeners() {
    if (!listenersBound) return;
    listenersBound = false;
    document.removeEventListener("visibilitychange", onVisibilityChange);
    if (typeof chrome !== "undefined" && chrome.tabs) {
      if (chrome.tabs.onUpdated) chrome.tabs.onUpdated.removeListener(onTabEvent);
      if (chrome.tabs.onRemoved) chrome.tabs.onRemoved.removeListener(onTabEvent);
      if (chrome.tabs.onActivated) chrome.tabs.onActivated.removeListener(onTabEvent);
    }
  }

  async function renderMusic(container, config) {
    activeContainer = container;
    activeEnabled = Boolean(config && config.widgets && config.widgets.music !== false);
    if (!container) return;

    if (!activeEnabled) {
      ++refreshSeq;
      stopPolling();
      stopTickTimer();
      isExpanded = false;
      currentState = null;
      currentRenderKey = "";
      domRefs = null;
      detachIslandOutsideHandler();
      unbindGlobalListeners();
      closeLauncherPopover();
      container.classList.add("hidden");
      container.replaceChildren();
      if (window.AuraLiquidGlass) window.AuraLiquidGlass.refreshTargets();
      return;
    }

    container.classList.remove("hidden");
    bindGlobalListeners();
    await refreshMusic();
    startPolling();
  }

  window.AuraMusic = {
    renderMusic,
    refreshMusic,
    closeLauncherPopover,
    collapseIsland
  };
})();
