// OpenCode Issue Triage - Chrome Extension Content Script
// Runs on: github.com/anomalyco/opencode/issues/*

console.log("[oc-triage] ========== Extension script loaded ==========");

const API_BASE = "http://localhost:3000";
const POSITIVE_FLAGS = new Set([
  "prolific-contributor", "high-merge-rate", "notable-developer",
  "very-active", "broad-contributor", "active-reviewer",
]);

let _initTimer = null;

// --- Main ---

function scheduleInit() {
  // Debounce all init triggers to a single run
  clearTimeout(_initTimer);
  _initTimer = setTimeout(init, 200);
}

async function init() {
  // Clean up previous injections
  document.getElementById("oc-contributor-card")?.remove();
  document.getElementById("oc-triage-summary")?.remove();
  document.getElementById("oc-draft-comment")?.remove();

  console.log("[oc-triage] Init on:", window.location.href);

  const issueNumber = getIssueNumber();
  if (!issueNumber) return;

  const author = getIssueAuthor();
  if (!author) return;

  console.log(`[oc-triage] Issue #${issueNumber} by ${author}`);

  await Promise.all([
    injectContributorCard(author),
    injectTriageData(issueNumber),
  ]);

  console.log("[oc-triage] Done");
}

// --- Page Parsing ---

function getIssueNumber() {
  const match = window.location.pathname.match(/\/issues\/(\d+)/);
  return match ? parseInt(match[1], 10) : null;
}

function getIssueAuthor() {
  const selectors = [
    ".gh-header-meta .author",
    "[data-testid='issue-header'] a.author",
    ".IssueBodyHeaderAuthor-module__authorLoginLink__sLcQc0c",
    ".TimelineItem .author",
    "a.author",
  ];
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (el?.textContent?.trim()) {
      console.log(`[oc-triage] Found author: ${sel}`);
      return el.textContent.trim();
    }
  }
  return null;
}

function getSidebar() {
  const selectors = [
    ".Layout-sidebar",
    "[data-testid='sidebar']",
    ".discussion-sidebar",
    "[class*='sidebar']",
  ];
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (el) return el;
  }
  return null;
}

function getCommentComposer() {
  const selectors = [
    "#react-issue-comment-composer",
    "#issuecomment-new",
    ".js-new-comment-form",
    "[data-testid='comment-composer']",
    ".timeline-new-comment",
  ];
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (el) {
      console.log(`[oc-triage] Found comment composer: ${sel}`);
      return el;
    }
  }
  console.log("[oc-triage] No comment composer found");
  return null;
}

// --- API ---

async function fetchJSON(path) {
  const res = await fetch(`${API_BASE}${path}`);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.json();
}

// --- Contributor Score Card ---

async function injectContributorCard(author) {
  const sidebar = getSidebar();
  if (!sidebar || document.getElementById("oc-contributor-card")) return;

  const placeholder = document.createElement("div");
  placeholder.id = "oc-contributor-card";
  placeholder.innerHTML = '<div class="oc-card"><div class="oc-card-header"><span class="oc-card-title">Contributor Score</span></div><div class="oc-card-body"><div class="oc-loading">Loading...</div></div></div>';
  sidebar.prepend(placeholder);

  try {
    console.log(`[oc-triage] Fetching score for ${author}...`);
    const [score, notesData] = await Promise.all([
      fetchJSON(`/api/score/${author}`),
      fetchJSON(`/api/notes/${author}`).catch(() => ({ notes: [] })),
    ]);
    console.log("[oc-triage] Score:", score.total_score, score.grade);
    placeholder.innerHTML = renderContributorCard(score, notesData.notes || [], author);
    setupNoteHandlers(author);
  } catch (err) {
    console.error("[oc-triage] Score error:", err);
    placeholder.innerHTML = `<div class="oc-card"><div class="oc-card-header"><span class="oc-card-title">Contributor Score</span></div><div class="oc-card-body"><div class="oc-error">Could not load: ${err.message}</div></div></div>`;
  }
}

