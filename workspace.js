"use strict";

const workspaceDisclosures = [];
let workspaceSlot = "";
let workspacePreview;
let currentDocumentState;
const viewedDocuments = new Map();

function createDisclosure(card, title, fieldIds, stateLabel = "Has details") {
  const disclosure = document.createElement("details");
  disclosure.className = "card workspace-disclosure";
  const summary = document.createElement("summary");
  const label = document.createElement("span");
  label.className = "disclosure-title";
  label.replaceChildren(title);
  const state = document.createElement("span");
  state.className = "disclosure-state";
  const icon = document.createElement("span");
  icon.className = "disclosure-icon";
  icon.setAttribute("aria-hidden", "true");
  summary.append(label, state, icon);
  const body = document.createElement("div");
  body.className = "disclosure-body";
  body.append(card);
  disclosure.append(summary, body);
  workspaceDisclosures.push({ disclosure, state, fieldIds, stateLabel, filled: false });
  return disclosure;
}

function initWorkspaceUI() {
  const groupings = [
    ["crmSlotSelect", "Applications and outcomes", []],
    ["firmName", "Employer and role", ["firmName", "targetRole", "firmEmail", "firmWebsite", "firmSiteNote"], true],
    ["jobDescInput", "Vacancy details", ["vacancyUrl", "jobDescInput"], true],
    ["fullName", "Contact details", ["fullName", "location", "phone", "email", "linkedin", "institution", "languages", "driversLicence"]],
    ["headline", "Profile and capabilities", ["headline", "profileSummary", "proof1", "proof2", "proof3", "capabilities"]],
    ["role1Title", "Experience", ["yearsExp", "registrations", "role1Title", "role1Org", "role1Dates", "role1Bullets", "role2Title", "role2Org", "role2Dates", "role2Bullets"]],
    ["degreeTitle", "Education and qualifications", ["qualType", "nqfLevel", "degreeTitle", "degreeInstitution", "degreeDates", "schoolLine", "wilStatus", "modules", "activities"]],
    ["portfolioUrl", "Portfolio or transcript", ["portfolioUrl"]],
    ["openPara", "Cover letter", ["openPara", "valuePara", "firmLine", "closePara"]],
    ["designPreset", "Document style", []],
    ["helpMode", "Outreach and practice guide", []],
    ["openSimFromPanelBtn", "Mock interview", []]
  ];
  groupings.forEach(([id, title, fields, vacancyOnly]) => {
    const card = document.getElementById(id).closest(".card, .crm-bar");
    const marker = document.createComment(title);
    card.replaceWith(marker);
    const heading = card.querySelector("h3");
    if (heading) heading.classList.add("workspace-replaced-heading");
    card.classList.remove("card");
    const disclosure = createDisclosure(card, title, fields);
    disclosure.toggleAttribute("data-vacancy-only", Boolean(vacancyOnly));
    marker.replaceWith(disclosure);
  });

  const transfer = document.createElement("div");
  transfer.className = "inlineActions";
  const save = document.getElementById("saveBtn");
  ["discardBtn", "exportJsonBtn", "importJsonBtn", "shareCodeBtn", "resetBtn"].forEach(id => {
    transfer.append(document.getElementById(id));
  });
  save.after(createDisclosure(transfer, "Draft tools", []));

  const outcomes = document.createElement("p");
  outcomes.id = "outcomeSummary";
  outcomes.className = "outcome-summary";
  document.getElementById("crossContamBanner").after(outcomes);

  document.getElementById("nextStepBtn").addEventListener("click", event => {
    const fieldId = event.currentTarget.dataset.field;
    if (fieldId === "previewSlideLabel") {
      showDocumentPreview();
      return;
    }
    focusWorkspaceField(fieldId);
    if (fieldId === "openSimFromPanelBtn") document.getElementById(fieldId).click();
  });
  document.getElementById("workspacePreviewBtn").addEventListener("click", showDocumentPreview);
  document.getElementById("workspaceEditBtn").addEventListener("click", () => showWorkspaceEditor(true));
  workspacePreview = initDocumentPreviews();
}

function focusWorkspaceField(fieldId) {
  const field = document.getElementById(fieldId);
  const section = field.closest(".sectionEditor");
  document.querySelector(`[data-tab="${section.dataset.section}"]`).click();
  field.closest("details").open = true;
  field.focus();
}

function syncWorkspaceDisclosures(state, baseline, slotKey) {
  workspaceDisclosures.forEach(group => {
    if (group.disclosure.hasAttribute("data-vacancy-only")) {
      group.disclosure.hidden = state.applicationMode === "general";
    }
    const filled = group.fieldIds.some(id => {
      const value = String(state[id] ?? "").trim();
      return value && value !== String(baseline[id] ?? "").trim();
    });
    if (slotKey !== workspaceSlot || filled !== group.filled) {
      if (filled || !group.disclosure.contains(document.activeElement)) group.disclosure.open = filled;
    }
    group.filled = filled;
    group.disclosure.toggleAttribute("data-filled", filled);
    group.state.textContent = filled ? group.stateLabel : "";
  });
  workspaceSlot = slotKey;
}

