(function () {
  "use strict";

  const CHAPTERS = [
    {
      start: 0,
      title: "1. Create a new CV",
      detail: "Paste a job advert or link—or pick Build a general CV (which hides vacancy-only cards)—then choose Learner or Professional."
    },
    {
      start: 6,
      title: "2. Import an existing CV",
      detail: "Upload PDF, DOCX, or TXT privately in your browser, tick the details to copy, and confirm."
    },
    {
      start: 12,
      title: "3. Update CV & what goes where",
      detail: "Check evidence vs the advert offline ($0) on Role, then edit across Profile, Evidence, Letter, and Practice."
    },
    {
      start: 23,
      title: "4. Preview, save & export",
      detail: "Inspect the live CV, cover letter, and STAR cards, Print/Save as PDF, Download editable Word / Export to Google Docs, or save a JSON/Share Code backup."
    }
  ];

  function initIntroGuide() {
    const dialog = document.getElementById("introGuideDialog");
    const video = document.getElementById("introGuideVideo");
    const closeBtn = document.getElementById("introGuideClose");
    const captionEl = document.getElementById("introGuideCaption");
    if (!dialog || !video) return;

    const chapterBtns = Array.from(dialog.querySelectorAll("[data-intro-chapter]"));
    let lastTrigger = null;
    let activeChapterIdx = -1;

    function setActiveChapter(index) {
      const safeIndex = Math.max(0, Math.min(CHAPTERS.length - 1, index));
      if (safeIndex === activeChapterIdx) return;
      activeChapterIdx = safeIndex;
      chapterBtns.forEach((btn, i) => {
        const active = i === safeIndex;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-pressed", String(active));
      });
      if (captionEl) {
        const ch = CHAPTERS[safeIndex];
        captionEl.replaceChildren();
        const heading = document.createElement("strong");
        heading.textContent = ch.title;
        const body = document.createElement("span");
        body.textContent = ch.detail;
        captionEl.append(heading, body);
      }
    }

    function openGuide(trigger) {
      lastTrigger = trigger || document.activeElement;
      if (video.preload === "none") {
        video.preload = "metadata";
      }
      if (!dialog.open) dialog.showModal();
      setActiveChapter(0);
      if (closeBtn) closeBtn.focus();
    }

    ["introGuideOpenLanding", "introGuideOpenWorkspace", "introGuideOpenOnboarding"].forEach((id) => {
      const btn = document.getElementById(id);
      if (btn) btn.addEventListener("click", () => openGuide(btn));
    });

    if (closeBtn) {
      closeBtn.addEventListener("click", () => dialog.close());
    }

    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });

    dialog.addEventListener("close", () => {
      if (!video.paused) video.pause();
      if (lastTrigger && typeof lastTrigger.focus === "function" && lastTrigger.isConnected) {
        lastTrigger.focus({ preventScroll: true });
      }
    });

    chapterBtns.forEach((btn, idx) => {
      btn.addEventListener("click", () => {
        const targetTime = Number(btn.dataset.start || CHAPTERS[idx]?.start || 0);
        setActiveChapter(idx);
        const seekAndPlay = () => {
          try {
            video.currentTime = targetTime;
          } catch (_) {
            // Ignore seek errors before metadata completes.
          }
          const playResult = video.play();
          if (playResult && typeof playResult.catch === "function") {
            playResult.catch(() => {});
          }
        };
        if (video.readyState >= 1) {
          seekAndPlay();
        } else {
          video.preload = "auto";
          video.addEventListener("loadedmetadata", seekAndPlay, { once: true });
          video.load();
        }
      });
    });

    video.addEventListener("timeupdate", () => {
      const t = video.currentTime || 0;
      let activeIdx = 0;
      for (let i = 0; i < CHAPTERS.length; i++) {
        if (t >= CHAPTERS[i].start) activeIdx = i;
      }
      setActiveChapter(activeIdx);
    });

    dialog.querySelectorAll("[data-intro-jump-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tabKey = btn.dataset.introJumpTab;
        dialog.close();
        const mainApp = document.getElementById("mainApp");
        const tabBtn = document.querySelector(`[data-tab="${tabKey}"]`);
        if (mainApp && getComputedStyle(mainApp).display === "none") {
          const startBtn = document.getElementById("startBtn");
          if (startBtn && !startBtn.hidden) startBtn.click();
          else {
            const generalRadio = document.querySelector('.intake-modes input[value="general"]');
            const submitBtn = document.getElementById("startDraftBtn");
            if (generalRadio) generalRadio.checked = true;
            if (submitBtn) submitBtn.click();
          }
        }
        if (tabBtn) tabBtn.click();
      });
    });

    const importActionBtn = document.getElementById("introGuideActionImport");
    if (importActionBtn) {
      importActionBtn.addEventListener("click", () => {
        dialog.close();
        const mainApp = document.getElementById("mainApp");
        const inWorkspace = mainApp && getComputedStyle(mainApp).display !== "none";
        const trigger = document.getElementById(inWorkspace ? "cvImportOpenWorkspace" : "cvImportOpenLanding");
        if (trigger) trigger.click();
      });
    }

    const createActionBtn = document.getElementById("introGuideActionCreate");
    if (createActionBtn) {
      createActionBtn.addEventListener("click", () => {
        dialog.close();
        const vacancyField = document.getElementById("landingVacancy");
        const mainApp = document.getElementById("mainApp");
        if (mainApp && getComputedStyle(mainApp).display !== "none") {
          const homeBtn = document.getElementById("workspaceHomeBtn");
          if (homeBtn) homeBtn.click();
        }
        if (vacancyField) vacancyField.focus();
      });
    }

    setActiveChapter(0);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initIntroGuide, { once: true });
  } else {
    initIntroGuide();
  }
})();
