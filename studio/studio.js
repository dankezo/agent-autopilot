// Agent Autopilot v1.0.0 — Full-Tab & Side-Panel Management Console Controller

const Shared = globalThis.AgentShared || {};
const I18n = globalThis.AgentI18n || {};
const DEFAULT_SETTINGS = Shared.DEFAULT_SETTINGS || {};
const PRESETS = Shared.DASHED_PROMPT_PRESETS || [];

let currentLang = 'en';

const toastEl = document.getElementById('studio-toast');
let toastTimer = null;

function notify(msg) {
  toastEl.textContent = msg;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.textContent = '';
  }, 4500);
}

function extractOrigins(urls) {
  const out = new Set();
  for (const raw of urls) {
    try {
      const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
      const u = new URL(normalized);
      if (/^https?:$/i.test(u.protocol)) out.add(`${u.origin}/*`);
    } catch {
      // Ignore
    }
  }
  return Array.from(out);
}

// =========================================================================
// ACCESSIBLE TABLIST CONTROLLER
// =========================================================================

const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
const panels = Array.from(document.querySelectorAll('[role="tabpanel"]'));

function selectTab(targetTab, moveFocus = false) {
  for (const tab of tabs) {
    const isSelected = tab === targetTab;
    tab.setAttribute('aria-selected', String(isSelected));
    tab.toggleAttribute('focusgroupstart', isSelected);
    if (!Object.hasOwn(HTMLElement.prototype, 'focusGroup')) {
      tab.tabIndex = isSelected ? 0 : -1;
    }
  }

  for (const panel of panels) {
    const isMatch = panel.getAttribute('aria-labelledby') === targetTab.id;
    if (isMatch) {
      panel.removeAttribute('hidden');
      panel.tabIndex = 0;
    } else {
      panel.setAttribute('hidden', 'until-found');
      panel.removeAttribute('tabindex');
    }
  }

  targetTab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  if (moveFocus) targetTab.focus();
}

for (const tab of tabs) {
  tab.addEventListener('click', () => selectTab(tab, false));
}

if (!Object.hasOwn(HTMLElement.prototype, 'focusGroup')) {
  tabs.forEach((t, idx) => {
    t.tabIndex = idx === 0 ? 0 : -1;
    t.addEventListener('keydown', (e) => {
      let nextIdx = -1;
      if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
      else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = tabs.length - 1;
      if (nextIdx >= 0) {
        e.preventDefault();
        selectTab(tabs[nextIdx], true);
      }
    });
  });
}

for (const panel of panels) {
  panel.addEventListener('beforematch', () => {
    const tabId = panel.getAttribute('aria-labelledby');
    const associatedTab = tabs.find((t) => t.id === tabId);
    if (associatedTab) selectTab(associatedTab, false);
  });
}

// =========================================================================
// RENDERERS
// =========================================================================

async function patchSettings(patch) {
  const { settings = {} } = await chrome.storage.local.get('settings');
  const next = { ...DEFAULT_SETTINGS, ...settings, ...patch };
  await chrome.storage.local.set({ settings: next });
  renderSettings(next);
}

