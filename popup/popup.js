// Agent Autopilot v1.0.0 — Quick Popup Controller

const Shared = globalThis.AgentShared || {};
const I18n = globalThis.AgentI18n || {};
const DEFAULT_SETTINGS = Shared.DEFAULT_SETTINGS || {};

let currentLang = 'en';

const els = {
  langSelect: document.getElementById('lang-select'),
  toggleEnabled: document.getElementById('toggle-enabled'),
  statusBadge: document.getElementById('status-badge'),
  btnOpenConsole: document.getElementById('btn-open-console'),
  btnOpenSidepanel: document.getElementById('btn-open-sidepanel'),
  statApproved: document.getElementById('stat-approved'),
  statPrompts: document.getElementById('stat-prompts'),
  statTabs: document.getElementById('stat-tabs'),
  quickPromptInput: document.getElementById('quick-prompt-input'),
  btnResetPromptEn: document.getElementById('btn-reset-prompt-en'),
  btnSavePrompt: document.getElementById('btn-save-prompt'),
  btnSendPromptNow: document.getElementById('btn-send-prompt-now'),
  toggleAutoAllow: document.getElementById('toggle-auto-allow'),
  toggleEmailApproval: document.getElementById('toggle-email-approval'),
  quickPrefixInput: document.getElementById('quick-prefix-input'),
  toggleDashedOption: document.getElementById('toggle-dashed-option'),
  toggleKeyword: document.getElementById('toggle-keyword'),
  toggleAllAgents: document.getElementById('toggle-all-agents'),
  toggleShowHud: document.getElementById('toggle-show-hud'),
  linkInput: document.getElementById('link-input'),
  btnUseCurrent: document.getElementById('btn-use-current'),
  btnOpenProcess: document.getElementById('btn-open-process'),
  btnRunAll: document.getElementById('btn-run-all'),
  feedbackMsg: document.getElementById('feedback-msg')
};

function showFeedback(msg) {
  els.feedbackMsg.textContent = msg;
}

function parseLinks(raw) {
  return String(raw || '')
    .split(/[\r\n,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => (/^https?:\/\//i.test(s) ? s : `https://${s}`));
}

function extractOrigins(urls) {
  const out = new Set();
  for (const raw of urls) {
    try {
      const u = new URL(raw);
      if (/^https?:$/i.test(u.protocol)) out.add(`${u.origin}/*`);
    } catch {
      // Ignore invalid URL
    }
  }
  return Array.from(out);
}

function renderStats(stats = {}) {
  els.statApproved.textContent = String(stats.totalApproved || 0);
  els.statPrompts.textContent = String(stats.autoPromptsSent || 0);
}

function renderSettings(settings = {}) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  currentLang = s.uiLang || 'en';

  if (I18n.populateLangSelect && els.langSelect.options.length === 0) {
    I18n.populateLangSelect(els.langSelect, currentLang);
  }
  els.langSelect.value = currentLang;
  if (I18n.applyTranslations) {
    I18n.applyTranslations(document, currentLang);
  }

  els.toggleEnabled.checked = Boolean(s.enabled);
  els.statusBadge.textContent = s.enabled
    ? I18n.t('statusOn', currentLang)
    : I18n.t('statusOff', currentLang);
  els.statusBadge.className = s.enabled ? 'badge on' : 'badge off';

  if (document.activeElement !== els.quickPromptInput) {
    els.quickPromptInput.value = s.dashedOptionPrompt || Shared.DEFAULT_DASHED_PROMPT || '';
  }
  if (els.quickPrefixInput && document.activeElement !== els.quickPrefixInput) {
    els.quickPrefixInput.value = s.matchPrefix || 'Allow * to';
  }

  els.toggleAutoAllow.checked = s.autoAllowEnabled !== false;
  if (els.toggleEmailApproval) {
    els.toggleEmailApproval.checked = s.autoEmailApprovalEnabled !== false;
  }
  els.toggleDashedOption.checked = Boolean(s.dashedOptionEnabled);
  els.toggleKeyword.checked = Boolean(s.keywordRulesEnabled);
  els.toggleAllAgents.checked = s.scopeMode !== 'listed_only';
  if (els.toggleShowHud) {
    els.toggleShowHud.checked = s.showFloatingHud !== false;
  }
}

async function patchSettings(patch) {
  const stored = await chrome.storage.local.get('settings');
  const next = { ...DEFAULT_SETTINGS, ...(stored.settings || {}), ...patch };
  await chrome.storage.local.set({ settings: next });
  renderSettings(next);
}

els.btnOpenConsole.addEventListener('click', async () => {
  const consoleUrl = chrome.runtime.getURL('studio/studio.html');
  const existingTabs = await chrome.tabs.query({ url: `${consoleUrl}*` });
  if (existingTabs.length > 0 && existingTabs[0].id) {
    await chrome.tabs.update(existingTabs[0].id, { active: true });
    if (existingTabs[0].windowId) {
      await chrome.windows.update(existingTabs[0].windowId, { focused: true });
    }
  } else {
    await chrome.tabs.create({ url: consoleUrl, active: true });
  }
  window.close();
});

els.btnOpenSidepanel.addEventListener('click', async () => {
  try {
    const win = await chrome.windows.getCurrent();
    if (chrome.sidePanel && win?.id) {
      await chrome.sidePanel.open({ windowId: win.id });
      window.close();
      return;
    }
  } catch {
    // Fallback to full tab
  }
  await chrome.tabs.create({ url: chrome.runtime.getURL('studio/studio.html') });
  window.close();
});

els.langSelect.addEventListener('change', () => patchSettings({ uiLang: els.langSelect.value }));

els.toggleEnabled.addEventListener('change', () =>
  patchSettings({ enabled: els.toggleEnabled.checked })
);
els.toggleAutoAllow.addEventListener('change', () =>
  patchSettings({ autoAllowEnabled: els.toggleAutoAllow.checked })
);
if (els.toggleEmailApproval) {
  els.toggleEmailApproval.addEventListener('change', () =>
    patchSettings({ autoEmailApprovalEnabled: els.toggleEmailApproval.checked })
  );
}

let prefixDebounce = null;
els.quickPrefixInput.addEventListener('input', () => {
  if (prefixDebounce) clearTimeout(prefixDebounce);
  prefixDebounce = setTimeout(async () => {
    const val = els.quickPrefixInput.value.trim() || 'Allow * to';
    await patchSettings({ matchPrefix: val });
    showFeedback(I18n.t('promptSaved', currentLang));
  }, 220);
});

els.toggleDashedOption.addEventListener('change', () =>
  patchSettings({ dashedOptionEnabled: els.toggleDashedOption.checked })
);
els.toggleKeyword.addEventListener('change', () =>
  patchSettings({ keywordRulesEnabled: els.toggleKeyword.checked })
);
els.toggleAllAgents.addEventListener('change', () =>
  patchSettings({ scopeMode: els.toggleAllAgents.checked ? 'all_agents' : 'listed_only' })
);
if (els.toggleShowHud) {
  els.toggleShowHud.addEventListener('change', () =>
    patchSettings({ showFloatingHud: els.toggleShowHud.checked })
  );
}

els.btnSavePrompt.addEventListener('click', async () => {
  const val = els.quickPromptInput.value.trim() || Shared.DEFAULT_DASHED_PROMPT;
  await patchSettings({ dashedOptionPrompt: val });
  showFeedback(I18n.t('promptSaved', currentLang));
});

if (els.btnResetPromptEn) {
  els.btnResetPromptEn.addEventListener('click', async () => {
    const def = Shared.DEFAULT_DASHED_PROMPT || '';
    els.quickPromptInput.value = def;
    await patchSettings({ dashedOptionPrompt: def });
    showFeedback('English default prompt restored.');
  });
}

els.btnSendPromptNow.addEventListener('click', async () => {
  const val = els.quickPromptInput.value.trim();
  if (!val) return;
  await patchSettings({ dashedOptionPrompt: val });

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;

  try {
    const r = await chrome.tabs.sendMessage(tab.id, {
      type: 'AGENT_SEND_CHAT_MESSAGE',
      text: val,
      reason: 'quick_send',
      badgeLabel: 'Quick Prompt',
      bypassRateLimit: true
    });
    showFeedback(r?.ok ? '✓ Sent to chat!' : r?.error || 'Open an agent chat tab first.');
  } catch {
    const inj = await chrome.runtime.sendMessage({ type: 'AGENT_INJECT_AND_RUN', tabId: tab.id });
    if (inj?.ok) {
      const r2 = await chrome.tabs.sendMessage(tab.id, {
        type: 'AGENT_SEND_CHAT_MESSAGE',
        text: val,
        reason: 'quick_send',
        badgeLabel: 'Quick Prompt',
        bypassRateLimit: true
      });
      showFeedback(r2?.ok ? '✓ Sent to chat!' : 'Connected to tab.');
    } else {
      showFeedback('Grant host permission or open a supported agent tab first.');
    }
  }
});

els.btnUseCurrent.addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.url && /^https?:\/\//i.test(tab.url)) {
    const cur = els.linkInput.value.trim();
    els.linkInput.value = cur ? `${cur}\n${tab.url}` : tab.url;
  }
});

