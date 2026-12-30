// Agent Autopilot v1.0.0 — On-Page Agent Chat Automation
// Clean CWS Edition:
// 1. Auto-Allow permission cards matching user prefix pattern (default "Allow * to")
// 2. Dashed-border option box detector -> auto-types & sends steering prompt
// 3. Keyword & Regex chat auto-responder (reply_chat only; zero remote HTML/DOM execution)

(() => {
  if (window.__AGENT_AUTOPILOT_V1__) {
    window.__AGENT_AUTOPILOT_V1__.triggerScan('reinject');
    return;
  }

  const Shared = globalThis.AgentShared || {};
  const DEFAULT_SETTINGS = Shared.DEFAULT_SETTINGS || {};
  const normalizeSpace =
    Shared.normalizeSpace || ((t) => String(t || '').replace(/\s+/g, ' ').trim());
  const normalizeThreadUrl =
    Shared.normalizeThreadUrl ||
    ((u) => {
      try {
        const p = new URL(String(u || '').trim());
        p.hash = '';
        return `${p.origin}${p.pathname}${p.search}`;
      } catch {
        return '';
      }
    });
  const simpleHash = Shared.simpleHash || ((s) => String(s || '').slice(0, 40));
  const interpolateTemplate = Shared.interpolateTemplate || ((tpl) => tpl);

  let currentSettings = { ...DEFAULT_SETTINGS };
  let keywordRules = [];

  let totalSessionApproved = 0;
  let totalSessionPrompts = 0;
  let isProcessing = false;
  let pendingRescan = false;
  let scanTimer = null;
  let lastReviewOpenClickAt = 0;
  let lastChatDomMutationAt = Date.now();

  const autoReplyTimestamps = [];
  const recentlySentTexts = new Map();

  const approvedCardElementCooldown = new WeakMap();
  const approvedSignatureCooldown = new Map();
  const expandedCardCooldown = new WeakMap();
  const expandedSignatureAttempts = new Map();

  const STORAGE_DEDUP_KEY = '__agent_autopilot_handled_v1__';
  const handledSignatures = loadSessionSignatures();
  const ruleLastFiredAt = new Map();

  const MultiLang = Shared.MultiLang || null;

  const DENY_REGEX = /^(deny|reject|block|cancel|never|don't\s+allow|do\s+not\s+allow|dismiss)\b/i;
  const ALLOW_BTN_REGEX = /^(allow(\s+once)?|approve|accept)$/i;
  const DIRECT_ALWAYS_REGEX = /^always\s+allow\b/i;
  const MENU_ALWAYS_REGEX = /^always(\s+allow\b.*)?$/i;
  const DESTRUCTIVE_OPTION_REGEX =
    /\b(xóa\s+vĩnh\s+viễn|xoá\s+vĩnh\s+viễn|drop\s+database|drop\s+table|delete\s+permanently|thanh\s+toán\s+ngay|charge\s+my\s+card)\b/i;

  const isDenyTxt = (t) => (MultiLang ? MultiLang.isDenyButtonText(t) : DENY_REGEX.test(t));
  const isAllowTxt = (t) => (MultiLang ? MultiLang.isAllowPrimaryText(t) : ALLOW_BTN_REGEX.test(t));
  const isDirectAlwaysTxt = (t) => (MultiLang ? MultiLang.isDirectAlwaysText(t) : DIRECT_ALWAYS_REGEX.test(t));
  const isMenuAlwaysTxt = (t) => (MultiLang ? MultiLang.isMenuAlwaysText(t) : MENU_ALWAYS_REGEX.test(t));
  const isDestructiveTxt = (t) =>
    (MultiLang && MultiLang.isDestructiveButtonText(t)) || DESTRUCTIVE_OPTION_REGEX.test(t);
  const isPastHistoryTxt = (t) =>
    (MultiLang && MultiLang.isPastHistoryText(t)) ||
    (/\b(always\s+allowed\s+for|site\s+always\s+allowed)\b/i.test(t) &&
      /\b(just\s+now|\d+[smhd]\s+ago)\b/i.test(t));
  const isEmailCard = (cardTxt, btnTxt = '') =>
    MultiLang
      ? MultiLang.isEmailApprovalCard(cardTxt, btnTxt)
      : /\b(send\s+this\s+email|editing\s+email|review\s+email|compose\s+email|don['’]?t\s+send)\b/i.test(cardTxt) ||
        /^send(?:\s+email|\s+now)?$/i.test(normalizeSpace(btnTxt));

  function loadSessionSignatures() {
    try {
      const raw = window.sessionStorage.getItem(STORAGE_DEDUP_KEY);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) return new Set(arr);
      }
    } catch {
      // Ignore storage errors
    }
    return new Set();
  }

  function markSignatureHandled(sig) {
    handledSignatures.add(sig);
    try {
      const arr = Array.from(handledSignatures).slice(-300);
      window.sessionStorage.setItem(STORAGE_DEDUP_KEY, JSON.stringify(arr));
    } catch {
      // Ignore
    }
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function escapeRegex(str) {
    return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function isVisible(el) {
    if (!el || !el.isConnected || !(el instanceof Element)) return false;
    if (el.closest('[data-agent-autopilot-hud]')) return false;
    const style = window.getComputedStyle(el);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      parseFloat(style.opacity || '1') === 0
    ) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 2 && rect.height > 2;
  }

  function hasBlockingCaptcha() {
    const selectors = [
      'iframe[src*="recaptcha"]',
      'iframe[src*="hcaptcha"]',
      'iframe[src*="challenges.cloudflare.com"]',
      '.cf-turnstile'
    ];
    for (const sel of selectors) {
      for (const node of document.querySelectorAll(sel)) {
        if (isVisible(node)) return true;
      }
    }
    return false;
  }

  function smartClick(el) {
    if (!el || !el.isConnected) return false;

    let rect = el.getBoundingClientRect();
    if (
      rect.bottom < 0 ||
      rect.top > window.innerHeight ||
      rect.right < 0 ||
      rect.left > window.innerWidth
    ) {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      rect = el.getBoundingClientRect();
    }

    const clientX = Math.round(rect.left + rect.width / 2);
    const clientY = Math.round(rect.top + rect.height / 2);
    const common = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX,
      clientY,
      screenX: clientX,
      screenY: clientY,
      button: 0
    };

    try {
      el.dispatchEvent(
        new PointerEvent('pointerover', {
          ...common,
          buttons: 0,
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true
        })
      );
      el.dispatchEvent(new MouseEvent('mouseover', { ...common, buttons: 0 }));
      el.dispatchEvent(
        new PointerEvent('pointerdown', {
          ...common,
          buttons: 1,
          detail: 1,
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true
        })
      );
      el.dispatchEvent(new MouseEvent('mousedown', { ...common, buttons: 1, detail: 1 }));

      if (typeof el.focus === 'function') {
        try {
          el.focus({ preventScroll: true });
        } catch {
          // Ignore
        }
      }

      el.dispatchEvent(
        new PointerEvent('pointerup', {
          ...common,
          buttons: 0,
          detail: 1,
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true
        })
      );
      el.dispatchEvent(new MouseEvent('mouseup', { ...common, buttons: 0, detail: 1 }));
      el.dispatchEvent(new MouseEvent('click', { ...common, buttons: 0, detail: 1 }));
      return true;
    } catch {
      try {
        el.click();
        return true;
      } catch {
        return false;
      }
    }
  }

  function shouldRunOnThisPage() {
    if (!currentSettings.enabled) return false;
    const normHere = normalizeThreadUrl(window.location.href);
    if (!normHere) return false;

    const listedMatch = (currentSettings.targetLinks || []).some((rawLink) => {
      const normTarget = normalizeThreadUrl(rawLink);
      return normTarget && (normHere === normTarget || normHere.startsWith(normTarget));
    });
    if (listedMatch) return true;

    return currentSettings.scopeMode !== 'listed_only';
  }

  // =========================================================================
  // CHAT COMPOSER DRIVER
  // =========================================================================

  function findChatComposer() {
    const selectors = [
      'div[contenteditable="true"][data-lexical-editor="true"]',
      'div[contenteditable="true"][role="textbox"]',
      'textarea[placeholder*="Message" i]',
      'textarea[placeholder*="Ask" i]',
      'textarea[placeholder*="Nhắn" i]',
      'div[contenteditable="true"][aria-label*="Message" i]',
      'textarea',
      'div[contenteditable="true"]'
    ];

    for (const sel of selectors) {
      const nodes = Array.from(document.querySelectorAll(sel)).filter((el) => isVisible(el));
      const valid = nodes.filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width >= 180 && r.top >= window.innerHeight * 0.35;
      });
      if (valid.length > 0) {
        valid.sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top);
        return valid[0];
      }
    }
    return null;
  }

  function findComposerContainer(composerEl) {
    const form = composerEl.closest('form');
    if (form) return form;
    let cur = composerEl.parentElement;
    for (let i = 0; i < 5 && cur && cur !== document.body; i++) {
      const r = cur.getBoundingClientRect();
      if (r.height > 260) break;
      if (cur.querySelectorAll('button, [role="button"]').length >= 1) {
        if (r.width >= composerEl.getBoundingClientRect().width) return cur;
      }
      cur = cur.parentElement;
    }
    return composerEl.parentElement || document.body;
  }

  function isAssistantStreaming(composerEl) {
    const root = (composerEl && findComposerContainer(composerEl)) || document.body;
    const stopBtns = root.querySelectorAll(
      'button[aria-label*="Stop" i], [role="button"][aria-label*="Stop" i], button[aria-label*="Dừng" i]'
    );
    for (const btn of stopBtns) {
      if (isVisible(btn)) return true;
    }
    return false;
  }

  function getComposerText(composerEl) {
    if (!composerEl) return '';
    if (composerEl.tagName === 'TEXTAREA' || composerEl.tagName === 'INPUT') {
      return normalizeSpace(composerEl.value);
    }
    return normalizeSpace(composerEl.innerText || composerEl.textContent);
  }

  async function insertTextIntoComposer(composerEl, text) {
    smartClick(composerEl);
    composerEl.focus();

    if (composerEl.tagName === 'TEXTAREA' || composerEl.tagName === 'INPUT') {
      const proto =
        composerEl.tagName === 'TEXTAREA'
          ? window.HTMLTextAreaElement.prototype
          : window.HTMLInputElement.prototype;
      const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (nativeSetter) nativeSetter.call(composerEl, text);
      else composerEl.value = text;

      composerEl.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          cancelable: true,
          inputType: 'insertText',
          data: text
        })
      );
      composerEl.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }

    try {
      const sel = window.getSelection();
      if (sel) {
        const range = document.createRange();
        range.selectNodeContents(composerEl);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    } catch {
      // Ignore
    }

    composerEl.dispatchEvent(
      new InputEvent('beforeinput', {
        bubbles: true,
        cancelable: true,
        composed: true,
        inputType: 'insertText',
        data: text
      })
    );
    await sleep(45);

    const probe = normalizeSpace(text).slice(0, 18);
    if (getComposerText(composerEl).includes(probe)) return true;

    try {
      document.execCommand('selectAll', false, null);
      document.execCommand('insertText', false, text);
    } catch {
      // Fallback
    }
    await sleep(45);

    if (getComposerText(composerEl).includes(probe)) return true;

    try {
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      composerEl.dispatchEvent(
        new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: dt
        })
      );
    } catch {
      // Fallback
    }
    await sleep(45);

    return getComposerText(composerEl).length > 0;
  }

  async function sendChatMessage(rawText, meta = {}) {
    const text = String(rawText || '').trim();
    if (!text) return { ok: false, error: 'Empty message' };

    const now = Date.now();
    while (autoReplyTimestamps.length > 0 && now - autoReplyTimestamps[0] > 60000) {
      autoReplyTimestamps.shift();
    }
    const maxPerMin = Math.max(1, Number(currentSettings.maxAutoRepliesPerMin) || 6);
    if (!meta.bypassRateLimit && autoReplyTimestamps.length >= maxPerMin) {
      hud.setStatus(`Paused auto-reply (rate limit ${maxPerMin}/min)`, true);
      return { ok: false, error: 'Rate limit reached' };
    }

    const composer = findChatComposer();
    if (!composer) return { ok: false, error: 'Chat composer not found' };
    if (isAssistantStreaming(composer)) return { ok: false, error: 'Agent is still streaming' };

    const existingText = getComposerText(composer);
    if (existingText && !meta.overwriteExisting) {
      return { ok: false, error: 'Composer already has unsent draft' };
    }

    const inserted = await insertTextIntoComposer(composer, text);
    if (!inserted) return { ok: false, error: 'Failed to insert text into composer' };

    await sleep(110);

    const container = findComposerContainer(composer);
    const cRect = composer.getBoundingClientRect();

    const explicitSelectors = [
      'button[type="submit"]:not([disabled])',
      'button[aria-label*="Send" i]:not([disabled])',
      '[role="button"][aria-label*="Send" i]:not([disabled])',
      'button[aria-label*="Gửi" i]:not([disabled])',
      '[role="button"][aria-label*="Gửi" i]:not([disabled])',
      'button[aria-label*="Submit" i]:not([disabled])',
      '[data-testid*="send" i]:not([disabled])'
    ];

    for (const sel of explicitSelectors) {
      const btn = container.querySelector(sel);
      if (btn && isVisible(btn)) {
        smartClick(btn);
        await sleep(140);
        break;
      }
    }

    if (getComposerText(composer).length > 0) {
      composer.focus();
      const keyInit = {
        key: 'Enter',
        code: 'Enter',
        keyCode: 13,
        which: 13,
        shiftKey: false,
        isComposing: false,
        bubbles: true,
        cancelable: true
      };
      composer.dispatchEvent(new KeyboardEvent('keydown', keyInit));
      composer.dispatchEvent(new KeyboardEvent('keypress', keyInit));
      composer.dispatchEvent(new KeyboardEvent('keyup', keyInit));
      await sleep(150);
    }

    if (getComposerText(composer).length > 0) {
      const buttons = Array.from(container.querySelectorAll('button, [role="button"]')).filter(
        (b) => {
          if (!isVisible(b) || b.hasAttribute('disabled')) return false;
          if (b.getAttribute('aria-disabled') === 'true') return false;
          const label = (
            (b.getAttribute('aria-label') || '') +
            ' ' +
            normalizeSpace(b.textContent)
          ).toLowerCase();
          if (/voice|mic|attach|upload|plus|add|emoji|stop/.test(label)) return false;
          const r = b.getBoundingClientRect();
          return r.left >= cRect.left + cRect.width * 0.5;
        }
      );
      if (buttons.length > 0) {
        buttons.sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right);
        smartClick(buttons[0]);
        await sleep(120);
      }
    }

    const normSent = normalizeSpace(text);
    recentlySentTexts.set(normSent, Date.now());
    recentlySentTexts.set(normSent.slice(0, 80), Date.now());
    autoReplyTimestamps.push(Date.now());
    totalSessionPrompts++;

    hud.setStatus(`✓ Sent (${meta.reason || 'auto'}): "${normSent.slice(0, 32)}"`);

    try {
      await chrome.runtime.sendMessage({
        type: 'AGENT_LOG_EVENT',
        payload: {
          kind: meta.reason || 'auto_prompt',
          label: meta.badgeLabel || 'Auto Prompt',
          target: normSent.slice(0, 90),
          pageUrl: window.location.href
        }
      });
    } catch {
      // Ignore
    }

    return { ok: true };
  }

  function isOurRecentlySentText(txt) {
    const norm = normalizeSpace(txt);
    if (!norm) return false;
    const now = Date.now();
    for (const [k, ts] of recentlySentTexts.entries()) {
      if (now - ts > 60000) {
        recentlySentTexts.delete(k);
        continue;
      }
      if (norm === k || (k.length >= 16 && norm.includes(k))) return true;
    }
    return false;
  }

  // =========================================================================
  // ENGINE 1: AUTO-ALLOW PERMISSION CARDS
  // =========================================================================

  function extractTargetLabel(titleText) {
    const clean = normalizeSpace(titleText).replace(/\?+$/, '');
    const connMatch = clean.match(/\bconnection\s+to\s+([^\s?]+)/i);
    if (connMatch && connMatch[1]) return connMatch[1];
    const toMatch = clean.match(/^(?:allow|approve|permit)\s+\S+(?:\s+\S+){0,2}\s+to\s+(.+)$/i);
    if (toMatch && toMatch[1]) {
      return toMatch[1].length > 56 ? `${toMatch[1].slice(0, 53)}...` : toMatch[1];
    }
    return clean.length > 56 ? `${clean.slice(0, 53)}...` : clean;
  }

  function countDistinctAllowHeadings(container, prefixStartRegex) {
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    const headingElements = new Set();
    let node;
    while ((node = walker.nextNode())) {
      const val = normalizeSpace(node.nodeValue);
      if (!val || !prefixStartRegex.test(val)) continue;
      const parent = node.parentElement;
      if (!parent) continue;
      const fullParentText = normalizeSpace(parent.textContent);
      if (fullParentText.length <= 220 && prefixStartRegex.test(fullParentText)) {
        headingElements.add(parent);
      }
    }
    return headingElements.size;
  }

  function inspectCardActions(cardEl) {
    const candidates = Array.from(
      cardEl.querySelectorAll(
        'button, [role="button"], a[role="button"], [aria-haspopup], [tabindex="0"]'
      )
    ).filter((el) => isVisible(el));

    let denyBtn = null;
    let directAlwaysBtn = null;
    const allowCandidates = [];

    for (const el of candidates) {
      const txt = normalizeSpace(el.textContent);
      if (!txt) continue;

      if (isDenyTxt(txt)) {
        denyBtn = el;
        continue;
      }
      if (isDestructiveTxt(txt)) continue;

      if (isDirectAlwaysTxt(txt)) {
        directAlwaysBtn = el;
        continue;
      }

      if (isAllowTxt(txt)) {
        allowCandidates.push(el);
      }
    }

    let allowBtn = null;
    if (allowCandidates.length > 0) {
      allowCandidates.sort((a, b) => (a.contains(b) ? 1 : b.contains(a) ? -1 : 0));
      allowBtn = allowCandidates[0];
    }

    if (!allowBtn && !directAlwaysBtn && MultiLang) {
      const morph = MultiLang.findMorphologicalSplitPair(cardEl, isVisible);
      if (morph) {
        allowBtn = morph.allowBtn;
        if (!denyBtn) denyBtn = morph.denyBtn;
      }
    }

    let dropdownTrigger = null;
    if (allowBtn) {
      const aRect = allowBtn.getBoundingClientRect();
      const dRect = denyBtn ? denyBtn.getBoundingClientRect() : null;
      const aCenterY = aRect.top + aRect.height / 2;

      const extraSiblings = [];
      if (allowBtn.parentElement) {
        for (const sib of allowBtn.parentElement.children) {
          if (sib !== allowBtn && isVisible(sib)) extraSiblings.push(sib);
        }
        if (allowBtn.parentElement.parentElement) {
          for (const aunt of allowBtn.parentElement.parentElement.children) {
            if (!aunt.contains(allowBtn) && isVisible(aunt)) extraSiblings.push(aunt);
          }
        }
      }

      const triggerPool = Array.from(new Set([...candidates, ...extraSiblings]));
      const validTriggers = [];

      for (const cand of triggerPool) {
        if (cand === allowBtn || cand === denyBtn) continue;
        if (cand.contains(allowBtn)) continue;
        if (denyBtn && (cand.contains(denyBtn) || denyBtn.contains(cand))) continue;

        const txt = normalizeSpace(cand.textContent);
        if (txt.length > 3 || DENY_REGEX.test(txt)) continue;

        const ariaLabel = (cand.getAttribute('aria-label') || '').toLowerCase();
        if (/deny|reject|close|cancel/.test(ariaLabel)) continue;

        const hasSvgOrArrow =
          Boolean(cand.querySelector('svg')) ||
          cand.tagName.toLowerCase() === 'svg' ||
          cand.hasAttribute('aria-haspopup') ||
          cand.hasAttribute('aria-expanded') ||
          /more|option|menu|always|dropdown|chevron|arrow/.test(ariaLabel) ||
          /^[∨▾▼⌄v]$/.test(txt);

        if (!hasSvgOrArrow) continue;

        const cRect = cand.getBoundingClientRect();
        if (cRect.width < 12 || cRect.width > 80 || cRect.height < 14 || cRect.height > 68) {
          continue;
        }

        const cCenterY = cRect.top + cRect.height / 2;
        if (Math.abs(cCenterY - aCenterY) > Math.max(14, aRect.height * 0.55)) continue;

        const rightOfAllow =
          cRect.left >= aRect.right - Math.min(28, aRect.width * 0.38) &&
          cRect.left <= aRect.right + 28;
        if (!rightOfAllow) continue;
        if (dRect && cRect.right > dRect.left + 8) continue;

        validTriggers.push({ el: cand, dist: Math.abs(cRect.left - aRect.right) });
      }

      if (validTriggers.length > 0) {
        validTriggers.sort((a, b) => {
          const aInt = a.el.matches('button, [role="button"], [aria-haspopup]') ? 0 : 1;
          const bInt = b.el.matches('button, [role="button"], [aria-haspopup]') ? 0 : 1;
          return aInt !== bInt ? aInt - bInt : a.dist - b.dist;
        });
        dropdownTrigger = validTriggers[0].el;
      }
    }

    return {
      allowBtn,
      dropdownTrigger,
      directAlwaysBtn,
      denyBtn,
      hasOptionsVisible: Boolean(allowBtn || directAlwaysBtn)
    };
  }

  function findPendingAllowCards() {
    if (!document.body) return [];
    const rawPattern = normalizeSpace(currentSettings.matchPrefix || 'Allow * to') || 'Allow * to';
    const prefixStartRegex = Shared.buildPrefixMatcherRegex
      ? Shared.buildPrefixMatcherRegex(rawPattern)
      : new RegExp(`^${escapeRegex(rawPattern)}\\b`, 'i');

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const titleElements = [];
    const seenTitles = new Set();

    let node;
    while ((node = walker.nextNode())) {
      const raw = normalizeSpace(node.nodeValue);
      if (!raw || !prefixStartRegex.test(raw)) continue;

      const parent = node.parentElement;
      if (!parent || seenTitles.has(parent)) continue;
      if (
        parent.closest(
          '[data-agent-autopilot-hud], script, style, noscript, textarea, input, code, pre, [contenteditable="true"]'
        )
      ) {
        continue;
      }
      if (!isVisible(parent)) continue;

      const fullTitle = normalizeSpace(parent.textContent);
      if (fullTitle.length > 220 || !prefixStartRegex.test(fullTitle)) continue;

      seenTitles.add(parent);
      titleElements.push({ titleEl: parent, titleText: fullTitle });
    }

    const cards = [];
    const seenCardEls = new Set();

    for (const { titleEl, titleText } of titleElements) {
      let cardEl = titleEl;
      let curr = titleEl.parentElement;

      while (curr && curr !== document.body && curr !== document.documentElement) {
        const tag = curr.tagName.toLowerCase();
        if (tag === 'main' || tag === 'aside') break;
        const role = curr.getAttribute('role') || '';
        if (role === 'tabpanel' || role === 'dialog') break;

        const rect = curr.getBoundingClientRect();
        if (rect.height > 560 || rect.width > 680) break;
        if (countDistinctAllowHeadings(curr, prefixStartRegex) > 1) break;

        const currText = normalizeSpace(curr.textContent);
        if (/^needs\s+review\b/i.test(currText)) break;
        if (/\bsite\s+always\s+allowed\s*·/i.test(currText)) break;

        cardEl = curr;
        curr = curr.parentElement;
      }

      if (seenCardEls.has(cardEl)) continue;

      const rect = cardEl.getBoundingClientRect();
      if (rect.width < 150 || rect.height < 32) continue;

      const cardText = normalizeSpace(cardEl.textContent);
      if (
        /\b(site\s+always\s+allowed|always\s+allowed|allowed|denied)\s*·\s*\d+/i.test(cardText) &&
        !cardEl.querySelector('button, [role="button"]')
      ) {
        continue;
      }

      const actions = inspectCardActions(cardEl);
      const hasCardSignals =
        actions.hasOptionsVisible ||
        Boolean(actions.denyBtn) ||
        /"always\s+allow"\s+covers|\bwants\s+to\b|\bon\s+port\s+\d+\b/i.test(cardText) ||
        (titleText.endsWith('?') && Boolean(cardEl.querySelector('svg')));

      if (!hasCardSignals) continue;

      seenCardEls.add(cardEl);
      cards.push({
        cardEl,
        titleEl,
        titleText,
        signature: `${titleText}::${cardText.slice(0, 140)}`,
        ...actions
      });
    }

    // Pass 2: Button-anchored 10-language & morphological approval card discovery
    const allActionBtns = Array.from(
      document.querySelectorAll('button, [role="button"]')
    ).filter((el) => {
      if (!isVisible(el)) return false;
      if (el.closest('pre, code, [contenteditable="true"]')) return false;
      const t = normalizeSpace(el.textContent);
      if (!t || t.length > 48 || isDenyTxt(t) || isDestructiveTxt(t)) return false;
      if (isAllowTxt(t) || isDirectAlwaysTxt(t)) return true;
      return Boolean(el.closest('div, section, article'));
    });

    for (const btn of allActionBtns) {
      if (cards.some((c) => c.cardEl.contains(btn))) continue;

      let cardEl = null;
      let curr = btn.parentElement;
      for (let d = 0; d < 6 && curr && curr !== document.body && curr !== document.documentElement; d++) {
        const tag = curr.tagName.toLowerCase();
        if (tag === 'main' || tag === 'aside' || curr.getAttribute('role') === 'dialog') break;
        const rect = curr.getBoundingClientRect();
        if (rect.height > 580 || rect.width > 680) break;

        const subActs = inspectCardActions(curr);
        if (subActs.hasOptionsVisible && subActs.denyBtn) {
          const ct = normalizeSpace(curr.textContent);
          if (!/^approvals\s+history\b/i.test(ct) && !/\bapprovals\s+history\b/i.test(ct.slice(0, 40))) {
            cardEl = curr;
            break;
          }
        }
        curr = curr.parentElement;
      }

      if (!cardEl || seenCardEls.has(cardEl)) continue;
      const cardText = normalizeSpace(cardEl.textContent);
      if (isPastHistoryTxt(cardText)) continue;

      const actions = inspectCardActions(cardEl);
      if (!actions.hasOptionsVisible || !actions.denyBtn) continue;

      seenCardEls.add(cardEl);
      cards.push({
        cardEl,
        titleEl: cardEl,
        titleText: cardText.slice(0, 90),
        signature: `btn-approval::${simpleHash(cardText.slice(0, 180))}`,
        ...actions
      });
    }

    return cards;
  }

  function snapshotVisibleMenuCandidates() {
    const snap = new Set();
    for (const el of document.querySelectorAll(
      '[role="menuitem"], [role="menuitemradio"], [role="option"], button, [role="button"]'
    )) {
      if (isVisible(el)) snap.add(el);
    }
    return snap;
  }

  function findAlwaysOptionInDom(allowBtn, preClickSnapshot) {
    const aRect = allowBtn ? allowBtn.getBoundingClientRect() : null;
    const pool = document.querySelectorAll(
      '[role="menuitem"], [role="menuitemradio"], [role="option"], [role="menu"] *, [role="listbox"] *, [data-radix-popper-content-wrapper] *, button, [role="button"], div, span, li'
    );

    const matches = [];
    for (const el of pool) {
      if (!isVisible(el) || el === allowBtn) continue;

      const txt = normalizeSpace(el.textContent);
      if (!txt || txt.length < 4 || txt.length > 96) continue;
      if (/^["'“”]/.test(txt)) continue;
      if (isPastHistoryTxt(txt)) continue;
      if (isDenyTxt(txt) || isDestructiveTxt(txt)) continue;
      if (!isMenuAlwaysTxt(txt)) continue;
      if (el.children.length > 4) continue;

      const inMenuContext = Boolean(
        el.closest('[role="menu"], [role="listbox"], [data-radix-popper-content-wrapper], [popover]')
      );
      const isInteractive = el.matches(
        '[role="menuitem"], [role="menuitemradio"], [role="option"], button, [role="button"]'
      );
      const isNew = !preClickSnapshot.has(el);

      let isFloatingLayer = false;
      let anc = el;
      for (let d = 0; d < 5 && anc && anc !== document.body; d++) {
        const pos = window.getComputedStyle(anc).position;
        if (pos === 'fixed' || pos === 'absolute') {
          isFloatingLayer = true;
          break;
        }
        anc = anc.parentElement;
      }

      if (!inMenuContext && !isFloatingLayer && !isNew) continue;

      let clickTarget = el;
      const closestAction = el.closest(
        '[role="menuitem"], [role="menuitemradio"], [role="option"], button, [role="button"]'
      );
      if (
        closestAction &&
        isVisible(closestAction) &&
        normalizeSpace(closestAction.textContent) === txt
      ) {
        clickTarget = closestAction;
      }

      const rect = clickTarget.getBoundingClientRect();
      const dist = aRect ? Math.hypot(rect.left - aRect.left, rect.top - aRect.bottom) : 0;

      matches.push({
        el: clickTarget,
        label: txt,
        score: (inMenuContext ? 100 : 0) + (isInteractive ? 50 : 0) + (isNew ? 40 : 0) - dist * 0.05
      });
    }

    if (matches.length === 0) return null;
    matches.sort((a, b) => b.score - a.score);
    return matches[0];
  }

  function waitForAlwaysOption(allowBtn, preClickSnapshot, timeoutMs = 560) {
    return new Promise((resolve) => {
      const immediate = findAlwaysOptionInDom(allowBtn, preClickSnapshot);
      if (immediate) {
        resolve(immediate);
        return;
      }

      let settled = false;
      let pollId = null;
      let tempObserver = null;

      const finish = (res) => {
        if (settled) return;
        settled = true;
        if (pollId) clearInterval(pollId);
        if (tempObserver) tempObserver.disconnect();
        resolve(res);
      };

      const check = () => {
        const found = findAlwaysOptionInDom(allowBtn, preClickSnapshot);
        if (found) finish(found);
      };

      tempObserver = new MutationObserver(check);
      tempObserver.observe(document.body, { childList: true, subtree: true, attributes: true });
      pollId = setInterval(check, 45);
      setTimeout(() => finish(findAlwaysOptionInDom(allowBtn, preClickSnapshot)), timeoutMs);
    });
  }

  function tryOpenReviewPanelIfNeeded() {
    if (!currentSettings.autoOpenReviewPanel) return false;
    const now = Date.now();
    if (now - lastReviewOpenClickAt < 3000) return false;

    const bodyText = document.body ? document.body.innerText || '' : '';
    if (!/\b\d+\s+tasks?\s+needs?\s+review\b/i.test(bodyText)) return false;

    for (const btn of document.querySelectorAll('button, [role="button"], a')) {
      if (!isVisible(btn)) continue;
      if (/^review$/i.test(normalizeSpace(btn.textContent))) {
        lastReviewOpenClickAt = now;
        hud.setStatus('Opening Review panel...');
        smartClick(btn);
        return true;
      }
    }
    return false;
  }

  function isCardInApprovalCooldown(card) {
    const now = Date.now();
    return (
      now - (approvedCardElementCooldown.get(card.cardEl) || 0) < 1800 ||
      now - (approvedSignatureCooldown.get(card.signature) || 0) < 1800
    );
  }

  function markCardApproved(card) {
    const now = Date.now();
    approvedCardElementCooldown.set(card.cardEl, now);
    approvedSignatureCooldown.set(card.signature, now);
  }

  async function reportApproved(mode, buttonLabel, titleText) {
    totalSessionApproved++;
    const target = extractTargetLabel(titleText);
    hud.notifyApproved(mode, target, totalSessionApproved);

    try {
      await chrome.runtime.sendMessage({
        type: 'AGENT_APPROVED',
        payload: {
          mode,
          buttonLabel,
          target,
          pageUrl: window.location.href
        }
      });
    } catch {
      // Ignore
    }
  }

  async function processSingleAllowCard(card) {
    if (currentSettings.preferAlways && card.directAlwaysBtn) {
      markCardApproved(card);
      smartClick(card.directAlwaysBtn);
      await reportApproved(
        'always',
        normalizeSpace(card.directAlwaysBtn.textContent),
        card.titleText
      );
      return true;
    }

    if (card.allowBtn) {
      if (currentSettings.preferAlways && card.dropdownTrigger) {
        const preSnap = snapshotVisibleMenuCandidates();
        smartClick(card.dropdownTrigger);
        let alwaysMatch = await waitForAlwaysOption(card.allowBtn, preSnap, 520);

        if (!alwaysMatch && card.dropdownTrigger.isConnected) {
          card.dropdownTrigger.dispatchEvent(
            new KeyboardEvent('keydown', {
              key: 'ArrowDown',
              code: 'ArrowDown',
              bubbles: true,
              cancelable: true
            })
          );
          alwaysMatch = await waitForAlwaysOption(card.allowBtn, preSnap, 240);
        }

        if (alwaysMatch && alwaysMatch.el && isVisible(alwaysMatch.el)) {
          markCardApproved(card);
          smartClick(alwaysMatch.el);
          await reportApproved('always', alwaysMatch.label, card.titleText);
          return true;
        }
      }

      if (card.allowBtn.isConnected && isVisible(card.allowBtn)) {
        markCardApproved(card);
        const label = normalizeSpace(card.allowBtn.textContent) || 'Allow';
        smartClick(card.allowBtn);
        await reportApproved('allow', label, card.titleText);
        return true;
      }
    }
    return false;
  }

  function tryExpandCollapsedCard(card) {
    const now = Date.now();
    if (now - (expandedCardCooldown.get(card.cardEl) || 0) < 2200) return false;
    const attempts = expandedSignatureAttempts.get(card.signature) || 0;
    if (attempts >= 4) return false;

    expandedCardCooldown.set(card.cardEl, now);
    expandedSignatureAttempts.set(card.signature, attempts + 1);

    const clickableWrapper =
      card.titleEl.closest('button, [role="button"], [aria-expanded="false"], summary') ||
      card.cardEl.querySelector('[aria-expanded="false"], button, [role="button"]') ||
      card.titleEl;

    const targetEl =
      card.cardEl.contains(clickableWrapper) &&
      !DENY_REGEX.test(normalizeSpace(clickableWrapper.textContent))
        ? clickableWrapper
        : card.titleEl;

    hud.setStatus(`Expanding: ${extractTargetLabel(card.titleText)}`);
    smartClick(targetEl);
    return true;
  }

  // =========================================================================
  // ENGINE 2: DASHED-BORDER OPTION BOX DETECTOR & AUTO-PROMPTER
  // =========================================================================

  function hasDashedBorderStyle(el) {
    const st = window.getComputedStyle(el);
    if (
      st.borderTopStyle === 'dashed' ||
      st.borderRightStyle === 'dashed' ||
      st.borderBottomStyle === 'dashed' ||
      st.borderLeftStyle === 'dashed' ||
      st.outlineStyle === 'dashed'
    ) {
      return true;
    }

    for (const pseudo of ['::before', '::after']) {
      try {
        const pst = window.getComputedStyle(el, pseudo);
        if (
          pst &&
          pst.content &&
          pst.content !== 'none' &&
          (pst.borderTopStyle === 'dashed' || pst.outlineStyle === 'dashed')
        ) {
          return true;
        }
      } catch {
        // Ignore
      }
    }

    if (el.querySelector(':scope > svg [stroke-dasharray], :scope > svg[stroke-dasharray]')) {
      return true;
    }

    return false;
  }

  function findLatestUnansweredDashedOptions(composerEl) {
    if (!document.body || !composerEl) return null;
    const composerRect = composerEl.getBoundingClientRect();
    const composerContainer = findComposerContainer(composerEl);
    const maxChatRight = Math.min(window.innerWidth, composerRect.right + 120);
    const minChatLeft = Math.max(0, composerRect.left - 120);

    const candidates = document.querySelectorAll('button, [role="button"], div, label, li, a');
    const rawDashed = [];

    for (const el of candidates) {
      if (!isVisible(el)) continue;
      if (composerContainer.contains(el)) continue;
      if (el.closest('aside, nav, header')) continue;

      const r = el.getBoundingClientRect();
      if (r.width < 110 || r.width > 880 || r.height < 24 || r.height > 135) continue;
      if (r.bottom > composerRect.top - 6) continue;
      if (r.left < minChatLeft - 40 || r.right > maxChatRight + 40) continue;

      const txt = normalizeSpace(el.textContent);
      if (!txt || txt.length < 2 || txt.length > 240) continue;
      if (/drop\s+file|kéo\s+thả|upload/i.test(txt) && el.querySelector('input[type="file"]')) {
        continue;
      }

      if (!hasDashedBorderStyle(el)) continue;
      rawDashed.push({ el, text: txt, rect: r });
    }

    if (rawDashed.length === 0) return null;

    const dashedItems = rawDashed.filter(
      (item) => !rawDashed.some((other) => other !== item && other.el.contains(item.el))
    );
    if (dashedItems.length === 0) return null;

    dashedItems.sort((a, b) => b.rect.bottom - a.rect.bottom);
    const lowest = dashedItems[0];

    let bubbleEl = lowest.el.parentElement;
    while (bubbleEl && bubbleEl.parentElement && bubbleEl.parentElement !== document.body) {
      const br = bubbleEl.parentElement.getBoundingClientRect();
      if (br.height > 900 || br.width > composerRect.width + 200) break;
      bubbleEl = bubbleEl.parentElement;
    }

    const groupItems = dashedItems
      .filter(
        (it) =>
          (bubbleEl && bubbleEl.contains(it.el)) ||
          Math.abs(it.rect.top - lowest.rect.top) < 220
      )
      .sort((a, b) => a.rect.top - b.rect.top);

    const groupBottom = Math.max(...groupItems.map((i) => i.rect.bottom));

    for (const node of document.querySelectorAll('p, div, span')) {
      if (!isVisible(node)) continue;
      if (composerContainer.contains(node)) continue;
      if (bubbleEl && bubbleEl.contains(node)) continue;
      if (node.children.length > 2) continue;

      const nr = node.getBoundingClientRect();
      if (nr.left < minChatLeft || nr.right > maxChatRight + 40) continue;
      if (nr.top >= groupBottom + 24 && nr.bottom <= composerRect.top - 14) {
        const nt = normalizeSpace(node.textContent);
        if (
          /^\d+\s+tasks?\s+needs?\s+review$/i.test(nt) ||
          /^review$/i.test(nt) ||
          /^need\s+action$/i.test(nt)
        ) {
          continue;
        }
        if (nt.length >= 2) return null;
      }
    }

    const bubbleContextText = bubbleEl
      ? normalizeSpace(bubbleEl.textContent).slice(0, 260)
      : '';
    const optionLabels = groupItems.map((g) => g.text);
    const signature = `dashed:${simpleHash(`${bubbleContextText}||${optionLabels.join('|')}`)}`;

    return { signature, items: groupItems, optionLabels };
  }

  async function processDashedOptionsIfReady() {
    if (!currentSettings.dashedOptionEnabled) return false;
    const settleMs = Math.max(500, Number(currentSettings.dashedSettleMs) || 1200);
    if (Date.now() - lastChatDomMutationAt < settleMs) return false;

    const composer = findChatComposer();
    if (!composer || isAssistantStreaming(composer)) return false;

    const group = findLatestUnansweredDashedOptions(composer);
    if (!group || handledSignatures.has(group.signature)) return false;

    if (
      currentSettings.pauseOnDestructiveOption &&
      group.optionLabels.some((lbl) => DESTRUCTIVE_OPTION_REGEX.test(lbl)) &&
      currentSettings.dashedOptionMode === 'click_first'
    ) {
      hud.setStatus('Paused: Option contains sensitive action', true);
      return false;
    }

    markSignatureHandled(group.signature);

    if (currentSettings.dashedOptionMode === 'click_first') {
      const first = group.items[0];
      smartClick(first.el);
      hud.setStatus(`✓ Clicked Option: ${first.text.slice(0, 32)}`);
      return true;
    }

    const formattedOptions = group.optionLabels
      .map((t, idx) => `${idx + 1}) ${t}`)
      .join(' | ');
    const promptText = interpolateTemplate(
      currentSettings.dashedOptionPrompt || Shared.DEFAULT_DASHED_PROMPT,
      {
        options: formattedOptions,
        first_option: group.optionLabels[0] || '',
        url: window.location.href
      }
    );

    const res = await sendChatMessage(promptText, {
      reason: 'dashed_option',
      badgeLabel: 'Dashed Option Prompt'
    });

    if (!res.ok) {
      handledSignatures.delete(group.signature);
      return false;
    }
    return true;
  }

  // =========================================================================
  // ENGINE 3: KEYWORD & REGEX CHAT AUTO-RESPONDER
  // =========================================================================

  function findLatestSettledAssistantMessage() {
    if (Date.now() - lastChatDomMutationAt < 950) return null;

    const composer = findChatComposer();
    if (!composer || isAssistantStreaming(composer)) return null;

    const composerRect = composer.getBoundingClientRect();
    const composerContainer = findComposerContainer(composer);
    const minLeft = Math.max(0, composerRect.left - 100);
    const maxRight = Math.min(window.innerWidth, composerRect.right + 100);

    const blocks = Array.from(document.querySelectorAll('article, [role="listitem"], div')).filter(
      (el) => {
        if (!isVisible(el)) return false;
        if (composerContainer.contains(el)) return false;
        if (el.closest('aside, nav, header')) return false;

        const r = el.getBoundingClientRect();
        if (r.bottom > composerRect.top - 10 || r.top < 30) return false;
        if (r.left < minLeft - 40 || r.right > maxRight + 40) return false;
        if (r.width < 120 || r.width > composerRect.width + 140) return false;
        if (r.height < 24 || r.height > 1800) return false;

        const txt = normalizeSpace(el.textContent);
        if (txt.length < 4 || txt.length > 16000) return false;
        if (/^\d+\s+tasks?\s+needs?\s+review\b/i.test(txt) || /^need\s+action$/i.test(txt)) {
          return false;
        }
        return true;
      }
    );

    if (blocks.length === 0) return null;
    blocks.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
    const bottomAnchor = blocks[0];

    let bubble = bottomAnchor;
    let cur = bottomAnchor.parentElement;
    while (cur && cur !== document.body) {
      if (composerContainer.contains(cur)) break;
      const r = cur.getBoundingClientRect();
      if (r.height > 1600 || r.bottom > composerRect.top - 6) break;
      if (r.width > composerRect.width + 90) break;
      bubble = cur;
      cur = cur.parentElement;
    }

    const bRect = bubble.getBoundingClientRect();
    const rawText = (bubble.innerText || bubble.textContent || '').trim();
    const normText = normalizeSpace(rawText);
    if (!normText || isOurRecentlySentText(normText)) return null;

    const leftGap = bRect.left - composerRect.left;
    const rightGap = composerRect.right - bRect.right;
    if (leftGap > 80 && leftGap > rightGap * 2.2 && bRect.width < composerRect.width * 0.72) {
      return null;
    }

    return { el: bubble, rawText, normText, signature: simpleHash(normText) };
  }

  function matchPattern(text, matchMode, pattern, caseSensitive = false) {
    if (!pattern) return null;
    if (matchMode === 'regex') {
      try {
        const re = new RegExp(pattern, caseSensitive ? '' : 'i');
        return text.match(re);
      } catch {
        return null;
      }
    }
    const hay = caseSensitive ? text : text.toLowerCase();
    const needle = caseSensitive ? pattern : pattern.toLowerCase();
    if (matchMode === 'exact') return hay.trim() === needle.trim() ? [text] : null;
    const idx = hay.indexOf(needle);
    return idx >= 0 ? [text.slice(idx, idx + pattern.length)] : null;
  }

  async function processKeywordRules() {
    if (!currentSettings.keywordRulesEnabled || !Array.isArray(keywordRules)) return false;

    const latest = findLatestSettledAssistantMessage();
    if (!latest) return false;

    for (const rule of keywordRules) {
      if (!rule.enabled || !rule.pattern) continue;
      const ruleSig = `kw:${rule.id}:${latest.signature}`;
      if (handledSignatures.has(ruleSig)) continue;

      const lastFired = ruleLastFiredAt.get(rule.id) || 0;
      const cdMs = Math.max(3, Number(rule.cooldownSec) || 15) * 1000;
      if (Date.now() - lastFired < cdMs) continue;

      const m = matchPattern(
        latest.rawText,
        rule.matchMode || 'contains',
        rule.pattern,
        Boolean(rule.caseSensitive)
      );
      if (m) {
        markSignatureHandled(ruleSig);
        ruleLastFiredAt.set(rule.id, Date.now());
        const ctx = {
          match: m[0] || '',
          group1: m[1] || '',
          group2: m[2] || '',
          last_message: latest.normText.slice(0, 400),
          url: window.location.href,
          time: new Date().toLocaleTimeString()
        };
        const reply = interpolateTemplate(rule.replyTemplate || '', ctx);
        if (reply) {
          await sendChatMessage(reply, {
            reason: 'keyword_rule',
            badgeLabel: `Rule: ${rule.name}`
          });
          return true;
        }
      }
    }

    return false;
  }

  // =========================================================================
  // MAIN ORCHESTRATION LOOP
  // =========================================================================

  async function runAutomationCycle() {
    if (isProcessing) {
      pendingRescan = true;
      return { processed: 0, busy: true };
    }

    if (!shouldRunOnThisPage()) {
      hud.render();
      return { processed: 0, active: false };
    }

    if (hasBlockingCaptcha()) {
      hud.setStatus('Paused: Human verification (CAPTCHA) visible', true);
      return { processed: 0, blockedByCaptcha: true };
    }

    isProcessing = true;
    let processedCount = 0;

    try {
      // Priority 1: Permission & Email cards (separately toggled)
      if (
        currentSettings.autoAllowEnabled !== false ||
        currentSettings.autoEmailApprovalEnabled !== false
      ) {
        for (let step = 0; step < 15; step++) {
          if (!shouldRunOnThisPage() || hasBlockingCaptcha()) break;

          const allCards = findPendingAllowCards().filter((c) => {
            const btnTxt = normalizeSpace((c.directAlwaysBtn || c.allowBtn)?.textContent || '');
            const cardTxt = normalizeSpace(c.cardEl?.textContent || '');
            const emailCard = isEmailCard(cardTxt, btnTxt);
            return emailCard
              ? currentSettings.autoEmailApprovalEnabled !== false
              : currentSettings.autoAllowEnabled !== false;
          });
          if (allCards.length === 0) {
            if (tryOpenReviewPanelIfNeeded()) {
              await sleep(Math.max(260, currentSettings.stepDelayMs || 220));
              continue;
            }
            break;
          }

          const readyCard = allCards.find(
            (c) => c.hasOptionsVisible && !isCardInApprovalCooldown(c)
          );
          if (readyCard) {
            hud.setStatus(`Approving (${allCards.length} pending)...`);
            if (await processSingleAllowCard(readyCard)) {
              processedCount++;
              await sleep(Math.max(160, currentSettings.stepDelayMs || 220));
              continue;
            }
          }

          const collapsedCard = allCards.find((c) => !c.hasOptionsVisible);
          if (collapsedCard && tryExpandCollapsedCard(collapsedCard)) {
            await sleep(Math.max(200, currentSettings.stepDelayMs || 220));
            continue;
          }
          break;
        }
      }

      // Priority 2: Dashed-border option boxes
      if (processedCount === 0) {
        if (await processDashedOptionsIfReady()) processedCount++;
      }

      // Priority 3: Keyword & Regex auto-replies
      if (processedCount === 0) {
        if (await processKeywordRules()) processedCount++;
      }

      if (processedCount === 0) {
        hud.setIdleWatching();
      }
    } finally {
      isProcessing = false;
      if (pendingRescan) {
        pendingRescan = false;
        scheduleScan(180);
      }
    }

    return { processed: processedCount, active: true };
  }

  function scheduleScan(delayMs = 120) {
    if (scanTimer) clearTimeout(scanTimer);
    scanTimer = setTimeout(() => {
      scanTimer = null;
      runAutomationCycle();
    }, delayMs);
  }

  // =========================================================================
  // SHADOW-DOM FLOATING HUD (Draggable • Collapsible • Toggleable)
  // =========================================================================

  const hud = (() => {
    let host = null;
    let pillEl = null;
    let gripEl = null;
    let dotEl = null;
    let textEl = null;
    let badgesEl = null;
    let countEl = null;
    let toggleBtn = null;
    let collapseBtn = null;
    let closeBtn = null;
    let resizeBound = false;
    let isDragging = false;
    let lastStatus = 'Watching Allow • Option • Keywords';
    let isWarning = false;

    function activeEnginesSummary() {
      const tags = [];
      if (currentSettings.autoAllowEnabled !== false) tags.push('Allow');
      if (currentSettings.dashedOptionEnabled) tags.push('Opt');
      if (currentSettings.keywordRulesEnabled) tags.push('KW');
      return tags.join('·') || 'Idle';
    }

    function clampHudCoords(x, y) {
      const rect = pillEl ? pillEl.getBoundingClientRect() : null;
      const w = rect && rect.width > 10 ? rect.width : (currentSettings.hudCollapsed ? 86 : 320);
      const h = rect && rect.height > 10 ? rect.height : 32;
      const maxX = Math.max(8, window.innerWidth - w - 8);
      const maxY = Math.max(8, window.innerHeight - h - 8);
      return {
        x: Math.round(Math.min(Math.max(8, x), maxX)),
        y: Math.round(Math.min(Math.max(8, y), maxY))
      };
    }

    function applyHostPosition() {
      if (!host) return;
      const pos = currentSettings.hudPosition;
      if (pos && typeof pos.x === 'number' && typeof pos.y === 'number') {
        const clamped = clampHudCoords(pos.x, pos.y);
        host.style.left = `${clamped.x}px`;
        host.style.top = `${clamped.y}px`;
        host.style.right = 'auto';
        host.style.bottom = 'auto';
      } else {
        host.style.left = '';
        host.style.top = '';
        host.style.right = '';
        host.style.bottom = '';
      }
    }

    async function saveHudPatch(patch) {
      currentSettings = { ...currentSettings, ...patch };
      await chrome.storage.local.set({ settings: currentSettings });
      render();
    }

    function ensureMounted() {
      if (host && host.isConnected) return;
      if (!document.body) return;

      host = document.createElement('div');
      host.setAttribute('data-agent-autopilot-hud', 'true');
      const shadow = host.attachShadow({ mode: 'open' });

      const style = document.createElement('style');
      style.textContent = `
        :host {
          all: initial;
          position: fixed;
          top: 12px;
          right: 16px;
          left: auto;
          bottom: auto;
          z-index: 2147483646;
          font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
          pointer-events: none;
        }
        .pill {
          pointer-events: auto;
          display: inline-flex;
          align-items: center;
          gap: 7px;
          padding: 5px 10px;
          border-radius: 999px;
          background: rgba(15, 23, 42, 0.90);
          color: #f8fafc;
          font-size: 12px;
          line-height: 1.25;
          box-shadow: 0 6px 22px rgba(0, 0, 0, 0.30);
          border: 1px solid rgba(148, 163, 184, 0.32);
          backdrop-filter: blur(10px);
          max-width: 460px;
          user-select: none;
          touch-action: none;
          cursor: grab;
          transition: opacity 0.16s ease, box-shadow 0.16s ease;
        }
        .pill.dragging {
          cursor: grabbing;
          box-shadow: 0 10px 28px rgba(37, 99, 235, 0.40);
          border-color: rgba(56, 189, 248, 0.65);
        }
        .pill.off { opacity: 0.72; }
        .pill.collapsed {
          padding: 5px 9px;
          gap: 6px;
        }
        .grip {
          color: rgba(148, 163, 184, 0.78);
          font-size: 11px;
          letter-spacing: -1px;
          line-height: 1;
          padding: 0 2px;
          flex-shrink: 0;
        }
        .dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: #22c55e;
          flex-shrink: 0;
          box-shadow: 0 0 0 2px rgba(34, 197, 94, 0.25);
        }
        .dot.off { background: #94a3b8; box-shadow: none; }
        .dot.warn { background: #f59e0b; }
        .modes {
          font-size: 10px;
          font-weight: 700;
          color: #93c5fd;
          background: rgba(37, 99, 235, 0.25);
          padding: 1px 6px;
          border-radius: 999px;
          flex-shrink: 0;
        }
        .txt {
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          max-width: 240px;
        }
        .compact-count {
          display: none;
          font-size: 11px;
          font-weight: 700;
          color: #e2e8f0;
        }
        .pill.collapsed .modes,
        .pill.collapsed .txt,
        .pill.collapsed .btn-pause,
        .pill.collapsed .btn-close {
          display: none;
        }
        .pill.collapsed .compact-count {
          display: inline-block;
        }
        .btn {
          appearance: none;
          border: 1px solid rgba(255, 255, 255, 0.22);
          background: rgba(255, 255, 255, 0.1);
          color: #f8fafc;
          border-radius: 999px;
          padding: 2px 8px;
          font-size: 11px;
          font-weight: 600;
          cursor: pointer;
          flex-shrink: 0;
          line-height: 1.3;
        }
        .btn:hover { background: rgba(255, 255, 255, 0.24); }
        .icon-btn {
          padding: 1px 6px;
          font-size: 12px;
          font-weight: 700;
          min-width: 21px;
          text-align: center;
        }
        .btn-close:hover {
          background: rgba(239, 68, 68, 0.35);
          border-color: rgba(248, 113, 113, 0.55);
        }
      `;

      pillEl = document.createElement('div');
      pillEl.className = 'pill';

      gripEl = document.createElement('span');
      gripEl.className = 'grip';
      gripEl.textContent = '⋮⋮';
      gripEl.title = 'Drag to move (double-click to reset position)';

      dotEl = document.createElement('span');
      dotEl.className = 'dot';

      badgesEl = document.createElement('span');
      badgesEl.className = 'modes';

      countEl = document.createElement('span');
      countEl.className = 'compact-count';

      textEl = document.createElement('span');
      textEl.className = 'txt';

      toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'btn btn-pause';
      toggleBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const nextEnabled = !currentSettings.enabled;
        await saveHudPatch({ enabled: nextEnabled });
        if (nextEnabled) scheduleScan(50);
      });

      collapseBtn = document.createElement('button');
      collapseBtn.type = 'button';
      collapseBtn.className = 'btn icon-btn';
      collapseBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await saveHudPatch({ hudCollapsed: !currentSettings.hudCollapsed });
      });

      closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'btn icon-btn btn-close';
      closeBtn.textContent = '×';
      closeBtn.title = 'Hide floating bar (re-enable in extension popup)';
      closeBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await saveHudPatch({ showFloatingHud: false });
      });

      gripEl.addEventListener('dblclick', async (e) => {
        e.stopPropagation();
        await saveHudPatch({ hudPosition: null });
      });

      // Smooth pointer-based dragging with click-to-expand fallback when collapsed
      let dragState = null;
      pillEl.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        if (e.target instanceof Element && e.target.closest('button')) return;
        const rect = pillEl.getBoundingClientRect();
        dragState = {
          pointerId: e.pointerId,
          startClientX: e.clientX,
          startClientY: e.clientY,
          originX: rect.left,
          originY: rect.top,
          moved: false
        };
        try {
          pillEl.setPointerCapture(e.pointerId);
        } catch {
          // Ignore capture errors
        }
      });

      pillEl.addEventListener('pointermove', (e) => {
        if (!dragState || e.pointerId !== dragState.pointerId) return;
        const dx = e.clientX - dragState.startClientX;
        const dy = e.clientY - dragState.startClientY;
        if (!dragState.moved && Math.hypot(dx, dy) > 4) {
          dragState.moved = true;
          isDragging = true;
          pillEl.classList.add('dragging');
        }
        if (!dragState.moved || !host) return;
        const clamped = clampHudCoords(dragState.originX + dx, dragState.originY + dy);
        dragState.lastX = clamped.x;
        dragState.lastY = clamped.y;
        host.style.left = `${clamped.x}px`;
        host.style.top = `${clamped.y}px`;
        host.style.right = 'auto';
        host.style.bottom = 'auto';
      });

      const finishDrag = async (e) => {
        if (!dragState || e.pointerId !== dragState.pointerId) return;
        const state = dragState;
        dragState = null;
        isDragging = false;
        pillEl.classList.remove('dragging');
        try {
          if (pillEl.hasPointerCapture(e.pointerId)) {
            pillEl.releasePointerCapture(e.pointerId);
          }
        } catch {
          // Ignore release errors
        }
        if (state.moved && typeof state.lastX === 'number' && typeof state.lastY === 'number') {
          await saveHudPatch({ hudPosition: { x: state.lastX, y: state.lastY } });
        } else if (!state.moved && currentSettings.hudCollapsed) {
          await saveHudPatch({ hudCollapsed: false });
        }
      };

      pillEl.addEventListener('pointerup', finishDrag);
      pillEl.addEventListener('pointercancel', finishDrag);

      pillEl.append(gripEl, dotEl, badgesEl, countEl, textEl, toggleBtn, collapseBtn, closeBtn);
      shadow.append(style, pillEl);
      document.body.appendChild(host);

      if (!resizeBound) {
        resizeBound = true;
        window.addEventListener('resize', () => {
          if (!isDragging) applyHostPosition();
        });
      }
    }

    function render() {
      if (!currentSettings.showFloatingHud) {
        if (host && host.isConnected) host.remove();
        return;
      }

      const activeForUrl = shouldRunOnThisPage();
      if (!activeForUrl && currentSettings.scopeMode === 'listed_only') {
        if (host && host.isConnected) host.remove();
        return;
      }

      ensureMounted();
      if (!host || !pillEl || !textEl || !dotEl || !toggleBtn || !badgesEl || !collapseBtn || !countEl) return;

      const collapsed = Boolean(currentSettings.hudCollapsed);
      const classes = ['pill'];
      if (!currentSettings.enabled) classes.push('off');
      if (collapsed) classes.push('collapsed');
      pillEl.className = classes.join(' ');

      badgesEl.textContent = activeEnginesSummary();
      countEl.textContent = totalSessionApproved > 0 ? String(totalSessionApproved) : 'AP';
      collapseBtn.textContent = collapsed ? '⤢' : '−';
      collapseBtn.title = collapsed ? 'Expand status bar' : 'Collapse to compact badge';

      if (!currentSettings.enabled) {
        dotEl.className = 'dot off';
        textEl.textContent = 'Autopilot: Paused';
        toggleBtn.textContent = 'Resume';
      } else {
        dotEl.className = isWarning ? 'dot warn' : 'dot';
        textEl.textContent = lastStatus;
        toggleBtn.textContent = 'Pause';
      }

      if (!isDragging) {
        applyHostPosition();
      }
    }

    return {
      render,
      setStatus(msg, warn = false) {
        lastStatus = msg;
        isWarning = warn;
        render();
      },
      setIdleWatching() {
        if (!isWarning && !lastStatus.startsWith('✓')) {
          lastStatus = 'Watching Allow • Option • Keywords';
        }
        render();
      },
      notifyApproved(mode, target, count) {
        const tag = mode === 'always' ? 'Always' : 'Allow';
        lastStatus = `✓ ${tag} (${count}): ${target}`;
        isWarning = false;
        render();
      }
    };
  })();

  function collectTabStatus() {
    const cards = findPendingAllowCards();
    const composer = findChatComposer();
    const dashed = composer ? findLatestUnansweredDashedOptions(composer) : null;

    return {
      url: window.location.href,
      title: document.title || 'Agent Tab',
      activeOnThisPage: shouldRunOnThisPage(),
      pendingAllowCards: cards.length,
      unansweredDashedOptions: dashed ? dashed.optionLabels : [],
      sessionApproved: totalSessionApproved,
      sessionPrompts: totalSessionPrompts,
      hasComposer: Boolean(composer)
    };
  }

  async function loadAllConfig() {
    const stored = await chrome.storage.local.get(['settings', 'keywordRules']);
    currentSettings = { ...DEFAULT_SETTINGS, ...(stored.settings || {}) };
    keywordRules = Array.isArray(stored.keywordRules)
      ? stored.keywordRules
      : Shared.DEFAULT_KEYWORD_RULES || [];
  }

  async function init() {
    await loadAllConfig();
    hud.render();

    const observer = new MutationObserver((mutations) => {
      let sawExternalMutation = false;
      for (const m of mutations) {
        if (m.target instanceof Element && m.target.closest('[data-agent-autopilot-hud]')) {
          continue;
        }
        if (m.addedNodes.length > 0 || m.type === 'characterData') {
          lastChatDomMutationAt = Date.now();
          sawExternalMutation = true;
        } else if (m.type === 'attributes') {
          sawExternalMutation = true;
        }
      }
      if (sawExternalMutation && currentSettings.enabled) {
        scheduleScan(100);
      }
    });

    if (document.body) {
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['aria-expanded', 'data-state', 'class', 'hidden']
      });
    }

    setInterval(() => {
      if (currentSettings.enabled) scheduleScan(25);
    }, 1500);

    scheduleScan(90);
  }

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    if (changes.settings) {
      currentSettings = { ...DEFAULT_SETTINGS, ...(changes.settings.newValue || {}) };
      hud.render();
      if (currentSettings.enabled) scheduleScan(60);
    }
    if (changes.keywordRules) {
      keywordRules = Array.isArray(changes.keywordRules.newValue)
        ? changes.keywordRules.newValue
        : [];
    }
  });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    (async () => {
      switch (message?.type) {
        case 'AGENT_RUN_NOW':
        case 'AGENT_HEARTBEAT': {
          const res = await runAutomationCycle();
          sendResponse({ ok: true, ...res, status: collectTabStatus() });
          break;
        }

        case 'AGENT_GET_TAB_STATUS': {
          sendResponse({ ok: true, status: collectTabStatus() });
          break;
        }

        case 'AGENT_SEND_CHAT_MESSAGE': {
          const res = await sendChatMessage(message.text || '', {
            reason: message.reason || 'quick_send',
            badgeLabel: message.badgeLabel || 'Quick Prompt',
            bypassRateLimit: Boolean(message.bypassRateLimit),
            overwriteExisting: Boolean(message.overwriteExisting)
          });
          sendResponse(res);
          break;
        }

        default:
          sendResponse({ ok: false });
      }
    })();
    return true;
  });

  window.__AGENT_AUTOPILOT_V1__ = {
    triggerScan: () => scheduleScan(30),
    status: collectTabStatus,
    sendChat: sendChatMessage
  };

  init();
})();
