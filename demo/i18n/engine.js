/* Language switch for hashes.space. The page is written in English; every visible text, tooltip and label is looked
   up in the visitor's dictionary (HS_I18N[code], English text -> translation) and swapped in place. Text that has no
   entry stays English. Names of products, pools, protocols and units are never translated. The pick is remembered
   in the visitor's browser; on a first visit the browser's own language is used when a translation exists. */
(() => {
  const LANGS = [['en', 'English', 'English'], ['es', 'Español', 'Spanish'], ['fr', 'Français', 'French'], ['de', 'Deutsch', 'German'], ['pt', 'Português', 'Portuguese'], ['it', 'Italiano', 'Italian'], ['nl', 'Nederlands', 'Dutch'], ['sv', 'Svenska', 'Swedish'], ['pl', 'Polski', 'Polish'], ['ru', 'Русский', 'Russian'], ['uk', 'Українська', 'Ukrainian'], ['tr', 'Türkçe', 'Turkish'], ['ar', 'العربية', 'Arabic'], ['hi', 'हिन्दी', 'Hindi'], ['zh', '简体中文', 'Chinese (Simplified)'], ['zh-TW', '繁體中文', 'Chinese (Traditional)'], ['ja', '日本語', 'Japanese'], ['ko', '한국어', 'Korean'], ['id', 'Bahasa Indonesia', 'Indonesian'], ['vi', 'Tiếng Việt', 'Vietnamese'], ['th', 'ไทย', 'Thai'], ['sw', 'Kiswahili', 'Swahili'], ['ha', 'Hausa', 'Hausa'], ['yo', 'Yorùbá', 'Yoruba'], ['am', 'አማርኛ', 'Amharic'], ['om', 'Afaan Oromoo', 'Oromo'], ['ig', 'Igbo', 'Igbo'], ['zu', 'isiZulu', 'Zulu'], ['ary', 'الدارجة المغربية', 'Moroccan Arabic (Darija)'], ['zgh', 'ⵜⴰⵎⴰⵣⵉⵖⵜ', 'Amazigh (Tamazight, Berber)'], ['bn', 'বাংলা', 'Bengali'], ['pa', 'ਪੰਜਾਬੀ', 'Punjabi'], ['fil', 'Filipino', 'Filipino (Tagalog)'], ['ps', 'پښتو', 'Pashto'], ['mr', 'मराठी', 'Marathi'], ['ta', 'தமிழ்', 'Tamil'], ['te', 'తెలుగు', 'Telugu'], ['jv', 'Basa Jawa', 'Javanese'], ['ur', 'اردو', 'Urdu'], ['ro', 'Română', 'Romanian'], ['qu', 'Runasimi', 'Quechua'], ['gn', 'Avañe\'ẽ', 'Guarani'], ['ay', 'Aymar aru', 'Aymara'], ['el', 'Ελληνικά', 'Greek'], ['yue', '粵語', 'Cantonese'], ['nah', 'Nāhuatl', 'Nahuatl'], ['yua', 'Maaya t\'aan', 'Yucatec Maya (Mayan)'], ['pap', 'Papiamentu', 'Papiamentu'], ['srn', 'Sranan Tongo', 'Sranan Tongo (Sranantongo)']];
  const D = window.HS_I18N || {}, have = (c) => c === 'en' || !!D[c];
  const btn = document.getElementById('lang-btn'), label = document.getElementById('lang-label');
  if (!btn) return;
  const ATTRS = ['title', 'aria-label', 'placeholder', 'alt'], SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'NOSCRIPT', 'CODE', 'PRE']);
  const key = (s) => s.replace(/\s+/g, ' ').trim();
  let lang = 'en', dict = null, applying = false;
  const nodes = new Map();   // text node -> { o: original text, t: the translation put in its place }
  const attrs = new Map();   // element -> { attr: { o, t } }

  const tr = (s) => {
    if (!dict) return s;
    const k = key(s); if (!k) return s;
    let t = dict[k];
    if (t === undefined && /\d/.test(k)) {              // a text with numbers: "3,100 transactions" is looked up as "{0} transactions"
      const nums = [], tk = k.replace(/\d[\d,.]*\d|\d/g, (m) => { nums.push(m); return '{' + (nums.length - 1) + '}'; }), tv = dict[tk];
      if (tv !== undefined) t = tv.replace(/\{(\d+)\}/g, (_, i) => nums[i] ?? '');
    }
    if (t === undefined || t === '') return s;
    return s.replace(k.length ? /\S[\s\S]*\S|\S/ : /x/, () => t);   // keeps the spaces around the text
  };
  const skip = (n) => { for (let p = n.parentElement; p; p = p.parentElement) if (SKIP.has(p.tagName) || p.hasAttribute('data-notr')) return true; return false; };

  function text(n) {
    if (skip(n)) return;
    const rec = nodes.get(n), v = n.nodeValue;
    if (rec && v === rec.t) return;                      // our own change
    const o = v, t = tr(o);
    if (t === o && !rec) return;                         // nothing to say about it
    nodes.set(n, { o, t }); if (t !== v) n.nodeValue = t;
  }
  function attr(e, a) {
    const v = e.getAttribute(a); if (v === null) return;
    let m = attrs.get(e); const rec = m && m[a];
    if (rec && v === rec.t) return;
    const t = tr(v); if (t === v && !rec) return;
    if (!m) attrs.set(e, m = {}); m[a] = { o: v, t }; if (t !== v) e.setAttribute(a, t);
  }
  function walk(root) {
    if (root.nodeType === 3) { text(root); return; }
    if (root.nodeType !== 1 || SKIP.has(root.tagName)) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let n = root; n; n = w.nextNode()) {
      if (n.nodeType === 3) text(n);
      else for (const a of ATTRS) if (n.hasAttribute && n.hasAttribute(a)) attr(n, a);
    }
  }
  function all() {
    applying = true;
    for (const [n, r] of nodes) { if (!n.isConnected) nodes.delete(n); else if (n.nodeValue === r.t) n.nodeValue = r.o; }   // back to English first, so a switch between two languages starts from the source
    for (const [e, m] of attrs) { if (!e.isConnected) attrs.delete(e); else for (const a in m) if (e.getAttribute(a) === m[a].t) e.setAttribute(a, m[a].o); }
    nodes.clear(); attrs.clear();
    if (dict) walk(document.body);
    applying = false;
  }

  // text the page writes later (blocks, numbers, pool pages ...) is translated as it arrives
  let queue = new Set(), qa = new Set(), raf = 0;
  const flush = () => {
    raf = 0; if (!dict) { queue.clear(); qa.clear(); return; }
    applying = true; const q = [...queue], a = [...qa]; queue.clear(); qa.clear();
    for (const n of q) if (n.isConnected) walk(n);
    for (const [e, at] of a) if (e.isConnected) attr(e, at);
    applying = false;
  };
  new MutationObserver((recs) => {
    if (applying || !dict) return;
    for (const r of recs) {
      if (r.type === 'characterData') queue.add(r.target);
      else if (r.type === 'attributes') qa.add([r.target, r.attributeName]);
      else r.addedNodes.forEach((n) => queue.add(n));
    }
    if (!raf) raf = requestAnimationFrame(flush);
  }).observe(document.body, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ATTRS });

  function set(code, save) {
    if (!have(code)) code = 'en';
    lang = code; dict = code === 'en' ? null : D[code];
    document.documentElement.lang = code; document.documentElement.dir = 'ltr';
    if (code === 'en' && !window.__hsNoBrowserTranslate) document.documentElement.removeAttribute('translate'); else document.documentElement.setAttribute('translate', 'no');   // the browser's own translation is not offered over one of the site's own languages   // the page's layout (the chain, the animations) reads left to right in every language; Arabic text runs right to left inside its own lines (see the CSS)
    label.textContent = (LANGS.find((l) => l[0] === code) || LANGS[0])[1];
    if (save) { try { localStorage.setItem('hs-lang', code); } catch {} }
    all(); markCurrent();
  }

  // ---- the picker: a pop-up over a blurred page, with a turning globe and a search bar ----
  const MASK = atob('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPCf//8HAAAAAAAAAAAAAAAAyPzz//8A4AAAAAADAAAAAACAlAnw//8AAAAAB4AfAAAAAADAAywA/P8AAABgAP4fAAEAAQKAPvYH+H8AAABguP//7x8A4P//K9wc+B8AgH+g1///////z////z98+AMC4L/8////////AP///684+AAB8P7///////9/wP///wMGcAAAfP7//////38fgAf+/wdeAAAAfP7//////wEBAAH4/x9+AABAKP//////f8ABAADw/3//AQCw+P///////8AAAADg////AwDA/////////wAAAADA//8vBwDA/////////wAAAADA//8/AACA/6/v////fwAAAADA//8PAACA1wf3////PwIAAADA//8HAADwYW/P////DwEAAACA//8DAADwQPnP//9/BAEAAACA//8DAAAAD+D/////yAAAAAAA/v8BAADgD8D/////IAAAAAAA+n8AAADwf9f/////AQAAAAAA/IMAAADw///3////AQAAAAAA8IEAAAD8/7/P////AAAAAAAA4AEAAAD8/79/+P9/AQAAAAAAwBEAAAD+/3//8OcHAAAAAAAAwBsYAAD8/39/4MMLAAAAAAAAAB4AAAD+//8e4IEHAQAAAAAAAHAAAAD+//8HwIAPAwAAAAAAAAAUAAD8//8JwIAGAAAAAAAAAID+AAD4//8PAIAABAAAAAAAAAD+AQDw/f8PAAEBAAAAAAAAAAD+DwAA8P8HAIBhAAAAAAAAAAD/DwAA8P8DAABzAAAAAAAAAAD/PwAA8P8BAABzMQAAAAAAAAD//wEA8P8AAAACwQMAAAAAAAD//wMA4P8AAAAEgAcAAAAAAAD//wMA4P8AAACABQEAAAAAAAD+/wEA4P8AAAAAAAAAAAAAAAD+/wAA4P8IAAAAMAAAAAAAAAD4/wAA4P8MAAAAfgIAAAAAAADw/wAA4D8MAAAA/gcAAAAAAADw/wAA4D8GAADA/w8AAAAAAADwPwAAwD8GAADg/w8AAAAAAADwHwAAwB8AAADg/x8AAAAAAAD4DwAAgB8AAADA/x8AAAAAAAD4DwAAgA8AAADA/x8AAAAAAAD4BwAAgAMAAADAwx8AAAAAAAD4AQAAAAAAAAAAAA8AAAAAAAD4AAAAAAAAAAAAAARAAAAAAAA8AAAAAAAAAAAAAAQgAAAAAAA4AAAAAAAAAAAAAAAQAAAAAAAcAAAAAAAAAAAAAAAIAAAAAAAcAAAAAAAAAAAAAAAAAAAAAAAMAQAAAAAAAAAAAAAAAAAAAAAYAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAABAAAAAAABgAAAiAAAAAAAAAAAgAAAAACD+j////x8AAAAAAAB8AACg////5/////8PAACAgP/9AAD+//////////8HAMD///8PAMD///////////8BgPz///8BcPz///////////8HAPz///8fAP7///////////8AAPj///////////////////8PAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'), GW = 144, GH = 72;   // land (1) and sea (0) of the earth on a 2.5-degree grid, one bit per cell
  const dots = [];
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { const i = y * GW + x; if ((MASK.charCodeAt(i >> 3) >> (i & 7)) & 1) { const la = (90 - (y + 0.5) * 180 / GH) * Math.PI / 180, lo = (-180 + (x + 0.5) * 360 / GW) * Math.PI / 180; dots.push([Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo)]); } }
  const fold = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const sorted = [...LANGS].sort((a, b) => (a[0] === 'en' ? -1 : b[0] === 'en' ? 1 : a[2].localeCompare(b[2])));
  let modal = null, input, list, empty, cv, cx, gfx = 0, opener = null, spin = 0, last = 0;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  function build() {
    modal = document.createElement('div'); modal.className = 'lang-modal'; modal.id = 'lang-modal'; modal.hidden = true; modal.setAttribute('data-notr', '');
    modal.innerHTML = '<div class="lm-card" role="dialog" aria-modal="true" aria-label="Choose a language">' +
      '<button class="lm-x" type="button" aria-label="Close"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button>' +
      '<canvas class="lm-globe" aria-hidden="true"></canvas>' +
      '<div class="lm-search"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M10.5 10.5L14 14" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>' +
      '<input type="search" id="lm-input" placeholder="Search a language" aria-label="Search a language" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go" aria-controls="lm-list"></div>' +
      '<ul class="lm-list" id="lm-list" role="listbox" aria-label="Languages"></ul><p class="lm-empty" hidden>No language found</p></div>';
    document.body.append(modal);
    input = modal.querySelector('input'); list = modal.querySelector('.lm-list'); empty = modal.querySelector('.lm-empty'); cv = modal.querySelector('canvas'); cx = cv.getContext('2d');
    list.replaceChildren(...sorted.filter((l) => have(l[0])).map(([c, n, e]) => {
      const li = document.createElement('li'); li.setAttribute('role', 'presentation'); li.dataset.q = fold(n + ' ' + e + ' ' + c);
      const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'option'); b.dataset.lang = c; b.lang = c;
      const a = document.createElement('span'); a.className = 'n'; a.textContent = n; const z = document.createElement('span'); z.className = 'e'; z.textContent = e; z.lang = 'en';
      b.append(a, z); li.append(b); return li;
    }));
    modal.addEventListener('mousedown', (e) => { if (e.target === modal) close(); });
    modal.querySelector('.lm-x').addEventListener('click', close);
    list.addEventListener('click', (e) => { const b = e.target.closest('[data-lang]'); if (b) { set(b.dataset.lang, true); close(); } });
    input.addEventListener('input', filter);
    modal.addEventListener('keydown', keys);
    markCurrent();
  }
  function markCurrent() { if (modal) for (const b of list.querySelectorAll('[data-lang]')) b.setAttribute('aria-selected', String(b.dataset.lang === lang)); }
  const shown = () => [...list.querySelectorAll('li:not([hidden]) button')];
  function filter() {
    const q = fold(input.value.trim()); let n = 0, first = null;
    for (const li of list.children) { const hit = !q || li.dataset.q.includes(q); li.hidden = !hit; if (hit) { n++; first = first || li.firstChild; } li.firstChild.classList.remove('hit'); }
    if (q && first) first.classList.add('hit');
    empty.hidden = n > 0; list.scrollTop = 0;
  }
  function keys(e) {
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key === 'Enter' && e.target === input) { const b = list.querySelector('.hit') || shown()[0]; if (b) { e.preventDefault(); set(b.dataset.lang, true); close(); } return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const items = shown(), i = items.indexOf(document.activeElement); if (!items.length) return; e.preventDefault();
      if (e.key === 'ArrowDown') items[Math.min(items.length - 1, i + 1)]?.focus();
      else if (i <= 0) input.focus(); else items[i - 1].focus();
      return;
    }
    if (e.key === 'Tab') {   // keep the keyboard inside the pop-up
      const f = [...modal.querySelectorAll('button:not([hidden]), input')].filter((x) => !x.closest('[hidden]')); if (!f.length) return;
      const a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    }
  }
  // the globe: land as dots on a sphere, turned a little each frame (still when the visitor asks for less motion)
  function size() { const dpr = Math.min(2, devicePixelRatio || 1), s = cv.clientWidth || 176; cv.width = cv.height = Math.round(s * dpr); cx.setTransform(dpr, 0, 0, dpr, 0, 0); return s; }
  function globe(t) {
    const s = cv.clientWidth || 176, R = s / 2 - 5, c = s / 2, tilt = 0.38, ct = Math.cos(tilt), st = Math.sin(tilt), a = spin, ca = Math.cos(a), sa = Math.sin(a);
    cx.clearRect(0, 0, s, s);
    const sea = cx.createRadialGradient(c - R * 0.35, c - R * 0.4, R * 0.1, c, c, R);
    sea.addColorStop(0, '#26335f'); sea.addColorStop(1, '#0d1226');
    cx.beginPath(); cx.arc(c, c, R, 0, 7); cx.fillStyle = sea; cx.fill();
    cx.lineWidth = 1.2; cx.strokeStyle = 'rgba(140,170,255,.45)'; cx.stroke();
    for (const [x0, y0, z0] of dots) {
      const x = x0 * ca + z0 * sa, z1 = -x0 * sa + z0 * ca, y = y0 * ct - z1 * st, z = y0 * st + z1 * ct;
      if (z <= 0.02) continue;
      cx.globalAlpha = 0.28 + 0.72 * z; cx.fillStyle = z > 0.55 ? '#9fd0ff' : '#6aa4ff';
      cx.beginPath(); cx.arc(c + R * x, c - R * y, 0.9 + 0.7 * z, 0, 7); cx.fill();
    }
    cx.globalAlpha = 1;
    const shade = cx.createRadialGradient(c - R * 0.3, c - R * 0.35, R * 0.55, c, c, R * 1.02);
    shade.addColorStop(0, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(5,7,16,.55)');
    cx.beginPath(); cx.arc(c, c, R, 0, 7); cx.fillStyle = shade; cx.fill();
  }
  function loop(t) { const dt = last ? Math.min(0.1, (t - last) / 1000) : 0; last = t; spin += dt * 0.42; globe(t); gfx = requestAnimationFrame(loop); }
  function open() {
    if (!modal) build();
    opener = document.activeElement; modal.hidden = false; document.documentElement.classList.add('lang-open'); btn.setAttribute('aria-expanded', 'true');
    input.value = ''; filter(); size(); spin = 1.9;   // facing Africa and Europe
    globe(0); if (!calm.matches) { last = 0; gfx = requestAnimationFrame(loop); }
    requestAnimationFrame(() => modal.classList.add('open'));
    if (!matchMedia('(pointer: coarse)').matches) input.focus({ preventScroll: true });
    else list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'center' });
    list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }
  function close() {
    if (!modal || modal.hidden) return;
    cancelAnimationFrame(gfx); gfx = 0; modal.classList.remove('open'); document.documentElement.classList.remove('lang-open'); btn.setAttribute('aria-expanded', 'false');
    setTimeout(() => { if (!modal.classList.contains('open')) modal.hidden = true; }, 200);
    (opener && opener.isConnected ? opener : btn).focus({ preventScroll: true });
  }
  btn.setAttribute('aria-haspopup', 'dialog');
  btn.addEventListener('click', () => (modal && !modal.hidden ? close() : open()));
  addEventListener('resize', () => { if (modal && !modal.hidden) { size(); globe(0); } });

  let start = 'en';
  try { start = localStorage.getItem('hs-lang') || ''; } catch {}
  if (!start) {
    for (const l of navigator.languages || [navigator.language || 'en']) {
      const c = String(l).toLowerCase(), pick = /^zh-(tw|hk|mo|hant)/.test(c) ? 'zh-TW' : c.split('-')[0];
      if (have(pick) && pick !== 'en') { start = pick; break; } if (pick === 'en') { start = 'en'; break; }
    }
  }
  set(start || 'en', false);
  window.HashesLang = { use: (c) => set(c, true), current: () => lang, list: () => LANGS.filter((l) => have(l[0])).map(([code, name]) => ({ code, name })) };
})();
