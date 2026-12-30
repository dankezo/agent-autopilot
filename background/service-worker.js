// Agent Autopilot v1.0.0 — Manifest V3 Service Worker (Clean CWS Edition)
// Stateless storage-backed orchestrator for multi-tab agent chat automation.

importScripts('../shared/i18n.js', '../shared/multilang-buttons.js', '../shared/defaults.js');

const Shared = globalThis.AgentShared || {};
const DEFAULT_SETTINGS = Shared.DEFAULT_SETTINGS || {};
const normalizeThreadUrl = Shared.normalizeThreadUrl;

const MAX_LOGS = 80;
const AGENT_CONTENT_FILES = [
  'shared/i18n.js',
  'shared/multilang-buttons.js',
  'shared/defaults.js',
  'content/agent-autopilot.js'
];

const KNOWN_AGENT_HOST_REGEX =
  /(^|\.)(muse\.ai|chatgpt\.com|claude\.ai|gemini\.google\.com|grok\.com|chat\.deepseek\.com|poe\.com|perplexity\.ai|copilot\.microsoft\.com|manus\.im)$/i;

function isAgentCandidateUrl(rawUrl, settings) {
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return false;
  const normTab = normalizeThreadUrl(rawUrl);
  const isListed = (settings.targetLinks || []).some((l) => {
    const nl = normalizeThreadUrl(l);
    return nl && (normTab === nl || normTab.startsWith(nl));
  });
  if (isListed) return true;
  if (settings.scopeMode === 'listed_only') return false;

  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    if (KNOWN_AGENT_HOST_REGEX.test(host)) return true;
    return (settings.targetLinks || []).some((l) => {
      try {
        return new URL(l).hostname.toLowerCase() === host;
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}

async function ensureDefaults() {
  const stored = await chrome.storage.local.get([
    'settings',
    'stats',
    'logs',
    'keywordRules'
  ]);

  const next = {
    settings: { ...DEFAULT_SETTINGS, ...(stored.settings || {}) },
    stats: {
      totalApproved: 0,
      alwaysApproved: 0,
      onceApproved: 0,
      autoPromptsSent: 0,
      keywordRepliesSent: 0,
      lastApprovedAt: null,
      lastTarget: '',
      ...(stored.stats || {})
    },
    logs: Array.isArray(stored.logs) ? stored.logs : [],
    keywordRules: Array.isArray(stored.keywordRules)
      ? stored.keywordRules
      : Shared.DEFAULT_KEYWORD_RULES || []
  };

  await chrome.storage.local.set(next);
  await syncBadge();
  return next;
}

async function syncBadge() {
  try {
    const {
      settings = DEFAULT_SETTINGS,
      stats = {}
    } = await chrome.storage.local.get(['settings', 'stats']);

    if (!settings.enabled) {
      await chrome.action.setBadgeText({ text: 'OFF' });
      await chrome.action.setBadgeBackgroundColor({ color: '#6b7280' });
      return;
    }

    const total = (stats.totalApproved || 0) + (stats.autoPromptsSent || 0);
    await chrome.action.setBadgeText({ text: total > 0 ? String(total) : 'ON' });
    await chrome.action.setBadgeBackgroundColor({
      color: total > 0 ? '#16a34a' : '#2563eb'
    });
  } catch (err) {
    console.warn('[AgentAutopilot] Badge update failed:', err);
  }
}

async function appendLog(entry, statPatchFn = null) {
  const { stats = {}, logs = [] } = await chrome.storage.local.get(['stats', 'logs']);
  const now = new Date().toISOString();

  const nextStats = statPatchFn ? statPatchFn({ ...stats }, now) : stats;
  const nextLogs = [
    {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: now,
      mode: entry.mode || entry.kind || 'info',
      label: entry.label || 'Event',
      target: entry.target || '',
      pageUrl: entry.pageUrl || ''
    },
    ...logs
  ].slice(0, MAX_LOGS);

  await chrome.storage.local.set({ stats: nextStats, logs: nextLogs });
  await syncBadge();
  return nextStats;
}

async function injectAgent(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: AGENT_CONTENT_FILES
    });
    return true;
  } catch {
    return false;
  }
}

async function injectIntoAllMatchingAgentTabs() {
  const { settings = DEFAULT_SETTINGS } = await chrome.storage.local.get('settings');
  const tabs = await chrome.tabs.query({});

  for (const tab of tabs) {
    if (!tab.id || !tab.url) continue;
    if (isAgentCandidateUrl(tab.url, settings)) {
      await injectAgent(tab.id);
    }
  }
}