function renderContributorCard(score, notes, author) {
  const repo = score.repo_contributions || {};
  const global = score.global_profile || {};
  const flagsHtml = (score.flags || [])
    .map((f) => `<span class="oc-flag ${POSITIVE_FLAGS.has(f) ? "oc-flag-positive" : ""}">${f}</span>`)
    .join("");

  const userNotes = notes.filter((n) => n.noteType !== "system");
  const notesHtml = userNotes.length > 0
    ? userNotes.map((n) => `
        <div class="oc-note">
          <div class="oc-note-meta">${escapeHtml(n.author)} &middot; ${new Date(n.createdAt).toLocaleDateString()}</div>
          <div class="oc-note-text">${escapeHtml(n.content)}</div>
        </div>
      `).join("")
    : "";

  return `
    <div class="oc-card">
      <div class="oc-card-header">
        <span class="oc-card-title">Contributor Score</span>
        <span class="oc-grade oc-grade-${score.grade}">${score.grade}</span>
      </div>
      <div class="oc-card-body">
        <div class="oc-score-row">
          <span class="oc-score-value">${score.total_score}</span>
          <div>
            <span class="oc-trust-badge oc-trust-${score.trust_level}">${score.trust_level}</span>
            <span class="oc-score-label">points</span>
          </div>
        </div>
        <div class="oc-stats-grid">
          <span class="oc-stat-label">In-repo PRs</span>
          <span class="oc-stat-value">${repo.merged_prs || 0} merged / ${repo.total_prs || 0}</span>
          <span class="oc-stat-label">Merge rate</span>
          <span class="oc-stat-value">${repo.merge_rate != null ? Math.round(repo.merge_rate * 100) + "%" : "n/a"}</span>
          <span class="oc-stat-label">Global PRs</span>
          <span class="oc-stat-value">${global.total_merged_all_repos || 0} merged</span>
          <span class="oc-stat-label">Commits (yr)</span>
          <span class="oc-stat-value">${global.commits_last_year || 0}</span>
          <span class="oc-stat-label">Followers</span>
          <span class="oc-stat-value">${global.followers || 0}</span>
          <span class="oc-stat-label">Account age</span>
          <span class="oc-stat-value">${global.account_age_days ? Math.round(global.account_age_days / 365) + " yrs" : "?"}</span>
        </div>
        ${flagsHtml ? `<div class="oc-flags">${flagsHtml}</div>` : ""}
        <div class="oc-notes-section">
          <div class="oc-notes-header">
            <span class="oc-section-label">Notes</span>
            <button class="oc-add-note-btn" id="oc-toggle-note-form">+ Add</button>
          </div>
          <div class="oc-note-form" id="oc-note-form" style="display:none">
            <textarea class="oc-note-input" id="oc-note-input" placeholder="Add a note about this user..." rows="2"></textarea>
            <div class="oc-note-form-actions">
              <button class="oc-note-save" id="oc-note-save" data-author="${author}">Save</button>
              <button class="oc-note-cancel" id="oc-note-cancel">Cancel</button>
            </div>
          </div>
          <div id="oc-notes-list">${notesHtml || '<span class="oc-muted" style="font-size:11px">No notes yet</span>'}</div>
        </div>
      </div>
    </div>
  `;
}

