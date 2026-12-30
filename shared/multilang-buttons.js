(() => {
  const root = typeof globalThis !== 'undefined' ? globalThis : window;
  root.AgentShared = root.AgentShared || {};

  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();

  // 10-language UI button dictionary (en, vi, ru, fr, zh-CN, es, de, pt, ja, ko)
  const ALWAYS_PHRASES = [
    'always allow', 'always allow for this site', 'always allow this site',
    'luôn cho phép', 'luôn cho phép trang này', 'luôn cho phép trên trang này',
    'всегда разрешать', 'всегда разрешать для этого сайта',
    'toujours autoriser', 'toujours autoriser pour ce site',
    '始终允许', '始终允许此网站', '总是允许',
    'permitir siempre', 'permitir siempre en este sitio',
    'immer zulassen', 'für diese website immer zulassen',
    'permitir sempre', 'permitir sempre neste site',
    '常に許可', 'このサイトでは常に許可',
    '항상 허용', '이 사이트에서는 항상 허용',
    'always approve', 'luôn phê duyệt', 'всегда одобрять', 'toujours approuver',
    '始终批准', 'aprobar siempre', 'immer genehmigen', 'aprovar sempre',
    '常に承認', '항상 승인',
    'always send', 'luôn gửi', 'всегда отправлять', 'toujours envoyer',
    '始终发送', 'enviar siempre', 'immer senden', 'enviar sempre',
    '常に送信', '항상 보내기',
    'always receive', 'luôn nhận', 'всегда получать', 'toujours recevoir',
    '始终接收', 'recibir siempre', 'immer empfangen', 'receber sempre',
    '常に受信', '항상 받기',
    'always permit', 'always trust'
  ];

  const ALLOW_PRIMARY_EXACT = new Set([
    'allow once', 'cho phép một lần', 'разрешить один раз', 'autoriser une fois',
    '仅允许一次', 'permitir una vez', 'einmal zulassen', 'permitir uma vez',
    '一度だけ許可', '한 번만 허용',
    'allow', 'cho phép', 'разрешить', 'autoriser', '允许', 'permitir',
    'zulassen', '許可', '허용',
    'approve', 'phê duyệt', 'одобрить', 'approuver', '批准', 'aprobar',
    'genehmigen', 'aprovar', '承認', '승인',
    'accept', 'chấp nhận', 'принять', 'accepter', '接受', 'aceptar',
    'akzeptieren', 'aceitar', '同意する', '수락',
    'send', 'send email', 'send now', 'gửi', 'отправить', 'envoyer',
    '发送', 'enviar', 'senden', '送信', '보내기',
    'confirm', 'xác nhận', 'подтвердить', 'confirmer', '确认', 'confirmar',
    'bestätigen', '確認', '확인',
    'save', 'lưu', 'lưu thay đổi', 'сохранить', 'enregistrer', '保存',
    'guardar', 'speichern', 'salvar', '저장',
    'continue', 'tiếp tục', 'продолжить', 'continuer', '继续', 'continuar',
    'weiter', '続ける', '계속',
    'submit', 'nộp', 'soumettre', '提交', 'absenden', '提出', '제출',
    'yes', 'có', 'đồng ý', 'да', 'oui', '是', 'sí', 'ja', 'sim', 'はい', '예',
    'ok', 'ок', '确定',
    'receive', 'nhận', 'получить', 'recevoir', '接收', 'recibir',
    'empfangen', 'receber', '受信', '받기',
    'run', 'publish', 'post', 'perform'
  ]);

  const DENY_NEGATIVE_EXACT = new Set([
    'deny', 'từ chối', 'запретить', 'refuser', '拒绝', 'denegar',
    'ablehnen', 'negar', '拒否', '거부',
    'reject', 'bác bỏ', 'отклонить', 'rejeter', '驳回', 'rechazar',
    'rejeitar', '却下', '거절',
    'cancel', 'hủy', 'huỷ', 'отмена', 'annuler', '取消', 'cancelar',
    'abbrechen', 'キャンセル', '취소',
    'never allow', 'không bao giờ cho phép', 'никогда не разрешать',
    'ne jamais autoriser', '永不允许', 'no permitir nunca', 'nie zulassen',
    'nunca permitir', '許可しない', '허용 안 함',
    'ask every time', 'hỏi mỗi lần', 'спрашивать каждый раз',
    'demander à chaque fois', '每次询问', 'preguntar siempre',
    'jedes mal fragen', 'perguntar sempre', '毎回確認', '매번 묻기',
    'no', 'không', 'нет', 'non', '否', 'nein', 'não', 'いいえ', '아니요',
    'decline', 'dismiss', 'block', 'never',
    "don't send", "don't allow", "don't run", "don't save", "don't publish",
    'don’t send', 'don’t allow', 'don’t run', 'don’t save',
    'do not allow', 'do not send', 'do not run', 'do not save'
  ]);

  const DESTRUCTIVE_KEYWORDS = [
    'delete', 'xóa', 'xoá', 'xóa vĩnh viễn', 'delete permanently',
    'удалить', 'supprimer', '删除', 'eliminar', 'löschen', 'excluir', '削除', '삭제',
    'pay', 'thanh toán', 'оплатить', 'payer', '支付', 'pagar',
    'bezahlen', '支払う', '결제',
    'buy', 'mua', 'купить', 'acheter', '购买', 'comprar',
    'kaufen', '購入', '구매',
    'disconnect', 'ngắt kết nối', 'отключить', 'déconnecter', '断开连接',
    'desconectar', 'trennen', '切断', '연결 해제',
    'drop database', 'drop table', 'charge my card'
  ];

  const PAST_HISTORY_PATTERNS = [
    /covers\s+only|always\s+allowed|\bsite\s+always\s+allowed\b/i,
    /luôn\s+được\s+cho\s+phép|chỉ\s+áp\s+dụng\s+cho/i,
    /\b(?:just\s+now|\d+[smhd]\s+ago)\b/i
  ];

  function isPastHistoryText(txt) {
    const s = String(txt || '');
    return PAST_HISTORY_PATTERNS.some((re) => re.test(s));
  }

  function isDirectAlwaysText(txt) {
    const t = norm(txt);
    if (!t || t.length > 56 || isPastHistoryText(t) || /^["'“”]/.test(t)) return false;
    return ALWAYS_PHRASES.some((p) => t === p || t.startsWith(`${p} `));
  }

  function isMenuAlwaysText(txt) {
    const t = norm(txt);
    if (!t || t.length < 4 || t.length > 96 || isPastHistoryText(t) || /^["'“”]/.test(t)) return false;
    return ALWAYS_PHRASES.some((p) => t.includes(p));
  }

  function isAllowPrimaryText(txt) {
    const t = norm(txt);
    if (!t || t.length > 48) return false;
    if (ALLOW_PRIMARY_EXACT.has(t)) return true;
    return /^(allow(?:\s+once)?|approve|accept|send(?:\s+email|\s+now)?|confirm|save|continue)\b/i.test(t);
  }

  function isDenyButtonText(txt) {
    const t = norm(txt);
    if (!t || t.length > 56) return false;
    if (DENY_NEGATIVE_EXACT.has(t)) return true;
    return /^(deny|reject|block|cancel|never|decline|dismiss|don['’]?t\s+(?:allow|send|run|save)|do\s+not\s+(?:allow|send|run|save))\b/i.test(t);
  }

  function isDestructiveButtonText(txt) {
    const t = norm(txt);
    if (!t) return false;
    return DESTRUCTIVE_KEYWORDS.some((kw) => t === kw || t.includes(kw));
  }

  function parseRgbColor(str) {
    const m = String(str || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/i);
    if (!m) return null;
    const a = m[4] !== undefined ? parseFloat(m[4]) : 1;
    return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a };
  }

  function isVibrantOrDarkFill(bgStr) {
    const c = parseRgbColor(bgStr);
    if (!c || c.a < 0.15) return false;
    const maxC = Math.max(c.r, c.g, c.b);
    const minC = Math.min(c.r, c.g, c.b);
    const sat = maxC - minC;
    const lum = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
    return sat >= 28 || lum <= 95;
  }

  function findMorphologicalSplitPair(cardEl, isVisibleFn) {
    if (!cardEl) return null;
    const cardRect = cardEl.getBoundingClientRect();
    if (cardRect.width > 700 || cardRect.height > 560 || cardRect.height < 60) return null;

    const btns = Array.from(
      cardEl.querySelectorAll('button, [role="button"], a[role="button"]')
    ).filter((el) => {
      if (!isVisibleFn(el) || el.disabled) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 38 && r.width <= 300 && r.height >= 24 && r.height <= 60;
    });

    const leafBtns = btns.filter((b) => !btns.some((o) => o !== b && b.contains(o)));
    if (leafBtns.length < 2) return null;

    const bottomThreshold = cardRect.top + cardRect.height * 0.45;
    const bottomBtns = leafBtns
      .filter((b) => b.getBoundingClientRect().top >= bottomThreshold)
      .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);

    if (bottomBtns.length < 2) return null;

    for (let i = 0; i < bottomBtns.length - 1; i++) {
      const left = bottomBtns[i];
      const lRect = left.getBoundingClientRect();
      const lTxt = (left.textContent || '').replace(/\s+/g, ' ').trim();
      if (!lTxt || lTxt.length > 48) continue;
      if (isDenyButtonText(lTxt) || isDestructiveButtonText(lTxt)) continue;

      const lBg = window.getComputedStyle(left).backgroundColor;
      const lPrimaryLook = isVibrantOrDarkFill(lBg) || isAllowPrimaryText(lTxt) || isDirectAlwaysText(lTxt);
      if (!lPrimaryLook) continue;

      for (let j = i + 1; j < bottomBtns.length; j++) {
        const right = bottomBtns[j];
        const rRect = right.getBoundingClientRect();
        const rTxt = (right.textContent || '').replace(/\s+/g, ' ').trim();
        if (!rTxt || rTxt.length > 48) continue;
        if (Math.abs((lRect.top + lRect.height / 2) - (rRect.top + rRect.height / 2)) > 20) continue;
        if (rRect.left < lRect.right - 2) continue;

        const rBg = window.getComputedStyle(right).backgroundColor;
        const rSecondaryLook = isDenyButtonText(rTxt) || !isVibrantOrDarkFill(rBg);
        if (rSecondaryLook && !isDestructiveButtonText(rTxt)) {
          return { allowBtn: left, denyBtn: right };
        }
      }
    }
    return null;
  }

  const EMAIL_SEND_LABELS = new Set([
    'send', 'send email', 'send now', 'always send',
    'gửi', 'luôn gửi',
    'отправить', 'всегда отправлять',
    'envoyer', 'toujours envoyer',
    '发送', '始终发送',
    'enviar', 'enviar siempre', 'enviar sempre',
    'senden', 'immer senden',
    '送信', '常に送信',
    '보내기', '항상 보내기'
  ]);

  function isEmailApprovalCard(cardText, primaryBtnText = '') {
    const btn = norm(primaryBtnText);
    if (btn && EMAIL_SEND_LABELS.has(btn)) return true;
    const txt = norm(cardText);
    if (!txt) return false;
    return (
      /\b(send\s+this\s+email|editing\s+email|review\s+email|compose\s+email|in\s+gmail|don['’]?t\s+send)\b/i.test(txt) ||
      /\b(gửi\s+e?mail|soạn\s+e?mail|duyệt\s+gửi\s+mail)\b/i.test(txt) ||
      (/(?:^|\s)to:\s*[^\s@]+@[^\s@]+/i.test(txt) && /\b(send|gửi|送信|发送|envoyer|enviar|отправить|senden|보내기)\b/i.test(txt))
    );
  }

  root.AgentShared.MultiLang = {
    isDirectAlwaysText,
    isMenuAlwaysText,
    isAllowPrimaryText,
    isDenyButtonText,
    isDestructiveButtonText,
    isPastHistoryText,
    isEmailApprovalCard,
    findMorphologicalSplitPair
  };
})();
