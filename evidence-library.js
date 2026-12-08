"use strict";

(() => {
  const pathways = {
    nsc: ["NSC matriculant", "Think of a school project, practical assessment or volunteering task. A small completed task can still show what you did."],
    dhet: ["DHET student", "Use coursework, a workshop practical, a supervised project or a report you completed during your studies."],
    qcto: ["QCTO learner", "Use a completed practical task, workplace logbook entry or work product. Name your own part in the task."],
    university: ["University graduate", "Use a capstone, lab report, research project, prototype or internship deliverable."],
    professional: ["Professional", "Use a completed work project, process improvement, decision, deliverable or example of leading a team."]
  };
  const byId = id => document.getElementById(id);
  const library = byId("evidence-library");
  const landing = byId("landingPage");
  const workspace = byId("mainApp");
  const dialog = byId("evidenceDialog");
  const form = byId("evidenceForm");
  const fields = form.elements;
  const list = byId("evidenceList");
  const status = byId("evidenceStatus");
  const save = byId("evidenceSave");
  const add = byId("evidenceAdd");
  const search = byId("evidenceSearch");
  const filter = byId("evidenceFilter");
  const filesPanel = byId("evidenceFiles");
  const sources = byId("evidenceSources");
  const error = byId("evidenceFormError");
  const textFields = ["title", "setting", "task", "action", "result"];
  let entries = [];
  let database;
  let editor = null;
  let attachmentRemovals = new Set();
  let returnView;
  let returnFocus;
  let savedHash = "";
  let busy = false;
  let dirty = false;

  Object.entries(pathways).forEach(([value, [label]]) => {
    fields.pathway.add(new Option(label, value));
    filter.add(new Option(label, value));
  });

  function openDatabase() {
    if (database) return database;
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open("careerbud-evidence", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("records", { keyPath: "id" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("The evidence database is open in another tab."));
    }).catch(reason => { database = undefined; throw reason; });
    return database;
  }

  async function readEntries() {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const request = db.transaction("records").objectStore("records").getAll();
      request.onsuccess = () => resolve(request.result.sort((a, b) => b.updated - a.updated));
      request.onerror = () => reject(request.error);
    });
  }

  async function writeEntry(record, previous, remove = false) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction("records", "readwrite");
      const store = transaction.objectStore("records");
      let conflict = false;
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(conflict
        ? new Error("This entry changed in another tab. Reopen the library to see the current version.")
        : transaction.error ?? new Error("The browser could not save the evidence."));
      if (!previous) {
        store.add(record);
        return;
      }
      const request = store.get(previous.id);
      request.onsuccess = () => {
        if (request.result?.revision !== previous.revision) {
          conflict = true;
          transaction.abort();
          return;
        }
        if (remove) store.delete(previous.id);
        else store.put(record);
      };
    });
  }

  function makeElement(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function action(label, handler) {
    const button = makeElement("button", label, "evidence-secondary");
    button.type = "button";
    button.addEventListener("click", handler);
    return button;
  }

  function downloadFile(file) {
    const href = URL.createObjectURL(file.blob);
    const link = document.createElement("a");
    link.href = href;
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(href), 30000);
  }

  function renderEntry(entry) {
    const wrapper = document.createElement("li");
    const card = makeElement("details", "", "evidence-card");
    card.dataset.evidenceId = entry.id;
    const summary = document.createElement("summary");
    const header = document.createElement("div");
    header.append(makeElement("span", `${pathways[entry.pathway][0]} · ${entry.kind}`, "evidence-meta"), makeElement("strong", entry.title));
    summary.append(header, makeElement("span", "", "evidence-disclosure-sign"));
    summary.lastElementChild.setAttribute("aria-hidden", "true");
    const body = makeElement("div", "", "evidence-card-body");
    const definition = document.createElement("dl");
    const when = entry.completed ? ` · ${entry.completed}` : "";
    const facts = [
      ["Where you did it", entry.setting + when],
      ["The task", entry.task],
      ["Your contribution", entry.action],
      ["Result or learning", entry.result],
      ["Supporting note", entry.support]
    ];
    facts.filter(([, value]) => value).forEach(([label, value]) => {
      definition.append(makeElement("dt", label), makeElement("dd", value));
    });
    body.append(definition);
    const attachments = makeElement("div", "", "evidence-attachments");
    const source = safeSourceUrl(entry.sourceUrl);
    if (source) {
      const link = makeElement("a", "Open supporting link", "evidence-secondary");
      link.href = source;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      attachments.append(link);
    }
    entry.files.forEach(file => attachments.append(action(`Download ${file.name}`, () => downloadFile(file))));
    if (attachments.childElementCount) body.append(attachments);
    const actions = makeElement("div", "", "evidence-entry-actions");
    actions.append(action("Edit", () => openEditor(entry)), action("Delete", () => removeEntry(entry)));
    body.append(actions);
    card.append(summary, body);
    wrapper.append(card);
    return wrapper;
  }

  function renderEntries() {
    const query = search.value.trim().toLocaleLowerCase();
    const open = new Set([...list.querySelectorAll("details[open]")].map(card => card.dataset.evidenceId));
    const filtered = entries.filter(entry => (
      (!filter.value || entry.pathway === filter.value) &&
      (!query || [entry.title, entry.kind, entry.setting, entry.task, entry.action, entry.result].some(value => value.toLocaleLowerCase().includes(query)))
    ));
    list.replaceChildren(...filtered.map(renderEntry));
    list.querySelectorAll("details").forEach(card => { card.open = open.has(card.dataset.evidenceId); });
    byId("evidenceEmpty").hidden = filtered.length > 0;
    byId("evidenceEmptyTitle").textContent = entries.length ? "No matching work" : "Start with one piece of work";
    byId("evidenceEmptyText").textContent = entries.length ? "Try a different search or pathway." :
      "A school project, a practical worksheet, a logbook entry or a work project can give you something specific to write about.";
  }

  async function refreshEntries() {
    try {
      entries = await readEntries();
      add.disabled = busy;
      renderEntries();
    } catch {
      add.disabled = true;
      status.textContent = "This browser could not open the evidence library. Try again in a browser window with local storage available.";
    }
  }

  function safeSourceUrl(value) {
    if (!value) return "";
    try {
      const url = new URL(value.trim());
      return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : "";
    } catch {
      return "";
    }
  }

  function pathwayHint() {
    byId("evidencePathwayHint").textContent = pathways[fields.pathway.value]?.[1] || "Choose where this work came from. You can save different pathways in the same library.";
  }

  function renderFiles() {
    const attachments = (editor?.files ?? []).filter(file => !attachmentRemovals.has(file.id));
    filesPanel.replaceChildren(...attachments.map(file => {
      const row = makeElement("div", "", "evidence-file-row");
      row.append(makeElement("span", file.name), action("Remove", () => {
        attachmentRemovals.add(file.id);
        dirty = true;
        renderFiles();
        fields.files.focus();
      }));
      return row;
    }));
  }

  function openEditor(entry = null) {
    if (busy) return;
    editor = entry;
    dirty = false;
    attachmentRemovals = new Set();
    form.reset();
    Array.from(fields).forEach(field => field.setCustomValidity?.(""));
    ["pathway", "kind", ...textFields, "completed", "support", "sourceUrl"].forEach(key => {
      fields[key].value = entry?.[key] ?? (key === "pathway" ? filter.value : "");
    });
    sources.open = Boolean(entry?.support || entry?.sourceUrl || entry?.files.length);
    byId("evidenceFormTitle").textContent = entry ? "Edit completed work" : "Add completed work";
    error.textContent = "";
    pathwayHint();
    renderFiles();
    dialog.showModal();
    (entry ? fields.title : fields.pathway).focus();
  }

  function closeEditor() {
    if (busy || (dirty && !window.confirm("Discard the unsaved changes to this evidence?"))) return;
    dialog.close();
  }

  function setBusy(value) {
    busy = value;
    save.disabled = byId("evidenceCancel").disabled = add.disabled = value;
    form.setAttribute("aria-busy", String(value));
  }

  async function removeEntry(entry) {
    if (busy || !window.confirm(`Delete “${entry.title}” and its attached files from this browser?`)) return;
    setBusy(true);
    try {
      await writeEntry(null, entry, true);
      entries = entries.filter(item => item.id !== entry.id);
      renderEntries();
      status.textContent = "Evidence deleted.";
    } catch (reason) {
      status.textContent = reason.message || "The evidence could not be deleted.";
    } finally {
      setBusy(false);
      add.focus();
    }
  }

  form.addEventListener("input", event => {
    dirty = true;
    event.target.setCustomValidity?.("");
  });
  fields.pathway.addEventListener("change", pathwayHint);
  form.addEventListener("invalid", event => {
    if (sources.contains(event.target)) sources.open = true;
  }, true);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy) return;
    for (const key of textFields) {
      if (fields[key].value.trim()) continue;
      fields[key].setCustomValidity("Enter a short description.");
      fields[key].reportValidity();
      return;
    }
    const sourceUrl = safeSourceUrl(fields.sourceUrl.value);
    if (fields.sourceUrl.value.trim() && !sourceUrl) {
      fields.sourceUrl.setCustomValidity("Use an http or https link without sign-in details in the URL.");
      fields.sourceUrl.reportValidity();
      return;
    }
    const preserved = (editor?.files ?? []).filter(file => !attachmentRemovals.has(file.id));
    const attached = [...fields.files.files].map(file => ({ id: crypto.randomUUID(), name: file.name, blob: file }));
    const record = {
      id: editor?.id ?? crypto.randomUUID(),
      revision: crypto.randomUUID(),
      updated: Date.now(),
      pathway: fields.pathway.value,
      kind: fields.kind.value,
      ...Object.fromEntries([...textFields, "support", "completed"].map(key => [key, fields[key].value.trim()])),
      sourceUrl,
      files: [...preserved, ...attached]
    };
    setBusy(true);
    error.textContent = "";
    try {
      await writeEntry(record, editor);
      entries = [record, ...entries.filter(item => item.id !== record.id)];
      status.textContent = editor ? "Evidence updated." : "Evidence saved on this device.";
      if (filter.value && filter.value !== record.pathway) filter.value = "";
      if (search.value) search.value = "";
      renderEntries();
      dirty = false;
      dialog.close();
      const savedCard = list.querySelector(`details[data-evidence-id="${record.id}"]`);
      savedCard.open = true;
      savedCard.querySelector("summary").focus();
    } catch (reason) {
      error.textContent = reason.name === "QuotaExceededError"
        ? "This browser is out of storage. Remove an attachment and try again."
        : reason.message || "The evidence could not be saved. Your form is still open.";
    } finally {
      setBusy(false);
    }
  });

  function openLibrary(trigger) {
    if (!library.hidden) return;
    returnView = workspace.style.display === "none" ? landing : workspace;
    returnFocus = trigger;
    savedHash = location.hash === "#evidence-library" ? "" : location.hash;
    returnView.style.display = "none";
    library.hidden = false;
    byId("evidenceBack").querySelector("span").textContent = returnView === workspace ? "Back to application" : "Back to CareerBud";
    status.textContent = "";
    add.disabled = true;
    history.replaceState(null, "", "#evidence-library");
    window.scrollTo(0, 0);
    byId("evidenceTitle").focus({ preventScroll: true });
    refreshEntries();
  }

  document.querySelectorAll("[data-open-library]").forEach(link => link.addEventListener("click", event => {
    event.preventDefault();
    openLibrary(event.currentTarget);
  }));
  byId("evidenceBack").addEventListener("click", () => {
    library.hidden = true;
    returnView.style.display = "";
    history.replaceState(null, "", location.pathname + location.search + savedHash);
    window.scrollTo(0, 0);
    (returnFocus ?? byId("landingTitle")).focus({ preventScroll: true });
  });
  add.addEventListener("click", () => openEditor());
  byId("evidenceCancel").addEventListener("click", closeEditor);
  dialog.addEventListener("cancel", event => { event.preventDefault(); closeEditor(); });
  search.addEventListener("input", renderEntries);
  filter.addEventListener("change", renderEntries);
  if (location.hash === "#evidence-library") openLibrary();
})();