function renderSettings(rawSettings = {}) {
  const s = { ...DEFAULT_SETTINGS, ...rawSettings };
  currentLang = s.uiLang || 'en';

  const langSelect = document.getElementById('lang-select');
  if (I18n.populateLangSelect && langSelect.options.length === 0) {
    I18n.populateLangSelect(langSelect, currentLang);
  }
  langSelect.value = currentLang;
  if (I18n.applyTranslations) {
    I18n.applyTranslations(document, currentLang);
  }

  const masterSwitch = document.getElementById('master-switch');
  const masterBadge = document.getElementById('master-badge');
  masterSwitch.checked = Boolean(s.enabled);
  masterBadge.textContent = s.enabled
    ? I18n.t('statusOn', currentLang)
    : I18n.t('statusOff', currentLang);
  masterBadge.className = s.enabled ? 'status-dot-badge on' : 'status-dot-badge off';

  document.getElementById('opt-dashed-enabled').checked = Boolean(s.dashedOptionEnabled);
  document.getElementById('mode-send-prompt').checked = s.dashedOptionMode !== 'click_first';
  document.getElementById('mode-click-first').checked = s.dashedOptionMode === 'click_first';

  const promptArea = document.getElementById('dashed-prompt-text');
  if (document.activeElement !== promptArea) {
    promptArea.value = s.dashedOptionPrompt || Shared.DEFAULT_DASHED_PROMPT || '';
  }
  document.getElementById('dashed-settle-ms').value = String(s.dashedSettleMs || 1200);
  document.getElementById('max-replies-min').value = String(s.maxAutoRepliesPerMin || 6);

  document.getElementById('opt-allow-enabled').checked = s.autoAllowEnabled !== false;
  document.getElementById('opt-prefer-always').checked = Boolean(s.preferAlways);
  document.getElementById('opt-open-review').checked = Boolean(s.autoOpenReviewPanel);
  document.getElementById('opt-all-agents').checked = s.scopeMode !== 'listed_only';
  document.getElementById('opt-show-hud').checked = Boolean(s.showFloatingHud);

  const prefixInput = document.getElementById('opt-match-prefix');
  if (document.activeElement !== prefixInput) {
    prefixInput.value = s.matchPrefix || 'Allow * to';
  }

  const links = Array.isArray(s.targetLinks) ? s.targetLinks : [];
  document.getElementById('saved-links-count').textContent = String(links.length);
  const ul = document.getElementById('saved-links-list');
  ul.replaceChildren();

  if (links.length === 0) {
    const li = document.createElement('li');
    li.className = 'empty-state';
    li.textContent = 'No pinned links yet.';
    ul.appendChild(li);
  } else {
    for (const url of links) {
      const li = document.createElement('li');
      li.className = 'compact-item';

      const span = document.createElement('span');
      span.style.overflow = 'hidden';
      span.style.textOverflow = 'ellipsis';
      span.style.whiteSpace = 'nowrap';
      span.textContent = url;

      const actions = document.createElement('div');
      actions.className = 'btn-row';

      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'btn secondary small';
      openBtn.textContent = 'Open';
      openBtn.addEventListener('click', () =>
        chrome.runtime.sendMessage({ type: 'AGENT_OPEN_AND_PROCESS_LINKS', links: [url] })
      );

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn danger small';
      delBtn.textContent = '✕';
      delBtn.addEventListener('click', async () => {
        await patchSettings({ targetLinks: links.filter((item) => item !== url) });
      });

      actions.append(openBtn, delBtn);
      li.append(span, actions);
      ul.appendChild(li);
    }
  }
}

function renderStats(stats = {}) {
  document.getElementById('kpi-allow').textContent = String(stats.totalApproved || 0);
  document.getElementById('kpi-prompts').textContent = String(stats.autoPromptsSent || 0);
  document.getElementById('kpi-keywords').textContent = String(stats.keywordRepliesSent || 0);
}

function renderLogs(logs = []) {
  const ul = document.getElementById('event-stream-list');
  ul.replaceChildren();

  if (!Array.isArray(logs) || logs.length === 0) {
    const li = document.createElement('li');
    li.className = 'empty-state';
    li.textContent = 'No events recorded yet.';
    ul.appendChild(li);
    return;
  }

  for (const item of logs.slice(0, 45)) {
    const li = document.createElement('li');
    li.className = 'compact-item';

    const left = document.createElement('span');
    left.style.overflow = 'hidden';
    left.style.textOverflow = 'ellipsis';
    left.style.whiteSpace = 'nowrap';
    left.textContent = `[${item.label}] ${item.target}`;
    left.title = `${item.label}: ${item.target}`;

    const time = document.createElement('span');
    time.style.color = 'var(--muted)';
    time.style.fontSize = '11px';
    time.style.flexShrink = '0';
    try {
      time.textContent = new Date(item.timestamp).toLocaleTimeString();
    } catch {
      time.textContent = '';
    }

    li.append(left, time);
    ul.appendChild(li);
  }
}

async function refreshFleetList() {
  const container = document.getElementById('fleet-list');
  try {
    const res = await chrome.runtime.sendMessage({ type: 'AGENT_LIST_FLEET_TABS' });
    const fleet = res?.fleet || [];
    document.getElementById('fleet-count').textContent = String(fleet.length);
    document.getElementById('kpi-fleet').textContent = String(fleet.length);
    container.replaceChildren();

    if (fleet.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No connected agent tabs detected right now.';
      container.appendChild(empty);
      return;
    }

    for (const item of fleet) {
      const card = document.createElement('div');
      card.className = 'list-card';

      const top = document.createElement('div');
      top.className = 'list-card-top';

      const title = document.createElement('span');
      title.className = 'list-card-title';
      title.textContent = `${item.active ? '🟢 ' : ''}${item.title} (Tab #${item.tabId})`;

      const btnRow = document.createElement('div');
      btnRow.className = 'btn-row';

      const focusBtn = document.createElement('button');
      focusBtn.type = 'button';
      focusBtn.className = 'btn secondary small';
      focusBtn.textContent = 'Focus Tab';
      focusBtn.addEventListener('click', async () => {
        await chrome.tabs.update(item.tabId, { active: true });
        if (item.windowId) await chrome.windows.update(item.windowId, { focused: true });
      });

      const scanBtn = document.createElement('button');
      scanBtn.type = 'button';
      scanBtn.className = 'btn primary small';
      scanBtn.textContent = 'Scan Now';
      scanBtn.addEventListener('click', async () => {
        await chrome.runtime.sendMessage({ type: 'AGENT_INJECT_AND_RUN', tabId: item.tabId });
        notify(`Scanned Tab #${item.tabId}`);
        setTimeout(refreshFleetList, 400);
      });

      btnRow.append(focusBtn, scanBtn);
      top.append(title, btnRow);

      const meta = document.createElement('div');
      meta.className = 'list-card-meta';
      meta.textContent = `${item.url} • Pending Allow: ${item.pendingAllowCards} • Unanswered Options: ${
        item.unansweredDashedOptions?.length || 0
      } • Approved: ${item.sessionApproved} • Prompts: ${item.sessionPrompts}`;

      card.append(top, meta);
      container.appendChild(card);
    }
  } catch {
    // Ignore
  }
}

