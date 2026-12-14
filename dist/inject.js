// Generado por scripts/build.js: no editar.
(function () {
// TizenBrew puede registrar el script varias veces: solo debe actuar una.
if (window.__jkTv) return;
window.__jkTv = true;
var module; // evita que core.js exporte en el navegador
// Lógica pura (sin DOM): se prueba con node. ES5 porque las teles viejas usan Chromium 47.
var SITE_HOST = /^(www\.)?jkanime\.net$/i;
var LOCAL_HOST = /^(127\.0\.0\.1|localhost)?$/i;

// Lista blanca: la web mete anuncios desde dominios que cambian cada semana.
var SCRIPT_CDNS = ['https://cdn.jkdesa.com', 'https://cdnjs.cloudflare.com', 'https://cdn.jsdelivr.net',
  // los del reproductor de reserva (MP4Upload)
  'https://ssl.p.jwpcdn.com', 'https://content.jwplatform.com', 'https://cdn.jwplayer.com'];

function pageKind(hostname) {
  if (LOCAL_HOST.test(hostname)) return 'tizenbrew';
  return SITE_HOST.test(hostname) ? 'site' : 'player';
}

function buildCsp(kind) {
  // En la web sobran todos los iframes: el vídeo es nuestro y el resto son anuncios.
  var frames = kind === 'site' ? "; frame-src 'none'" : '';
  return "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: " + SCRIPT_CDNS.join(' ') +
    "; object-src 'none'" + frames;
}

// Quita la orden `debugger` sin romper `x.debugger` ni `{debugger: 1}`.
function stripDebugger(code) {
  return code.replace(/(^|[^.\w$])debugger\b(?!\s*:)/g, '$1');
}

// rects: {left, top, width, height}. Devuelve el índice del mejor vecino en esa dirección, o -1.
function pickNext(current, rects, dir) {
  var horizontal = dir === 'left' || dir === 'right';
  var sign = dir === 'left' || dir === 'up' ? -1 : 1;
  var best = -1;
  var bestScore = Infinity;
  var cx = current.left + current.width / 2;
  var cy = current.top + current.height / 2;
  for (var i = 0; i < rects.length; i++) {
    var r = rects[i];
    var dx = r.left + r.width / 2 - cx;
    var dy = r.top + r.height / 2 - cy;
    var main = (horizontal ? dx : dy) * sign;
    if (main <= 1) continue;
    // Hueco lateral entre bordes: 0 si se solapan en la otra dirección.
    var gap = horizontal
      ? Math.max(0, r.top - (current.top + current.height), current.top - (r.top + r.height))
      : Math.max(0, r.left - (current.left + current.width), current.left - (r.left + r.width));
    var off = Math.abs(horizontal ? dy : dx);
    // Izquierda/derecha se quedan en la fila: con tarjetas altas ganaba un botón de la fila de arriba.
    var score = main + gap * 5 + off * 0.3 + (horizontal && gap > 0 ? 10000 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

function formatTime(seconds) {
  if (!isFinite(seconds) || seconds < 0) return '--:--';
  var s = Math.floor(seconds);
  var h = Math.floor(s / 3600);
  var m = Math.floor((s % 3600) / 60);
  var two = function (n) { return (n < 10 ? '0' : '') + n; };
  return (h ? h + ':' + two(m) : m) + ':' + two(s % 60);
}

// Lo corto no cuenta como episodio (anuncios o vídeos rotos).
var MIN_EPISODE = 120;

// Minuto en el que retomar: ni el principio ni los créditos finales.
function resumeAt(saved, duration) {
  if (!(saved > 30)) return 0;
  if (isFinite(duration) && duration - saved < 90) return 0;
  return saved;
}

// Qué guardar mientras se ve: el minuto, 0 para olvidarlo (créditos) o null para no tocar lo guardado.
function positionToSave(time, duration) {
  if (!(duration >= MIN_EPISODE) || !(time > 30)) return null;
  return resumeAt(time, duration);
}

// video[i] de la página: '<iframe ... src="https://jkanime.net/jkplayer/um?e=...">'.
// Devuelve la dirección del reproductor propio de la web (Desu o Magi), o ''.
function desuPlayerUrl(html) {
  var m = /src="(https:\/\/jkanime\.net\/jkplayer\/umv?\?[^"]+)"/.exec(html || '');
  return m ? m[1] : '';
}

// La dirección del vídeo escrita en la página del reproductor.
function streamUrl(html) {
  var m = /https:\/\/[^"'\s<>\\]+\.m3u8(\?[^"'\s<>\\]*)?/.exec(html || '');
  return m ? m[0] : '';
}

// Entradas de `var servers`: la dirección va en base64 (se decodifica fuera).
function isMp4upload(url) {
  return /^https:\/\/(www\.)?mp4upload\.com\/embed-[a-z0-9]+\.html$/i.test(url || '');
}

// Lo que se puede ofrecer, mejor primero. players: [{lang, html}]; servers: [{lang, name, url}].
// Por idioma: Desu (la mayor resolución de la web) y MP4Upload de reserva.
function pickSources(players, servers) {
  var langs = [];
  var desu = {};
  var mp4 = {};
  var seen = function (lang) { if (langs.indexOf(lang) === -1) langs.push(lang); };
  players.forEach(function (p) {
    var url = desuPlayerUrl(p.html);
    if (!url || desu[p.lang]) return;
    desu[p.lang] = url;
    seen(p.lang);
  });
  servers.forEach(function (s) {
    if (!isMp4upload(s.url) || mp4[s.lang]) return;
    mp4[s.lang] = s.url;
    seen(s.lang);
  });
  // 1 es japonés subtitulado: va primero.
  langs.sort(function (a, b) { return a - b; });
  var out = [];
  langs.forEach(function (lang) {
    if (desu[lang]) out.push({ lang: lang, type: 'desu', url: desu[lang] });
  });
  langs.forEach(function (lang) {
    if (mp4[lang]) out.push({ lang: lang, type: 'mp4upload', url: mp4[lang] });
  });
  return out;
}

// Las pantallas de nuestra interfaz (van en el hash: no se recarga nada al moverse).
function appRoute(hash) {
  var parts = String(hash || '').replace(/^#\/?/, '').split('/');
  if (parts[0] === 'top') return { view: 'top', list: parts[1] || 'global' };
  if (parts[0] === 'buscar' && parts[1]) {
    var query = parts[1];
    try { query = decodeURIComponent(query); } catch (e) { /* se busca tal cual */ }
    return { view: 'search', query: query };
  }
  var slug = /^[a-z0-9][a-z0-9._-]*$/i.test(parts[1] || '') ? parts[1] : '';
  if (parts[0] === 'anime' && slug) return { view: 'anime', anime: slug };
  if (parts[0] === 'ver' && slug && /^\d+$/.test(parts[2] || '')) {
    return { view: 'episode', anime: slug, number: Number(parts[2]), auto: parts[3] === 'auto' };
  }
  return { view: 'home' };
}

// Servidores de un episodio, leídos del texto de la página (sus scripts no se ejecutan nunca).
function episodeSources(html, decode) {
  var frames = {};
  var re = /video\[(\d+)\]\s*=\s*'([^']*)'/g;
  var m;
  while ((m = re.exec(html))) frames[m[1]] = m[2];
  var players = [];
  (html.match(/<a\b[^>]*>/g) || []).forEach(function (tag) {
    var id = /data-id="(\d+)"/.exec(tag);
    var lang = /\blg_(\d+)/.exec(tag);
    if (id && lang) players.push({ lang: Number(lang[1]), html: frames[id[1]] || '' });
  });
  var servers = [];
  var list = /var servers\s*=\s*(\[[\s\S]*?\]);/.exec(html);
  try {
    JSON.parse(list[1]).forEach(function (s) {
      try {
        servers.push({ lang: Number(s.lang) || 1, url: String(decode(s.remote)).trim() });
      } catch (e) { /* entrada rara: se ignora */ }
    });
  } catch (e) { /* sin lista de servidores */ }
  return pickSources(players, servers);
}

var EPISODE_URL = /^https:\/\/(?:www\.)?jkanime\.net\/([a-z0-9._-]+)\/(\d+)\/?$/i;

// '.../naruto/12/' -> {anime: 'naruto', number: 12}
function parseEpisode(url) {
  var m = EPISODE_URL.exec(String(url || '').split(/[?#]/)[0]);
  return m ? { anime: m[1], number: Number(m[2]) } : null;
}

function nextEpisodeUrl(url) {
  var episode = parseEpisode(url);
  return episode ? 'https://jkanime.net/' + episode.anime + '/' + (episode.number + 1) + '/' : '';
}

// Lo leído del almacén puede estar corrupto: solo episodios de la web.
function cleanRecent(list) {
  if (!Array.isArray(list)) return [];
  return list.filter(function (e) { return e && parseEpisode(e.url); });
}

function removeRecent(list, anime) {
  return list.filter(function (e) { return e && e.anime !== anime; });
}

// Lo que se busca cuando no hay ficha: el nombre de la serie, sin subtítulo ni signos que el buscador no entiende.
function searchWords(title) {
  return String(title).split(':')[0].replace(/['°.!?♪²]+/g, ' ').replace(/\s+/g, ' ').trim();
}

// Lista de "Seguir viendo": una entrada por serie, la más reciente delante.
function addRecent(list, entry, max) {
  return [entry].concat(list.filter(function (e) { return e && e.anime !== entry.anime; })).slice(0, max);
}

if (typeof module !== 'undefined') {
  module.exports = {
    pageKind: pageKind, buildCsp: buildCsp, pickNext: pickNext, formatTime: formatTime,
    resumeAt: resumeAt, positionToSave: positionToSave, parseEpisode: parseEpisode,
    nextEpisodeUrl: nextEpisodeUrl, addRecent: addRecent, removeRecent: removeRecent, searchWords: searchWords, cleanRecent: cleanRecent,
    desuPlayerUrl: desuPlayerUrl, streamUrl: streamUrl, isMp4upload: isMp4upload,
    pickSources: pickSources, appRoute: appRoute, episodeSources: episodeSources, stripDebugger: stripDebugger, MIN_EPISODE: MIN_EPISODE
  };
}

// Anti-anuncios. Debe ejecutarse antes que los scripts de la página.
function whenExists(selector, callback) {
  var found = document.querySelector(selector);
  if (found) return callback(found);
  var observer = new MutationObserver(function () {
    var node = document.querySelector(selector);
    if (!node) return;
    observer.disconnect();
    callback(node);
  });
  observer.observe(document, { childList: true, subtree: true });
}

function addStyle(css) {
  whenExists('head', function (head) {
    var style = document.createElement('style');
    style.textContent = css;
    head.appendChild(style);
  });
}

function opensWindow(link) {
  var target = link && link.getAttribute('target');
  return !!target && !/^_(self|top|parent)$/i.test(target);
}

function blockPopups() {
  // Devolver un objeto falso evita errores en los scripts que usan la ventana abierta.
  var fakeOpen = function () {
    return { closed: false, focus: function () {}, blur: function () {}, close: function () {}, location: {} };
  };
  // Con getter y setter vacío la página no puede recuperarlo, y asignarlo no da error.
  var lockOpen = function (win) {
    var own = Object.getOwnPropertyDescriptor(win, 'open');
    if (own && own.get && !own.configurable) return; // ya bloqueada
    Object.defineProperty(win, 'open', { get: function () { return fakeOpen; }, set: function () {} });
  };
  lockOpen(window);
  // Un marco vacío recién creado trae su propio `open` sin tocar: se bloquea al pedir su ventana.
  var frameWindow = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');
  if (frameWindow && frameWindow.configurable) {
    Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
      configurable: true,
      get: function () {
        var win = frameWindow.get.call(this);
        try {
          if (win) lockOpen(win);
        } catch (e) { /* de otro dominio o ya bloqueada */ }
        return win;
      }
    });
  }
  window.alert = function () {};
  window.confirm = function () { return false; };
  document.addEventListener('click', function (e) {
    if (e.target && e.target.closest && opensWindow(e.target.closest('a[target]'))) e.preventDefault();
  }, true);
  // Un enlace que no está en el documento no pasa por el listener anterior.
  var click = HTMLElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (!opensWindow(this)) click.call(this);
  };
  var dispatch = EventTarget.prototype.dispatchEvent;
  HTMLAnchorElement.prototype.dispatchEvent = function (event) {
    if (event && event.type === 'click' && opensWindow(this)) return false;
    return dispatch.call(this, event);
  };
}

function enforceCsp(kind) {
  whenExists('head', function (head) {
    var meta = document.createElement('meta');
    meta.httpEquiv = 'Content-Security-Policy';
    meta.content = buildCsp(kind);
    head.insertBefore(meta, head.firstChild);
  });
}

// Algunos reproductores llevan un script que ejecuta `debugger` cada 100 ms. TizenBrew tiene el depurador activo y
// no reanuda: la tele se quedaría congelada.
function removeDebugger(node) {
  var clean = stripDebugger(node.textContent);
  if (clean !== node.textContent) node.textContent = clean;
}

// node: lo que se va a meter en parent (un script, un trozo con scripts o el texto de un script).
function cleanScripts(parent, node) {
  if (!node) return;
  if (parent && parent.nodeName === 'SCRIPT') return removeDebugger(node);
  if (node.nodeName === 'SCRIPT') {
    if (!node.src) removeDebugger(node);
  } else if (node.querySelectorAll) {
    var scripts = node.querySelectorAll('script');
    for (var i = 0; i < scripts.length; i++) if (!scripts[i].src) removeDebugger(scripts[i]);
  }
}

function defuseDebuggerTraps() {
  // Un script añadido con código se ejecuta dentro de la propia llamada: hay que limpiarlo antes.
  ['appendChild', 'insertBefore', 'replaceChild'].forEach(function (name) {
    var insert = Node.prototype[name];
    Node.prototype[name] = function (node) {
      cleanScripts(this, node);
      return insert.apply(this, arguments);
    };
  });
  // Los escritos en el HTML: el navegador avisa al observador antes de ejecutar cada uno.
  new MutationObserver(function (records) {
    for (var i = 0; i < records.length; i++) {
      for (var j = 0; j < records[i].addedNodes.length; j++) {
        var node = records[i].addedNodes[j];
        var script = node.nodeName === 'SCRIPT' ? node : node.parentNode;
        if (script && script.nodeName === 'SCRIPT' && !script.src) removeDebugger(script);
      }
    }
  }).observe(document, { childList: true, subtree: true });
}

// Lo que se recuerda entre visitas. Cada dominio tiene su propio almacén: el minuto lo guarda el
// reproductor (por vídeo) y la web guarda qué episodios se han abierto.
function load(key, fallback) {
  try {
    var value = JSON.parse(window.localStorage.getItem(key));
    return value === null ? fallback : value;
  } catch (e) {
    return fallback;
  }
}

function save(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (e) { /* sin sitio o almacén bloqueado: se sigue sin recordar */ }
}

// Mando a distancia: mover el foco con las flechas (el navegador de la tele no lo hace solo).
var KEY = {
  LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13, BACK: 10009, ESC: 27,
  DONE: 65376, CANCEL: 65385, PLAYPAUSE: 10252, PLAY: 415, PAUSE: 19, STOP: 413, FF: 417, RW: 412
};
var ARROWS = { 37: 'left', 38: 'up', 39: 'right', 40: 'down' };

function isShown(el) {
  var r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

function focusEl(el) {
  el.focus();
  // El marco va en una clase: no depende de que la ventana tenga el foco.
  var old = document.querySelector('.tv-on');
  if (old) old.classList.remove('tv-on');
  el.classList.add('tv-on');
  var href = el.getAttribute('href');
  if (href && !el.closest('.tv-bar')) focused[shownHash] = href; // «Inicio» no es donde se estaba
  var r = el.getBoundingClientRect();
  if (r.top < 40 || r.bottom > window.innerHeight - 40) {
    window.scrollBy(0, r.top + r.height / 2 - window.innerHeight / 2);
  }
}

function moveFocus(dir) {
  var all = Array.prototype.filter.call(document.querySelectorAll('#tv-app [data-tv]'), isShown);
  var active = document.activeElement;
  if (!active || all.indexOf(active) === -1) {
    var first = document.querySelector('[data-tv-first]') || all[0];
    if (first) focusEl(first);
    return;
  }
  var others = all.filter(function (el) { return el !== active; });
  var index = pickNext(active.getBoundingClientRect(), others.map(function (el) {
    return el.getBoundingClientRect();
  }), dir);
  if (index >= 0) focusEl(others[index]);
  else if (dir === 'up' || dir === 'down') window.scrollBy(0, dir === 'up' ? -300 : 300);
}

// El teclado solo sale o se va si el campo recibe el foco otra vez.
function openKeyboard(input) {
  input.blur();
  input.readOnly = false;
  input.focus();
}

function closeKeyboard(input) {
  input.blur();
  input.focus();
}

function onSiteKey(e) {
  if (stageOpen()) return onStageKey(e);
  var active = document.activeElement;
  // El buscador es de solo lectura hasta que se pulsa OK: si no, la tele abre el teclado al pasar por él.
  var box = active && active.tagName === 'INPUT';
  var typing = box && !active.readOnly;
  // Cualquier tecla detiene la cuenta atrás; Atrás no hace nada más.
  if (cancelAutoPlay) {
    cancelAutoPlay();
    if (e.keyCode === KEY.BACK) return e.preventDefault();
  }
  if (e.keyCode === KEY.BACK || (typing && e.keyCode === KEY.CANCEL)) {
    e.preventDefault();
    if (typing) closeKeyboard(active);
    else window.history.back();
    return;
  }
  if (e.keyCode === KEY.PLAY || e.keyCode === KEY.PLAYPAUSE) {
    // ▶ del mando en un episodio: el servidor elegido o, si no, el primero.
    var play = document.querySelector('#tv-play button:focus') || document.querySelector('#tv-play button');
    if (play) {
      e.preventDefault();
      play.click();
    }
    return;
  }
  var dir = ARROWS[e.keyCode];
  if (typing && (e.keyCode === KEY.ENTER || e.keyCode === KEY.DONE)) {
    e.preventDefault();
    search(active.value);
  } else if (box && !typing && e.keyCode === KEY.ENTER) {
    e.preventDefault();
    openKeyboard(active);
  } else if (dir) {
    // Dentro de un campo con texto, izquierda/derecha mueven el cursor.
    if (typing && active.value && (dir === 'left' || dir === 'right')) return;
    e.preventDefault();
    e.stopPropagation();
    moveFocus(dir);
  } else if (e.keyCode === KEY.ENTER && active && active.hasAttribute('data-tv')) {
    e.preventDefault();
    active.click();
  }
}

// El vídeo: mando, aviso en pantalla y minuto. Vale para nuestro <video> (Desu) y para la
// página de MP4Upload.
var PLAYER_CSS = [
  'html,body{background:#000 !important;overflow:hidden !important}',
  'video{position:fixed !important;top:0 !important;left:0 !important;width:100vw !important;height:100vh !important;max-width:none !important;max-height:none !important;object-fit:contain;background:#000;z-index:2147483646 !important;visibility:visible !important;opacity:1 !important;display:block !important}'
].join('\n');
var HUD_CSS = '#tv-hud{position:fixed;left:4%;right:4%;bottom:6%;padding:18px 28px;font:28px sans-serif;color:#fff;background:rgba(0,0,0,.75);border-radius:10px;z-index:2147483647;text-align:center}';
// En orden de preferencia: querySelector con comas elegiría el primero del documento (en JW, "retroceder").
var PLAY_BUTTONS = ['.vjs-big-play-button', '.jw-display-icon-display', '.plyr__control--overlaid',
  'button[aria-label*="Play"]', 'button[aria-label*="play"]'];
var HELP = 'OK: pausa · ◀▶ 10 s · ▲▼ 85 s · Atrás: salir';

var hudTimer;
function showHud(text) {
  var hud = document.getElementById('tv-hud');
  if (!hud) {
    hud = document.createElement('div');
    hud.id = 'tv-hud';
    (document.getElementById('tv-stage') || document.body || document.documentElement).appendChild(hud);
  }
  hud.textContent = text;
  hud.style.display = 'block';
  clearTimeout(hudTimer);
  hudTimer = setTimeout(function () { hud.style.display = 'none'; }, 4000);
}

function mainVideo() {
  return document.querySelector('#tv-stage video') || document.querySelector('video');
}

function status(video) {
  return (video.paused ? '❚❚  ' : '▶  ') + formatTime(video.currentTime) + ' / ' + formatTime(video.duration);
}

function playVideo(video) {
  var promise = video.play();
  if (promise && promise.catch) promise.catch(function () {});
}

function tryPlay() {
  var video = mainVideo();
  if (video && video.currentSrc) return playVideo(video);
  // Muchos reproductores no cargan el vídeo hasta que se pulsa su botón.
  for (var i = 0; i < PLAY_BUTTONS.length; i++) {
    var button = document.querySelector(PLAY_BUTTONS[i]);
    if (button) return button.click();
  }
}

// key: la dirección del episodio (Desu) o la ruta del vídeo (MP4Upload).
function positionKey(key) {
  return 'tv-pos:' + key;
}

function rememberPosition(video, key) {
  return setInterval(function () {
    var at = positionToSave(video.currentTime, video.duration);
    if (!video.paused && at !== null) save(positionKey(key), at);
  }, 5000);
}

function seek(video, delta) {
  var end = isFinite(video.duration) ? video.duration : video.currentTime + delta;
  video.currentTime = Math.max(0, Math.min(end, video.currentTime + delta));
}

// Teclas comunes mientras hay vídeo. Atrás lo trata quien llama.
function videoKey(video, code) {
  if (code === KEY.ENTER || code === KEY.PLAYPAUSE) {
    if (video.paused) playVideo(video);
    else video.pause();
  } else if (code === KEY.PLAY) playVideo(video);
  else if (code === KEY.PAUSE) video.pause();
  else if (code === KEY.LEFT) seek(video, -10);
  else if (code === KEY.RIGHT) seek(video, 10);
  else if (code === KEY.RW || code === KEY.DOWN) seek(video, -85);
  else if (code === KEY.FF || code === KEY.UP) seek(video, 85); // 85 s = un opening
  showHud(status(video));
}

// Se guarda antes de que la página pueda sustituirlo.
var nativeBack = typeof window !== 'undefined' && window.history.back.bind(window.history);

// Página de reserva (MP4Upload): solo el vídeo.
function startPlayerPage() {
  addStyle(PLAYER_CSS + '\n' + HUD_CSS);
  window.addEventListener('keydown', function (e) {
    e.preventDefault();
    e.stopPropagation();
    if (e.keyCode === KEY.BACK || e.keyCode === KEY.STOP) return nativeBack();
    var video = mainVideo();
    if (!video || !video.currentSrc) return tryPlay();
    videoKey(video, e.keyCode);
  }, true);
  var attempts = 0;
  var timer = setInterval(function () {
    var video = mainVideo();
    if (video && !video.paused && video.currentTime > 0) {
      clearInterval(timer);
      showHud(video.videoHeight + 'p · ' + HELP);
      return;
    }
    if (++attempts > 20) {
      clearInterval(timer);
      if (video || window === window.top) showHud('No arranca: pulsa OK, o Atrás y elige otra opción');
      return;
    }
    tryPlay();
  }, 1000);
}

// El vídeo de Desu a pantalla completa, encima de la ficha del episodio (ADR 0001).
// Se reproduce con hls.js, como en la web de Desu: el reproductor HLS de la tele no lo arrancaba (ADR 0004).
// Versión fija y con huella: si cdnjs sirviera otra cosa, no se ejecuta.
var HLS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/hls.js/1.5.20/hls.light.min.js';
var HLS_SRI = 'sha384-GMRZjjumhWPywgLYrubnh5qVhHY0BpD+pxIL57uwAenrOEYDLZ/z+8s/rFIjS+yO';
// La tele tiene poca memoria: se guarda poco vídeo por delante y por detrás.
var HLS_CONFIG = { maxBufferLength: 30, maxMaxBufferLength: 60, backBufferLength: 30, maxBufferSize: 40 * 1000 * 1000 };
var STAGE_CSS = [
  '#tv-stage{position:fixed;top:0;left:0;width:100vw;height:100vh;background:#000;z-index:2147483646}',
  '#tv-stage video{width:100%;height:100%;object-fit:contain;background:#000}',
  HUD_CSS
].join('\n');

var stage = null; // {root, url, key, onEnded, onFail, resume, watchdog, saver, retried, playing, video, hls, why, recoveries, lastError}

var hlsLoading;
// Siempre se resuelve: sin hls.js queda el reproductor del navegador.
function loadHls() {
  if (window.Hls) return window.Promise.resolve();
  if (!hlsLoading) {
    hlsLoading = new window.Promise(function (done) {
      var script = document.createElement('script');
      script.src = HLS_URL;
      script.integrity = HLS_SRI;
      script.crossOrigin = 'anonymous';
      script.onload = done;
      script.onerror = function () {
        hlsLoading = null; // la próxima vez se intenta de nuevo
        script.remove();
        done();
      };
      document.head.appendChild(script);
    });
  }
  return hlsLoading;
}

function stageOpen() {
  return !!stage;
}

function newVideo() {
  var s = stage;
  var video = document.createElement('video');
  // El segundo intento es un hls.js nuevo: el reproductor de la tele solo queda para cuando no hay hls.js.
  var useHls = !!window.Hls && window.Hls.isSupported();
  s.video = video;
  video.autoplay = true;
  // Los trozos vienen de otros dominios: Chromium actual solo los une pidiéndolos con CORS (el CDN
  // lo admite). El segundo intento va sin él, por si el reproductor de la tele no lo quiere así.
  if (!useHls && !s.retried) video.crossOrigin = 'anonymous';
  // Nada de saltar ni reproducir antes de tener datos: la tele se queda en negro.
  video.addEventListener('loadedmetadata', function () { if (stage === s) playVideo(video); });
  video.addEventListener('playing', function () {
    if (stage !== s || s.playing) return;
    s.playing = true;
    clearTimeout(s.watchdog);
    showHud(video.videoHeight + 'p · ' + (s.resume ? 'Sigues en ' + formatTime(s.resume) + ' · ' : '') + HELP);
    // Solo si se eligió "Seguir desde".
    if (s.resume && !useHls) video.currentTime = s.resume; // hls.js ya empieza ahí
    s.saver = rememberPosition(video, s.key);
  });
  video.addEventListener('ended', function () {
    if (stage !== s || !(video.duration >= MIN_EPISODE)) return;
    save(positionKey(s.key), 0);
    closeStage();
    s.onEnded();
  });
  video.addEventListener('error', function () {
    if (stage !== s || s.video !== video) return;
    addReason(s, (useHls ? 'hls' : 'tele') + ': error ' + (video.error ? video.error.code : '?'));
    // hls.js no escucha este error: sin recuperarlo, la imagen se quedaría congelada.
    if (s.playing) recoverStage(s, false);
    else retryStage();
  });
  if (useHls) attachHls(s, video);
  else video.src = s.url;
  return video;
}

function addReason(s, reason) {
  if (s.why.indexOf(reason) === -1) s.why.push(reason);
}

function attachHls(s, video) {
  var Hls = window.Hls;
  var config = { startPosition: s.resume || -1 };
  Object.keys(HLS_CONFIG).forEach(function (key) { config[key] = HLS_CONFIG[key]; });
  var hls = new Hls(config);
  s.hls = hls;
  hls.on(Hls.Events.ERROR, function (event, data) {
    if (stage !== s || s.hls !== hls || !data.fatal) return;
    addReason(s, 'hls: ' + data.details + (data.response && data.response.code ? ' ' + data.response.code : ''));
    if (!s.playing) return retryStage();
    // Ya se estaba viendo: un corte de red o un tropiezo del descodificador se recuperan solos.
    if (data.type === Hls.ErrorTypes.NETWORK_ERROR) return recoverStage(s, true);
    if (data.type === Hls.ErrorTypes.MEDIA_ERROR) return recoverStage(s, false);
    failStage(s);
  });
  hls.loadSource(s.url);
  hls.attachMedia(video);
}

// Hasta tres seguidos; tras medio minuto sin errores se vuelve a contar.
function recoverStage(s, network) {
  var now = Date.now();
  if (now - s.lastError > 30000) s.recoveries = 0;
  s.lastError = now;
  if (!s.hls || ++s.recoveries > 3) return failStage(s);
  if (network) return s.hls.startLoad();
  if (s.recoveries > 1) s.hls.swapAudioCodec(); // lo que aconseja hls.js si el primero no basta
  s.hls.recoverMediaError();
}

function failStage(s) {
  var why = s.why.join(' · ');
  closeStage();
  s.onFail(why);
}

// Un segundo intento con un <video> nuevo; luego se avisa y se ofrece otra cosa.
function retryStage() {
  var s = stage;
  clearTimeout(s.watchdog);
  if (s.retried) return failStage(s);
  s.retried = true;
  dropVideo(s);
  s.root.insertBefore(newVideo(), s.root.firstChild);
  s.watchdog = setTimeout(onStuck, 20000);
}

function onStuck() {
  addReason(stage, 'sin vídeo en 20 s');
  retryStage();
}

function dropVideo(s) {
  if (s.hls) {
    s.hls.destroy();
    s.hls = null;
  }
  var video = s.root.querySelector('video');
  if (!video) return;
  video.pause();
  video.removeAttribute('src');
  video.load();
  video.parentNode.removeChild(video);
}

// options: {key, resume, onEnded, onFail}. La dirección llega después con startStage.
function openStage(options) {
  var root = document.createElement('div');
  root.id = 'tv-stage';
  document.body.appendChild(root);
  stage = {
    root: root, key: options.key, resume: options.resume, onEnded: options.onEnded,
    onFail: options.onFail, retried: false, playing: false, why: [], recoveries: 0, lastError: 0
  };
  var old = document.getElementById('tv-hud');
  if (old) old.parentNode.removeChild(old);
  showHud('Cargando…  ·  Atrás: cancelar');
  clearTimeout(hudTimer); // se queda en pantalla hasta que haya vídeo
  // Si la dirección del vídeo no llega nunca, no dejar la pantalla en negro.
  var s = stage;
  s.watchdog = setTimeout(function () {
    addReason(s, 'Desu o hls.js no responden');
    failStage(s);
  }, 20000);
  return stage;
}

function startStage(s, url) {
  if (stage !== s) return; // se cerró mientras se pedía la dirección
  clearTimeout(s.watchdog);
  s.url = url;
  s.root.insertBefore(newVideo(), s.root.firstChild);
  s.watchdog = setTimeout(onStuck, 20000);
}

function closeStage() {
  var s = stage;
  if (!s) return;
  stage = null;
  clearTimeout(s.watchdog);
  clearInterval(s.saver);
  dropVideo(s);
  document.body.removeChild(s.root);
}

function onStageKey(e) {
  e.preventDefault();
  e.stopPropagation();
  if (e.keyCode === KEY.BACK || e.keyCode === KEY.STOP) return closeStage();
  var video = stage.root.querySelector('video');
  if (video && stage.playing) videoKey(video, e.keyCode);
}

// Generado por scripts/listas.js con las notas de MyAnimeList: no editar.
var MAL = {"date":"2026-12-14","anime":{"1":["Cowboy Bebop","8.75","cowboy-bebop","https://cdn.jkdesa.com/assets/images/animes/image/cowboy-bebop.jpg"],"5":["Cowboy Bebop: Tengoku no Tobira","8.38","cowboy-bebop-tengoku-no-tobira","https://cdn.jkdesa.com/assets/images/animes/image/cowboy-bebop-tengoku-no-tobira.jpg"],"16":["Hachimitsu to Clover","7.97","hachimitsu-to-clover","https://cdn.jkdesa.com/assets/images/animes/image/hachimitsu-to-clover.jpg"],"19":["Monster","8.90","monster","https://cdn.jkdesa.com/assets/images/animes/image/monster.jpg"],"21":["One Piece","8.72","one-piece","https://cdn.jkdesa.com/assets/images/animes/image/one-piece.jpg"],"30":["Shinseiki Evangelion","8.38","","https://cdn.myanimelist.net/images/anime/1314/108941.jpg"],"32":["Shinseiki Evangelion Movie: Air/Magokoro wo, Kimi ni","8.58","","https://cdn.myanimelist.net/images/anime/1404/98182.jpg"],"33":["Kenpuu Denki Berserk","8.61","","https://cdn.myanimelist.net/images/anime/1384/119988.jpg"],"43":["Koukaku Kidoutai","8.27","","https://cdn.myanimelist.net/images/anime/10/82594.jpg"],"44":["Rurouni Kenshin: Meiji Kenkaku Romantan - Tsuioku-hen","8.69","","https://cdn.myanimelist.net/images/anime/1656/137618.jpg"],"45":["Rurouni Kenshin: Meiji Kenkaku Romantan","8.27","","https://cdn.myanimelist.net/images/anime/1346/119505.jpg"],"47":["Akira","8.16","akira","https://cdn.jkdesa.com/assets/images/animes/image/akira.jpg"],"73":["Full Metal Panic! The Second Raid","7.91","full-metal-panic-tsr","https://cdn.jkdesa.com/assets/images/animes/image/full-metal-panic-tsr.jpg"],"81":["Kidou Senshi Gundam: Dai 08 MS Shoutai","8.00","","https://cdn.myanimelist.net/images/anime/9/75618.jpg"],"82":["Kidou Senshi Gundam 0080: Pocket no Naka no Sensou","8.03","","https://cdn.myanimelist.net/images/anime/1839/92857.jpg"],"85":["Kidou Senshi Zeta Gundam","7.92","","https://cdn.myanimelist.net/images/anime/6/11153.jpg"],"122":["Full Moon wo Sagashite","7.95","full-moon-wo-sagashite","https://cdn.jkdesa.com/assets/images/animes/image/full-moon-wo-sagashite.jpg"],"130":["Saiyuuki Reload","7.36","saiyuuki-reload","https://cdn.jkdesa.com/assets/images/animes/image/saiyuuki-reload.jpg"],"131":["Saiyuuki Reload Gunlock","7.36","saiyuuki-reload-gunlock","https://cdn.jkdesa.com/assets/images/animes/image/saiyuuki-reload-gunlock.jpg"],"136":["Hunter x Hunter","8.44","hunter-x-hunter","https://cdn.jkdesa.com/assets/images/animes/image/hunter-x-hunter.jpg"],"150":["Blood+","7.60","blood","https://cdn.jkdesa.com/assets/images/animes/image/blood.jpg"],"153":["Juuni Kokuki","8.01","juuni-kokuki","https://cdn.jkdesa.com/assets/images/animes/image/juuni-kokuki.jpg"],"164":["Mononoke Hime","8.67","mononoke-hime","https://cdn.jkdesa.com/assets/images/animes/image/mononoke-hime.jpg"],"170":["Slam Dunk","8.56","slam-dunk","https://cdn.jkdesa.com/assets/images/animes/image/slam-dunk.jpg"],"185":["Initial D First Stage","8.37","initial-d","https://cdn.jkdesa.com/assets/images/animes/image/initial-d.jpg"],"199":["Sen to Chihiro no Kamikakushi","8.77","","https://cdn.myanimelist.net/images/anime/6/79597.jpg"],"205":["Samurai Champloo","8.52","samurai-champloo","https://cdn.jkdesa.com/assets/images/animes/image/samurai-champloo.jpg"],"227":["FLCL","8.04","furi-kuri-flcl","https://cdn.jkdesa.com/assets/images/animes/image/furi-kuri-flcl.jpg"],"228":["Jigoku Shoujo","7.60","jigoku-shoujo","https://cdn.jkdesa.com/assets/images/animes/image/jigoku-shoujo.jpg"],"232":["Cardcaptor Sakura","8.19","sakura-card-captor","https://cdn.jkdesa.com/assets/images/animes/image/sakura-card-captor.jpg"],"237":["Koukyoushihen Eureka Seven","8.05","","https://cdn.myanimelist.net/images/anime/12/34443.jpg"],"242":["Gokusen","7.44","gokusen","https://cdn.jkdesa.com/assets/images/animes/image/gokusen.jpg"],"245":["Great Teacher Onizuka","8.68","gto","https://cdn.jkdesa.com/assets/images/animes/image/gto.jpg"],"263":["Hajime no Ippo","8.78","hajime-no-ippo","https://cdn.jkdesa.com/assets/images/animes/image/hajime-no-ippo.jpg"],"264":["Hajime no Ippo: Champion Road","8.25","","https://cdn.myanimelist.net/images/anime/1521/137978.jpg"],"265":["Hajime no Ippo: Mashiba vs. Kimura","8.26","","https://cdn.myanimelist.net/images/anime/4/64737.jpg"],"322":["Paradise Kiss","7.89","paradise-kiss","https://cdn.jkdesa.com/assets/images/animes/image/paradise-kiss.jpg"],"326":["Petshop of Horrors","7.26","petshop-of-horrors","https://cdn.jkdesa.com/assets/images/animes/image/petshop-of-horrors.jpg"],"338":["Versailles no Bara","8.36","","https://cdn.myanimelist.net/images/anime/9/57043.jpg"],"339":["Serial Experiments Lain","8.11","serial-experiments-lain","https://cdn.jkdesa.com/assets/images/animes/image/serial-experiments-lain.jpg"],"372":["Cardcaptor Sakura Movie 2: Fuuin Sareta Card","8.22","","https://cdn.myanimelist.net/images/anime/1652/90326.jpg"],"392":["Yuu☆Yuu☆Hakusho","8.46","","https://cdn.myanimelist.net/images/anime/1228/111372.jpg"],"431":["Howl no Ugoku Shiro","8.67","howl-no-ugoku-shiro","https://cdn.jkdesa.com/assets/images/animes/image/howl-no-ugoku-shiro.jpg"],"437":["Perfect Blue","8.56","","https://cdn.myanimelist.net/images/anime/1254/134212.jpg"],"440":["Shoujo Kakumei Utena","8.26","shoujo-kakumei-utena","https://cdn.jkdesa.com/assets/images/animes/image/shoujo-kakumei-utena.jpg"],"457":["Mushishi","8.65","mushishi","https://cdn.jkdesa.com/assets/images/animes/image/mushishi.jpg"],"467":["Koukaku Kidoutai: Stand Alone Complex","8.42","koukaku-kidoutai-stand-alone-complex","https://cdn.jkdesa.com/assets/images/animes/image/koukaku-kidoutai-stand-alone-complex.jpg"],"532":["Bishoujo Senshi Sailor Moon S","7.92","","https://cdn.myanimelist.net/images/anime/1077/92346.jpg"],"543":["Vampire Hunter D (2000)","8.00","vampire-hunter-d-2000","https://cdn.jkdesa.com/assets/images/animes/image/vampire-hunter-d-2000.jpg"],"552":["Digimon Adventure","7.79","digimon-digital-monsters","https://cdn.jkdesa.com/assets/images/animes/image/digimon-digital-monsters.jpg"],"558":["Major S2","8.18","","https://cdn.myanimelist.net/images/anime/6/73972.jpg"],"585":["Mimi wo Sumaseba","8.23","mimi-wo-sumaseba","https://cdn.jkdesa.com/assets/images/animes/image/mimi-wo-sumaseba.jpg"],"617":["Juubee Ninpuuchou","7.61","juubee-ninpuuchou","https://cdn.jkdesa.com/assets/images/animes/image/juubee-ninpuuchou.jpg"],"627":["Major S1","8.21","","https://cdn.myanimelist.net/images/anime/13/73973.jpg"],"644":["Hachimitsu to Clover Specials","7.62","hachimitsu-to-clover-specials","https://cdn.jkdesa.com/assets/images/animes/image/hachimitsu-to-clover-specials.jpg"],"777":["Hellsing Ultimate","8.34","hellsing-ultimate","https://cdn.jkdesa.com/assets/images/animes/image/hellsing-ultimate.jpg"],"795":["Oniisama e...","7.91","","https://cdn.myanimelist.net/images/anime/12/18531.jpg"],"801":["Koukaku Kidoutai: Stand Alone Complex 2nd GIG","8.51","koukaku-kidoutai-stand-alone-complex-2nd-gig","https://cdn.jkdesa.com/assets/images/animes/image/koukaku-kidoutai-stand-alone-complex-2nd-gig.jpg"],"820":["Ginga Eiyuu Densetsu","9.02","ginga-eiyuu-densetsu","https://cdn.jkdesa.com/assets/images/animes/image/ginga-eiyuu-densetsu.jpg"],"853":["Ouran Koukou Host Club","8.16","","https://cdn.myanimelist.net/images/anime/2/71992.jpg"],"877":["Nana","8.58","nana","https://cdn.jkdesa.com/assets/images/animes/image/nana.jpg"],"890":["Yuusha-Ou GaoGaiGar","7.89","","https://cdn.myanimelist.net/images/anime/12/21183.jpg"],"918":["Gintama","8.93","gintama","https://cdn.jkdesa.com/assets/images/animes/image/gintama.jpg"],"934":["Higurashi no Naku Koro ni","7.87","higurashi-no-naku-koro-ni","https://cdn.jkdesa.com/assets/images/animes/image/higurashi-no-naku-koro-ni.jpg"],"962":["Aria the Natural","8.17","","https://cdn.myanimelist.net/images/anime/2/77621.jpg"],"978":["Change!! Getter Robo: Sekai Saigo no Hi","7.79","","https://cdn.myanimelist.net/images/anime/4/23767.jpg"],"996":["Bishoujo Senshi Sailor Moon: Sailor Stars","7.97","","https://cdn.myanimelist.net/images/anime/1645/105992.jpg"],"1029":["Omoide Poroporo","7.45","omoide-poroporo","https://cdn.jkdesa.com/assets/images/animes/image/omoide-poroporo.jpg"],"1088":["Macross","7.89","macross","https://cdn.jkdesa.com/assets/images/animes/image/macross.jpg"],"1089":["Macross: Do You Remember Love?","7.95","","https://cdn.myanimelist.net/images/anime/1080/107017.jpg"],"1096":["Kidou Keisatsu Patlabor 2 the Movie","8.06","kidou-keisatsu-patlabor-2-the-movie","https://cdn.jkdesa.com/assets/images/animes/image/kidou-keisatsu-patlabor-2-the-movie.jpg"],"1142":["Hachimitsu to Clover II","8.18","hachimitsu-to-clover-ii","https://cdn.jkdesa.com/assets/images/animes/image/hachimitsu-to-clover-ii.jpg"],"1210":["NHK ni Youkoso!","8.32","","https://cdn.myanimelist.net/images/anime/3/52675.jpg"],"1281":["Gakkou no Kaidan","7.75","","https://cdn.myanimelist.net/images/anime/1414/112029.jpg"],"1382":["Yuusha-Ou GaoGaiGar Final","8.17","","https://cdn.myanimelist.net/images/anime/1187/132740.jpg"],"1462":["Memories","7.74","","https://cdn.myanimelist.net/images/anime/9/74781.jpg"],"1486":["Kodomo no Omocha (TV)","8.07","kodomo-no-omocha-tv","https://cdn.jkdesa.com/assets/images/animes/image/kodomo-no-omocha-tv.jpg"],"1535":["Death Note","8.62","death-note","https://cdn.jkdesa.com/assets/images/animes/image/death-note.jpg"],"1566":["Koukaku Kidoutai: Stand Alone Complex - Solid State Society","8.10","","https://cdn.myanimelist.net/images/anime/3/85128.jpg"],"1571":["Ghost Hunt","7.74","ghost-hunt","https://cdn.jkdesa.com/assets/images/animes/image/ghost-hunt.jpg"],"1575":["Code Geass: Hangyaku no Lelouch","8.71","code-geass-hangyaku-no-lelouch","https://cdn.jkdesa.com/assets/images/animes/image/code-geass-hangyaku-no-lelouch.jpg"],"1579":["Kiniro no Corda: Primo Passo","7.40","","https://cdn.myanimelist.net/images/anime/1565/153275.jpg"],"1594":["Jigoku Shoujo Futakomori","7.87","jigoku-shoujo-futakomori","https://cdn.jkdesa.com/assets/images/animes/image/jigoku-shoujo-futakomori.jpg"],"1698":["Nodame Cantabile","8.25","nodame-cantabile","https://cdn.jkdesa.com/assets/images/animes/image/nodame-cantabile.jpg"],"1842":["Major S3","8.22","","https://cdn.myanimelist.net/images/anime/9/73971.jpg"],"1889":["Higurashi no Naku Koro ni Kai","8.16","higurashi-no-naku-koro-ni-kai","https://cdn.jkdesa.com/assets/images/animes/image/higurashi-no-naku-koro-ni-kai.jpg"],"1914":["Saiunkoku Monogatari 2nd Season","7.99","saiunkoku-monogatari-2nd-season","https://cdn.jkdesa.com/assets/images/animes/image/saiunkoku-monogatari-2nd-season.jpg"],"1974":["Glass no Kamen (2005)","8.06","","https://cdn.myanimelist.net/images/anime/7/75061.jpg"],"2001":["Tengen Toppa Gurren Lagann","8.65","tengen-toppa","https://cdn.jkdesa.com/assets/images/animes/image/tengen-toppa.jpg"],"2012":["Jigoku Sensei Nube","7.59","jigoku-sensei-nube","https://cdn.jkdesa.com/assets/images/animes/image/jigoku-sensei-nube.jpg"],"2034":["Lovely★Complex","8.03","","https://cdn.myanimelist.net/images/anime/11/75563.jpg"],"2150":["Tanoshii Muumin Ikka","8.30","","https://cdn.myanimelist.net/images/anime/13/26765.jpg"],"2246":["Mononoke","8.41","mononoke","https://cdn.jkdesa.com/assets/images/animes/image/mononoke.jpg"],"2251":["Baccano!","8.34","baccano","https://cdn.jkdesa.com/assets/images/animes/image/baccano.jpg"],"2402":["Ashita no Joe","8.39","ashita-no-joe","https://cdn.jkdesa.com/assets/images/animes/image/ashita-no-joe.jpg"],"2448":["Koukaku Kidoutai: Stand Alone Complex 2nd GIG - Individual Eleven","7.97","","https://cdn.myanimelist.net/images/anime/5/2829.jpg"],"2449":["Koukaku Kidoutai: Stand Alone Complex - The Laughing Man","8.05","","https://cdn.myanimelist.net/images/anime/1127/141116.jpg"],"2563":["Aria the OVA: Arietta","8.00","","https://cdn.myanimelist.net/images/anime/11/77622.jpg"],"2581":["Kidou Senshi Gundam 00","8.10","","https://cdn.myanimelist.net/images/anime/3/13200.jpg"],"2759":["Evangelion Movie 1: Jo","7.99","","https://cdn.myanimelist.net/images/anime/7/74975.jpg"],"2761":["Densetsu Kyojin Ideon: Hatsudou-hen","7.98","","https://cdn.myanimelist.net/images/anime/1146/91266.jpg"],"2904":["Code Geass: Hangyaku no Lelouch R2","8.92","code-geass-hangyaku-no-lelouch-r2","https://cdn.jkdesa.com/assets/images/animes/image/code-geass-hangyaku-no-lelouch-r2.jpg"],"2921":["Ashita no Joe 2","8.83","ashita-no-joe-2","https://cdn.jkdesa.com/assets/images/animes/image/ashita-no-joe-2.jpg"],"2951":["Gintama: Nanigoto mo Saisho ga Kanjin nanode Tashou Senobisuru Kurai ga Choudoyoi","8.07","","https://cdn.myanimelist.net/images/anime/1897/139500.jpg"],"3002":["Gyakkyou Burai Kaiji: Ultimate Survivor","8.25","gyakkyou-burai-kaiji-ultimate-survivor","https://cdn.jkdesa.com/assets/images/animes/image/gyakkyou-burai-kaiji-ultimate-survivor.jpg"],"3167":["Eve no Jikan","7.97","","https://cdn.myanimelist.net/images/anime/13/19480.jpg"],"3226":["Major S4","8.18","","https://cdn.myanimelist.net/images/anime/9/75217.jpg"],"3297":["Aria the Origination","8.48","","https://cdn.myanimelist.net/images/anime/1431/132867.jpg"],"3392":["Kiniro no Corda: Primo Passo - Hitonatsu no Encore","7.43","","https://cdn.myanimelist.net/images/anime/6/10567.jpg"],"3572":["Macross F","7.88","","https://cdn.myanimelist.net/images/anime/9/15648.jpg"],"3603":["JoJo no Kimyou na Bouken: Phantom Blood","7.76","","https://cdn.myanimelist.net/images/anime/5/50055.jpg"],"3701":["Kaiba","8.14","kaiba","https://cdn.jkdesa.com/assets/images/animes/image/kaiba.jpg"],"3713":["Jigoku Shoujo Mitsuganae","7.61","jigoku-shoujo-mitsuganae","https://cdn.jkdesa.com/assets/images/animes/image/jigoku-shoujo-mitsuganae.jpg"],"3784":["Evangelion Movie 2: Ha","8.29","","https://cdn.myanimelist.net/images/anime/5/74983.jpg"],"3786":["Shin Evangelion Movie:||","8.58","","https://cdn.myanimelist.net/images/anime/1422/113533.jpg"],"3927":["Kidou Senshi Gundam 00 Second Season","8.07","","https://cdn.myanimelist.net/images/anime/9/12782.jpg"],"3965":["Nodame Cantabile: Nodame to Chiaki no Umi Monogatari","7.33","","https://cdn.myanimelist.net/images/anime/3/11970.jpg"],"4081":["Natsume Yuujinchou","8.30","natsume-yuujinchou","https://cdn.jkdesa.com/assets/images/animes/image/natsume-yuujinchou.jpg"],"4107":["Tengen Toppa Gurren Lagann Movie 1: Gurren-hen","8.19","","https://cdn.myanimelist.net/images/anime/1270/115752.jpg"],"4181":["Clannad: After Story","8.93","clannad-after-story","https://cdn.jkdesa.com/assets/images/animes/image/clannad-after-story.jpg"],"4282":["Kara no Kyoukai Movie 5: Mujun Rasen","8.50","","https://cdn.myanimelist.net/images/anime/1574/112838.jpg"],"4477":["Nodame Cantabile: Paris-hen","8.13","nodame-cantabile-paris-hen","https://cdn.jkdesa.com/assets/images/animes/image/nodame-cantabile-paris-hen.jpg"],"4565":["Tengen Toppa Gurren Lagann Movie 2: Lagann-hen","8.62","","https://cdn.myanimelist.net/images/anime/12/19698.jpg"],"4672":["Koukaku Kidoutai 2.0","7.96","","https://cdn.myanimelist.net/images/anime/1797/152914.jpg"],"4722":["Skip Beat!","8.07","skip-beat","https://cdn.jkdesa.com/assets/images/animes/image/skip-beat.jpg"],"4772":["Aria the Origination: Sono Choppiri Himitsu no Basho ni...","7.94","","https://cdn.myanimelist.net/images/anime/11/15053.jpg"],"5028":["Major S5","8.39","","https://cdn.myanimelist.net/images/anime/9/75218.jpg"],"5040":["One Outs","8.32","one-outs","https://cdn.jkdesa.com/assets/images/animes/image/one-outs.jpg"],"5081":["Bakemonogatari","8.32","bakemonogatari","https://cdn.jkdesa.com/assets/images/animes/image/bakemonogatari.jpg"],"5114":["Fullmetal Alchemist: Brotherhood","9.11","fullmetal-alchemist-brotherhood","https://cdn.jkdesa.com/assets/images/animes/image/fullmetal-alchemist-brotherhood.jpg"],"5205":["Kara no Kyoukai Movie 7: Satsujin Kousatsu (Go)","8.36","","https://cdn.myanimelist.net/images/anime/9/56619.jpg"],"5258":["Hajime no Ippo: New Challenger","8.67","hajime-no-ippo-new-challenger","https://cdn.jkdesa.com/assets/images/animes/image/hajime-no-ippo-new-challenger.jpg"],"5300":["Zoku Natsume Yuujinchou","8.53","zoku-natsume-yuujinchou","https://cdn.jkdesa.com/assets/images/animes/image/zoku-natsume-yuujinchou.jpg"],"5341":["Ookami to Koushinryou II","8.30","","https://cdn.myanimelist.net/images/anime/6/59399.jpg"],"5525":["07-Ghost","7.18","07-ghost","https://cdn.jkdesa.com/assets/images/animes/image/07-ghost.jpg"],"5690":["Nodame Cantabile Finale","8.22","nodame-cantabile-finale","https://cdn.jkdesa.com/assets/images/animes/image/nodame-cantabile-finale.jpg"],"5941":["Cross Game","8.37","cross-game","https://cdn.jkdesa.com/assets/images/animes/image/cross-game.jpg"],"6045":["Kimi ni Todoke","8.01","kimi-ni-todoke","https://cdn.jkdesa.com/assets/images/animes/image/kimi-ni-todoke.jpg"],"6114":["Rainbow: Nisha Rokubou no Shichinin","8.46","rainbow-nisha-rokubou-no-shichinin","https://cdn.jkdesa.com/assets/images/animes/image/rainbow-nisha-rokubou-no-shichinin.jpg"],"6187":["Nodame Cantabile OVA","7.40","","https://cdn.myanimelist.net/images/anime/1988/147910.jpg"],"6336":["Kidou Senshi Gundam Unicorn","8.09","","https://cdn.myanimelist.net/images/anime/12/50459.jpg"],"6594":["Katanagatari","8.29","katanagatari","https://cdn.jkdesa.com/assets/images/animes/image/katanagatari.jpg"],"6895":["Hakuouki","7.35","hakuouki","https://cdn.jkdesa.com/assets/images/animes/image/hakuouki.jpg"],"6904":["Hellsing: Digest for Freaks","7.59","","https://cdn.myanimelist.net/images/anime/7/26935.jpg"],"6945":["Gintama: Shiroyasha Koutan","8.36","","https://cdn.myanimelist.net/images/anime/6/16161.jpg"],"7054":["Kaichou wa Maid-sama!","7.98","kaichou-wa-maid-sama","https://cdn.jkdesa.com/assets/images/animes/image/kaichou-wa-maid-sama.jpg"],"7222":["Macross F Movie 2: Sayonara no Tsubasa","7.96","","https://cdn.myanimelist.net/images/anime/13/76398.jpg"],"7311":["Suzumiya Haruhi no Shoushitsu","8.60","suzumiya-haruhi-no-shoushitsu","https://cdn.jkdesa.com/assets/images/animes/image/suzumiya-haruhi-no-shoushitsu.jpg"],"7465":["Eve no Jikan (Movie)","7.94","","https://cdn.myanimelist.net/images/anime/9/27711.jpg"],"7472":["Gintama Movie 1: Shinyaku Benizakura-hen","8.52","","https://cdn.myanimelist.net/images/anime/4/28803.jpg"],"7655":["Major S6","8.32","","https://cdn.myanimelist.net/images/anime/2/75216.jpg"],"7724":["Shiki","7.72","shiki","https://cdn.jkdesa.com/assets/images/animes/image/shiki.jpg"],"7785":["Yojouhan Shinwa Taikei","8.55","yojouhan-shinwa-taikei","https://cdn.jkdesa.com/assets/images/animes/image/yojouhan-shinwa-taikei.jpg"],"8038":["Nodame Cantabile: Finale - Mine to Kiyora no Saikai","7.78","","https://cdn.myanimelist.net/images/anime/8/19590.jpg"],"8129":["Kuragehime","8.11","","https://cdn.myanimelist.net/images/anime/1764/133575.jpg"],"8190":["Nodame Cantabile Finale OVA","7.53","","https://cdn.myanimelist.net/images/anime/1492/119100.jpg"],"9065":["Hakuouki: Hekketsuroku","7.55","hakuouki-hekketsuroku","https://cdn.jkdesa.com/assets/images/animes/image/hakuouki-hekketsuroku.jpg"],"9253":["Steins;Gate","9.07","steins-gate","https://cdn.jkdesa.com/assets/images/animes/image/steins-gate.jpg"],"9260":["Kizumonogatari I: Tekketsu-hen","8.36","kizumonogatari-i-tekketsu-hen","https://cdn.jkdesa.com/assets/images/animes/image/kizumonogatari-i-tekketsu-hen.jpg"],"9656":["Kimi ni Todoke 2nd Season","7.97","kimi-ni-todoke-2","https://cdn.jkdesa.com/assets/images/animes/image/kimi-ni-todoke-2.jpg"],"9756":["Mahou Shoujo Madoka☆Magica","8.39","","https://cdn.myanimelist.net/images/anime/11/55225.jpg"],"9890":["Major: Message","8.14","","https://cdn.myanimelist.net/images/anime/11/75219.jpg"],"9969":["Gintama'","9.02","","https://cdn.myanimelist.net/images/anime/4/50361.jpg"],"10030":["Bakuman. 2nd Season","8.33","","https://cdn.myanimelist.net/images/anime/3/34923.jpg"],"10083":["Shiki Specials","7.75","","https://cdn.myanimelist.net/images/anime/1041/133313.jpg"],"10162":["Usagi Drop","8.31","usagi-drop","https://cdn.jkdesa.com/assets/images/animes/image/usagi-drop.jpg"],"10165":["Nichijou","8.47","nichijou","https://cdn.jkdesa.com/assets/images/animes/image/nichijou.jpg"],"10178":["Otona Joshi no Anime Time","7.36","","https://cdn.myanimelist.net/images/anime/11/28531.jpg"],"10218":["Berserk: Ougon Jidai-hen I - Haou no Tamago","7.71","","https://cdn.myanimelist.net/images/anime/12/62179.jpg"],"10271":["Gyakkyou Burai Kaiji: Hakairoku-hen","8.24","gyakkyou-burai-kaiji-hakairoku-hen","https://cdn.jkdesa.com/assets/images/animes/image/gyakkyou-burai-kaiji-hakairoku-hen.jpg"],"10350":["Hakuouki: Sekkaroku","7.58","","https://cdn.myanimelist.net/images/anime/6/71799.jpg"],"10379":["Natsume Yuujinchou San","8.56","natsume-yuujinchou-san","https://cdn.jkdesa.com/assets/images/animes/image/natsume-yuujinchou-san.jpg"],"10408":["Hotarubi no Mori e","8.26","hotarubi-no-mori-e","https://cdn.jkdesa.com/assets/images/animes/image/hotarubi-no-mori-e.jpg"],"10534":["Doraemon Movie 31: Shin Nobita to Tetsujin Heidan - Habatake Tenshi-tachi","8.38","","https://cdn.myanimelist.net/images/anime/7/72436.jpg"],"10800":["Chihayafuru","8.17","chihayafuru","https://cdn.jkdesa.com/assets/images/animes/image/chihayafuru.jpg"],"10937":["Kidou Senshi Gundam: The Origin","8.32","","https://cdn.myanimelist.net/images/anime/4/72702.jpg"],"11061":["Hunter x Hunter (2011)","9.03","hunter-x-hunter-2011","https://cdn.jkdesa.com/assets/images/animes/image/hunter-x-hunter-2011.jpg"],"11113":["Usagi Drop Specials","7.91","usagi-drop-specials","https://cdn.jkdesa.com/assets/images/animes/image/usagi-drop-specials.jpg"],"11239":["Hidamari Sketch x Honeycomb","7.96","","https://cdn.myanimelist.net/images/anime/2/50501.jpg"],"11577":["Steins;Gate Movie: Fuka Ryouiki no Déjà vu","8.45","","https://cdn.myanimelist.net/images/anime/1611/112806.jpg"],"11665":["Natsume Yuujinchou Shi","8.63","natsume-yuujinchou-shi","https://cdn.jkdesa.com/assets/images/animes/image/natsume-yuujinchou-shi.jpg"],"11741":["Fate/Zero 2nd Season","8.53","fate-zero-2","https://cdn.jkdesa.com/assets/images/animes/image/fate-zero-2.jpg"],"11917":["Major: World Series","8.29","","https://cdn.myanimelist.net/images/anime/5/75220.jpg"],"11977":["Mahou Shoujo Madoka☆Magica Movie 1: Hajimari no Monogatari","8.23","","https://cdn.myanimelist.net/images/anime/6/42331.jpg"],"11979":["Mahou Shoujo Madoka☆Magica Movie 2: Eien no Monogatari","8.39","","https://cdn.myanimelist.net/images/anime/6/42265.jpg"],"11981":["Mahou Shoujo Madoka☆Magica Movie 3: Hangyaku no Monogatari","8.51","","https://cdn.myanimelist.net/images/anime/5/54231.jpg"],"12113":["Berserk: Ougon Jidai-hen II - Doldrey Kouryaku","7.87","","https://cdn.myanimelist.net/images/anime/12/37193.jpg"],"12115":["Berserk: Ougon Jidai-hen III - Kourin","8.21","","https://cdn.myanimelist.net/images/anime/12/41305.jpg"],"12189":["Hyouka","8.04","hyouka","https://cdn.jkdesa.com/assets/images/animes/image/hyouka.jpg"],"12355":["Ookami Kodomo no Ame to Yuki","8.56","ookami-kodomo-no-ame-to-yuki","https://cdn.jkdesa.com/assets/images/animes/image/ookami-kodomo-no-ame-to-yuki.jpg"],"12365":["Bakuman. 3rd Season","8.51","","https://cdn.myanimelist.net/images/anime/6/41845.jpg"],"12431":["Uchuu Kyoudai","8.48","uchuu-kyoudai","https://cdn.jkdesa.com/assets/images/animes/image/uchuu-kyoudai.jpg"],"12445":["Tasogare Otome x Amnesia","7.81","tasogare-otome-x-amnesia","https://cdn.jkdesa.com/assets/images/animes/image/tasogare-otome-x-amnesia.jpg"],"12531":["Sakamichi no Apollon","8.29","sakamichi-no-apollon","https://cdn.jkdesa.com/assets/images/animes/image/sakamichi-no-apollon.jpg"],"12815":["Shirokuma Cafe","7.89","shirokuma-cafe","https://cdn.jkdesa.com/assets/images/animes/image/shirokuma-cafe.jpg"],"13115":["Hakuouki: Reimeiroku","7.43","","https://cdn.myanimelist.net/images/anime/11/71798.jpg"],"13117":["Hakuouki Movie 1: Kyoto Ranbu","7.61","","https://cdn.myanimelist.net/images/anime/9/49399.jpg"],"13119":["Hakuouki Movie 2: Shikon Soukyuu","7.69","","https://cdn.myanimelist.net/images/anime/12/71796.jpg"],"13125":["Shinsekai yori","8.24","shinsekai-yori","https://cdn.jkdesa.com/assets/images/animes/image/shinsekai-yori.jpg"],"13349":["Chouyaku Hyakuninisshu: Uta Koi.","7.44","","https://cdn.myanimelist.net/images/anime/7/42007.jpg"],"13585":["Natsuyuki Rendezvous","7.26","","https://cdn.myanimelist.net/images/anime/11/38181.jpg"],"13601":["Psycho-Pass","8.32","psycho-pass","https://cdn.jkdesa.com/assets/images/animes/image/psycho-pass.jpg"],"14397":["Chihayafuru 2","8.37","chihayafuru-2","https://cdn.jkdesa.com/assets/images/animes/image/chihayafuru-2.jpg"],"14713":["Kamisama Hajimemashita","8.13","kamisama-hajimemashita","https://cdn.jkdesa.com/assets/images/animes/image/kamisama-hajimemashita.jpg"],"15335":["Gintama Movie 2: Kanketsu-hen - Yorozuya yo Eien Nare","8.89","","https://cdn.myanimelist.net/images/anime/10/51723.jpg"],"15417":["Gintama': Enchousen","9.02","","https://cdn.myanimelist.net/images/anime/1452/123686.jpg"],"16498":["Shingeki no Kyojin","8.58","shingeki-no-kyojin","https://cdn.jkdesa.com/assets/images/animes/image/shingeki-no-kyojin.jpg"],"16894":["Kuroko no Basket 2nd Season","8.20","","https://cdn.myanimelist.net/images/anime/9/56155.jpg"],"17074":["Monogatari Series: Second Season","8.76","monogatari-series-second-season","https://cdn.jkdesa.com/assets/images/animes/image/monogatari-series-second-season.jpg"],"17549":["Non Non Biyori","7.94","non-non-biyori","https://cdn.jkdesa.com/assets/images/animes/image/non-non-biyori.jpg"],"17739":["Hidamari Sketch: Sae Hiro Sotsugyou-hen","8.14","","https://cdn.myanimelist.net/images/anime/1913/146300.jpg"],"18661":["Kamisama Hajimemashita OVA","8.09","kamisama-hajimemashita-ova","https://cdn.jkdesa.com/assets/images/animes/image/kamisama-hajimemashita-ova.jpg"],"19251":["Uta no☆Prince-sama♪ Maji Love 2000%: Shining Star Xmas","7.22","uta-noprince-sama-maji-love-2000-shining-star-xmas","https://cdn.jkdesa.com/assets/images/animes/image/uta-noprince-sama-maji-love-2000-shining-star-xmas.jpg"],"19647":["Hajime no Ippo: Rising","8.61","hajime-no-ippo-rising","https://cdn.jkdesa.com/assets/images/animes/image/hajime-no-ippo-rising.jpg"],"19815":["No Game No Life","8.03","no-game-no-life","https://cdn.jkdesa.com/assets/images/animes/image/no-game-no-life.jpg"],"20583":["Haikyuu!!","8.43","haikyuu","https://cdn.jkdesa.com/assets/images/animes/image/haikyuu.jpg"],"20651":["Natsume Yuujinchou: Itsuka Yuki no Hi ni","8.32","","https://cdn.myanimelist.net/images/anime/11/79742.jpg"],"21329":["Mushishi: Hihamukage","8.53","","https://cdn.myanimelist.net/images/anime/1559/147521.jpg"],"21899":["Gintama: Yorinuki Gintama-san on Theater 2D","8.41","","https://cdn.myanimelist.net/images/anime/1172/90571.jpg"],"21939":["Mushishi Zoku Shou","8.68","mushishi-zoku-shou","https://cdn.jkdesa.com/assets/images/animes/image/mushishi-zoku-shou.jpg"],"22135":["Ping Pong the Animation","8.63","ping-pong-the-animation","https://cdn.jkdesa.com/assets/images/animes/image/ping-pong-the-animation.jpg"],"22319":["Tokyo Ghoul","7.79","tokyo-ghoul","https://cdn.jkdesa.com/assets/images/animes/image/tokyo-ghoul.jpg"],"22535":["Kiseijuu: Sei no Kakuritsu","8.32","kiseijuu-sei-no-kakuritsu","https://cdn.jkdesa.com/assets/images/animes/image/kiseijuu-sei-no-kakuritsu.jpg"],"22789":["Barakamon","8.36","barakamon","https://cdn.jkdesa.com/assets/images/animes/image/barakamon.jpg"],"23273":["Shigatsu wa Kimi no Uso","8.64","shigatsu-wa-kimi-no-uso","https://cdn.jkdesa.com/assets/images/animes/image/shigatsu-wa-kimi-no-uso.jpg"],"23623":["Non Non Biyori Repeat","8.18","non-non-biyori-repeat","https://cdn.jkdesa.com/assets/images/animes/image/non-non-biyori-repeat.jpg"],"24415":["Kuroko no Basket 3rd Season","8.29","","https://cdn.myanimelist.net/images/anime/4/68299.jpg"],"24687":["Mushishi Zoku Shou: Odoro no Michi","8.42","mushishi-zoku-shou-odoro-no-michi","https://cdn.jkdesa.com/assets/images/animes/image/mushishi-zoku-shou-odoro-no-michi.jpg"],"24701":["Mushishi Zoku Shou 2nd Season","8.72","mushishi-zoku-shou-2nd-season","https://cdn.jkdesa.com/assets/images/animes/image/mushishi-zoku-shou-2nd-season.jpg"],"24765":["Gakkougurashi!","7.61","gakkou-gurashi","https://cdn.jkdesa.com/assets/images/animes/image/gakkou-gurashi.jpg"],"25013":["Akatsuki no Yona","8.04","akatsuki-no-yona","https://cdn.jkdesa.com/assets/images/animes/image/akatsuki-no-yona.jpg"],"25681":["Kamisama Hajimemashita◎","8.24","","https://cdn.myanimelist.net/images/anime/8/69187.jpg"],"25777":["Shingeki no Kyojin Season 2","8.55","shingeki-no-kyojin-season-2","https://cdn.jkdesa.com/assets/images/animes/image/shingeki-no-kyojin-season-2.jpg"],"25801":["Shouwa Genroku Rakugo Shinjuu: Yotarou Hourou-hen","7.55","","https://cdn.myanimelist.net/images/anime/7/66057.jpg"],"28223":["Death Parade","8.13","death-parade","https://cdn.jkdesa.com/assets/images/animes/image/death-parade.jpg"],"28297":["Ore Monogatari!!","7.88","ore-monogatari","https://cdn.jkdesa.com/assets/images/animes/image/ore-monogatari.jpg"],"28735":["Shouwa Genroku Rakugo Shinjuu","8.54","shouwa-genroku-rakugo-shinjuu","https://cdn.jkdesa.com/assets/images/animes/image/shouwa-genroku-rakugo-shinjuu.jpg"],"28805":["Bakemono no Ko","8.22","bakemono-no-ko","https://cdn.jkdesa.com/assets/images/animes/image/bakemono-no-ko.jpg"],"28851":["Koe no Katachi","8.93","koe-no-katachi","https://cdn.jkdesa.com/assets/images/animes/image/koe-no-katachi.jpg"],"28891":["Haikyuu!! Second Season","8.61","haikyuu-second-season","https://cdn.jkdesa.com/assets/images/animes/image/haikyuu-second-season.jpg"],"28957":["Mushishi Zoku Shou: Suzu no Shizuku","8.58","","https://cdn.myanimelist.net/images/anime/9/72689.jpg"],"28977":["Gintama°","9.05","","https://cdn.myanimelist.net/images/anime/3/72078.jpg"],"29755":["Haikyuu!! Movie 1: Owari to Hajimari","8.13","","https://cdn.myanimelist.net/images/anime/8/76011.jpg"],"29803":["Overlord","7.89","overlord","https://cdn.jkdesa.com/assets/images/animes/image/overlord.jpg"],"29831":["Tamayura: Sotsugyou Shashin Part 4 - Ashita","8.18","","https://cdn.myanimelist.net/images/anime/1697/134884.jpg"],"30230":["Diamond no Ace: Second Season","8.31","diamond-no-ace-second-season","https://cdn.jkdesa.com/assets/images/animes/image/diamond-no-ace-second-season.jpg"],"30276":["One Punch Man","8.47","one-punch-man","https://cdn.jkdesa.com/assets/images/animes/image/one-punch-man.jpg"],"30370":["Akatsuki no Yona OVA","8.11","akatsuki-no-yona-ova","https://cdn.jkdesa.com/assets/images/animes/image/akatsuki-no-yona-ova.jpg"],"30484":["Steins;Gate 0","8.56","steinsgate-0","https://cdn.jkdesa.com/assets/images/animes/image/steinsgate-0.jpg"],"30654":["Ansatsu Kyoushitsu 2nd Season","8.46","","https://cdn.myanimelist.net/images/anime/8/77966.jpg"],"30709":["Kamisama Hajimemashita: Kako-hen","8.41","kamisama-hajimemashita-kako-hen","https://cdn.jkdesa.com/assets/images/animes/image/kamisama-hajimemashita-kako-hen.jpg"],"30831":["Kono Subarashii Sekai ni Shukufuku wo!","8.08","kono-subarashii-sekai-ni-shukufuku-wo","https://cdn.jkdesa.com/assets/images/animes/image/kono-subarashii-sekai-ni-shukufuku-wo.jpg"],"31043":["Boku dake ga Inai Machi","8.31","boku-dake-ga-inai-machi","https://cdn.jkdesa.com/assets/images/animes/image/boku-dake-ga-inai-machi.jpg"],"31173":["Akagami no Shirayuki-hime 2nd Season","7.96","akagami-no-shirayuki-hime-2nd-season","https://cdn.jkdesa.com/assets/images/animes/image/akagami-no-shirayuki-hime-2nd-season.jpg"],"31181":["Owarimonogatari","8.45","owarimonogatari","https://cdn.jkdesa.com/assets/images/animes/image/owarimonogatari.jpg"],"31240":["Re:Zero kara Hajimeru Isekai Seikatsu","8.26","rezero-kara-hajimeru-isekai-seikatsu","https://cdn.jkdesa.com/assets/images/animes/image/rezero-kara-hajimeru-isekai-seikatsu.jpg"],"31251":["Kidou Senshi Gundam: Tekketsu no Orphans","8.07","","https://cdn.myanimelist.net/images/anime/6/75879.jpg"],"31339":["Drifters","7.88","drifters","https://cdn.jkdesa.com/assets/images/animes/image/drifters.jpg"],"31646":["3-gatsu no Lion","8.37","","https://cdn.myanimelist.net/images/anime/1590/154000.jpg"],"31757":["Kizumonogatari II: Nekketsu-hen","8.56","kizumonogatari-ii-nekketsu-hen","https://cdn.jkdesa.com/assets/images/animes/image/kizumonogatari-ii-nekketsu-hen.jpg"],"31758":["Kizumonogatari III: Reiketsu-hen","8.78","kizumonogatari-iii-reiketsu-hen","https://cdn.jkdesa.com/assets/images/animes/image/kizumonogatari-iii-reiketsu-hen.jpg"],"31933":["JoJo no Kimyou na Bouken Part 4: Diamond wa Kudakenai","8.51","","https://cdn.myanimelist.net/images/anime/3/79156.jpg"],"31973":["Kidou Senshi Gundam Thunderbolt","7.96","","https://cdn.myanimelist.net/images/anime/3/77176.jpg"],"32182":["Mob Psycho 100","8.49","mob-psycho-100","https://cdn.jkdesa.com/assets/images/animes/image/mob-psycho-100.jpg"],"32188":["Steins;Gate: Kyoukaimenjou no Missing Link - Divide By Zero","8.27","","https://cdn.myanimelist.net/images/anime/7/77324.jpg"],"32281":["Kimi no Na wa.","8.82","kimi-no-na-wa","https://cdn.jkdesa.com/assets/images/animes/image/kimi-no-na-wa.jpg"],"32380":["Kono Subarashii Sekai ni Shukufuku wo!: Kono Subarashii Choker ni Shukufuku wo!","7.82","kono-subarashii-sekai-ni-shukufuku-wo-ova","https://cdn.jkdesa.com/assets/images/animes/image/kono-subarashii-sekai-ni-shukufuku-wo-ova.jpg"],"32615":["Youjo Senki","7.96","youjo-senki","https://cdn.jkdesa.com/assets/images/animes/image/youjo-senki.jpg"],"32935":["Haikyuu!! Karasuno Koukou vs. Shiratorizawa Gakuen Koukou","8.77","","https://cdn.myanimelist.net/images/anime/7/81992.jpg"],"32937":["Kono Subarashii Sekai ni Shukufuku wo! 2","8.23","kono-subarashii-sekai-ni-shukufuku-wo-2","https://cdn.jkdesa.com/assets/images/animes/image/kono-subarashii-sekai-ni-shukufuku-wo-2.jpg"],"32983":["Natsume Yuujinchou Go","8.56","natsume-yuujinchou-go","https://cdn.jkdesa.com/assets/images/animes/image/natsume-yuujinchou-go.jpg"],"33049":["Fate/stay night Movie: Heaven's Feel - II. Lost Butterfly","8.45","fatestay-night-movie-heavens-feel-ii-lost-butterfly","https://cdn.jkdesa.com/assets/images/animes/image/fatestay-night-movie-heavens-feel-ii-lost-butterfly.jpg"],"33050":["Fate/stay night Movie: Heaven's Feel - III. Spring Song","8.63","fatestay-night-movie-heavens-feel-iii-spring-song","https://cdn.jkdesa.com/assets/images/animes/image/fatestay-night-movie-heavens-feel-iii-spring-song.jpg"],"33051":["Kidou Senshi Gundam: Tekketsu no Orphans 2nd Season","8.23","","https://cdn.myanimelist.net/images/anime/6/80899.jpg"],"33095":["Shouwa Genroku Rakugo Shinjuu: Sukeroku Futatabi-hen","8.69","shouwa-genroku-rakugo-shinjuu-sukeroku-futatabi-hen","https://cdn.jkdesa.com/assets/images/animes/image/shouwa-genroku-rakugo-shinjuu-sukeroku-futatabi-hen.jpg"],"33221":["Kidou Senshi Gundam Thunderbolt: December Sky","7.97","","https://cdn.myanimelist.net/images/anime/2/79823.jpg"],"33253":["Ajin Part 2","7.55","","https://cdn.myanimelist.net/images/anime/1292/157314.jpg"],"33255":["Saiki Kusuo no Ψ-nan","8.41","","https://cdn.myanimelist.net/images/anime/1973/142750.jpg"],"33323":["Kamisama Hajimemashita: Kamisama, Shiawase ni Naru","8.17","kamisama-hajimemashita-kamisama-shiawase-ni-naru","https://cdn.jkdesa.com/assets/images/animes/image/kamisama-hajimemashita-kamisama-shiawase-ni-naru.jpg"],"33352":["Violet Evergarden","8.70","violet-evergarden","https://cdn.jkdesa.com/assets/images/animes/image/violet-evergarden.jpg"],"33519":["Koutetsujou no Kabaneri Movie 1: Tsudou Hikari","7.58","","https://cdn.myanimelist.net/images/anime/13/82962.jpg"],"33520":["Koutetsujou no Kabaneri Movie 2: Moeru Inochi","7.58","","https://cdn.myanimelist.net/images/anime/1771/109284.jpg"],"33674":["No Game No Life: Zero","8.16","no-game-no-life-zero","https://cdn.jkdesa.com/assets/images/animes/image/no-game-no-life-zero.jpg"],"33726":["Saiyuuki Reload Blast","7.21","saiyuuki-reload-blast","https://cdn.jkdesa.com/assets/images/animes/image/saiyuuki-reload-blast.jpg"],"34096":["Gintama.","8.98","","https://cdn.myanimelist.net/images/anime/3/83528.jpg"],"34240":["Shelter (Music)","8.32","","https://cdn.myanimelist.net/images/anime/5/82388.jpg"],"34437":["Code Geass: Fukkatsu no Lelouch","7.91","code-geass-fukkatsu-no-lelouch","https://cdn.jkdesa.com/assets/images/animes/image/code-geass-fukkatsu-no-lelouch.jpg"],"34438":["Code Geass: Hangyaku no Lelouch I - Koudou","7.89","","https://cdn.myanimelist.net/images/anime/6/87709.jpg"],"34440":["Code Geass: Hangyaku no Lelouch III - Oudou","7.97","","https://cdn.myanimelist.net/images/anime/1126/91344.jpg"],"34534":["Natsume Yuujinchou Go Specials","8.31","","https://cdn.myanimelist.net/images/anime/3/84887.jpg"],"34544":["Koutetsujou no Kabaneri Movie 3: Unato Kessen","7.68","koutetsujou-no-kabaneri-movie-3-unato-kessen","https://cdn.jkdesa.com/assets/images/animes/image/koutetsujou-no-kabaneri-movie-3-unato-kessen.jpg"],"34591":["Natsume Yuujinchou Roku","8.61","natsume-yuujinchou-roku","https://cdn.jkdesa.com/assets/images/animes/image/natsume-yuujinchou-roku.jpg"],"34599":["Made in Abyss","8.62","made-in-abyss","https://cdn.jkdesa.com/assets/images/animes/image/made-in-abyss.jpg"],"34612":["Saiki Kusuo no Ψ-nan 2","8.41","saiki-kusuo-no-nan-2","https://cdn.jkdesa.com/assets/images/animes/image/saiki-kusuo-no-nan-2.jpg"],"34626":["Kono Subarashii Sekai ni Shukufuku wo! 2: Kono Subarashii Geijutsu ni Shukufuku wo!","8.01","","https://cdn.myanimelist.net/images/anime/1115/98517.jpg"],"34636":["Ballroom e Youkoso","8.18","ballroom-e-youkoso","https://cdn.jkdesa.com/assets/images/animes/image/ballroom-e-youkoso.jpg"],"34798":["Yuru Camp△","8.26","yuru-camp","https://cdn.jkdesa.com/assets/images/animes/image/yuru-camp.jpg"],"35073":["Overlord II","7.75","overlord-ii","https://cdn.jkdesa.com/assets/images/animes/image/overlord-ii.jpg"],"35110":["Haikyuu!! Movie 3: Sainou to Sense","8.22","","https://cdn.myanimelist.net/images/anime/1034/147253.jpg"],"35111":["Haikyuu!! Movie 4: Concept no Tatakai","8.28","","https://cdn.myanimelist.net/images/anime/1854/147254.jpg"],"35120":["Devilman: Crybaby","7.74","devilman-crybaby","https://cdn.jkdesa.com/assets/images/animes/image/devilman-crybaby.jpg"],"35180":["3-gatsu no Lion 2nd Season","8.89","3-gatsu-no-lion-2nd-season","https://cdn.jkdesa.com/assets/images/animes/image/3-gatsu-no-lion-2nd-season.jpg"],"35222":["Gakuen Babysitters","7.90","gakuen-babysitters","https://cdn.jkdesa.com/assets/images/animes/image/gakuen-babysitters.jpg"],"35247":["Owarimonogatari 2nd Season","8.86","owarimonogatari-2nd-season","https://cdn.jkdesa.com/assets/images/animes/image/owarimonogatari-2nd-season.jpg"],"35557":["Houseki no Kuni","8.40","","https://cdn.myanimelist.net/images/anime/3/88293.jpg"],"35645":["Uta no☆Prince-sama♪ Movie: Maji Love Kingdom","7.37","","https://cdn.myanimelist.net/images/anime/1685/102221.jpg"],"35737":["Pluto","8.43","pluto","https://cdn.jkdesa.com/assets/images/animes/image/pluto.jpg"],"35760":["Shingeki no Kyojin Season 3","8.65","shingeki-no-kyojin-season-3","https://cdn.jkdesa.com/assets/images/animes/image/shingeki-no-kyojin-season-3.jpg"],"35790":["Tate no Yuusha no Nariagari","7.89","tate-no-yuusha-no-nariagari","https://cdn.jkdesa.com/assets/images/animes/image/tate-no-yuusha-no-nariagari.jpg"],"35838":["Shoujo Shuumatsu Ryokou","8.25","shoujo-shuumatsu-ryokou","https://cdn.jkdesa.com/assets/images/animes/image/shoujo-shuumatsu-ryokou.jpg"],"35839":["Sora yori mo Tooi Basho","8.50","sora-yori-mo-tooi-basho","https://cdn.jkdesa.com/assets/images/animes/image/sora-yori-mo-tooi-basho.jpg"],"35843":["Gintama. Porori-hen","8.51","gintama-porori-hen","https://cdn.jkdesa.com/assets/images/animes/image/gintama-porori-hen.jpg"],"35848":["Promare","7.88","promare","https://cdn.jkdesa.com/assets/images/animes/image/promare.jpg"],"35851":["Sayonara no Asa ni Yakusoku no Hana wo Kazarou","8.40","sayonara-no-asa-ni-yakusoku-no-hana-wo-kazarou","https://cdn.jkdesa.com/assets/images/animes/image/sayonara-no-asa-ni-yakusoku-no-hana-wo-kazarou.jpg"],"36098":["Kimi no Suizou wo Tabetai","8.55","kimi-no-suizou-wo-tabetai","https://cdn.jkdesa.com/assets/images/animes/image/kimi-no-suizou-wo-tabetai.jpg"],"36275":["Natsume Yuujinchou Roku Specials","8.40","","https://cdn.myanimelist.net/images/anime/10/87615.jpg"],"36538":["Natsume Yuujinchou Movie: Utsusemi ni Musubu","8.42","natsume-yuujinchou-movie-utsusemi-ni-musubu","https://cdn.jkdesa.com/assets/images/animes/image/natsume-yuujinchou-movie-utsusemi-ni-musubu.jpg"],"36649":["Banana Fish","8.44","banana-fish","https://cdn.jkdesa.com/assets/images/animes/image/banana-fish.jpg"],"36803":["Servamp Movie: Alice in the Garden","7.24","servamp-movie-alice-in-the-garden","https://cdn.jkdesa.com/assets/images/animes/image/servamp-movie-alice-in-the-garden.jpg"],"36838":["Gintama. Shirogane no Tamashii-hen","8.81","","https://cdn.myanimelist.net/images/anime/12/89603.jpg"],"36862":["Made in Abyss Movie 3: Fukaki Tamashii no Reimei","8.60","made-in-abyss-movie-3-fukaki-tamashii-no-reimei","https://cdn.jkdesa.com/assets/images/animes/image/made-in-abyss-movie-3-fukaki-tamashii-no-reimei.jpg"],"36885":["Saenai Heroine no Sodatekata Fine","8.41","saenai-heroine-no-sodatekata-fine","https://cdn.jkdesa.com/assets/images/animes/image/saenai-heroine-no-sodatekata-fine.jpg"],"36990":["Non Non Biyori Movie: Vacation","8.24","non-non-biyori-movie-vacation","https://cdn.jkdesa.com/assets/images/animes/image/non-non-biyori-movie-vacation.jpg"],"36999":["Zoku Owarimonogatari","8.44","zoku-owarimonogatari","https://cdn.jkdesa.com/assets/images/animes/image/zoku-owarimonogatari.jpg"],"37055":["Youjo Senki Movie","8.22","youjo-senki-movie","https://cdn.jkdesa.com/assets/images/animes/image/youjo-senki-movie.jpg"],"37105":["Grand Blue","8.45","grand-blue","https://cdn.jkdesa.com/assets/images/animes/image/grand-blue.jpg"],"37208":["Mo Dao Zu Shi","8.44","mo-dao-zu-shi","https://cdn.jkdesa.com/assets/images/animes/image/mo-dao-zu-shi.jpg"],"37379":["Chihayafuru 3","8.46","chihayafuru-3","https://cdn.jkdesa.com/assets/images/animes/image/chihayafuru-3.jpg"],"37430":["Tensei shitara Slime Datta Ken","8.12","tensei-shitara-slime-datta-ken","https://cdn.jkdesa.com/assets/images/animes/image/tensei-shitara-slime-datta-ken.jpg"],"37491":["Gintama. Shirogane no Tamashii-hen - Kouhan-sen","8.88","","https://cdn.myanimelist.net/images/anime/1776/96566.jpg"],"37510":["Mob Psycho 100 II","8.78","mob-psycho-100-ii","https://cdn.jkdesa.com/assets/images/animes/image/mob-psycho-100-ii.jpg"],"37515":["Made in Abyss Movie 2: Hourou Suru Tasogare","8.39","","https://cdn.myanimelist.net/images/anime/1336/95168.jpg"],"37521":["Vinland Saga","8.78","vinland-saga","https://cdn.jkdesa.com/assets/images/animes/image/vinland-saga.jpg"],"37675":["Overlord III","7.90","overlord-iii","https://cdn.jkdesa.com/assets/images/animes/image/overlord-iii.jpg"],"37779":["Yakusoku no Neverland","8.46","yakusoku-no-neverland","https://cdn.jkdesa.com/assets/images/animes/image/yakusoku-no-neverland.jpg"],"37965":["Kaze ga Tsuyoku Fuiteiru","8.38","kaze-ga-tsuyoku-fuiteiru","https://cdn.jkdesa.com/assets/images/animes/image/kaze-ga-tsuyoku-fuiteiru.jpg"],"37987":["Violet Evergarden Movie","8.82","violet-evergarden-movie","https://cdn.jkdesa.com/assets/images/animes/image/violet-evergarden-movie.jpg"],"37991":["JoJo no Kimyou na Bouken Part 5: Ougon no Kaze","8.58","","https://cdn.myanimelist.net/images/anime/1882/94989.jpg"],"37999":["Kaguya-sama wa Kokurasetai: Tensai-tachi no Renai Zunousen","8.40","kaguya-sama-wa-kokurasetai-tensai-tachi-no-renai-zunousen","https://cdn.jkdesa.com/assets/images/animes/image/kaguya-sama-wa-kokurasetai-tensai-tachi-no-renai-zunousen.jpg"],"38000":["Kimetsu no Yaiba","8.39","kimetsu-no-yaiba","https://cdn.jkdesa.com/assets/images/animes/image/kimetsu-no-yaiba.jpg"],"38040":["Kono Subarashii Sekai ni Shukufuku wo! Movie: Kurenai Densetsu","8.40","","https://cdn.myanimelist.net/images/anime/1638/119321.jpg"],"38084":["Fate/Grand Order: Zettai Majuu Sensen Babylonia","7.94","fategrand-order-zettai-majuu-sensen-babylonia","https://cdn.jkdesa.com/assets/images/animes/image/fategrand-order-zettai-majuu-sensen-babylonia.jpg"],"38329":["Seishun Buta Yarou wa Yumemiru Shoujo no Yume wo Minai","8.59","seishun-buta-yarou-wa-yumemiru-shoujo-no-yume-wo-minai","https://cdn.jkdesa.com/assets/images/animes/image/seishun-buta-yarou-wa-yumemiru-shoujo-no-yume-wo-minai.jpg"],"38450":["Mo Dao Zu Shi: Xian Yun Pian","8.45","mo-dao-zu-shi-xian-yun-pian","https://cdn.jkdesa.com/assets/images/animes/image/mo-dao-zu-shi-xian-yun-pian.jpg"],"38474":["Yuru Camp△ Season 2","8.49","yuru-camp-season-2","https://cdn.jkdesa.com/assets/images/animes/image/yuru-camp-season-2.jpg"],"38475":["Yuru Camp△ Movie","8.37","yuru-camp-movie","https://cdn.jkdesa.com/assets/images/animes/image/yuru-camp-movie.jpg"],"38524":["Shingeki no Kyojin Season 3 Part 2","9.06","shingeki-no-kyojin-season-3-part-2","https://cdn.jkdesa.com/assets/images/animes/image/shingeki-no-kyojin-season-3-part-2.jpg"],"38668":["Dorohedoro","8.05","dorohedoro","https://cdn.jkdesa.com/assets/images/animes/image/dorohedoro.jpg"],"38680":["Fruits Basket 1st Season","8.20","","https://cdn.myanimelist.net/images/anime/1447/99827.jpg"],"38731":["Diamond no Ace: Act II","8.28","diamond-no-ace-act-ii","https://cdn.jkdesa.com/assets/images/animes/image/diamond-no-ace-act-ii.jpg"],"38826":["Tenki no Ko","8.26","tenki-no-ko","https://cdn.jkdesa.com/assets/images/animes/image/tenki-no-ko.jpg"],"38883":["Haikyuu!! To the Top","8.37","haikyuu-to-the-top","https://cdn.jkdesa.com/assets/images/animes/image/haikyuu-to-the-top.jpg"],"39247":["Kobayashi-san Chi no Maid Dragon S","8.19","kobayashi-san-chi-no-maid-dragon-s","https://cdn.jkdesa.com/assets/images/animes/image/kobayashi-san-chi-no-maid-dragon-s.jpg"],"39468":["Honzuki no Gekokujou: Shisho ni Naru Tame ni wa Shudan wo Erandeiraremasen","7.95","honzuki-no-gekokujou-shisho-ni-naru-tame-ni-wa-shudan-wo-erandeiraremasen","https://cdn.jkdesa.com/assets/images/animes/image/honzuki-no-gekokujou-shisho-ni-naru-tame-ni-wa-shudan-wo-erandeiraremasen.jpg"],"39486":["Gintama: The Final","9.05","","https://cdn.myanimelist.net/images/anime/1245/116760.jpg"],"39535":["Mushoku Tensei: Isekai Ittara Honki Dasu","8.31","mushoku-tensei-isekai-ittara-honki-dasu","https://cdn.jkdesa.com/assets/images/animes/image/mushoku-tensei-isekai-ittara-honki-dasu.jpg"],"39547":["Yahari Ore no Seishun Love Comedy wa Machigatteiru. Kan","8.35","yahari-ore-no-seishun-love-comedy-wa-machigatteiru-kan","https://cdn.jkdesa.com/assets/images/animes/image/yahari-ore-no-seishun-love-comedy-wa-machigatteiru-kan.jpg"],"39551":["Tensei shitara Slime Datta Ken 2nd Season","8.33","tensei-shitara-slime-datta-ken-2nd-season","https://cdn.jkdesa.com/assets/images/animes/image/tensei-shitara-slime-datta-ken-2nd-season.jpg"],"39587":["Re:Zero kara Hajimeru Isekai Seikatsu 2nd Season","8.32","rezero-kara-hajimeru-isekai-seikatsu-2nd-season","https://cdn.jkdesa.com/assets/images/animes/image/rezero-kara-hajimeru-isekai-seikatsu-2nd-season.jpg"],"39592":["Kidou Senshi Gundam: The Origin - Zenya Akai Suisei","8.17","","https://cdn.myanimelist.net/images/anime/1897/100015.jpg"],"39675":["Ling Long: Incarnation","7.59","","https://cdn.myanimelist.net/images/anime/1292/157575.jpg"],"39808":["Non Non Biyori Nonstop","8.35","non-non-biyori-nonstop","https://cdn.jkdesa.com/assets/images/animes/image/non-non-biyori-nonstop.jpg"],"39894":["Hibike! Euphonium 3","8.73","hibike-euphonium-3","https://cdn.jkdesa.com/assets/images/animes/image/hibike-euphonium-3.jpg"],"40028":["Shingeki no Kyojin: The Final Season","8.79","shingeki-no-kyojin-the-final-season","https://cdn.jkdesa.com/assets/images/animes/image/shingeki-no-kyojin-the-final-season.jpg"],"40059":["Golden Kamuy 3rd Season","8.43","golden-kamuy-3rd-season","https://cdn.jkdesa.com/assets/images/animes/image/golden-kamuy-3rd-season.jpg"],"40417":["Fruits Basket 2nd Season","8.52","fruits-basket-2nd-season","https://cdn.jkdesa.com/assets/images/animes/image/fruits-basket-2nd-season.jpg"],"40434":["Mo Dao Zu Shi: Wanjie Pian","8.62","mo-dao-zu-shi-wanjie-pian","https://cdn.jkdesa.com/assets/images/animes/image/mo-dao-zu-shi-wanjie-pian.jpg"],"40456":["Kimetsu no Yaiba Movie: Mugen Ressha-hen","8.53","kimetsu-no-yaiba-movie-mugen-ressha-hen","https://cdn.jkdesa.com/assets/images/animes/image/kimetsu-no-yaiba-movie-mugen-ressha-hen.jpg"],"40591":["Kaguya-sama wa Kokurasetai? Tensai-tachi no Renai Zunousen","8.61","","https://cdn.myanimelist.net/images/anime/1764/106659.jpg"],"40682":["Kingdom 3rd Season","8.85","kingdom-3rd-season","https://cdn.jkdesa.com/assets/images/animes/image/kingdom-3rd-season.jpg"],"40729":["Nomad: Megalo Box 2","8.18","nomad-megalo-box-2","https://cdn.jkdesa.com/assets/images/animes/image/nomad-megalo-box-2.jpg"],"40730":["Tian Guan Cifu","8.40","tian-guan-cifu","https://cdn.jkdesa.com/assets/images/animes/image/tian-guan-cifu.jpg"],"40748":["Jujutsu Kaisen","8.48","","https://cdn.myanimelist.net/images/anime/1171/109222.jpg"],"40776":["Haikyuu!! To the Top Part 2","8.56","","https://cdn.myanimelist.net/images/anime/1453/106768.jpg"],"40787":["Josee to Tora to Sakana-tachi","8.38","josee-to-tora-to-sakana-tachi","https://cdn.jkdesa.com/assets/images/animes/image/josee-to-tora-to-sakana-tachi.jpg"],"40815":["Honzuki no Gekokujou: Shisho ni Naru Tame ni wa Shudan wo Erandeiraremasen 2nd Season","8.06","honzuki-no-gekokujou-shisho-ni-naru-tame-ni-wa-shudan-wo-erandeiraremasen-2nd-season","https://cdn.jkdesa.com/assets/images/animes/image/honzuki-no-gekokujou-shisho-ni-naru-tame-ni-wa-shudan-wo-erandeiraremasen-2nd-season.jpg"],"40834":["Ousama Ranking","8.48","ousama-ranking","https://cdn.jkdesa.com/assets/images/animes/image/ousama-ranking.jpg"],"40911":["Yuukoku no Moriarty","8.17","yuukoku-no-moriarty","https://cdn.jkdesa.com/assets/images/animes/image/yuukoku-no-moriarty.jpg"],"41084":["Made in Abyss: Retsujitsu no Ougonkyou","8.59","made-in-abyss-retsujitsu-no-ougonkyou","https://cdn.jkdesa.com/assets/images/animes/image/made-in-abyss-retsujitsu-no-ougonkyou.jpg"],"41457":["86","8.36","","https://cdn.myanimelist.net/images/anime/1987/117507.jpg"],"41467":["Bleach: Sennen Kessen-hen","8.97","bleach-sennen-kessen-hen","https://cdn.jkdesa.com/assets/images/animes/image/bleach-sennen-kessen-hen.jpg"],"41487":["Tensei shitara Slime Datta Ken 2nd Season Part 2","8.28","tensei-shitara-slime-datta-ken-2nd-season-part-2","https://cdn.jkdesa.com/assets/images/animes/image/tensei-shitara-slime-datta-ken-2nd-season-part-2.jpg"],"42076":["Inochi no Tabekata","7.72","","https://cdn.myanimelist.net/images/anime/1422/107871.jpg"],"42203":["Re:Zero kara Hajimeru Isekai Seikatsu 2nd Season Part 2","8.42","rezero-kara-hajimeru-isekai-seikatsu-2nd-season-part-2","https://cdn.jkdesa.com/assets/images/animes/image/rezero-kara-hajimeru-isekai-seikatsu-2nd-season-part-2.jpg"],"42290":["Ling Long: Incarnation Part 2","7.83","","https://cdn.myanimelist.net/images/anime/1318/109517.jpg"],"42310":["Cyberpunk: Edgerunners","8.63","cyberpunk-edgerunners","https://cdn.jkdesa.com/assets/images/animes/image/cyberpunk-edgerunners.jpg"],"42429":["Honzuki no Gekokujou: Shisho ni Naru Tame ni wa Shudan wo Erandeiraremasen 3rd Season","8.05","honzuki-no-gekokujou-shisho-ni-naru-tame-ni-wa-shudan-wo-erandeiraremasen-3rd-season","https://cdn.jkdesa.com/assets/images/animes/image/honzuki-no-gekokujou-shisho-ni-naru-tame-ni-wa-shudan-wo-erandeiraremasen-3rd-season.jpg"],"42886":["Ginga Eiyuu Densetsu: Die Neue These - Gekitotsu","8.32","ginga-eiyuu-densetsu-die-neue-these-gekitotsu","https://cdn.jkdesa.com/assets/images/animes/image/ginga-eiyuu-densetsu-die-neue-these-gekitotsu.jpg"],"42894":["Natsume Yuujinchou: Ishi Okoshi to Ayashiki Raihousha","8.17","","https://cdn.myanimelist.net/images/anime/1992/111560.jpg"],"42938":["Fruits Basket: The Final","8.92","fruits-basket-the-final","https://cdn.jkdesa.com/assets/images/animes/image/fruits-basket-the-final.jpg"],"42941":["Uma Musume: Pretty Derby Season 2","8.33","uma-musume-pretty-derby-season-2","https://cdn.jkdesa.com/assets/images/animes/image/uma-musume-pretty-derby-season-2.jpg"],"42985":["Ling Long: Incarnation Middle Chapter","7.62","","https://cdn.myanimelist.net/images/anime/1422/109518.jpg"],"43325":["Yuukoku no Moriarty Part 2","8.29","yuukoku-no-moriarty-part-2","https://cdn.jkdesa.com/assets/images/animes/image/yuukoku-no-moriarty-part-2.jpg"],"43608":["Kaguya-sama wa Kokurasetai: Ultra Romantic","8.94","kaguya-sama-wa-kokurasetai-ultra-romantic","https://cdn.jkdesa.com/assets/images/animes/image/kaguya-sama-wa-kokurasetai-ultra-romantic.jpg"],"44070":["Tian Guan Cifu Special","8.46","tian-guan-cifu-special","https://cdn.jkdesa.com/assets/images/animes/image/tian-guan-cifu-special.jpg"],"44074":["Shiguang Dailiren","8.69","shiguang-dailiren","https://cdn.jkdesa.com/assets/images/animes/image/shiguang-dailiren.jpg"],"44087":["Gintama: The Semi-Final","8.45","","https://cdn.myanimelist.net/images/anime/1694/110521.jpg"],"44090":["Ling Long: Incarnation Final Chapter","7.71","","https://cdn.myanimelist.net/images/anime/1916/114704.jpg"],"44511":["Chainsaw Man","8.41","chainsaw-man","https://cdn.jkdesa.com/assets/images/animes/image/chainsaw-man.jpg"],"45556":["Wu Liuqi: Xuanwu Guo Pian","8.39","wu-liuqi-xuanwu-guo-pian","https://cdn.jkdesa.com/assets/images/animes/image/wu-liuqi-xuanwu-guo-pian.jpg"],"45576":["Mushoku Tensei: Isekai Ittara Honki Dasu Part 2","8.58","","https://cdn.myanimelist.net/images/anime/1028/117777.jpg"],"45649":["The First Slam Dunk","8.70","","https://cdn.myanimelist.net/images/anime/1745/129284.jpg"],"46095":["Vivy: Fluorite Eye's Song","8.37","vivy-fluorite-eyes-song","https://cdn.jkdesa.com/assets/images/animes/image/vivy-fluorite-eyes-song.jpg"],"46102":["Odd Taxi","8.62","odd-taxi","https://cdn.jkdesa.com/assets/images/animes/image/odd-taxi.jpg"],"46422":["Niehime to Kemono no Ou","7.90","niehime-to-kemono-no-ou","https://cdn.jkdesa.com/assets/images/animes/image/niehime-to-kemono-no-ou.jpg"],"47194":["Summertime Render","8.46","summertime-render","https://cdn.jkdesa.com/assets/images/animes/image/summertime-render.jpg"],"47778":["Kimetsu no Yaiba: Yuukaku-hen","8.68","kimetsu-no-yaiba-yuukaku-hen","https://cdn.jkdesa.com/assets/images/animes/image/kimetsu-no-yaiba-yuukaku-hen.jpg"],"47794":["MILGЯAM","8.18","","https://cdn.myanimelist.net/images/anime/1497/112023.jpg"],"47917":["Bocchi the Rock!","8.72","bocchi-the-rock","https://cdn.jkdesa.com/assets/images/animes/image/bocchi-the-rock.jpg"],"48316":["Kage no Jitsuryokusha ni Naritakute!","8.20","kage-no-jitsuryokusha-ni-naritakute","https://cdn.jkdesa.com/assets/images/animes/image/kage-no-jitsuryokusha-ni-naritakute.jpg"],"48411":["Aria the Benedizione","8.00","","https://cdn.myanimelist.net/images/anime/1707/117069.jpg"],"48569":["86 Part 2","8.73","","https://cdn.myanimelist.net/images/anime/1321/117508.jpg"],"48583":["Shingeki no Kyojin: The Final Season Part 2","8.78","shingeki-no-kyojin-the-final-season-part-2","https://cdn.jkdesa.com/assets/images/animes/image/shingeki-no-kyojin-the-final-season-part-2.jpg"],"48820":["Mahou Shoujo Madoka☆Magica Movie 4: Walpurgis no Kaiten","8.13","","https://cdn.myanimelist.net/images/anime/1064/160017.jpg"],"48849":["Sonny Boy","7.87","sonny-boy","https://cdn.jkdesa.com/assets/images/animes/image/sonny-boy.jpg"],"48890":["Ling Long: Incarnation Special","7.70","","https://cdn.myanimelist.net/images/anime/1419/155722.jpg"],"48895":["Overlord IV","8.05","overlord-iv","https://cdn.jkdesa.com/assets/images/animes/image/overlord-iv.jpg"],"49052":["Ao Ashi","8.15","ao-ashi","https://cdn.jkdesa.com/assets/images/animes/image/ao-ashi.jpg"],"49233":["Youjo Senki II","8.09","youjo-senki-ii","https://cdn.jkdesa.com/assets/images/animes/image/youjo-senki-ii.jpg"],"49310":["Fruits Basket: Prelude","8.35","fruits-basket-prelude","https://cdn.jkdesa.com/assets/images/animes/image/fruits-basket-prelude.jpg"],"49387":["Vinland Saga Season 2","8.83","vinland-saga-season-2","https://cdn.jkdesa.com/assets/images/animes/image/vinland-saga-season-2.jpg"],"49413":["Shiguang Dailiren II","8.61","shiguang-dailiren-ii","https://cdn.jkdesa.com/assets/images/animes/image/shiguang-dailiren-ii.jpg"],"49458":["Kono Subarashii Sekai ni Shukufuku wo! 3","8.33","kono-subarashii-sekai-ni-shukufuku-wo-3","https://cdn.jkdesa.com/assets/images/animes/image/kono-subarashii-sekai-ni-shukufuku-wo-3.jpg"],"49521":["Non Non Biyori Nonstop: Bukatsu wo Ganbatta","8.14","","https://cdn.myanimelist.net/images/anime/1984/120788.jpg"],"49590":["Yojouhan Time Machine Blues","8.19","yojouhan-time-machine-blues","https://cdn.jkdesa.com/assets/images/animes/image/yojouhan-time-machine-blues.jpg"],"49701":["Doupo Cangqiong: San Nian Zhi Yue","8.51","","https://cdn.myanimelist.net/images/anime/1029/118861.jpg"],"49721":["Karakai Jouzu no Takagi-san 3","8.35","karakai-jouzu-no-takagi-san-3","https://cdn.jkdesa.com/assets/images/animes/image/karakai-jouzu-no-takagi-san-3.jpg"],"49722":["Karakai Jouzu no Takagi-san Movie","8.39","karakai-jouzu-no-takagi-san-movie","https://cdn.jkdesa.com/assets/images/animes/image/karakai-jouzu-no-takagi-san-movie.jpg"],"49818":["Guimi Zhi Zhu: Xiaochou Pian","8.61","guimi-zhi-zhu-xiaochou-pian","https://cdn.jkdesa.com/assets/images/animes/image/guimi-zhi-zhu-xiaochou-pian.jpg"],"49889":["Tsuki ga Michibiku Isekai Douchuu 2nd Season","7.84","tsuki-ga-michibiku-isekai-douchuu-2nd-season","https://cdn.jkdesa.com/assets/images/animes/image/tsuki-ga-michibiku-isekai-douchuu-2nd-season.jpg"],"49909":["Kotarou wa Hitorigurashi","8.14","kotarou-wa-hitorigurashi","https://cdn.jkdesa.com/assets/images/animes/image/kotarou-wa-hitorigurashi.jpg"],"50160":["Kingdom 4th Season","8.72","kingdom-4th-season","https://cdn.jkdesa.com/assets/images/animes/image/kingdom-4th-season.jpg"],"50172":["Mob Psycho 100 III","8.72","mob-psycho-100-iii","https://cdn.jkdesa.com/assets/images/animes/image/mob-psycho-100-iii.jpg"],"50183":["Blue Giant","8.39","","https://cdn.myanimelist.net/images/anime/1958/132159.jpg"],"50250":["Chiikawa","8.64","","https://cdn.myanimelist.net/images/anime/1783/121944.jpg"],"50265":["Spy x Family","8.40","spy-x-family","https://cdn.jkdesa.com/assets/images/animes/image/spy-x-family.jpg"],"50330":["Bungou Stray Dogs 4th Season","8.41","bungou-stray-dogs-4th-season","https://cdn.jkdesa.com/assets/images/animes/image/bungou-stray-dogs-4th-season.jpg"],"50360":["Mushoku Tensei: Isekai Ittara Honki Dasu - Eris no Goblin Toubatsu","7.77","","https://cdn.myanimelist.net/images/anime/1094/120148.jpg"],"50399":["Tian Guan Cifu Er","8.63","tian-guan-cifu-er","https://cdn.jkdesa.com/assets/images/animes/image/tian-guan-cifu-er.jpg"],"50587":["Gridman Universe","8.03","gridman-universe","https://cdn.jkdesa.com/assets/images/animes/image/gridman-universe.jpg"],"51009":["Jujutsu Kaisen 2nd Season","8.68","jujutsu-kaisen-2nd-season","https://cdn.jkdesa.com/assets/images/animes/image/jujutsu-kaisen-2nd-season.jpg"],"51039":["Doupo Cangqiong: Nian Fan","8.52","","https://cdn.myanimelist.net/images/anime/1419/126374.jpg"],"51179":["Mushoku Tensei II: Isekai Ittara Honki Dasu","8.18","mushoku-tensei-ii-isekai-ittara-honki-dasu","https://cdn.jkdesa.com/assets/images/animes/image/mushoku-tensei-ii-isekai-ittara-honki-dasu.jpg"],"51535":["Shingeki no Kyojin: The Final Season - Kanketsu-hen","8.86","shingeki-no-kyojin-the-final-season-kanketsu-hen","https://cdn.jkdesa.com/assets/images/animes/image/shingeki-no-kyojin-the-final-season-kanketsu-hen.jpg"],"51553":["Tongari Boushi no Atelier","8.46","tongari-boushi-no-atelier","https://cdn.jkdesa.com/assets/images/animes/image/tongari-boushi-no-atelier.jpg"],"51805":["Ginga Eiyuu Densetsu: Die Neue These - Sakubou","8.32","ginga-eiyuu-densetsu-die-neue-these-sakubou","https://cdn.jkdesa.com/assets/images/animes/image/ginga-eiyuu-densetsu-die-neue-these-sakubou.jpg"],"52034":["[Oshi no Ko]","8.52","oshi-no-ko","https://cdn.jkdesa.com/assets/images/animes/image/oshi-no-ko.jpg"],"52107":["Mononoke Movie 1: Karakasa","8.03","","https://cdn.myanimelist.net/images/anime/1903/142810.jpg"],"52186":["Kin no Kuni Mizu no Kuni","7.49","","https://cdn.myanimelist.net/images/anime/1872/131491.jpg"],"52198":["Kaguya-sama wa Kokurasetai: First Kiss wa Owaranai","8.70","kaguya-sama-wa-kokurasetai-first-kiss-wa-owaranai","https://cdn.jkdesa.com/assets/images/animes/image/kaguya-sama-wa-kokurasetai-first-kiss-wa-owaranai.jpg"],"52215":["Chi. Chikyuu no Undou ni Tsuite","8.72","chi-chikyuu-no-undou-ni-tsuite","https://cdn.jkdesa.com/assets/images/animes/image/chi-chikyuu-no-undou-ni-tsuite.jpg"],"52364":["Hirano to Kagiura","7.62","","https://cdn.myanimelist.net/images/anime/1818/134200.jpg"],"52505":["Dark Gathering","7.84","dark-gathering","https://cdn.jkdesa.com/assets/images/animes/image/dark-gathering.jpg"],"52701":["Dungeon Meshi","8.58","dungeon-meshi","https://cdn.jkdesa.com/assets/images/animes/image/dungeon-meshi.jpg"],"52742":["Haikyuu!! Movie: Gomisuteba no Kessen","8.62","haikyuu-movie-gomisuteba-no-kessen","https://cdn.jkdesa.com/assets/images/animes/image/haikyuu-movie-gomisuteba-no-kessen.jpg"],"52976":["Berserk: Ougon Jidai-hen - Memorial Edition","7.92","berserk-ougon-jidai-hen-memorial-edition","https://cdn.jkdesa.com/assets/images/animes/image/berserk-ougon-jidai-hen-memorial-edition.jpg"],"52991":["Sousou no Frieren","9.24","sousou-no-frieren","https://cdn.jkdesa.com/assets/images/animes/image/sousou-no-frieren.jpg"],"53199":["Kidou Senshi Gundam: Suisei no Majo Season 2","7.88","kidou-senshi-gundam-suisei-no-majo-season-2","https://cdn.jkdesa.com/assets/images/animes/image/kidou-senshi-gundam-suisei-no-majo-season-2.jpg"],"53223":["Kingdom 5th Season","8.72","kingdom-5th-season","https://cdn.jkdesa.com/assets/images/animes/image/kingdom-5th-season.jpg"],"53273":["JoJo no Kimyou na Bouken Part 6: Stone Ocean Part 3","8.51","jojo-no-kimyou-na-bouken-part-6-stone-ocean-part-3","https://cdn.jkdesa.com/assets/images/animes/image/jojo-no-kimyou-na-bouken-part-6-stone-ocean-part-3.jpg"],"53410":["Yuru Camp△ Season 3","8.05","yuru-camp-season-3","https://cdn.jkdesa.com/assets/images/animes/image/yuru-camp-season-3.jpg"],"53447":["Tu Bian Yingxiong X","8.65","tu-bian-yingxiong-x","https://cdn.jkdesa.com/assets/images/animes/image/tu-bian-yingxiong-x.jpg"],"53540":["Meitantei Conan Movie 26: Kurogane no Submarine","8.36","","https://cdn.myanimelist.net/images/anime/1138/133101.jpg"],"53998":["Bleach: Sennen Kessen-hen - Ketsubetsu-tan","8.69","bleach-sennen-kessen-hen-ketsubetsu-tan","https://cdn.jkdesa.com/assets/images/animes/image/bleach-sennen-kessen-hen-ketsubetsu-tan.jpg"],"54492":["Kusuriya no Hitorigoto","8.84","kusuriya-no-hitorigoto","https://cdn.jkdesa.com/assets/images/animes/image/kusuriya-no-hitorigoto.jpg"],"54595":["Kage no Jitsuryokusha ni Naritakute! 2nd Season","8.24","kage-no-jitsuryokusha-ni-naritakute-2nd-season","https://cdn.jkdesa.com/assets/images/animes/image/kage-no-jitsuryokusha-ni-naritakute-2nd-season.jpg"],"54857":["Re:Zero kara Hajimeru Isekai Seikatsu 3rd Season","8.41","rezero-kara-hajimeru-isekai-seikatsu-3rd-season","https://cdn.jkdesa.com/assets/images/animes/image/rezero-kara-hajimeru-isekai-seikatsu-3rd-season.jpg"],"54870":["Seishun Buta Yarou wa Randoseru Girl no Yume wo Minai","8.28","seishun-buta-yarou-wa-randoseru-girl-no-yume-wo-minai","https://cdn.jkdesa.com/assets/images/animes/image/seishun-buta-yarou-wa-randoseru-girl-no-yume-wo-minai.jpg"],"54898":["Bungou Stray Dogs 5th Season","8.59","bungou-stray-dogs-5th-season","https://cdn.jkdesa.com/assets/images/animes/image/bungou-stray-dogs-5th-season.jpg"],"55153":["Yuzuki-san Chi no Yonkyoudai.","7.87","yuzuki-san-chi-no-yonkyoudai","https://cdn.jkdesa.com/assets/images/animes/image/yuzuki-san-chi-no-yonkyoudai.jpg"],"55255":["Alien Stage","8.47","","https://cdn.myanimelist.net/images/anime/1524/143502.jpg"],"55318":["Medalist","8.38","medalist","https://cdn.jkdesa.com/assets/images/animes/image/medalist.jpg"],"55690":["Boku no Kokoro no Yabai Yatsu 2nd Season","8.66","boku-no-kokoro-no-yabai-yatsu-season-2","https://cdn.jkdesa.com/assets/images/animes/image/boku-no-kokoro-no-yabai-yatsu-season-2.jpg"],"55772":["Golden Kamuy: Saishuushou","8.41","golden-kamuy-saishuushou","https://cdn.jkdesa.com/assets/images/animes/image/golden-kamuy-saishuushou.jpg"],"55779":["Cocoon: Aru Natsu no Shoujo-tachi yori","7.46","cocoon-aru-natsu-no-shoujo-tachi-yori","https://cdn.jkdesa.com/assets/images/animes/image/cocoon-aru-natsu-no-shoujo-tachi-yori.jpg"],"55791":["[Oshi no Ko] 2nd Season","8.49","oshi-no-ko-2nd-season","https://cdn.jkdesa.com/assets/images/animes/image/oshi-no-ko-2nd-season.jpg"],"55809":["Xian Ni","8.47","","https://cdn.myanimelist.net/images/anime/1289/149708.jpg"],"55823":["Natsume Yuujinchou Shichi","8.57","natsume-yuujinchou-shichi","https://cdn.jkdesa.com/assets/images/animes/image/natsume-yuujinchou-shichi.jpg"],"55866":["Yubisaki to Renren","8.18","yubisaki-to-renren","https://cdn.jkdesa.com/assets/images/animes/image/yubisaki-to-renren.jpg"],"55888":["Mushoku Tensei II: Isekai Ittara Honki Dasu Part 2","8.36","mushoku-tensei-ii-isekai-ittara-honki-dasu-part-2","https://cdn.jkdesa.com/assets/images/animes/image/mushoku-tensei-ii-isekai-ittara-honki-dasu-part-2.jpg"],"56523":["Tunshi Xingkong 3rd Season","8.35","","https://cdn.myanimelist.net/images/anime/1250/138217.jpg"],"56524":["Tunshi Xingkong 4th Season","8.33","","https://cdn.myanimelist.net/images/anime/1335/138907.jpg"],"56538":["Kimi ni Todoke 3rd Season","8.40","kimi-ni-todoke-3rd-season","https://cdn.jkdesa.com/assets/images/animes/image/kimi-ni-todoke-3rd-season.jpg"],"56784":["Bleach: Sennen Kessen-hen - Soukoku-tan","8.66","bleach-sennen-kessen-hen-soukoku-tan","https://cdn.jkdesa.com/assets/images/animes/image/bleach-sennen-kessen-hen-soukoku-tan.jpg"],"57181":["Ao no Hako","8.14","ao-no-hako","https://cdn.jkdesa.com/assets/images/animes/image/ao-no-hako.jpg"],"57334":["Dandadan","8.37","dandadan","https://cdn.jkdesa.com/assets/images/animes/image/dandadan.jpg"],"57362":["Hoshifuru Oukoku no Nina","7.40","hoshifuru-oukoku-no-nina","https://cdn.jkdesa.com/assets/images/animes/image/hoshifuru-oukoku-no-nina.jpg"],"57555":["Chainsaw Man Movie: Reze-hen","9.04","chainsaw-man-movie-reze-hen","https://cdn.jkdesa.com/assets/images/animes/image/chainsaw-man-movie-reze-hen.jpg"],"57647":["Uma Musume: Pretty Derby - Shin Jidai no Tobira","8.63","uma-musume-pretty-derby-shin-jidai-no-tobira","https://cdn.jkdesa.com/assets/images/animes/image/uma-musume-pretty-derby-shin-jidai-no-tobira.jpg"],"57658":["Jujutsu Kaisen: Shimetsu Kaiyuu - Zenpen","8.57","jujutsu-kaisen-shimetsu-kaiyuu-zenpen","https://cdn.jkdesa.com/assets/images/animes/image/jujutsu-kaisen-shimetsu-kaiyuu-zenpen.jpg"],"57779":["Dorohedoro Season 2","8.44","dorohedoro-season-2","https://cdn.jkdesa.com/assets/images/animes/image/dorohedoro-season-2.jpg"],"57864":["Monogatari Series: Off & Monster Season","8.63","monogatari-series-off-monster-season","https://cdn.jkdesa.com/assets/images/animes/image/monogatari-series-off-monster-season.jpg"],"58125":["Look Back","8.60","look-back","https://cdn.jkdesa.com/assets/images/animes/image/look-back.jpg"],"58390":["Yofukashi no Uta Season 2","8.33","yofukashi-no-uta-season-2","https://cdn.jkdesa.com/assets/images/animes/image/yofukashi-no-uta-season-2.jpg"],"58514":["Kusuriya no Hitorigoto 2nd Season","8.90","kusuriya-no-hitorigoto-2nd-season","https://cdn.jkdesa.com/assets/images/animes/image/kusuriya-no-hitorigoto-2nd-season.jpg"],"58567":["Ore dake Level Up na Ken Season 2: Arise from the Shadow","8.48","ore-dake-level-up-na-ken-season-2-arise-from-the-shadow","https://cdn.jkdesa.com/assets/images/animes/image/ore-dake-level-up-na-ken-season-2-arise-from-the-shadow.jpg"],"58788":["Ikoku Nikki","8.70","ikoku-nikki","https://cdn.jkdesa.com/assets/images/animes/image/ikoku-nikki.jpg"],"58913":["Hikaru ga Shinda Natsu","8.02","hikaru-ga-shinda-natsu","https://cdn.jkdesa.com/assets/images/animes/image/hikaru-ga-shinda-natsu.jpg"],"58919":["Hyakuemu.","8.32","hyakuemu","https://cdn.jkdesa.com/assets/images/animes/image/hyakuemu.jpg"],"59001":["Cheng He Titong","7.99","","https://cdn.myanimelist.net/images/anime/1198/153843.jpg"],"59192":["Kimetsu no Yaiba Movie 1: Mugenjou-hen - Akaza Sairai","8.64","kimetsu-no-yaiba-movie-1-mugenjou-hen-akaza-sairai","https://cdn.jkdesa.com/assets/images/animes/image/kimetsu-no-yaiba-movie-1-mugenjou-hen-akaza-sairai.jpg"],"59193":["Mushoku Tensei III: Isekai Ittara Honki Dasu","8.65","mushoku-tensei-iii-isekai-ittara-honki-dasu","https://cdn.jkdesa.com/assets/images/animes/image/mushoku-tensei-iii-isekai-ittara-honki-dasu.jpg"],"59306":["Zhan Shen: Fanchen Shenyu","8.10","","https://cdn.myanimelist.net/images/anime/1514/144274.jpg"],"59408":["Mononoke Movie 2: Hinezumi","8.31","","https://cdn.myanimelist.net/images/anime/1593/147889.jpg"],"59421":["Zutaboro Reijou wa Ane no Moto Konyakusha ni Dekiai sareru","7.37","zutaboro-reijou-wa-ane-no-moto-konyakusha-ni-dekiai-sareru","https://cdn.jkdesa.com/assets/images/animes/image/zutaboro-reijou-wa-ane-no-moto-konyakusha-ni-dekiai-sareru.jpg"],"59571":["Shingeki no Kyojin Movie: Kanketsu-hen - The Last Attack","8.84","shingeki-no-kyojin-movie-kanketsu-hen-the-last-attack","https://cdn.jkdesa.com/assets/images/animes/image/shingeki-no-kyojin-movie-kanketsu-hen-the-last-attack.jpg"],"59636":["Uma Musume: Cinderella Gray","8.57","uma-musume-cinderella-gray","https://cdn.jkdesa.com/assets/images/animes/image/uma-musume-cinderella-gray.jpg"],"59791":["Ruri no Houseki","7.98","ruri-no-houseki","https://cdn.jkdesa.com/assets/images/animes/image/ruri-no-houseki.jpg"],"59833":["Kono Subarashii Sekai ni Shukufuku wo! 3: Bonus Stage","8.13","","https://cdn.myanimelist.net/images/anime/1482/146928.jpg"],"59845":["Kaoru Hana wa Rin to Saku","8.44","kaoru-hana-wa-rin-to-saku","https://cdn.jkdesa.com/assets/images/animes/image/kaoru-hana-wa-rin-to-saku.jpg"],"59897":["Kobayashi-san Chi no Maid Dragon Movie: Samishigariya no Ryuu","8.28","","https://cdn.myanimelist.net/images/anime/1134/148744.jpg"],"59970":["Tensei shitara Slime Datta Ken 4th Season","8.21","tensei-shitara-slime-datta-ken-4th-season","https://cdn.jkdesa.com/assets/images/animes/image/tensei-shitara-slime-datta-ken-4th-season.jpg"],"59978":["Sousou no Frieren 2nd Season","8.83","sousou-no-frieren-2nd-season","https://cdn.jkdesa.com/assets/images/animes/image/sousou-no-frieren-2nd-season.jpg"],"59986":["Grand Blue Season 2","8.49","grand-blue-season-2","https://cdn.jkdesa.com/assets/images/animes/image/grand-blue-season-2.jpg"],"60022":["One Piece Fan Letter","8.99","one-piece-fan-letter","https://cdn.jkdesa.com/assets/images/animes/image/one-piece-fan-letter.jpg"],"60058":["[Oshi no Ko] 3rd Season","8.66","oshi-no-ko-3rd-season","https://cdn.jkdesa.com/assets/images/animes/image/oshi-no-ko-3rd-season.jpg"],"60098":["Boku no Hero Academia: Final Season","8.70","boku-no-hero-academia-final-season","https://cdn.jkdesa.com/assets/images/animes/image/boku-no-hero-academia-final-season.jpg"],"60191":["Cheng He Titong 2nd Season","7.80","","https://cdn.myanimelist.net/images/anime/1663/157036.jpg"],"60489":["Takopii no Genzai","8.73","takopii-no-genzai","https://cdn.jkdesa.com/assets/images/animes/image/takopii-no-genzai.jpg"],"60543":["Dandadan 2nd Season","8.36","dandadan-2nd-season","https://cdn.jkdesa.com/assets/images/animes/image/dandadan-2nd-season.jpg"],"60544":["Nezha Zhi Mo Tong Nao Hai","8.44","","https://cdn.myanimelist.net/images/anime/1616/147002.jpg"],"60557":["Fanren Xiu Xian Zhuan 4th Season","8.51","","https://cdn.myanimelist.net/images/anime/1421/153427.jpg"],"60568":["Jiyi Guanli Ju (2026)","8.71","jiyi-guanli-ju-2026","https://cdn.jkdesa.com/assets/images/animes/image/jiyi-guanli-ju-2026.jpg"],"60570":["Ling Long 2nd Season","8.41","ling-long-2nd-season","https://cdn.jkdesa.com/assets/images/animes/image/ling-long-2nd-season.jpg"],"60636":["Bleach: Sennen Kessen-hen - Kashin-tan","8.76","bleach-sennen-kessen-hen-kashin-tan","https://cdn.jkdesa.com/assets/images/animes/image/bleach-sennen-kessen-hen-kashin-tan.jpg"],"60988":["Tian Guan Cifu Short Films","8.46","tian-guan-cifu-short-films","https://cdn.jkdesa.com/assets/images/animes/image/tian-guan-cifu-short-films.jpg"],"61186":["Kamiina Botan, Yoeru Sugata wa Yuri no Hana","8.11","kamiina-botan-yoeru-sugata-wa-yuri-no-hana","https://cdn.jkdesa.com/assets/images/animes/image/kamiina-botan-yoeru-sugata-wa-yuri-no-hana.jpg"],"61202":["Mononoke Movie 3: Hebigami","8.26","","https://cdn.myanimelist.net/images/anime/1521/156670.jpg"],"61316":["Re:Zero kara Hajimeru Isekai Seikatsu 4th Season","9.05","rezero-kara-hajimeru-isekai-seikatsu-4th-season","https://cdn.jkdesa.com/assets/images/animes/image/rezero-kara-hajimeru-isekai-seikatsu-4th-season.jpg"],"61322":["Dr. Stone: Science Future Part 2","8.50","dr-stone-science-future-part-2","https://cdn.jkdesa.com/assets/images/animes/image/dr-stone-science-future-part-2.jpg"],"61323":["Ao no Hako Season 2","8.29","ao-no-hako-season-2","https://cdn.jkdesa.com/assets/images/animes/image/ao-no-hako-season-2.jpg"],"61335":["Medalist 2nd Season","8.43","medalist-2nd-season","https://cdn.jkdesa.com/assets/images/animes/image/medalist-2nd-season.jpg"],"61469":["Steel Ball Run: JoJo no Kimyou na Bouken","9.00","steel-ball-run-jojo-no-kimyou-na-bouken","https://cdn.jkdesa.com/assets/images/animes/image/steel-ball-run-jojo-no-kimyou-na-bouken.jpg"],"61517":["Kingdom 6th Season","8.66","kingdom-6th-season","https://cdn.jkdesa.com/assets/images/animes/image/kingdom-6th-season.jpg"],"61603":["Ao Ashi Season 2","8.34","ao-ashi-season-2","https://cdn.jkdesa.com/assets/images/animes/image/ao-ashi-season-2.jpg"],"61607":["Shiguang Dailiren III","8.45","shiguang-dailiren-iii","https://cdn.jkdesa.com/assets/images/animes/image/shiguang-dailiren-iii.jpg"],"61903":["Kaguya-sama wa Kokurasetai: Otona e no Kaidan","8.50","kaguya-sama-wa-kokurasetai-otona-e-no-kaidan","https://cdn.jkdesa.com/assets/images/animes/image/kaguya-sama-wa-kokurasetai-otona-e-no-kaidan.jpg"],"61930":["Uma Musume: Cinderella Gray Part 2","8.67","uma-musume-cinderella-gray-part-2","https://cdn.jkdesa.com/assets/images/animes/image/uma-musume-cinderella-gray-part-2.jpg"],"61952":["Luo Xiaohei Zhanji 2","8.67","luo-xiaohei-zhanji-2","https://cdn.jkdesa.com/assets/images/animes/image/luo-xiaohei-zhanji-2.jpg"],"61967":["Black Clover 2nd Season","8.89","black-clover-2nd-season","https://cdn.jkdesa.com/assets/images/animes/image/black-clover-2nd-season.jpg"],"61987":["Kusuriya no Hitorigoto 3rd Season","8.58","kusuriya-no-hitorigoto-3rd-season","https://cdn.jkdesa.com/assets/images/animes/image/kusuriya-no-hitorigoto-3rd-season.jpg"],"62276":["Guimi Zhi Zhu Specials","8.67","","https://cdn.myanimelist.net/images/anime/1211/157100.jpg"],"62277":["Gintama Movie 3: Yoshiwara Daienjou","8.76","gintama-movie-3-yoshiwara-daienjou","https://cdn.jkdesa.com/assets/images/animes/image/gintama-movie-3-yoshiwara-daienjou.jpg"],"62340":["Guangyin Zhi Wai","8.46","","https://cdn.myanimelist.net/images/anime/1628/153418.jpg"],"62582":["Seishun Buta Yarou wa Dear Friend no Yume wo Minai","8.60","","https://cdn.myanimelist.net/images/anime/1286/159781.jpg"],"62896":["Chou Kaguya-hime!","8.43","chou-kaguya-hime","https://cdn.jkdesa.com/assets/images/animes/image/chou-kaguya-hime.jpg"],"62927":["Fangkai Nage Nuwu","8.18","fangkai-nage-nuwu","https://cdn.jkdesa.com/assets/images/animes/image/fangkai-nage-nuwu.jpg"],"62936":["Toumei na Yoru ni Kakeru Kimi to, Me ni Mienai Koi wo Shita.","8.43","toumei-na-yoru-ni-kakeru-kimi-to-me-ni-mienai-koi-wo-shita","https://cdn.jkdesa.com/assets/images/animes/image/toumei-na-yoru-ni-kakeru-kimi-to-me-ni-mienai-koi-wo-shita.jpg"],"63011":["Chiikawa Movie: Ningyo no Shima no Himitsu","8.17","","https://cdn.myanimelist.net/images/anime/1761/157085.jpg"],"63019":["Prism Rondo","8.44","prism-rondo","https://cdn.jkdesa.com/assets/images/animes/image/prism-rondo.jpg"],"63409":["Doumo, Suki na Hito ni Horegusuri wo Irai sareta Majo desu.","7.76","doumo-suki-na-hito-ni-horegusuri-wo-irai-sareta-majo-desu","https://cdn.jkdesa.com/assets/images/animes/image/doumo-suki-na-hito-ni-horegusuri-wo-irai-sareta-majo-desu.jpg"],"63832":["Seihantai na Kimi to Boku 2nd Season","8.50","seihantai-na-kimi-to-boku-2nd-season","https://cdn.jkdesa.com/assets/images/animes/image/seihantai-na-kimi-to-boku-2nd-season.jpg"],"64483":["Zombie Stage","8.19","","https://cdn.myanimelist.net/images/anime/1562/158735.jpg"],"64534":["Koori no Jouheki 2nd Season","8.45","koori-no-jouheki-2nd-season","https://cdn.jkdesa.com/assets/images/animes/image/koori-no-jouheki-2nd-season.jpg"],"65004":["Yuanshen: Donghua Duanpian","8.08","","https://cdn.myanimelist.net/images/anime/1771/160079.jpg"]},"lists":[["global","Global",["52991","5114","9253","38524","39486","28977","61316","57555","11061","820","9969","15417","61469","60022","34096","41467","43608","4181","918","28851","2904","42938","58514","19","35180","61967","15335","37491","35247","51535","40682","54492","59571","2921","59978","49387","32281","37987","36838","40028","263","31758","37510","48583","37521","32935","199","60636","62277","17074"]],["seinen","Seinen",["61469","43608","19","35180","40682","49387","37521","53223","52215","50160","24701","52198","21939","61930","61517","60058","457","22135","40591","33","54898","52701","28957","59636","21329","52034","801","61903","59986","55791","12431","30276","51553","6114","37105","57779","61335","40059","35737","24687","467","55772","50330","37999","35557","50183","55318","31646","185","39808"]],["shounen","Shounen",["52991","5114","38524","39486","28977","57555","11061","15417","9969","61469","60022","34096","41467","28851","918","61967","15335","37491","51535","59571","59978","2921","36838","40028","48583","263","32935","62277","60636","60489","21","60098","45649","53998","44","51009","47778","245","5258","56784","55690","35760","59192","23273","52742","1535","28891","19647","58125","37991"]],["shoujo","Shoujo",["42938","11665","34591","877","55823","10379","32983","5300","40417","36649","36538","30709","36275","56538","338","49310","20651","34534","4081","10408","25681","585","372","38680","232","55866","42894","33323","853","14713","30370","18661","1486","4722","1974","25013","2034","6045","1914","7054","9656","996","31173","122","532","795","46422","35222","28297","55153"]],["josei","Josei",["58788","33095","28735","37379","14397","10162","12531","1698","5690","1142","10800","4477","8129","16","11113","322","12815","8038","63409","13119","644","52364","13117","10350","25801","9065","8190","52186","55779","1029","242","13349","3392","13115","1579","57362","6187","59421","35645","130","10178","131","6895","3965","326","13585","36803","19251","33726","5525"]],["accion","Acción",["5114","38524","39486","28977","57555","11061","15417","9969","61469","60022","34096","41467","918","61967","15335","37491","51535","40682","59571","49387","36838","40028","48583","37521","37510","31758","62277","60636","1","53223","50172","50160","21","60568","60098","53998","44","51009","47778","62276","164","61517","56784","53447","35760","59192","50399","42310","33050","40434"]],["aventura","Aventura",["52991","5114","11061","61469","60022","41467","59978","49387","37521","199","60636","24701","21","53998","21939","61952","431","164","56784","59193","2001","457","50399","40434","34599","33","36862","41084","52701","45576","37991","28957","21329","51039","205","60557","53273","49701","31933","61322","35839","58567","40834","55809","62340","60988","44070","38450","37208","36649"]],["comedia","Comedia",["39486","28977","15417","9969","34096","43608","918","15335","37491","35247","36838","37510","62277","17074","50172","47917","52198","245","55690","57864","40591","52701","7785","7472","205","35843","12365","63832","61903","61322","35839","59986","32182","12431","30276","10165","30654","44087","37105","31181","60544","57779","36999","36885","34612","33255","30709","21899","50265","38040"]],["drama","Drama",["52991","5114","9253","38524","61316","39486","820","28851","4181","42938","2904","58514","19","35180","51535","59571","54492","59978","49387","2921","37987","32281","40028","48583","37521","60489","48569","39894","52215","1575","58788","52198","33352","44074","33095","44","61952","61930","431","60058","59193","35760","23273","50399","22135","46102","40434","34599","49413","33"]],["fantasia","Fantasía",["52991","5114","61316","57555","11061","60022","61967","59978","199","21","62276","61952","431","164","59193","50399","33050","40434","34599","49818","33","36862","41084","52701","45576","11741","51039","60557","49701","4282","58567","40834","55809","62340","60988","51553","44070","38450","33049","60544","57779","37208","136","42203","54857","44511","40730","38040","35851","35557"]],["romance","Romance",["43608","4181","42938","17074","52198","44","431","55690","23273","40591","62582","38329","877","36098","7785","40417","12365","63832","61903","4282","37379","64534","63019","59845","62936","36885","30709","56538","37999","49722","40787","14397","5941","5205","338","49721","49310","39547","58390","10030","5081","1210","5341","61323","12531","6594","54870","45","38826","10408"]],["ciencia-ficcion","Ciencia ficción",["9253","39486","28977","15417","9969","820","34096","918","2904","15335","37491","36838","62277","1","60489","48569","1575","2001","42310","34599","4565","36862","7311","41084","3786","32","30484","7472","35843","801","3297","55255","11577","62896","35737","467","60570","21899","37515","30","5","46095","41457","6945","56523","56524","51805","42886","34240","22535"]],["misterio","Misterio",["61469","58514","19","35247","54492","31758","17074","24701","60568","44074","21939","62276","457","57864","46102","40434","34599","49818","49413","36862","7311","54898","41084","61987","28957","31757","7785","21329","801","4282","47194","37779","61607","38450","31181","37208","36999","35737","24687","467","50330","2246","35557","45556","37515","53540","9260","5205","2251","13601"]],["suspense","Suspense",["9253","38524","61316","19","51535","59571","40028","48583","44074","62276","35760","46102","1535","49818","49413","16498","32","3786","30484","437","7785","25777","11981","4282","55255","47194","37779","6114","61607","36649","35737","42203","2246","54857","9756","11979","30","46095","5205","22535","13601","39587","5040","31043","59408","43325","3784","32188","43","31240"]],["psicologico","Psicológico",["9253","61316","19","60489","60568","1535","33","32","3786","437","7785","11981","55255","37779","36649","35737","42203","2246","54857","9756","11979","30","39587","22535","5040","1210","13601","31043","59408","43325","3784","43","31240","61202","440","3002","10271","13125","11977","12115","64483","49590","47794","40911","1889","3701","28223","48820","339","59306"]],["terror","Terror",["33","437","57779","2246","777","22535","59408","61202","13125","12115","64483","47","1889","38668","52107","58913","543","52976","12113","1594","934","52505","42290","12445","22319","978","3603","10083","1281","35120","1571","1462","42076","7724","44090","10218","48890","34544","42985","24765","3713","617","150","228","6904","39675","2012","33519","33520","33253"]],["sobrenatural","Sobrenatural",["61469","41467","42938","35247","37510","31758","60636","17074","50172","24701","53998","51009","47778","21939","56784","457","59192","57864","11665","1535","34591","62582","7311","38329","28957","57658","55823","32983","31757","12355","10379","40456","21329","5300","40417","32182","40748","47194","392","31181","36999","62896","36538","24687","30709","2246","36275","38000","57334","60543"]],["vida-diaria","Vida diaria",["24701","21939","457","50250","11665","34591","28957","55823","32983","12355","10379","21329","5300","38474","3297","36538","24687","36275","38475","22789","39808","20651","34534","10162","4081","2150","59897","34798","35838","36990","39247","29831","23623","63011","42894","962","49909","49521","17739","61186","53410","12189","48411","2563","59791","3167","11239","17549","7465","4772"]],["deportes","Deportes",["2921","263","32935","45649","5258","61930","57647","22135","52742","19647","28891","59636","170","40776","37379","61335","20583","5028","2402","37965","55318","38883","5941","14397","61603","42941","5040","58919","7655","30230","24415","61323","11917","38731","35111","265","264","35110","1842","627","16894","558","3226","40729","34636","10800","49052","57181","9890","29755"]],["mecha","Mecha",["2904","48569","1575","2001","4565","3786","32","801","467","10534","30","41457","10937","3784","43","33051","4107","39592","1382","2581","1566","6336","31251","3927","2951","1096","2449","237","227","50587","82","81","2759","2761","34440","33221","2448","31973","7222","4672","1089","85","34437","73","34438","1088","890","53199","35848","3572"]],["isekai","Isekai",["61316","62276","59193","49818","45576","42203","54857","38040","55888","49458","39551","39587","39535","41487","31240","54595","32937","28805","37055","59970","48316","51179","62927","33674","59833","37430","49233","30831","65004","40815","48895","42429","19815","153","34626","59001","32615","39468","38084","37675","29803","35790","31339","48849","49889","32380","60191","552","50360","35073"]]]};

// Nuestra interfaz para jkanime.net. Vive en una página de texto del mismo sitio (robots.txt), así que
// no se ejecuta ni un script de la web: ni anuncios ni trampas contra el depurador (ADR 0003).
var SITE = 'https://jkanime.net/';
var APP_PATH = '/robots.txt';
var THUMBS = 'https://cdn.jkdesa.com/assets/images/animes/video/image/';
var PER_PAGE = 16; // episodios por tramo, como los entrega la web

var SITE_CSS = [
  'html,body{margin:0;padding:0;background:#15171a;color:#fff;font-family:sans-serif}',
  '#tv-app{padding:24px 56px 80px}',
  '#tv-app h1{font-size:34px;margin:0 0 16px}',
  '#tv-app h2{font-size:26px;margin:24px 0 12px}',
  '#tv-app p{font-size:22px;line-height:1.4;max-width:1300px;color:#ccd}',
  '#tv-app a,#tv-app button,#tv-app input{font-size:22px;color:#fff;background:#24282d;border:0;border-radius:10px;outline:none;text-decoration:none;cursor:pointer}',
  '#tv-app .tv-on{box-shadow:0 0 0 5px #ffb300}',
  '#tv-app input{width:600px;padding:16px 22px;margin:0 16px 8px 0}',
  '.tv-bar a,.tv-bar button{display:inline-block;margin:0 16px 8px 0;padding:16px 26px}',
  '.tv-grid{display:flex;flex-wrap:wrap}',
  '.tv-grid a{display:block;width:420px;margin:0 22px 22px 0;padding:8px}',
  '.tv-grid img{display:block;width:100%;height:236px;object-fit:cover;border-radius:8px;margin-bottom:8px;background:#000}',
  '.tv-grid span{display:block;height:54px;overflow:hidden;line-height:27px}',
  '.tv-tall a{width:250px}',
  '.tv-tall img{height:352px}',
  '#tv-play,.tv-pages{display:flex;flex-wrap:wrap;margin:12px 0}',
  '#tv-play button,#tv-play a,.tv-pages button{margin:0 18px 18px 0;padding:22px 34px}',
  '#tv-play button[data-tv-first]{background:#c2410c;font-weight:bold}',
  '#tv-note{width:100%;font-size:26px;padding:10px 0}',
  '#tv-app .tv-cats a{padding:12px 20px;margin:0 14px 14px 0}',
  '#tv-app .tv-cats a[aria-current]{background:#c2410c;font-weight:bold}',
  '#tv-app .tv-head{display:flex;align-items:center}',
  '#tv-app .tv-head button{margin-left:28px;padding:12px 22px}'
].join('\n');

var LANGS = { 2: 'Latino' };

var current = null; // episodio en pantalla: {anime, number, url, title, image}
var render = 0;     // cambia con cada pantalla: lo que llegue tarde de la anterior se descarta
var cache = {};
var focused = {};   // qué tarjeta estaba marcada en cada pantalla, para volver a ella
var shownHash = '';

function request(url, options) {
  options = options || {};
  options.credentials = 'same-origin';
  return window.fetch(url, options).then(function (r) {
    if (!r.ok) throw new Error(String(r.status));
    return r.text();
  });
}

function getPage(url) {
  if (cache[url]) return window.Promise.resolve(cache[url]);
  return request(url).then(function (html) {
    cache[url] = html;
    return html;
  });
}

function parse(html) {
  return new window.DOMParser().parseFromString(html, 'text/html');
}

function meta(doc, property) {
  var tag = doc.querySelector('meta[property="' + property + '"]');
  return tag ? tag.content : '';
}

function text(node) {
  return node ? node.textContent.trim() : '';
}

function el(tag, parent, content, className) {
  var node = document.createElement(tag);
  if (content) node.textContent = content;
  if (className) node.className = className;
  if (parent) parent.appendChild(node);
  return node;
}

function item(tag, parent, content) {
  var node = el(tag, parent, content);
  node.setAttribute('data-tv', ''); // OK lo pulsa nuestro código, no el navegador de la tele
  return node;
}

function card(parent, hash, image, label) {
  var link = item('a', parent);
  link.href = hash;
  if (/^https:\/\//.test(image || '')) {
    var img = el('img', link);
    img.alt = '';
    img.src = image;
  }
  el('span', link, label);
  return link;
}

function watchHash(anime, number) {
  return '#/ver/' + anime + '/' + number;
}

// Marca la tarjeta en la que se estaba o, si no, la primera.
// `leaveBar`: la lista acaba de llegar y el marco sigue en la barra de arriba solo porque no había otra cosa.
function focusStart(app, leaveBar) {
  var active = document.activeElement;
  if (active && active !== app && app.contains(active) && !(leaveBar && active.closest('.tv-bar'))) return;
  var wanted = focused[shownHash];
  var target = wanted && app.querySelector('a[href="' + wanted + '"]');
  target = target || app.querySelector('[data-tv-first]') || app.querySelector('.tv-grid a, #tv-play button') ||
    app.querySelector('[data-tv]');
  if (target) focusEl(target);
}

function searchBar(app, query) {
  var bar = el('div', app, '', 'tv-bar');
  if (window.location.hash.length > 2) item('a', bar, '⌂ Inicio').href = '#/';
  var input = item('input', bar);
  input.id = 'tv-search';
  input.placeholder = 'Buscar anime…';
  input.value = query || '';
  input.readOnly = true;
  input.onblur = function () { input.readOnly = true; };
  return bar;
}

function search(value) {
  var query = value.trim();
  if (query) window.location.hash = '#/buscar/' + encodeURIComponent(query);
}

function recentList() {
  return cleanRecent(load('tv-recent', []));
}

// «Seguir viendo», con un modo para quitar: se enseñan todos y OK quita el marcado.
function showRecent(app) {
  if (!recentList().length) return;
  var box = el('div', app);
  var removing = false;
  var draw = function (focusAt) {
    box.textContent = '';
    var list = recentList();
    if (!list.length) return focusStart(app);
    var head = el('div', box, '', 'tv-head');
    el('h2', head, removing ? 'Pulsa OK sobre el anime que quieras quitar' : 'Seguir viendo');
    var toggle = item('button', head, removing ? '✓ Listo' : '✕ Quitar animes');
    toggle.id = 'tv-remove';
    toggle.onclick = function () {
      removing = !removing;
      draw(-1);
    };
    var row = el('div', box, '', 'tv-grid');
    row.id = 'tv-recent';
    list.slice(0, removing ? list.length : 4).forEach(function (entry) {
      var episode = parseEpisode(entry.url);
      var link = card(row, watchHash(episode.anime, episode.number), entry.image,
        (removing ? '✕ ' : '') + entry.title + ' · Episodio ' + entry.number);
      var index = row.children.length - 1;
      if (removing) {
        link.onclick = function (e) {
          e.preventDefault();
          save('tv-recent', removeRecent(recentList(), entry.anime));
          draw(index);
        };
      }
    });
    if (focusAt === undefined) return;
    var cards = row.children;
    focusEl(focusAt < 0 ? toggle : cards[Math.min(focusAt, cards.length - 1)]);
  };
  draw();
}

// Mejores puntuados de MyAnimeList. Los datos van dentro de la app (src/listas.js).
function topView(app, key) {
  searchBar(app);
  var selected = MAL.lists.filter(function (l) { return l[0] === key; })[0] || MAL.lists[0];
  el('h2', app, 'Mejor puntuados en MyAnimeList (' + MAL.date + ')');
  var cats = el('div', app, '', 'tv-cats tv-bar');
  MAL.lists.forEach(function (l) {
    var link = item('a', cats, l[1]);
    link.href = '#/top/' + l[0];
    if (l === selected) {
      link.setAttribute('aria-current', 'true');
      link.setAttribute('data-tv-first', '');
    }
  });
  var grid = el('div', app, '', 'tv-grid tv-tall');
  grid.id = 'tv-top';
  selected[2].forEach(function (id, i) {
    var anime = MAL.anime[id]; // [título, nota, ficha en jkanime, portada]
    var hash = anime[2] ? '#/anime/' + anime[2] : '#/buscar/' + encodeURIComponent(searchWords(anime[0]));
    card(grid, hash, anime[3], (i + 1) + '. ★ ' + anime[1] + ' ' + anime[0] + (anime[2] ? '' : ' (buscar)'));
  });
  return window.Promise.resolve(function () {});
}

function homeView(app) {
  var bar = searchBar(app);
  item('a', bar, '★ Mejores por nota').href = '#/top';
  showRecent(app);
  el('h2', app, 'Últimos episodios');
  return getPage(SITE).then(function (html) {
    return function () {
      var grid = el('div', app, '', 'tv-grid');
      var links = parse(html).querySelectorAll('.dir1 a[href]');
      var count = 0;
      for (var i = 0; i < links.length && count < 24; i++) {
        var episode = parseEpisode(links[i].getAttribute('href'));
        if (!episode) continue;
        var img = links[i].querySelector('img');
        card(grid, watchHash(episode.anime, episode.number), img && img.getAttribute('src'),
          text(links[i].querySelector('h5')) + ' · ' + episode.number);
        count++;
      }
      if (!count) el('p', grid, 'No se han podido leer los episodios. Usa el buscador.');
    };
  });
}

function searchView(app, query) {
  searchBar(app, query);
  el('h2', app, 'Resultados de «' + query + '»');
  return getPage(SITE + 'buscar/' + encodeURIComponent(query.replace(/\s+/g, '_'))).then(function (html) {
    return function () {
      var grid = el('div', app, '', 'tv-grid tv-tall');
      var results = parse(html).querySelectorAll('.anime__item');
      for (var i = 0; i < results.length; i++) {
        var link = results[i].querySelector('a[href]');
        var slug = link && /jkanime\.net\/([a-z0-9._-]+)\/?$/i.exec(link.getAttribute('href'));
        if (!slug) continue;
        var pic = results[i].querySelector('[data-setbg]');
        card(grid, '#/anime/' + slug[1], pic && pic.getAttribute('data-setbg'), text(results[i].querySelector('h5')));
      }
      if (!grid.firstChild) el('p', grid, 'Sin resultados.');
    };
  });
}

function loadEpisodes(anime, id, token, page) {
  return request(SITE + 'ajax/episodes/' + id + '/' + page, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Requested-With': 'XMLHttpRequest' },
    body: '_token=' + encodeURIComponent(token)
  }).then(JSON.parse);
}

function animeView(app, anime) {
  searchBar(app);
  // Sin caché: la clave de la página caduca con la sesión.
  return request(SITE + anime + '/').then(function (html) {
    return function () {
      var doc = parse(html);
      var id = /ajax\/episodes\/(\d+)/.exec(html);
      var token = doc.querySelector('meta[name="csrf-token"]');
      el('h1', app, text(doc.querySelector('.anime_info h3')) || anime);
      el('p', app, text(doc.querySelector('.anime_info p.scroll')).slice(0, 320));
      var pages = el('div', app, '', 'tv-pages');
      var grid = el('div', app, '', 'tv-grid');
      grid.id = 'tv-episodes';
      if (!id || !token) return el('p', grid, 'No se ha podido leer la lista de episodios.');
      var seen = cleanRecent(load('tv-recent', [])).filter(function (e) { return e.anime === anime; })[0];
      var wanted = 0;
      var first = true;
      var show = function (page) {
        var mine = wanted = page;
        var screen = render;
        return loadEpisodes(anime, id[1], token.content, page).then(function (result) {
          if (screen !== render || mine !== wanted) return;
          grid.textContent = '';
          result.data.forEach(function (e) {
            card(grid, watchHash(anime, e.number), e.image ? THUMBS + e.image : '', 'Episodio ' + e.number);
          });
          if (!pages.firstChild && result.total > PER_PAGE) {
            var add = function (n) {
              var last = Math.min(n * PER_PAGE, result.total);
              item('button', pages, ((n - 1) * PER_PAGE + 1) + ' - ' + last).onclick = function () { show(n); };
            };
            for (var n = 1; n <= Math.ceil(result.total / PER_PAGE); n++) add(n);
          }
          focusStart(app, first);
          first = false;
        }).catch(function () {
          if (screen === render) grid.textContent = 'No se ha podido cargar. Vuelve atrás y entra otra vez.';
        });
      };
      show(seen ? Math.ceil(seen.number / PER_PAGE) : 1);
    };
  });
}

function episodeView(app, route) {
  var url = SITE + route.anime + '/' + route.number + '/';
  searchBar(app);
  return getPage(url).then(function (html) {
    return function () {
      var doc = parse(html);
      current = {
        anime: route.anime, number: route.number, url: url, image: meta(doc, 'og:image'),
        title: meta(doc, 'og:title').replace(/\s+\d+\s+Sub Español.*$/i, '') || route.anime
      };
      nextPromise = null;
      el('h1', app, current.title + ' · Episodio ' + current.number);
      var sources = episodeSources(html, function (value) { return window.atob(value); });
      var panel = buildPlayPanel(app, sources);
      var list = item('a', panel, '☰ Todos los episodios');
      list.href = '#/anime/' + current.anime;
      if (!sources.length) say(panel, 'Este episodio no tiene ningún servidor que funcione aquí.');
      else if (route.auto) autoPlay(panel, sources);
    };
  });
}

function show() {
  var hash = window.location.hash;
  var route = appRoute(hash);
  var app = document.getElementById('tv-app');
  var screen = ++render;
  if (cancelAutoPlay) cancelAutoPlay();
  closeStage();
  current = null;
  shownHash = hash.replace(/\/auto$/, '');
  app.textContent = '';
  window.scrollTo(0, 0);
  var pending = el('p', null, 'Cargando…');
  var loading = route.view === 'search' ? searchView(app, route.query)
    : route.view === 'top' ? topView(app, route.list)
    : route.view === 'anime' ? animeView(app, route.anime)
      : route.view === 'episode' ? episodeView(app, route) : homeView(app);
  app.appendChild(pending);
  loading.then(function (fill) {
    if (screen !== render) return;
    app.removeChild(pending);
    fill();
    focusStart(app);
  }).catch(function () {
    if (screen !== render) return;
    pending.textContent = 'No se ha podido cargar. ';
    item('button', pending, 'Reintentar').onclick = show;
    focusStart(app);
  });
}

function say(panel, message) {
  var note = document.getElementById('tv-note');
  if (!note) note = el('div', panel);
  note.id = 'tv-note';
  note.textContent = message;
}

function playDesu(source, panel, resume) {
  // El motivo va en pantalla: en la tele no hay otra forma de saberlo (basta una foto).
  var fail = function (why) {
    say(panel, 'Desu no arranca (' + why + '). Prueba otra vez o elige MP4Upload.');
  };
  var s = openStage({ key: '/' + current.anime + '/' + current.number + '/', resume: resume, onFail: fail, onEnded: goToNext });
  var page = window.fetch(source.url, { credentials: 'include' }).then(function (response) {
    if (!response.ok) throw new Error('página de Desu: error ' + response.status);
    return response.text();
  });
  window.Promise.all([page, loadHls()])
    .then(function (results) {
      var url = streamUrl(results[0]);
      if (!url) throw new Error('página de Desu sin vídeo');
      if (!window.Hls) addReason(s, 'hls.js no carga');
      startStage(s, url);
    })
    .catch(function (error) {
      if (stage !== s) return;
      addReason(s, error.message);
      failStage(s);
    });
}

function addButton(panel, label, onClick) {
  var button = item('button', panel, label);
  button.type = 'button';
  button.addEventListener('click', function () {
    if (cancelAutoPlay) cancelAutoPlay();
    rememberEpisode();
    onClick();
  });
  return button;
}

function buildPlayPanel(app, sources) {
  var panel = el('div', app);
  panel.id = 'tv-play';
  var resume = resumeAt(load(positionKey('/' + current.anime + '/' + current.number + '/'), 0), NaN);
  var first = null;
  var chosen = null;
  sources.forEach(function (source) {
    var label = (LANGS[source.lang] ? LANGS[source.lang] + ' · ' : '') +
      (source.type === 'desu' ? 'máxima calidad' : 'reserva MP4Upload');
    var button = addButton(panel, '▶ ' + (first ? '' : 'Reproducir · ') + label, function () {
      if (source.type === 'desu') playDesu(source, panel, 0);
      else window.location.href = source.url;
    });
    if (first) return;
    first = chosen = button;
    if (resume && source.type === 'desu') {
      chosen = addButton(panel, '⏵ Seguir desde ' + formatTime(resume), function () { playDesu(source, panel, resume); });
    }
  });
  if (chosen) chosen.setAttribute('data-tv-first', '');
  var screen = render;
  findNext(function (url) {
    if (screen !== render) return;
    var next = parseEpisode(url);
    item('a', panel, 'Siguiente episodio ▶▶').href = watchHash(next.anime, next.number);
  });
  return panel;
}

function rememberEpisode() {
  save('tv-recent', addRecent(cleanRecent(load('tv-recent', [])), {
    anime: current.anime, number: current.number, url: current.url,
    title: current.title, image: current.image, when: Date.now()
  }, 12));
}

var nextPromise;
// El siguiente puede no existir todavía (último emitido): la web responde 404.
function findNext(callback) {
  var url = nextEpisodeUrl(current.url);
  if (!nextPromise) {
    nextPromise = getPage(url).then(function () { return url; }).catch(function () { return ''; });
  }
  nextPromise.then(function (found) { if (found) callback(found); });
}

var cancelAutoPlay;
// Al acabar: cuenta atrás en la misma página y se abre el siguiente, que arranca solo.
function goToNext() {
  var panel = document.getElementById('tv-play');
  var screen = render;
  findNext(function (url) {
    if (screen !== render) return;
    var next = parseEpisode(url);
    var left = 8;
    var tick = function () {
      say(panel, 'Siguiente episodio en ' + left + ' s · cualquier tecla: cancelar');
      if (left-- <= 0) {
        cancelAutoPlay();
        window.location.replace(watchHash(next.anime, next.number) + '/auto');
      }
    };
    var timer = setInterval(tick, 1000);
    cancelAutoPlay = function () {
      clearInterval(timer);
      say(panel, '');
      cancelAutoPlay = null;
    };
    tick();
  });
}

function autoPlay(panel, sources) {
  // Sin la marca, volver atrás a esta pantalla no arranca otra vez el vídeo.
  window.history.replaceState(null, '', watchHash(current.anime, current.number));
  if (sources[0].type !== 'desu') return;
  rememberEpisode();
  playDesu(sources[0], panel, 0);
}


function startSite() {
  // Cualquier otra página de la web ejecutaría sus anuncios: se corta y se va a la nuestra.
  if (window.location.pathname !== APP_PATH) {
    window.stop();
    window.location.replace(APP_PATH);
    return;
  }
  addStyle(SITE_CSS + '\n' + STAGE_CSS);
  document.addEventListener('keydown', onSiteKey, true);
  var ready = function () {
    document.body.textContent = '';
    el('div', document.body).id = 'tv-app';
    window.addEventListener('hashchange', show);
    show();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready);
  else ready();
}

(function start() {
  var kind = pageKind(window.location.hostname);
  if (kind === 'tizenbrew') {
    // Un iframe sin dominio (about:blank) también puede abrir ventanas.
    if (window !== window.top && !window.location.hostname) blockPopups();
    return;
  }
  blockPopups();
  enforceCsp(kind);
  if (kind === 'site') {
    if (window !== window.top) return;
    startSite();
  } else {
    defuseDebuggerTraps();
    startPlayerPage(); // también en iframes: ahí puede estar el vídeo
  }
})();

})();