function createDocumentRail({ rail, slides, names, previous, next, label, onSelect = () => {} }) {
  let activeIndex = 0;
  function update(index) {
    activeIndex = index;
    slides.forEach((slide, i) => {
      if (i !== index && slide.contains(document.activeElement)) label.focus({ preventScroll: true });
      slide.inert = i !== index;
    });
    const height = slides[index].offsetHeight;
    if (height) rail.style.setProperty("--current-slide-height", `${height}px`);
    const title = `${names[index]} · ${index + 1} of ${slides.length}`;
    if (label.textContent !== title) label.textContent = title;
    previous.setAttribute("aria-disabled", String(index === 0));
    next.setAttribute("aria-disabled", String(index === slides.length - 1));
    onSelect(index);
  }
  const clamp = (index) => Math.max(0, Math.min(slides.length - 1, index));
  function moveTo(requestedIndex) {
    const index = clamp(requestedIndex);
    if (index !== activeIndex) rail.scrollTo({ left: index * rail.clientWidth, behavior: "instant" });
    update(index);
  }
  previous.addEventListener("click", () => moveTo(activeIndex - 1));
  next.addEventListener("click", () => moveTo(activeIndex + 1));
  rail.addEventListener("scroll", () => {
    if (rail.clientWidth) update(clamp(Math.round(rail.scrollLeft / rail.clientWidth)));
  }, { passive: true });
  const observer = new ResizeObserver(() => update(activeIndex));
  slides.forEach(slide => observer.observe(slide));
  update(0);
  return { moveTo };
}

function initDocumentPreviews() {
  const rail = document.querySelector(".preview-body");
  const names = ["CV", "Cover letter", "Interview and outreach"];
  const slides = Array.from(rail.querySelectorAll(":scope > .paper"), (paper, i) => {
    const slide = document.createElement("div");
    slide.className = "preview-slide";
    slide.setAttribute("role", "group");
    slide.setAttribute("aria-label", names[i]);
    paper.replaceWith(slide);
    slide.append(paper);
    if (i < 2) {
      const empty = document.createElement("div");
      empty.className = "preview-empty";
      const heading = document.createElement("h2");
      heading.textContent = i === 0 ? "Your CV preview" : "Your cover letter preview";
      const hint = document.createElement("p");
      hint.textContent = i === 0 ? "Add contact details, experience or education to see your CV here." : "Draft your opening or add a relevant example to see your letter here.";
      empty.append(heading, hint);
      slide.append(empty);
    }
    return slide;
  });
  return createDocumentRail({
    rail, slides, names,
    previous: document.getElementById("previewPrev"),
    next: document.getElementById("previewNext"),
    label: document.getElementById("previewSlideLabel")
  });
}

function initSampleApplication() {
  const rail = document.getElementById("sampleRail");
  const slides = [...rail.querySelectorAll(".sample-slide")];
  const tabs = [...document.querySelectorAll("[data-sample-index]")];
  const names = ["CV", "Cover letter", "Interview"];
  const label = document.getElementById("samplePosition");
  label.tabIndex = -1;
  const carousel = createDocumentRail({
    rail, slides, names, label,
    previous: document.getElementById("samplePrev"),
    next: document.getElementById("sampleNext"),
    onSelect: (index) => tabs.forEach((tab, i) => tab.setAttribute("aria-pressed", String(i === index)))
  });
  tabs.forEach((tab, index) => tab.addEventListener("click", () => carousel.moveTo(index)));
  const dialog = document.getElementById("sampleDialog");
  let focusReturn;
  rail.addEventListener("click", (event) => {
    const slide = event.target.closest(".sample-slide");
    if (!slide || slide.inert || dialog.open) return;
    focusReturn = slide.querySelector(".sample-enlarge");
    document.getElementById("sampleDialogTitle").textContent = `Sample ${names[slides.indexOf(slide)].toLowerCase()}`;
    document.getElementById("sampleDialogContent").replaceChildren(slide.querySelector(".sample-paper").cloneNode(true));
    dialog.showModal();
    dialog.scrollTop = 0;
  });
  document.getElementById("closeSampleDialog").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener("close", () => focusReturn?.focus({ preventScroll: true }));
}

