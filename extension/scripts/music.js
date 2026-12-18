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
  let renderSeq = 0;
  let tabEventTimer = null;
  let listenersBound = false;
  let launcherOutsideHandler = null;
  let launcherOutsideTimer = null;
  let islandOutsideHandler = null;
  let islandOutsideTimer = null;
  let currentState = null;
  let currentRenderKey = "";
  let liveProgressSec = 0;
  let liveDurationSec = 0;
  let liveVolumePct = 100;
  let isDraggingSeek = false;
  let isDraggingVolume = false;
  let lastVolumeSentAt = 0;
  let domRefs = null;
  let collapseAnimTimer = null;
  let widthMorphTimer = null;
  let currentLayoutKey = "";
  const coverThemeCache = new Map();
  let coverThemeSeq = 0;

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
        toggle: ["ytmusic-player-bar #play-pause-button", "#play-pause-button", "ytmusic-player-bar tp-yt-paper-icon-button.play-pause-button", "tp-yt-paper-icon-button.play-pause-button"],
        next: ["ytmusic-player-bar .next-button", ".next-button"],
        prev: ["ytmusic-player-bar .previous-button", ".previous-button"],
        shuffle: ["ytmusic-player-bar .shuffle", "ytmusic-player-bar tp-yt-paper-icon-button.shuffle", "ytmusic-player-bar yt-icon-button.shuffle", 'ytmusic-player-bar [aria-label*="Shuffle" i]', 'ytmusic-player-bar [aria-label*="Перемеш" i]', 'ytmusic-player-bar [aria-label*="случайн" i]'],
        repeat: ["ytmusic-player-bar .repeat", "ytmusic-player-bar tp-yt-paper-icon-button.repeat", "ytmusic-player-bar yt-icon-button.repeat", 'ytmusic-player-bar [aria-label*="Repeat" i]', 'ytmusic-player-bar [aria-label*="Повтор" i]'],
        title: [".title.ytmusic-player-bar"],
        artist: [".byline.ytmusic-player-bar"]
      },
      "www.youtube.com": {
        toggle: ["#movie_player .ytp-play-button", ".html5-video-player .ytp-play-button", ".ytp-play-button"],
        next: ["#movie_player .ytp-next-button", ".ytp-next-button"],
        prev: ["#movie_player .ytp-prev-button", ".ytp-prev-button"],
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
        toggle: ['[class*="PlayerBarDesktop"] [data-test-id="PAUSE_BUTTON"]', '[class*="PlayerBarDesktop"] [data-test-id="PLAY_BUTTON"]', '[data-test-id="PAUSE_BUTTON"]', '[data-test-id="PLAY_BUTTON"]', '[class*="SonataControls"] button[aria-label*="Пауза" i]', '[class*="SonataControls"] button[aria-label*="Воспроизв" i]', '[class*="PlayerBar"] button[aria-label*="Пауза" i]', '[class*="PlayerBar"] button[aria-label*="Воспроизв" i]', '[class*="PlayerBar"] button[aria-label*="Pause" i]', '[class*="PlayerBar"] button[aria-label*="Play" i]', ".player-controls__btn_play"],
        next: ['[class*="PlayerBarDesktop"] [data-test-id="NEXT_TRACK_BUTTON"]', '[data-test-id="NEXT_TRACK_BUTTON"]', '[class*="PlayerBar"] button[aria-label*="Следующ" i]', ".player-controls__btn_next"],
        prev: ['[class*="PlayerBarDesktop"] [data-test-id="PREVIOUS_TRACK_BUTTON"]', '[data-test-id="PREVIOUS_TRACK_BUTTON"]', '[class*="PlayerBar"] button[aria-label*="Предыдущ" i]', ".player-controls__btn_prev"],
        shuffle: ['[class*="PlayerBarDesktop"] [data-test-id="SHUFFLE_BUTTON"]', '[data-test-id="SHUFFLE_BUTTON"]', '[class*="PlayerBar"] button[class*="Shuffle" i]', '[class*="SonataControls"] button[class*="Shuffle" i]', '[class*="PlayerBar"] button[aria-label*="Перемеш" i]', '[class*="PlayerBar"] button[aria-label*="Случайн" i]', '[class*="PlayerBar"] button[aria-label*="Shuffle" i]', 'button[class*="Shuffle"]', 'button[aria-label*="Перемеш" i]', 'button[aria-label*="Случайн" i]'],
        repeat: ['[class*="PlayerBarDesktop"] [data-test-id="REPEAT_BUTTON"]', '[data-test-id="REPEAT_BUTTON"]', '[class*="PlayerBar"] button[class*="Repeat" i]', '[class*="SonataControls"] button[class*="Repeat" i]', '[class*="PlayerBar"] button[aria-label*="Повтор" i]', '[class*="PlayerBar"] button[aria-label*="Repeat" i]', 'button[class*="Repeat"]', 'button[aria-label*="Повтор" i]'],
        title: ['[class*="PlayerBarTitle_title"]', ".track__title"],
        artist: ['[class*="PlayerBarTitle_artists"]', ".track__artists"]
      },
      "music.yandex.com": {
        toggle: ['[class*="PlayerBarDesktop"] [data-test-id="PAUSE_BUTTON"]', '[class*="PlayerBarDesktop"] [data-test-id="PLAY_BUTTON"]', '[data-test-id="PAUSE_BUTTON"]', '[data-test-id="PLAY_BUTTON"]', '[class*="SonataControls"] button[aria-label*="Пауза" i]', '[class*="SonataControls"] button[aria-label*="Воспроизв" i]', '[class*="PlayerBar"] button[aria-label*="Пауза" i]', '[class*="PlayerBar"] button[aria-label*="Воспроизв" i]', '[class*="PlayerBar"] button[aria-label*="Pause" i]', '[class*="PlayerBar"] button[aria-label*="Play" i]', ".player-controls__btn_play"],
        next: ['[class*="PlayerBarDesktop"] [data-test-id="NEXT_TRACK_BUTTON"]', '[data-test-id="NEXT_TRACK_BUTTON"]', '[class*="PlayerBar"] button[aria-label*="Следующ" i]', ".player-controls__btn_next"],
        prev: ['[class*="PlayerBarDesktop"] [data-test-id="PREVIOUS_TRACK_BUTTON"]', '[data-test-id="PREVIOUS_TRACK_BUTTON"]', '[class*="PlayerBar"] button[aria-label*="Предыдущ" i]', ".player-controls__btn_prev"],
        shuffle: ['[class*="PlayerBarDesktop"] [data-test-id="SHUFFLE_BUTTON"]', '[data-test-id="SHUFFLE_BUTTON"]', '[class*="PlayerBar"] button[class*="Shuffle" i]', '[class*="SonataControls"] button[class*="Shuffle" i]', '[class*="PlayerBar"] button[aria-label*="Перемеш" i]', '[class*="PlayerBar"] button[aria-label*="Случайн" i]', '[class*="PlayerBar"] button[aria-label*="Shuffle" i]', 'button[class*="Shuffle"]', 'button[aria-label*="Перемеш" i]', 'button[aria-label*="Случайн" i]'],
        repeat: ['[class*="PlayerBarDesktop"] [data-test-id="REPEAT_BUTTON"]', '[data-test-id="REPEAT_BUTTON"]', '[class*="PlayerBar"] button[class*="Repeat" i]', '[class*="SonataControls"] button[class*="Repeat" i]', '[class*="PlayerBar"] button[aria-label*="Повтор" i]', '[class*="PlayerBar"] button[aria-label*="Repeat" i]', 'button[class*="Repeat"]', 'button[aria-label*="Повтор" i]'],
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
        toggle: [".audio_page_player_play", ".audio_page_player_btn_play", ".top_audio_player_play", '[data-testid="audio-player-play-pause"]', '[data-testid="audio-player-play"]', '[data-testid="audio-player-pause"]', '[class*="AudioPlayer"] button[aria-label*="Пауза" i]', '[class*="AudioPlayer"] button[aria-label*="Приостановить" i]', '[class*="AudioPlayer"] button[aria-label*="Воспроизвести" i]', '[class*="TopAudioPlayer"] button[aria-label*="Пауза" i]', '[class*="TopAudioPlayer"] button[aria-label*="Приостановить" i]', '[class*="TopAudioPlayer"] button[aria-label*="Воспроизвести" i]'],
        next: [".audio_page_player_next", ".audio_page_player_btn_next", ".top_audio_player_next", '[data-testid="audio-player-next"]', '[class*="AudioPlayer"] button[aria-label*="Следующ" i]'],
        prev: [".audio_page_player_prev", ".audio_page_player_btn_prev", ".top_audio_player_prev", '[data-testid="audio-player-prev"]', '[class*="AudioPlayer"] button[aria-label*="Предыдущ" i]'],
        shuffle: [".audio_page_player_btn_shuffle", ".audio_page_player_shuffle", '[data-testid="audio-player-shuffle"]', '[class*="AudioPlayer"] [data-testid*="shuffle" i]', '[class*="AudioPlayer"] button[class*="shuffle" i]', '[class*="AudioPlayer"] button[aria-label*="Перемеш" i]', '[class*="AudioPlayer"] button[aria-label*="Случайн" i]', '[data-action*="shuffle" i]'],
        repeat: [".audio_page_player_btn_repeat", ".audio_page_player_repeat", '[data-testid="audio-player-repeat"]', '[class*="AudioPlayer"] [data-testid*="repeat" i]', '[class*="AudioPlayer"] button[class*="repeat" i]', '[class*="AudioPlayer"] button[aria-label*="Повтор" i]', '[data-action*="repeat" i]'],
        title: [".audio_page_player_title_song", ".top_audio_player_title", '[data-testid="audio-player-title"]'],
        artist: [".audio_page_player_title_performer", '[data-testid="audio-player-performer"]']
      },
      "vk.ru": {
        toggle: [".audio_page_player_play", ".audio_page_player_btn_play", ".top_audio_player_play", '[data-testid="audio-player-play-pause"]', '[data-testid="audio-player-play"]', '[data-testid="audio-player-pause"]', '[class*="AudioPlayer"] button[aria-label*="Пауза" i]', '[class*="AudioPlayer"] button[aria-label*="Приостановить" i]', '[class*="AudioPlayer"] button[aria-label*="Воспроизвести" i]', '[class*="TopAudioPlayer"] button[aria-label*="Пауза" i]', '[class*="TopAudioPlayer"] button[aria-label*="Приостановить" i]', '[class*="TopAudioPlayer"] button[aria-label*="Воспроизвести" i]'],
        next: [".audio_page_player_next", ".audio_page_player_btn_next", ".top_audio_player_next", '[data-testid="audio-player-next"]', '[class*="AudioPlayer"] button[aria-label*="Следующ" i]'],
        prev: [".audio_page_player_prev", ".audio_page_player_btn_prev", ".top_audio_player_prev", '[data-testid="audio-player-prev"]', '[class*="AudioPlayer"] button[aria-label*="Предыдущ" i]'],
        shuffle: [".audio_page_player_btn_shuffle", ".audio_page_player_shuffle", '[data-testid="audio-player-shuffle"]', '[class*="AudioPlayer"] [data-testid*="shuffle" i]', '[class*="AudioPlayer"] button[class*="shuffle" i]', '[class*="AudioPlayer"] button[aria-label*="Перемеш" i]', '[class*="AudioPlayer"] button[aria-label*="Случайн" i]', '[data-action*="shuffle" i]'],
        repeat: [".audio_page_player_btn_repeat", ".audio_page_player_repeat", '[data-testid="audio-player-repeat"]', '[class*="AudioPlayer"] [data-testid*="repeat" i]', '[class*="AudioPlayer"] button[class*="repeat" i]', '[class*="AudioPlayer"] button[aria-label*="Повтор" i]', '[data-action*="repeat" i]'],
        title: [".audio_page_player_title_song", ".top_audio_player_title", '[data-testid="audio-player-title"]'],
        artist: [".audio_page_player_title_performer", '[data-testid="audio-player-performer"]']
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

    function isElementEnabled(el) {
      if (!el) return false;
      if (el.disabled) return false;
      if (el.getAttribute("aria-disabled") === "true") return false;
      return true;
    }

    function isElementVisible(el) {
      if (!el) return false;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const cs = getComputedStyle(el);
      return cs.display !== "none" && cs.visibility !== "hidden";
    }

    function findControl(list) {
      if (!Array.isArray(list)) return null;
      let hiddenFallback = null;
      for (const sel of list) {
        let nodes = [];
        try {
          nodes = document.querySelectorAll(sel);
        } catch (_) {
          continue;
        }
        for (const el of nodes) {
          if (!isElementEnabled(el)) continue;
          if (isElementVisible(el)) return el;
          if (!hiddenFallback) hiddenFallback = el;
        }
      }
      return hiddenFallback;
    }

    function resolveClickableTarget(el) {
      if (!el) return null;
      const tag = (el.tagName || "").toLowerCase();
      if (tag === "button" || tag === "a") return el;
      const inner = el.querySelector("button, [role='button']");
      if (inner && isElementEnabled(inner)) return inner;
      if (el.shadowRoot) {
        const shadowBtn = el.shadowRoot.querySelector("button, [role='button']");
        if (shadowBtn && isElementEnabled(shadowBtn)) return shadowBtn;
      }
      return el;
    }

    function triggerControlClick(el) {
      const target = resolveClickableTarget(el);
      if (!target) return false;
      if (typeof target.click === "function") {
        target.click();
      } else {
        target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
      }
      return true;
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

    function isControlActive(btn, kind) {
      if (host === "music.youtube.com" && kind === "repeat") {
        const bar = document.querySelector("ytmusic-player-bar");
        const mode = bar ? (bar.getAttribute("repeat-mode") || "").toUpperCase() : "";
        if (mode === "ALL" || mode === "ONE") return true;
        if (mode === "NONE") return false;
      }
      const candidates = [btn, resolveClickableTarget(btn)].filter(Boolean);
      for (const el of candidates) {
        const ariaChecked = el.getAttribute("aria-checked");
        const ariaPressed = el.getAttribute("aria-pressed");
        if (ariaChecked === "true" || ariaChecked === "mixed" || ariaPressed === "true" || ariaPressed === "mixed") return true;
        if (ariaChecked === "false" || ariaPressed === "false") return false;
        if (el.getAttribute("data-active") === "true") return true;
        const cls = typeof el.className === "string" ? el.className.toLowerCase() : "";
        if (
          cls.includes("--active") ||
          cls.includes("_active") ||
          cls.includes("_on") ||
          cls.includes("--on") ||
          cls.includes("btn_on") ||
          cls.includes("m-active") ||
          cls.includes("m-shuffling") ||
          cls.includes("m-one") ||
          cls.includes("m-all") ||
          cls.includes("shuffle--enabled") ||
          cls.includes("shuffle-active") ||
          cls.includes("repeat-active")
        ) {
          return true;
        }
        if (/\b(active|enabled|on)\b/.test(cls) && !/\boff\b/.test(cls)) return true;
      }
      return false;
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

    let vkAp = null;
    let vkImpl = null;
    if (host === "vk.com" || host === "vk.ru") {
      try {
        vkAp = typeof window.getAudioPlayer === "function" ? window.getAudioPlayer() : (window.ap || null);
        vkImpl = vkAp && vkAp._impl ? vkAp._impl : vkAp;
      } catch (_) {
        vkAp = null;
        vkImpl = null;
      }
    }

    function readVkFlag(kind) {
      if (!vkAp && !vkImpl) return false;
      try {
        const getters = kind === "shuffle"
          ? ["isShuffle", "isShuffled"]
          : ["isRepeat", "isRepeated", "isRepeatCurrentAudio", "isRepeatAll"];
        for (const obj of [vkAp, vkImpl]) {
          if (!obj) continue;
          for (const g of getters) {
            if (typeof obj[g] === "function" && obj[g]()) return true;
          }
          if (typeof obj.getOption === "function") {
            const val = obj.getOption(kind);
            if (val !== undefined) return Boolean(val);
          }
        }
        const propKeys = kind === "shuffle" ? ["_isShuffle", "_shuffle"] : ["_isRepeat", "_repeat"];
        for (const obj of [vkAp, vkImpl]) {
          if (!obj) continue;
          for (const pk of propKeys) {
            if (typeof obj[pk] === "boolean") return obj[pk];
          }
        }
      } catch (_) {}
      return false;
    }

    function invokeVkShuffleOrRepeat(kind) {
      const methods = kind === "shuffle"
        ? ["toggleShuffle", "toggleRandom", "shuffle"]
        : ["toggleRepeat", "toggleRepeatCurrentAudio", "repeat"];
      for (const obj of [vkAp, vkImpl]) {
        if (!obj) continue;
        for (const m of methods) {
          if (typeof obj[m] === "function") {
            obj[m]();
            return true;
          }
        }
      }
      const setter = kind === "shuffle" ? "setShuffle" : "setRepeat";
      const nextVal = !readVkFlag(kind);
      for (const obj of [vkAp, vkImpl]) {
        if (obj && typeof obj[setter] === "function") {
          obj[setter](nextVal);
          return true;
        }
      }
      return false;
    }

    function hasVkShuffleOrRepeat(kind) {
      const methods = kind === "shuffle"
        ? ["toggleShuffle", "toggleRandom", "setShuffle", "shuffle"]
        : ["toggleRepeat", "toggleRepeatCurrentAudio", "setRepeat", "repeat"];
      for (const obj of [vkAp, vkImpl]) {
        if (!obj) continue;
        for (const m of methods) {
          if (typeof obj[m] === "function") return true;
        }
      }
      return false;
    }

    function readVkDuration() {
      if (!vkAp) return 0;
      try {
        if (typeof vkAp.getCurrentDuration === "function") {
          const d = Number(vkAp.getCurrentDuration());
          if (Number.isFinite(d) && d > 0) return d;
        }
        if (typeof vkAp.getCurrentAudio === "function") {
          const cur = vkAp.getCurrentAudio();
          if (Array.isArray(cur) && Number.isFinite(Number(cur[5])) && Number(cur[5]) > 0) {
            return Number(cur[5]);
          }
          if (cur && typeof cur === "object" && Number.isFinite(Number(cur.duration)) && Number(cur.duration) > 0) {
            return Number(cur.duration);
          }
        }
      } catch (_) {}
      return 0;
    }

    if (action === "toggle" || action === "next" || action === "prev" || action === "shuffle" || action === "repeat") {
      const btn = findControl(site[action]);
      if (btn && (isElementVisible(btn) || !vkAp)) {
        triggerControlClick(btn);
      } else if (vkAp) {
        try {
          if (action === "toggle") {
            if (typeof vkAp.isPlaying === "function" && vkAp.isPlaying() && typeof vkAp.pause === "function") {
              vkAp.pause();
            } else if (typeof vkAp.play === "function") {
              vkAp.play();
            }
          } else if (action === "next" && typeof vkAp.playNext === "function") {
            vkAp.playNext();
          } else if (action === "prev" && typeof vkAp.playPrev === "function") {
            vkAp.playPrev();
          } else if (action === "shuffle") {
            invokeVkShuffleOrRepeat("shuffle");
          } else if (action === "repeat") {
            invokeVkShuffleOrRepeat("repeat");
          }
        } catch (_) {}
      } else if (btn) {
        triggerControlClick(btn);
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
      } else if (vkAp && typeof vkAp.seek === "function") {
        const vkDur = readVkDuration();
        if (vkDur > 0) {
          try {
            vkAp.seek(Math.max(0, Math.min(1, value / vkDur)));
          } catch (_) {}
        }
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
      if (vkAp && typeof vkAp.setVolume === "function") {
        try {
          vkAp.setVolume(vol);
        } catch (_) {}
      }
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
    if (vkAp && typeof vkAp.getCurrentAudio === "function" && (!title || !artist || !artwork)) {
      try {
        const cur = vkAp.getCurrentAudio();
        if (Array.isArray(cur)) {
          if (!title && cur[3]) title = String(cur[3]).trim();
          if (!artist && cur[4]) artist = String(cur[4]).trim();
          if (!artwork && typeof cur[14] === "string" && cur[14]) {
            const firstImg = cur[14].split(",")[0].trim();
            if (/^https?:\/\//i.test(firstImg)) artwork = firstImg;
          }
        } else if (cur && typeof cur === "object") {
          if (!title && cur.title) title = String(cur.title).trim();
          if (!artist && (cur.performer || cur.artist)) artist = String(cur.performer || cur.artist).trim();
          if (!artwork && (cur.thumb || cur.coverUrl_p || cur.coverUrl)) {
            artwork = String(cur.thumb || cur.coverUrl_p || cur.coverUrl);
          }
        }
      } catch (_) {}
    }

    let isPlaying = false;
    let hasDefinitePlayState = false;
    if (media && !media.paused && !media.ended) {
      isPlaying = true;
      hasDefinitePlayState = true;
    } else if (vkAp && typeof vkAp.isPlaying === "function") {
      hasDefinitePlayState = true;
      try {
        isPlaying = Boolean(vkAp.isPlaying());
      } catch (_) {}
    }
    if (!isPlaying && ms && ms.playbackState === "playing") {
      isPlaying = true;
      hasDefinitePlayState = true;
    }
    if (!isPlaying && toggleBtn) {
      const innerToggle = resolveClickableTarget(toggleBtn) || toggleBtn;
      const tid = toggleBtn.getAttribute("data-test-id") || toggleBtn.getAttribute("data-testid") || innerToggle.getAttribute("data-test-id") || innerToggle.getAttribute("data-testid") || "";
      const label = (
        innerToggle.getAttribute("aria-label") ||
        innerToggle.getAttribute("title") ||
        toggleBtn.getAttribute("aria-label") ||
        toggleBtn.getAttribute("title") ||
        ""
      ).toLowerCase();
      if (
        tid === "PAUSE_BUTTON" ||
        tid === "play_button_pause" ||
        toggleBtn.classList.contains("playing") ||
        label.includes("pause") ||
        label.includes("пауза") ||
        label.includes("приостановить")
      ) {
        isPlaying = true;
        hasDefinitePlayState = true;
      } else if (
        tid === "PLAY_BUTTON" ||
        tid === "play_button_play" ||
        label.includes("play") ||
        label.includes("воспроизв")
      ) {
        hasDefinitePlayState = true;
      }
    }
    if (!hasDefinitePlayState && media && (media.currentSrc || media.readyState > 0)) {
      hasDefinitePlayState = true;
      isPlaying = !media.paused && !media.ended;
    }

    let duration = media && Number.isFinite(media.duration) && media.duration > 0 ? media.duration : 0;
    let currentTime = media && Number.isFinite(media.currentTime) && media.currentTime >= 0 ? media.currentTime : 0;
    if (!duration && vkAp) {
      duration = readVkDuration();
      if (duration > 0 && typeof vkAp.getCurrentProgress === "function") {
        try {
          const p = Number(vkAp.getCurrentProgress());
          if (Number.isFinite(p) && p >= 0) {
            currentTime = p <= 1 ? p * duration : Math.min(duration, p);
          }
        } catch (_) {}
      }
    }
    if (!duration && host === "open.spotify.com") {
      const posEl = document.querySelector('[data-testid="playback-position"]');
      const durEl = document.querySelector('[data-testid="playback-duration"]');
      const d = parseClockText(durEl && durEl.textContent);
      const p = parseClockText(posEl && posEl.textContent);
      if (Number.isFinite(d) && d > 0) duration = d;
      if (Number.isFinite(p) && p >= 0) currentTime = p;
    }

    let volume = media && typeof media.volume === "number" ? media.volume : 1;
    if (!media && vkAp && typeof vkAp.getVolume === "function") {
      try {
        const v = Number(vkAp.getVolume());
        if (Number.isFinite(v)) volume = Math.max(0, Math.min(1, v));
      } catch (_) {}
    }
    const isMediaMuted = Boolean(media && media.muted) || volume === 0;
    const hasMedia = Boolean(meta || media || toggleBtn || vkAp);

    let shuffleActive = isControlActive(shuffleBtn, "shuffle");
    let repeatActive = isControlActive(repeatBtn, "repeat");
    if (vkAp) {
      if (!shuffleBtn || !shuffleActive) shuffleActive = readVkFlag("shuffle") || shuffleActive;
      if (!repeatBtn || !repeatActive) repeatActive = readVkFlag("repeat") || repeatActive;
    }

    return {
      title,
      artist,
      artwork,
      isPlaying,
      hasDefinitePlayState,
      hasMedia,
      canToggle: Boolean(toggleBtn || media || (vkAp && typeof vkAp.play === "function")),
      canNext: Boolean(nextBtn || (vkAp && typeof vkAp.playNext === "function")),
      canPrev: Boolean(prevBtn || (vkAp && typeof vkAp.playPrev === "function")),
      canShuffle: Boolean(shuffleBtn || hasVkShuffleOrRepeat("shuffle")),
      shuffleActive,
      canRepeat: Boolean(repeatBtn || hasVkShuffleOrRepeat("repeat")),
      repeatActive,
      canSeek: Boolean(duration > 0),
      currentTime,
      duration,
      volume,
      isMediaMuted
    };
  }

  async function runTabMediaAction(tabId, action, value, urlStr) {
    if (typeof chrome === "undefined" || !chrome.scripting || !chrome.scripting.executeScript) {
      return null;
    }
    const host = urlStr ? parseHost(urlStr) : "";
    const world = host === "vk.com" || host === "vk.ru" ? "MAIN" : "ISOLATED";
    try {
      const res = await chrome.scripting.executeScript({
        target: { tabId },
        world,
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
        meta = await runTabMediaAction(t.id, "inspect", undefined, t.url);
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
      const rawVol = meta && typeof meta.volume === "number" && Number.isFinite(meta.volume)
        ? Math.max(0, Math.min(1, meta.volume))
        : 1;
      const safeDuration = meta && typeof meta.duration === "number" && Number.isFinite(meta.duration) && meta.duration > 0
        ? meta.duration
        : 0;
      const rawCurTime = meta && typeof meta.currentTime === "number" && Number.isFinite(meta.currentTime) && meta.currentTime >= 0
        ? meta.currentTime
        : 0;
      const safeCurrentTime = safeDuration > 0 ? Math.min(safeDuration, rawCurTime) : rawCurTime;
      const effectiveMuted = tabMuted || Boolean(meta && meta.isMediaMuted) || rawVol === 0;

      inspected.push({
        tab: t,
        supported,
        service: getServiceName(t.url),
        title: cleanTitle || getServiceName(t.url),
        artist: cleanArtist,
        artwork: safeArt || fallbackIcon,
        hasRichArt: Boolean(safeArt),
        isPlaying: meta && meta.hasDefinitePlayState ? Boolean(meta.isPlaying) : Boolean(t.audible || (meta && meta.isPlaying)),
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
        currentTime: safeCurrentTime,
        duration: safeDuration
      });
    }

    if (!inspected.length) return { primary: null, all: [] };

    inspected.sort((a, b) => {
      if (a.tab.id === rememberedId && b.tab.id !== rememberedId) return -1;
      if (b.tab.id === rememberedId && a.tab.id !== rememberedId) return 1;
      if (a.isPlaying !== b.isPlaying) return a.isPlaying ? -1 : 1;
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
    let closed = false;
    const pop = document.getElementById("music-launcher-popover");
    if (pop && !pop.classList.contains("hidden") && !pop.classList.contains("is-closing")) {
      closed = true;
    }
    if (window.AuraUI) window.AuraUI.hideEl(pop, 180);
    else if (pop) pop.classList.add("hidden");
    if (launcherOutsideTimer) {
      clearTimeout(launcherOutsideTimer);
      launcherOutsideTimer = null;
    }
    if (launcherOutsideHandler) {
      document.removeEventListener("mousedown", launcherOutsideHandler);
      launcherOutsideHandler = null;
    }
    return closed;
  }

  function toggleLauncherPopover(anchorEl) {
    const pop = document.getElementById("music-launcher-popover");
    if (!pop) return;
    if (!pop.classList.contains("hidden") && !pop.classList.contains("is-closing")) {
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

    if (window.AuraUI) window.AuraUI.showEl(pop);
    else pop.classList.remove("hidden");
    if (window.AuraLiquidGlass) window.AuraLiquidGlass.refreshTargets();
    if (launcherOutsideTimer) {
      clearTimeout(launcherOutsideTimer);
      launcherOutsideTimer = null;
    }
    if (launcherOutsideHandler) document.removeEventListener("mousedown", launcherOutsideHandler);
    launcherOutsideHandler = (e) => {
      if (!pop.contains(e.target) && (!anchorEl || !anchorEl.contains(e.target))) {
        closeLauncherPopover();
      }
    };
    launcherOutsideTimer = setTimeout(() => {
      launcherOutsideTimer = null;
      if (launcherOutsideHandler) document.addEventListener("mousedown", launcherOutsideHandler);
    }, 0);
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
    if (islandOutsideTimer) {
      clearTimeout(islandOutsideTimer);
      islandOutsideTimer = null;
    }
    if (islandOutsideHandler) {
      document.removeEventListener("mousedown", islandOutsideHandler);
      islandOutsideHandler = null;
    }
  }

  function attachIslandOutsideHandler() {
    detachIslandOutsideHandler();
    islandOutsideHandler = (e) => {
      const pop = document.getElementById("music-launcher-popover");
      const path = typeof e.composedPath === "function" ? e.composedPath() : [];
      if (
        (activeContainer && (activeContainer.contains(e.target) || path.includes(activeContainer))) ||
        (pop && (pop.contains(e.target) || path.includes(pop)))
      ) {
        return;
      }
      collapseIsland();
    };
    islandOutsideTimer = setTimeout(() => {
      islandOutsideTimer = null;
      if (islandOutsideHandler) document.addEventListener("mousedown", islandOutsideHandler);
    }, 0);
  }

  function collapseIsland() {
    if (!isExpanded) return false;
    detachIslandOutsideHandler();
    if (collapseAnimTimer) {
      clearTimeout(collapseAnimTimer);
      collapseAnimTimer = null;
    }
    const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || !activeContainer) {
      isExpanded = false;
      currentRenderKey = "";
      currentLayoutKey = "";
      if (currentState && currentState.primary && activeContainer && activeEnabled) {
        renderActiveState(activeContainer, currentState);
      }
      return true;
    }
    activeContainer.classList.add("is-collapsing");
    collapseAnimTimer = setTimeout(() => {
      collapseAnimTimer = null;
      isExpanded = false;
      currentRenderKey = "";
      currentLayoutKey = "";
      if (activeContainer) activeContainer.classList.remove("is-collapsing");
      if (currentState && currentState.primary && activeContainer && activeEnabled) {
        renderActiveState(activeContainer, currentState);
      }
    }, 170);
    return true;
  }

  function expandIsland() {
    if (widthMorphTimer) {
      clearTimeout(widthMorphTimer);
      widthMorphTimer = null;
    }
    if (collapseAnimTimer) {
      clearTimeout(collapseAnimTimer);
      collapseAnimTimer = null;
      if (activeContainer) activeContainer.classList.remove("is-collapsing");
    }
    if (isExpanded) return;
    isExpanded = true;
    closeLauncherPopover();
    attachIslandOutsideHandler();
    if (currentState && currentState.primary && activeContainer && activeEnabled) {
      renderActiveState(activeContainer, currentState);
    }
    refreshMusic();
  }

  function clearCoverTheme(container) {
    coverThemeSeq += 1;
    if (!container) return;
    container.classList.remove("is-cover-themed");
    container.style.removeProperty("--music-cover-rgb");
  }

  function extractAccentRgbFromImage(img) {
    const size = 20;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;
    let bestScore = -1;
    let bestR = 0;
    let bestG = 0;
    let bestB = 0;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let sumCount = 0;

    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      if (max < 24 || min > 236) continue;
      sumR += r;
      sumG += g;
      sumB += b;
      sumCount += 1;
      const sat = (max - min) / 255;
      const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const lumaBonus = 1 - Math.abs(luma - 0.56);
      const score = sat * 2.2 + lumaBonus * 0.45;
      if (score > bestScore) {
        bestScore = score;
        bestR = r;
        bestG = g;
        bestB = b;
      }
    }

    if (bestScore < 0) {
      if (!sumCount) return null;
      bestR = sumR / sumCount;
      bestG = sumG / sumCount;
      bestB = sumB / sumCount;
    }

    const rN = bestR / 255;
    const gN = bestG / 255;
    const bN = bestB / 255;
    const max = Math.max(rN, gN, bN);
    const min = Math.min(rN, gN, bN);
    const d = max - min;
    let h = 0;
    const l = (max + min) / 2;
    let s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    if (d !== 0) {
      if (max === rN) h = ((gN - bN) / d + (gN < bN ? 6 : 0)) / 6;
      else if (max === gN) h = ((bN - rN) / d + 2) / 6;
      else h = ((rN - gN) / d + 4) / 6;
    }
    if (s > 0.08) s = Math.max(0.45, Math.min(0.86, s * 1.15));
    const normL = Math.max(0.52, Math.min(0.68, l));
    const q = normL < 0.5 ? normL * (1 + s) : normL + s - normL * s;
    const p = 2 * normL - q;
    const hue2rgb = (t) => {
      let x = t;
      if (x < 0) x += 1;
      if (x > 1) x -= 1;
      if (x < 1 / 6) return p + (q - p) * 6 * x;
      if (x < 1 / 2) return q;
      if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
      return p;
    };
    const outR = s === 0 ? normL : hue2rgb(h + 1 / 3);
    const outG = s === 0 ? normL : hue2rgb(h);
    const outB = s === 0 ? normL : hue2rgb(h - 1 / 3);
    return `${Math.round(outR * 255)}, ${Math.round(outG * 255)}, ${Math.round(outB * 255)}`;
  }

  function applyCoverTheme(container, primary) {
    if (!container || !primary || !primary.hasRichArt || !primary.artwork) {
      clearCoverTheme(container);
      return;
    }
    const url = primary.artwork;
    const cached = coverThemeCache.get(url);
    if (cached !== undefined) {
      if (cached) {
        container.style.setProperty("--music-cover-rgb", cached);
        container.classList.add("is-cover-themed");
      } else {
        clearCoverTheme(container);
      }
      return;
    }
    const mySeq = ++coverThemeSeq;
    const sampler = new Image();
    sampler.crossOrigin = "anonymous";
    sampler.referrerPolicy = "no-referrer";
    sampler.onload = () => {
      try {
        const rgb = extractAccentRgbFromImage(sampler);
        if (coverThemeCache.size >= 40) {
          const oldest = coverThemeCache.keys().next().value;
          if (oldest) coverThemeCache.delete(oldest);
        }
        coverThemeCache.set(url, rgb || "");
        if (mySeq !== coverThemeSeq || !container.isConnected) return;
        if (rgb) {
          container.style.setProperty("--music-cover-rgb", rgb);
          container.classList.add("is-cover-themed");
        } else {
          clearCoverTheme(container);
        }
      } catch (_) {
        coverThemeCache.set(url, "");
        if (mySeq === coverThemeSeq) clearCoverTheme(container);
      }
    };
    sampler.onerror = () => {
      coverThemeCache.set(url, "");
      if (mySeq === coverThemeSeq) clearCoverTheme(container);
    };
    sampler.src = url;
  }

  function renderIdleState(container) {
    isExpanded = false;
    isDraggingSeek = false;
    isDraggingVolume = false;
    detachIslandOutsideHandler();
    clearCoverTheme(container);
    if (widthMorphTimer) {
      clearTimeout(widthMorphTimer);
      widthMorphTimer = null;
    }
    container.style.width = "";
    currentState = null;
    currentRenderKey = "";
    currentLayoutKey = "";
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
      domRefs.seekInput.value = String(pos);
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
      domRefs.volLabelEl.textContent = `${Math.round(liveVolumePct)}%`;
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

  function setArtButtonMedia(artBtn, primary, isLarge) {
    artBtn.replaceChildren();
    artBtn.title = `Перейти к треку (${primary.service})`;
    artBtn.setAttribute("aria-label", `Перейти на вкладку ${primary.service}`);
    if (primary.artwork) {
      const img = document.createElement("img");
      img.alt = "";
      img.referrerPolicy = "no-referrer";
      img.src = primary.artwork;
      img.addEventListener("error", () => {
        artBtn.replaceChildren(createIconSvg("note"));
      });
      artBtn.appendChild(img);
    } else {
      artBtn.appendChild(createIconSvg("note"));
    }
    if (isLarge) {
      const badge = document.createElement("span");
      badge.className = "music-art-link-badge";
      badge.setAttribute("aria-hidden", "true");
      badge.appendChild(createIconSvg("external"));
      artBtn.appendChild(badge);
    }
  }

  function makeArtButton(primary, clsName, isLarge) {
    const artBtn = document.createElement("button");
    artBtn.type = "button";
    artBtn.className = `${clsName} music-art-btn`;
    artBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      focusMediaTab(primary.tab);
    });
    setArtButtonMedia(artBtn, primary, isLarge);
    return artBtn;
  }

  function renderCollapsedIsland(container, state) {
    const { primary } = state;
    isDraggingSeek = false;
    isDraggingVolume = false;
    if (widthMorphTimer) {
      clearTimeout(widthMorphTimer);
      widthMorphTimer = null;
    }
    container.className = `music-widget is-collapsed${primary.isPlaying ? " is-playing" : ""}${container.classList.contains("is-cover-themed") ? " is-cover-themed" : ""}`;
    container.style.width = "";
    container.replaceChildren();

    const artBtn = makeArtButton(primary, "music-art-wrap", false);

    const triggerBtn = document.createElement("button");
    triggerBtn.type = "button";
    triggerBtn.className = "music-island-trigger";
    triggerBtn.title = "Развернуть плеер";
    triggerBtn.setAttribute("aria-label", `${primary.title} — развернуть плеер`);
    triggerBtn.setAttribute("aria-expanded", "false");
    triggerBtn.addEventListener("click", expandIsland);

    const meta = document.createElement("span");
    meta.className = "music-meta";
    const titleEl = document.createElement("span");
    titleEl.className = "music-title";
    titleEl.textContent = primary.title;
    meta.appendChild(titleEl);
    const subEl = document.createElement("span");
    subEl.className = "music-sub";
    if (primary.artist || primary.service) {
      subEl.textContent = primary.artist || primary.service;
    } else {
      subEl.classList.add("hidden");
    }
    meta.appendChild(subEl);

    const eq = createEqualizerEl();
    triggerBtn.append(meta, eq);

    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "music-ctrl-btn music-ring-btn";
    const ring = createProgressRingSvg();
    playBtn.append(createIconSvg("play"), ring.svg);

    playBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      saveRememberedTabId(primary.tab.id);
      if (primary.supported) {
        const res = await runTabMediaAction(primary.tab.id, "toggle", undefined, primary.tab.url);
        if (res && currentState && currentState.primary && currentState.primary.tab.id === primary.tab.id) {
          currentState.primary.isPlaying = Boolean(res.isPlaying);
          updateLiveElements(currentState.primary);
        }
        setTimeout(() => refreshMusic(), 150);
        setTimeout(() => refreshMusic(), 450);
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

    container.append(artBtn, triggerBtn, playBtn, expandHintBtn);

    domRefs = {
      artBtn,
      triggerBtn,
      metaWrap: meta,
      titleEl,
      subEl,
      playBtn,
      playIconKind: "",
      ringWrap: ring.svg,
      ringFill: ring.fill
    };
  }

  function renderExpandedIsland(container, state) {
    const { primary, all } = state;
    isDraggingSeek = false;
    isDraggingVolume = false;
    if (widthMorphTimer) {
      clearTimeout(widthMorphTimer);
      widthMorphTimer = null;
    }
    container.className = `music-widget is-expanded${primary.isPlaying ? " is-playing" : ""}${container.classList.contains("is-cover-themed") ? " is-cover-themed" : ""}`;
    container.style.width = "";
    container.replaceChildren();

    let ambient = null;
    if (primary.hasRichArt && primary.artwork) {
      ambient = document.createElement("img");
      ambient.className = "music-ambient-art";
      ambient.alt = "";
      ambient.referrerPolicy = "no-referrer";
      ambient.src = primary.artwork;
      container.appendChild(ambient);
    }

    const head = document.createElement("div");
    head.className = "music-island-head";

    const infoBox = document.createElement("div");
    infoBox.className = "music-island-info";

    const artBtn = makeArtButton(primary, "music-art-lg", true);
    const meta = document.createElement("div");
    meta.className = "music-meta";

    const titleEl = document.createElement("span");
    titleEl.className = "music-title-lg";
    titleEl.textContent = primary.title;

    const subEl = document.createElement("span");
    subEl.className = "music-sub-lg";
    subEl.textContent = primary.artist ? `${primary.artist} · ${primary.service}` : primary.service;

    meta.append(titleEl, subEl);
    infoBox.append(artBtn, meta);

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

    head.append(infoBox, headActions);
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
      seekInput.step = "any";
      seekInput.value = String(liveProgressSec);
      seekInput.setAttribute("aria-label", "Перемотка трека");
      if (window.AuraUI && window.AuraUI.enhanceRangeSlider) {
        window.AuraUI.enhanceRangeSlider(seekInput);
      }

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
        await runTabMediaAction(primary.tab.id, "seek", targetSec, primary.tab.url);
        setTimeout(() => refreshMusic(), 160);
      };
      seekInput.addEventListener("change", commitSeek);
      seekInput.addEventListener("pointerup", () => { isDraggingSeek = false; });
      seekInput.addEventListener("pointercancel", () => { isDraggingSeek = false; });
      seekInput.addEventListener("blur", () => { isDraggingSeek = false; });

      durTimeEl = document.createElement("span");
      durTimeEl.className = "music-time";
      durTimeEl.textContent = formatTime(liveDurationSec);

      seekWrap.append(curTimeEl, seekInput, durTimeEl);
      container.appendChild(seekWrap);
    }

    async function sendAction(action, value) {
      saveRememberedTabId(primary.tab.id);
      const res = await runTabMediaAction(primary.tab.id, action, value, primary.tab.url);
      if (res && currentState && currentState.primary && currentState.primary.tab.id === primary.tab.id) {
        currentState.primary.isPlaying = Boolean(res.isPlaying);
        currentState.primary.shuffleActive = Boolean(res.shuffleActive);
        currentState.primary.repeatActive = Boolean(res.repeatActive);
        updateLiveElements(currentState.primary);
      }
      setTimeout(() => refreshMusic(), 150);
      setTimeout(() => refreshMusic(), 450);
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
      const spacerRight = document.createElement("span");
      spacerRight.className = "music-deck-spacer";
      deck.appendChild(spacerRight);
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
        await runTabMediaAction(primary.tab.id, "volume", nextMuted ? 0 : Math.max(0.5, (liveVolumePct || 75) / 100), primary.tab.url);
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
      volInput.step = "any";
      volInput.value = String(liveVolumePct);
      volInput.setAttribute("aria-label", "Громкость");
      if (window.AuraUI && window.AuraUI.enhanceRangeSlider) {
        window.AuraUI.enhanceRangeSlider(volInput);
      }

      volLabelEl = document.createElement("span");
      volLabelEl.className = "music-vol-label";
      volLabelEl.textContent = `${Math.round(liveVolumePct)}%`;

      volInput.addEventListener("pointerdown", () => { isDraggingVolume = true; });
      volInput.addEventListener("input", () => {
        isDraggingVolume = true;
        const val = Number(volInput.value);
        liveVolumePct = Math.round(val);
        volLabelEl.textContent = `${Math.round(val)}%`;
        setRangePct(volInput, val);
        const now = Date.now();
        if (now - lastVolumeSentAt >= 75) {
          lastVolumeSentAt = now;
          runTabMediaAction(primary.tab.id, "volume", val / 100, primary.tab.url);
        }
      });
      const commitVol = async () => {
        isDraggingVolume = false;
        const val = Number(volInput.value);
        await runTabMediaAction(primary.tab.id, "volume", val / 100, primary.tab.url);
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
      volInput.addEventListener("pointercancel", () => { isDraggingVolume = false; });
      volInput.addEventListener("blur", () => { isDraggingVolume = false; });

      volRow.append(muteBtn, volInput, volLabelEl);
    } else {
      const hint = document.createElement("span");
      hint.className = "music-unsupported-note";
      hint.textContent = primary.isMuted ? "Звук выключен" : "Внешняя звуковая вкладка";
      volRow.append(muteBtn, hint);
    }

    container.appendChild(volRow);

    domRefs = {
      artBtn,
      metaWrap: meta,
      titleEl,
      subEl,
      ambientImg: ambient,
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

  function replayMetaSwap(metaWrap) {
    if (!metaWrap) return;
    metaWrap.classList.remove("is-track-swap");
    void metaWrap.offsetWidth;
    metaWrap.classList.add("is-track-swap");
  }

  function swapTrackInPlace(container, primary) {
    if (!domRefs) return;
    const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!isExpanded && !reduced) {
      if (widthMorphTimer) {
        clearTimeout(widthMorphTimer);
        widthMorphTimer = null;
      }
      const prevWidth = Math.round(container.getBoundingClientRect().width);
      setArtButtonMedia(domRefs.artBtn, primary, false);
      domRefs.titleEl.textContent = primary.title;
      if (primary.artist || primary.service) {
        domRefs.subEl.textContent = primary.artist || primary.service;
        domRefs.subEl.classList.remove("hidden");
      } else {
        domRefs.subEl.textContent = "";
        domRefs.subEl.classList.add("hidden");
      }
      if (domRefs.triggerBtn) {
        domRefs.triggerBtn.setAttribute("aria-label", `${primary.title} — развернуть плеер`);
      }
      replayMetaSwap(domRefs.metaWrap);
      container.style.width = "auto";
      const targetWidth = Math.round(container.getBoundingClientRect().width);
      if (prevWidth > 0 && targetWidth > 0 && Math.abs(targetWidth - prevWidth) > 1) {
        container.style.width = `${prevWidth}px`;
        void container.offsetWidth;
        container.style.width = `${targetWidth}px`;
        widthMorphTimer = setTimeout(() => {
          widthMorphTimer = null;
          container.style.width = "";
          if (window.AuraLiquidGlass) window.AuraLiquidGlass.refreshTargets();
        }, 350);
      } else {
        container.style.width = "";
        if (window.AuraLiquidGlass) window.AuraLiquidGlass.refreshTargets();
      }
    } else if (!isExpanded) {
      setArtButtonMedia(domRefs.artBtn, primary, false);
      domRefs.titleEl.textContent = primary.title;
      if (primary.artist || primary.service) {
        domRefs.subEl.textContent = primary.artist || primary.service;
        domRefs.subEl.classList.remove("hidden");
      } else {
        domRefs.subEl.textContent = "";
        domRefs.subEl.classList.add("hidden");
      }
    } else {
      setArtButtonMedia(domRefs.artBtn, primary, true);
      domRefs.titleEl.textContent = primary.title;
      domRefs.subEl.textContent = primary.artist ? `${primary.artist} · ${primary.service}` : primary.service;
      replayMetaSwap(domRefs.metaWrap);
      if (primary.hasRichArt && primary.artwork) {
        if (!domRefs.ambientImg) {
          const ambient = document.createElement("img");
          ambient.className = "music-ambient-art";
          ambient.alt = "";
          ambient.referrerPolicy = "no-referrer";
          container.prepend(ambient);
          domRefs.ambientImg = ambient;
        }
        domRefs.ambientImg.src = primary.artwork;
      } else if (domRefs.ambientImg) {
        domRefs.ambientImg.remove();
        domRefs.ambientImg = null;
      }
    }
  }

  function renderActiveState(container, state) {
    if (collapseAnimTimer) return;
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

    const layoutKey = [
      isExpanded ? "E" : "C",
      primary.tab.id,
      primary.supported ? 1 : 0,
      all.length,
      primary.canPrev ? 1 : 0,
      primary.canNext ? 1 : 0,
      primary.canShuffle ? 1 : 0,
      primary.canRepeat ? 1 : 0,
      primary.canSeek ? 1 : 0
    ].join("|");
    const trackKey = [
      primary.service,
      primary.title,
      primary.artist,
      primary.artwork
    ].join("|");
    const nextKey = `${layoutKey}||${trackKey}`;

    if (nextKey !== currentRenderKey) {
      if (layoutKey === currentLayoutKey && domRefs && !container.classList.contains("is-collapsing")) {
        currentRenderKey = nextKey;
        swapTrackInPlace(container, primary);
      } else {
        currentLayoutKey = layoutKey;
        currentRenderKey = nextKey;
        if (isExpanded) {
          renderExpandedIsland(container, state);
        } else {
          renderCollapsedIsland(container, state);
        }
        if (window.AuraLiquidGlass) window.AuraLiquidGlass.refreshTargets();
      }
    }

    applyCoverTheme(container, primary);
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
    if (!activeEnabled || document.hidden) return;
    if (tabEventTimer) clearTimeout(tabEventTimer);
    tabEventTimer = setTimeout(() => {
      tabEventTimer = null;
      if (activeEnabled && !document.hidden) refreshMusic();
    }, 120);
  }

  function onTabUpdated(_tabId, changeInfo) {
    if (!changeInfo) return;
    if (
      changeInfo.audible === undefined &&
      changeInfo.mutedInfo === undefined &&
      changeInfo.title === undefined &&
      changeInfo.status !== "complete" &&
      changeInfo.url === undefined
    ) {
      return;
    }
    onTabEvent();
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
      if (chrome.tabs.onUpdated) chrome.tabs.onUpdated.addListener(onTabUpdated);
      if (chrome.tabs.onRemoved) chrome.tabs.onRemoved.addListener(onTabEvent);
      if (chrome.tabs.onActivated) chrome.tabs.onActivated.addListener(onTabEvent);
    }
  }

  function unbindGlobalListeners() {
    if (!listenersBound) return;
    listenersBound = false;
    if (tabEventTimer) {
      clearTimeout(tabEventTimer);
      tabEventTimer = null;
    }
    document.removeEventListener("visibilitychange", onVisibilityChange);
    if (typeof chrome !== "undefined" && chrome.tabs) {
      if (chrome.tabs.onUpdated) chrome.tabs.onUpdated.removeListener(onTabUpdated);
      if (chrome.tabs.onRemoved) chrome.tabs.onRemoved.removeListener(onTabEvent);
      if (chrome.tabs.onActivated) chrome.tabs.onActivated.removeListener(onTabEvent);
    }
  }

  async function renderMusic(container, config) {
    const myRenderSeq = ++renderSeq;
    activeContainer = container;
    activeEnabled = Boolean(config && config.widgets && config.widgets.music !== false);
    if (!container) return;

    if (!activeEnabled) {
      ++refreshSeq;
      stopPolling();
      stopTickTimer();
      isExpanded = false;
      isDraggingSeek = false;
      isDraggingVolume = false;
      if (collapseAnimTimer) {
        clearTimeout(collapseAnimTimer);
        collapseAnimTimer = null;
      }
      if (widthMorphTimer) {
        clearTimeout(widthMorphTimer);
        widthMorphTimer = null;
      }
      currentState = null;
      currentRenderKey = "";
      currentLayoutKey = "";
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
    if (activeEnabled && myRenderSeq === renderSeq) {
      startPolling();
    }
  }

  window.AuraMusic = {
    renderMusic,
    refreshMusic,
    closeLauncherPopover,
    collapseIsland
  };
})();
