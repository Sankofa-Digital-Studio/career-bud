"use strict";

const welkomSubjectKey = "mtbs_welkom_2026_subject_register_v1";
const welkomRoles = {
  facilitated: "Facilitated",
  moderated: "Moderated",
  both: "Facilitated and moderated"
};
const welkomMetrics = {
  individual: "Individual final mark",
  average: "Class average",
  pass: "Pass rate"
};

function welkomSemester(record) {
  return `Semester ${record.semester}`;
}

function welkomDistinction(record) {
  return record.metric === "individual" && record.result !== null &&
    record.programme && record.body && record.policy && record.threshold !== null &&
    record.confirmed && record.result >= record.threshold;
}

function escapeWelkomText(value) {
  const node = document.createElement("span");
  node.textContent = value;
  return node.innerHTML;
}

function renderWelkomResultsTable(records) {
  const table = document.createElement("table");
  table.className = "subject-results-table";
  const header = table.createTHead().insertRow();
  for (const label of ["Subject and semester", "Result", "Grading context"]) {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.textContent = label;
    header.append(cell);
  }
  const body = table.createTBody();
  records.forEach(record => {
    const row = body.insertRow();
    row.insertCell().textContent = `${record.subject} · ${welkomSemester(record)}`;
    row.insertCell().textContent = `${welkomMetrics[record.metric]} ${record.result}%`;
    const context = [record.programme, record.body].filter(Boolean);
    if (welkomDistinction(record)) {
      context.push(`Distinction (${record.threshold}% minimum, ${record.policy})`);
    }
    row.insertCell().textContent = context.join(" · ") || "—";
  });
  return table;
}

