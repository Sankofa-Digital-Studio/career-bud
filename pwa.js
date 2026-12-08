(function () {
  "use strict";

  let swRegistration = null;
  let waitingWorker = null;
  let deferredInstallPrompt = null;
  let reloadingOnUpdate = false;
  let userInitiatedUpdate = false;

  function ensureUpdateBanner() {
    let banner = document.getElementById("pwaUpdateBanner");
    if (banner) return banner;

    banner = document.createElement("aside");
    banner.id = "pwaUpdateBanner";
    banner.className = "pwa-update-banner no-print";
    banner.setAttribute("role", "status");
    banner.setAttribute("aria-live", "polite");
    banner.hidden = true;

    const copy = document.createElement("div");
    copy.className = "pwa-update-copy";
    const title = document.createElement("strong");
    title.textContent = "A CareerBud update is ready";
    const detail = document.createElement("span");
    detail.textContent = "Saved drafts and evidence stay on this device.";
    copy.append(title, detail);

    const actions = document.createElement("div");
    actions.className = "pwa-update-actions";

    const applyBtn = document.createElement("button");
    applyBtn.id = "pwaUpdateApply";
    applyBtn.type = "button";
    applyBtn.className = "pwa-update-btn pwa-update-btn-primary";
    applyBtn.textContent = "Update now";

    const dismissBtn = document.createElement("button");
    dismissBtn.id = "pwaUpdateDismiss";
    dismissBtn.type = "button";
    dismissBtn.className = "pwa-update-btn pwa-update-btn-secondary";
    dismissBtn.textContent = "Later";

    actions.append(applyBtn, dismissBtn);
    banner.append(copy, actions);
    document.body.appendChild(banner);

    applyBtn.addEventListener("click", applyUpdate);
    dismissBtn.addEventListener("click", () => {
      banner.hidden = true;
    });

    return banner;
  }

  function showUpdateBanner(worker) {
    if (!worker) return;
    waitingWorker = worker;
    const banner = ensureUpdateBanner();
    const applyBtn = document.getElementById("pwaUpdateApply");
    if (applyBtn) {
      applyBtn.disabled = false;
      applyBtn.textContent = "Update now";
    }
    banner.hidden = false;
  }

  function applyUpdate() {
    const worker = waitingWorker || swRegistration?.waiting;
    if (!worker) return false;
    const applyBtn = document.getElementById("pwaUpdateApply");
    if (applyBtn) {
      applyBtn.disabled = true;
      applyBtn.textContent = "Updating…";
    }
    userInitiatedUpdate = true;
    worker.postMessage({ type: "SKIP_WAITING" });
    return true;
  }

  function watchRegistration(registration) {
    swRegistration = registration;
    if (registration.waiting) {
      showUpdateBanner(registration.waiting);
    }

    registration.addEventListener("updatefound", () => {
      const installing = registration.installing;
      if (!installing) return;
      installing.addEventListener("statechange", () => {
        if (
          installing.state === "installed" &&
          navigator.serviceWorker.controller
        ) {
          showUpdateBanner(registration.waiting || installing);
        }
      });
    });
  }

  function initInstallButton() {
    const installBtn = document.getElementById("pwaInstallBtn");

    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      deferredInstallPrompt = event;
      if (installBtn) installBtn.hidden = false;
    });

    window.addEventListener("appinstalled", () => {
      deferredInstallPrompt = null;
      if (installBtn) installBtn.hidden = true;
    });

    if (installBtn) {
      installBtn.addEventListener("click", async () => {
        if (!deferredInstallPrompt) return;
        const promptEvent = deferredInstallPrompt;
        deferredInstallPrompt = null;
        installBtn.hidden = true;
        try {
          await promptEvent.prompt();
          await promptEvent.userChoice;
        } catch (_) {
          // Ignore dismissed or interrupted install prompt errors.
        }
      });
    }
  }

  function initServiceWorker() {
    if (!("serviceWorker" in navigator) || !window.isSecureContext) return;

    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if ((!hadController && !userInitiatedUpdate) || reloadingOnUpdate) return;
      reloadingOnUpdate = true;
      window.location.reload();
    });

    const register = () => {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then(watchRegistration)
        .catch(() => {
          // Keep app functional even if registration fails in restricted embeds.
        });
    };

    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
  }

  initInstallButton();
  initServiceWorker();

  window.__CAREERBUD_PWA__ = {
    getRegistration: () => swRegistration,
    checkForUpdate: () => (swRegistration ? swRegistration.update() : Promise.resolve(null)),
    applyUpdate
  };
})();