function renderKeywordRules(rules = []) {
  const container = document.getElementById('kw-list');
  container.replaceChildren();

  if (rules.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'No keyword rules configured yet.';
    container.appendChild(empty);
    return;
  }

  for (const rule of rules) {
    const card = document.createElement('div');
    card.className = 'list-card';

    const top = document.createElement('div');
    top.className = 'list-card-top';

    const title = document.createElement('span');
    title.className = 'list-card-title';
    title.textContent = `${rule.name} [${rule.matchMode}]`;

    const controls = document.createElement('div');
    controls.className = 'btn-row';

    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.setAttribute('switch', '');
    toggle.checked = Boolean(rule.enabled);
    toggle.addEventListener('change', async () => {
      const next = rules.map((r) => (r.id === rule.id ? { ...r, enabled: toggle.checked } : r));
      await chrome.storage.local.set({ keywordRules: next });
    });

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'btn danger small';
    del.textContent = '✕';
    del.addEventListener('click', async () => {
      await chrome.storage.local.set({
        keywordRules: rules.filter((r) => r.id !== rule.id)
      });
    });

    controls.append(toggle, del);
    top.append(title, controls);

    const meta = document.createElement('div');
    meta.className = 'list-card-meta';
    meta.textContent = `When "${rule.pattern}" → Reply: "${rule.replyTemplate}"`;

    card.append(top, meta);
    container.appendChild(card);
  }
}

// =========================================================================
// EVENT HANDLERS
// =========================================================================

document.getElementById('lang-select').addEventListener('change', (e) =>
  patchSettings({ uiLang: e.target.value })
);

document.getElementById('master-switch').addEventListener('change', (e) =>
  patchSettings({ enabled: e.target.checked })
);

document.getElementById('btn-clear-all-logs').addEventListener('click', () =>
  chrome.runtime.sendMessage({ type: 'AGENT_CLEAR_STATS' })
);

document.getElementById('btn-refresh-fleet').addEventListener('click', refreshFleetList);

document.getElementById('form-batch-links').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = document.getElementById('batch-links-input');
  const links = input.value
    .split(/[\r\n,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (links.length === 0) return;

  const origins = extractOrigins(links);
  if (origins.length > 0) {
    try {
      await chrome.permissions.request({ origins });
    } catch {
      // Proceed for pre-granted origins
    }
  }

  const res = await chrome.runtime.sendMessage({
    type: 'AGENT_OPEN_AND_PROCESS_LINKS',
    links
  });
  if (res?.ok) {
    input.value = '';
    notify(`Launched ${links.length} link(s) (${res.focused || 0} focused, ${res.opened || 0} new).`);
    setTimeout(refreshFleetList, 600);
  }
});

document.getElementById('btn-scan-all-tabs').addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: 'AGENT_RUN_ALL_TABS' });
  notify(`Scanned ${res?.triggered || 0} connected agent tab(s).`);
  setTimeout(refreshFleetList, 400);
});

document.getElementById('form-broadcast').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = document.getElementById('broadcast-text');
  const text = input.value.trim();
  if (!text) return;

  const res = await chrome.runtime.sendMessage({ type: 'AGENT_BROADCAST_PROMPT', text });
  if (res?.ok) {
    input.value = '';
    notify(`Broadcast delivered to ${res.sent || 0} agent tab(s).`);
  }
});