// Synchronously invoke chrome.permissions.request() before any prior await to preserve user gesture
els.btnOpenProcess.addEventListener('click', async () => {
  const links = parseLinks(els.linkInput.value);
  if (links.length === 0) return;

  const origins = extractOrigins(links);
  if (origins.length > 0) {
    try {
      await chrome.permissions.request({ origins });
    } catch {
      // Proceed for hosts already granted in host_permissions
    }
  }

  const res = await chrome.runtime.sendMessage({
    type: 'AGENT_OPEN_AND_PROCESS_LINKS',
    links
  });
  if (res?.ok) {
    els.linkInput.value = '';
    showFeedback(`Active: ${res.focused || 0} existing, ${res.opened || 0} new tabs.`);
    refreshFleetCount();
  }
});

els.btnRunAll.addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id && tab?.url && /^https?:\/\//i.test(tab.url)) {
    await chrome.runtime.sendMessage({ type: 'AGENT_INJECT_AND_RUN', tabId: tab.id });
  }
  const res = await chrome.runtime.sendMessage({ type: 'AGENT_RUN_ALL_TABS' });
  showFeedback(`Scanned ${res?.triggered || 0} agent tab(s).`);
  refreshFleetCount();
});

async function refreshFleetCount() {
  try {
    const res = await chrome.runtime.sendMessage({ type: 'AGENT_LIST_FLEET_TABS' });
    if (res?.ok && Array.isArray(res.fleet)) {
      els.statTabs.textContent = String(res.fleet.length);
    }
  } catch {
    // Ignore
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.settings) renderSettings(changes.settings.newValue);
  if (changes.stats) renderStats(changes.stats.newValue);
});

document.addEventListener('DOMContentLoaded', async () => {
  const { settings, stats } = await chrome.storage.local.get(['settings', 'stats']);
  if (I18n.populateLangSelect) {
    I18n.populateLangSelect(els.langSelect, settings?.uiLang || 'en');
  }
  renderSettings(settings || DEFAULT_SETTINGS);
  renderStats(stats || {});
  refreshFleetCount();
});
