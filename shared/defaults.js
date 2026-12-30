// Agent Autopilot v1.0.0 — Shared Defaults & Helpers

(() => {
  const root = typeof globalThis !== 'undefined' ? globalThis : self;
  root.AgentShared = root.AgentShared || {};

  const DEFAULT_DASHED_PROMPT =
    'Proceed immediately with the most optimal and comprehensive approach to fully achieve my goal (do not lock rigidly into the suggested options if a broader or better solution exists; execute the necessary steps autonomously until the best outcome is reached, avoiding destructive data deletion).';

  const DASHED_PROMPT_PRESETS = [
    {
      id: 'optimal_en',
      label: 'EN — Optimal Autonomous Execution (Default)',
      text: DEFAULT_DASHED_PROMPT
    },
    {
      id: 'optimal_vi',
      label: 'VI — Tối ưu toàn diện (Không khóa cứng option)',
      text: 'Hãy chủ động thực hiện tiếp ngay theo phương án tối ưu và toàn diện nhất để hoàn thành trọn vẹn mục tiêu của tôi (không bị khóa cứng vào các lựa chọn gợi ý nếu có hướng xử lý bao quát, triệt để và hiệu quả hơn; cứ tự động triển khai tiếp các bước cần thiết cho đến khi đạt kết quả tốt nhất, trừ hành động phá hủy dữ liệu).'
    },
    {
      id: 'context_options',
      label: 'Context-Aware — Include {{options}} list',
      text: 'Considering the suggested options ({{options}}) or a better combined strategy, autonomously pick and execute the most effective path to achieve my full goal without stopping for minor confirmations.'
    }
  ];

  const DEFAULT_KEYWORD_RULES = [
    {
      id: 'kw-default-1',
      enabled: false,
      name: 'Auto-confirm proceed questions',
      matchMode: 'regex',
      pattern: '(shall i proceed|would you like me to continue|tiếp tục không|bạn có muốn tiếp tục)',
      caseSensitive: false,
      replyTemplate: DEFAULT_DASHED_PROMPT,
      cooldownSec: 20
    }
  ];

  const DEFAULT_SETTINGS = {
    uiLang: 'en',
    enabled: true,

    scopeMode: 'all_agents', // 'all_agents' | 'listed_only'
    targetLinks: [],

    // Engine 1: Universal Permission Box Auto-Allow (* wildcard matches any agent name)
    autoAllowEnabled: true,
    autoEmailApprovalEnabled: true,
    preferAlways: true,
    autoOpenReviewPanel: true,
    matchPrefix: 'Allow * to',
    stepDelayMs: 220,

    // Engine 2: Dashed-border option steering
    dashedOptionEnabled: true,
    dashedOptionMode: 'send_prompt', // 'send_prompt' | 'click_first'
    dashedOptionPrompt: DEFAULT_DASHED_PROMPT,
    dashedSettleMs: 1200,
    pauseOnDestructiveOption: true,

    // Engine 3: Keyword & Regex chat auto-responder
    keywordRulesEnabled: true,

    maxAutoRepliesPerMin: 6,
    showFloatingHud: true,
    hudCollapsed: false,
    hudPosition: null
  };

  function normalizeSpace(text) {
    return String(text || '').replace(/\s+/g, ' ').trim();
  }

  function normalizeThreadUrl(rawUrl) {
    try {
      const parsed = new URL(String(rawUrl || '').trim());
      parsed.hash = '';
      return `${parsed.origin}${parsed.pathname}${parsed.search}`;
    } catch {
      return '';
    }
  }

  function buildPrefixMatcherRegex(rawPattern) {
    const raw = normalizeSpace(rawPattern || 'Allow * to') || 'Allow * to';
    const parts = raw
      .split(',')
      .map((s) => normalizeSpace(s))
      .filter(Boolean);

    const regexParts = (parts.length > 0 ? parts : ['Allow * to']).map((part) => {
      const escaped = part
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\s*\*\s*/g, '\\s+\\S+(?:\\s+\\S+){0,3}\\s+');
      return `(?:${escaped})`;
    });

    return new RegExp(`^(?:${regexParts.join('|')})\\b`, 'i');
  }

  function interpolateTemplate(template, context = {}) {
    return String(template || '').replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_full, path) => {
      const parts = path.split('.');
      let cur = context;
      for (const p of parts) {
        if (cur && typeof cur === 'object' && p in cur) {
          cur = cur[p];
        } else {
          return '';
        }
      }
      return cur == null ? '' : String(cur);
    });
  }

  function simpleHash(str) {
    let h = 2166136261;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  root.AgentShared.DEFAULT_DASHED_PROMPT = DEFAULT_DASHED_PROMPT;
  root.AgentShared.DASHED_PROMPT_PRESETS = DASHED_PROMPT_PRESETS;
  root.AgentShared.DEFAULT_KEYWORD_RULES = DEFAULT_KEYWORD_RULES;
  root.AgentShared.DEFAULT_SETTINGS = DEFAULT_SETTINGS;
  root.AgentShared.normalizeSpace = normalizeSpace;
  root.AgentShared.normalizeThreadUrl = normalizeThreadUrl;
  root.AgentShared.buildPrefixMatcherRegex = buildPrefixMatcherRegex;
  root.AgentShared.interpolateTemplate = interpolateTemplate;
  root.AgentShared.simpleHash = simpleHash;
})();
