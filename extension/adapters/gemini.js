// webai-claw adapter: gemini.google.com
// DOM signatures probed on the live site 2026-12-13 (zh-CN UI):
// - composer is a rich-text <div contenteditable="true" role="textbox">
//   with an aria-label meaning "enter a prompt for Gemini";
// - send button aria-label is the localized "Send";
// - the "+" button ("Upload and tools") opens a menu whose file item
//   would trigger the OS file picker, so uploadFile never clicks it;
//   document file inputs (accept lists .txt/.md/...) are already in
//   the DOM, hidden, alongside an image/video-only input.
(function () {
  'use strict';
  var reg = (window.__webaiClawAdapters = window.__webaiClawAdapters || {});

  function isVisible(el) {
    if (!el) return false;
    try {
      if (el.getClientRects) return el.getClientRects().length > 0;
      return el.offsetParent !== null;
    } catch (e) {
      return false;
    }
  }

  function isDisabled(el) {
    if (!el) return true;
    if (el.disabled) return true;
    return (el.getAttribute('aria-disabled') || '').toLowerCase() === 'true';
  }

  // Exact accept-token match (same rule as the deepseek adapter):
  // substring matching would let ".c" match ".cpp".
  function acceptAllows(input, name, mime) {
    var accept = (input.getAttribute('accept') || '').trim();
    if (!accept) return true;
    var m = /\.([a-z0-9]+)$/i.exec(name || '');
    var ext = m ? m[1].toLowerCase() : '';
    var parts = accept.split(',');
    for (var i = 0; i < parts.length; i++) {
      var tok = parts[i].trim().toLowerCase();
      if (!tok) continue;
      if (tok === '*' || tok === '*/*') return true;
      if (tok.charAt(0) === '.') {
        if (ext && tok === '.' + ext) return true;
      } else if (tok.indexOf('/') !== -1) {
        var mt = (mime || '').toLowerCase();
        if (tok.slice(-2) === '/*' && mt.indexOf(tok.slice(0, -1)) === 0) return true;
        if (mt && tok === mt) return true;
      } else if (ext && tok === ext) {
        return true;
      }
    }
    return false;
  }

  function getComposer() {
    var sels = [
      '[contenteditable="true"][role="textbox"]',
      '[role="textbox"][aria-label*="Gemini"]',
      '[role="textbox"][aria-label*="prompt" i]',
      '[contenteditable="true"]'
    ];
    for (var i = 0; i < sels.length; i++) {
      var nodes = document.querySelectorAll(sels[i]);
      for (var j = nodes.length - 1; j >= 0; j--) {
        if (isVisible(nodes[j])) return nodes[j];
      }
    }
    return null;
  }

  function composerText(el) {
    if (!el) return '';
    return el.innerText || el.textContent || '';
  }

  // Pick a document/code file input that accepts this file. The page
  // also carries an image/video-only input; acceptAllows already
  // rejects it for document types, and the explicit media check keeps
  // an image attach from landing in the document input by accident.
  function pickFileInput(name, mime) {
    var inputs = document.querySelectorAll('input[type=file]');
    var fallback = null;
    for (var i = 0; i < inputs.length; i++) {
      var acc = (inputs[i].getAttribute('accept') || '').toLowerCase();
      var mediaOnly = acc.indexOf('image/') !== -1 && acc.indexOf('.txt') === -1;
      if (!acceptAllows(inputs[i], name, mime)) continue;
      if (!mediaOnly) return inputs[i];
      if (!fallback) fallback = inputs[i];
    }
    return fallback;
  }

  function injectInto(input, file) {
    var blob, f;
    try {
      blob = new Blob([file.bytes], { type: file.mime || 'application/octet-stream' });
      f = new File([blob], file.name, { type: file.mime || 'application/octet-stream' });
    } catch (e) {
      return { ok: false, why: 'failed to construct File: ' + e.message };
    }
    var dt = new DataTransfer();
    dt.items.add(f);
    try {
      input.files = dt.files;
    } catch (e) {
      return { ok: false, why: 'failed to write input.files: ' + e.message };
    }
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true };
  }

  reg['gemini.google.com'] = {
    name: 'gemini',
    ai: 'gemini',

    // Only block-level code. Do NOT scan inline <code>: a JSON fragment
    // in prose must never be mistaken for a command block. Keep only
    // innermost elements so one block is not double-counted.
    findBlocks: function () {
      var els = Array.prototype.slice.call(
        document.querySelectorAll('pre code, pre')
      );
      return els.filter(function (el) {
        return !els.some(function (other) {
          return other !== el && el.contains(other);
        });
      });
    },

    // Conversation key = origin + pathname, no query/hash/trailing slash.
    sessionKey: function () {
      var p = location.pathname.replace(/\/+$/, '');
      return location.origin + p;
    },

    // A provisional session has no real chat id yet: the bare origin or
    // /app. The first message turns it into /app/<id>; the core adopts
    // the real session for the same binding instead of disconnecting.
    isProvisionalSession: function (value) {
      try {
        var u = new URL(value);
        if (u.hostname !== 'gemini.google.com') return false;
        var p = u.pathname.replace(/\/+$/, '');
        return p === '' || p === '/app';
      } catch (e) {
        return false;
      }
    },

    uploadFile: function (file) {
      // file: {name, mime, bytes(Uint8Array)}
      var existing = pickFileInput(file.name, file.mime);
      if (existing) return injectInto(existing, file);
      // No usable input yet: open the "+" menu so the page mounts one,
      // then inject. Never click the menu's file item itself -- that
      // opens the OS file picker.
      // Localized DOM labels are Unicode escapes: site selectors, not
      // user-facing copy. (zh: "Upload and tools")
      var sels = [
        'button[aria-label*="\u4e0a\u4f20\u548c\u5de5\u5177"]',
        'button[aria-label*="Upload and tools" i]',
        'button[aria-label*="Upload" i]'
      ];
      var opened = false;
      for (var i = 0; i < sels.length && !opened; i++) {
        var btns = document.querySelectorAll(sels[i]);
        for (var j = btns.length - 1; j >= 0; j--) {
          if (isVisible(btns[j]) && !isDisabled(btns[j])) {
            btns[j].click();
            opened = true;
            break;
          }
        }
      }
      if (!opened) {
        return { ok: false, why: 'page has no usable input[type=file] and no upload button' };
      }
      return new Promise(function (resolve) {
        var deadline = Date.now() + 2500;
        (function poll() {
          var inp = pickFileInput(file.name, file.mime);
          if (inp) { resolve(injectInto(inp, file)); return; }
          if (Date.now() >= deadline) {
            resolve({ ok: false, why: 'Gemini file input did not appear after opening upload menu' });
            return;
          }
          setTimeout(poll, 100);
        })();
      });
    },

    fillResult: function (text) {
      var el = getComposer();
      if (!el) return false;
      var cur = composerText(el);
      var prefix = cur.trim() && !/\n\s*$/.test(cur) ? '\n' : '';
      el.focus();
      // Caret to end, then insert ONLY the new text. Inserting the
      // joined old+new string at the caret would duplicate the old
      // content (bug in the first draft of this adapter).
      try {
        var sel = window.getSelection();
        var range = document.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
      } catch (e) {}
      var ok = false;
      try { ok = document.execCommand('insertText', false, prefix + text); } catch (e) { ok = false; }
      if (!ok || composerText(el).indexOf(text.slice(0, 32)) === -1) {
        el.textContent = cur.replace(/\s+$/, '') + (cur.trim() ? '\n' : '') + text;
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
      return true;
    },

    // Localized DOM labels are Unicode escapes: site selectors, not
    // user-facing copy. (zh: "Stop generating" / "Stop")
    isStopButton: function (el) {
      if (!el) return false;
      var label = (el.getAttribute && el.getAttribute('aria-label')) || '';
      return /stop generating|stop response|\u505c\u6b62\u751f\u6210|\u505c\u6b62\u56de\u7b54/i.test(label);
    },

    isGenerating: function () {
      var btns = document.querySelectorAll('button, [role="button"]');
      for (var i = 0; i < btns.length; i++) {
        if (isVisible(btns[i]) && this.isStopButton(btns[i])) return true;
      }
      return false;
    },

    // Conservative: only a visible element explicitly labelled as
    // uploading counts. A false negative just lets sendWithRetry try
    // the send button, which stays disabled while an upload runs.
    isUploading: function () {
      var els = document.querySelectorAll('[aria-label]');
      for (var i = 0; i < els.length; i++) {
        var label = els[i].getAttribute('aria-label') || '';
        if (isVisible(els[i]) &&
            /uploading|\u4e0a\u4f20\u4e2d/i.test(label)) return true;
      }
      return false;
    },

    isInputEmpty: function () {
      var el = getComposer();
      if (!el) return true;
      return !composerText(el).trim();
    },

    clickSend: function () {
      // Localized DOM labels are Unicode escapes: site selectors, not
      // user-facing copy. (zh: "Send")
      var sels = [
        'button[aria-label="\u53d1\u9001"]',
        'button[aria-label="Send" i]',
        'button[aria-label^="\u53d1\u9001"]',
        'button[aria-label^="Send" i]'
      ];
      for (var i = 0; i < sels.length; i++) {
        var btns = document.querySelectorAll(sels[i]);
        for (var j = btns.length - 1; j >= 0; j--) {
          var b = btns[j];
          if (!b || !isVisible(b)) continue;
          // A visible but disabled send control (upload in flight,
          // empty composer) means "retry later", never success.
          if (isDisabled(b)) return false;
          b.click();
          return true;
        }
      }
      return false;
    }
  };
})();