const presetSelect = document.getElementById('preset-select');
for (const p of PRESETS) {
  const opt = document.createElement('option');
  opt.value = p.id;
  opt.textContent = p.label;
  presetSelect.appendChild(opt);
}
presetSelect.addEventListener('change', () => {
  const found = PRESETS.find((p) => p.id === presetSelect.value);
  if (found) document.getElementById('dashed-prompt-text').value = found.text;
});

document.getElementById('form-dashed-config').addEventListener('submit', async (e) => {
  e.preventDefault();
  const mode = document.getElementById('mode-click-first').checked
    ? 'click_first'
    : 'send_prompt';
  await patchSettings({
    dashedOptionEnabled: document.getElementById('opt-dashed-enabled').checked,
    dashedOptionMode: mode,
    dashedOptionPrompt:
      document.getElementById('dashed-prompt-text').value.trim() || Shared.DEFAULT_DASHED_PROMPT,
    dashedSettleMs: Math.max(
      400,
      parseInt(document.getElementById('dashed-settle-ms').value, 10) || 1200
    ),
    maxAutoRepliesPerMin: Math.max(
      1,
      parseInt(document.getElementById('max-replies-min').value, 10) || 6
    )
  });
  notify(I18n.t('promptSaved', currentLang));
});

document.getElementById('opt-allow-enabled').addEventListener('change', (e) =>
  patchSettings({ autoAllowEnabled: e.target.checked })
);
document.getElementById('opt-prefer-always').addEventListener('change', (e) =>
  patchSettings({ preferAlways: e.target.checked })
);
document.getElementById('opt-open-review').addEventListener('change', (e) =>
  patchSettings({ autoOpenReviewPanel: e.target.checked })
);
document.getElementById('opt-all-agents').addEventListener('change', (e) =>
  patchSettings({ scopeMode: e.target.checked ? 'all_agents' : 'listed_only' })
);
document.getElementById('opt-show-hud').addEventListener('change', (e) =>
  patchSettings({ showFloatingHud: e.target.checked })
);
document.getElementById('opt-match-prefix').addEventListener('change', (e) =>
  patchSettings({ matchPrefix: e.target.value.trim() || 'Allow * to' })
);

document.getElementById('form-add-keyword').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = document.getElementById('kw-name').value.trim();
  const matchMode = document.getElementById('kw-mode').value;
  const pattern = document.getElementById('kw-pattern').value.trim();
  const cooldownSec = Math.max(
    3,
    parseInt(document.getElementById('kw-cooldown').value, 10) || 15
  );
  const replyTemplate = document.getElementById('kw-reply').value.trim();
  if (!name || !pattern || !replyTemplate) return;

  const { keywordRules = [] } = await chrome.storage.local.get('keywordRules');
  const newRule = {
    id: `kw-${Date.now()}`,
    enabled: true,
    name,
    matchMode,
    pattern,
    caseSensitive: false,
    replyTemplate,
    cooldownSec
  };
  await chrome.storage.local.set({ keywordRules: [newRule, ...keywordRules] });
  e.target.reset();
  document.getElementById('kw-cooldown').value = '15';
  notify(`Added rule "${name}".`);
});

document.getElementById('btn-export-config').addEventListener('click', async () => {
  const dump = await chrome.storage.local.get(['settings', 'keywordRules']);
  const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'agent-autopilot-config.json';
  a.click();
  URL.revokeObjectURL(url);
});

document.getElementById('file-import-config').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const patch = {};
    if (parsed.settings) patch.settings = { ...DEFAULT_SETTINGS, ...parsed.settings };
    if (Array.isArray(parsed.keywordRules)) patch.keywordRules = parsed.keywordRules;
    await chrome.storage.local.set(patch);
    notify('Configuration imported successfully!');
  } catch (err) {
    notify(`Invalid JSON file: ${err.message}`);
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.settings) renderSettings(changes.settings.newValue);
  if (changes.stats) renderStats(changes.stats.newValue);
  if (changes.logs) renderLogs(changes.logs.newValue);
  if (changes.keywordRules) renderKeywordRules(changes.keywordRules.newValue);
});

document.addEventListener('DOMContentLoaded', async () => {
  const stored = await chrome.storage.local.get([
    'settings',
    'stats',
    'logs',
    'keywordRules'
  ]);
  const lang = stored.settings?.uiLang || 'en';
  if (I18n.populateLangSelect) {
    I18n.populateLangSelect(document.getElementById('lang-select'), lang);
  }
  renderSettings(stored.settings || DEFAULT_SETTINGS);
  renderStats(stored.stats || {});
  renderLogs(stored.logs || []);
  renderKeywordRules(stored.keywordRules || Shared.DEFAULT_KEYWORD_RULES || []);
  refreshFleetList();
});
