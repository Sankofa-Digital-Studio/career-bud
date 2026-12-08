"use strict";

const cvImportLabels = {
  fullName: "Full name", email: "Email", phone: "Phone", location: "Location", linkedin: "LinkedIn or portfolio",
  headline: "Headline", profileSummary: "Profile summary", capabilities: "Skills",
  degreeTitle: "Qualification", degreeInstitution: "Education institution", degreeDates: "Qualification dates",
  role1Title: "First role title", role1Org: "First role organisation", role1Dates: "First role dates", role1Bullets: "First role details",
  role2Title: "Second role title", role2Org: "Second role organisation", role2Dates: "Second role dates", role2Bullets: "Second role details"
};

const cvImportManualFields = ["fullName", "email", "phone", "location", "profileSummary", "capabilities", "degreeTitle", "degreeInstitution", "role1Title", "role1Org", "role1Dates", "role1Bullets"];
const cvImportFollowupSlots = new Set();

function markCvImportFollowup(slot, draft) {
  cvImportFollowupSlots.add(slot);
  renderCvImportFollowup(draft, slot);
  document.getElementById("cvImportFollowup").open = true;
}

function renderCvImportFollowup(draft, slot) {
  const followup = document.getElementById("cvImportFollowup");
  const missing = cvImportManualFields.filter(key => !String(draft[key] ?? "").trim());
  followup.hidden = !cvImportFollowupSlots.has(slot) || !missing.length;
  if (followup.hidden) return;
  const note = document.getElementById("cvImportFollowupText");
  note.textContent = missing.map(key => cvImportLabels[key]).join(", ") + ".";
  const groups = [
    ["Contact details", ["fullName", "email", "phone", "location"]],
    ["Profile and skills", ["profileSummary", "capabilities"]],
    ["Education", ["degreeTitle", "degreeInstitution"]],
    ["Experience", ["role1Title", "role1Org", "role1Dates", "role1Bullets"]]
  ];
  const actions = document.getElementById("cvImportFollowupActions");
  const targets = groups.flatMap(([label, fields]) => {
    const target = fields.find(field => missing.includes(field));
    return target ? [[label, target]] : [];
  });
  const signature = JSON.stringify(targets);
  if (actions.dataset.targets === signature) return;
  actions.dataset.targets = signature;
  actions.replaceChildren(...targets.map(([label, target]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "mini-btn";
    button.textContent = label;
    button.addEventListener("click", () => focusWorkspaceField(target));
    return button;
  }));
}

