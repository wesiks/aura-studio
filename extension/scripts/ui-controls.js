(function () {
  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function hexToRgbObj(hex) {
    const clean = (hex || "#3b82f6").replace("#", "").trim();
    const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
    const num = parseInt(full, 16);
    if (Number.isNaN(num)) return { r: 59, g: 130, b: 246 };
    return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
  }

  function rgbToHex(r, g, b) {
    const toHex = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0");
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }

  function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    const s = max === 0 ? 0 : d / max;
    const v = max;
    if (d !== 0) {
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
      else if (max === g) h = ((b - r) / d + 2) / 6;
      else h = ((r - g) / d + 4) / 6;
    }
    return { h: h * 360, s, v };
  }

  function hsvToRgb(h, s, v) {
    const c = v * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = v - c;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    return {
      r: Math.round((r + m) * 255),
      g: Math.round((g + m) * 255),
      b: Math.round((b + m) * 255)
    };
  }

  function prefersReducedMotion() {
    return Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  function showEl(el) {
    if (!el) return;
    if (el._auraHideTimer) {
      clearTimeout(el._auraHideTimer);
      el._auraHideTimer = null;
    }
    el.classList.remove("is-closing");
    el.classList.remove("hidden");
  }

  function hideEl(el, durationMs, onDone) {
    if (!el) {
      if (onDone) onDone();
      return;
    }
    if (el._auraHideTimer) {
      clearTimeout(el._auraHideTimer);
      el._auraHideTimer = null;
    }
    if (el.classList.contains("hidden")) {
      el.classList.remove("is-closing");
      if (onDone) onDone();
      return;
    }
    const ms = prefersReducedMotion() ? 0 : (typeof durationMs === "number" ? durationMs : 190);
    if (ms <= 0) {
      el.classList.remove("is-closing");
      el.classList.add("hidden");
      if (onDone) onDone();
      return;
    }
    el.classList.add("is-closing");
    el._auraHideTimer = setTimeout(() => {
      el._auraHideTimer = null;
      el.classList.remove("is-closing");
      el.classList.add("hidden");
      if (onDone) onDone();
    }, ms);
  }

  function syncSlidingIndicator(containerEl, activeSelector) {
    if (!containerEl) return;
    const active = containerEl.querySelector(activeSelector || ".active");
    let slider = containerEl.querySelector(":scope > .seg-slider");
    if (!slider) {
      slider = document.createElement("span");
      slider.className = "seg-slider";
      slider.setAttribute("aria-hidden", "true");
      containerEl.prepend(slider);
      containerEl.classList.add("has-seg-slider");
    }
    if (!active || active.offsetWidth <= 0) {
      slider.style.opacity = "0";
      return;
    }
    const hasPrev = Boolean(containerEl.dataset.sliderInit);
    if (!hasPrev) {
      slider.style.transition = "none";
    }
    slider.style.opacity = "1";
    slider.style.width = `${active.offsetWidth}px`;
    slider.style.height = `${active.offsetHeight}px`;
    slider.style.transform = `translate3d(${active.offsetLeft}px, ${active.offsetTop}px, 0)`;
    if (!hasPrev) {
      void slider.offsetWidth;
      slider.style.transition = "";
      containerEl.dataset.sliderInit = "1";
    }
  }

  function enhanceRangeSlider(inputEl) {
    if (!inputEl || inputEl.dataset.smoothRange === "1") return;
    inputEl.dataset.smoothRange = "1";
    let animRaf = 0;
    let commitTimer = null;
    let targetVal = Number(inputEl.value || 0);

    function cancelAnim() {
      if (animRaf) {
        cancelAnimationFrame(animRaf);
        animRaf = 0;
      }
      if (commitTimer) {
        clearTimeout(commitTimer);
        commitTimer = null;
      }
    }

    function animateTo(nextTarget) {
      const min = Number(inputEl.min || 0);
      const max = Number(inputEl.max || 100);
      targetVal = clamp(nextTarget, min, max);
      const startVal = Number(inputEl.value || 0);
      const startTime = performance.now();
      const dur = prefersReducedMotion() ? 0 : 150;
      cancelAnim();
      if (dur <= 0) {
        if (!inputEl.isConnected) return;
        inputEl.value = String(targetVal);
        inputEl.dispatchEvent(new Event("input", { bubbles: true }));
        commitTimer = setTimeout(() => {
          commitTimer = null;
          if (inputEl.isConnected) inputEl.dispatchEvent(new Event("change", { bubbles: true }));
        }, 90);
        return;
      }
      function step(now) {
        if (!inputEl.isConnected) {
          animRaf = 0;
          return;
        }
        const t = Math.min(1, (now - startTime) / dur);
        const eased = 1 - Math.pow(1 - t, 3);
        const val = startVal + (targetVal - startVal) * eased;
        inputEl.value = String(val);
        inputEl.dispatchEvent(new Event("input", { bubbles: true }));
        if (t < 1) {
          animRaf = requestAnimationFrame(step);
        } else {
          animRaf = 0;
          clearTimeout(commitTimer);
          commitTimer = setTimeout(() => {
            commitTimer = null;
            if (inputEl.isConnected) inputEl.dispatchEvent(new Event("change", { bubbles: true }));
          }, 120);
        }
      }
      animRaf = requestAnimationFrame(step);
    }

    inputEl.addEventListener("pointerdown", () => {
      cancelAnim();
      targetVal = Number(inputEl.value || 0);
    });

    inputEl.addEventListener("wheel", (e) => {
      if (Math.abs(e.deltaY) < 0.5 && Math.abs(e.deltaX) < 0.5) return;
      e.preventDefault();
      const min = Number(inputEl.min || 0);
      const max = Number(inputEl.max || 100);
      const span = Math.max(1, max - min);
      const dir = (e.deltaY || e.deltaX) < 0 ? 1 : -1;
      const base = animRaf ? targetVal : Number(inputEl.value || 0);
      animateTo(base + dir * (span * 0.04));
    }, { passive: false });
  }

  let activePickerEl = null;
  let activeCleanup = null;

  function closeColorPicker() {
    let closed = false;
    if (activePickerEl) {
      closed = true;
      const target = activePickerEl;
      activePickerEl = null;
      if (prefersReducedMotion()) {
        target.remove();
      } else {
        target.classList.add("is-closing");
        setTimeout(() => target.remove(), 170);
      }
    }
    if (activeCleanup) {
      activeCleanup();
      activeCleanup = null;
    }
    return closed;
  }

  function openColorPicker({ anchorEl, initialColor, onInput, onChange }) {
    closeColorPicker();
    closeSelectMenu();

    const rgb0 = hexToRgbObj(initialColor);
    let hsv = rgbToHsv(rgb0.r, rgb0.g, rgb0.b);

    const pop = document.createElement("div");
    pop.className = "aura-popover glass-panel color-popover";

    const svWrap = document.createElement("div");
    svWrap.className = "cp-sv-wrap";
    const svCanvas = document.createElement("canvas");
    svCanvas.width = 220;
    svCanvas.height = 132;
    svCanvas.className = "cp-sv-canvas";
    const svCursor = document.createElement("div");
    svCursor.className = "cp-sv-cursor";
    svWrap.append(svCanvas, svCursor);

    const hueTrack = document.createElement("div");
    hueTrack.className = "cp-hue-track";
    const hueKnob = document.createElement("div");
    hueKnob.className = "cp-hue-knob";
    hueTrack.appendChild(hueKnob);

    const presets = ["#d8c0a8", "#f2efe9", "#8da38e", "#b86f58", "#6b7f94", "#3b82f6", "#6366f1", "#27272a"];
    const swatchRow = document.createElement("div");
    swatchRow.className = "cp-swatches";
    presets.forEach((hex) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cp-swatch";
      btn.style.background = hex;
      btn.addEventListener("click", () => {
        const c = hexToRgbObj(hex);
        hsv = rgbToHsv(c.r, c.g, c.b);
        syncUI(true);
      });
      swatchRow.appendChild(btn);
    });

    const bottomRow = document.createElement("div");
    bottomRow.className = "cp-bottom-row";
    const previewDot = document.createElement("span");
    previewDot.className = "cp-preview-dot";
    const hexInput = document.createElement("input");
    hexInput.type = "text";
    hexInput.className = "cp-hex-input";
    hexInput.maxLength = 7;

    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.className = "drawer-done-btn cp-ok-btn";
    okBtn.textContent = "ОК";
    okBtn.addEventListener("click", () => {
      const curHex = getCurrentHex();
      if (onChange) onChange(curHex);
      closeColorPicker();
    });

    bottomRow.append(previewDot, hexInput, okBtn);
    pop.append(svWrap, hueTrack, swatchRow, bottomRow);
    document.body.appendChild(pop);
    activePickerEl = pop;

    const rect = anchorEl.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();
    let left = rect.right - popRect.width;
    let top = rect.bottom + 8;
    if (left < 12) left = 12;
    if (left + popRect.width > window.innerWidth - 12) left = window.innerWidth - popRect.width - 12;
    if (top + popRect.height > window.innerHeight - 12) top = Math.max(12, rect.top - popRect.height - 8);
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;

    function getCurrentHex() {
      const rgb = hsvToRgb(hsv.h, hsv.s, hsv.v);
      return rgbToHex(rgb.r, rgb.g, rgb.b);
    }

    function drawSV() {
      const ctx = svCanvas.getContext("2d");
      const w = svCanvas.width;
      const h = svCanvas.height;
      ctx.fillStyle = `hsl(${hsv.h}, 100%, 50%)`;
      ctx.fillRect(0, 0, w, h);

      const whiteGrad = ctx.createLinearGradient(0, 0, w, 0);
      whiteGrad.addColorStop(0, "#ffffff");
      whiteGrad.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = whiteGrad;
      ctx.fillRect(0, 0, w, h);

      const blackGrad = ctx.createLinearGradient(0, 0, 0, h);
      blackGrad.addColorStop(0, "rgba(0,0,0,0)");
      blackGrad.addColorStop(1, "#000000");
      ctx.fillStyle = blackGrad;
      ctx.fillRect(0, 0, w, h);
    }

    function syncUI(commit) {
      drawSV();
      const hex = getCurrentHex();
      svCursor.style.left = `${hsv.s * 100}%`;
      svCursor.style.top = `${(1 - hsv.v) * 100}%`;
      hueKnob.style.left = `${(hsv.h / 360) * 100}%`;
      previewDot.style.background = hex;
      hexInput.value = hex;
      if (onInput) onInput(hex);
      if (commit && onChange) onChange(hex);
    }

    function trackDrag(el, onMove) {
      let dragging = false;
      const handle = (ev) => {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) return;
        const x = clamp((ev.clientX - r.left) / r.width, 0, 1);
        const y = clamp((ev.clientY - r.top) / r.height, 0, 1);
        onMove(x, y);
      };
      const finish = (ev) => {
        if (!dragging) return;
        dragging = false;
        if (ev && ev.pointerId !== undefined && el.hasPointerCapture && el.hasPointerCapture(ev.pointerId)) {
          try {
            el.releasePointerCapture(ev.pointerId);
          } catch {
          }
        }
        if (onChange) onChange(getCurrentHex());
      };
      el.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        dragging = true;
        if (e.pointerId !== undefined && el.setPointerCapture) {
          try {
            el.setPointerCapture(e.pointerId);
          } catch {
          }
        }
        handle(e);
      });
      el.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        handle(e);
      });
      el.addEventListener("pointerup", finish);
      el.addEventListener("pointercancel", finish);
      el.addEventListener("lostpointercapture", () => {
        if (dragging) finish();
      });
    }

    trackDrag(svWrap, (x, y) => {
      hsv.s = x;
      hsv.v = 1 - y;
      syncUI(false);
    });

    trackDrag(hueTrack, (x) => {
      hsv.h = x * 360;
      syncUI(false);
    });

    hexInput.addEventListener("input", () => {
      const val = hexInput.value.trim();
      if (/^#[0-9a-fA-F]{6}$/.test(val)) {
        const c = hexToRgbObj(val);
        hsv = rgbToHsv(c.r, c.g, c.b);
        drawSV();
        svCursor.style.left = `${hsv.s * 100}%`;
        svCursor.style.top = `${(1 - hsv.v) * 100}%`;
        hueKnob.style.left = `${(hsv.h / 360) * 100}%`;
        previewDot.style.background = val;
        if (onInput) onInput(val);
        if (onChange) onChange(val);
      }
    });

    const onOutside = (e) => {
      if (!pop.contains(e.target) && e.target !== anchorEl && !anchorEl.contains(e.target)) {
        if (onChange) onChange(getCurrentHex());
        closeColorPicker();
      }
    };
    const outsideTimer = setTimeout(() => document.addEventListener("mousedown", onOutside), 0);
    activeCleanup = () => {
      clearTimeout(outsideTimer);
      document.removeEventListener("mousedown", onOutside);
    };

    syncUI(false);
  }

  let activeSelectMenu = null;
  let activeSelectCleanup = null;

  function closeSelectMenu(restoreFocus) {
    let closed = false;
    if (activeSelectMenu) {
      closed = true;
      const target = activeSelectMenu;
      activeSelectMenu = null;
      const owner = target._ownerSelect;
      if (owner && owner._auraTrigger) {
        owner._auraTrigger.setAttribute("aria-expanded", "false");
        if (restoreFocus) owner._auraTrigger.focus();
      }
      if (prefersReducedMotion()) {
        target.remove();
      } else {
        target.classList.add("is-closing");
        setTimeout(() => target.remove(), 170);
      }
    }
    if (activeSelectCleanup) {
      activeSelectCleanup();
      activeSelectCleanup = null;
    }
    return closed;
  }

  function enhanceSelect(selectEl) {
    if (!selectEl) return;
    if (selectEl.dataset.enhanced === "1") {
      syncEnhancedSelect(selectEl);
      return;
    }
    selectEl.dataset.enhanced = "1";
    selectEl.classList.add("native-select-hidden");

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = `aura-select-trigger ${selectEl.className.replace("native-select-hidden", "").trim()}`;
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    const ariaLabel = selectEl.getAttribute("aria-label");
    if (ariaLabel) trigger.setAttribute("aria-label", ariaLabel);

    const labelSpan = document.createElement("span");
    labelSpan.className = "aura-select-label";
    const caret = document.createElement("span");
    caret.className = "aura-select-caret";
    caret.textContent = "▾";

    trigger.append(labelSpan, caret);
    selectEl.parentNode.insertBefore(trigger, selectEl.nextSibling);
    selectEl._auraTrigger = trigger;

    syncEnhancedSelect(selectEl);

    trigger.addEventListener("click", (e) => {
      e.stopPropagation();
      if (activeSelectMenu && activeSelectMenu._ownerSelect === selectEl) {
        closeSelectMenu();
        return;
      }
      openSelectMenu(selectEl, trigger);
    });

    selectEl.addEventListener("change", () => syncEnhancedSelect(selectEl));
  }

  function syncEnhancedSelect(selectEl) {
    const trigger = selectEl._auraTrigger;
    if (!trigger) return;
    const opt = selectEl.options[selectEl.selectedIndex];
    trigger.querySelector(".aura-select-label").textContent = opt ? opt.textContent : "";
  }

  function openSelectMenu(selectEl, trigger) {
    closeSelectMenu();
    closeColorPicker();

    const menu = document.createElement("div");
    menu.className = "aura-popover glass-panel aura-select-menu";
    menu.setAttribute("role", "listbox");
    menu._ownerSelect = selectEl;
    trigger.setAttribute("aria-expanded", "true");

    const optionButtons = [];
    [...selectEl.options].forEach((opt) => {
      const btn = document.createElement("button");
      btn.type = "button";
      const isSelected = opt.value === selectEl.value;
      btn.className = `aura-select-option${isSelected ? " active" : ""}`;
      btn.setAttribute("role", "option");
      btn.setAttribute("aria-selected", String(isSelected));

      const txt = document.createElement("span");
      txt.textContent = opt.textContent;
      const mark = document.createElement("span");
      mark.className = "aura-select-check";
      mark.textContent = isSelected ? "✓" : "";

      btn.append(txt, mark);
      btn.addEventListener("click", () => {
        selectEl.value = opt.value;
        syncEnhancedSelect(selectEl);
        closeSelectMenu(true);
        selectEl.dispatchEvent(new Event("change", { bubbles: true }));
      });
      optionButtons.push(btn);
      menu.appendChild(btn);
    });

    document.body.appendChild(menu);
    activeSelectMenu = menu;

    const r = trigger.getBoundingClientRect();
    const width = Math.max(r.width, 150);
    menu.style.minWidth = `${width}px`;
    const mr = menu.getBoundingClientRect();
    const menuWidth = Math.max(width, mr.width);
    let left = r.left;
    let top = r.bottom + 6;
    if (left + menuWidth > window.innerWidth - 12) left = window.innerWidth - menuWidth - 12;
    if (top + mr.height > window.innerHeight - 12) top = Math.max(12, r.top - mr.height - 6);
    menu.style.left = `${Math.max(12, left)}px`;
    menu.style.top = `${top}px`;

    const selectedBtn = optionButtons.find((b) => b.classList.contains("active")) || optionButtons[0];
    if (selectedBtn) selectedBtn.focus();

    const onKeyDown = (e) => {
      const idx = optionButtons.indexOf(document.activeElement);
      if (e.key === "ArrowDown") {
        e.preventDefault();
        const next = optionButtons[(idx + 1 + optionButtons.length) % optionButtons.length];
        if (next) next.focus();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        const prev = optionButtons[(idx - 1 + optionButtons.length) % optionButtons.length];
        if (prev) prev.focus();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeSelectMenu(true);
      }
    };
    menu.addEventListener("keydown", onKeyDown);

    const onOutside = (e) => {
      if (!menu.contains(e.target) && e.target !== trigger && !trigger.contains(e.target)) {
        closeSelectMenu();
      }
    };
    const outsideTimer = setTimeout(() => document.addEventListener("mousedown", onOutside), 0);
    activeSelectCleanup = () => {
      clearTimeout(outsideTimer);
      document.removeEventListener("mousedown", onOutside);
      menu.removeEventListener("keydown", onKeyDown);
    };
  }

  window.AuraUI = {
    openColorPicker,
    closeColorPicker,
    enhanceSelect,
    syncEnhancedSelect,
    closeSelectMenu,
    showEl,
    hideEl,
    syncSlidingIndicator,
    enhanceRangeSlider
  };
})();