function createWelkomSubjectRegister(onChange) {
  const form = document.getElementById("subject-record-form");
  const fields = form.elements;
  const list = document.getElementById("subject-record-list");
  const results = document.getElementById("subject-marks-list");
  const heading = document.getElementById("subject-form-title");
  const save = document.getElementById("save-subject-record");
  const status = document.getElementById("subject-record-status");
  const rule = document.getElementById("subject-grading-rule");
  const resultInputs = document.getElementById("subject-result-inputs");
  const confirmation = document.getElementById("subject-grading-confirmation");
  const cancel = document.getElementById("cancel-subject-record");
  let records = [];
  let editing = null;
  let dirty = false;

  try {
    const stored = JSON.parse(localStorage.getItem(welkomSubjectKey) || "[]");
    if (Array.isArray(stored)) records = stored.filter(record => record && typeof record.subject === "string");
  } catch {
    status.textContent = "Previously saved subject records could not be read in this browser.";
  }

  function syncForm() {
    const hasResult = fields.result.value !== "";
    fields.metric.required = hasResult;
    fields.result.required = fields.metric.value !== "";
    const individual = fields.metric.value === "individual";
    rule.hidden = !individual;
    const hasBody = fields.programme.value !== "" && fields.body.value.trim() !== "";
    confirmation.hidden = !hasBody;
    fields.threshold.disabled = fields.policy.disabled = !(individual && hasBody);
    const hasRule = individual && hasBody && hasResult && fields.result.validity.valid &&
      fields.threshold.value !== "" && fields.threshold.validity.valid && fields.policy.value.trim() !== "";
    fields.confirmed.disabled = !hasRule;
    if (!hasRule) fields.confirmed.value = "";
  }

  function reset() {
    editing = null;
    dirty = false;
    form.reset();
    fields.subject.setCustomValidity("");
    heading.textContent = "Add a subject record";
    save.textContent = "Add record";
    cancel.hidden = true;
    resultInputs.open = false;
    syncForm();
  }

  function load(record) {
    if (dirty && !window.confirm("Replace the unsaved changes in this form?")) return;
    editing = record.id;
    fields.subject.setCustomValidity("");
    for (const name of ["subject", "semester", "role", "metric", "result", "programme", "body", "threshold", "policy"]) {
      fields[name].value = record[name] ?? "";
    }
    fields.confirmed.value = record.confirmed ? "yes" : "";
    heading.textContent = "Edit subject record";
    save.textContent = "Save changes";
    cancel.hidden = false;
    dirty = false;
    document.getElementById("subject-register").open = true;
    resultInputs.open = record.result !== null || Boolean(record.programme || record.body);
    syncForm();
    fields.subject.focus();
  }

  function renderRows() {
    function action(label, description, run) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.setAttribute("aria-label", description);
      button.addEventListener("click", run);
      return button;
    }
    function renderList(container, source, resultList) {
      const rows = source.map(record => {
        const item = document.createElement("li");
        const description = document.createElement("div");
        const name = document.createElement("strong");
        const meta = document.createElement("span");
        const context = `${record.subject}, ${welkomSemester(record)}`;
        name.textContent = record.subject;
        const details = [welkomSemester(record), welkomRoles[record.role]];
        if (record.result !== null) details.push(`${welkomMetrics[record.metric]} ${record.result}%`);
        if (welkomDistinction(record)) details.push("Distinction");
        meta.textContent = details.join(" · ");
        description.append(name, meta);
        const actions = document.createElement("div");
        actions.className = "subject-record-actions";
        actions.append(action(resultList ? "Edit result" : "Edit", `Edit ${context}`, () => load(record)));
        if (!resultList) {
          actions.append(action("Delete", `Delete ${context}`, () => {
            if (!window.confirm(`Delete the ${welkomSemester(record)} record for ${record.subject} and its result?`)) return;
            records = records.filter(item => item.id !== record.id);
            if (editing === record.id) reset();
            commit("Record deleted.");
            fields.subject.focus();
          }));
        }
        item.append(description, actions);
        return item;
      });
      container.replaceChildren(...rows);
    }
    const withResults = records.filter(record => record.result !== null);
    renderList(list, records, false);
    renderList(results, withResults, true);
    document.getElementById("subject-register-empty").hidden = records.length > 0;
    document.getElementById("subject-results-empty").hidden = withResults.length > 0;
    document.getElementById("count-subject-records").textContent = records.length;
    document.getElementById("count-marks").textContent = withResults.length;
    document.getElementById("subject-register").classList.toggle("has-data-blue", records.length > 0);
    document.getElementById("subject-results").classList.toggle("has-data-emerald", withResults.length > 0);
  }

  function commit(message) {
    try {
      localStorage.setItem(welkomSubjectKey, JSON.stringify(records));
      status.textContent = `${message} Saved in this browser.`;
    } catch {
      status.textContent = `${message} Browser storage is unavailable. The change lasts until you close or reload this page.`;
    }
    renderRows();
    onChange();
  }

  form.addEventListener("input", event => {
    dirty = true;
    cancel.hidden = false;
    fields.subject.setCustomValidity("");
    if (["subject", "semester", "metric", "result", "programme", "body", "threshold", "policy"].includes(event.target.name)) {
      fields.confirmed.value = "";
    }
    syncForm();
  });

  form.addEventListener("invalid", event => {
    if (resultInputs.contains(event.target)) resultInputs.open = true;
  }, true);

  form.addEventListener("submit", event => {
    event.preventDefault();
    const subject = fields.subject.value.trim().replace(/\s+/g, " ");
    if (!subject || records.some(record => record.id !== editing &&
      record.subject.toLowerCase() === subject.toLowerCase() && record.semester === fields.semester.value)) {
      fields.subject.setCustomValidity(subject ? "This subject already has a record for that semester. Edit the existing record." : "Enter a subject name.");
      fields.subject.reportValidity();
      return;
    }
    const individual = fields.metric.value === "individual";
    const result = fields.result.valueAsNumber;
    const threshold = fields.threshold.valueAsNumber;
    const record = {
      id: editing ?? crypto.randomUUID(),
      subject,
      semester: fields.semester.value,
      role: fields.role.value,
      metric: fields.metric.value,
      result: Number.isFinite(result) ? result : null,
      programme: fields.programme.value,
      body: fields.body.value.trim(),
      threshold: !fields.threshold.disabled && Number.isFinite(threshold) ? threshold : null,
      policy: fields.policy.disabled ? "" : fields.policy.value.trim(),
      confirmed: individual && fields.confirmed.value === "yes"
    };
    const message = editing ? "Record updated." : "Record added.";
    records = editing ? records.map(item => item.id === editing ? record : item) : [...records, record];
    reset();
    commit(message);
    if (record.result !== null) document.getElementById("subject-results").open = true;
    fields.subject.focus();
  });
  cancel.addEventListener("click", () => {
    reset();
    status.textContent = "Unsaved changes cleared.";
    fields.subject.focus();
  });
  reset();
  renderRows();
  document.getElementById("subject-register").open = records.length > 0;
  document.getElementById("subject-results").open = records.some(record => record.result !== null);
  return {
    read: () => records,
    hasUnsavedChanges: () => dirty
  };
}