function setupNoteHandlers(author) {
  const toggleBtn = document.getElementById("oc-toggle-note-form");
  const form = document.getElementById("oc-note-form");
  const input = document.getElementById("oc-note-input");
  const saveBtn = document.getElementById("oc-note-save");
  const cancelBtn = document.getElementById("oc-note-cancel");

  if (!toggleBtn || !form) return;

  toggleBtn.addEventListener("click", () => {
    form.style.display = form.style.display === "none" ? "block" : "none";
    if (form.style.display === "block") input?.focus();
  });

  cancelBtn?.addEventListener("click", () => {
    form.style.display = "none";
    if (input) input.value = "";
  });

  input?.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      saveBtn?.click();
    }
  });

  saveBtn?.addEventListener("click", async () => {
    const content = input?.value?.trim();
    if (!content) return;

    saveBtn.textContent = "Saving...";
    saveBtn.disabled = true;

    try {
      await fetch(`${API_BASE}/api/notes/${author}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ author: "chrome-ext", content }),
      });

      // Add the note to the list
      const list = document.getElementById("oc-notes-list");
      const noNotes = list?.querySelector(".oc-muted");
      if (noNotes) noNotes.remove();

      const noteEl = document.createElement("div");
      noteEl.className = "oc-note";
      noteEl.innerHTML = `
        <div class="oc-note-meta">chrome-ext &middot; ${new Date().toLocaleDateString()}</div>
        <div class="oc-note-text">${escapeHtml(content)}</div>
      `;
      list?.prepend(noteEl);

      input.value = "";
      form.style.display = "none";
    } catch (err) {
      console.error("[oc-triage] Save note failed:", err);
    } finally {
      saveBtn.textContent = "Save";
      saveBtn.disabled = false;
    }
  });
}

// --- Triage Data + Draft Comment ---

async function injectTriageData(issueNumber) {
  const sidebar = getSidebar();
  if (!sidebar || document.getElementById("oc-triage-summary")) return;

  try {
    console.log(`[oc-triage] Fetching triage for #${issueNumber}...`);
    const data = await fetchJSON(`/api/issues/${issueNumber}`);
    const triage = data.issue?.triageResult;
    if (!triage) {
      console.log("[oc-triage] No triage data for this issue");
      return;
    }

    console.log("[oc-triage] Triage:", triage.type, triage.severity);

    // Sidebar triage card
    const triageEl = document.createElement("div");
    triageEl.id = "oc-triage-summary";
    triageEl.innerHTML = renderTriageSummary(triage);

    const scoreCard = document.getElementById("oc-contributor-card");
    if (scoreCard) scoreCard.after(triageEl);
    else sidebar.prepend(triageEl);

    // Draft comment
    if (triage.draft_comment) {
      injectDraftComment(triage.draft_comment);
    }
  } catch (err) {
    console.error("[oc-triage] Triage error:", err);
  }
}

function renderTriageSummary(triage) {
  const typeBadge = triage.type ? `<span class="oc-badge oc-badge-${triage.type}">${triage.type}</span>` : "";
  const severityBadge = triage.severity ? `<span class="oc-badge oc-badge-${triage.severity}">${triage.severity}</span>` : "";
  const confidence = triage.confidence != null ? `<span class="oc-badge oc-badge-muted">${Math.round(triage.confidence * 100)}%</span>` : "";
  const regression = triage.possibly_recent_regression ? `<span class="oc-badge oc-badge-critical">regression?</span>` : "";

  const relatedHtml = (triage.related_issues || [])
    .map((ri) => `<a class="oc-related-link" href="/anomalyco/opencode/issues/${ri.number}">#${ri.number}</a> <span class="oc-muted">(${ri.relationship})</span>`)
    .join(" ");

  return `
    <div class="oc-card">
      <div class="oc-card-header">
        <span class="oc-card-title">Triage</span>
      </div>
      <div class="oc-card-body">
        <div class="oc-triage-badges">${typeBadge}${severityBadge}${confidence}${regression}</div>
        ${triage.tldr ? `<div class="oc-triage-tldr">${escapeHtml(triage.tldr)}</div>` : ""}
        ${triage.recommended_action ? `
          <div class="oc-action-block">
            <span class="oc-action-badge">${triage.recommended_action}</span>
            ${triage.recommendation_reason ? `<span class="oc-action-reason">${escapeHtml(triage.recommendation_reason)}</span>` : ""}
          </div>
        ` : ""}
        ${relatedHtml ? `
          <div class="oc-section">
            <div class="oc-section-label">Related Issues</div>
            <div>${relatedHtml}</div>
          </div>
        ` : ""}
      </div>
    </div>
  `;
}

// --- Draft Comment ---

function injectDraftComment(comment) {
  if (document.getElementById("oc-draft-comment")) return;

  const composer = getCommentComposer();
  if (!composer) {
    console.log("[oc-triage] No comment composer found for draft injection");
    return;
  }

  const avatarUrl = chrome.runtime.getURL("icons/avatar.png");
  const renderedHtml = renderMarkdown(comment);

  const el = document.createElement("div");
  el.id = "oc-draft-comment";
  el.innerHTML = `
    <div class="oc-draft-wrapper">
      <div class="oc-draft-avatar">
        <img src="${avatarUrl}" alt="Triage Bot" width="40" height="40" class="oc-draft-avatar-img" />
      </div>
      <div class="oc-draft-comment-card">
        <div class="oc-draft-comment-header">
          <div class="oc-draft-header-left">
            <span class="oc-draft-author">Issue Triage</span>
            <span class="oc-draft-label">bot</span>
            <span class="oc-draft-meta">draft comment</span>
          </div>
          <button class="oc-copy-btn" id="oc-copy-draft">Copy</button>
        </div>
      <div class="oc-draft-comment-body">
        ${renderedHtml}
      </div>
      </div>
    </div>
  `;

  // Insert directly before the comment composer element
  composer.parentNode.insertBefore(el, composer);

  document.getElementById("oc-copy-draft").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(comment);
      const btn = document.getElementById("oc-copy-draft");
      btn.textContent = "Copied!";
      btn.classList.add("oc-copied");
      setTimeout(() => { btn.textContent = "Copy"; btn.classList.remove("oc-copied"); }, 2000);
    } catch (err) {
      console.error("[oc-triage] Copy failed:", err);
    }
  });

  console.log("[oc-triage] Draft comment injected");
}

