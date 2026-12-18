(function () {
  let isOpen = false;
  let selectedIdx = 0;
  let currentItems = [];
  let ctx = null;

  function openPalette(context) {
    ctx = context;
    isOpen = true;
    selectedIdx = 0;
    const backdrop = document.getElementById("backdrop");
    const el = document.getElementById("cmd-palette");
    if (window.AuraUI) {
      window.AuraUI.showEl(backdrop);
      window.AuraUI.showEl(el);
    } else {
      backdrop.classList.remove("hidden");
      el.classList.remove("hidden");
    }
    if (window.AuraLiquidGlass) window.AuraLiquidGlass.refreshTargets();
    const input = document.getElementById("cmd-input");
    input.value = "";
    input.focus();
    refreshResults("");
  }

  function closePalette() {
    if (!isOpen) return;
    isOpen = false;
    const el = document.getElementById("cmd-palette");
    if (window.AuraUI) window.AuraUI.hideEl(el, 200);
    else el.classList.add("hidden");
    if (ctx && ctx.onClose) ctx.onClose();
  }

  async function queryOpenTabs(q) {
    if (typeof chrome === "undefined" || !chrome.tabs || !chrome.tabs.query) return [];
    return new Promise((resolve) => {
      chrome.tabs.query({}, (tabs) => {
        if (!tabs) return resolve([]);
        const lower = q.toLowerCase();
        const filtered = tabs.filter((t) => {
          if (!t.url || t.url.startsWith("chrome://newtab")) return false;
          if (!lower) return true;
          return (t.title || "").toLowerCase().includes(lower) || (t.url || "").toLowerCase().includes(lower);
        });
        resolve(
          filtered.slice(0, 6).map((t) => ({
            section: "Открытые вкладки",
            badge: "Вкладка",
            title: t.title || t.url,
            sub: t.url.replace(/^https?:\/\//, "").slice(0, 40),
            run: () => {
              chrome.tabs.update(t.id, { active: true });
              chrome.windows.update(t.windowId, { focused: true });
            }
          }))
        );
      });
    });
  }

  async function queryChromeBookmarks(q) {
    if (!q || typeof chrome === "undefined" || !chrome.bookmarks || !chrome.bookmarks.search) return [];
    return new Promise((resolve) => {
      chrome.bookmarks.search(q, (nodes) => {
        if (!nodes) return resolve([]);
        const links = nodes
          .filter((n) => n.url && /^https?:\/\//i.test(n.url))
          .slice(0, 5);
        resolve(
          links.map((n) => {
            const safeUrl = window.AuraStorage ? window.AuraStorage.safeHttpUrl(n.url, "") : n.url;
            return {
              section: "Закладки Chrome",
              badge: "Закладка",
              title: n.title || safeUrl,
              sub: safeUrl.replace(/^https?:\/\//, "").slice(0, 40),
              run: () => {
                if (safeUrl) window.location.href = safeUrl;
              }
            };
          })
        );
      });
    });
  }

  function buildLocalItems(q) {
    const config = ctx.getConfig();
    const lower = q.toLowerCase();
    const items = [];

    (config.tabs || []).forEach((t) => {
      if (!lower || (t.title || "").toLowerCase().includes(lower) || (t.url || "").toLowerCase().includes(lower)) {
        items.push({
          section: "Карточки Aura",
          badge: "Сайт",
          title: t.title,
          sub: t.url.replace(/^https?:\/\//, "").slice(0, 40),
          run: () => {
            window.location.href = window.AuraWidgets.normalizeUrl(t.url);
          }
        });
      }
    });

    const actions = [
      {
        title: "Добавить новую вкладку",
        sub: "Создать карточку сайта",
        run: () => ctx.onAddTab()
      },
      {
        title: config.widgets.search ? "Скрыть поисковую строку" : "Показать поисковую строку",
        sub: "Поиск",
        run: () => ctx.onToggleWidget("search")
      },
      {
        title: config.appearance.tone === "dark" ? "Включить светлое матовое стекло" : "Включить дымчатое тёмное стекло",
        sub: "Стиль стекла",
        run: () => ctx.onToggleTone()
      },
      {
        title: config.appearance.fontStyle === "editorial" ? "Шрифт: Manrope Sans" : "Шрифт: Cormorant Serif",
        sub: "Типографика",
        run: () => ctx.onToggleFont()
      },
      {
        title: "Открыть настройки и обои",
        sub: "Кастомизация",
        run: () => ctx.onOpenSettings("appearance")
      }
    ];

    actions.forEach((act) => {
      if (!lower || act.title.toLowerCase().includes(lower) || act.sub.toLowerCase().includes(lower)) {
        items.push({
          section: "Команды",
          badge: "⌘",
          title: act.title,
          sub: act.sub,
          run: act.run
        });
      }
    });

    return items;
  }

  let cmdSeq = 0;

  async function refreshResults(query) {
    const mySeq = ++cmdSeq;
    const q = (query || "").trim();
    const local = buildLocalItems(q);
    currentItems = local.slice(0, 14);
    if (selectedIdx >= currentItems.length) selectedIdx = 0;
    renderList();

    const [openTabs, bookmarks] = await Promise.all([
      queryOpenTabs(q),
      queryChromeBookmarks(q)
    ]);
    if (mySeq !== cmdSeq) return;

    currentItems = [...openTabs, ...local, ...bookmarks].slice(0, 14);
    if (selectedIdx >= currentItems.length) selectedIdx = 0;
    renderList();
  }

  function renderList() {
    const list = document.getElementById("cmd-results");
    list.replaceChildren();

    if (!currentItems.length) {
      const empty = document.createElement("div");
      empty.className = "cmd-section-title";
      empty.textContent = "Ничего не найдено";
      list.appendChild(empty);
      return;
    }

    currentItems.forEach((item, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `cmd-item${idx === selectedIdx ? " selected" : ""}`;

      const main = document.createElement("div");
      main.className = "cmd-item-main";

      const badge = document.createElement("span");
      badge.className = "cmd-item-badge";
      badge.textContent = item.badge;

      const title = document.createElement("span");
      title.className = "cmd-item-title";
      title.textContent = item.title;

      main.append(badge, title);

      const sub = document.createElement("span");
      sub.className = "cmd-item-sub";
      sub.textContent = item.sub || "";

      btn.append(main, sub);
      btn.addEventListener("mouseenter", () => {
        selectedIdx = idx;
        renderListSelectionOnly();
      });
      btn.addEventListener("click", () => {
        closePalette();
        item.run();
      });
      list.appendChild(btn);
    });
  }

  function renderListSelectionOnly() {
    const buttons = document.querySelectorAll("#cmd-results .cmd-item");
    buttons.forEach((b, i) => b.classList.toggle("selected", i === selectedIdx));
  }

  function bindPaletteEvents() {
    const input = document.getElementById("cmd-input");
    input.addEventListener("input", () => {
      selectedIdx = 0;
      refreshResults(input.value);
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (currentItems.length) {
          selectedIdx = (selectedIdx + 1) % currentItems.length;
          renderListSelectionOnly();
        }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (currentItems.length) {
          selectedIdx = (selectedIdx - 1 + currentItems.length) % currentItems.length;
          renderListSelectionOnly();
        }
      } else if (e.key === "Enter") {
        e.preventDefault();
        const chosen = currentItems[selectedIdx];
        if (chosen) {
          closePalette();
          chosen.run();
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        closePalette();
      }
    });
  }

  document.addEventListener("DOMContentLoaded", bindPaletteEvents);

  window.AuraCommand = {
    openPalette,
    closePalette,
    isOpen: () => isOpen
  };
})();