function extractCvSuggestions(text) {
  const lines = text.replace(/\u0000/g, "").split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const parts = { contact: [], profile: [], skills: [], education: [], experience: [], other: [] };
  const headings = [
    ["profile", /^(?:(?:professional|personal|career) )?(?:profile|summary|objective)|^about me$/i],
    ["skills", /^(?:skills|core (?:skills|competencies|capabilities)|technical skills)$/i],
    ["education", /^(?:education|qualifications|education and training|academic background|education and qualifications)$/i],
    ["experience", /^(?:(?:work|professional|employment|practical|relevant) experience|experience|employment history|work history)$/i],
    ["other", /^(?:references|referees|languages|additional information|interests|hobbies|certifications|awards|projects|volunteering|accomplishments|achievements)$/i]
  ];
  let section = "contact";
  for (const line of lines) {
    const heading = line.replace(/\s*:\s*$/, "");
    const match = headings.find(([, pattern]) => {
      const found = heading.match(pattern);
      return found?.[0] === heading;
    });
    if (match) section = match[0];
    else parts[section].push(line);
  }

  const result = {};
  const contact = parts.contact.slice(0, 16);
  const contactText = contact.join("\n");
  const unique = matches => [...new Set(matches)].length === 1 ? matches[0] : "";
  const labelled = (source, label) => source.find(line => label.test(line))?.replace(label, "").trim();
  const put = (field, value) => { if (value?.trim()) result[field] = value.trim(); };
  put("fullName", labelled(contact, /^(?:full name|name)\s*:\s*/i) ?? contact.slice(0, 5)
    .filter(line => !/^(?:curriculum vitae|resume|résumé|cover letter|contact|personal information)$/i.test(line))
    .filter(line => !/\b(?:engineer|analyst|developer|manager|student|accountant|assistant|graduate|consultant|technician|specialist|officer|director|worker)\b/i.test(line))
    .find(line => /^(?:\p{Lu}[\p{L}'’.-]{1,21})(?: +(?:\p{Lu}[\p{L}'’.-]{0,21}|van|de|der|du)){1,4}$/u.test(line)));
  put("email", unique(contactText.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) ?? []));
  const contactPhone = labelled(contact, /^(?:phone|mobile|cell|telephone)\s*:\s*/i);
  put("phone", contactPhone && /^\+?[\d ().-]{7,24}$/.test(contactPhone) ? contactPhone :
    unique((contactText.match(/(?<!\d)(?:\+27|0)(?:[\s().-]*\d){9}(?!\d)/g) ?? []).map(number => number.trim())));
  put("location", labelled(contact, /^(?:location|based in|city)\s*:\s*/i));
  put("headline", labelled(contact, /^(?:headline|professional title)\s*:\s*/i));
  const profileLinks = contactText.match(/(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[\w%-]+\/?/gi) ?? [];
  put("linkedin", unique(profileLinks) || labelled(contact, /^(?:linkedin|portfolio)\s*:\s*/i));
  put("profileSummary", parts.profile.slice(0, 5).join("\n") ||
    labelled(contact, /^(?:summary|profile|professional summary)\s*:\s*/i));
  put("capabilities", [...new Set(parts.skills.flatMap(line => line.split(/[,;•]/)).map(line => line.replace(/^[-–*]\s+/, "").trim()).filter(Boolean))].slice(0, 24).join("\n"));

  const education = parts.education.slice(0, 5);
  const qualification = education.find(line => /\b(?:degree|bachelor|diploma|certificate|master|doctorate|matric|nsc|nqf|nated|n[1-6])\b/i.test(line));
  const qualifications = qualification?.split(/\s*\|\s*/);
  put("degreeTitle", qualifications?.[0]);
  put("degreeInstitution", qualifications?.[1] || education.find(line => line !== qualification && /\b(?:university|college|school|academy|institute)\b/i.test(line)));
  put("degreeDates", qualifications?.[2] || education.find(line => /^(?:19|20)\d{2}(?:\s*[-–—]\s*(?:(?:19|20)\d{2}|present))?$/i.test(line)));

  const jobs = [];
  const dateRange = /^(?:(?:dates|period)\s*:\s*)?((?:[A-Za-z]{3,9} )?(?:19|20)\d{2}\s*[-–—]\s*(?:(?:[A-Za-z]{3,9} )?(?:19|20)\d{2}|present|current))$/i;
  const shortHeading = line => line && line.length <= 80 && !/^[-–•*▪]|[.!?]$|\d{4}/.test(line);
  for (let i = 0; i < parts.experience.length; i++) {
    const line = parts.experience[i];
    const components = line.split(/\s*\|\s*/);
    const joined = line.match(/^(.{2,70}?)\s+at\s+(.{2,90})$/i);
    const bullet = line.match(/^[-–•*▪]\s*(.+)$/);
    const dates = line.match(dateRange);
    const nextLine = parts.experience[i + 1];
    const followingDates = parts.experience[i + 2]?.match(dateRange);
    const separateHeading = shortHeading(line) && shortHeading(nextLine) && followingDates;
    if (!bullet && ((components.length >= 2 && components.length <= 3) || joined || separateHeading)) {
      if (jobs.length >= 2) break;
      const [title, organisation, period] = components.length >= 2 ? components :
        joined ? joined.slice(1) : [line, nextLine, followingDates[1]];
      if (separateHeading && components.length < 2 && !joined) i += 2;
      jobs.push({ title, organisation, period, bullets: [] });
    } else if (jobs.length && bullet) {
      jobs.at(-1).bullets.push(bullet[1]);
    } else if (jobs.length && dates && !jobs.at(-1).period) {
      jobs.at(-1).period = dates[1];
    }
  }
  jobs.forEach((job, index) => {
    const prefix = `role${index + 1}`;
    put(prefix + "Title", job.title);
    put(prefix + "Org", job.organisation);
    put(prefix + "Dates", job.period);
    put(prefix + "Bullets", job.bullets.join("\n"));
  });
  return result;
}

