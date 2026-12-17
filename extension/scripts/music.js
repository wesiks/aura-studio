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
  let lastMediaTabId = null;
  let activeContainer = null;
  let activeEnabled = false;
  let pollTimerId = null;
  let refreshSeq = 0;
  let listenersBound = false;
  let launcherOutsideHandler = null;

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

  function pageMediaController(action) {
    const host = (location.hostname || "").toLowerCase();
    const selectorsByHost = {
      "music.youtube.com": {
        toggle: ["#play-pause-button", "tp-yt-paper-icon-button.play-pause-button"],
        next: [".next-button"],
        prev: [".previous-button"],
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
        title: ['[data-testid="context-item-info-title"]'],
        artist: ['[data-testid="context-item-info-subtitles"]']
      },
      "music.yandex.ru": {
        toggle: ['[data-test-id="PAUSE_BUTTON"]', '[data-test-id="PLAY_BUTTON"]', ".player-controls__btn_play"],
        next: ['[data-test-id="NEXT_TRACK_BUTTON"]', ".player-controls__btn_next"],
        prev: ['[data-test-id="PREVIOUS_TRACK_BUTTON"]', ".player-controls__btn_prev"],
        title: ['[class*="PlayerBarTitle_title"]', ".track__title"],
        artist: ['[class*="PlayerBarTitle_artists"]', ".track__artists"]
      },
      "music.yandex.com": {
        toggle: ['[data-test-id="PAUSE_BUTTON"]', '[data-test-id="PLAY_BUTTON"]', ".player-controls__btn_play"],
        next: ['[data-test-id="NEXT_TRACK_BUTTON"]', ".player-controls__btn_next"],
        prev: ['[data-test-id="PREVIOUS_TRACK_BUTTON"]', ".player-controls__btn_prev"],
        title: ['[class*="PlayerBarTitle_title"]', ".track__title"],
        artist: ['[class*="PlayerBarTitle_artists"]', ".track__artists"]
      },
      "soundcloud.com": {
        toggle: [".playControls__play"],
        next: [".playControls__next"],
        prev: [".playControls__prev"],
        title: [".playbackSoundBadge__titleLink"],
        artist: [".playbackSoundBadge__lightLink"]
      },
      "vk.com": {
        toggle: ['[data-testid="audio-player-play-pause"]', ".audio_page_player_play", ".top_audio_player_play"],
        next: ['[data-testid="audio-player-next"]', ".audio_page_player_next", ".top_audio_player_next"],
        prev: ['[data-testid="audio-player-prev"]', ".audio_page_player_prev", ".top_audio_player_prev"],
        title: [".audio_page_player_title_song", ".top_audio_player_title"],
        artist: [".audio_page_player_title_performer"]
      },
      "vk.ru": {
        toggle: ['[data-testid="audio-player-play-pause"]', ".audio_page_player_play", ".top_audio_player_play"],
        next: ['[data-testid="audio-player-next"]', ".audio_page_player_next", ".top_audio_player_next"],
        prev: ['[data-testid="audio-player-prev"]', ".audio_page_player_prev", ".top_audio_player_prev"],
        title: [".audio_page_player_title_song", ".top_audio_player_title"],
        artist: [".audio_page_player_title_performer"]
      },
      "music.apple.com": {
        toggle: ["amp-playback-controls-play", ".playback-play__play", ".playback-play__pause"],
        next: [".playback-controls__next"],
        prev: [".playback-controls__previous"],
        title: [".playback-metadata__song-name"],
        artist: [".playback-metadata__artist-name"]
      },
      "www.deezer.com": {
        toggle: ['[data-testid="play_button_pause"]', '[data-testid="play_button_play"]'],
        next: ['[data-testid="next_track_button"]'],
        prev: ['[data-testid="previous_track_button"]'],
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

    function getActiveMediaEl() {
      const els = [...document.querySelectorAll("audio, video")];
      if (!els.length) return null;
      const playing = els.find((el) => !el.paused && !el.ended);
      if (playing) return playing;
      return els.find((el) => el.readyState > 0 || el.currentSrc) || els[0];
    }

    if (action === "toggle" || action === "next" || action === "prev") {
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
    }

    const media = getActiveMediaEl();
    const ms = navigator.mediaSession;
    const meta = ms && ms.metadata ? ms.metadata : null;
    const toggleBtn = findControl(site.toggle);
    const nextBtn = findControl(site.next);
    const prevBtn = findControl(site.prev);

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
    if (media && (!media.paused && !media.ended)) {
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

    const hasMedia = Boolean(meta || media || toggleBtn);
    return {
      title,
      artist,
      artwork,
      isPlaying,
      hasMedia,
      canToggle: Boolean(toggleBtn || media),
      canNext: Boolean(nextBtn),
      canPrev: Boolean(prevBtn)
    };
  }

  async function runTabMediaAction(tabId, action) {
    if (typeof chrome === "undefined" || !chrome.scripting || !chrome.scripting.executeScript) {
      return null;
    }
    try {
      const res = await chrome.scripting.executeScript({
        target: { tabId },
        world: "MAIN",
        func: pageMediaController,
        args: [action]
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

    if (!scored.length) return { primary: null, allCount: 0 };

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

      inspected.push({
        tab: t,
        supported,
        service: getServiceName(t.url),
        title: cleanTitle || getServiceName(t.url),
        artist: cleanArtist,
        artwork: safeArt || fallbackIcon,
        isPlaying: Boolean(t.audible || (meta && meta.isPlaying)),
        isMuted: Boolean(t.mutedInfo && t.mutedInfo.muted),
        canToggle: Boolean(supported && (!meta || meta.canToggle)),
        canPrev: Boolean(supported && (!meta || meta.canPrev)),
        canNext: Boolean(supported && (!meta || meta.canNext))
      });
    }

    if (!inspected.length) return { primary: null, allCount: 0 };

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
    svg.setAttribute("width", kind === "toggle" ? "15" : "14");
    svg.setAttribute("height", kind === "toggle" ? "15" : "14");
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
      p.setAttribute("points", "6 4 20 12 6 20 6 4");
      p.setAttribute("fill", "currentColor");
      svg.appendChild(p);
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
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", "M15.54 8.46a5 5 0 0 1 0 7.07");
      svg.append(p, path);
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

  function renderIdleState(container) {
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

  function renderActiveState(container, state) {
    closeLauncherPopover();
    const { primary, all } = state;
    container.className = `music-widget glass-panel${primary.isPlaying ? " is-playing" : ""}`;
    container.replaceChildren();

    const infoBtn = document.createElement("button");
    infoBtn.type = "button";
    infoBtn.className = "music-info-btn";
    infoBtn.title = `Перейти на вкладку ${primary.service}`;
    infoBtn.addEventListener("click", () => focusMediaTab(primary.tab));

    const artWrap = document.createElement("span");
    artWrap.className = "music-art-wrap";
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

    const meta = document.createElement("span");
    meta.className = "music-meta";

    const titleEl = document.createElement("span");
    titleEl.className = "music-title";
    titleEl.textContent = primary.title;

    const subEl = document.createElement("span");
    subEl.className = "music-sub";
    subEl.textContent = primary.artist ? `${primary.artist} · ${primary.service}` : primary.service;

    meta.append(titleEl, subEl);
    infoBtn.append(artWrap, meta);

    const controls = document.createElement("div");
    controls.className = "music-controls";

    async function handleControl(action) {
      saveRememberedTabId(primary.tab.id);
      if (action === "mute") {
        if (typeof chrome !== "undefined" && chrome.tabs) {
          chrome.tabs.update(primary.tab.id, { muted: !primary.isMuted }, () => {
            void chrome.runtime.lastError;
            refreshMusic();
          });
        }
        return;
      }
      await runTabMediaAction(primary.tab.id, action);
      setTimeout(() => refreshMusic(), 160);
    }

    if (primary.supported) {
      if (primary.canPrev) {
        const prevBtn = document.createElement("button");
        prevBtn.type = "button";
        prevBtn.className = "music-ctrl-btn";
        prevBtn.title = "Предыдущий трек";
        prevBtn.setAttribute("aria-label", "Предыдущий трек");
        prevBtn.appendChild(createIconSvg("prev"));
        prevBtn.addEventListener("click", () => handleControl("prev"));
        controls.appendChild(prevBtn);
      }

      const playBtn = document.createElement("button");
      playBtn.type = "button";
      playBtn.className = "music-ctrl-btn music-play-btn";
      playBtn.title = primary.isPlaying ? "Пауза" : "Воспроизвести";
      playBtn.setAttribute("aria-label", primary.isPlaying ? "Пауза" : "Воспроизвести");
      playBtn.appendChild(createIconSvg(primary.isPlaying ? "pause" : "play"));
      playBtn.addEventListener("click", () => handleControl("toggle"));
      controls.appendChild(playBtn);

      if (primary.canNext) {
        const nextBtn = document.createElement("button");
        nextBtn.type = "button";
        nextBtn.className = "music-ctrl-btn";
        nextBtn.title = "Следующий трек";
        nextBtn.setAttribute("aria-label", "Следующий трек");
        nextBtn.appendChild(createIconSvg("next"));
        nextBtn.addEventListener("click", () => handleControl("next"));
        controls.appendChild(nextBtn);
      }
    } else {
      const muteBtn = document.createElement("button");
      muteBtn.type = "button";
      muteBtn.className = "music-ctrl-btn";
      muteBtn.title = primary.isMuted ? "Включить звук вкладки" : "Выключить звук вкладки";
      muteBtn.setAttribute("aria-label", primary.isMuted ? "Включить звук вкладки" : "Выключить звук вкладки");
      muteBtn.appendChild(createIconSvg(primary.isMuted ? "mute" : "sound"));
      muteBtn.addEventListener("click", () => handleControl("mute"));
      controls.appendChild(muteBtn);
    }

    if (all && all.length > 1) {
      const switchBtn = document.createElement("button");
      switchBtn.type = "button";
      switchBtn.className = "music-switch-btn";
      switchBtn.title = "Переключить источник музыки";
      switchBtn.textContent = `1/${all.length}`;
      switchBtn.addEventListener("click", () => {
        const nextEntry = all[1];
        if (nextEntry) {
          saveRememberedTabId(nextEntry.tab.id);
          refreshMusic();
        }
      });
      controls.appendChild(switchBtn);
    }

    container.append(infoBtn, controls);
    if (window.AuraLiquidGlass) window.AuraLiquidGlass.refreshTargets();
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
    }, 4000);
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
    closeLauncherPopover
  };
})();