async function openOrFocusLinks(rawLinks, options = {}) {
  const validUrls = (rawLinks || [])
    .map((item) => String(item || '').trim())
    .filter(Boolean)
    .map((item) => (/^https?:\/\//i.test(item) ? item : `https://${item}`))
    .filter((item) => {
      try {
        new URL(item);
        return true;
      } catch {
        return false;
      }
    });

  if (validUrls.length === 0) return { opened: 0, focused: 0, urls: [] };

  const { settings = DEFAULT_SETTINGS } = await chrome.storage.local.get('settings');
  const existingSet = new Set((settings.targetLinks || []).map(normalizeThreadUrl).filter(Boolean));
  const mergedLinks = [...(settings.targetLinks || [])];

  for (const url of validUrls) {
    const norm = normalizeThreadUrl(url);
    if (norm && !existingSet.has(norm)) {
      existingSet.add(norm);
      mergedLinks.unshift(norm);
    }
  }

  await chrome.storage.local.set({
    settings: { ...settings, enabled: true, targetLinks: mergedLinks.slice(0, 100) }
  });
  await syncBadge();

  const allTabs = await chrome.tabs.query({});
  let opened = 0;
  let focused = 0;

  for (let i = 0; i < validUrls.length; i++) {
    const url = validUrls[i];
    const normTarget = normalizeThreadUrl(url);
    const matchingTab = allTabs.find((t) => t.url && normalizeThreadUrl(t.url) === normTarget);

    if (matchingTab && matchingTab.id) {
      if (i === 0 && options.focusFirst !== false) {
        await chrome.tabs.update(matchingTab.id, { active: true });
        if (matchingTab.windowId) {
          await chrome.windows.update(matchingTab.windowId, { focused: true });
        }
      }
      await injectAgent(matchingTab.id);
      try {
        await chrome.tabs.sendMessage(matchingTab.id, { type: 'AGENT_RUN_NOW' });
      } catch {
        // Ignore
      }
      focused++;
    } else {
      await chrome.tabs.create({ url, active: i === 0 && options.focusFirst !== false });
      opened++;
    }
  }

  return { opened, focused, urls: validUrls };
}

async function listFleetTabs() {
  const { settings = DEFAULT_SETTINGS } = await chrome.storage.local.get('settings');
  const allTabs = await chrome.tabs.query({});
  const fleet = [];

  for (const tab of allTabs) {
    if (!tab.id || !tab.url || !isAgentCandidateUrl(tab.url, settings)) continue;

    let liveStatus = null;
    try {
      const resp = await chrome.tabs.sendMessage(tab.id, { type: 'AGENT_GET_TAB_STATUS' });
      if (resp?.ok) liveStatus = resp.status;
    } catch {
      await injectAgent(tab.id);
      try {
        const resp = await chrome.tabs.sendMessage(tab.id, { type: 'AGENT_GET_TAB_STATUS' });
        if (resp?.ok) liveStatus = resp.status;
      } catch {
        // Tab still loading or awaiting optional host permission
      }
    }

    fleet.push({
      tabId: tab.id,
      windowId: tab.windowId,
      active: Boolean(tab.active),
      title: tab.title || liveStatus?.title || 'Agent Tab',
      url: tab.url,
      pendingAllowCards: liveStatus?.pendingAllowCards ?? 0,
      unansweredDashedOptions: liveStatus?.unansweredDashedOptions ?? [],
      sessionApproved: liveStatus?.sessionApproved ?? 0,
      sessionPrompts: liveStatus?.sessionPrompts ?? 0,
      agentConnected: Boolean(liveStatus)
    });
  }

  return fleet;
}

// Top-level synchronous listener registrations (MV3 requirement)
chrome.runtime.onInstalled.addListener(async () => {
  await ensureDefaults();
  await chrome.alarms.create('agent-autopilot-watchdog', { periodInMinutes: 0.5 });
  await injectIntoAllMatchingAgentTabs();
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureDefaults();
  await chrome.alarms.create('agent-autopilot-watchdog', { periodInMinutes: 0.5 });
  await injectIntoAllMatchingAgentTabs();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== 'agent-autopilot-watchdog') return;
  const { settings = DEFAULT_SETTINGS } = await chrome.storage.local.get('settings');
  if (!settings.enabled) return;

  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (!tab.id || !tab.url) continue;
    if (isAgentCandidateUrl(tab.url, settings)) {
      try {
        await chrome.tabs.sendMessage(tab.id, { type: 'AGENT_HEARTBEAT' });
      } catch {
        await injectAgent(tab.id);
      }
    }
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete' || !tab.url || !/^https?:\/\//i.test(tab.url)) return;
  const { settings = DEFAULT_SETTINGS } = await chrome.storage.local.get('settings');
  if (!settings.enabled) return;

  if (isAgentCandidateUrl(tab.url, settings)) {
    await injectAgent(tabId);
  }
});

chrome.storage.onChanged.addListener(async (changes, areaName) => {
  if (areaName === 'local' && (changes.settings || changes.stats)) {
    await syncBadge();
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    try {
      switch (message?.type) {
        case 'AGENT_APPROVED': {
          const entry = message.payload || {};
          const isAlways = entry.mode === 'always';
          const nextStats = await appendLog(
            {
              mode: entry.mode,
              label: entry.buttonLabel || (isAlways ? 'Always allow' : 'Allow'),
              target: entry.target || 'Permission request',
              pageUrl: entry.pageUrl || ''
            },
            (stats, now) => ({
              ...stats,
              totalApproved: (stats.totalApproved || 0) + 1,
              alwaysApproved: (stats.alwaysApproved || 0) + (isAlways ? 1 : 0),
              onceApproved: (stats.onceApproved || 0) + (isAlways ? 0 : 1),
              lastApprovedAt: now,
              lastTarget: entry.target || ''
            })
          );
          sendResponse({ ok: true, stats: nextStats });
          break;
        }

        case 'AGENT_LOG_EVENT': {
          const p = message.payload || {};
          const isKw = p.kind === 'keyword_rule';
          await appendLog(
            {
              mode: p.kind || 'auto_prompt',
              label: p.label || 'Auto Prompt',
              target: p.target || '',
              pageUrl: p.pageUrl || ''
            },
            (stats, now) => ({
              ...stats,
              autoPromptsSent: (stats.autoPromptsSent || 0) + 1,
              keywordRepliesSent: (stats.keywordRepliesSent || 0) + (isKw ? 1 : 0),
              lastApprovedAt: now
            })
          );
          sendResponse({ ok: true });
          break;
        }

        case 'AGENT_OPEN_AND_PROCESS_LINKS': {
          const res = await openOrFocusLinks(message.links || [], message.options || {});
          sendResponse({ ok: true, ...res });
          break;
        }

        case 'AGENT_LIST_FLEET_TABS': {
          const fleet = await listFleetTabs();
          sendResponse({ ok: true, fleet });
          break;
        }

        case 'AGENT_RUN_ALL_TABS': {
          const fleet = await listFleetTabs();
          let triggered = 0;
          for (const item of fleet) {
            try {
              await chrome.tabs.sendMessage(item.tabId, { type: 'AGENT_RUN_NOW' });
              triggered++;
            } catch {
              // Ignore
            }
          }
          sendResponse({ ok: true, triggered });
          break;
        }

        case 'AGENT_BROADCAST_PROMPT': {
          const text = String(message.text || '').trim();
          if (!text) {
            sendResponse({ ok: false, error: 'Empty broadcast text' });
            return;
          }
          const fleet = await listFleetTabs();
          let sent = 0;
          for (const item of fleet) {
            try {
              const r = await chrome.tabs.sendMessage(item.tabId, {
                type: 'AGENT_SEND_CHAT_MESSAGE',
                text,
                reason: 'broadcast',
                badgeLabel: 'Broadcast',
                bypassRateLimit: true
              });
              if (r?.ok) sent++;
            } catch {
              // Ignore
            }
          }
          sendResponse({ ok: true, sent });
          break;
        }

        case 'AGENT_INJECT_AND_RUN': {
          const tabId = message.tabId;
          if (!tabId) {
            sendResponse({ ok: false, error: 'Missing tabId' });
            return;
          }
          const injected = await injectAgent(tabId);
          if (!injected) {
            sendResponse({ ok: false, error: 'Host permission not granted for this tab' });
            return;
          }
          try {
            const resp = await chrome.tabs.sendMessage(tabId, { type: 'AGENT_RUN_NOW' });
            sendResponse({ ok: true, response: resp });
          } catch (e) {
            sendResponse({ ok: false, error: String(e?.message || e) });
          }
          break;
        }

        case 'AGENT_CLEAR_STATS': {
          await chrome.storage.local.set({
            stats: {
              totalApproved: 0,
              alwaysApproved: 0,
              onceApproved: 0,
              autoPromptsSent: 0,
              keywordRepliesSent: 0,
              lastApprovedAt: null,
              lastTarget: ''
            },
            logs: []
          });
          await syncBadge();
          sendResponse({ ok: true });
          break;
        }

        default:
          sendResponse({ ok: false, error: 'Unknown message type' });
      }
    } catch (err) {
      sendResponse({ ok: false, error: String(err?.message || err) });
    }
  })();

  return true;
});