let cvZipLoader;

async function readCvFile(file) {
  if (file.size > 20 * 1024 * 1024) throw new Error("Choose a CV under 20 MB, or enter the details manually.");
  const extension = file.name.split(".").at(-1).toLowerCase();
  if (extension === "txt") return (await file.text()).slice(0, 100000);
  if (extension === "docx") {
    cvZipLoader ??= new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "./vendor/cv-import/jszip.min.js";
      script.onload = () => resolve(window.JSZip);
      script.onerror = () => reject(new Error("Could not load the DOCX reader."));
      document.head.append(script);
    }).catch(reason => { cvZipLoader = undefined; throw reason; });
    const JSZip = await cvZipLoader;
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const body = zip.file("word/document.xml");
    if (!body || body._data.uncompressedSize > 4 * 1024 * 1024) throw new Error("This file does not contain a readable Word document body.");
    const markup = await body.async("string");
    if (/<!DOCTYPE|<!ENTITY/i.test(markup)) throw new Error("This Word document could not be read safely.");
    const xml = new DOMParser().parseFromString(markup, "application/xml");
    if (xml.querySelector("parsererror")) throw new Error("The Word document text could not be read.");
    return [...xml.getElementsByTagNameNS("*", "p")].map(p => {
      const contents = [...p.getElementsByTagName("*")];
      const text = contents.map(node => node.localName === "t" ? node.textContent :
        node.localName === "tab" ? "\t" : node.localName === "br" ? "\n" : "").join("");
      return contents.some(node => node.localName === "numPr") ? "• " + text : text;
    }).join("\n").slice(0, 100000);
  }
  if (extension !== "pdf") throw new Error("Choose a PDF, DOCX or TXT file.");
  const pdf = await import("./vendor/cv-import/pdf.min.mjs");
  pdf.GlobalWorkerOptions.workerSrc = new URL("./vendor/cv-import/pdf.worker.min.mjs", document.baseURI).href;
  const loading = pdf.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, useWasm: false });
  try {
    const documentPdf = await loading.promise;
    if (documentPdf.numPages > 30) throw new Error("Choose a PDF with up to 30 pages, or enter the details manually.");
    const pages = [];
    for (let index = 1; index <= documentPdf.numPages; index++) {
      const page = await documentPdf.getPage(index);
      const { items } = await page.getTextContent();
      let previous;
      let output = "";
      for (const item of items) {
        if (!("str" in item)) continue;
        const [, , , , x, y] = item.transform;
        if (previous && (previous.eol || Math.abs(previous.y - y) > 3 || x - previous.end > 36)) output += "\n";
        else if (previous && x > previous.end + 1.5 && !/\s$/.test(output)) output += " ";
        output += item.str;
        previous = { y, end: x + item.width, eol: item.hasEOL };
      }
      pages.push(output);
    }
    return pages.join("\n").slice(0, 100000);
  } finally {
    await loading.destroy();
  }
}

