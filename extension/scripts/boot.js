(function () {
  "use strict";
  try {
    const raw = localStorage.getItem("aura_boot_snap");
    if (!raw) return;
    const snap = JSON.parse(raw);
    if (!snap || typeof snap !== "object") return;

    const body = document.body;
    const root = document.documentElement.style;
    if (!body) return;

    if (snap.enabled === false) {
      body.classList.add("aura-disabled");
    }

    const isLight = snap.tone === "light";
    body.classList.toggle("theme-light", isLight);
    body.classList.toggle("theme-dark", !isLight);

    const fontStyle = snap.fontStyle === "modern" || snap.fontStyle === "classic" ? snap.fontStyle : "editorial";
    body.classList.toggle("font-modern", fontStyle === "modern");
    body.classList.toggle("font-classic", fontStyle === "classic");
    body.classList.toggle("font-editorial", fontStyle === "editorial" || fontStyle === "classic");

    const density = snap.density === "compact" || snap.density === "expanded" ? snap.density : "balanced";
    body.classList.toggle("density-compact", density === "compact");
    body.classList.toggle("density-balanced", density === "balanced");
    body.classList.toggle("density-expanded", density === "expanded");

    const isLiquid = snap.glassStyle === "liquid";
    body.classList.toggle("glass-liquid", isLiquid);
    if (isLiquid && snap.enabled !== false) {
      setTimeout(() => {
        if (document.body) document.body.classList.add("lg-ready");
      }, 1400);
    }
    body.classList.toggle("mono-icons", snap.monoIcons !== false);
    body.classList.toggle("use-spotlight", snap.parallax !== false);

    if (typeof snap.accent === "string" && /^#[0-9a-fA-F]{6}$/.test(snap.accent)) {
      const hex = snap.accent.slice(1);
      const n = parseInt(hex, 16);
      root.setProperty("--accent", snap.accent);
      root.setProperty("--accent-rgb", `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`);
    }

    if (typeof snap.glassBlur === "number" && Number.isFinite(snap.glassBlur)) {
      const gb = Math.max(0, Math.min(40, Math.round(snap.glassBlur)));
      root.setProperty("--glass-blur", `${gb}px`);
    }
    if (typeof snap.glassOpacity === "number" && Number.isFinite(snap.glassOpacity)) {
      const go = Math.max(0, Math.min(100, snap.glassOpacity));
      root.setProperty("--glass-opacity", (go / 100).toFixed(2));
    }
    if (typeof snap.radius === "number" && Number.isFinite(snap.radius)) {
      const r = Math.max(0, Math.min(36, Math.round(snap.radius)));
      root.setProperty("--radius", `${r}px`);
    }
    if (typeof snap.wpBlur === "number" && Number.isFinite(snap.wpBlur)) {
      root.setProperty("--bg-blur", `${Math.max(0, Math.min(48, Math.round(snap.wpBlur)))}px`);
    }
    if (typeof snap.wpDim === "number" && Number.isFinite(snap.wpDim)) {
      root.setProperty("--bg-dim", (Math.max(0, Math.min(100, snap.wpDim)) / 100).toFixed(2));
    }
    if (typeof snap.wpGrain === "number" && Number.isFinite(snap.wpGrain)) {
      root.setProperty("--bg-grain", (Math.max(0, Math.min(100, snap.wpGrain)) / 100).toFixed(2));
    }
  } catch (_) {}
})();
