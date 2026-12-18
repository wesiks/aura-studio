(function () {
  const BUILTIN_WALLPAPERS = [
    {
      id: "travertine-courtyard",
      name: "Тёплый травертин",
      image: "assets/wallpapers/travertine-courtyard.jpg"
    },
    {
      id: "nordic-mist",
      name: "Северный туман",
      image: "assets/wallpapers/nordic-mist.jpg"
    },
    {
      id: "kyoto-garden",
      name: "Сад Киото",
      image: "assets/wallpapers/kyoto-garden.jpg"
    },
    {
      id: "brutalist-dusk",
      name: "Бетон на закате",
      image: "assets/wallpapers/brutalist-dusk.jpg"
    },
    {
      id: "linen-oak",
      name: "Лён и дуб",
      image: "assets/wallpapers/linen-oak.jpg"
    },
    {
      id: "frosted-obsidian",
      name: "Тёмный монолит",
      image: "assets/wallpapers/frosted-obsidian.jpg"
    }
  ];

  const LIVE_WALLPAPERS = [
    {
      id: "live-rain",
      name: "Ночной дождь",
      previewCss: "linear-gradient(155deg, #0d131a 0%, #18232e 55%, #0c1016 100%)"
    },
    {
      id: "live-aurora",
      name: "Сияние",
      previewCss: "radial-gradient(circle at 30% 35%, rgba(52, 211, 153, 0.42), transparent 55%), radial-gradient(circle at 75% 65%, rgba(99, 102, 241, 0.42), transparent 55%), linear-gradient(145deg, #070d14 0%, #0d1a24 100%)"
    },
    {
      id: "live-dust",
      name: "Тёплая пыльца",
      previewCss: "radial-gradient(circle at 35% 30%, rgba(229, 193, 143, 0.36), transparent 55%), linear-gradient(145deg, #1d1712 0%, #2e241b 55%, #14100d 100%)"
    },
    {
      id: "live-snow",
      name: "Снегопад",
      previewCss: "radial-gradient(circle at 50% 25%, rgba(148, 163, 184, 0.25), transparent 60%), linear-gradient(155deg, #0f1620 0%, #1c2633 60%, #11161e 100%)"
    }
  ];

  let activeObjectUrl = null;
  let liveRafId = null;
  let resizeHandler = null;
  let visibilityHandler = null;
  const reducedMotionQuery = typeof window !== "undefined" && window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;

  function ensureWallpaperImageEl() {
    let imgEl = document.getElementById("wallpaper-image");
    if (!imgEl) {
      const stage = document.getElementById("wallpaper-stage");
      const videoEl = document.getElementById("wallpaper-video");
      if (!stage) return null;
      imgEl = document.createElement("img");
      imgEl.id = "wallpaper-image";
      imgEl.className = "wallpaper-layer hidden";
      imgEl.alt = "";
      if (videoEl) {
        stage.insertBefore(imgEl, videoEl);
      } else {
        stage.appendChild(imgEl);
      }
    }
    return imgEl;
  }

  function removeWallpaperImageEl() {
    const imgEl = document.getElementById("wallpaper-image");
    if (imgEl) imgEl.remove();
  }

  function revokeActiveObjectUrl() {
    if (activeObjectUrl) {
      URL.revokeObjectURL(activeObjectUrl);
      activeObjectUrl = null;
    }
  }

  function stopLiveCanvas() {
    if (liveRafId) {
      cancelAnimationFrame(liveRafId);
      liveRafId = null;
    }
    if (resizeHandler) {
      window.removeEventListener("resize", resizeHandler);
      resizeHandler = null;
    }
    if (visibilityHandler) {
      document.removeEventListener("visibilitychange", visibilityHandler);
      visibilityHandler = null;
    }
    const canvas = document.getElementById("wallpaper-live-canvas");
    if (canvas) canvas.classList.add("hidden");
  }

  function startLiveScene(sceneId) {
    stopLiveCanvas();
    const canvas = document.getElementById("wallpaper-live-canvas");
    if (!canvas) return;
    canvas.classList.remove("hidden");
    const ctx = canvas.getContext("2d");

    let w = 0;
    let h = 0;
    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    resizeHandler = resize;
    window.addEventListener("resize", resize);

    const particles = [];
    if (sceneId === "live-rain") {
      for (let i = 0; i < 130; i++) {
        particles.push({
          x: Math.random() * w,
          y: Math.random() * h,
          len: 14 + Math.random() * 24,
          speed: 7 + Math.random() * 7,
          alpha: 0.08 + Math.random() * 0.20
        });
      }
    } else if (sceneId === "live-snow") {
      for (let i = 0; i < 95; i++) {
        particles.push({
          x: Math.random() * w,
          y: Math.random() * h,
          r: 1.2 + Math.random() * 2.8,
          vy: 0.45 + Math.random() * 1.1,
          vx: (Math.random() - 0.5) * 0.4,
          phase: Math.random() * Math.PI * 2,
          alpha: 0.25 + Math.random() * 0.55
        });
      }
    } else if (sceneId === "live-dust") {
      for (let i = 0; i < 65; i++) {
        particles.push({
          x: Math.random() * w,
          y: Math.random() * h,
          r: 1 + Math.random() * 3.2,
          vy: -0.15 - Math.random() * 0.3,
          vx: (Math.random() - 0.5) * 0.25,
          phase: Math.random() * Math.PI * 2,
          alpha: 0.14 + Math.random() * 0.38
        });
      }
    }

    let t = 0;
    function frame() {
      t += 0.012;

      if (sceneId === "live-rain") {
        const g = ctx.createLinearGradient(0, 0, w, h);
        g.addColorStop(0, "#0b1118");
        g.addColorStop(0.5, "#141f2b");
        g.addColorStop(1, "#090d13");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);

        ctx.lineWidth = 1.1;
        for (const p of particles) {
          ctx.strokeStyle = `rgba(196, 218, 240, ${p.alpha})`;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.len * 0.14, p.y + p.len);
          ctx.stroke();

          p.x -= p.speed * 0.14;
          p.y += p.speed;
          if (p.y > h + 30) {
            p.y = -30;
            p.x = Math.random() * (w + 100);
          }
        }
      } else if (sceneId === "live-snow") {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, "#0d141d");
        g.addColorStop(0.6, "#18222f");
        g.addColorStop(1, "#10161e");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);

        for (const p of particles) {
          const sway = Math.sin(t * 1.4 + p.phase) * 0.45;
          ctx.fillStyle = `rgba(235, 242, 252, ${p.alpha})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();

          p.x += p.vx + sway;
          p.y += p.vy;
          if (p.y > h + 10) {
            p.y = -10;
            p.x = Math.random() * w;
          }
          if (p.x < -10) p.x = w + 10;
          if (p.x > w + 10) p.x = -10;
        }
      } else if (sceneId === "live-dust") {
        const g = ctx.createRadialGradient(w * 0.3, h * 0.25, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.85);
        g.addColorStop(0, "#3b2e22");
        g.addColorStop(0.5, "#211a14");
        g.addColorStop(1, "#110e0b");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);

        for (const p of particles) {
          const glow = 0.65 + 0.35 * Math.sin(t * 1.8 + p.phase);
          ctx.fillStyle = `rgba(236, 206, 162, ${p.alpha * glow})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();

          p.x += p.vx + Math.sin(t + p.phase) * 0.15;
          p.y += p.vy;
          if (p.y < -12) {
            p.y = h + 12;
            p.x = Math.random() * w;
          }
        }
      } else {
        ctx.fillStyle = "#080d14";
        ctx.fillRect(0, 0, w, h);

        const blobs = [
          { cx: w * (0.28 + 0.12 * Math.sin(t * 0.7)), cy: h * (0.35 + 0.08 * Math.cos(t * 0.5)), r: w * 0.45, c: "rgba(52, 211, 153, 0.22)" },
          { cx: w * (0.68 + 0.14 * Math.cos(t * 0.6)), cy: h * (0.42 + 0.10 * Math.sin(t * 0.8)), r: w * 0.48, c: "rgba(99, 102, 241, 0.22)" },
          { cx: w * (0.50 + 0.10 * Math.sin(t * 0.9)), cy: h * (0.68 + 0.08 * Math.cos(t * 0.4)), r: w * 0.42, c: "rgba(45, 212, 191, 0.16)" }
        ];
        for (const b of blobs) {
          const rg = ctx.createRadialGradient(b.cx, b.cy, 0, b.cx, b.cy, b.r);
          rg.addColorStop(0, b.c);
          rg.addColorStop(1, "transparent");
          ctx.fillStyle = rg;
          ctx.fillRect(0, 0, w, h);
        }
      }

      if (!document.hidden && !(reducedMotionQuery && reducedMotionQuery.matches)) {
        liveRafId = requestAnimationFrame(frame);
      } else {
        liveRafId = null;
      }
    }

    visibilityHandler = () => {
      if (document.hidden || (reducedMotionQuery && reducedMotionQuery.matches)) {
        if (liveRafId) {
          cancelAnimationFrame(liveRafId);
          liveRafId = null;
        }
      } else if (!liveRafId) {
        liveRafId = requestAnimationFrame(frame);
      }
    };
    document.addEventListener("visibilitychange", visibilityHandler);

    frame();
  }

  let grainInitialized = false;

  function ensureSeamlessGrain() {
    if (grainInitialized) return;
    grainInitialized = true;
    const grainEl = document.getElementById("wallpaper-grain-overlay");
    if (!grainEl) return;
    const size = 256;
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const ctx = c.getContext("2d");
    const img = ctx.createImageData(size, size);
    const data = img.data;
    for (let i = 0; i < data.length; i += 4) {
      const v = Math.floor(Math.random() * 256);
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    grainEl.style.backgroundImage = `url("${c.toDataURL("image/png")}")`;
  }

  let applySeq = 0;

  async function applyWallpaper(config) {
    const mySeq = ++applySeq;
    ensureSeamlessGrain();
    const gradEl = document.getElementById("wallpaper-gradient");
    const videoEl = document.getElementById("wallpaper-video");
    const wp = config.wallpaper;

    document.documentElement.style.setProperty("--bg-blur", `${wp.blur}px`);
    document.documentElement.style.setProperty("--bg-dim", (wp.dim / 100).toFixed(2));
    document.documentElement.style.setProperty("--bg-grain", (wp.grain / 100).toFixed(2));

    revokeActiveObjectUrl();
    stopLiveCanvas();

    if (videoEl) {
      videoEl.pause();
      videoEl.classList.add("hidden");
      videoEl.removeAttribute("src");
      videoEl.load();
    }

    if (wp.type === "custom" && wp.id) {
      try {
        const record = await window.AuraStorage.getCustomWallpaper(wp.id);
        if (mySeq !== applySeq) return;
        if (record && record.blob) {
          activeObjectUrl = URL.createObjectURL(record.blob);
          const isVideo = record.kind === "video" || (record.blob.type && record.blob.type.startsWith("video/"));
          if (isVideo && videoEl) {
            removeWallpaperImageEl();
            videoEl.src = activeObjectUrl;
            videoEl.classList.remove("hidden");
            videoEl.play().catch(() => {});
            gradEl.style.background = "#141210";
            return;
          }
          const imgEl = ensureWallpaperImageEl();
          if (imgEl) {
            imgEl.src = activeObjectUrl;
            imgEl.classList.remove("hidden");
          }
          gradEl.style.background = "#141210";
          return;
        }
      } catch {
      }
    }

    if (wp.type === "url" && wp.url) {
      const safeImgUrl = window.AuraStorage
        ? window.AuraStorage.safeHttpUrl(wp.url, "", { httpsOnly: true })
        : "";
      if (safeImgUrl) {
        const imgEl = ensureWallpaperImageEl();
        if (imgEl) {
          imgEl.referrerPolicy = "no-referrer";
          imgEl.src = safeImgUrl;
          imgEl.classList.remove("hidden");
        }
        gradEl.style.background = "#141210";
        return;
      }
    }

    if (wp.type === "live") {
      removeWallpaperImageEl();
      gradEl.style.background = "#0b0e14";
      startLiveScene(wp.id || "live-rain");
      return;
    }

    const found = BUILTIN_WALLPAPERS.find((w) => w.id === wp.id) || BUILTIN_WALLPAPERS[0];
    if (found.image) {
      const imgEl = ensureWallpaperImageEl();
      if (imgEl) {
        imgEl.src = found.image;
        imgEl.classList.remove("hidden");
      }
      gradEl.style.background = "#141210";
      return;
    }

    removeWallpaperImageEl();
    gradEl.style.background = found.css || "#141210";
  }

  function stopAllMedia() {
    ++applySeq;
    revokeActiveObjectUrl();
    stopLiveCanvas();
    removeWallpaperImageEl();
    const videoEl = document.getElementById("wallpaper-video");
    if (videoEl) {
      videoEl.pause();
      videoEl.classList.add("hidden");
      videoEl.removeAttribute("src");
      videoEl.load();
    }
  }

  window.AuraWallpapers = {
    BUILTIN_WALLPAPERS,
    LIVE_WALLPAPERS,
    applyWallpaper,
    stopAllMedia
  };
})();