function initCvImport({ getExisting, apply }) {
  const get = id => document.getElementById(id);
  const dialog = get("cvImportDialog");
  const fileInput = get("cvImportFile");
  const review = get("cvImportReview");
  const container = get("cvImportSuggestions");
  const manual = get("cvImportManual");
  const manualEntry = get("cvImportContinue");
  const notice = get("cvImportStatus");
  const source = get("cvImportSource");
  const sourceText = get("cvImportSourceText");
  let fromLanding = false;
  let generation = 0;

  function reset() {
    generation++;
    container.replaceChildren();
    review.hidden = true;
    manual.hidden = true;
    source.hidden = true;
    source.open = false;
    sourceText.textContent = "";
    notice.textContent = "";
  }

  function open(landing) {
    fromLanding = landing;
    reset();
    fileInput.value = "";
    dialog.showModal();
    fileInput.focus();
  }

  function renderSuggestions(text) {
    const suggestions = extractCvSuggestions(text);
    const existing = getExisting(fromLanding);
    Object.entries(cvImportLabels).forEach(([key, label]) => {
      if (!suggestions[key]) return;
      const row = document.createElement("div");
      row.className = "cv-import-row";
      const caption = document.createElement("label");
      const checked = document.createElement("input");
      checked.type = "checkbox";
      checked.dataset.cvSelect = key;
      const old = String(existing[key] ?? "").trim();
      checked.checked = !old;
      caption.append(checked, label);
      const value = document.createElement(suggestions[key].includes("\n") || suggestions[key].length > 90 ? "textarea" : "input");
      value.value = suggestions[key];
      value.dataset.cvValue = key;
      value.setAttribute("aria-label", `Suggested ${label.toLowerCase()}`);
      row.append(caption, value);
      if (old) {
        const note = document.createElement("p");
        note.textContent = "Current draft: " + old;
        row.append(note);
      }
      container.append(row);
    });
    const missing = cvImportManualFields.filter(key => !suggestions[key] && !String(existing[key] ?? "").trim());
    get("cvImportMissing").textContent = missing.length ?
      `${missing.map(key => cvImportLabels[key]).join(", ")}. Add any that apply, and check for additional roles or qualifications in the original CV.` :
      "Check for any additional roles, qualifications or context in the original CV.";
    manual.hidden = false;
    review.hidden = container.childElementCount === 0;
    manualEntry.hidden = !review.hidden;
    source.hidden = !text.trim();
    sourceText.textContent = text;
    notice.textContent = text.trim() ?
      (review.hidden ? "Readable text found. No fields could be identified reliably." : "Review the fields we found.") :
      "This CV has no readable text. A scanned PDF may need a text-based copy, or you can enter the details manually.";
  }

  fileInput.addEventListener("change", async () => {
    reset();
    const file = fileInput.files[0];
    if (!file) return;
    const current = generation;
    notice.textContent = "Reading your CV…";
    try {
      const text = await readCvFile(file);
      if (generation === current && dialog.open) renderSuggestions(text);
    } catch (reason) {
      if (generation !== current || !dialog.open) return;
      renderSuggestions("");
      notice.textContent = reason.name === "PasswordException" ? "This PDF is locked. Choose an unlocked copy or enter the details manually." :
        reason instanceof Error && /^(Choose|Could not|This file|This Word|The Word)/.test(reason.message) ? reason.message :
          "This file could not be read. Try a different copy or enter the details manually.";
    }
  });

  review.addEventListener("submit", event => {
    event.preventDefault();
    const values = {};
    container.querySelectorAll("[data-cv-select]:checked").forEach(input => {
      const key = input.dataset.cvSelect;
      const value = container.querySelector(`[data-cv-value="${key}"]`).value.trim();
      if (value) values[key] = value;
    });
    if (!Object.keys(values).length) {
      notice.textContent = "Select at least one detail to add, or close this window to keep editing your draft.";
      return;
    }
    dialog.close();
    apply(fromLanding, values);
  });
  manualEntry.addEventListener("click", () => { dialog.close(); apply(fromLanding, {}); });
  get("cvImportOpenLanding").addEventListener("click", () => open(true));
  get("cvImportOpenWorkspace").addEventListener("click", () => open(false));
  get("cvImportClose").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => { fileInput.value = ""; reset(); });
}