// --- Markdown Renderer (basic) ---

function renderMarkdown(md) {
  // First, extract code blocks to protect them
  const codeBlocks = [];
  md = md.replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => {
    codeBlocks.push(`<pre><code>${escapeHtml(code.trimEnd())}</code></pre>`);
    return `\x00CODEBLOCK${codeBlocks.length - 1}\x00`;
  });

  const lines = md.split("\n");
  let html = "";
  let inList = false;
  let inParagraph = false;
  let listType = null; // "ul" or "ol"

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];

    // Code block placeholder
    const cbMatch = line.match(/\x00CODEBLOCK(\d+)\x00/);
    if (cbMatch) {
      if (inParagraph) { html += "</p>"; inParagraph = false; }
      if (inList) { html += `</${listType}>`; inList = false; }
      html += codeBlocks[parseInt(cbMatch[1])];
      continue;
    }

    // Empty line — close any open block
    if (line.trim() === "") {
      if (inParagraph) { html += "</p>"; inParagraph = false; }
      if (inList) { html += `</${listType}>`; inList = false; }
      continue;
    }

    // Headers
    const hMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (hMatch) {
      if (inParagraph) { html += "</p>"; inParagraph = false; }
      if (inList) { html += `</${listType}>`; inList = false; }
      html += `<h3>${inline(hMatch[2])}</h3>`;
      continue;
    }

    // Unordered list item
    const ulMatch = line.match(/^[-*]\s+(.+)$/);
    if (ulMatch) {
      if (inParagraph) { html += "</p>"; inParagraph = false; }
      if (!inList || listType !== "ul") {
        if (inList) html += `</${listType}>`;
        html += "<ul>";
        inList = true;
        listType = "ul";
      }
      html += `<li>${inline(ulMatch[1])}</li>`;
      continue;
    }

    // Ordered list item
    const olMatch = line.match(/^\d+\.\s+(.+)$/);
    if (olMatch) {
      if (inParagraph) { html += "</p>"; inParagraph = false; }
      if (!inList || listType !== "ol") {
        if (inList) html += `</${listType}>`;
        html += "<ol>";
        inList = true;
        listType = "ol";
      }
      html += `<li>${inline(olMatch[1])}</li>`;
      continue;
    }

    // Regular text line
    if (inList) { html += `</${listType}>`; inList = false; }
    if (!inParagraph) {
      html += "<p>";
      inParagraph = true;
    } else {
      html += "<br>";
    }
    html += inline(line);
  }

  if (inParagraph) html += "</p>";
  if (inList) html += `</${listType}>`;

  return html;
}

function inline(text) {
  return text
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>')
    .replace(/#(\d+)/g, '<a href="/anomalyco/opencode/issues/$1">#$1</a>');
}

// --- Utilities ---

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

// --- Run ---

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", scheduleInit);
} else {
  scheduleInit();
}

document.addEventListener("turbo:load", scheduleInit);