function parseVacancyEntry(value) {
  const text = value.trim();
  if (!text) return { error: "Paste a job advert or enter its web link to continue." };
  const looksLikeLink = !/\s/.test(text) && /^(?:[a-z][a-z0-9+.-]*:|\/\/|www\.|[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:[/:?#]|$))/i.test(text);
  if (!looksLikeLink) return { jobDescInput: text };
  const vacancyUrl = normalizeVacancyUrl(text);
  return vacancyUrl ? { vacancyUrl } : { error: "Enter a valid web link or paste the text from the advert." };
}

function normalizeVacancyUrl(value) {
  const input = String(value ?? "").trim();
  if (!input || /\s/.test(input)) return "";
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(input) ? input : `https://${input}`);
    return ["http:", "https:"].includes(url.protocol) && url.hostname.includes(".") &&
      !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}

function initCareerEntry(startDraft) {
  const form = document.getElementById("landing-draft-form");
  const vacancy = document.getElementById("landingVacancy");
  const error = document.getElementById("intake-error");
  const sync = () => {
    const general = form.elements.entryMode.value === "general";
    document.getElementById("landing-vacancy-fields").hidden = general;
    document.getElementById("landing-general-hint").hidden = !general;
    document.getElementById("startDraftLabel").textContent = general ? "Start my CV" : "Start application";
    vacancy.required = !general;
    vacancy.removeAttribute("aria-invalid");
    error.textContent = "";
  };
  form.querySelector(".intake-modes").addEventListener("change", sync);
  vacancy.addEventListener("input", () => { error.textContent = ""; vacancy.removeAttribute("aria-invalid"); });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const applicationMode = form.elements.entryMode.value;
    const initial = applicationMode === "general" ? {} : parseVacancyEntry(vacancy.value);
    if (initial.error) {
      error.textContent = initial.error;
      vacancy.setAttribute("aria-invalid", "true");
      vacancy.focus();
      return;
    }
    startDraft(document.getElementById("landingPathway").value, { ...initial, applicationMode });
    form.reset();
    sync();
  });
  sync();
  initSampleApplication();
}

function renderPreviewContentState(state, slot, baseline) {
  const cvFields = ["fullName", "email", "phone", "location", "linkedin", "headline", "profileSummary", "proof1", "proof2", "proof3", "capabilities",
    "role1Title", "role1Org", "role1Dates", "role1Bullets", "role2Title", "role2Org", "role2Dates", "role2Bullets", "qualType", "nqfLevel",
    "degreeTitle", "degreeInstitution", "degreeDates", "schoolLine", "modules", "activities", "portfolioUrl", "languages", "driversLicence",
    ...(state.audience === "learner" ? ["wilStatus"] : ["yearsExp", "registrations"])];
  const letterFields = ["openPara", "valuePara", "firmLine", "closePara"];
  const value = (data, field) => String(data[field] ?? "").trim();
  const hasCv = cvFields.some(field => value(state, field));
  const hasLetter = letterFields.some(field => value(state, field));
  document.getElementById("cvPaper").parentElement.toggleAttribute("data-empty", !hasCv);
  document.getElementById("clPaper").parentElement.toggleAttribute("data-empty", !hasLetter);
  const viewable = [...cvFields, ...letterFields, "audience", "themePreset", "designPreset", "firmName", "targetRole",
    ...(state.portfolioUrl ? ["portfolioLabel"] : [])];
  const snapshot = Object.fromEntries(viewable.map(field => [field, value(state, field)]));
  currentDocumentState = { slot, snapshot, hasCv, hasLetter };
  const previous = viewedDocuments.get(slot) ?? baseline;
  updatePreviewBadge(hasCv || hasLetter, viewable.filter(field => snapshot[field] !== value(previous, field)).length);
}

function updatePreviewBadge(available, count) {
  const button = document.getElementById("workspacePreviewBtn");
  const badge = document.getElementById("previewChangeCount");
  const status = document.getElementById("previewChangeStatus");
  button.disabled = !available;
  badge.hidden = !available || count === 0;
  badge.textContent = badge.hidden ? "" : String(count);
  const message = !available ? "" : count ? `${count} changed ${count === 1 ? "field" : "fields"} ready to preview.` : "Preview is up to date.";
  if (status.textContent !== message) status.textContent = message;
}

function showDocumentPreview() {
  const state = currentDocumentState;
  if (!state || (!state.hasCv && !state.hasLetter)) return;
  const app = document.getElementById("mainApp");
  app.dataset.workspaceView = "preview";
  document.getElementById("workspaceEditBtn").hidden = false;
  document.getElementById("workspacePreviewBtn").hidden = true;
  document.getElementById("cvImportOpenWorkspace").hidden = true;
  viewedDocuments.set(state.slot, state.snapshot);
  updatePreviewBadge(true, 0);
  workspacePreview.moveTo(state.hasCv ? 0 : 1);
  window.scrollTo(0, 0);
  document.getElementById("previewSlideLabel").focus({ preventScroll: true });
}

