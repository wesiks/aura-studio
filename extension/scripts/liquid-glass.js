(function () {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const TARGET_SPECS = [
    { selector: ".search-form", opts: { scale: -108, chroma: 6, border: 0.08, mapBlur: 12 } },
    { selector: ".corner-controls", opts: { scale: -72, chroma: 4, border: 0.10, mapBlur: 9 } },
    { selector: ".music-widget.is-expanded", opts: { scale: -98, chroma: 5, border: 0.06, mapBlur: 12 } },
    { selector: ".music-widget:not(.is-idle)", opts: { scale: -66, chroma: 4, border: 0.11, mapBlur: 8 } },
    { selector: ".music-idle-pill", opts: { scale: -72, chroma: 4, border: 0.10, mapBlur: 9 } },
    { selector: ".floating-weather:not(.hidden)", opts: { scale: -72, chroma: 4, border: 0.10, mapBlur: 9 } },
    { selector: ".tab-tile", opts: { scale: -92, chroma: 5, border: 0.08, mapBlur: 11 } },
    { selector: ".glass-panel:not(.hidden)", opts: { scale: -116, chroma: 6, border: 0.065, mapBlur: 13 } },
    { selector: ".toast:not(.hidden)", opts: { scale: -70, chroma: 4, border: 0.09, mapBlur: 8 } }
  ];

  let uid = 0;
  let svgHost = null;
  let svgDefs = null;
  let activeEnabled = false;
  let activeBlurPx = 3;
  let activeSaturate = 1.55;
  let observer = null;
  let scheduledRaf = null;
  const filterCache = new Map();
  const instances = new Map();

  const supported = (() => {
    const ua = navigator.userAgent || "";
    const isSafari = /Safari/.test(ua) && !/Chrome|Chromium|Edg/.test(ua);
    const isFirefox = /Firefox/.test(ua);
    if (isSafari || isFirefox) return false;
    if (typeof CSS === "undefined" || !CSS.supports("backdrop-filter", "url(#lg)")) return false;
    try {
      const c = document.createElement("canvas");
      c.width = 4;
      c.height = 4;
      const ctx = c.getContext("2d");
      if (!ctx) return false;
      ctx.getImageData(0, 0, 1, 1);
      return true;
    } catch (_) {
      return false;
    }
  })();

  function ensureDefs() {
    if (svgDefs && svgDefs.isConnected) return svgDefs;
    svgHost = document.createElementNS(SVG_NS, "svg");
    svgHost.setAttribute("width", "0");
    svgHost.setAttribute("height", "0");
    svgHost.setAttribute("aria-hidden", "true");
    svgHost.style.position = "absolute";
    svgHost.style.pointerEvents = "none";
    svgDefs = document.createElementNS(SVG_NS, "defs");
    svgHost.appendChild(svgDefs);
    document.body.appendChild(svgHost);
    return svgDefs;
  }

  function makeMap(w, h, radius, border, mapBlur) {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");

    const gx = ctx.createLinearGradient(0, 0, w, 0);
    gx.addColorStop(0, "rgb(0,0,0)");
    gx.addColorStop(1, "rgb(255,0,0)");
    ctx.fillStyle = gx;
    ctx.fillRect(0, 0, w, h);

    const gy = ctx.createLinearGradient(0, 0, 0, h);
    gy.addColorStop(0, "rgb(0,0,0)");
    gy.addColorStop(1, "rgb(0,0,255)");
    ctx.globalCompositeOperation = "difference";
    ctx.fillStyle = gy;
    ctx.fillRect(0, 0, w, h);

    ctx.globalCompositeOperation = "source-over";
    const inset = Math.min(34, border * Math.min(w, h));
    ctx.filter = "blur(" + mapBlur + "px)";
    ctx.fillStyle = "rgba(128,128,128,0.95)";
    ctx.beginPath();
    ctx.roundRect(
      inset,
      inset,
      Math.max(1, w - inset * 2),
      Math.max(1, h - inset * 2),
      Math.max(2, radius - inset)
    );
    ctx.fill();
    ctx.filter = "none";
    return canvas.toDataURL();
  }

  function buildFilter(id, scales, w, h, dataUrl) {
    const filter = document.createElementNS(SVG_NS, "filter");
    filter.setAttribute("id", id);
    filter.setAttribute("x", "0");
    filter.setAttribute("y", "0");
    filter.setAttribute("width", "100%");
    filter.setAttribute("height", "100%");
    filter.setAttribute("color-interpolation-filters", "sRGB");

    const feImage = document.createElementNS(SVG_NS, "feImage");
    feImage.setAttribute("x", "0");
    feImage.setAttribute("y", "0");
    feImage.setAttribute("width", String(w));
    feImage.setAttribute("height", String(h));
    feImage.setAttribute("href", dataUrl);
    feImage.setAttribute("result", "map");
    feImage.setAttribute("preserveAspectRatio", "none");
    filter.appendChild(feImage);

    const keep = [
      "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0",
      "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0",
      "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"
    ];
    const channels = [];
    for (let i = 0; i < 3; i++) {
      const disp = document.createElementNS(SVG_NS, "feDisplacementMap");
      disp.setAttribute("in", "SourceGraphic");
      disp.setAttribute("in2", "map");
      disp.setAttribute("scale", String(scales[i]));
      disp.setAttribute("xChannelSelector", "R");
      disp.setAttribute("yChannelSelector", "B");
      disp.setAttribute("result", "d" + i);
      filter.appendChild(disp);

      const cm = document.createElementNS(SVG_NS, "feColorMatrix");
      cm.setAttribute("in", "d" + i);
      cm.setAttribute("type", "matrix");
      cm.setAttribute("values", keep[i]);
      cm.setAttribute("result", "c" + i);
      filter.appendChild(cm);
      channels.push("c" + i);
    }

    const blend1 = document.createElementNS(SVG_NS, "feBlend");
    blend1.setAttribute("in", channels[0]);
    blend1.setAttribute("in2", channels[1]);
    blend1.setAttribute("mode", "screen");
    blend1.setAttribute("result", "c01");
    filter.appendChild(blend1);

    const blend2 = document.createElementNS(SVG_NS, "feBlend");
    blend2.setAttribute("in", "c01");
    blend2.setAttribute("in2", channels[2]);
    blend2.setAttribute("mode", "screen");
    filter.appendChild(blend2);

    ensureDefs().appendChild(filter);
    return filter;
  }

  function resolveRadius(el, w, h) {
    const raw = getComputedStyle(el).borderTopLeftRadius || "0px";
    const v = parseFloat(raw) || 0;
    const r = raw.trim().endsWith("%") ? (v / 100) * Math.min(w, h) : v;
    return Math.round(Math.min(r, Math.min(w, h) / 2));
  }

  function acquireFilter(w, h, radius, o) {
    const key = [w, h, radius, o.scale, o.chroma, o.border, o.mapBlur].join(":");
    let entry = filterCache.get(key);
    if (entry) {
      entry.refs += 1;
      return entry;
    }
    const id = "aura-lg-" + (++uid);
    const scales = [o.scale, o.scale + o.chroma, o.scale + 2 * o.chroma];
    const dataUrl = makeMap(w, h, radius, o.border, o.mapBlur);
    const filter = buildFilter(id, scales, w, h, dataUrl);
    const img = new Image();
    img.src = dataUrl;
    entry = { key, id, filter, refs: 1, img, ready: false, readyPromise: null };
    entry.readyPromise = (typeof img.decode === "function" ? img.decode() : Promise.resolve())
      .catch(() => {})
      .then(() => {
        entry.ready = true;
      });
    filterCache.set(key, entry);
    return entry;
  }

  function releaseFilter(key) {
    if (!key) return;
    const entry = filterCache.get(key);
    if (!entry) return;
    entry.refs -= 1;
    if (entry.refs <= 0) {
      entry.filter.remove();
      filterCache.delete(key);
    }
  }

  function applyBackdrop(el, filterId) {
    const val = (filterId ? "url(#" + filterId + ") " : "") + "blur(" + activeBlurPx + "px) saturate(" + activeSaturate + ")";
    el.style.backdropFilter = val;
    el.style.webkitBackdropFilter = val;
  }

  function attach(el, o) {
    if (instances.has(el)) return instances.get(el);
    let currentKey = null;
    let currentId = null;
    let timer = null;

    function refresh() {
      if (!activeEnabled || !el.isConnected) return;
      const w = Math.round(el.offsetWidth);
      const h = Math.round(el.offsetHeight);
      if (!w || !h || w > 1200 || h > 1400) return;
      const r = resolveRadius(el, w, h);
      const nextKey = [w, h, r, o.scale, o.chroma, o.border, o.mapBlur].join(":");
      if (nextKey !== currentKey) {
        const prevKey = currentKey;
        const prevId = currentId;
        if (supported) {
          const entry = acquireFilter(w, h, r, o);
          currentKey = entry.key;
          currentId = entry.id;
          if (entry.ready) {
            releaseFilter(prevKey);
            applyBackdrop(el, currentId);
          } else {
            if (!prevId) applyBackdrop(el, currentId);
            entry.readyPromise.then(() => {
              releaseFilter(prevKey);
              if (activeEnabled && el.isConnected && currentKey === entry.key) {
                applyBackdrop(el, currentId);
              }
            });
          }
        } else {
          releaseFilter(prevKey);
          currentKey = nextKey;
          currentId = null;
          applyBackdrop(el, null);
        }
        return;
      }
      applyBackdrop(el, currentId);
    }

    function destroy() {
      ro.disconnect();
      clearTimeout(timer);
      releaseFilter(currentKey);
      currentKey = null;
      currentId = null;
      el.style.backdropFilter = "";
      el.style.webkitBackdropFilter = "";
      instances.delete(el);
    }

    const ro = new ResizeObserver(function () {
      clearTimeout(timer);
      timer = setTimeout(refresh, 120);
    });
    ro.observe(el);

    const handle = { opts: o, refresh, destroy };
    instances.set(el, handle);
    refresh();
    return handle;
  }

  function scheduleRefresh() {
    if (!activeEnabled || scheduledRaf) return;
    scheduledRaf = requestAnimationFrame(() => {
      scheduledRaf = null;
      if (activeEnabled) refreshTargets();
    });
  }

  function startObserver() {
    if (observer || !document.body) return;
    observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (svgHost && (m.target === svgHost || svgHost.contains(m.target))) continue;
        scheduleRefresh();
        return;
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class"]
    });
  }

  function stopObserver() {
    if (scheduledRaf) {
      cancelAnimationFrame(scheduledRaf);
      scheduledRaf = null;
    }
    if (observer) {
      observer.disconnect();
      observer = null;
    }
  }

  function destroyAll() {
    stopObserver();
    Array.from(instances.values()).forEach((inst) => inst.destroy());
  }

  function refreshTargets() {
    if (!activeEnabled) return;
    const matched = new Map();
    TARGET_SPECS.forEach((spec) => {
      document.querySelectorAll(spec.selector).forEach((el) => {
        if (!matched.has(el)) matched.set(el, spec.opts);
      });
    });

    Array.from(instances.entries()).forEach(([el, inst]) => {
      const nextOpts = matched.get(el);
      if (!nextOpts || nextOpts !== inst.opts || !el.isConnected) {
        inst.destroy();
      }
    });

    matched.forEach((opts, el) => {
      const existing = instances.get(el);
      if (existing) {
        existing.refresh();
      } else {
        attach(el, opts);
      }
    });
  }

  function sync(enabled, opts) {
    activeEnabled = Boolean(enabled);
    if (opts && typeof opts.glassBlur === "number") {
      activeBlurPx = Math.max(1, Math.min(6, Math.round(opts.glassBlur * 0.14)));
    }
    if (!activeEnabled) {
      destroyAll();
      return;
    }
    startObserver();
    refreshTargets();
  }

  function whenReady() {
    if (!activeEnabled || !supported) return Promise.resolve();
    const pending = [];
    filterCache.forEach((entry) => {
      if (!entry.ready && entry.readyPromise) pending.push(entry.readyPromise);
    });
    if (!pending.length) {
      return new Promise((resolve) => requestAnimationFrame(() => resolve()));
    }
    return Promise.all(pending).then(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
  }

  window.AuraLiquidGlass = {
    supported,
    sync,
    refreshTargets,
    whenReady,
    destroyAll
  };
})();