function showWorkspaceEditor(focus = false) {
  document.getElementById("mainApp").dataset.workspaceView = "edit";
  document.getElementById("workspaceEditBtn").hidden = true;
  document.getElementById("workspacePreviewBtn").hidden = false;
  document.getElementById("cvImportOpenWorkspace").hidden = false;
  if (focus) {
    window.scrollTo(0, 0);
    document.querySelector("#mainApp .workspace-title").focus({ preventScroll: true });
  }
}

const outcomeStages = ["Submitted", "Interview Stage", "Offer", "Placed"];

function getApplicationReview(state, leakedFirms, samples, status) {
  const hasText = key => String(state[key] ?? "").trim().length > 0;
  const hasSample = key => hasText(key) && samples.some(sample => state[key] === sample[key]);
  const general = state.applicationMode === "general";
  if (!general && (!hasText("firmName") || !hasText("targetRole"))) {
    return ["Name the opportunity", "Use the employer and exact role title from the advert.", hasText("firmName") ? "targetRole" : "firmName"];
  }
  if (!general && leakedFirms.length) {
    return ["Check the employer name", `Your draft still mentions ${leakedFirms.join(", ")}. Check the letter and profile.`, "firmLine"];
  }
  if (!hasText("fullName") || (!hasText("email") && !hasText("phone")) || hasSample("fullName")) {
    return ["Add your contact details", "Use your own name and an email address or phone number you check.", "fullName"];
  }
  if (!general && !hasText("jobDescInput")) {
    return ["Review the job requirements", "Paste the advert so you can compare your evidence with what the employer asks for.", "jobDescInput"];
  }
  const exampleField = ["headline", "profileSummary", "proof1", "proof2", "proof3", "capabilities", "role1Title", "role1Org", "role1Bullets", "role2Title", "role2Org", "role2Bullets", "degreeTitle", "degreeInstitution", "modules", "openPara", "valuePara", "firmLine", "closePara"].find(hasSample);
  if (exampleField) {
    return ["Check the starter wording", "This field matches a built-in example. Replace any details or claims you cannot verify.", exampleField];
  }
  if (!["role1Bullets", "role2Bullets", "proof1", "proof2", "proof3"].some(hasText)) {
    const evidencePrompt = state.audience === "learner"
      ? "Choose a task from coursework, practical training or volunteering. Describe your action and what happened."
      : state.stage === "management"
        ? "Name the team or budget you were responsible for, a decision you owned and the result."
        : "Choose one requirement. Describe what you did, who or what it affected, and the result.";
    return [general ? "Add one concrete example" : "Add one example that proves fit", general && state.audience !== "learner" ? "Describe what you did, what changed and how you can show the result." : evidencePrompt, "proof1"];
  }
  if (general) {
    return ["Review your CV", "Check the preview, then save a PDF when the wording and contact details are ready.", "previewSlideLabel"];
  }
  if (!hasText("valuePara") || !hasText("firmLine")) {
    return ["Tailor the cover letter", "Connect one example to the work and give a specific reason for applying to this employer.", hasText("valuePara") ? "firmLine" : "valuePara"];
  }
  if (status === "Interview Stage") {
    return ["Practise a 90-second answer", "Use one real example and explain your own actions and the result.", "openSimFromPanelBtn"];
  }
  if (outcomeStages.includes(status) || status === "Closed") {
    return ["Keep the outcome current", "Update the record when you receive an interview, offer or placement confirmation.", "crmStatusSelect"];
  }
  return ["Review before you submit", "Check the exported PDF and follow the employer’s instructions. Record Submitted after you send it.", "crmStatusSelect"];
}

function renderNextApplicationStep(state, leakedFirms, samples, status) {
  const [title, explanation, field] = getApplicationReview(state, leakedFirms, samples, status);
  document.getElementById("nextStepTitle").textContent = title;
  document.getElementById("nextStepText").textContent = explanation;
  const button = document.getElementById("nextStepBtn");
  button.dataset.field = field;
  button.textContent = field === "previewSlideLabel" ? "View CV" : "Open next step";
}

function recordApplicationOutcome(profile, status) {
  if (!outcomeStages.includes(status)) return;
  profile.outcomes ||= {};
  profile.outcomes[status] ||= new Date().toISOString();
}

function renderApplicationOutcomes(profiles) {
  const submitted = profiles.filter(profile => profile.outcomes?.Submitted);
  const label = document.getElementById("outcomeSummary");
  if (!submitted.length) {
    label.textContent = "Record when you submit an application to start tracking interview, offer and placement rates.";
    return;
  }
  const summarize = (status, name) => {
    const count = submitted.filter(profile => profile.outcomes[status]).length;
    return `${name} ${count}/${submitted.length} (${Math.round(100 * count / submitted.length)}%)`;
  };
  label.textContent = [
    summarize("Interview Stage", "Interviews"),
    summarize("Offer", "Offers"),
    summarize("Placed", "Placements")
  ].join(" · ");
}
