(function () {
/* MOVAYAKO 1.0.2 — app única: passageiro («Quero viajar») e parceiro («Quero conduzir»).
 * Fala com o Supabase do painel (chave anon + JWT do utilizador + RLS + RPC).
 * Mapa: MapLibre GL + mosaicos vectoriais OpenFreeMap (uso comercial permitido, sem chave).
 * Moradas: lista local de lugares (OpenStreetMap, ODbL) + Photon com atraso e cache.
 * Percurso: OpenRouteService se houver chave; senão linha recta × 1,3 (estimativa). */
'use strict';
var VERSION = '1.1.7';
var $ = function (s, r) { return (r || document).querySelector(s); };
var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); };
var LS = {
  get: function (k, d) { try { var v = localStorage.getItem('mv_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set: function (k, v) { try { if (v == null) localStorage.removeItem('mv_' + k); else localStorage.setItem('mv_' + k, JSON.stringify(v)); } catch (e) {} }
};
var NATIVE = window.MovaNative || null;
var IS_BUNDLED = location.hostname === 'appassets.androidplatform.net';
var IS_APK = IS_BUNDLED || !!NATIVE || /MOVAYAKO-Android/.test(navigator.userAgent);
var IS_IOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
var IS_STANDALONE = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;

/* ---------------- configuração ---------------- */
function loadConfig() {
  var c = {}, d = window.MOVAYAKO_DEFAULT_CONFIG || {}, k;
  for (k in d) c[k] = d[k];
  var srv = window.__MOVA_CONFIG__;
  if (srv && srv.supabaseUrl && srv.supabaseAnonKey) { c.supabaseUrl = srv.supabaseUrl; c.supabaseAnonKey = srv.supabaseAnonKey; c.fromServer = true; }
  var o = LS.get('cfg', null);
  if (o) for (k in o) if (o[k] !== '' && o[k] != null) c[k] = o[k];
  c.supabaseUrl = (c.supabaseUrl || '').replace(/\/+$/, '');
  return c;
}
var CFG = loadConfig();

/* ---------------- textos ---------------- */
var CAT = {
  mova_car: { nome: 'Carro', desc: 'Conforto até 4 pessoas', speed: 24 },
  mova_moto: { nome: 'Moto', desc: 'Rápido, 1 passageiro', speed: 28 },
  mova_txopela: { nome: 'Txopela', desc: 'Económico, até 3 pessoas', speed: 20 }
};
var CATS = ['mova_car', 'mova_moto', 'mova_txopela'];
var PAY = { dinheiro: 'Numerário', mpesa: 'M-Pesa', emola: 'e-Mola', mkesh: 'mKesh' };
var DOC_LABEL = {
  bilhete_identidade: 'Bilhete de Identidade (BI)', carta_conducao: 'Carta de condução', livrete: 'Livrete do veículo',
  titulo_propriedade: 'Título de propriedade', seguro: 'Seguro do veículo', inspeccao: 'Inspecção do veículo',
  registo_criminal: 'Registo criminal', foto_perfil: 'Fotografia do parceiro (rosto)', foto_veiculo: 'Fotografia do veículo',
  outro: 'Licença municipal de transporte'
};
var DOCS = {
  mova_car: [['bilhete_identidade', 1], ['carta_conducao', 1, 'Categoria B'], ['livrete', 1], ['seguro', 1], ['inspeccao', 1], ['foto_perfil', 1], ['foto_veiculo', 1, 'Frente com matrícula visível']],
  mova_moto: [['bilhete_identidade', 1], ['carta_conducao', 1, 'Categoria A ou A1'], ['livrete', 1], ['seguro', 1], ['inspeccao', 1], ['foto_perfil', 1], ['foto_veiculo', 1, 'Com matrícula visível']],
  mova_txopela: [['bilhete_identidade', 1], ['carta_conducao', 1], ['livrete', 1], ['seguro', 1], ['inspeccao', 1], ['foto_perfil', 1], ['foto_veiculo', 1, 'Com matrícula visível'], ['outro', 0, 'Se o município exigir']]
};
var DOC_STATUS = { pendente: ['Enviado', 'y'], em_analise: ['Em análise', 'y'], aprovado: ['Aprovado', 'ok'], rejeitado: ['Rejeitado', 'red'], expirado: ['Expirado', 'red'] };
var TRIP_STATUS = {
  solicitada: 'Pedido criado', procura_motorista: 'À procura de parceiro', aceite: 'Parceiro a caminho',
  motorista_a_caminho: 'Parceiro a caminho', motorista_chegou: 'O parceiro chegou', passageiro_recolhido: 'Em viagem',
  em_andamento: 'Em viagem', concluida: 'Concluída', cancelada: 'Cancelada', sem_motorista: 'Sem parceiro disponível', expirada: 'Expirada'
};
var STEP = { procura_motorista: 1, aceite: 2, motorista_a_caminho: 2, motorista_chegou: 3, passageiro_recolhido: 4, em_andamento: 4, concluida: 5 };
var ACTIVE = ['aceite', 'motorista_a_caminho', 'motorista_chegou', 'passageiro_recolhido', 'em_andamento'];
var FINAL = ['concluida', 'cancelada', 'sem_motorista', 'expirada'];
function blockerText(b) {
  var m = {
    motorista_pendente: 'Registo à espera de aprovação da MOVAYAKO', motorista_rejeitado: 'Registo rejeitado — contacte a MOVAYAKO',
    motorista_suspenso: 'Conta suspensa', motorista_bloqueado: 'Conta bloqueada', sem_veiculo_activo: 'Sem veículo activo',
    veiculo_pendente: 'Veículo por submeter', veiculo_em_analise: 'Veículo em análise', veiculo_rejeitado: 'Veículo rejeitado',
    veiculo_inactivo: 'Veículo inactivo', veiculo_de_outro_motorista: 'Veículo associado a outro parceiro',
    inspeccao_expirada: 'Inspecção do veículo expirada', seguro_expirado: 'Seguro do veículo expirado'
  };
  if (m[b]) return m[b];
  if (/^documento_em_falta:/.test(b)) return 'Documento em falta ou expirado: ' + (DOC_LABEL[b.split(':')[1]] || b.split(':')[1]);
  return b;
}
var LOGO_SVG = '<svg viewBox="0 0 32 32" fill="none"><path d="M5 25V8.5c0-.8 1-1.2 1.6-.6L16 17.5l9.4-9.6c.6-.6 1.6-.2 1.6.6V25" stroke="#fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="16" cy="26" r="2.4" fill="#FFD400"/></svg>';
function logoHtml(id) { return '<div class="logo" ' + (id ? 'id="' + id + '"' : '') + '><div class="mk">' + LOGO_SVG + '</div><div class="tx">MOVA<b>YAKO</b></div></div>'; }
function mzn(v) {
  if (v == null || v === '' || isNaN(Number(v))) return '—';
  var n = Math.round(Number(v) * 100) / 100, neg = n < 0; n = Math.abs(n);
  var int = Math.floor(n), dec = Math.round((n - int) * 100);
  var s = String(int).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
  return (neg ? '−' : '') + s + (dec ? ',' + (dec < 10 ? '0' : '') + dec : '') + '\u00a0MT';
}
function parseTs(s) {
  if (!s) return null; if (s instanceof Date) return s;
  var t = String(s).replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1').replace(/([+-]\d\d)$/, '$1:00');
  var d = new Date(t); return isNaN(d) ? null : d;
}
var TZ = 'Africa/Maputo';
function km(m) { return m == null ? '—' : (m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(1).replace('.', ',') + ' km'); }
function nv(n, um, varios) { return n + ' ' + (n == 1 ? um : varios); }
function mins(s) { return s == null ? '—' : Math.max(1, Math.round(s / 60)) + ' min'; }
function dt(s) {
  var d = parseTs(s); if (!d) return '';
  try { return d.toLocaleDateString('pt-PT', { day: '2-digit', month: 'short', timeZone: TZ }) + ' ' + d.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit', timeZone: TZ }); }
  catch (e) { var m = new Date(d.getTime() + 2 * 3600e3); var p = function (x) { return (x < 10 ? '0' : '') + x; }; return p(m.getUTCDate()) + '/' + p(m.getUTCMonth() + 1) + ' ' + p(m.getUTCHours()) + ':' + p(m.getUTCMinutes()); }
}
function initials(n) { return String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(function (x) { return x[0]; }).join('').toUpperCase(); }
function phoneDigits(p) { var d = String(p || '').replace(/\D/g, ''); if (d.length === 9 && /^8[2-7]/.test(d)) d = '258' + d; return d; }
function accountPhone() { var u = API.session && API.session.user; var md = (u && u.user_metadata) || {}; var p = md.phone || (u && u.phone) || ''; if (!p && u && u.email && /^\d{12}@/.test(u.email)) p = '+' + u.email.split('@')[0]; return p ? '+' + phoneDigits(p) : ''; }
function phoneValid(p) { return /^2588[2-7]\d{7}$/.test(phoneDigits(p)); }
function haversine(a, b) {
  var R = 6371000, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.asin(Math.sqrt(x));
}
function bearing(a, b) {
  var r = Math.PI / 180, y = Math.sin((b.lon - a.lon) * r) * Math.cos(b.lat * r);
  var x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lon - a.lon) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}
function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); }

/* ---------------- UI utilitários ---------------- */
var toastT;
function toast(msg, err) {
  var t = $('#toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.className = 'toast' + (err ? ' err' : ''); t.textContent = msg; t.style.display = 'block';
  clearTimeout(toastT); toastT = setTimeout(function () { t.style.display = 'none'; }, err ? 5200 : 3000);
}
function busy(btn, on) {
  if (!btn) return;
  if (on) { btn.dataset.html = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spinner' + (btn.classList.contains('ghost') || btn.classList.contains('line') ? ' dk' : '') + '"></span>'; }
  else { btn.disabled = false; if (btn.dataset.html) btn.innerHTML = btn.dataset.html; }
}
function modal(html, onMount) {
  closeModal();
  var m = document.createElement('div'); m.className = 'modal'; m.id = 'modal';
  m.innerHTML = '<div class="box">' + html + '</div>';
  m.addEventListener('click', function (e) { if (e.target === m) closeModal(); });
  document.body.appendChild(m); if (onMount) onMount(m); return m;
}
function closeModal() { var m = $('#modal'); if (m) m.remove(); }
function errMsg(e) {
  var m = (e && (e.message || e.msg || e.error_description || e.error)) || String(e);
  var map = [
    [/User is banned|user_banned/i, 'Esta conta foi bloqueada pela MOVAYAKO. Se acha que é um engano, contacte a MOVAYAKO.'],
    [/Invalid login credentials/i, 'Telefone ou palavra-passe incorrectos.'],
    [/User already registered|already been registered/i, 'Este número já tem conta. Use «Entrar».'],
    [/Email not confirmed/i, 'Conta criada mas por confirmar. A administração tem de desligar «Confirm email» no Supabase.'],
    [/Password should be at least|weak password/i, 'A palavra-passe tem de ter pelo menos 8 caracteres.'],
    [/Signups not allowed/i, 'Os registos estão desactivados no servidor.'],
    [/Token has expired or is invalid|otp_expired/i, 'Código inválido ou expirado.'],
    [/rate limit|too many/i, 'Demasiadas tentativas. Aguarde um pouco.'],
    [/Failed to fetch|NetworkError|Load failed|network/i, 'Sem ligação à Internet ou servidor indisponível.'],
    [/JWT expired|invalid JWT|JWSError|refresh_token_not_found|Invalid Refresh Token|session_not_found/i, 'A sessão expirou. Entre novamente.'],
    [/permission denied/i, 'Sem permissão para esta operação.'],
    [/Could not find the function|PGRST202/i, 'O servidor ainda não tem esta função (actualização pendente).'],
    [/Sem tarifa activa/i, 'Ainda não há tarifa activa para esta modalidade nesta cidade.'],
    [/Origem fora da área/i, 'A partida está fora das cidades servidas pela MOVAYAKO.'],
    [/Cotação expirada/i, 'O preço expirou: peça nova estimativa.']
  ];
  for (var i = 0; i < map.length; i++) if (map[i][0].test(m)) return map[i][1];
  return m;
}

/* ---------------- Supabase (REST mínimo) ---------------- */
var MISSING = {};   // funções que o servidor ainda não tem (migração mova_102 por aplicar)
var API = {
  session: LS.get('session', null),
  headers: function (auth) {
    var h = { 'apikey': CFG.supabaseAnonKey, 'Content-Type': 'application/json' };
    h.Authorization = 'Bearer ' + (auth && API.session ? API.session.access_token : CFG.supabaseAnonKey);
    return h;
  },
  req: function (method, path, body, auth, extra) {
    if (!CFG.supabaseUrl || !CFG.supabaseAnonKey) return Promise.reject(new Error('Servidor por configurar: mantenha o dedo sobre o logótipo MOVAYAKO para abrir as definições.'));
    var h = API.headers(auth); if (extra) for (var k in extra) h[k] = extra[k];
    return fetch(CFG.supabaseUrl + path, { method: method, headers: h, body: body == null ? undefined : (body instanceof Blob ? body : JSON.stringify(body)) })
      .catch(function (e) { netBanner(false); throw e; })
      .then(function (r) { netBanner(true);
        return r.text().then(function (t) {
          var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { j = t; }
          if (!r.ok) { var err = new Error((j && (j.message || j.msg || j.error_description || j.error)) || ('Erro ' + r.status)); err.status = r.status; err.body = j; err.code = j && j.code; throw err; }
          return j;
        });
      });
  },
  saveSession: function (s) {
    if (s && s.access_token) { if (!s.expires_at) s.expires_at = Math.floor(Date.now() / 1000) + (s.expires_in || 3600); API.session = s; }
    else API.session = null;
    LS.set('session', API.session);
  },
  email: function (phone) { return phoneDigits(phone) + '@' + CFG.authEmailDomain; },
  signUp: function (phone, password, name) {
    return API.req('POST', '/auth/v1/signup', { email: API.email(phone), password: password, data: { full_name: name, phone: '+' + phoneDigits(phone) } })
      .then(function (r) {
        if (r && r.access_token) { API.saveSession(r); return r; }
        if (r && r.session && r.session.access_token) { API.saveSession(r.session); return r; }
        return API.signIn(phone, password);
      });
  },
  signIn: function (phone, password) {
    return API.req('POST', '/auth/v1/token?grant_type=password', { email: API.email(phone), password: password }).then(function (r) { API.saveSession(r); return r; });
  },
  otpSend: function (phone) { return API.req('POST', '/auth/v1/otp', { phone: '+' + phoneDigits(phone), create_user: true }); },
  otpVerify: function (phone, code) { return API.req('POST', '/auth/v1/verify', { type: 'sms', phone: '+' + phoneDigits(phone), token: code }).then(function (r) { API.saveSession(r); return r; }); },
  refreshing: null,
  refresh: function () {
    if (!API.session || !API.session.refresh_token) return Promise.reject(new Error('JWT expired'));
    if (API.refreshing) return API.refreshing;
    API.refreshing = API.req('POST', '/auth/v1/token?grant_type=refresh_token', { refresh_token: API.session.refresh_token })
      .then(function (r) { API.saveSession(r); API.refreshing = null; return r; },
            function (e) { API.refreshing = null; if (e.status === 400 || e.status === 401) { API.saveSession(null); } throw e; });
    return API.refreshing;
  },
  fresh: function () {
    if (API.session && API.session.expires_at && API.session.expires_at - 60 < Date.now() / 1000) return API.refresh();
    return Promise.resolve();
  },
  rpc: function (fn, args, retried) {
    return API.fresh().then(function () { return API.req('POST', '/rest/v1/rpc/' + fn, args || {}, true); })
      .catch(function (e) {
        if (!retried && (e.status === 401 || /JWT expired/i.test(e.message)) && API.session) return API.refresh().then(function () { return API.rpc(fn, args, true); });
        if (!API.session && (e.status === 401 || e.status === 400 || e.status === 403)) {
          setTimeout(function () { if (S.screen !== 'auth') { DRV.stop(); go('auth'); toast('A sessão expirou. Entre novamente.', true); } }, 0);
        }
        throw e;
      });
  },
  // função opcional (só existe com a migração mova_102): devolve FALLBACK se o servidor não a tiver
  rpcOpt: function (fn, args, fallback) {
    if (MISSING[fn]) return Promise.resolve(fallback);
    return API.rpc(fn, args).catch(function (e) {
      if (e.status === 404 || e.code === 'PGRST202' || /Could not find the function|PGRST202/i.test(e.message)) { MISSING[fn] = true; return fallback; }
      throw e;
    });
  },
  table: function (method, path, body) {
    return API.fresh().then(function () { return API.req(method, '/rest/v1/' + path, body, true, method === 'POST' ? { Prefer: 'return=representation' } : null); });
  },
  upload: function (path, file, bucket) {
    return API.fresh().then(function () {
      return API.req('POST', '/storage/v1/object/' + (bucket || CFG.documentsBucket) + '/' + path, file, true, { 'Content-Type': file.type || 'application/octet-stream', 'x-upsert': bucket ? 'false' : 'true' });
    });
  },
  // URL assinado (curta duração) de um ficheiro privado; o servidor só o dá a quem a política de acesso deixa ver
  sign: function (bucket, path, secs) {
    return API.fresh().then(function () {
      return API.req('POST', '/storage/v1/object/sign/' + bucket + '/' + path.split('/').map(encodeURIComponent).join('/'), { expiresIn: secs || 600 }, true);
    }).then(function (r) { var u = r && (r.signedURL || r.signedUrl); if (!u) throw new Error('Sem acesso ao ficheiro'); return CFG.supabaseUrl + '/storage/v1' + (u.charAt(0) === '/' ? u : '/' + u); });
  },
  rpcAnon: function (fn, args) { return API.req('POST', '/rest/v1/rpc/' + fn, args || {}, false); },
  uid: function () { return (API.session && API.session.user && API.session.user.id) || 'x'; },
  logout: function () { var p = API.session ? API.req('POST', '/auth/v1/logout', {}, true).catch(function () {}) : Promise.resolve(); API.saveSession(null); return p; }
};

/* ---------------- estado e navegação ---------------- */
var S = {
  role: LS.get('role', null), profile: null, screen: null, tab: 'inicio',
  pickup: null, dest: null, quotes: null, cat: LS.get('cat', 'mova_car'), pay: LS.get('pay', 'dinheiro'), vfilter: 'all',
  trip: null, poll: null, gpsWatch: null, me: null, lastReport: 0, drv: null, reg: LS.get('reg', {}), follow: true
};
var app = function () { return $('#app'); };
function stopTimers() { if (S.poll) { clearTimeout(S.poll); S.poll = null; } }
function go(screen, opts) {
  stopTimers(); closeModal(); closeSearch(); closeDrawer(); MAPV.destroy(); FLEET.stop();
  S.screen = screen;
  var f = SCREENS[screen]; if (!f) f = SCREENS.escolha;
  try { f(opts || {}); } catch (e) { console.error(e); toast(errMsg(e), true); }
}
function schedule(fn, ms) { stopTimers(); S.poll = setTimeout(fn, ms || CFG.pollSeconds * 1000); }
function page(title, backFn, body) {
  app().innerHTML = '<div class="page"><div class="top">' + (backFn ? '<button class="back" id="hdrBack" aria-label="Voltar">‹</button>' : logoHtml('hdrLogo')) + '<b class="ell">' + esc(title || '') + '</b></div><div class="scroll" id="pg">' + (body || '') + '</div></div>';
  if ($('#hdrBack')) $('#hdrBack').onclick = backFn;
  if ($('#hdrLogo')) longPress($('#hdrLogo'), 1800, function () { go('definicoes'); });
  return $('#pg');
}
function longPress(el, ms, fn) {
  if (!el) return; var t;
  var start = function () { t = setTimeout(fn, ms); }, stop = function () { clearTimeout(t); };
  el.addEventListener('touchstart', start, { passive: true }); el.addEventListener('mousedown', start);
  ['touchend', 'touchcancel', 'mouseup', 'mouseleave'].forEach(function (ev) { el.addEventListener(ev, stop); });
  el.addEventListener('contextmenu', function (e) { e.preventDefault(); });
}
function openExternal(url) {
  if (NATIVE && NATIVE.open) { try { NATIVE.open(url); return; } catch (e) {} }
  window.open(url, '_blank');
}
function shareText(txt, viaWhats) {
  if (viaWhats) return openExternal('https://wa.me/?text=' + encodeURIComponent(txt));
  if (NATIVE && NATIVE.share) { try { NATIVE.share(txt); return; } catch (e) {} }
  if (navigator.share) return navigator.share({ text: txt }).catch(function () {});
  try { navigator.clipboard.writeText(txt).then(function () { toast('Copiado: cole no WhatsApp ou SMS'); }, function () { toast(txt); }); } catch (e) { toast(txt); }
}

/* ---------------- tema claro/escuro + cor de destaque (guardados no telemóvel) ---------------- */
var ACCENTS = {   // nome, cor, cor escura, fundo suave claro, fundo suave escuro
  vermelho: ['Vermelho MOVAYAKO', '#E60023', '#b8001c', '#ffe8ec', '#3a1219'], azul: ['Azul', '#1463ff', '#0b47c2', '#e6eeff', '#0f1d3d'],
  verde: ['Verde', '#0e9f57', '#0a7a43', '#e3f6ec', '#0f2e1f'], laranja: ['Laranja', '#ea6a0a', '#b8520a', '#fff0e5', '#3a220f'],
  roxo: ['Roxo', '#7b3fe4', '#5d2bb3', '#f0e8ff', '#26173f'], rosa: ['Rosa', '#d6246e', '#a81b56', '#fde7f0', '#3a1426']
};
var THEME = {
  pref: function () { return LS.get('theme', 'auto'); },
  dark: function () { var p = THEME.pref(); return p === 'escuro' || (p === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches); },
  accent: function () { return LS.get('accent', 'vermelho'); },
  apply: function () {
    var d = THEME.dark(); document.documentElement.classList.toggle('dark', d);
    var a = ACCENTS[THEME.accent()] || ACCENTS.vermelho, st = document.documentElement.style;
    st.setProperty('--brand', a[1]); st.setProperty('--brand2', a[2]); st.setProperty('--brand-soft', d ? a[4] : a[3]);
    var m = $('meta[name=theme-color]'); if (m) m.setAttribute('content', d ? '#0d0f12' : '#f2f3f5');
  },
  set: function (p) { LS.set('theme', p); THEME.apply(); if (S.screen) go(S.screen); },
  setAccent: function (a) { LS.set('accent', a); THEME.apply(); if (S.screen) go(S.screen); }
};
THEME.apply();
if (window.matchMedia) try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () { if (THEME.pref() === 'auto') { THEME.apply(); } }); } catch (e) {}

/* ---------------- GPS ---------------- */
function locateOnce() {
  return new Promise(function (res) {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition(function (p) { S.gpsErr = null; res({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, heading: p.coords.heading }); },
      function (err) { gpsError(err); res(null); }, { enableHighAccuracy: true, timeout: 9000, maximumAge: 30000 });
  });
}
var GPS_HELP = IS_IOS ? 'Ajustes › Privacidade › Localização: «Durante a utilização».' : 'Ligue o GPS e permita a localização à MOVAYAKO.';
function gpsError(err) {
  S.gpsErr = err && err.code;
  if (err && err.code === 1 && !S.gpsWarned) { S.gpsWarned = true; toast('Sem acesso à localização. ' + GPS_HELP + ' Ou mova o mapa até ao local.', true); }
}
function startWatch(onPos) {
  stopWatch();
  if (!navigator.geolocation) { S.gpsErr = 2; return; }
  S.gpsWatch = navigator.geolocation.watchPosition(function (p) {
    S.gpsErr = null;
    var prev = S.me;
    S.me = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, heading: p.coords.heading, speed: p.coords.speed, ts: Date.now() };
    if ((S.me.heading == null || isNaN(S.me.heading)) && prev && haversine(prev, S.me) > 8) S.me.heading = bearing(prev, S.me);
    if (onPos) onPos(S.me);
  }, gpsError, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
}
function stopWatch() { if (S.gpsWatch != null && navigator.geolocation) navigator.geolocation.clearWatch(S.gpsWatch); S.gpsWatch = null; }
function reportLocation(force) {
  if (!S.me) return Promise.resolve();
  // privacidade: a posição do parceiro só vai para o servidor quando está online ou em viagem (ou ao ficar online)
  if (!force && !(S.drv && (S.drv.is_online || S.drv.active_trip))) return Promise.resolve();
  var iv = ((S.drv && S.drv.location_interval_s) || 5) * 1000;
  if (S.drv && S.drv.active_trip) { var rc = LS.get('rcfg', null); iv = Math.min(iv, Math.max(2, (rc && +rc.rastro_gravar_s) || 3) * 1000); }   // 1.1.3: percurso da viagem mais fino (cofre)
  if (!force && Date.now() - S.lastReport < iv) return Promise.resolve();
  S.lastReport = Date.now();
  var args = { p_lon: S.me.lon, p_lat: S.me.lat };
  if (S.me.heading != null && !isNaN(S.me.heading)) args.p_heading = Math.round(S.me.heading) % 360;
  if (S.me.speed != null && !isNaN(S.me.speed)) args.p_speed_kmh = Math.round(S.me.speed * 3.6);
  if (S.me.acc != null && !isNaN(S.me.acc)) args.p_accuracy_m = Math.round(S.me.acc);
  return API.rpc('app_driver_report_location', args).catch(function (e) {
    if (/PGRST202|Could not find the function/i.test(e.message + JSON.stringify(e.body || ''))) {
      args.p_recorded_at = new Date().toISOString(); return API.rpc('driver_report_location', args);
    }
    throw e;
  }).catch(function (e) { S.lastReport = 0; console.warn('GPS', e.message); });
}


/* ---------------- segurança (1.0.2) ---------------- */
var EMERG = [['👮', 'Polícia', '119'], ['🚑', 'Ambulância', '117'], ['🚒', 'Bombeiros', '198']];   // fonte: INS (ins.gov.mz)
var SAFE = {
  contact: function () { return LS.get('trusted', null); },
  setContact: function (c) { LS.set('trusted', c && c.phone ? c : null); },
  night: function (d) {   // 20h00–05h00, hora de Moçambique
    var h = +new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: TZ }).format(d || new Date());
    return h >= 20 || h < 5;
  },
  shareTrusted: function (txt) {
    var c = SAFE.contact();
    if (c && c.phone) return openExternal('https://wa.me/' + phoneDigits(c.phone) + '?text=' + encodeURIComponent(txt));
    shareText(txt, true);
  },
  // depois de um SOS: envia a posição a cada 20 s durante até 3 h (o painel vê-a no alerta)
  live: null,
  startLive: function (sosId) {
    SAFE.stopLive(); var t0 = Date.now();
    var beat = function () {
      if (Date.now() - t0 > 3 * 3600 * 1000) return SAFE.stopLive();
      SAFE.freshPos().then(function (p) {
        if (!p) return;
        return API.rpcOpt('app_seg_sos_posicao', { p_sos_id: sosId || null, p_lat: p.lat, p_lon: p.lon }, { activo: false, sem_funcao: true }).then(function (r) {
          SAFE.liveCount = (SAFE.liveCount || 0) + 1;
          if (r && r.activo === false) SAFE.stopLive();
        });
      }).catch(function () {});
    };
    SAFE.liveCount = 0; SAFE.live = setInterval(beat, 20000); beat();
  },
  freshPos: function () {   // posição actual (sem cache antiga): num SOS não serve uma posição de há 30 s
    return new Promise(function (res) {
      var fb = function () { res(S.me && S.me.ts && Date.now() - S.me.ts < 15000 ? S.me : null); };
      if (!navigator.geolocation) return fb();
      navigator.geolocation.getCurrentPosition(function (p) { res({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, ts: Date.now() }); }, fb, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
    });
  },
  stopLive: function () { if (SAFE.live) clearInterval(SAFE.live); SAFE.live = null; }
};

/* ---------------- cidades activas (lidas do servidor: app_cidades) ---------------- */
var CITY = {
  list: (window.MOVA_CIDADES || []).slice(),
  tariffs: null,   // { CHIMOIO: { mova_car: {...} } }
  load: function () {
    if (CITY.loaded) return Promise.resolve();
    CITY.loaded = true;
    return Promise.all([
      API.rpcOpt('app_cidades', {}, null).then(function (l) { if (l && l.length) CITY.list = l; }).catch(function () {}),
      API.rpcOpt('app_tarifas_cidades', {}, null).then(function (l) {
        if (!l || !l.length) return; var t = {};
        l.forEach(function (x) { (t[x.cidade] = t[x.cidade] || {})[x.categoria] = x; }); CITY.tariffs = t;
      }).catch(function () {})
    ]);
  },
  // cidade onde está o ponto (raio da cidade); null = fora da área
  at: function (p) {
    if (!p) return null; var best = null, bd = 1e12;
    CITY.list.forEach(function (c) { var d = haversine(p, c); if (d <= c.raio_km * 1000 && d < bd) { bd = d; best = c; } });
    return best;
  },
  nearest: function (p) { var best = null, bd = 1e12; CITY.list.forEach(function (c) { var d = haversine(p, c); if (d < bd) { bd = d; best = c; } }); return best; },
  // tarifa (fallback: tarifa geral de Chimoio aprovada em 16/12/2026)
  tariff: function (code, cat) {
    var t = CITY.tariffs && CITY.tariffs[code] && CITY.tariffs[code][cat];
    if (t) return t;
    // 1.1.4 (26/12/2026): mínimo cobre o 1.º km; booking_fee = taxa fixa da plataforma (somada uma vez)
    return { mova_car: { base_fare: 0, per_km: 100, per_minute: 0, minimum_fare: 100, booking_fee: 15 },
             mova_txopela: { base_fare: 40, per_km: 10, per_minute: 0, minimum_fare: 50, booking_fee: 10 },
             mova_moto: { base_fare: 44, per_km: 6, per_minute: 0, minimum_fare: 50, booking_fee: 5 } }[cat];
  },
  estimate: function (code, cat, dist, dur) {
    var t = CITY.tariff(code, cat); if (!t) return null;
    // igual ao servidor 1.1.4: valor do parceiro arredondado ao metical + taxa fixa (o passageiro vê só o total)
    return Math.round(Math.max(+t.minimum_fare, +t.base_fare + +t.per_km * dist / 1000 + +(t.per_minute || 0) * dur / 60)) + Math.round(+(t.booking_fee || 0));
  }
};

/* ---------------- moradas (lista local OSM + Photon) ---------------- */
var GEO = {
  idx: null, cache: {}, lastNet: 0,
  build: function () {
    if (GEO.idx) return;
    GEO.idx = (window.MOVA_LUGARES || []).map(function (x) {
      var c = CITY.list.filter(function (k) { return k.code === x[2]; })[0];
      return { name: x[0], type: x[1], city: c ? c.nome : '', lat: x[3], lon: x[4], n: norm(x[0]) };
    });
  },
  local: function (q, near) {
    var lug = LUG.search(q, near);
    if (lug) return lug;
    GEO.build(); var nq = norm(q); if (!nq) return [];
    var toks = nq.split(' ');
    var out = GEO.idx.map(function (x) {
      var s = 0;
      if (x.n === nq) s = 100; else if (x.n.indexOf(nq) === 0) s = 80; else if (x.n.indexOf(' ' + nq) >= 0) s = 60;
      else if (toks.every(function (t) { return x.n.indexOf(t) >= 0; })) s = 40; else if (norm(x.type).indexOf(nq) === 0) s = 20;
      if (!s) return null;
      if (near) s -= Math.min(30, haversine(near, x) / 2000);
      return { s: s, x: x };
    }).filter(Boolean).sort(function (a, b) { return b.s - a.s; }).slice(0, 8);
    return out.map(function (o) { return { lat: o.x.lat, lon: o.x.lon, name: o.x.name, address: o.x.type + ' · ' + o.x.city, src: 'local' }; });
  },
  // Photon: só se a lista local tiver poucos resultados; atraso 700 ms; máx. 1 pedido/s; cache
  net: function (q, near) {
    if (CFG.geocoder !== 'photon' || !CFG.photonUrl) return Promise.resolve([]);
    var key = norm(q); if (GEO.cache[key]) return Promise.resolve(GEO.cache[key]);
    if (Date.now() - GEO.lastNet < 1000) return Promise.resolve([]);
    GEO.lastNet = Date.now();
    var u = CFG.photonUrl.replace(/\/+$/, '') + '/api/?limit=6&bbox=30.2,-21.7,35.7,-14.0&q=' + encodeURIComponent(q) + (near ? '&lat=' + near.lat.toFixed(4) + '&lon=' + near.lon.toFixed(4) : '');
    return fetch(u).then(function (r) { return r.json(); }).then(function (j) {
      var l = ((j && j.features) || []).map(function (f) {
        var p = f.properties || {}, c = f.geometry && f.geometry.coordinates;
        return c ? { lat: c[1], lon: c[0], name: p.name || p.street || q, address: [p.street, p.district || p.locality, p.city || p.county].filter(Boolean).join(', ') || 'Moçambique', src: 'photon' } : null;
      }).filter(Boolean);
      GEO.cache[key] = l; return l;
    }).catch(function () { return []; });
  },
  reverse: function (p) {
    var lr = LUG.reverse(p); if (lr) return lr;
    GEO.build(); var best = null, bd = 1e12;
    GEO.idx.forEach(function (x) { if (x.type === 'Cidade') return; var d = haversine(p, x); if (d < bd) { bd = d; best = x; } });
    var c = CITY.at(p) || CITY.nearest(p);
    if (best && bd < 350) return (bd < 60 ? '' : 'Perto de ') + best.name + (c ? ', ' + c.nome : '');
    if (best && bd < 1500 && /Bairro|Povoação|Vila|Local|Mercado/.test(best.type)) return 'Zona de ' + best.name + (c ? ', ' + c.nome : '');
    return c ? (CITY.at(p) ? 'Ponto no mapa, ' + c.nome : 'Perto de ' + c.nome) : p.lat.toFixed(5) + ', ' + p.lon.toFixed(5);
  }
};

/* ---------------- percurso ---------------- */
var ROUTE = {
  cache: {},
  get: function (a, b, cat) {
    var speed = (CAT[cat] || CAT.mova_car).speed;
    var straight = function () {
      var d = haversine(a, b), dist = Math.round(d * 1.3);
      // curva suave (não é a estrada real): deixa claro que é estimativa
      var mid = { lat: (a.lat + b.lat) / 2, lon: (a.lon + b.lon) / 2 }, off = 0.12;
      var ctrl = { lat: mid.lat - (b.lon - a.lon) * off, lon: mid.lon + (b.lat - a.lat) * off }, pts = [];
      for (var i = 0; i <= 24; i++) { var t = i / 24; pts.push([(1 - t) * (1 - t) * a.lat + 2 * (1 - t) * t * ctrl.lat + t * t * b.lat, (1 - t) * (1 - t) * a.lon + 2 * (1 - t) * t * ctrl.lon + t * t * b.lon]); }
      return { coords: pts, distance_m: dist, duration_s: Math.round(dist / (speed / 3.6)), provider: 'linha', estimated: true };
    };
    if (CFG.routing !== 'ors' || !CFG.orsKey) return Promise.resolve(straight());
    var k = [a.lat, a.lon, b.lat, b.lon].map(function (x) { return x.toFixed(4); }).join(',') + cat;
    if (ROUTE.cache[k]) return Promise.resolve(ROUTE.cache[k]);
    return fetch('https://api.openrouteservice.org/v2/directions/driving-car/geojson', {
      method: 'POST', headers: { 'Authorization': CFG.orsKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ coordinates: [[a.lon, a.lat], [b.lon, b.lat]], instructions: false })
    }).then(function (r) { if (!r.ok) throw new Error('ORS ' + r.status); return r.json(); }).then(function (j) {
      var f = j.features[0], s = f.properties.summary;
      var res = { coords: f.geometry.coordinates.map(function (c) { return [c[1], c[0]]; }), distance_m: Math.round(s.distance), duration_s: Math.round(s.distance / (speed / 3.6)), provider: 'ors' };
      ROUTE.cache[k] = res; return res;
    }).catch(function () { return straight(); });
  }
};

/* ---------------- mapa (MapLibre + OpenFreeMap; Leaflet se não houver WebGL) ---------------- */
function hasWebGL() { try { var c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl'))); } catch (e) { return false; } }
var MAPV = {
  m: null, kind: null, markers: {}, lines: {}, ready: false, queue: [],
  create: function (el, center, zoom) {
    MAPV.destroy();
    var c = center || CFG.center, z = zoom || 15;
    if (window.maplibregl && hasWebGL()) {
      MAPV.kind = 'gl';
      var m = new maplibregl.Map({ container: el, style: MAPST.style(), center: [c[1], c[0]], zoom: z,
        attributionControl: false, pitchWithRotate: false, dragRotate: false, touchPitch: false, maxZoom: 18.5, minZoom: 5, fadeDuration: 150, maxPitch: 70 });
      m.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
      m.touchZoomRotate.disableRotation();
      MAPV.m = m; MAPV.ready = false;
      m.on('load', function () { setTimeout(function () { var a = el.querySelector('.maplibregl-compact-show'); if (a) a.classList.remove('maplibregl-compact-show'); }, 4000); MAPV.ready = true; var q = MAPV.queue; MAPV.queue = []; q.forEach(function (f) { f(); }); try { LUG.mapLabels(m); } catch (e) { console.warn('rótulos', e); } });
      m.on('error', function (e) { console.warn('mapa', e && e.error && e.error.message); MAPST.onError(e); });
      MAPST.attach(m, el);
    } else if (window.L) {
      MAPV.kind = 'leaflet';
      var lm = L.map(el, { zoomControl: false, attributionControl: true }).setView(c, z);
      L.tileLayer(CFG.fallbackTileUrl, { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(lm);
      MAPV.m = lm; MAPV.ready = true;
    } else { el.innerHTML = '<div class="center muted" style="padding:40px">Mapa indisponível</div>'; MAPV.kind = null; }
    return MAPV.m;
  },
  destroy: function () {
    if (MAPV.m) { try { MAPV.m.remove(); } catch (e) {} }
    MAPV.m = null; MAPV.markers = {}; MAPV.lines = {}; MAPV.glLines = {}; MAPV.ready = false; MAPV.queue = [];
  },
  center: function () {
    if (!MAPV.m) return null;
    var c = MAPV.m.getCenter(); return { lat: c.lat, lon: MAPV.kind === 'gl' ? c.lng : c.lng };
  },
  setView: function (p, z, anim) {
    if (!MAPV.m || !p) return;
    if (MAPV.kind === 'gl') { var o = { center: [p.lon, p.lat] }; if (z) o.zoom = z; anim === false ? MAPV.m.jumpTo(o) : MAPV.m.easeTo(Object.assign(o, { duration: 600 })); }
    else MAPV.m.setView([p.lat, p.lon], z || MAPV.m.getZoom(), { animate: anim !== false });
  },
  fit: function (pts, pad) {
    if (!MAPV.m) return; pts = (pts || []).filter(Boolean); if (!pts.length) return;
    if (pts.length === 1) return MAPV.setView(pts[0], 15);
    pad = pad || { top: 140, bottom: 380, left: 50, right: 50 };
    if (MAPV.kind === 'gl') {
      var b = new maplibregl.LngLatBounds(); pts.forEach(function (p) { b.extend([p.lon, p.lat]); });
      var h = MAPV.m.getContainer().clientHeight || 700, k = Math.min(1, (h - 120) / (pad.top + pad.bottom + 120));
      MAPV.m.fitBounds(b, { padding: { top: pad.top * k, bottom: pad.bottom * k, left: pad.left, right: pad.right }, maxZoom: 16.5, duration: 700 });
    } else MAPV.m.fitBounds(pts.map(function (p) { return [p.lat, p.lon]; }), { paddingTopLeft: [pad.left, pad.top], paddingBottomRight: [pad.right, pad.bottom], maxZoom: 16 });
  },
  zoom: function (d) { if (!MAPV.m) return; if (MAPV.kind === 'gl') MAPV.m.easeTo({ zoom: MAPV.m.getZoom() + d, duration: 250 }); else MAPV.m.setZoom(MAPV.m.getZoom() + d); },
  // marcador HTML; opts: {anchor:'center'|'bottom', rot: graus}
  marker: function (key, p, html, opts) {
    if (!MAPV.m) return null; opts = opts || {};
    var mk = MAPV.markers[key];
    if (!p) { if (mk) { mk.remove(); delete MAPV.markers[key]; } return null; }
    if (MAPV.kind === 'gl') {
      if (!mk || mk._html !== html) {
        if (mk) mk.remove();
        var el = document.createElement('div'); el.innerHTML = html; el = el.firstChild;
        mk = new maplibregl.Marker({ element: el, anchor: opts.anchor || 'center', rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat([p.lon, p.lat]).addTo(MAPV.m);
        mk._html = html; MAPV.markers[key] = mk;
      } else mk.setLngLat([p.lon, p.lat]);
      if (opts.rot != null && !isNaN(opts.rot)) mk.setRotation(opts.rot);
    } else {
      var ll = [p.lat, p.lon];
      if (!mk || mk._html !== html) {
        if (mk) MAPV.m.removeLayer(mk);
        mk = L.marker(ll, { icon: L.divIcon({ className: '', html: html, iconSize: null }) }).addTo(MAPV.m); mk._html = html;
        mk.remove = function () { MAPV.m && MAPV.m.removeLayer(this); }; MAPV.markers[key] = mk;
      } else mk.setLatLng(ll);
    }
    // 1.1.2: veículo com matrícula — só o ícone roda (a etiqueta fica direita)
    if (opts.rotIn != null && !isNaN(opts.rotIn)) {
      var re = mk.getElement ? mk.getElement() : mk._icon, ri = re && re.querySelector && re.querySelector('.mk-rot');
      if (ri) { var tr = 'rotate(' + Math.round(+opts.rotIn) + 'deg)'; if (ri.style.transform !== tr) ri.style.transform = tr; }
    }
    if (html && html.indexOf('mk-v ') >= 0) { VEH.hook(); VEH.declutter(); }
    return mk;
  },
  line: function (key, coords, style) {
    if (!MAPV.m) return;
    style = style || {};
    if (MAPV.kind === 'gl') {
      if (!MAPV.ready) { MAPV.queue.push(function () { MAPV.line(key, coords, style); }); return; }
      var id = 'ln-' + key, m = MAPV.m;
      MAPV.glLines = MAPV.glLines || {}; if (coords) MAPV.glLines[key] = [coords, style]; else delete MAPV.glLines[key];
      if (!coords) { if (m.getLayer(id)) m.removeLayer(id); if (m.getLayer(id + '-c')) m.removeLayer(id + '-c'); if (m.getSource(id)) m.removeSource(id); return; }
      var data = { type: 'Feature', geometry: { type: 'LineString', coordinates: coords.map(function (c) { return [c[1], c[0]]; }) } };
      if (m.getSource(id)) { m.getSource(id).setData(data); return; }
      m.addSource(id, { type: 'geojson', data: data });
      m.addLayer({ id: id + '-c', type: 'line', source: id, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': THEME.dark() ? '#000' : '#fff', 'line-width': (style.width || 5) + 4, 'line-opacity': .9 } });
      var paint = { 'line-color': style.color || '#111318', 'line-width': style.width || 5 };
      if (style.dash) paint['line-dasharray'] = [1.2, 1.4];
      m.addLayer({ id: id, type: 'line', source: id, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: paint });
    } else {
      if (MAPV.lines[key]) { MAPV.m.removeLayer(MAPV.lines[key]); delete MAPV.lines[key]; }
      if (coords) MAPV.lines[key] = L.polyline(coords, { color: style.color || '#111318', weight: style.width || 5, dashArray: style.dash ? '6 8' : null }).addTo(MAPV.m);
    }
  },
  on: function (ev, fn) { if (MAPV.m) MAPV.m.on(ev, fn); }
};

/* ---------------- veículos a mexer (frota próxima) ---------------- */
var FLEET = {
  v: {}, timer: null, raf: null, around: null,
  // 1.1.3: intervalo vindo do servidor (frota_intervalo_s, por omissão 4 s; 2–15 s); a animação dura quase o intervalo → movimento contínuo
  ms: function () { var r = LS.get('rcfg', null), s = r && +r.frota_intervalo_s; return Math.min(15, Math.max(2, s || 4)) * 1000; },
  start: function (getPoint) {
    FLEET.stop(); FLEET.getPoint = getPoint; FLEET.tick();
    var loop = function () { FLEET.anim(); FLEET.raf = requestAnimationFrame(loop); }; FLEET.raf = requestAnimationFrame(loop);
  },
  stop: function () { clearTimeout(FLEET.timer); if (FLEET.raf) cancelAnimationFrame(FLEET.raf); FLEET.raf = null; FLEET.v = {}; },
  tick: function () {
    var p = FLEET.getPoint && FLEET.getPoint();
    if (!p || !API.session || document.visibilityState === 'hidden') { FLEET.timer = setTimeout(FLEET.tick, 3000); return; }
    // 1.1.2: _v2 traz também matrícula (p) e cor (cor); sem ela no servidor usa a antiga
    API.rpcOpt('app_nearby_drivers_v3', { p_lat: p.lat, p_lon: p.lon, p_category: null }, '__no').then(function (l) {
      return l === '__no' ? API.rpcOpt('app_nearby_drivers_v2', { p_lat: p.lat, p_lon: p.lon, p_category: null }, '__no') : l;
    }).then(function (l) {
      return l === '__no' ? API.rpcOpt('app_nearby_drivers', { p_lat: p.lat, p_lon: p.lon, p_category: null }, []) : l;
    }).then(function (l) {
      FLEET.update(l || []); FLEET.timer = setTimeout(FLEET.tick, FLEET.ms());
    }).catch(function () { FLEET.timer = setTimeout(FLEET.tick, 8000); });
  },
  update: function (list) {
    var seen = {}, now = performance.now();
    list.forEach(function (x) {
      seen[x.k] = 1; var p = { lat: +x.lat, lon: +x.lon }, cur = FLEET.v[x.k];
      if (!cur) FLEET.v[x.k] = { c: x.c, from: p, to: p, pos: p, t0: now, h: x.h != null ? +x.h : Math.random() * 360, d: x.d, p: x.p, cor: x.cor };
      else {
        var h = haversine(cur.pos, p) > 4 ? bearing(cur.pos, p) : (x.h != null ? +x.h : cur.h);
        cur.from = cur.pos; cur.to = p; cur.t0 = now; cur.h = h; cur.c = x.c; cur.d = x.d; cur.p = x.p; cur.cor = x.cor;
      }
      FLEET.v[x.k].raw = x;   // 1.1.3: nome, avaliação, marca/modelo (lista «Mais próximos»)
    });
    Object.keys(FLEET.v).forEach(function (k) { if (!seen[k]) { MAPV.marker('v-' + k, null); delete FLEET.v[k]; } });
    FLEET.list = list;
    if (typeof NEAR !== 'undefined') NEAR.update();
    if (FLEET.onUpdate) FLEET.onUpdate();
  },
  anim: function () {
    var now = performance.now();
    Object.keys(FLEET.v).forEach(function (k) {
      var x = FLEET.v[k], t = Math.min(1, (now - x.t0) / (FLEET.ms() * 0.95)), e = t;
      x.pos = { lat: x.from.lat + (x.to.lat - x.from.lat) * e, lon: x.from.lon + (x.to.lon - x.from.lon) * e };
      var show = S.vfilter === 'all' || S.vfilter === x.c;
      MAPV.marker('v-' + k, show ? x.pos : null, VEH.html(x.c, x.cor, x.p, NEAR.pick && NEAR.pick.k === k ? 'pick' : '', NEAR.badge(k)), { rotIn: x.h });
    });
  },
  // tempo até ao parceiro livre mais próximo de cada categoria (minutos)
  eta: function (cat, p) {
    var best = null;
    Object.keys(FLEET.v).forEach(function (k) { var x = FLEET.v[k]; if (x.c !== cat) return; var d = haversine(p, x.to); if (best == null || d < best) best = d; });
    return best == null ? null : Math.max(1, Math.round(best * 1.3 / ((CAT[cat] || CAT.mova_car).speed / 3.6) / 60) + 1);
  }
};

/* ---------------- folha inferior arrastável ---------------- */
// snaps: alturas visíveis em px (ex.: [140, 360, 'max']); a folha começa em snaps[start]
function makeSheet(el, snaps, start, onSnap) {
  var H = function () { return el.offsetHeight; };
  var vis = function (i) { var s = snaps[i]; return s === 'max' ? H() : Math.min(s, H()); };
  var cur = start || 0, y0 = 0, t0 = 0, base = 0, drag = false;
  var setY = function (y) { el.style.transform = 'translateY(' + Math.max(0, y) + 'px)'; };
  var snapTo = function (i) { cur = Math.max(0, Math.min(snaps.length - 1, i)); el.classList.remove('dragging'); setY(H() - vis(cur)); if (onSnap) onSnap(cur, vis(cur)); };
  var down = function (e) {
    var tgt = e.target, body = el.querySelector('.body');
    if (body && body.contains(tgt) && (body.scrollTop > 0 || /INPUT|TEXTAREA|SELECT|BUTTON|A/.test(tgt.tagName) && cur === snaps.length - 1)) return;
    drag = true; y0 = (e.touches ? e.touches[0] : e).clientY; t0 = Date.now(); base = H() - vis(cur); el.classList.add('dragging');
  };
  var move = function (e) { if (!drag) return; var y = (e.touches ? e.touches[0] : e).clientY; setY(base + (y - y0)); };
  var up = function (e) {
    if (!drag) return; drag = false;
    var y = (e.changedTouches ? e.changedTouches[0] : e).clientY, dy = y - y0, v = dy / Math.max(1, Date.now() - t0);
    if (Math.abs(dy) < 6) return snapTo(cur);
    if (v > .45 || dy > 60) snapTo(cur - 1); else if (v < -.45 || dy < -60) snapTo(cur + 1); else snapTo(cur);
  };
  var g = el.querySelector('.grab');
  [g, el.querySelector('.drag-area')].filter(Boolean).forEach(function (h) { h.addEventListener('touchstart', down, { passive: true }); h.addEventListener('mousedown', down); });
  if (window.__sheetOff) window.__sheetOff();
  window.addEventListener('touchmove', move, { passive: true }); window.addEventListener('mousemove', move);
  window.addEventListener('touchend', up); window.addEventListener('mouseup', up);
  window.__sheetOff = function () { window.removeEventListener('touchmove', move); window.removeEventListener('mousemove', move); window.removeEventListener('touchend', up); window.removeEventListener('mouseup', up); };
  if (g) g.addEventListener('click', function () { snapTo(cur === snaps.length - 1 ? 0 : cur + 1); });
  requestAnimationFrame(function () { snapTo(cur); });
  return { snap: snapTo, get: function () { return cur; }, refresh: function () { snapTo(cur); } };
}
function fabsAbove(sheetVis) { var f = $('.fabs'); if (f) f.style.bottom = (Math.min(sheetVis, (app().clientHeight || 700) * .6) + 14) + 'px'; }

/* ---------------- gaveta (menu) ---------------- */
function closeDrawer() { var d = $('#drawer'); if (d) d.remove(); }
function openDrawer() {
  closeDrawer();
  var p = S.profile || {}, u = p.user || {}, isD = S.role === 'motorista';
  var items = isD
    ? [['🏠', 'Início', function () { S.tab = 'inicio'; go('parceiro'); }], ['💰', 'Carteira e ganhos', function () { go('ganhos'); }], ['🎁', 'Convidar parceiros', function () { go('convidar'); }], ['🧾', 'Viagens feitas', function () { go('historico'); }],
       ['🔔', 'Toque de pedidos', function () { S.prevScreen = S.screen; go('toque'); }], ['📄', 'Conta e documentos', function () { go('conta'); }], ['💬', 'Sugestões e reclamações', function () { go('feedback'); }], ['🙋', 'Quero viajar', function () { switchRole(); }]]
    : [['🧾', 'As minhas viagens', function () { go('historico'); }], ['⭐', 'Lugares guardados', function () { go('lugares'); }],
       ['🎁', 'Convidar amigos', function () { go('convidar'); }], ['💬', 'Sugestões e reclamações', function () { go('feedback'); }], ['👤', 'Conta e pagamento', function () { go('conta'); }], ['🚗', 'Quero conduzir', function () { switchRole(); }]];
  var d = document.createElement('div'); d.className = 'drawer'; d.id = 'drawer';
  d.innerHTML = '<div class="pane"><div class="driver" style="margin-bottom:18px"><div class="avatar">' + esc(initials(u.full_name)) + '</div><div class="grow"><b class="ell" style="display:block">' + esc(u.full_name || '') + '</b><span class="small muted">' + esc(u.phone || accountPhone()) + '</span></div></div>' +
    items.map(function (it, i) { return '<button class="item" data-i="' + i + '"><i>' + it[0] + '</i>' + it[1] + '</button>'; }).join('') +
    '<button class="item" id="dTheme"><i>🎨</i>Temas e aparência</button>' +
    '<div style="flex:1"></div><button class="btn line sm" id="dOut" style="margin:12px 0 6px">↩ Sair da conta</button><p class="tiny muted center ver-tap">MOVAYAKO ' + VERSION + ' · ' + esc(areaTxt()) + '</p></div>';
  d.addEventListener('click', function (e) { if (e.target === d) closeDrawer(); });
  document.body.appendChild(d);
  $$('.item[data-i]', d).forEach(function (b) { b.onclick = function () { closeDrawer(); items[+b.dataset.i][2](); }; });
  $('#dTheme', d).onclick = function () { closeDrawer(); S.prevScreen = S.screen; go('aparencia'); };
  $('#dOut', d).onclick = function () { closeDrawer(); logout(); };
}
function switchRole() { S.tab = 'inicio'; var wasD = S.role === 'motorista'; S.role = wasD ? 'passageiro' : 'motorista'; LS.set('role', S.role); if (wasD) DRV.stop(); boot(); }
function logout() {
  var d = (S.profile || {}).driver;
  if (S.role === 'motorista' && S.drv && S.drv.is_online) API.rpc('driver_set_online', { p_online: false }).catch(function () {});
  DRV.stop(); API.logout().then(function () { S.profile = null; go('escolha'); });
}

/* ================= ECRÃS GERAIS ================= */
var SCREENS = {};
SCREENS.loading = function () { app().innerHTML = '<div class="page" style="display:grid;place-items:center">' + logoHtml() + '<div class="spinner dk" style="margin-top:18px"></div></div>'; };

SCREENS.escolha = function () {
  app().innerHTML =
    '<div class="hero"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px">' + logoHtml('mainLogo') + (API.session ? '<button class="pill-btn" id="hOut">↩ Sair</button>' : '<button class="pill-btn" id="hIn">Entrar</button>') + '</div>' +
    '<div><h1>A mobilidade de ' + esc(areaTxt()) + ', numa só app.</h1><p>Peça carro, moto ou txopela em segundos — veja o preço antes de pedir e acompanhe o parceiro no mapa.</p>' +
    '<button class="choice" id="chP"><div class="ic">' + MV_ICONS.person.replace('<svg', '<svg style="width:30px;height:30px"') + '</div><div><b>Quero viajar</b><span>Pedir uma viagem</span></div><span class="arr">›</span></button>' +
    '<button class="choice drv" id="chD"><div class="ic">' + MV_ICONS.side.mova_car.replace('<svg', '<svg style="width:40px;height:30px"') + '</div><div><b>Quero conduzir</b><span>Ser parceiro: carro, moto ou txopela</span></div><span class="arr">›</span></button>' +
    (IS_IOS && !IS_STANDALONE ? '<div class="ios-tip">📲 Para instalar no iPhone: toque em <b>Partilhar</b> (⬆) e depois em <b>«Adicionar ao ecrã principal»</b>.</div>' : '') +
    '</div><div class="tags"><span>CARRO</span><span>MOTO</span><span>TXOPELA</span><span>' + esc(areaTxt().toUpperCase()) + '</span></div><p class="tiny center ver-tap" style="opacity:.75;margin:10px 0 0">MOVAYAKO ' + VERSION + '</p></div>';
  if ($('#hIn')) $('#hIn').onclick = function () { if (!S.role) { S.role = 'passageiro'; LS.set('role', S.role); } go('auth', { mode: 'entrar' }); };
  if ($('#hOut')) $('#hOut').onclick = function () { logout(); };
  $('#chP').onclick = function () { setRole('passageiro'); };
  $('#chD').onclick = function () { setRole('motorista'); };
  longPress($('#mainLogo'), 1800, function () { go('definicoes'); });
};
function setRole(r) { S.role = r; LS.set('role', r); S.tab = 'inicio'; if (API.session) boot(); else go('auth'); }

SCREENS.definicoes = function () {
  var o = LS.get('cfg', {}) || {};
  var pg = page('Definições do servidor', function () { go('escolha'); },
    '<div class="card"><p class="small muted">Só para a equipa técnica MOVAYAKO. Campos vazios usam a configuração incluída na app.</p>' +
    '<label>URL do Supabase</label><input id="cfU" placeholder="https://xxxx.supabase.co" value="' + esc(o.supabaseUrl || '') + '">' +
    '<label>Chave pública anon</label><textarea id="cfK" rows="3" placeholder="eyJ…">' + esc(o.supabaseAnonKey || '') + '</textarea>' +
    '<label>Modo de entrada</label><select id="cfM"><option value="">(predefinido)</option><option value="password">Telefone + palavra-passe</option><option value="otp">Código SMS (OTP)</option></select>' +
    '<label>Pesquisa de moradas</label><select id="cfG"><option value="">(predefinido: lista local + Photon)</option><option value="photon">Lista local + Photon</option><option value="local">Só lista local (sem Internet)</option></select>' +
    '<label>Servidor Photon (o seu, para muito uso)</label><input id="cfPh" placeholder="https://photon.komoot.io" value="' + esc(o.photonUrl || '') + '">' +
    '<label>Chave OpenRouteService (percurso pelas estradas)</label><input id="cfOrs" placeholder="vazio = linha recta × 1,3" value="' + esc(o.orsKey || '') + '">' +
    '<p class="small muted" style="margin-top:14px">Em uso: ' + esc(CFG.supabaseUrl || '(nenhum)') + '<br>Versão ' + VERSION + (IS_APK ? ' · Android' : ' · Web') + '</p>' +
    '<div class="row" style="margin-top:12px"><button class="btn ghost" id="cfR">Repor</button><button class="btn" id="cfS">Guardar</button></div></div>');
  $('#cfM').value = o.authMode || ''; $('#cfG').value = o.geocoder || '';
  $('#cfR').onclick = function () { LS.set('cfg', null); CFG = loadConfig(); toast('Definições repostas'); go('escolha'); };
  $('#cfS').onclick = function () {
    var ors = $('#cfOrs').value.trim();
    var n = { supabaseUrl: $('#cfU').value.trim(), supabaseAnonKey: $('#cfK').value.trim(), authMode: $('#cfM').value, geocoder: $('#cfG').value, photonUrl: $('#cfPh').value.trim(), orsKey: ors, routing: ors ? 'ors' : '' };
    LS.set('cfg', n); CFG = loadConfig(); toast('Guardado'); go('escolha');
  };
};

SCREENS.auth = function (o) {
  var mode = o.mode || 'entrar', otp = CFG.authMode === 'otp', isD = S.role === 'motorista';
  var pg = page('', function () { LS.set('role', null); S.role = null; go('escolha'); },
    '<h1>' + (mode === 'criar' ? 'Criar conta' : 'Entrar') + '</h1>' +
    '<p class="muted">' + (isD ? 'Conta de parceiro MOVAYAKO (carro, moto ou txopela).' : 'Peça a sua viagem em poucos toques.') + '</p>' +
    (otp ? '' : '<div class="seg" style="margin:14px 0 4px"><button class="' + (mode === 'entrar' ? 'on' : '') + '" id="mE">Já tenho conta</button><button class="' + (mode === 'criar' ? 'on' : '') + '" id="mC">Criar conta</button></div>') +
    '<div class="card" style="margin-top:12px">' +
    (mode === 'criar' || otp ? '<label>Nome completo</label><input id="aN" autocomplete="name" placeholder="Ex.: Ana Mabunda" value="' + esc(LS.get('lastName', '')) + '">' : '') +
    '<label>Número de telemóvel</label><div class="row"><input style="flex:0 0 76px" value="+258" disabled><input id="aP" inputmode="tel" autocomplete="tel" placeholder="84 123 4567" value="' + esc(LS.get('lastPhone', '')) + '"></div>' +
    (otp ? '<div id="otpBox" class="hidden"><label>Código recebido por SMS</label><input id="aO" inputmode="numeric" maxlength="6" placeholder="123456"></div>'
         : '<label>Palavra-passe</label><input id="aW" type="password" autocomplete="' + (mode === 'criar' ? 'new-password' : 'current-password') + '" placeholder="' + (mode === 'criar' ? 'mínimo 8 caracteres' : 'a sua palavra-passe') + '">') +
    '<div style="height:18px"></div><button class="btn" id="aGo">' + (otp ? 'Receber código' : (mode === 'criar' ? 'Criar conta' : 'Entrar')) + '</button></div>' +
    (mode === 'criar' ? PSELF.notice(isD ? 'registo' : 'conta') : '') + '<p class="small muted center">Ao continuar aceita os termos de utilização MOVAYAKO.<br>Conta de ' + (isD ? 'parceiro' : 'passageiro') + ' · <a href="#" id="aRole">mudar</a></p>');
  if ($('#mE')) $('#mE').onclick = function () { go('auth', { mode: 'entrar' }); };
  if ($('#mC')) $('#mC').onclick = function () { go('auth', { mode: 'criar' }); };
  $('#aRole').onclick = function (e) { e.preventDefault(); LS.set('role', null); S.role = null; go('escolha'); };
  var sent = false;
  $('#aGo').onclick = function () {
    var b = this, phone = $('#aP').value, name = $('#aN') ? $('#aN').value.trim() : '';
    if (!phoneValid(phone)) return toast('Número inválido. Use um número moçambicano (82–87).', true);
    if ((mode === 'criar' || otp) && name.length < 2) return toast('Indique o nome completo.', true);
    LS.set('lastPhone', phone); if (name) LS.set('lastName', name);
    busy(b, true); var p;
    if (otp) {
      if (!sent) p = API.otpSend(phone).then(function () { sent = true; $('#otpBox').classList.remove('hidden'); b.dataset.html = 'Confirmar código'; toast('Código enviado por SMS'); });
      else p = API.otpVerify(phone, $('#aO').value.trim()).then(function () { boot(); });
    } else {
      var w = $('#aW').value;
      if (mode === 'criar' ? w.length < 8 : !w) { busy(b, false); return toast(mode === 'criar' ? 'A palavra-passe tem de ter pelo menos 8 caracteres.' : 'Indique a palavra-passe.', true); }
      p = (mode === 'criar' ? API.signUp(phone, w, name) : API.signIn(phone, w)).then(function () { boot(); });
    }
    p.catch(function (e) { toast(errMsg(e), true); }).then(function () { busy(b, false); });
  };
};

/* ---------------- arranque ---------------- */
function boot() {
  if (!S.role) return go('escolha');
  if (!API.session) return go('auth');
  setTimeout(function () { INVITE.applyPending(); }, 1500);   // 1.1.4: código de convite vindo do link (?c=)
  go('loading');
  CITY.load();
  FEEDBACK.flush();
  API.rpc('app_profile').then(function (p) {
    S.profile = p; setTimeout(function () { try { CONTA.t = 0; CONTA.check(); } catch (e) {} }, 300);
    if (S.role === 'passageiro') {
      if (p.passenger) return go('passageiro');
      var md = (API.session.user && API.session.user.user_metadata) || {};
      var name = (p.user && p.user.full_name) || md.full_name || LS.get('lastName', '');
      var phone = (p.user && p.user.phone) || md.phone || LS.get('lastPhone', '');
      if (!name || name.length < 2) return go('nome');
      return API.rpc('app_register_passenger', { p_full_name: name, p_phone: phone }).then(function (p2) { S.profile = p2; go('passageiro'); });
    }
    if (!p.driver) return go('registo');
    if (!p.driver.submitted_for_review_at && p.driver.status === 'pendente') return go('registo', { step: 4 });
    DRV.start(); go('parceiro');
  }).catch(function (e) {
    if (!API.session) return go('auth');
    page('', null, '<div class="card"><h2>Não foi possível ligar</h2><p class="muted">' + esc(errMsg(e)) + '</p><div class="row"><button class="btn ghost" id="bOut">Sair</button><button class="btn" id="bRe">Tentar de novo</button></div></div>');
    $('#bRe').onclick = boot; $('#bOut').onclick = function () { API.logout(); go('escolha'); };
  });
}
SCREENS.nome = function () {
  page('', function () { go('escolha'); }, '<h1>Como se chama?</h1><div class="card"><label>Nome completo</label><input id="nN"><div style="height:14px"></div><button class="btn" id="nGo">Continuar</button></div>');
  $('#nGo').onclick = function () { var n = $('#nN').value.trim(); if (n.length < 2) return toast('Indique o nome', true); LS.set('lastName', n); boot(); };
};

/* ================= PASSAGEIRO: mapa inicial ================= */
var PL = { // lugares guardados e recentes (no telemóvel + servidor quando houver mova_102)
  saved: LS.get('places', []), recent: LS.get('recent', []),
  sync: function () {
    return API.rpcOpt('app_lugares', {}, null).then(function (l) { if (l) { PL.saved = l.map(function (x) { return { id: x.id, kind: x.kind, name: x.name, address: x.address, lat: +x.lat, lon: +x.lon }; }); LS.set('places', PL.saved); } }).catch(function () {});
  },
  save: function (kind, name, pl) {
    var rec = { kind: kind, name: name, address: pl.address || pl.name || '', lat: pl.lat, lon: pl.lon };
    PL.saved = PL.saved.filter(function (x) { return !(kind !== 'outro' && x.kind === kind); }); PL.saved.push(rec); LS.set('places', PL.saved);
    return API.rpcOpt('app_lugar_guardar', { p_kind: kind, p_name: name, p_address: rec.address, p_lat: pl.lat, p_lon: pl.lon }, null).then(function (l) { if (l) PL.sync(); });
  },
  remove: function (x) {
    PL.saved = PL.saved.filter(function (y) { return y !== x; }); LS.set('places', PL.saved);
    if (x.id) return API.rpcOpt('app_lugar_apagar', { p_id: x.id }, null);
    return Promise.resolve();
  },
  addRecent: function (d) {
    if (!d) return; var k = d.lat.toFixed(4) + d.lon.toFixed(4);
    PL.recent = [{ lat: d.lat, lon: d.lon, name: d.name || d.address, address: d.address || '' }].concat(PL.recent.filter(function (x) { return x.lat.toFixed(4) + x.lon.toFixed(4) !== k; })).slice(0, 8);
    LS.set('recent', PL.recent);
  },
  get: function (kind) { return PL.saved.filter(function (x) { return x.kind === kind; })[0]; }
};

SCREENS.passageiro = function () {
  S.pstate = S.pickup && S.dest ? 'route' : 'idle';
  app().innerHTML = '<div class="mapwrap"><div id="map"></div>' +
    '<div class="fl-top"><button class="icon-btn" id="bMenu" aria-label="Menu">☰</button><div class="city-chip" id="cityChip">📍 A localizar…</div></div>' +
    '<div class="vfilter" id="vf">' + [['all', 'Todos'], ['mova_car', 'Carros'], ['mova_moto', 'Motos'], ['mova_txopela', 'Txopelas']].map(function (f) { return '<button class="chip ' + (S.vfilter === f[0] ? 'on' : '') + '" data-f="' + f[0] + '">' + f[1] + '</button>'; }).join('') + '</div>' +
    '<div class="center-pin" id="cpin"><div class="lbl" id="cpinLbl">Partida</div>' + MV_ICONS.pin('#12a150', 'A') + '<div class="shadow"></div></div>' +
    '<div class="fabs" id="fabs"><button class="icon-btn" id="zIn" aria-label="Aproximar">+</button><button class="icon-btn" id="zOut" aria-label="Afastar">−</button><button class="icon-btn" id="fabMe" aria-label="A minha posição">◎</button></div>' +
    '<div class="route-chip hidden" id="rchip"></div>' + NEAR.btnHtml() +
    '<div class="sheet" id="sheet"><div class="grab"><i></i></div><div class="body" id="sb"></div></div></div>';
  var start = S.pickup || S.me || null;
  MAPV.create($('#map'), start ? [start.lat, start.lon] : CFG.center, 15);
  $('#bMenu').onclick = openDrawer;
  $('#zIn').onclick = function () { MAPV.zoom(1); }; $('#zOut').onclick = function () { MAPV.zoom(-1); };
  $$('#vf .chip').forEach(function (b) { b.onclick = function () { S.vfilter = b.dataset.f; $$('#vf .chip').forEach(function (x) { x.classList.toggle('on', x === b); }); NEAR.update(); }; });
  NEAR.bindBtn();
  FLEET.start(function () { return S.pickup || MAPV.center(); });
  FLEET.onUpdate = function () { if (S.pstate === 'route') renderEtas(); };
  PL.sync();
  API.rpc('app_active_trip', { p_role: 'passageiro' }).then(function (t) { if (t && FINAL.indexOf(t.status) < 0 || (t && t.status === 'concluida' && (LS.get('skipRate', []) || []).indexOf(t.id) < 0)) { S.trip = t; go('viagem'); } }).catch(function () {});
  // pino central = partida (arrastar o mapa move a partida)
  var moving = false;
  MAPV.on('movestart', function () { if (S.pstate !== 'idle' && S.pstate !== 'pickdest') return; moving = true; if ($('#cpin')) $('#cpin').classList.add('lift'); });
  MAPV.on('moveend', function () {
    if (!moving) return; moving = false; $('#cpin') && $('#cpin').classList.remove('lift');
    var c = MAPV.center(); if (!c) return;
    if (S.pstate === 'idle') setPickup(c, GEO.reverse(c));
    else if (S.pstate === 'pickdest') { $('#cpinLbl').textContent = GEO.reverse(c); }
  });
  $('#fabMe').onclick = function () {
    locateOnce().then(function (p) {
      if (!p) return toast('Não foi possível obter a localização. Mova o mapa até ao local.', true);
      S.me = p; MAPV.marker('me', p, '<div class="mk-me"></div>');
      if (S.pstate === 'idle') { MAPV.setView(p, 16); setPickup(p, 'Aqui: ' + GEO.reverse(p)); } else MAPV.setView(p, 16);
    });
  };
  if (S.pstate === 'route') return showRoute();
  pIdle();
  if (!S.pickup) {
    setPickup(MAPV.center(), GEO.reverse(MAPV.center()), true);
    locateOnce().then(function (p) {
      if (!p || S.screen !== 'passageiro') { updateCityChip(MAPV.center()); return; }
      S.me = p; MAPV.marker('me', p, '<div class="mk-me"></div>');
      if (S.pstate === 'idle') { MAPV.setView(p, 16, false); setPickup(p, 'Aqui: ' + GEO.reverse(p)); }
    });
  } else { setPickup(S.pickup, S.pickup.address); }
};
function updateCityChip(p) {
  var ch = $('#cityChip'); if (!ch || !p) return;
  var c = CITY.at(p);
  ch.classList.toggle('off', !c);
  ch.textContent = c ? '📍 ' + c.nome + ' · ' + c.provincia : '⚠️ Fora da área MOVAYAKO';
  S.city = c;
}
function setPickup(p, label, silent) {
  S.pickup = { lat: p.lat, lon: p.lon, address: label };
  if ($('#cpinLbl')) $('#cpinLbl').textContent = label.replace(/^Aqui: /, '');
  if ($('#pkLbl')) $('#pkLbl').textContent = label;
  updateCityChip(p);
}
// estado inicial: «Para onde vai?» + lugares guardados + recentes
function pIdle() {
  if (!$('#cpin')) return;
  S.pstate = 'idle'; S.dest = null; S.quotes = null;
  MAPV.marker('a', null); MAPV.marker('b', null); MAPV.line('route', null);
  $('#cpin').classList.remove('hidden'); $('#cpin').innerHTML = '<div class="lbl" id="cpinLbl">' + esc(S.pickup ? S.pickup.address.replace(/^Aqui: /, '') : 'Partida') + '</div>' + MV_ICONS.pin('#12a150', 'A') + '<div class="shadow"></div>';
  $('#rchip').classList.add('hidden'); $('#vf').classList.remove('hidden');
  var casa = PL.get('casa'), trab = PL.get('trabalho');
  var chip = function (id, ic, txt) { return '<button class="chip" id="' + id + '">' + ic + ' ' + esc(txt) + '</button>'; };
  $('#sb').innerHTML =
    '<button class="where pick" id="pkBtn"><span class="dot"></span><span class="grow ell" id="pkLbl">' + esc(S.pickup ? S.pickup.address : 'Mova o mapa para escolher a partida') + '</span></button>' +
    '<button class="where" id="qBtn"><span class="dot"></span><span class="ph">Para onde vai?</span></button>' +
    '<div class="saved">' + chip('svCasa', '🏠', casa ? 'Casa' : 'Casa: definir') + chip('svTrab', '💼', trab ? 'Trabalho' : 'Trabalho: definir') +
      PL.saved.filter(function (x) { return x.kind === 'outro'; }).map(function (x, i) { return '<button class="chip" data-sv="' + i + '">⭐ ' + esc(x.name) + '</button>'; }).join('') + '</div>' +
    (PL.recent.length ? '<div class="sec">Recentes</div>' + PL.recent.slice(0, 4).map(function (x, i) { return '<button class="place" data-rc="' + i + '"><span class="ic">🕘</span><span class="tx"><b>' + esc(x.name) + '</b><span>' + esc(x.address) + '</span></span></button>'; }).join('') : '');
  var sh = makeSheet($('#sheet'), [PL.recent.length ? 250 : 200, 'max'], 0, function (i, v) { fabsAbove(v); });
  $('#qBtn').onclick = function () { openSearch('dest'); };
  $('#pkBtn').onclick = function () { openSearch('pick'); };
  var useSaved = function (x, kind) { if (!x) return askSave(kind); chooseDest({ lat: x.lat, lon: x.lon, name: x.name, address: x.address }); };
  $('#svCasa').onclick = function () { useSaved(casa, 'casa'); };
  $('#svTrab').onclick = function () { useSaved(trab, 'trabalho'); };
  var outros = PL.saved.filter(function (x) { return x.kind === 'outro'; });
  $$('[data-sv]').forEach(function (b) { b.onclick = function () { useSaved(outros[+b.dataset.sv]); }; });
  $$('[data-rc]').forEach(function (b) { b.onclick = function () { chooseDest(PL.recent[+b.dataset.rc]); }; });
}
function askSave(kind) {
  toast('Pesquise a morada ' + (kind === 'casa' ? 'de casa' : 'do trabalho') + ' para a guardar.');
  openSearch('save-' + kind);
}
function chooseDest(d) {
  S.dest = { lat: d.lat, lon: d.lon, name: d.name || d.address, address: d.name && d.address && d.address.indexOf(d.name) < 0 ? d.name + ' — ' + d.address : (d.name || d.address) };
  showRoute();
}
// escolher destino arrastando o mapa
function pickDestOnMap() {
  S.pstate = 'pickdest';
  MAPV.marker('a', S.pickup, '<div class="mk-a">A</div>');
  var c = MAPV.center();
  $('#cpin').innerHTML = '<div class="lbl" id="cpinLbl">' + esc(GEO.reverse(c)) + '</div>' + MV_ICONS.pin('#E60023', 'B') + '<div class="shadow"></div>';
  $('#sb').innerHTML = '<h3 style="margin-top:4px">Mova o mapa até ao destino</h3><p class="small muted">O pino vermelho marca onde vai.</p><div class="row" style="margin-top:10px"><button class="btn ghost" id="pdNo">Voltar</button><button class="btn" id="pdOk">Confirmar destino</button></div>';
  makeSheet($('#sheet'), [190], 0, function (i, v) { fabsAbove(v); });
  $('#pdNo').onclick = function () { pIdle(); };
  $('#pdOk').onclick = function () { var c = MAPV.center(); chooseDest({ lat: c.lat, lon: c.lon, name: GEO.reverse(c), address: '' }); };
}

/* ---------------- pesquisa de moradas (ecrã inteiro) ---------------- */
function closeSearch() { var s = $('#search'); if (s) s.remove(); }
function openSearch(mode) {
  closeSearch();
  var isPick = mode === 'pick', isSave = /^save-/.test(mode);
  var el = document.createElement('div'); el.className = 'search'; el.id = 'search';
  el.innerHTML = '<div class="hd"><button class="icon-btn" style="box-shadow:none;background:var(--chip)" id="sBack">‹</button><div class="fields">' +
    (isSave ? '' : '<div class="fld"><span class="dot"></span><input id="sA" placeholder="Partida" value="' + esc(S.pickup ? S.pickup.address : '') + '"></div>') +
    (isPick ? '' : '<div class="fld"><span class="dot d"></span><input id="sB" placeholder="' + (isSave ? 'Morada a guardar' : 'Para onde vai?') + '" autocomplete="off"><button class="x" id="sX">×</button></div>') +
    '</div></div><div class="res" id="sRes"></div>';
  document.body.appendChild(el);
  var inp = isPick ? $('#sA', el) : $('#sB', el);
  setTimeout(function () { inp.focus(); if (isPick) inp.select(); }, 60);
  $('#sBack', el).onclick = closeSearch;
  if ($('#sX', el)) $('#sX', el).onclick = function () { inp.value = ''; render(''); inp.focus(); };
  var pickRes = function (x) {
    closeSearch();
    if (isSave) { var kind = mode.slice(5); PL.save(kind, kind === 'casa' ? 'Casa' : 'Trabalho', x).then(function () { toast((kind === 'casa' ? 'Casa' : 'Trabalho') + ' guardado'); }); if (S.screen === 'passageiro' && S.pstate === 'idle') pIdle(); return; }
    if (isPick) { setPickup(x, x.name || x.address); MAPV.setView(x, 16); if (S.pstate === 'route') showRoute(); return; }
    chooseDest(x);
  };
  var near = S.pickup || MAPV.center();
  var list = [], srvList = null;
  var render = function (q, netList) {
    var r = $('#sRes', el); if (!r) return;
    var html = '';
    if (!q) {
      html += '<button class="place" id="sMap"><span class="ic">📍</span><span class="tx"><b>' + (isPick ? 'Escolher a partida no mapa' : 'Escolher no mapa') + '</b><span>Mova o mapa até ao local</span></span></button>';
      if (isPick) html += '<button class="place" id="sGps"><span class="ic">◎</span><span class="tx"><b>A minha localização</b><span>Usar o GPS</span></span></button>';
      if (!isSave) {
        var sv = PL.saved.slice(0, 6);
        if (sv.length) html += '<div class="sec">Guardados</div>' + sv.map(function (x, i) { return '<button class="place" data-s="' + i + '"><span class="ic">' + (x.kind === 'casa' ? '🏠' : x.kind === 'trabalho' ? '💼' : '⭐') + '</span><span class="tx"><b>' + esc(x.name) + '</b><span>' + esc(x.address || '') + '</span></span></button>'; }).join('');
        if (PL.recent.length) html += '<div class="sec">Recentes</div>' + PL.recent.map(function (x, i) { return '<button class="place" data-r="' + i + '"><span class="ic">🕘</span><span class="tx"><b>' + esc(x.name) + '</b><span>' + esc(x.address) + '</span></span></button>'; }).join('');
      }
      r.innerHTML = html;
      if ($('#sMap', r)) $('#sMap', r).onclick = function () { closeSearch(); if (isPick) { S.pstate = 'idle'; pIdle(); } else pickDestOnMap(); };
      if ($('#sGps', r)) $('#sGps', r).onclick = function () { closeSearch(); $('#fabMe') && $('#fabMe').click(); };
      $$('[data-s]', r).forEach(function (b) { b.onclick = function () { pickRes(PL.saved[+b.dataset.s]); }; });
      $$('[data-r]', r).forEach(function (b) { b.onclick = function () { pickRes(PL.recent[+b.dataset.r]); }; });
      return;
    }
    list = LUG.merge(srvList, GEO.local(q, near).filter(function (x) { return !near || haversine(near, x) < 120000 || /Cidade/.test(x.address); })).concat(netList || []);
    r.innerHTML = list.length ? list.map(function (x, i) { return '<button class="place" data-i="' + i + '"><span class="ic">' + (x.src === 'photon' ? '🌍' : x.out ? '⚠️' : '📍') + '</span><span class="tx"><b>' + esc(x.name) + '</b><span>' + esc(x.address) + (near ? ' · ' + km(haversine(near, x)) : '') + (x.out ? ' · fora da área de serviço' : '') + '</span></span></button>'; }).join('')
      : '<p class="muted center" style="margin-top:30px">Sem resultados para «' + esc(q) + '».<br><span class="small">Tente outro nome ou escolha no mapa.</span></p><button class="btn ghost" id="sMap2">Escolher no mapa</button>';
    $$('[data-i]', r).forEach(function (b) { b.onclick = function () { pickRes(list[+b.dataset.i]); }; });
    if ($('#sMap2', r)) $('#sMap2', r).onclick = function () { closeSearch(); if (isPick) pIdle(); else pickDestOnMap(); };
  };
  var tmr;
  var stmr;
  inp.oninput = function () {
    var q = inp.value.trim(); clearTimeout(tmr); clearTimeout(stmr); srvList = null; render(q);
    if (q.length >= 2) stmr = setTimeout(function () { LUG.server(q, near).then(function (l) { if (inp.value.trim() === q && l) { srvList = l; render(q); } }); }, 250);
    if (q.length >= 3 && GEO.local(q, near).length < 3) tmr = setTimeout(function () { GEO.net(q, near).then(function (l) { if (inp.value.trim() === q) render(q, l); }); }, 700);
  };
  render(isPick ? '' : '');
}

/* ---------------- percurso + categorias + preço antes de pedir ---------------- */
function showRoute() {
  S.pstate = 'route'; FLEET.onUpdate = renderEtas;
  $('#cpin').classList.add('hidden'); $('#vf').classList.add('hidden'); if ($('#nearBtn')) $('#nearBtn').classList.add('hidden');
  MAPV.marker('a', S.pickup, '<div class="mk-a">A</div>');
  MAPV.marker('b', S.dest, '<div class="mk-b">B</div>');
  MAPV.fit([S.pickup, S.dest], { top: 130, bottom: 490, left: 60, right: 60 });
  $('#sb').innerHTML = '<div style="padding:18px 0" class="center"><div class="spinner dk"></div><p class="small muted">A calcular o percurso e o preço…</p></div>';
  makeSheet($('#sheet'), [470, 'max'], 0, function (i, v) { fabsAbove(v); });
  if (!$('#rBack')) { var b = document.createElement('button'); b.className = 'icon-btn'; b.id = 'rBack'; b.innerHTML = '‹'; b.setAttribute('aria-label', 'Voltar'); $('.fl-top').replaceChild(b, $('#bMenu')); b.onclick = backToIdle; }
  ROUTE.get(S.pickup, S.dest, S.cat).then(function (r) {
    if (S.pstate !== 'route') return;
    S.route = r;
    MAPV.line('route', r.coords, { color: THEME.dark() ? '#ff4d68' : '#111318', width: 5, dash: r.estimated });
    $('#rchip').classList.remove('hidden');
    $('#rchip').textContent = (r.estimated ? '≈ ' : '') + km(r.distance_m) + ' · ' + mins(r.duration_s);
    S.quotes = null; renderQuotes(); fetchQuotes();
  });
}
function backToIdle() {
  var b = $('#rBack'); if (b) { var m = document.createElement('button'); m.className = 'icon-btn'; m.id = 'bMenu'; m.innerHTML = '☰'; m.onclick = openDrawer; $('.fl-top').replaceChild(m, b); }
  MAPV.setView(S.pickup, 16); pIdle();
}
function fetchQuotes() {
  S.quoteErr = null;
  return API.rpc('app_quote', { p_category_code: null, p_o_lon: S.pickup.lon, p_o_lat: S.pickup.lat, p_o_address: S.pickup.address.replace(/^Aqui: /, ''), p_d_lon: S.dest.lon, p_d_lat: S.dest.lat, p_d_address: S.dest.address })
    .then(function (q) { S.quotes = q; S.quotedAt = Date.now(); if (S.pstate === 'route') renderQuotes(); return q; })
    .catch(function (e) { S.quoteErr = errMsg(e); if (S.pstate === 'route') renderQuotes(); throw e; });
}
function renderEtas() { CATS.forEach(function (c) { var e = $('#eta-' + c); if (e) { var m = S.pickup && FLEET.eta(c, S.pickup); e.textContent = m ? m + ' min' : 'sem parceiros perto'; } }); }
function renderQuotes() {
  var sb = $('#sb'); if (!sb || !S.route) return;
  var q = S.quotes || [], city = CITY.at(S.pickup), cityCode = city ? city.code : 'CHIMOIO';
  var byCat = {}; q.forEach(function (x) { byCat[x.category_code] = x; });
  if (byCat[S.cat] && byCat[S.cat].error) { var f = q.filter(function (x) { return !x.error; })[0]; if (f) S.cat = f.category_code; }
  var html = CATS.map(function (c) {
    var x = byCat[c], est = CITY.estimate(cityCode, c, S.route.distance_m, Math.round(S.route.distance_m / (CAT[c].speed / 3.6)));
    var price = x && !x.error ? mzn(x.total_fare) : (x && x.error ? '' : '≈ ' + mzn(est));
    var sub = x && x.error ? esc(errMsg({ message: x.error })) : CAT[c].desc;
    var eta = FLEET.eta(c, S.pickup);
    return '<button class="cat ' + (c === S.cat ? 'on' : '') + '" data-c="' + c + '" ' + (x && x.error ? 'disabled' : '') + '><div class="em">' + MV_ICONS.side[c] + '</div>' +
      '<div class="nm"><b>' + CAT[c].nome + '</b><span>' + (x && x.error ? '' : '<span class="eta" id="eta-' + c + '">' + (eta ? eta + ' min' : 'sem parceiros perto') + '</span> · ') + sub + '</span></div>' +
      '<div class="pr">' + price + (x && !x.error ? '<small>preço final</small>' : '<small>' + (S.quoteErr ? 'estimativa' : 'a confirmar') + '</small>') + '</div></button>';
  }).join('');
  var sel = byCat[S.cat];
  html += '<div class="sec">Pagamento</div><div class="chips one">' + Object.keys(PAY).map(function (k) { return '<button class="chip ' + (S.pay === k ? 'on' : '') + '" data-p="' + k + '">' + PAY[k] + '</button>'; }).join('') + '</div>' +
    (S.quoteErr ? '<p class="small" style="color:var(--brand);margin-top:10px">' + esc(S.quoteErr) + ' <a href="#" id="qRe">Tentar de novo</a></p>' : '') +
    (S.cat === 'mova_moto' ? '<div class="safe-tip" id="qHelmet">🪖 Moto: o parceiro tem de lhe dar um capacete. Não viaje sem capacete.</div>' : '') +
    (SAFE.night() ? '<div class="safe-tip night" id="qNight">🌙 À noite: confirme a matrícula e o código de recolha e partilhe a viagem.</div>' : '') +
    SELFIE.tipHtml() + NEAR.reqHtml() +
    '<div class="row" style="margin-top:12px"><button class="btn line" id="bRqCancel" style="flex:0 0 34%">Cancelar</button><button class="btn" id="bReq" ' + (sel && !sel.error ? '' : 'disabled') + '>Pedir ' + CAT[S.cat].nome + (sel && !sel.error ? ' · ' + mzn(sel.total_fare) : '') + '</button></div>' +
    '<p class="tiny muted center" style="margin:8px 0 0">' + (city ? 'Tarifa de ' + esc(city.nome) + '. ' : '') + (S.pay !== 'dinheiro' ? PAY[S.pay] + ': no fim indica a referência da transacção.' : 'Pague em numerário ao parceiro.') + (S.route.estimated ? ' Distância estimada.' : '') + '</p>';
  sb.innerHTML = html;
  $$('.cat', sb).forEach(function (b) { b.onclick = function () { S.cat = b.dataset.c; LS.set('cat', S.cat); renderQuotes(); }; });
  $$('.chip[data-p]', sb).forEach(function (b) { b.onclick = function () { S.pay = b.dataset.p; LS.set('pay', S.pay); renderQuotes(); }; });
  if ($('#qRe')) $('#qRe').onclick = function (e) { e.preventDefault(); fetchQuotes(); };
  NEAR.reqBind(renderQuotes);
  $('#bRqCancel').onclick = function () { backToIdle(); };
  $('#bReq').onclick = function () {
    var b = this; busy(b, true);
    var doReq = function () { var s = S.quotes.filter(function (x) { return x.category_code === S.cat; })[0]; var pk = NEAR.pick && NEAR.pick.c === S.cat ? NEAR.pick.k : null;
      return API.rpcOpt('app_request_trip_v3', { p_quote_id: s.quote_id, p_payment_method: S.pay, p_versao: VERSION, p_preferido: pk }, '__no').then(function (r) { if (r !== '__no') { NEAR.sent(r); return r; } return API.rpcOpt('app_request_trip_v2', { p_quote_id: s.quote_id, p_payment_method: S.pay, p_versao: VERSION }, '__no'); }).then(function (r) { return r === '__no' ? API.rpc('app_request_trip', { p_quote_id: s.quote_id, p_payment_method: S.pay }) : r; }); };
    var p = (Date.now() - (S.quotedAt || 0) > 240000) ? fetchQuotes().then(doReq) : doReq();
    p.then(function (t) {
      PL.addRecent(S.dest); S.trip = t; S.dest = null; S.route = null;
      API.rpcOpt('app_dispatch_trip', { p_trip_id: t.id }, null).catch(function () {});
      go('viagem');
    }).catch(function (e) {
      busy(b, false);
      toast(errMsg(e), true); if (/expirad|estimativa/i.test(e.message)) fetchQuotes();
    });
  };
}

/* ================= PASSAGEIRO: viagem em curso ================= */
SCREENS.viagem = function () {
  app().innerHTML = '<div class="mapwrap"><div id="map"></div>' +
    '<div class="fl-top"><div class="city-chip" id="tChip">MOVAYAKO</div><div class="grow"></div><button class="sos-btn" id="bSOS">SOS</button></div>' +
    '<div class="fabs" id="fabs"><button class="icon-btn" id="zIn">+</button><button class="icon-btn" id="zOut">−</button><button class="icon-btn" id="bFollow" aria-label="Seguir o parceiro">🎯</button></div>' +
    '<div class="sheet" id="sheet"><div class="grab"><i></i></div><div class="body" id="sb"></div></div></div>';
  var t0 = S.trip;
  MAPV.create($('#map'), t0 && t0.origin ? [t0.origin.lat, t0.origin.lon] : CFG.center, 15);
  $('#zIn').onclick = function () { MAPV.zoom(1); }; $('#zOut').onclick = function () { MAPV.zoom(-1); };
  S.follow = true; var userMoved = false;
  MAPV.on('dragstart', function () { userMoved = true; S.follow = false; $('#bFollow') && ($('#bFollow').style.opacity = '.55'); });
  $('#bFollow').onclick = function () { S.follow = true; userMoved = false; this.style.opacity = '1'; render(true); };
  $('#bSOS').onclick = function () { sosModal(S.trip); };
  var sheet = makeSheet($('#sheet'), [300, 'max'], 0, function (i, v) { fabsAbove(v); });
  var anim = { from: null, to: null, t0: 0, pos: null, h: 0 }, raf;
  var animate = function () {
    if (S.screen !== 'viagem') return;
    if (anim.to) {
      var t = Math.min(1, (performance.now() - anim.t0) / (anim.dur || 3800)), e = anim.dur ? t : t * (2 - t);
      anim.pos = { lat: anim.from.lat + (anim.to.lat - anim.from.lat) * e, lon: anim.from.lon + (anim.to.lon - anim.from.lon) * e };
      var tv = (S.trip && S.trip.driver && S.trip.driver.vehicle) || {};
      MAPV.marker('car', anim.pos, VEH.html(S.trip && S.trip.category_code, tv.colour, tv.plate, 'me'), { rotIn: anim.h });
    }
    raf = requestAnimationFrame(animate);
  };
  raf = requestAnimationFrame(animate);
  // 1.1.3: posição do parceiro ao vivo (~1 s, canal privado) → movimento suave sem esperar pela consulta de 3 s
  S.onLivePos = function (p) {
    if (S.screen !== 'viagem' || !S.trip || !S.trip.driver) return;
    var q = { lat: +p.lat, lon: +p.lon };
    if (!anim.to) { anim.from = q; anim.to = q; anim.pos = q; anim.h = p.h || 0; anim.t0 = performance.now(); return; }
    anim.h = haversine(anim.pos, q) > 3 ? bearing(anim.pos, q) : (p.h != null ? +p.h : anim.h);
    anim.from = anim.pos; anim.to = q; anim.t0 = performance.now(); anim.dur = Math.min(2500, Math.max(600, LIVE.gap || 1000));
    S.trip.driver.location = { lat: q.lat, lon: q.lon, heading: anim.h, last_location_at: new Date().toISOString() };
    if (S.follow && !userMoved && (!S.lastFollow || haversine(S.lastFollow, q) > 60)) { S.lastFollow = q; MAPV.setView(q, null, true); }
  };
  var lastKey = '', lastDispatch = 0;
  var render = function (forceFit) {
    var t = S.trip; if (!t || !$('#sb')) return;
    var st = t.status;
    if (st === 'concluida') return go('avaliar');
    MAPV.marker('a', t.origin, '<div class="mk-a">A</div>'); MAPV.marker('b', t.destination, '<div class="mk-b">B</div>');
    var dl = t.driver && t.driver.location;
    if (dl) {
      var p = { lat: +dl.lat, lon: +dl.lon };
      if (!anim.to) { anim.from = p; anim.to = p; anim.pos = p; anim.h = dl.heading || 0; }
      else if (haversine(anim.to, p) > 1 && !LIVE.fresh()) { anim.dur = 0; anim.h = haversine(anim.pos, p) > 4 ? bearing(anim.pos, p) : (dl.heading || anim.h); anim.from = anim.pos; anim.to = p; anim.t0 = performance.now(); }
    }
    var target = (st === 'em_andamento' || st === 'passageiro_recolhido') ? t.destination : t.origin;
    if (dl && ACTIVE.indexOf(st) >= 0) MAPV.line('route', [[+dl.lat, +dl.lon], [target.lat, target.lon]], { color: '#E60023', width: 4, dash: true });
    else MAPV.line('route', [[t.origin.lat, t.origin.lon], [t.destination.lat, t.destination.lon]], { color: '#111318', width: 4, dash: true });
    var key = st + (dl ? 'd' : '');
    if (forceFit || key !== lastKey) { lastKey = key; MAPV.fit(st === 'procura_motorista' || st === 'solicitada' ? [t.origin] : [dl, target], { top: 140, bottom: 340, left: 60, right: 60 }); }
    else if (S.follow && dl && !userMoved && (!S.lastFollow || haversine(S.lastFollow, { lat: +dl.lat, lon: +dl.lon }) > 25)) { S.lastFollow = { lat: +dl.lat, lon: +dl.lon }; MAPV.fit([S.lastFollow, target], { top: 140, bottom: 340, left: 60, right: 60 }); }
    var c = CITY.at(t.origin); $('#tChip').textContent = (c ? '📍 ' + c.nome + ' · ' : '') + '#' + t.trip_number;
    var html = '';
    if (st === 'cancelada' || st === 'sem_motorista' || st === 'expirada') {
      html = '<div class="status-title">' + esc(TRIP_STATUS[st]) + '</div><p class="muted">' + (st === 'sem_motorista' ? 'Nenhum parceiro aceitou a tempo. Tente de novo ou escolha outra modalidade.' : st === 'cancelada' ? 'A viagem foi cancelada' + (t.cancelled_by === 'motorista' ? ' pelo parceiro.' : '.') : 'O pedido expirou.') + '</p><button class="btn" id="bAgain">Pedir de novo</button>';
      $('#sb').innerHTML = html; $('#bSOS') && $('#bSOS').classList.add('hidden');
      $('#bAgain').onclick = function () { S.trip = null; S.dest = t.destination ? { lat: t.destination.lat, lon: t.destination.lon, address: t.destination_address || '', name: t.destination_address || '' } : null; S.pickup = t.origin ? { lat: t.origin.lat, lon: t.origin.lon, address: t.origin_address || GEO.reverse(t.origin) } : S.pickup; go('passageiro'); };
      return;
    }
    var step = STEP[st] || 0;
    html += '<div class="steps">' + [1, 2, 3, 4].map(function (i) { return '<i class="' + (step >= i ? 'on' : '') + '"></i>'; }).join('') + '</div>';
    if (st === 'procura_motorista' || st === 'solicitada') {
      MAPV.marker('pulse', t.origin, '<div class="pulse-ring"></div>');
      html += '<div class="searching"><div class="pulse"></div><div class="grow"><div class="status-title">À procura de parceiro…</div><div class="muted small">' + esc((CAT[t.category_code] || {}).nome || t.category_name) + ' · ' + mzn(t.total_estimated) + ' · ' + esc(PAY[t.payment_method] || t.payment_method) + '</div></div></div>' +
        '<p class="small muted">Enviámos o pedido aos parceiros de ' + esc(((CAT[t.category_code] || {}).nome || '').toLowerCase()) + ' mais próximos' + (c ? ' em ' + esc(c.nome) : '') + '.</p>' +
        NEAR.prefHtml(t) + '<button class="btn line" id="bCancelTop" style="margin:6px 0 4px">✖ Cancelar pedido</button>';
    } else {
      MAPV.marker('pulse', null);
      var d = t.driver || {}, v = d.vehicle || {}, pin = (S.pins || {})[t.id];
      if (pin === undefined && ['aceite', 'motorista_a_caminho', 'motorista_chegou'].indexOf(st) >= 0) {
        S.pins = S.pins || {}; S.pins[t.id] = null;
        API.rpcOpt('app_seg_pin', { p_trip_id: t.id }, null).then(function (r) { S.pins[t.id] = r; if (S.screen === 'viagem') render(); }).catch(function () { delete S.pins[t.id]; });
      }
      var eta = dl && target ? Math.max(1, Math.round(haversine({ lat: +dl.lat, lon: +dl.lon }, target) * 1.3 / ((CAT[t.category_code] || CAT.mova_car).speed / 3.6) / 60)) : null;
      var sub = st === 'motorista_chegou' ? 'O parceiro está à sua espera.' : (st === 'em_andamento' || st === 'passageiro_recolhido') ? 'Boa viagem! Chegada em ~' + (eta || '—') + ' min.' : 'Chega em ~' + (eta || '—') + ' min' + (dl && t.origin ? ' (' + km(Math.round(haversine({ lat: +dl.lat, lon: +dl.lon }, t.origin))) + ')' : '') + '.';
      html += '<div class="status-title">' + esc(TRIP_STATUS[st]) + '</div><p class="muted small" style="margin:2px 0 12px">' + sub + '</p>' +
        CONTACT.passengerCard(t) +
        (st !== 'em_andamento' && st !== 'passageiro_recolhido' ? '<div class="safe-tip" id="tCheck">✅ Antes de entrar confirme: nome <b>' + esc((d.name || '').split(' ')[0]) + '</b>, matrícula <b>' + esc(v.plate || '—') + '</b> e ' + esc(((CAT[t.category_code] || {}).nome || 'veículo').toLowerCase()) + (v.colour || v.model ? ' <b>' + esc([v.make, v.model].filter(Boolean).join(' ')) + (v.colour ? ' ' + esc(String(v.colour).toLowerCase()) : '') + '</b>' : '') + '.' + (t.category_code === 'mova_moto' ? ' Use o capacete que o parceiro lhe dá.' : '') + '</div>' : '') +
        (pin && pin.selfie_necessaria && !pin.pin && st !== 'em_andamento' && st !== 'passageiro_recolhido' ? SELFIE.pinBoxHtml(pin) : '') +
        MSG.html(t, 'passageiro') +
        (pin && pin.pin && !pin.confirmado && st !== 'em_andamento' && st !== 'passageiro_recolhido' ? '<div class="pin-box" id="tPin"><span>🔐 Código de recolha</span><b>' + esc(pin.pin) + '</b><small>Diga-o ao parceiro só quando estiver junto do veículo. Sem este código a viagem não começa.</small></div>' : '') +
        (SAFE.night() ? '<div class="safe-tip night" id="tNight">🌙 Viagem nocturna: partilhe a viagem com alguém de confiança. <a href="#" id="bNight">Partilhar agora</a></div>' : '') +
        '<div class="acts" style="grid-template-columns:repeat(3,1fr)"><button id="bWa"><i>🛡️</i>' + (SAFE.contact() ? 'Contacto' : 'Enviar viagem') + '</button><button id="bShare"><i>📤</i>Partilhar</button><button class="sos" id="bSos2"><i>🆘</i>SOS</button></div>';
    }
    html += '<div style="margin-top:8px"><div class="kv"><span>Partida</span><span>' + esc(t.origin_address || '—') + '</span></div><div class="kv"><span>Destino</span><span>' + esc(t.destination_address || '—') + '</span></div><div class="kv"><span>Preço</span><b>' + mzn(t.total_estimated) + '</b></div><div class="kv"><span>Pagamento</span><span>' + esc(PAY[t.payment_method]) + '</span></div></div>';
    if (st !== 'em_andamento' && st !== 'passageiro_recolhido' && st !== 'procura_motorista' && st !== 'solicitada') html += '<button class="btn line" id="bCancel" style="margin-top:10px">✖ Cancelar viagem</button>';
    $('#sb').innerHTML = html;
    if ($('#bCancel')) $('#bCancel').onclick = function () { cancelTrip('passageiro'); };
    if ($('#bCancelTop')) $('#bCancelTop').onclick = function () { cancelTrip('passageiro'); };
    if ($('#bSelfie')) $('#bSelfie').onclick = function () { SELFIE.take(t).then(function () { delete S.pins[t.id]; toast('Selfie guardada. Já pode ver o código de recolha.'); render(); }, function (e) { if (e && !e.cancelled) toast(errMsg(e), true); }); };
    CONTACT.bind(t, 'passageiro');
    MSG.bind(t, 'passageiro'); LIVE.follow(t, 'passageiro');
    // 1.1.4: link de acompanhamento ao vivo (a família vê o veículo a andar no mapa até chegar); sem ligação, envia o texto antigo
    if ($('#bShare')) $('#bShare').onclick = function () { LIVESHARE.share(t, false); };
    if ($('#bWa')) $('#bWa').onclick = function () { LIVESHARE.share(t, true); };
    if ($('#bNight')) $('#bNight').onclick = function (e) { e.preventDefault(); LIVESHARE.share(t, true); };
    if ($('#bSos2')) $('#bSos2').onclick = function () { sosModal(t); };
    sheet.refresh();
  };
  var tick = function () {
    API.rpc('app_active_trip', { p_role: 'passageiro' }).then(function (t) {
      if (S.screen !== 'viagem') return;
      if (!t) { S.trip = null; return go('passageiro'); }
      S.trip = t; render(); TRIPWATCH.check(t);
      NEAR.prefPoll(t, render);
      if ((t.status === 'procura_motorista' || t.status === 'solicitada') && Date.now() - lastDispatch > (NEAR.fast(t) ? 2500 : 8000)) { lastDispatch = Date.now(); API.rpcOpt('app_dispatch_trip', { p_trip_id: t.id }, null).catch(function () {}); }
      schedule(tick, ACTIVE.indexOf(t.status) >= 0 ? 3000 : CFG.pollSeconds * 1000);
    }).catch(function (e) { if (S.screen === 'viagem') { console.warn(e.message); schedule(tick, 6000); } });
  };
  render(true); schedule(tick, 1200);
};
/* Alerta de desvio de percurso e de paragem longa (no telemóvel do passageiro) */
var TRIPWATCH = {
  STOP_MS: 4 * 60000, STOP_M: 40, DEV_MIN_M: 1200, SNOOZE_MS: 8 * 60000,
  st: null,
  segDist: function (p, a, b) {   // distância (m) do ponto p ao segmento a→b (projecção local)
    var k = 111320, cl = Math.cos(a.lat * Math.PI / 180);
    var bx = (b.lon - a.lon) * k * cl, by = (b.lat - a.lat) * k, px = (p.lon - a.lon) * k * cl, py = (p.lat - a.lat) * k;
    var L = bx * bx + by * by, u = L ? Math.max(0, Math.min(1, (px * bx + py * by) / L)) : 0;
    return Math.sqrt(Math.pow(px - u * bx, 2) + Math.pow(py - u * by, 2));
  },
  check: function (t, now) {
    now = now || Date.now();
    var on = t && (t.status === 'em_andamento' || t.status === 'passageiro_recolhido');
    var dl = t && t.driver && t.driver.location;
    if (!on) { TRIPWATCH.st = null; return null; }
    if (!dl) return null;
    var p = { lat: +dl.lat, lon: +dl.lon }, w = TRIPWATCH.st;
    if (!w || w.trip !== t.id) w = TRIPWATCH.st = { trip: t.id, start: now, anchor: p, anchorAt: now, snooze: 0 };
    var reason = null;
    if (haversine(w.anchor, p) > TRIPWATCH.STOP_M) { w.anchor = p; w.anchorAt = now; }
    else if (now - w.anchorAt > TRIPWATCH.STOP_MS && haversine(p, t.destination) > 300) reason = 'paragem';
    var len = haversine(t.origin, t.destination), lim = Math.max(TRIPWATCH.DEV_MIN_M, len * 0.4);
    if (!reason && TRIPWATCH.segDist(p, t.origin, t.destination) > lim) reason = 'desvio';
    if (reason && now > w.snooze) { w.snooze = now + TRIPWATCH.SNOOZE_MS; TRIPWATCH.alert(t, reason, Math.round((now - w.anchorAt) / 60000)); }
    return reason;
  },
  alert: function (t, reason, minutos) {
    if (navigator.vibrate) try { navigator.vibrate([300, 150, 300]); } catch (e) {}
    modal('<h2>Está tudo bem?</h2><p class="muted small" id="twMsg">' + (reason === 'paragem' ? 'O veículo está parado há ' + nv(minutos, 'minuto', 'minutos') + '.' : 'O veículo afastou-se bastante do caminho para o destino.') + ' Se algo não estiver bem, peça ajuda.</p>' +
      '<button class="btn ok" id="twOk" style="margin-bottom:8px">Está tudo bem</button><button class="btn dark" id="twShare" style="margin-bottom:8px">📤 Avisar contacto de confiança</button><button class="btn" id="twSos">🆘 SOS</button>', function (m) {
      $('#twOk', m).onclick = closeModal;
      $('#twShare', m).onclick = function () { SAFE.shareTrusted('A minha viagem ' + (reason === 'paragem' ? 'está parada' : 'saiu do caminho') + '. ' + tripShareText(t)); };
      $('#twSos', m).onclick = function () { closeModal(); sosModal(t); };
    });
  }
};
function tripShareText(t) {
  var d = t && t.driver, v = (d && d.vehicle) || {}, dl = d && d.location;
  return 'Estou numa viagem MOVAYAKO' + (d ? ' com ' + d.name + ' (' + [v.colour, v.make, v.model].filter(Boolean).join(' ') + ', matrícula ' + (v.plate || '—') + ')' : '') +
    (t && t.destination_address ? '. Destino: ' + t.destination_address : '') +
    (dl ? '. Posição do veículo agora: https://maps.google.com/?q=' + (+dl.lat).toFixed(5) + ',' + (+dl.lon).toFixed(5) : (S.me ? '. A minha posição: https://maps.google.com/?q=' + S.me.lat.toFixed(5) + ',' + S.me.lon.toFixed(5) : '')) + ' · viagem #' + (t ? t.trip_number : '');
}

/* ---------------- SOS ---------------- */
function sosModal(t) {
  var c = SAFE.contact();
  modal('<h2>🆘 Emergência</h2><p class="muted small">Em perigo? Ligue já para as autoridades. O alerta avisa a equipa MOVAYAKO com a sua posição (actualizada a cada 20 s) e os dados da viagem.</p>' +
    '<button class="btn" id="sAlert" style="margin-bottom:10px">' + (SAFE.live ? '✅ Alerta activo — a enviar a posição' : '🚨 Enviar alerta à MOVAYAKO') + '</button>' +
    '<div class="row" style="margin-bottom:8px">' + EMERG.slice(0, 2).map(function (e) { return '<a class="btn dark sm" href="tel:' + e[2] + '">' + e[0] + ' ' + e[1] + ' ' + e[2] + '</a>'; }).join('') + '</div>' +
    '<div class="row" style="margin-bottom:10px"><a class="btn dark sm" href="tel:' + EMERG[2][2] + '">' + EMERG[2][0] + ' ' + EMERG[2][1] + ' ' + EMERG[2][2] + '</a>' + (CFG.supportPhone ? '<a class="btn dark sm" href="tel:' + esc(CFG.supportPhone) + '">📞 MOVAYAKO</a>' : '') + '</div>' +
    '<button class="btn dark sm" id="sShare" style="margin-bottom:10px">📤 ' + (c ? 'Avisar ' + esc(c.name || 'contacto de confiança') : 'Partilhar a viagem') + '</button>' +
    '<button class="btn ghost" id="sNo">Fechar</button>', function (m) {
    $('#sNo', m).onclick = closeModal;
    $('#sShare', m).onclick = function () { var tx = '🆘 PRECISO DE AJUDA. ' + tripShareText(t); if (!t || !t.id || S.role === 'motorista') return SAFE.shareTrusted(tx); LIVESHARE.link(t).then(function (u) { SAFE.shareTrusted(tx + ' · Ao vivo: ' + u); }, function () { SAFE.shareTrusted(tx); }); };
    if (SAFE.live) $('#sAlert', m).disabled = true;
    $('#sAlert', m).onclick = function () {
      var b = this; busy(b, true);
      var send = function (p) { return API.rpc('app_sos', { p_trip_id: t ? t.id : null, p_lon: p ? p.lon : null, p_lat: p ? p.lat : null, p_message: 'SOS na app (' + (S.role === 'motorista' ? 'parceiro' : 'passageiro') + ')' }); };
      (S.me ? Promise.resolve(S.me) : locateOnce()).then(send).then(function (r) {
        busy(b, false); b.disabled = true; b.innerHTML = '✅ Alerta enviado — a enviar a posição'; toast('Alerta SOS enviado. Se estiver em perigo, ligue 119.');
        SAFE.startLive(r && (r.id || r.sos_id) || null);
      }).catch(function (e) { busy(b, false); toast('Não foi possível enviar o alerta (' + errMsg(e) + '). Ligue 119.', true); });
    };
  });
}
function cancelTrip(role) {
  var t = role === 'passageiro' ? S.trip : (S.drv && S.drv.active_trip) || S.trip;
  var reasons = role === 'passageiro'
    ? [['passageiro_mudou_planos', 'Mudei de planos'], ['passageiro_espera_longa', 'O parceiro está a demorar'], ['passageiro_motorista_errado', 'Parceiro/veículo não corresponde']]
    : [['motorista_passageiro_ausente', 'Passageiro não apareceu'], ['motorista_avaria', 'Avaria do veículo']];
  modal('<h2>Cancelar a viagem?</h2><p class="muted small">Escolha o motivo:</p>' + reasons.map(function (r) { return '<button class="btn ghost" style="margin-bottom:8px" data-r="' + r[0] + '">' + r[1] + '</button>'; }).join('') + '<button class="btn dark" id="cNo">Voltar</button>', function (m) {
    $('#cNo', m).onclick = closeModal;
    $$('button[data-r]', m).forEach(function (b) {
      b.onclick = function () { busy(b, true); API.rpc('app_cancel_trip', { p_trip_id: t.id, p_reason_code: b.dataset.r }).then(function () { closeModal(); toast('Viagem cancelada'); if (role === 'passageiro') { S.trip = null; go('passageiro'); } else { S.drvTrip = null; DRV.poll(); go('parceiro'); } }).catch(function (e) { busy(b, false); toast(errMsg(e), true); }); };
    });
  });
}

/* ---------------- avaliação + pagamento ---------------- */
SCREENS.avaliar = function () {
  var t = S.trip, score = 5, pay = t.payment || {}, role = S.role, tags = {};
  var other = role === 'passageiro' ? (t.driver || {}) : (t.passenger || {});
  var payHtml = '';
  if (role === 'passageiro') {
    if (t.payment_method === 'dinheiro') payHtml = '<div class="kv"><span>Pagar em numerário</span><b>' + mzn(t.final_fare) + '</b></div>';
    else payHtml = '<div class="kv"><span>Pagar por ' + esc(PAY[t.payment_method]) + '</span><b>' + mzn(t.final_fare) + '</b></div>' +
      (pay.provider_reference ? '<p class="small muted">Referência registada: <b>' + esc(pay.provider_reference) + '</b> — a MOVAYAKO confirma o pagamento.</p>'
        : '<p class="small muted">' + PAYINFO.html(t) + '</p><div class="row"><input id="pRef" placeholder="Referência (ex.: 8H3K2L9M)"><button class="btn dark sm" id="pRefB" style="flex:0 0 auto;width:auto">Registar</button></div>');
  } else payHtml = t.cobrado_por === 'movayako' && t.payment_method !== 'dinheiro'
      ? '<div class="kv"><span>O passageiro paga à MOVAYAKO por ' + esc(PAY[t.payment_method]) + '</span><span>✔</span></div><div class="kv"><span>Recebe (na Carteira)</span><b>' + mzn(t.valor_parceiro != null ? t.valor_parceiro : t.final_fare) + '</b></div>'
      : '<div class="kv"><span>' + (t.payment_method === 'dinheiro' ? '💵 Receba do passageiro em numerário' : 'Receba do passageiro por ' + esc(PAY[t.payment_method])) + '</span><b>' + mzn(t.cobrar != null ? t.cobrar : t.final_fare) + '</b></div><p class="tiny muted" style="margin:4px 0 0">É o preço que o passageiro viu na app. Os seus ganhos ficam na Carteira.</p>';
  var TAGS = role === 'passageiro' ? ['Condução segura', 'Simpatia', 'Pontualidade', 'Veículo limpo'] : ['Pontual', 'Educado', 'Pagou certo'];
  page('Viagem concluída', null, '<div class="card center"><div style="font-size:44px">🎉</div><h2>Chegou ao destino!</h2><p class="muted small">' + esc(t.destination_address || '') + '</p></div>' +
    '<div class="card">' + payHtml + '</div>' + (role === 'passageiro' ? '<button class="btn dark" id="rSafe" style="margin-bottom:12px">✔ Partilhar «Cheguei bem»</button>' : '') +
    '<div class="card center"><h3>Como foi ' + (role === 'passageiro' ? 'o parceiro' : 'o passageiro') + ' ' + esc((other.name || '').split(' ')[0]) + '?</h3><div class="stars" id="stars">' + [1, 2, 3, 4, 5].map(function (i) { return '<button data-s="' + i + '" class="on" aria-label="' + i + ' estrelas">★</button>'; }).join('') + '</div>' +
    '<div class="chips" style="justify-content:center;margin-bottom:10px">' + TAGS.map(function (x) { return '<button class="chip" data-tag="' + esc(x) + '">' + esc(x) + '</button>'; }).join('') + '</div>' +
    '<textarea id="rC" rows="2" placeholder="Comentário (opcional)"></textarea><div style="height:12px"></div><button class="btn" id="rGo">Enviar avaliação</button><button class="btn ghost" id="rSkip" style="margin-top:8px">Agora não</button>' +
    '<p class="small muted" style="margin-top:12px">Algo correu mal? <a href="#" id="rRec">Fazer uma reclamação</a><br><a href="#" id="rBlock">🚫 Não voltar a viajar com ' + esc((other.name || 'esta pessoa').split(' ')[0]) + '</a></p></div>');
  $$('#stars button').forEach(function (b) { b.onclick = function () { score = +b.dataset.s; $$('#stars button').forEach(function (x) { x.classList.toggle('on', +x.dataset.s <= score); }); }; });
  $$('[data-tag]').forEach(function (b) { b.onclick = function () { tags[b.dataset.tag] = !tags[b.dataset.tag]; b.classList.toggle('on', tags[b.dataset.tag]); }; });
  var done = function () { if (role === 'passageiro') { S.trip = null; go('passageiro'); } else { S.drvTrip = null; go('parceiro'); } };
  if ($('#pRefB')) $('#pRefB').onclick = function () {
    var b = this; busy(b, true);
    API.rpc('app_payment_reference', { p_trip_id: t.id, p_reference: $('#pRef').value }).then(function (r) { S.trip = r; toast('Referência registada'); go('avaliar'); }).catch(function (e) { busy(b, false); toast(errMsg(e), true); });
  };
  $('#rBlock').onclick = function (e) { e.preventDefault(); blockOther(t, other); };
  if ($('#rSafe')) $('#rSafe').onclick = function () { SAFECARD.share(t); };
  $('#rRec').onclick = function (e) { e.preventDefault(); FEEDBACK.preTrip = t.id; go('feedback', { novo: true, tipo: 'reclamacao' }); };
  $('#rGo').onclick = function () {
    var b = this; busy(b, true);
    var tg = Object.keys(tags).filter(function (k) { return tags[k]; });
    var com = (tg.length ? tg.join(', ') + '. ' : '') + $('#rC').value;
    API.rpc('app_rate_trip', { p_trip_id: t.id, p_score: score, p_comment: com.trim(), p_role: role }).then(function () { toast('Obrigado pela avaliação!'); done(); }).catch(function (e) { busy(b, false); toast(errMsg(e), true); });
  };
  $('#rSkip').onclick = function () { if (role === 'passageiro') { var k = (LS.get('skipRate', []) || []).concat([t.id]).slice(-20); LS.set('skipRate', k); } done(); };   // «Agora não» não volta a abrir esta avaliação
};

function blockOther(t, other) {
  var nm = esc((other.name || 'esta pessoa').split(' ')[0]);
  modal('<h2>Bloquear ' + nm + '?</h2><p class="muted small">Não voltam a ser juntos numa viagem MOVAYAKO. ' + nm + ' não é avisado. Se aconteceu algo grave, faça também uma reclamação ou use o SOS.</p>' +
    '<button class="btn" id="bkGo" style="margin-bottom:8px">🚫 Bloquear</button><button class="btn ghost" id="bkNo">Voltar</button>', function (m) {
    $('#bkNo', m).onclick = closeModal;
    $('#bkGo', m).onclick = function () {
      var b = this; busy(b, true);
      API.rpcOpt('app_seg_bloquear', { p_trip_id: t.id, p_motivo: 'bloqueio na app' }, '__no').then(function (r) {
        closeModal();
        if (r === '__no') { toast('O servidor ainda não tem esta função. Envie uma reclamação para a MOVAYAKO tratar.', true); FEEDBACK.preTrip = t.id; go('feedback', { novo: true, tipo: 'reclamacao' }); }
        else { var rb = $('#rBlock'); if (rb) rb.outerHTML = '<span id="rBlocked">🚫 Bloqueado</span>'; toast((other.name || '').split(' ')[0] + ' foi bloqueado.'); }
      }).catch(function (e) { busy(b, false); toast(errMsg(e), true); });
    };
  });
}

function tripRow(t) {
  var c = CAT[t.category_code] || { nome: t.category_name };
  var cls = t.status === 'concluida' ? 'ok' : (FINAL.indexOf(t.status) >= 0) ? 'red' : 'y';
  return '<div class="list-item"><div style="width:46px;flex:0 0 auto">' + (MV_ICONS.side[t.category_code] || '').replace('<svg', '<svg style="width:46px;height:32px"') + '</div><div class="grow"><b class="ell" style="display:block">' + esc(t.destination_address || 'Viagem #' + t.trip_number) + '</b><div class="small muted">' + dt(t.requested_at) + ' · #' + t.trip_number + ' · ' + esc(PAY[t.payment_method] || '') + '</div></div><div style="text-align:right;flex:0 0 auto"><b class="nowrap">' + mzn(t.final_fare != null ? t.final_fare : t.total_estimated) + '</b><div><span class="pill ' + cls + '">' + esc(TRIP_STATUS[t.status] || t.status) + '</span></div></div></div>';
}
SCREENS.historico = function () {
  var isD = S.role === 'motorista';
  page(isD ? 'Viagens feitas' : 'As minhas viagens', function () { go(isD ? 'parceiro' : 'passageiro'); }, '<div class="card" id="hist"><div class="spinner dk" style="margin:20px auto;display:block"></div></div>');
  API.rpc('app_trip_history', { p_role: isD ? 'motorista' : 'passageiro', p_limit: 50 }).then(function (h) {
    S.history = h;
    $('#hist').innerHTML = h.length ? h.map(tripRow).join('') : '<p class="muted center">Ainda não há viagens.</p>';
  }).catch(function (e) { $('#hist').innerHTML = '<p>' + esc(errMsg(e)) + '</p>'; });
};
SCREENS.lugares = function () {
  var draw = function () {
    var pg = page('Lugares guardados', function () { go('passageiro'); },
      '<div class="card">' + ['casa', 'trabalho'].map(function (k) { var x = PL.get(k); return '<div class="place"><span class="ic">' + (k === 'casa' ? '🏠' : '💼') + '</span><span class="tx"><b>' + (k === 'casa' ? 'Casa' : 'Trabalho') + '</b><span>' + esc(x ? x.address || x.name : 'Por definir') + '</span></span><button class="btn ghost sm" style="width:auto" data-set="' + k + '">' + (x ? 'Mudar' : 'Definir') + '</button></div>'; }).join('') + '</div>' +
      '<div class="card"><h3>Outros lugares</h3>' + (PL.saved.filter(function (x) { return x.kind === 'outro'; }).map(function (x, i) { return '<div class="place"><span class="ic">⭐</span><span class="tx"><b>' + esc(x.name) + '</b><span>' + esc(x.address || '') + '</span></span><button class="btn ghost sm" style="width:auto" data-del="' + i + '">Apagar</button></div>'; }).join('') || '<p class="small muted">Guarde lugares a partir dos destinos recentes:</p>') +
      PL.recent.slice(0, 5).map(function (x, i) { return '<div class="place"><span class="ic">🕘</span><span class="tx"><b>' + esc(x.name) + '</b><span>' + esc(x.address) + '</span></span><button class="btn ghost sm" style="width:auto" data-add="' + i + '">Guardar</button></div>'; }).join('') + '</div>' +
      (MISSING.app_lugares ? '<p class="tiny muted center">Guardados só neste telemóvel (o servidor ainda não tem a actualização 1.0.2).</p>' : ''));
    $$('[data-set]').forEach(function (b) { b.onclick = function () { openSearch('save-' + b.dataset.set); var obs = setInterval(function () { if (!$('#search')) { clearInterval(obs); setTimeout(draw, 400); } }, 300); }; });
    var outros = PL.saved.filter(function (x) { return x.kind === 'outro'; });
    $$('[data-del]').forEach(function (b) { b.onclick = function () { PL.remove(outros[+b.dataset.del]).then(draw, draw); }; });
    $$('[data-add]').forEach(function (b) { b.onclick = function () { var x = PL.recent[+b.dataset.add]; PL.save('outro', (x.name || 'Lugar').slice(0, 40), x).then(function () { toast('Lugar guardado'); draw(); }); }; });
  };
  PL.sync().then(draw); draw();
};
SCREENS.conta = function () {
  var p = S.profile || {}, u = p.user || {}, isD = S.role === 'motorista', d = p.driver;
  var rating = isD ? (d && d.rating_avg) : (p.passenger && p.passenger.rating_avg);
  var html = '<div class="card"><div class="driver"><div class="avatar">' + esc(initials(u.full_name)) + '</div><div class="grow"><b class="ell" style="display:block">' + esc(u.full_name || '') + '</b><div class="small muted">' + esc(u.phone || '') + ' · ★ ' + (rating ? Number(rating).toFixed(1) : 'sem avaliações') + '</div></div></div></div>';
  if (!isD) html += '<div class="card"><h3>Método de pagamento preferido</h3><div class="chips">' + Object.keys(PAY).map(function (k) { return '<button class="chip ' + (S.pay === k ? 'on' : '') + '" data-p="' + k + '">' + PAY[k] + '</button>'; }).join('') + '</div><p class="small muted" style="margin-bottom:0">M-Pesa, e-Mola e mKesh: no fim da viagem indica a referência da transacção e a MOVAYAKO confirma.</p></div>';
  else if (d) {
    html += '<div class="card"><h3>Parceiro ' + esc((CAT[d.category_code] || {}).nome || d.category_name || '') + '</h3>' +
      '<div class="kv"><span>Estado</span><span>' + statusPill(d.status) + '</span></div>' +
      (d.vehicle ? '<div class="kv"><span>Veículo</span><span>' + esc([d.vehicle.make, d.vehicle.model, d.vehicle.colour].filter(Boolean).join(' ')) + '</span></div><div class="kv"><span>Matrícula</span><span class="plate">' + esc(d.vehicle.plate) + '</span></div>' : '') +
      '</div><div class="card"><h3>Documentos</h3>' + ((d.documents || []).length ? d.documents.map(function (x) { var s = DOC_STATUS[x.status] || [x.status, '']; return '<div class="doc"><div class="nm">' + esc(DOC_LABEL[x.doc_type] || x.doc_type) + (x.storage_path === 'presencial' ? '<small>Entrega no escritório</small>' : '') + (x.rejection_reason ? '<small>' + esc(x.rejection_reason) + '</small>' : '') + '</div><span class="pill ' + s[1] + '">' + s[0] + '</span></div>'; }).join('') : '<p class="muted">Sem documentos.</p>') +
      (d.status === 'pendente' || d.status === 'rejeitado' ? '<button class="btn ghost" id="bDocs" style="margin-top:10px">Enviar / completar documentos</button>' : '') + '</div>' +
      '<div class="card"><h3>🔔 Toque de pedidos</h3><p class="small muted">O telefone toca alto quando chega um pedido, mesmo com a app fechada.</p><button class="btn ghost" id="bToque">Configurar e testar toque</button></div>';
  }
  var tc = SAFE.contact() || {};
  html += '<div class="card" id="cSafe"><h3>🛡️ Segurança</h3><label>Contacto de confiança (recebe a viagem por WhatsApp quando partilha ou usa o SOS)</label>' +
    '<input id="tcN" placeholder="Nome (ex.: Mãe)" value="' + esc(tc.name || '') + '"><div class="row" style="margin-top:8px"><input id="tcP" inputmode="tel" placeholder="84 123 4567" value="' + esc(tc.phone || '') + '"><button class="btn dark sm" id="tcS" style="flex:0 0 auto;width:auto">Guardar</button></div>' +
    '<p class="small muted">Fica só neste telemóvel. ' + (isD ? 'A sua posição só é enviada à MOVAYAKO quando está online ou em viagem.' : 'A sua posição só é enviada quando pede uma viagem, durante a viagem e num SOS.') + '</p>' +
    '<div class="sec" style="margin-top:6px">Pessoas bloqueadas</div><div id="bkList" class="small muted">—</div></div>';
  html += '<div class="card"><button class="btn ghost" id="bFb" style="margin-bottom:10px">💬 Sugestões e reclamações</button>' + (CFG.supportPhone ? '<a class="btn ghost" style="margin-bottom:10px" href="tel:' + esc(CFG.supportPhone) + '">📞 Ajuda MOVAYAKO</a>' : '') +
    '<button class="btn ghost" id="bSwitch" style="margin-bottom:10px">' + (isD ? '🙋 Mudar para «Quero viajar»' : '🚗 Mudar para «Quero conduzir»') + '</button><button class="btn dark" id="bOut">Terminar sessão</button></div><p class="small muted center ver-tap">MOVAYAKO ' + VERSION + ' · ' + esc(areaTxt()) + '</p>';
  page('Conta', function () { go(isD ? 'parceiro' : 'passageiro'); }, html);
  $$('.chip[data-p]').forEach(function (b) { b.onclick = function () { S.pay = b.dataset.p; LS.set('pay', S.pay); go('conta'); }; });
  if ($('#bDocs')) $('#bDocs').onclick = function () { go('registo', { step: 4 }); };
  if ($('#bToque')) $('#bToque').onclick = function () { S.prevScreen = 'conta'; go('toque'); };
  $('#bFb').onclick = function () { go('feedback'); };
  $('#tcS').onclick = function () {
    var ph = $('#tcP').value.trim();
    if (!ph) { SAFE.setContact(null); return toast('Contacto de confiança removido'); }
    if (!phoneValid(ph)) return toast('Número inválido. Use um número moçambicano (82–87).', true);
    SAFE.setContact({ name: $('#tcN').value.trim() || 'Contacto de confiança', phone: '+' + phoneDigits(ph) }); toast('Contacto de confiança guardado');
  };
  var drawBk = function (l) {
    if (!$('#bkList')) return;
    if (l === '__no') { $('#bkList').textContent = 'Disponível depois da actualização do servidor.'; return; }
    $('#bkList').innerHTML = (l || []).length ? l.map(function (x) { return '<div class="kv"><span>🚫 ' + esc(x.nome) + (x.viagem ? ' · viagem #' + x.viagem : '') + '</span><a href="#" data-unb="' + esc(x.id) + '">Desbloquear</a></div>'; }).join('') : 'Ninguém bloqueado.';
    $$('[data-unb]').forEach(function (a) { a.onclick = function (e) { e.preventDefault(); API.rpc('app_seg_desbloquear', { p_id: a.dataset.unb }).then(drawBk).catch(function (er) { toast(errMsg(er), true); }); }; });
  };
  API.rpcOpt('app_seg_bloqueios', {}, '__no').then(drawBk).catch(function () {});
  $('#bSwitch').onclick = switchRole; $('#bOut').onclick = logout;
  API.rpc('app_profile').then(function (np) { var ch = JSON.stringify(np) !== JSON.stringify(S.profile); S.profile = np; if (ch && S.screen === 'conta') go('conta'); }).catch(function () {});
};
function statusPill(s) { var m = { pendente: ['Em análise', 'y'], aprovado: ['Aprovado', 'ok'], rejeitado: ['Rejeitado', 'red'], suspenso: ['Suspenso', 'red'], bloqueado: ['Bloqueado', 'red'] }[s] || [s, '']; return '<span class="pill ' + m[1] + '">' + m[0] + '</span>'; }

/* ================= PARCEIRO: registo ================= */
SCREENS.registo = function (o) {
  var R = S.reg, step = o.step || R.step || 1, p = S.profile || {}, u = p.user || {};
  if (p.driver && step < 4) step = 4;
  R.step = step; LS.set('reg', R);
  var dots = '<div class="step-dots">' + [1, 2, 3, 4].map(function (i) { return '<i class="' + (i <= step ? 'on' : '') + '"></i>'; }).join('') + '</div>';
  var html = dots;
  if (step === 1) {
    html += '<h2>Com que veículo vai trabalhar?</h2><p class="muted small">Só recebe pedidos da sua categoria e da sua cidade. Os documentos pedidos dependem da categoria.</p>' +
      CATS.map(function (c) { return '<button class="cat ' + (R.cat === c ? 'on' : '') + '" data-c="' + c + '"><div class="em">' + MV_ICONS.side[c] + '</div><div class="nm"><b>' + CAT[c].nome + '</b><span>' + CAT[c].desc + '</span></div></button>'; }).join('') +
      PSELF.notice('registo') + '<div style="height:10px"></div><button class="btn" id="rNext" ' + (R.cat ? '' : 'disabled') + '>Continuar</button>';
  } else if (step === 2) {
    var ph = u.phone || accountPhone();
    html += '<h2>Os seus dados</h2><div class="card">' +
      '<label>Nome completo (como no BI)</label><input id="fN" value="' + esc(R.name || u.full_name || LS.get('lastName', '')) + '">' +
      '<label>Telemóvel</label><input id="fP" inputmode="tel" value="' + esc(ph || R.phone || LS.get('lastPhone', '')) + '"' + (ph ? ' readonly' : '') + '>' + (ph ? '<p class="small muted" style="margin:4px 0 0">É o número da sua conta (usado para entrar).</p>' : '') +
      '<label>Número do BI</label><input id="fB" value="' + esc(R.bi || '') + '" placeholder="Ex.: 110100123456A">' +
      '<label>Número da carta de condução</label><input id="fC" value="' + esc(R.carta || '') + '">' +
      '<label>Validade da carta</label><input id="fCV" type="date" value="' + esc(R.cartaVal || '') + '">' +
      '<label>Morada (bairro e cidade)</label><input id="fM" value="' + esc(R.morada || '') + '" placeholder="Ex.: Bairro 4, Chimoio"></div>' +
      '<button class="btn" id="rNext">Continuar</button>';
  } else if (step === 3) {
    html += '<h2>O seu ' + (R.cat === 'mova_car' ? 'carro' : R.cat === 'mova_moto' ? 'moto' : 'txopela') + '</h2><div class="card">' +
      '<label>Matrícula</label><input id="vP" style="text-transform:uppercase" value="' + esc(R.plate || '') + '" placeholder="Ex.: AFM 123 MC">' +
      '<div class="row"><div><label>Marca</label><input id="vMk" value="' + esc(R.make || '') + '" placeholder="' + (R.cat === 'mova_car' ? 'Toyota' : R.cat === 'mova_moto' ? 'Honda' : 'Bajaj') + '"></div><div><label>Modelo</label><input id="vMd" value="' + esc(R.model || '') + '" placeholder="' + (R.cat === 'mova_car' ? 'Vitz' : R.cat === 'mova_moto' ? 'CG 125' : 'RE') + '"></div></div>' +
      '<div class="row"><div><label>Ano</label><input id="vY" inputmode="numeric" value="' + esc(R.year || '') + '"></div><div><label>Cor</label>' + PSELF.colourSelect(R.colour) + '</div></div>' + PSELF.vehNote() + '</div>' +
      '<button class="btn" id="rNext">Guardar e continuar</button>';
  } else {
    var d = p.driver; var cat = (d && d.category_code) || R.cat || 'mova_car';
    var have = {}; ((d && d.documents) || []).forEach(function (x) { have[x.doc_type] = x; });
    html += PSELF.signupHtml() + '<h2>Documentos</h2><p class="muted small">Fotografe cada documento (legível, sem reflexos). Se preferir, toque em 🏢 e entregue o original no escritório MOVAYAKO.</p><div class="card">' +
      (DOCS[cat] || DOCS.mova_car).map(function (x) {
        var h = have[x[0]], s = h ? (DOC_STATUS[h.status] || [h.status, '']) : null;
        return '<div class="doc"><div class="nm">' + esc(DOC_LABEL[x[0]]) + (x[1] ? '' : ' <span class="small muted">(opcional)</span>') + (x[2] ? '<small>' + esc(x[2]) + '</small>' : '') + (h && h.storage_path === 'presencial' ? '<small>Entrega no escritório</small>' : '') + '</div>' +
          (h ? '<span class="pill ' + s[1] + '">' + s[0] + '</span>' :
            '<label class="btn dark sm" style="margin:0;width:auto;color:var(--bg)">📷 Foto<input type="file" accept="image/*,application/pdf" data-doc="' + x[0] + '"></label><button class="btn ghost sm" style="width:auto" data-off="' + x[0] + '" aria-label="Entregar no escritório">🏢</button>') + '</div>';
      }).join('') + '</div>' +
      '<p class="small muted">A equipa MOVAYAKO verifica tudo no painel e aprova a sua conta.</p>' +
      '<button class="btn" id="rSubmit">Submeter para aprovação</button>';
  }
  page('Registo de parceiro', step > 1 && step < 4 ? function () { R.step = step - 1; LS.set('reg', R); go('registo', { step: step - 1 }); } : function () { LS.set('role', null); S.role = null; go('escolha'); }, html);
  if (step === 1) {
    $$('.cat').forEach(function (b) { b.onclick = function () { R.cat = b.dataset.c; LS.set('reg', R); go('registo', { step: 1 }); }; });
    $('#rNext').onclick = function () { go('registo', { step: 2 }); };
  } else if (step === 2) {
    $('#rNext').onclick = function () {
      R.name = $('#fN').value.trim(); R.phone = $('#fP').value.trim(); R.bi = $('#fB').value.trim(); R.carta = $('#fC').value.trim(); R.cartaVal = $('#fCV').value; R.morada = $('#fM').value.trim();
      LS.set('reg', R);
      if (R.name.length < 3) return toast('Indique o nome completo', true);
      if (!phoneValid(R.phone)) return toast('Telemóvel inválido', true);
      if (R.bi.length < 5) return toast('Indique o número do BI', true);
      if (R.carta.length < 3) return toast('Indique o número da carta de condução', true);
      go('registo', { step: 3 });
    };
  } else if (step === 3) {
    $('#rNext').onclick = function () {
      var b = this;
      R.plate = $('#vP').value.trim().toUpperCase(); R.make = $('#vMk').value.trim(); R.model = $('#vMd').value.trim(); R.year = $('#vY').value.trim(); R.colour = $('#vC').value.trim(); LS.set('reg', R);
      if (R.plate.length < 4) return toast('Indique a matrícula', true);
      if (R.make.length < 2) return toast('Indique a marca do veículo', true);
      if (!R.model) return toast('Indique o modelo do veículo', true);
      if (!R.colour) return toast('Escolha a cor do veículo', true);
      busy(b, true);
      API.rpc('app_register_driver', { p_full_name: R.name, p_phone: R.phone, p_category_code: R.cat, p_plate: R.plate, p_make: R.make, p_model: R.model,
        p_year: R.year ? parseInt(R.year, 10) : null, p_colour: R.colour || null, p_license_number: R.carta, p_national_id_number: R.bi,
        p_license_expires_on: R.cartaVal || null, p_address: R.morada || null })
        .then(function (pr) { S.profile = pr; go('registo', { step: 4 }); })
        .catch(function (e) { busy(b, false); toast(errMsg(e), true); });
    };
  } else {
    $$('input[type=file][data-doc]').forEach(function (inp) {
      inp.onchange = function () {
        var f = inp.files && inp.files[0]; if (!f) return;
        if (f.size > 8 * 1024 * 1024) return toast('Ficheiro grande demais (máx. 8 MB)', true);
        var doc = inp.dataset.doc, ext = (f.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
        var path = API.uid() + '/' + doc + '-' + Date.now() + '.' + ext;
        toast('A enviar ' + DOC_LABEL[doc] + '…');
        API.upload(path, f).then(function () { return API.rpc('app_driver_add_document', { p_doc_type: doc, p_storage_path: path }); })
          .then(function (pr) { S.profile = pr; toast('Documento enviado'); go('registo', { step: 4 }); })
          .catch(function (e) { toast('Não foi possível enviar o ficheiro (' + errMsg(e) + '). Pode escolher 🏢 e entregar no escritório.', true); });
      };
    });
    $$('button[data-off]').forEach(function (b) {
      b.onclick = function () { busy(b, true); API.rpc('app_driver_add_document', { p_doc_type: b.dataset.off, p_storage_path: 'presencial' }).then(function (pr) { S.profile = pr; go('registo', { step: 4 }); }).catch(function (e) { busy(b, false); toast(errMsg(e), true); }); };
    });
    PSELF.signupBind();
    $('#rSubmit').onclick = function () {
      var d = (S.profile || {}).driver; if (!d) return go('registo', { step: 1 });
      if (!PSELF.st.registo) return toast('Falta a selfie ao vivo (no topo desta página).', true);
      var have = {}; (d.documents || []).forEach(function (x) { have[x.doc_type] = 1; });
      var miss = (DOCS[d.category_code] || []).filter(function (x) { return x[1] && !have[x[0]]; });
      if (miss.length) return toast('Falta: ' + miss.map(function (x) { return DOC_LABEL[x[0]]; }).join(', '), true);
      var b = this; busy(b, true);
      API.rpc('app_driver_submit').then(function (pr) { S.profile = pr; LS.set('reg', {}); S.reg = {}; S.tab = 'inicio'; DRV.start(); go('parceiro'); toast('Registo submetido! Aguarde a aprovação.'); })
        .catch(function (e) { busy(b, false); toast(errMsg(e), true); });
    };
  }
};

/* ================= PARCEIRO: ciclo de consulta (independente do ecrã) ================= */
// Corrige o erro da 1.0.1: a consulta parava quando o parceiro mudava de separador; agora o pedido
// aparece em qualquer ecrã. Usa app_driver_poll_v2 (puxa pedidos da sua categoria/cidade) se existir.
var DRV = {
  t: null, on: false,
  start: function () { if (DRV.on) return; DRV.on = true; DRV.watch(); DRV.poll(); },
  stop: function () { LIVE.leave(); RING.offline(); DRV.on = false; clearTimeout(DRV.t); stopWatch(); hideOffer(); wake(false); S.drv = null; },
  watch: function () {
    startWatch(function (me) { if (S.screen === 'parceiro') MAPV.marker('me', me, myVehicleHtml(), { rotIn: me.heading }); reportLocation(false); LIVE.sendPos(me); });
  },
  poll: function () {
    clearTimeout(DRV.t);
    if (!DRV.on || !API.session) return;
    API.rpcOpt('app_driver_poll_v2', {}, '__no').then(function (r) { return r === '__no' ? API.rpc('app_driver_poll') : r; }).then(function (r) {
      var wasOnline = S.drv && S.drv.is_online, prevTrip = S.drvTrip;
      S.drv = r;
      if (r.cidade) S.drvCity = r.cidade;
      if (r.is_online && !wasOnline) reportLocation(true);
      wake(!!(r.is_online || r.active_trip));
      if (r.active_trip) S.drvTrip = r.active_trip;
      else if (prevTrip) {
        S.drvTrip = null; LIVE.leave();
        API.rpc('app_active_trip', { p_role: 'motorista' }).then(function (t) {
          if (t && t.id === prevTrip.id && t.status === 'concluida' && !t.rated_by_driver) { if (S.screen !== 'avaliar') { S.trip = t; go('avaliar'); } }
          else if (t && t.id === prevTrip.id && t.status === 'cancelada') toast('A viagem #' + t.trip_number + ' foi cancelada' + (t.cancelled_by === 'passageiro' ? ' pelo passageiro.' : '.'), true);
        }).catch(function () {});
      }
      if (r.offer && !r.active_trip) showOffer(r.offer); else hideOffer();
      RING.sync(r);
      if (S.screen === 'parceiro') dRender();
      DRV.t = setTimeout(DRV.poll, (r.is_online || r.active_trip) ? CFG.pollSeconds * 1000 : 15000);
    }).catch(function (e) {
      if (S.screen === 'parceiro' && $('#dState')) $('#dState').innerHTML = '<div class="pill warn">' + esc(errMsg(e)) + '</div>';
      DRV.t = setTimeout(DRV.poll, 8000);
    });
  }
};
function myVehicleHtml() { var d = (S.profile || {}).driver || {}, v = d.vehicle || {}; return VEH.html(d.category_code || v.category_code, v.colour, v.plate, 'me'); }
function beep() {
  try { if (navigator.vibrate) navigator.vibrate([300, 150, 300]); } catch (e) {}
  try { var C = window.AudioContext || window.webkitAudioContext; if (!C) return; var c = S.ac || (S.ac = new C()); [0, .45].forEach(function (dl) { var o = c.createOscillator(), g = c.createGain(); o.frequency.value = 880; o.connect(g); g.connect(c.destination); g.gain.setValueAtTime(.25, c.currentTime + dl); o.start(c.currentTime + dl); o.stop(c.currentTime + dl + .3); }); } catch (e) {}
}

/* ================= PARCEIRO: ecrã principal ================= */
SCREENS.parceiro = function () {
  var d = (S.profile || {}).driver || {};
  app().innerHTML = '<div class="mapwrap"><div id="map"></div>' +
    '<div class="fl-top"><button class="icon-btn" id="bMenu" aria-label="Menu">☰</button><div class="city-chip" id="cityChip">' + esc((CAT[d.category_code] || {}).nome || 'Parceiro') + '</div></div>' +
    '<div class="fabs" id="fabs"><button class="icon-btn" id="zIn">+</button><button class="icon-btn" id="zOut">−</button><button class="icon-btn" id="fabMe">◎</button></div>' +
    '<div class="sheet" id="sheet"><div class="grab"><i></i></div><div class="body" id="sb"><div class="spinner dk" style="margin:16px auto;display:block"></div></div></div></div>';
  MAPV.create($('#map'), S.me ? [S.me.lat, S.me.lon] : CFG.center, 15);
  $('#bMenu').onclick = openDrawer;
  $('#zIn').onclick = function () { MAPV.zoom(1); }; $('#zOut').onclick = function () { MAPV.zoom(-1); };
  $('#fabMe').onclick = function () { if (S.me) MAPV.setView(S.me, 16); else toast('Sem GPS: toque no mapa para indicar onde está.', true); };
  MAPV.on('click', function (e) {
    if (S.drv && S.drv.is_online && (!S.me || S.me.manual)) { S.me = { lat: e.lngLat ? e.lngLat.lat : e.latlng.lat, lon: e.lngLat ? e.lngLat.lng : e.latlng.lng, manual: true }; MAPV.marker('me', S.me, myVehicleHtml()); reportLocation(true).then(function () { toast('Posição indicada manualmente'); }); }
  });
  if (S.me) MAPV.marker('me', S.me, myVehicleHtml(), { rotIn: S.me.heading });
  locateOnce().then(function (p) { if (p && S.screen === 'parceiro') { if (!S.me) S.me = p; MAPV.setView(p, 15, false); MAPV.marker('me', S.me, myVehicleHtml(), { rotIn: S.me.heading }); } });
  S.dSheet = makeSheet($('#sheet'), [330, 'max'], 0, function (i, v) { fabsAbove(v); });
  S.earn = S.earn || null; S.fitTrip = null;
  loadEarnSummary(); API.rpc('app_profile').then(function (np) { S.profile = np; if (S.screen === 'parceiro') dRender(); }).catch(function () {});
  DRV.start(); dRender(); DRV.poll();
};
function loadEarnSummary() {
  API.rpc('app_driver_earnings').then(function (e) { S.earn = e; if (S.screen === 'parceiro') dRender(); }).catch(function () {});
  WALLET.load().then(function () { if (S.screen === 'parceiro') dRender(); }).catch(function () {});
}
function dRender() {
  var r = S.drv, d = (S.profile || {}).driver || {}, sb = $('#sb');
  if (!sb) return;
  var cat = CAT[d.category_code] || {};
  var c = S.drvCity || (S.me && CITY.at(S.me));
  if ($('#cityChip')) { $('#cityChip').textContent = (c ? '📍 ' + (c.nome) + ' · ' : '') + (cat.nome || 'Parceiro'); $('#cityChip').classList.toggle('off', !!(S.me && !c && !S.drvCity)); }
  if (!r) { sb.innerHTML = '<div class="spinner dk" style="margin:16px auto;display:block"></div>'; return; }
  var t = r.active_trip, html = '';
  if (t) {
    if ($('#dPin') && document.activeElement === $('#dPin') && S.dPinKey === t.id + t.status) return;   // não apagar o PIN enquanto escreve
    S.dPinKey = t.id + t.status;
    MAPV.marker('a', t.origin, '<div class="mk-a">A</div>'); MAPV.marker('b', t.destination, '<div class="mk-b">B</div>');
    var goTo = t.status === 'em_andamento' || t.status === 'passageiro_recolhido' ? t.destination : t.origin;
    if (S.me) MAPV.line('route', [[S.me.lat, S.me.lon], [goTo.lat, goTo.lon]], { color: '#E60023', width: 4, dash: true });
    if (S.fitTrip !== t.id + t.status) { MAPV.fit([S.me, goTo], { top: 130, bottom: 380, left: 60, right: 60 }); S.fitTrip = t.id + t.status; }
    var next = { aceite: ['motorista_a_caminho', 'Estou a caminho'], motorista_a_caminho: ['motorista_chegou', 'Cheguei ao local'], motorista_chegou: ['em_andamento', 'Iniciar viagem'], passageiro_recolhido: ['em_andamento', 'Iniciar viagem'], em_andamento: ['concluida', 'Terminar viagem'] }[t.status];
    var step = STEP[t.status] || 0, pas = t.passenger || {};
    html += '<div class="steps">' + [1, 2, 3, 4].map(function (i) { return '<i class="' + (step >= i ? 'on' : '') + '"></i>'; }).join('') + '</div>' +
      '<div class="row" style="align-items:flex-start"><div class="grow"><div class="status-title">' + esc(t.status === 'aceite' || t.status === 'motorista_a_caminho' ? 'Vá buscar o passageiro' : TRIP_STATUS[t.status]) + '</div><div class="small muted">#' + t.trip_number + ' · ' + esc(PAY[t.payment_method]) + '</div></div><div class="big" style="font-size:24px;flex:0 0 auto;text-align:right"><small class="recebe">Recebe</small>' + mzn(t.valor_parceiro != null ? t.valor_parceiro : t.total_estimated) + '</div></div>' +
      SELFIE.partnerHtml(t) +
      CONTACT.partnerCard(t) +
      MSG.html(t, 'motorista') +
      '<div style="margin-top:8px"><div class="kv"><span>🟢 Recolha</span><span>' + esc(t.origin_address || '—') + '</span></div><div class="kv"><span>🟥 Destino</span><span>' + esc(t.destination_address || '—') + '</span></div></div>' +
      '<div class="acts" style="grid-template-columns:repeat(3,1fr)"><button id="bNav"><i>🧭</i>Navegar</button>' + (t.status !== 'em_andamento' ? '<button id="bDC"><i>✖</i>Cancelar</button>' : '<button id="bShareD"><i>📤</i>Partilhar</button>') + '<button class="sos" id="bDSOS"><i>🆘</i>SOS</button></div>' +
      (next && next[0] === 'em_andamento' ? '<div class="pin-in"><label for="dPin">🔐 Código de recolha dito pelo passageiro</label><input id="dPin" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="0000" value="' + esc(S.dPinVal || '') + '"></div>' : '') +
      (t.status === 'aceite' || t.status === 'motorista_a_caminho' ? '<p class="tiny muted" style="margin:6px 0 0">Ao chegar, peça ao passageiro o código de recolha (4 algarismos).</p>' : '') +
      (next ? '<button class="btn ' + (next[0] === 'concluida' ? 'ok' : '') + '" id="bNext" style="margin-top:6px">' + next[1] + '</button>' : '');
    sb.innerHTML = html;
    SELFIE.partnerBind(t);
    CONTACT.bind(t, 'motorista');
    MSG.bind(t, 'motorista'); LIVE.follow(t, 'motorista');
    $('#bNav').onclick = function () { openExternal('https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + goTo.lat + ',' + goTo.lon); };
    if ($('#bDC')) $('#bDC').onclick = function () { S.trip = t; cancelTrip('motorista'); };
    if ($('#dPin')) $('#dPin').oninput = function () { S.dPinVal = this.value.replace(/\D/g, '').slice(0, 4); };
    if ($('#bShareD')) $('#bShareD').onclick = function () { SAFE.shareTrusted('Viagem MOVAYAKO #' + t.trip_number + ' em curso. Destino: ' + (t.destination_address || '') + (S.me ? '. Posição: https://maps.google.com/?q=' + S.me.lat.toFixed(5) + ',' + S.me.lon.toFixed(5) : ''), true); };
    $('#bDSOS').onclick = function () { sosModal(t); };
    if ($('#bNext')) $('#bNext').onclick = function () {
      var b = this; busy(b, true);
      var pinOk = next[0] !== 'em_andamento' ? Promise.resolve({ ok: true }) :
        API.rpcOpt('app_seg_confirmar_pin', { p_trip_id: t.id, p_pin: S.dPinVal || '' }, { exige: false, ok: true });
      pinOk.then(function (pr) {
        if (pr && pr.exige && !pr.ok) { var e = new Error(pr.mensagem || ('Código errado. ' + (pr.restantes != null ? nv(pr.restantes, 'tentativa restante', 'tentativas restantes') + '.' : ''))); e.pin = true; throw e; }
        S.dPinVal = '';
        return API.rpc('app_driver_advance', { p_trip_id: t.id, p_to_status: next[0] });
      }).then(function (nt) {
        if (nt.status === 'concluida') { S.drvTrip = null; S.trip = nt; loadEarnSummary(); return go('avaliar'); }
        S.drv.active_trip = nt; S.drvTrip = nt; dRender();
      }).catch(function (e) { busy(b, false); toast(errMsg(e), true); });
    };
    return;
  }
  MAPV.marker('a', null); MAPV.marker('b', null); MAPV.line('route', null);
  if (r.status !== 'aprovado') {
    html += '<div class="status-title">' + (r.status === 'pendente' ? '⏳ Registo em análise' : '⚠️ Conta ' + esc(r.status)) + '</div><p class="small muted">' + (r.status === 'pendente' ? 'A equipa MOVAYAKO está a verificar os seus documentos. Quando for aprovado pode ficar online e receber pedidos de ' + esc((cat.nome || '').toLowerCase()) + '.' : 'Contacte a MOVAYAKO.') + '</p>' +
      (r.blockers || []).map(function (b) { return '<div class="pill y" style="margin:3px 0">' + esc(blockerText(b)) + '</div>'; }).join('<br>') + '<div style="height:10px"></div><button class="btn ghost" id="bDocs">Ver documentos</button>';
    sb.innerHTML = html; $('#bDocs').onclick = function () { go('conta'); }; return;
  }
  var e = S.earn || {}, td = e.today || {}, wk = e.week || {};
  html += '<button class="toggle-big ' + (r.is_online ? 'on' : '') + '" id="bOnline"><span class="sw"></span><span class="grow">' + (r.is_online ? 'Está ONLINE' : 'Está OFFLINE') + '<small>' + (r.is_online ? 'A receber pedidos de ' + esc((cat.nome || '').toLowerCase()) + (c ? ' em ' + esc(c.nome) : '') : 'Toque para começar a receber pedidos') + '</small></span></button>' +
    '<div id="dState" style="margin-top:10px">' + (r.is_online ? '<div class="searching"><div class="pulse" style="background:var(--ok)"></div><div class="small">' + (S.me ? (S.me.manual ? 'Posição indicada manualmente' : 'GPS activo — à espera de pedidos') : 'Sem GPS — toque no mapa para indicar a sua posição') + '</div></div>' : '') + '</div>' +
    '<div class="sec">Ganhos</div><div class="earn"><div><b>' + mzn(td.gross || 0) + '</b><span>Hoje · ' + nv(td.trips || 0, 'viagem', 'viagens') + '</span></div><div><b>' + mzn(wk.gross || 0) + '</b><span>Semana · ' + nv(wk.trips || 0, 'viagem', 'viagens') + '</span></div><div><b>' + (d.rating_avg ? Number(d.rating_avg).toFixed(1) + ' ★' : '—') + '</b><span>Avaliação</span></div></div>' +
    '<button class="btn ghost sm" id="bEarn">Ver carteira e ganhos</button>';
  html = WALLET.bannerHtml() + html;
  if (r.blockers && r.blockers.length) html += '<div style="margin-top:10px">' + r.blockers.map(function (b) { return '<div class="pill warn" style="margin:3px 0">' + esc(blockerText(b)) + '</div>'; }).join('<br>') + '</div>';
  sb.innerHTML = html;
  $('#bOnline').onclick = toggleOnline;
  $('#bEarn').onclick = function () { go('ganhos'); };
  WALLET.bindBanner();
}
function safetyCheck(cat) {   // verificação diária antes de ficar online
  var key = 'chk_' + new Date().toISOString().slice(0, 10) + '_' + cat;
  if (LS.get(key, false)) return Promise.resolve(true);
  var items = (cat === 'mova_moto' ? ['Tenho capacete para mim e um capacete limpo para o passageiro'] : cat === 'mova_txopela' ? ['Travões, luzes e portas/correntes laterais em bom estado'] : ['Cintos de segurança a funcionar'])
    .concat(['Carta de condução, seguro e inspecção válidos', 'Estou em condições de conduzir (sem álcool, sem sono)']);
  return new Promise(function (res) {
    modal('<h2>Antes de ficar online</h2><p class="muted small">Confirme (uma vez por dia):</p>' + items.map(function (x, i) { return '<label class="check"><input type="checkbox" data-ck="' + i + '"> ' + esc(x) + '</label>'; }).join('') +
      '<div style="height:12px"></div><button class="btn" id="ckGo" disabled>Confirmo e fico online</button><button class="btn ghost" id="ckNo" style="margin-top:8px">Agora não</button>', function (m) {
      var upd = function () { $('#ckGo', m).disabled = $$('[data-ck]', m).some(function (c) { return !c.checked; }); };
      $$('[data-ck]', m).forEach(function (c) { c.onchange = upd; });
      $('#ckGo', m).onclick = function () { LS.set(key, true); closeModal(); res(true); };
      $('#ckNo', m).onclick = function () { closeModal(); res(false); };
    });
  });
}
function toggleOnline() {
  var bb = $('#bOnline'), wantOn = !(S.drv && S.drv.is_online), cat = ((S.profile || {}).driver || {}).category_code;
  if (!wantOn) return toggleOnlineGo();
  safetyCheck(cat).then(function (ok) { return ok ? PSELF.daily() : false; }).then(function (ok) { if (ok) { if (SAFE.night()) toast('🌙 Turno nocturno: confirme o código de recolha e mantenha o SOS à mão.'); toggleOnlineGo(); } });
}
function toggleOnlineGo() {
  var b = $('#bOnline'), want = !(S.drv && S.drv.is_online);
  if (want && !S.me) toast('Sem GPS: depois de ficar online toque no mapa para indicar onde está.');
  b.disabled = true;
  var pre = want && S.me ? reportLocation(true) : Promise.resolve();
  pre.then(function () { return API.rpc('driver_set_online', { p_online: want }); }).then(function (bl) {
    b.disabled = false;
    if (bl && bl.length) { modal('<h2>Ainda não pode ficar online</h2>' + bl.map(function (x) { return '<div class="kv"><span>⚠️</span><span>' + esc(blockerText(x)) + '</span></div>'; }).join('') + '<div style="height:12px"></div><button class="btn" id="mOk">Entendi</button>', function (m) { $('#mOk', m).onclick = closeModal; }); return; }
    S.drv.is_online = want; if (want) reportLocation(true);
    toast(want ? 'Está online' : 'Está offline'); dRender(); DRV.poll();
  }).catch(function (e) { b.disabled = false; if (WALLET.isDebt(e)) { WALLET.load().then(function () { if (S.screen === 'parceiro') dRender(); }); return WALLET.blockModal(e); } toast(errMsg(e), true); });
}
var offerTimer;
function hideOffer() { RING.stop(); var o = $('#offer'); if (o) o.remove(); clearInterval(offerTimer); S.offerShown = null; if (S.screen === 'parceiro' && !(S.drv && S.drv.active_trip)) { MAPV.marker('oa', null); MAPV.marker('ob', null); MAPV.line('offer', null); } }
function showOffer(of) {
  if (S.offerShown === of.offer_id && $('#offer')) return;
  hideOffer(); S.offerShown = of.offer_id; RING.start(of);
  var t = of.trip || {};
  if (S.screen === 'parceiro' && t.origin && t.destination) {
    MAPV.marker('oa', t.origin, '<div class="mk-a">A</div>'); MAPV.marker('ob', t.destination, '<div class="mk-b">B</div>');
    MAPV.line('offer', [[t.origin.lat, t.origin.lon], [t.destination.lat, t.destination.lon]], { color: '#111318', width: 4, dash: true });
    MAPV.fit([S.me, t.origin, t.destination], { top: 110, bottom: 470, left: 50, right: 50 });
  }
  var total = of.seconds_total || Math.max(1, ((parseTs(of.expires_at) || 0) - (parseTs(of.sent_at) || 0)) / 1000);
  var deadline = Date.now() + 1000 * (of.seconds_left != null ? of.seconds_left : Math.max(0, ((parseTs(of.expires_at) || 0) - Date.now()) / 1000));
  var el = document.createElement('div'); el.className = 'offer'; el.id = 'offer';
  var c = CITY.at(t.origin || {});
  el.innerHTML = '<div class="box"><div class="row" style="justify-content:space-between"><b style="flex:0 0 auto;font-size:17px">🔔 Novo pedido · ' + esc((CAT[t.category_code] || {}).nome || '') + '</b><span class="pill" style="flex:0 0 auto" id="oSec"></span></div>' +
    '<div class="timer"><i id="oBar" style="width:100%"></i></div>' +
    '<div class="row"><div class="big grow"><small class="recebe">Recebe</small>' + mzn(t.valor_parceiro != null ? t.valor_parceiro : t.total_estimated) + '</div><span class="pill" style="flex:0 0 auto">' + esc(PAY[t.payment_method] || '') + '</span></div>' +
    '<div class="small muted" style="margin-bottom:10px">Viagem de ' + km(t.estimated_distance_m) + ' (' + mins(t.estimated_duration_s) + ')' + (t.passenger_rating ? ' · passageiro ★ ' + Number(t.passenger_rating).toFixed(1) : '') + (c ? ' · ' + esc(c.nome) : '') + '</div>' +
    '<div class="kv"><span>🟢 Recolha (' + km(of.distance_to_pickup_m != null ? of.distance_to_pickup_m : (S.me && t.origin ? Math.round(haversine(S.me, t.origin)) : null)) + ')</span><span>' + esc(t.origin_address || '—') + '</span></div>' +
    '<div class="kv"><span>🟥 Destino</span><span>' + esc(t.destination_address || '—') + '</span></div>' +
    '<div class="row" style="margin-top:14px"><button class="btn ghost" id="oNo">Recusar</button><button class="btn ok" id="oYes">Aceitar</button></div></div>';
  document.body.appendChild(el);
  var upd = function () {
    var left = Math.max(0, Math.round((deadline - Date.now()) / 1000));
    if ($('#oSec')) $('#oSec').textContent = left + ' s';
    if ($('#oBar')) $('#oBar').style.width = Math.min(100, left / total * 100) + '%';
    if (left <= 0) hideOffer();
  };
  upd(); offerTimer = setInterval(upd, 1000);
  $('#oYes').onclick = function () {
    var b = this; busy(b, true);
    API.rpc('accept_trip_offer', { p_offer_id: of.offer_id }).then(function (res) {
      hideOffer(); S.drv.offer = null;
      if (res === 'aceite') { toast('Viagem aceite! Vá buscar o passageiro.'); if (S.screen !== 'parceiro') go('parceiro'); }
      else toast(res === 'expirada' ? 'O pedido expirou.' : 'O pedido já não está disponível.', true);
      DRV.poll();
    }).catch(function (e) { busy(b, false); toast(errMsg(e), true); });
  };
  $('#oNo').onclick = function () {
    var b = this; busy(b, true);
    API.rpc('decline_trip_offer', { p_offer_id: of.offer_id, p_reason: 'recusada na app' }).then(function () { hideOffer(); S.drv.offer = null; if (S.screen === 'parceiro') dRender(); }).catch(function (e) { busy(b, false); toast(errMsg(e), true); });
  };
}
SCREENS.ganhos = function () {
  page('Ganhos', function () { go('parceiro'); }, '<div class="spinner dk" style="margin:30px auto;display:block"></div>');
  API.rpc('app_driver_earnings').then(function (e) {
    S.earn = e; var w = e.wallet || {};
    $('#pg').innerHTML =
      '<div class="wallet"><div class="small">Saldo da carteira MOVAYAKO</div><div class="big">' + mzn(w.balance || 0) + '</div><div class="small">Comissões por liquidar: ' + mzn(e.commissions_pending) + (e.commission_pct != null ? ' · comissão ' + e.commission_pct + '%' : '') + '</div></div>' +
      '<div class="row" style="margin-bottom:12px"><div class="stat"><b>' + mzn(e.today.gross) + '</b><span>Hoje · ' + nv(e.today.trips, 'viagem', 'viagens') + '</span></div><div class="stat"><b>' + mzn(e.week.gross) + '</b><span>Semana · ' + nv(e.week.trips, 'viagem', 'viagens') + '</span></div></div>' +
      '<div class="stat" style="margin-bottom:12px"><b>' + mzn(e.month.gross) + '</b><span>Este mês · ' + nv(e.month.trips, 'viagem', 'viagens') + ' (valor cobrado aos passageiros)</span></div>' +
      '<div class="card"><h3>Últimas viagens</h3>' + (e.recent.length ? e.recent.map(function (x) { return '<div class="list-item"><div class="grow"><b class="ell" style="display:block">#' + x.trip_number + ' ' + esc(x.destination_address || '') + '</b><div class="small muted">' + dt(x.completed_at) + ' · ' + esc(PAY[x.payment_method] || '') + '</div></div><b class="nowrap">' + mzn(x.final_fare) + '</b></div>'; }).join('') : '<p class="muted">Ainda sem viagens concluídas.</p>') + '</div>' +
      '<div class="card"><h3>Movimentos da carteira</h3>' + ((e.ledger || []).length ? e.ledger.map(function (x) { return '<div class="list-item"><div class="grow"><b>' + esc(x.description) + '</b><div class="small muted">' + dt(x.created_at) + '</div></div><b class="nowrap" style="color:' + (x.direction === 'credito' ? 'var(--ok)' : 'var(--brand)') + '">' + (x.direction === 'credito' ? '+' : '−') + mzn(x.amount) + '</b></div>'; }).join('') : '<p class="muted small">Sem movimentos. As comissões e acertos são lançados pela MOVAYAKO no painel.</p>') + '</div>';
  }).catch(function (e) { $('#pg').innerHTML = '<div class="card">' + esc(errMsg(e)) + '</div>'; });
};

/* ================= SUGESTÕES E RECLAMAÇÕES ================= */
var FB_CATS_P = [['conduta_motorista', 'Comportamento do parceiro'], ['cobranca', 'Preço ou pagamento'], ['seguranca', 'Segurança'], ['veiculo', 'Estado do veículo'], ['rota', 'Percurso'], ['objecto_perdido', 'Objecto perdido'], ['outro', 'App ou outro assunto']];
var FB_CATS_D = [['conduta_passageiro', 'Comportamento do passageiro'], ['cobranca', 'Pagamento ou comissão'], ['seguranca', 'Segurança'], ['rota', 'Percurso ou morada'], ['objecto_perdido', 'Objecto esquecido no veículo'], ['outro', 'App ou outro assunto']];
var FB_STATUS = { aberta: ['Recebida', 'y'], em_analise: ['Em análise', 'y'], resolvida: ['Resolvida', 'ok'], rejeitada: ['Fechada', 'red'], local: ['Por enviar', 'red'] };
var FEEDBACK = {
  queue: LS.get('fbQueue', []),
  // envia: 1) função app_feedback_enviar (mova_102)  2) inserção directa em complaints (RLS da 0002)  3) guarda no telemóvel
  send: function (m) {
    return API.rpcOpt('app_feedback_enviar', { p_tipo: m.tipo, p_categoria: m.categoria, p_trip_id: m.trip_id || null, p_texto: m.texto, p_anexo_path: m.foto || null, p_origem: S.role === 'motorista' ? 'app_parceiro' : 'app_passageiro' }, '__no')
      .then(function (r) {
        if (r !== '__no') return r;
        var uid = API.session && API.session.user && API.session.user.id;
        return API.table('GET', 'users?select=id&auth_user_id=eq.' + uid).then(function (u) {
          if (!u || !u[0]) throw new Error('sem utilizador');
          var desc = (m.tipo === 'sugestao' ? '[SUGESTÃO] ' : '') + m.texto + (m.foto ? '\n[Foto: ' + CFG.documentsBucket + '/' + m.foto + ']' : '');
          return API.table('POST', 'complaints', { complainant_user_id: u[0].id, trip_id: m.trip_id || null, category: m.categoria, priority: m.categoria === 'seguranca' ? 'alta' : (m.tipo === 'sugestao' ? 'baixa' : 'media'), description: desc, status: 'aberta' })
            .then(function (rows) { var x = rows && rows[0]; return { id: x && x.id, numero: x && x.complaint_number, status: 'aberta', via: 'tabela' }; });
        });
      });
  },
  flush: function () {
    if (!FEEDBACK.queue.length || !API.session) return;
    var q = FEEDBACK.queue.slice(); FEEDBACK.queue = []; LS.set('fbQueue', []);
    q.forEach(function (m) { FEEDBACK.send(m).catch(function () { FEEDBACK.queue.push(m); LS.set('fbQueue', FEEDBACK.queue); }); });
  },
  list: function () {
    return API.rpcOpt('app_feedback_lista', {}, '__no').then(function (l) {
      if (l !== '__no') return l;
      return API.table('GET', 'complaints?select=id,complaint_number,category,status,description,resolution,created_at,trip_id&order=created_at.desc&limit=50').then(function (rows) {
        return (rows || []).map(function (x) { return { id: x.id, numero: x.complaint_number, tipo: /^\[SUGESTÃO\]/.test(x.description) ? 'sugestao' : 'reclamacao', categoria: x.category, status: x.status, texto: x.description.replace(/^\[SUGESTÃO\] /, '').replace(/\n\[Foto: .*\]$/, ''), resposta: x.resolution, created_at: x.created_at, respostas: [] }; });
      });
    });
  }
};
function shrinkImage(file) {
  return new Promise(function (res) {
    if (!/^image\//.test(file.type)) return res(file);
    var img = new Image(), url = URL.createObjectURL(file);
    img.onload = function () {
      var k = Math.min(1, 1280 / Math.max(img.width, img.height)), cv = document.createElement('canvas');
      cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k); cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url); cv.toBlob(function (b) { res(b || file); }, 'image/jpeg', .8);
    };
    img.onerror = function () { res(file); }; img.src = url;
  });
}
SCREENS.feedback = function (o) {
  var isD = S.role === 'motorista', back = function () { go(isD ? 'parceiro' : 'passageiro'); };
  if (!o.novo) {
    page('Sugestões e reclamações', back, '<button class="btn" id="fbNew">✍️ Nova mensagem</button><div class="sec" style="margin-top:18px">Minhas mensagens</div><div class="card" id="fbList"><div class="spinner dk" style="margin:16px auto;display:block"></div></div>');
    $('#fbNew').onclick = function () { go('feedback', { novo: true }); };
    var local = FEEDBACK.queue.map(function (m) { return { tipo: m.tipo, categoria: m.categoria, status: 'local', texto: m.texto, created_at: m.criado }; });
    FEEDBACK.list().then(function (l) {
      var all = local.concat(l || []);
      $('#fbList').innerHTML = all.length ? all.map(function (m) {
        var st = FB_STATUS[m.status] || [m.status, ''], cats = isD ? FB_CATS_D : FB_CATS_P, cn = (cats.filter(function (c) { return c[0] === m.categoria; })[0] || FB_CATS_P.concat(FB_CATS_D).filter(function (c) { return c[0] === m.categoria; })[0] || [0, m.categoria])[1];
        return '<div class="msg"><div class="row"><b class="grow ell">' + (m.tipo === 'sugestao' ? '💡 Sugestão' : '⚠️ Reclamação') + (m.numero ? ' #' + m.numero : '') + '</b><span class="pill ' + st[1] + '" style="flex:0 0 auto">' + st[0] + '</span></div>' +
          '<div class="small muted">' + esc(cn) + ' · ' + dt(m.created_at) + (m.viagem ? ' · viagem #' + m.viagem : '') + (m.com_foto ? ' · 📷' : '') + '</div><div class="tx">' + esc(m.texto) + '</div>' +
          (m.respostas || []).map(function (r) { return '<div class="rep"><b>MOVAYAKO:</b> ' + esc(r.texto) + '</div>'; }).join('') + (m.resposta ? '<div class="rep"><b>Resposta final:</b> ' + esc(m.resposta) + '</div>' : '') + '</div>';
      }).join('') : '<p class="muted center">Ainda não enviou mensagens.</p>';
    }).catch(function (e) { $('#fbList').innerHTML = (local.length ? '' : '') + '<p class="small muted">' + esc(errMsg(e)) + '</p>'; });
    return;
  }
  var F = { tipo: o.tipo || 'reclamacao', categoria: null, trip_id: FEEDBACK.preTrip || null, foto: null, file: null };
  FEEDBACK.preTrip = null;
  var cats = isD ? FB_CATS_D : FB_CATS_P;
  page('Nova mensagem', function () { go('feedback'); },
    '<div class="seg" id="fbT"><button data-t="reclamacao" class="' + (F.tipo === 'reclamacao' ? 'on' : '') + '">⚠️ Reclamação</button><button data-t="sugestao" class="' + (F.tipo === 'sugestao' ? 'on' : '') + '">💡 Sugestão</button></div>' +
    '<div class="card" style="margin-top:12px"><label style="margin-top:0">Assunto</label><div class="chips" id="fbC">' + cats.map(function (c) { return '<button class="chip" data-c="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div>' +
    '<label>Viagem relacionada (opcional)</label><select id="fbTrip"><option value="">Nenhuma</option></select>' +
    '<label>Mensagem</label><textarea id="fbTx" rows="5" maxlength="2000" placeholder="Conte-nos o que aconteceu ou o que podemos melhorar (mínimo 10 letras)."></textarea><div class="tiny muted" style="text-align:right" id="fbN">0/2000</div>' +
    '<label>Fotografia (opcional)</label><div class="row" style="justify-content:flex-start"><label class="btn ghost sm" style="width:auto;margin:0;flex:0 0 auto">📷 Escolher foto<input type="file" id="fbF" accept="image/*" style="display:none"></label><img id="fbImg" class="photo-prev hidden" alt=""></div></div>' +
    '<button class="btn" id="fbGo">Enviar</button><p class="tiny muted center">A equipa MOVAYAKO lê todas as mensagens e responde aqui, em «Minhas mensagens».</p>');
  $$('#fbT button').forEach(function (b) { b.onclick = function () { F.tipo = b.dataset.t; $$('#fbT button').forEach(function (x) { x.classList.toggle('on', x === b); }); }; });
  $$('#fbC .chip').forEach(function (b) { b.onclick = function () { F.categoria = b.dataset.c; $$('#fbC .chip').forEach(function (x) { x.classList.toggle('on', x === b); }); }; });
  $('#fbTx').oninput = function () { $('#fbN').textContent = this.value.length + '/2000'; };
  API.rpc('app_trip_history', { p_role: isD ? 'motorista' : 'passageiro', p_limit: 10 }).then(function (h) {
    var sel = $('#fbTrip'); if (!sel) return;
    sel.innerHTML = '<option value="">Nenhuma</option>' + h.map(function (t) { return '<option value="' + t.id + '"' + (t.id === F.trip_id ? ' selected' : '') + '>#' + t.trip_number + ' · ' + esc((t.destination_address || '').slice(0, 30)) + ' · ' + dt(t.requested_at) + '</option>'; }).join('');
  }).catch(function () {});
  $('#fbF').onchange = function () { var f = this.files && this.files[0]; if (!f) return; F.file = f; var img = $('#fbImg'); img.src = URL.createObjectURL(f); img.classList.remove('hidden'); };
  $('#fbGo').onclick = function () {
    var b = this, tx = $('#fbTx').value.trim();
    F.trip_id = $('#fbTrip').value || null;
    if (!F.categoria) return toast('Escolha o assunto.', true);
    if (tx.length < 10) return toast('Escreva pelo menos 10 letras.', true);
    busy(b, true);
    var up = F.file ? shrinkImage(F.file).then(function (blob) { var path = API.uid() + '/feedback-' + Date.now() + '.jpg'; return API.upload(path, blob.type ? blob : new Blob([blob], { type: 'image/jpeg' })).then(function () { return path; }, function () { toast('A foto não foi enviada; a mensagem segue sem foto.', true); return null; }); }) : Promise.resolve(null);
    var m = { tipo: F.tipo, categoria: F.categoria, trip_id: F.trip_id, texto: tx, criado: new Date().toISOString() };
    up.then(function (foto) { m.foto = foto; return FEEDBACK.send(m); }).then(function (r) {
      modal('<div class="center"><div style="font-size:46px">✅</div><h2>Mensagem enviada</h2><p class="muted">' + (F.tipo === 'sugestao' ? 'Obrigado pela sugestão!' : 'Lamentamos o sucedido.') + ' Número de registo: <b>#' + esc(r && r.numero || '—') + '</b>. Vai ver aqui o estado e a resposta da equipa.</p><button class="btn" id="mOk">Ver as minhas mensagens</button></div>', function (mm) { $('#mOk', mm).onclick = function () { closeModal(); go('feedback'); }; });
    }).catch(function (e) {
      if (/Sessão|10 caracteres|Limite|não é sua|inválido/i.test(e.message)) { busy(b, false); return toast(errMsg(e), true); }
      FEEDBACK.queue.push(m); LS.set('fbQueue', FEEDBACK.queue);
      modal('<div class="center"><div style="font-size:46px">📥</div><h2>Guardada no telemóvel</h2><p class="muted">Não foi possível enviar agora (' + esc(errMsg(e)) + '). A mensagem fica guardada e é enviada automaticamente na próxima vez que abrir a app.</p><button class="btn" id="mOk">Entendi</button></div>', function (mm) { $('#mOk', mm).onclick = function () { closeModal(); go('feedback'); }; });
    });
  };
};

/* ---------------- voltar (Android) ---------------- */
window.__mvBack = function () {
  if ($('#modal')) { closeModal(); return true; }
  if ($('#drawer')) { closeDrawer(); return true; }
  if ($('#search')) { closeSearch(); return true; }
  if ($('#offer')) { toast('Aceite ou recuse o pedido.'); return true; }
  if (S.screen === 'viagem') { toast('Viagem em curso. Para cancelar use «Cancelar viagem».'); return true; }
  if (S.screen === 'avaliar') { if ($('#rSkip')) $('#rSkip').click(); return true; }
  if (S.screen === 'passageiro' && (S.pstate === 'route' || S.pstate === 'pickdest')) { backToIdle(); return true; }
  if ($('#hdrBack')) { $('#hdrBack').click(); return true; }
  if (S.screen === 'passageiro' || S.screen === 'parceiro') {
    if (S.backAt && Date.now() - S.backAt < 2500) return false;
    S.backAt = Date.now();
    toast(S.screen === 'parceiro' && S.drv && S.drv.is_online ? 'Está ONLINE: ao sair deixa de receber pedidos. Prima «voltar» de novo para sair.' : 'Prima «voltar» de novo para sair.');
    return true;
  }
  return false;
};

/* ---------------- rede, primeiro plano, som e ecrã ligado ---------------- */
function netBanner(on) {
  var b = $('#net');
  if (on) { if (b) b.remove(); return; }
  if (!b) { b = document.createElement('div'); b.id = 'net'; b.className = 'net'; document.body.appendChild(b); }
  b.textContent = '📡 Sem Internet — a tentar de novo…';
}
function refreshNow() {
  if (!API.session) return;
  if (S.role === 'motorista' && DRV.on) { reportLocation(true); DRV.poll(); }
  if (S.screen === 'viagem') go('viagem');
}
window.addEventListener('offline', function () { netBanner(false); });
window.addEventListener('online', function () { netBanner(true); refreshNow(); FEEDBACK.flush(); });
if (navigator.onLine === false) setTimeout(function () { netBanner(false); }, 500);
document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') { refreshNow(); if (S.wantWake) wake(true); } });
function unlockAudio() {
  try { var C = window.AudioContext || window.webkitAudioContext; if (C) { S.ac = S.ac || new C(); if (S.ac.state === 'suspended') S.ac.resume(); } } catch (e) {}
  document.removeEventListener('touchend', unlockAudio, true); document.removeEventListener('click', unlockAudio, true);
}
document.addEventListener('touchend', unlockAudio, true); document.addEventListener('click', unlockAudio, true);
function wake(on) {
  S.wantWake = on;
  try {
    if (on && navigator.wakeLock && !S.wl && document.visibilityState === 'visible') navigator.wakeLock.request('screen').then(function (l) { S.wl = l; l.addEventListener('release', function () { S.wl = null; }); }).catch(function () {});
    if (!on && S.wl) { S.wl.release(); S.wl = null; }
  } catch (e) {}
}


/* ================= MOVAYAKO 1.1.0 =================
 * RCFG  configuração lida do servidor (app_config)        LUG  lugares de Chimoio (mv_lugares) + rótulos no mapa
 * UPD   actualização automática (version.json + SW)        SELFIE selfie por viagem → código de recolha
 * ADM   página de administração escondida (7 toques na versão)   aparência (tema + cor) */

function areaTxt() { var r = LS.get('rcfg', null); return (r && r.area_texto) || 'Chimoio'; }

/* ---------------- configuração do servidor ---------------- */
var RCFG = {
  apply: function (c) {
    if (!c) return;
    CFG.remote = c;
    if (c.apoio_telefone) CFG.supportPhone = c.apoio_telefone;
    var b = $('#aviso');
    if (c.aviso && LS.get('avisoFechado', '') !== c.aviso) {
      if (!b) { b = document.createElement('div'); b.id = 'aviso'; b.className = 'aviso'; document.body.appendChild(b); }
      b.innerHTML = '<span>' + esc(c.aviso) + '</span><button aria-label="Fechar">×</button>';
      b.querySelector('button').onclick = function () { LS.set('avisoFechado', c.aviso); b.remove(); };
    } else if (b) b.remove();
  },
  load: function () {
    RCFG.apply(LS.get('rcfg', null));
    if (!CFG.supabaseUrl) return Promise.resolve();
    return API.rpcAnon('app_config').then(function (c) { LS.set('rcfg', c); RCFG.apply(c); }).catch(function () {});
  }
};

/* ---------------- cidades: cache das cidades activas ---------------- */
(function () {
  var cached = LS.get('cidades', null);
  if (cached && cached.length) CITY.list = cached;
  else CITY.list = CITY.list.filter(function (c) { return c.code === 'CHIMOIO'; }).concat(CITY.list.length ? [] : []);
  var orig = CITY.load;
  CITY.load = function () { return orig().then(function () { if (CITY.list && CITY.list.length) LS.set('cidades', CITY.list); }); };
})();

/* ---------------- lugares de Chimoio ---------------- */
function chave(p) {   // igual a public.mv_chave() no servidor
  var s = String(p || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ç/g, 'c');
  s = s.replace(/[^a-z0-9]+/g, ' ').trim().replace(/^bairro (de |do |da )?/, '');
  s = s.replace(/tch/g, 'c').replace(/ch/g, 'c').replace(/sh/g, 'c').replace(/x/g, 'c').replace(/dj/g, 'j').replace(/ny/g, 'n').replace(/nh/g, 'n')
       .replace(/qu/g, 'k').replace(/ph/g, 'f').replace(/w/g, 'u').replace(/y/g, 'i').replace(/([a-z])\1+/g, '$1');
  return s;
}
function lev1(a, b) {   // distância de edição ≤ 1?
  if (a === b) return true; if (Math.abs(a.length - b.length) > 1) return false;
  var i = 0, j = 0, e = 0;
  while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++e > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } }
  return e + (a.length - i) + (b.length - j) <= 1;
}
var LUG_SKIP_MAP = { 'Rua': 1, 'Rio': 1, 'Paragem': 1, 'Posto administrativo': 1, 'Cidade': 1 };
var LUG_AREA = { 'Bairro': 1, 'Povoação': 1, 'Localidade': 1, 'Vila': 1 };
var LUG = {
  list: null,
  set: function (d) {
    if (!d || !d.lugares) return;
    LUG.versao = d.versao;
    LUG.list = d.lugares.map(function (r) {
      var names = [r[1]].concat(r[6] || []);
      return { id: r[0], name: r[1], type: r[2], lat: +r[3], lon: +r[4], aprox: !!r[5], aliases: r[6] || [], prio: r[7], posto: r[8], nota: r[9],
               keys: names.map(chave).filter(Boolean) };
    });
    if (MAPV.m && MAPV.kind === 'gl' && MAPV.ready) LUG.mapLabels(MAPV.m);
  },
  load: function () {
    var c = LS.get('lug110', null);
    if (c) LUG.set(c.d);
    if (!CFG.supabaseUrl || (c && Date.now() - c.ts < 6 * 3600e3)) return Promise.resolve();
    return API.rpcAnon('app_locais_todos', { p_cidade: 'CHIMOIO' }).then(function (d) {
      if (d && d.lugares && d.lugares.length) { LS.set('lug110', { ts: Date.now(), d: d }); LUG.set(d); }
    }).catch(function () {});
  },
  out: function (p) { return !CITY.at(p); },
  fmt: function (x, alias) {
    var sub = x.type + (x.aprox ? ' · posição aproximada' : '') + (x.posto ? ' · ' + x.posto : '') + ' · Chimoio';
    return { lat: x.lat, lon: x.lon, name: x.name, address: (alias ? '«' + alias + '» · ' : '') + sub, src: 'lugar', aprox: x.aprox, out: LUG.out(x) };
  },
  search: function (q, near) {
    if (!LUG.list) return null;
    var k = chave(q); if (k.length < 2) return [];
    var out = [];
    LUG.list.forEach(function (x) {
      var s = 0;
      x.keys.forEach(function (key) {
        var v = key === k ? 100 : key.indexOf(k) === 0 ? 85 : key.indexOf(' ' + k) >= 0 ? 70 : key.indexOf(k) >= 0 ? 55 :
                (k.length >= 4 && (lev1(key.slice(0, k.length), k) || lev1(key.slice(0, k.length + 1), k))) ? 45 : 0;
        if (v > s) s = v;
      });
      if (!s) return;
      s -= x.prio; if (near) s -= Math.min(10, haversine(near, x) / 3000);
      out.push({ s: s, x: x });
    });
    out.sort(function (a, b) { return b.s - a.s; });
    var res = out.slice(0, 8).map(function (o) { return LUG.fmt(o.x); });
    return res.length ? res : null;
  },
  server: function (q, near) {
    if (!CFG.supabaseUrl) return Promise.resolve(null);
    return API.rpcAnon('app_locais_procurar', { p_q: q, p_lat: near ? near.lat : null, p_lon: near ? near.lon : null, p_limite: 8 }).then(function (l) {
      return (l || []).map(function (x) {
        var r = LUG.fmt({ lat: +x.lat, lon: +x.lon, name: x.nome, type: x.tipo, aprox: x.aproximado, posto: x.posto }, x.alias && chave(x.alias) !== chave(x.nome) ? x.alias : null);
        r.out = x.dentro_area === false; return r;
      });
    }).catch(function () { return null; });
  },
  merge: function (a, b) {
    var seen = {}, out = [];
    (a || []).concat(b || []).forEach(function (x) { var k = chave(x.name) + '|' + x.lat.toFixed(3); if (!seen[k]) { seen[k] = 1; out.push(x); } });
    return out.slice(0, 12);
  },
  reverse: function (p) {
    if (!LUG.list || !p) return null;
    var pt = null, pd = 1e12, ba = null, bd = 1e12;
    LUG.list.forEach(function (x) {
      var d = haversine(p, x);
      if (LUG_AREA[x.type]) { if (d < bd) { bd = d; ba = x; } }
      else if (!LUG_SKIP_MAP[x.type] && x.type !== 'Monte' && d < pd) { pd = d; pt = x; }
    });
    var c = CITY.at(p);
    var area = ba && bd < 2500 ? (ba.type === 'Bairro' && !/^bairro/i.test(ba.name) ? 'Bairro ' + ba.name : ba.name) : null;
    if (pt && pd < 120) return 'Perto de ' + pt.name + (area ? ', ' + area : c ? ', ' + c.nome : '');
    if (area) return area + (c ? ', ' + c.nome : '');
    return null;
  },
  mapLabels: function (m) {
    if (!LUG.list || !m || !m.getStyle || MAPV.kind !== 'gl') return;
    var feats = LUG.list.filter(function (x) { return !LUG_SKIP_MAP[x.type]; }).map(function (x) {
      var a = !!LUG_AREA[x.type];
      return { type: 'Feature', geometry: { type: 'Point', coordinates: [x.lon, x.lat] },
               properties: { t: (!a && x.aprox ? '≈ ' : '') + x.name, g: a ? 'a' : 'b', ap: x.aprox ? 1 : 0, p: x.prio } };
    });
    var data = { type: 'FeatureCollection', features: feats }, dk = THEME.dark();
    if (m.getSource('mvlug')) { m.getSource('mvlug').setData(data); return; }
    m.addSource('mvlug', { type: 'geojson', data: data });
    m.addLayer({ id: 'mvlug-area', type: 'symbol', source: 'mvlug', minzoom: 11.5, filter: ['==', ['get', 'g'], 'a'],
      layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 11.5, 10.5, 16, 14],
                'text-transform': 'uppercase', 'text-letter-spacing': 0.06, 'symbol-sort-key': ['get', 'p'], 'text-max-width': 8 },
      paint: { 'text-color': dk ? '#cfd5dd' : '#4a505a', 'text-halo-color': dk ? '#0d0f12' : '#ffffff', 'text-halo-width': 1.6, 'text-opacity': ['case', ['==', ['get', 'ap'], 1], 0.82, 1] } });
    m.addLayer({ id: 'mvlug-pt-c', type: 'circle', source: 'mvlug', minzoom: 14.5, filter: ['==', ['get', 'g'], 'b'],
      paint: { 'circle-radius': 3.5, 'circle-color': getComputedStyle(document.documentElement).getPropertyValue('--brand').trim() || '#E60023', 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.2 } });
    m.addLayer({ id: 'mvlug-pt', type: 'symbol', source: 'mvlug', minzoom: 14.5, filter: ['==', ['get', 'g'], 'b'],
      layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Regular'], 'text-size': 11.5, 'text-offset': [0, 0.9], 'text-anchor': 'top', 'text-optional': true, 'text-max-width': 9, 'symbol-sort-key': ['get', 'p'] },
      paint: { 'text-color': dk ? '#e8ebef' : '#2b2f36', 'text-halo-color': dk ? '#0d0f12' : '#ffffff', 'text-halo-width': 1.4 } });
  }
};

/* ---------------- actualização automática ---------------- */
function vcmp(a, b) {
  var x = String(a || '0').split('.'), y = String(b || '0').split('.');
  for (var i = 0; i < Math.max(x.length, y.length); i++) { var p = parseInt(x[i] || 0, 10) || 0, q = parseInt(y[i] || 0, 10) || 0; if (p !== q) return p < q ? -1 : 1; }
  return 0;
}
var UPD = {
  last: 0, reg: null, want: false, pending: null,
  remote: function () { return CFG.remoteAppUrl || 'https://zanogey.github.io/movayako/app/'; },
  init: function () {
    if (!IS_BUNDLED && 'serviceWorker' in navigator && location.protocol === 'https:') {
      navigator.serviceWorker.register('sw.js').then(function (r) { UPD.reg = r; }).catch(function (e) { console.warn('sw', e); });
      navigator.serviceWorker.addEventListener('controllerchange', function () { if (UPD.want && !UPD.reloading) { UPD.reloading = true; location.reload(); } });
    }
    window.__mvResume = function () { try { RING.adopt(); } catch (e) {} UPD.check(true); try { CONTA.t = 0; CONTA.check(); } catch (e) {} try { RING.take(); if (S.screen === 'toque') go('toque'); } catch (e) {} };
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') UPD.check(); });
    setInterval(function () { if (UPD.pending) UPD.apply(UPD.pending); else UPD.check(); }, 20 * 60e3);
    setInterval(function () { if (UPD.pending) UPD.apply(UPD.pending); }, 20e3);
    setTimeout(function () { UPD.check(true); }, 4000);
  },
  safe: function () {
    if ($('#modal') || $('#search') || $('#offer') || $('#drawer')) return false;
    if (S.drv && S.drv.active_trip) return false;
    if (S.screen === 'passageiro') return S.pstate === 'idle';
    return ['escolha', 'parceiro', 'auth', 'loading', 'historico', 'conta', 'lugares', 'ganhos', 'aparencia', 'toque'].indexOf(S.screen) >= 0;
  },
  check: function (force) {
    if (!force && Date.now() - UPD.last < 60e3) return;
    UPD.last = Date.now();
    var url = IS_BUNDLED ? UPD.remote() + 'version.json?t=' + Date.now() : 'version.json?t=' + Date.now();
    fetch(url, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !j.version) return;
      UPD.remoteVersion = j.version;
      if (IS_BUNDLED) {   // APK aberto com a cópia incluída: passar para a app publicada se for igual ou mais recente
        if (NATIVE && NATIVE.reloadRemote && j.apk_shell >= 1 && vcmp(j.version, VERSION) >= 0) UPD.apply(j.version);
      } else if (vcmp(j.version, VERSION) > 0) UPD.apply(j.version);
    }).catch(function () {});
  },
  apply: function (v) {
    if (!UPD.safe()) { UPD.pending = v; return; }
    UPD.pending = null; UPD.want = true;
    toast('Nova versão ' + v + ' — a actualizar…');
    if (IS_BUNDLED && NATIVE && NATIVE.reloadRemote) { setTimeout(function () { try { NATIVE.reloadRemote(); } catch (e) {} }, 900); return; }
    var go2 = function () { if (!UPD.reloading) { UPD.reloading = true; location.reload(); } };
    if (UPD.reg) UPD.reg.update().then(function () { if (UPD.reg.waiting) UPD.reg.waiting.postMessage('skip'); setTimeout(go2, 1500); }, function () { setTimeout(go2, 800); });
    else setTimeout(go2, 900);
  }
};

/* ---------------- selfie de segurança (por viagem) ---------------- */
var SELFIE = {
  stream: null, part: {},
  tipHtml: function () { return '<p class="tiny muted" style="margin:10px 0 0">🛡️ Depois de o parceiro aceitar, tira uma selfie rápida para ver o código de recolha. O parceiro vê a foto para o reconhecer — protege os dois lados.</p>'; },
  pinBoxHtml: function (pin) {
    return '<div class="pin-box selfie-box" id="tSelfie"><span>📸 Selfie de segurança</span><small>' + esc(pin.mensagem || 'Tire uma selfie para ver o código de recolha.') +
      ' Só o parceiro desta viagem e a MOVAYAKO a vêem; é apagada após 30 dias.</small><button class="btn" id="bSelfie" style="margin-top:10px">Tirar selfie e ver o código</button></div>';
  },
  stop: function () { if (SELFIE.stream) { try { SELFIE.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} } SELFIE.stream = null; },
  take: function (t) {
    return new Promise(function (resolve, reject) {
      var md = navigator.mediaDevices;
      if (!md || !md.getUserMedia) return reject(new Error('A câmara não está disponível aqui. Actualize a app MOVAYAKO ou abra-a no Chrome/Safari.'));
      var blob = null;
      modal('<h2>Selfie de segurança</h2><p class="small muted" style="margin-top:0">Câmara da frente, cara bem visível e com luz. Protege os dois lados: o parceiro reconhece-o na recolha.</p>' +
        '<div class="cam"><video id="sV" playsinline autoplay muted></video><img id="sI" class="hidden" alt="Pré-visualização da selfie"><div class="cam-msg" id="sM">A abrir a câmara…</div></div>' +
        '<div class="row" style="margin-top:12px"><button class="btn ghost" id="sNo">Cancelar</button><button class="btn" id="sShot" disabled>📸 Tirar</button></div>', function (m) {
        var v = $('#sV', m), img = $('#sI', m), shot = $('#sShot', m), no = $('#sNo', m), msg = $('#sM', m);
        var cancel = function () { SELFIE.stop(); closeModal(); var e = new Error('cancelado'); e.cancelled = true; reject(e); };
        no.onclick = function () { if (blob) { blob = null; img.classList.add('hidden'); v.classList.remove('hidden'); shot.textContent = '📸 Tirar'; no.textContent = 'Cancelar'; return; } cancel(); };
        m.onclick = function (e) { if (e.target === m) cancel(); };
        md.getUserMedia({ video: { facingMode: { ideal: 'user' }, width: { ideal: 720 }, height: { ideal: 960 } }, audio: false }).then(function (st) {
          SELFIE.stream = st; v.srcObject = st; msg.textContent = ''; shot.disabled = false;
        }, function (e) {
          msg.textContent = (e && e.name === 'NotAllowedError') ? 'Sem permissão para a câmara. Permita a câmara à MOVAYAKO nas definições do telemóvel e tente de novo.' : 'Não foi possível abrir a câmara da frente.';
        });
        shot.onclick = function () {
          if (blob) {   // usar esta foto
            busy(shot, true);
            var path = API.uid() + '/viagem-' + t.id + '-' + Date.now() + '.jpg';
            API.upload(path, blob, 'selfies-passageiros').then(function () { return API.rpc('app_selfie_registar', { p_trip_id: t.id, p_path: path }); })
              .then(function () { SELFIE.stop(); closeModal(); resolve(); })
              .catch(function (e) { busy(shot, false); toast(errMsg(e), true); });
            return;
          }
          var w = v.videoWidth, h = v.videoHeight; if (!w || !h) return toast('A câmara ainda não está pronta.', true);
          var k = Math.min(1, 720 / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
          c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
          c.toBlob(function (b) {
            if (!b || b.size < 4000) return toast('A foto ficou escura ou vazia. Tente de novo com mais luz.', true);
            blob = b; img.src = URL.createObjectURL(b); img.classList.remove('hidden'); v.classList.add('hidden');
            shot.textContent = '✅ Usar esta'; no.textContent = '↺ Repetir';
          }, 'image/jpeg', 0.82);
        };
      });
    });
  },
  // ecrã do parceiro: selfie do passageiro desta viagem (aparece logo que ele a tira)
  partnerHtml: function (t) {
    if (['aceite', 'motorista_a_caminho', 'motorista_chegou'].indexOf(t.status) < 0) return '';
    var c = SELFIE.part[t.id];
    if (c && c.url) return '<div class="p-selfie"><img id="pSelfieImg" src="' + esc(c.url) + '" alt="Selfie do passageiro"><div><b>' + esc(c.nome || '') + '</b><small>Selfie de segurança desta viagem. Confirme que é a mesma pessoa antes de iniciar.</small></div></div>';
    return '<div class="p-selfie wait"><div class="ph">📸</div><div><small>O passageiro tira uma selfie de segurança antes de receber o código de recolha. A foto aparece aqui.</small></div></div>';
  },
  partnerBind: function (t) {
    if ($('#pSelfieImg')) $('#pSelfieImg').onclick = function () { modal('<img src="' + esc(SELFIE.part[t.id].url) + '" style="width:100%;border-radius:16px" alt="Selfie do passageiro"><p class="center"><b>' + esc(SELFIE.part[t.id].nome || '') + '</b></p><button class="btn ghost" id="mOk">Fechar</button>', function (m) { $('#mOk', m).onclick = closeModal; }); };
    if (['aceite', 'motorista_a_caminho', 'motorista_chegou'].indexOf(t.status) < 0) return;
    var c = SELFIE.part[t.id] || (SELFIE.part[t.id] = {});
    if (c.url && Date.now() - c.at < 8 * 60e3) return;
    if (c.busy || (c.tried && Date.now() - c.tried < 6000)) return;
    c.busy = true; c.tried = Date.now();
    API.rpcOpt('app_viagem_selfie', { p_trip_id: t.id }, null).then(function (r) {
      if (!r || !r.path) return;
      return API.sign(r.bucket || 'selfies-passageiros', r.path, 900).then(function (u) { c.url = u; c.nome = r.nome; c.at = Date.now(); if (S.screen === 'parceiro') dRender(); });
    }).catch(function (e) { console.warn('selfie', e.message); }).then(function () { c.busy = false; });
  }
};
(function () { var cm = closeModal; closeModal = function () { SELFIE.stop(); cm(); }; })();

/* ---------------- aparência ---------------- */
SCREENS.aparencia = function () {
  var back = function () { var p = S.prevScreen; S.prevScreen = null; if (p && p !== 'aparencia' && SCREENS[p]) go(p); else if (API.session && S.role) boot(); else go('escolha'); };
  var pg = page('Temas e aparência', back,
    '<div class="card"><h3>Tema</h3><div class="seg" id="thSeg">' + [['claro', '☀️ Claro'], ['escuro', '🌙 Escuro'], ['auto', '⚙️ Automático']].map(function (t) { return '<button data-t="' + t[0] + '" class="' + (THEME.pref() === t[0] ? 'on' : '') + '">' + t[1] + '</button>'; }).join('') + '</div>' +
    '<p class="small muted">Automático segue o tema do telemóvel.</p></div>' +
    '<div class="card"><h3>Cor de destaque</h3><div class="swatches">' + Object.keys(ACCENTS).map(function (k) { return '<button class="sw ' + (THEME.accent() === k ? 'on' : '') + '" data-a="' + k + '" style="--c:' + ACCENTS[k][1] + '"><i></i><span>' + ACCENTS[k][0] + '</span></button>'; }).join('') + '</div>' +
    '<div style="height:12px"></div><button class="btn" disabled style="opacity:1">Exemplo de botão</button></div>' +
    '<p class="tiny muted center">Fica guardado só neste telemóvel.</p><p class="tiny muted center ver-tap">MOVAYAKO ' + VERSION + '</p>');
  $$('#thSeg button').forEach(function (b) { b.onclick = function () { LS.set('theme', b.dataset.t); THEME.apply(); go('aparencia'); }; });
  $$('.sw[data-a]').forEach(function (b) { b.onclick = function () { LS.set('accent', b.dataset.a); THEME.apply(); go('aparencia'); }; });
};

/* ---------------- administração escondida ---------------- */
var ADM = {
  token: null, tab: 'resumo', q: '', estado: '', data: {},
  rpc: function (fn, args) {
    args = args || {}; args.p_token = ADM.token;
    return API.rpc(fn, args).catch(function (e) {
      if (/Sessão de administração expirada/i.test(e.message || '') || (e.body && e.body.hint === 'MVADM_SESSAO')) { ADM.token = null; toast('Sessão de administração terminou. Introduza o código.', true); go('admin'); }
      throw e;
    });
  },
  pill: function (s) { return '<span style="flex:0 0 auto">' + ADM.pill0(s) + '</span>'; },
  pill0: function (s) { var m = { pendente: 'y', aprovado: 'ok', activo: 'ok', rejeitado: 'red', suspenso: 'red', bloqueado: 'red', concluida: 'ok', cancelada: 'red', sem_motorista: 'red', expirada: 'red' }; return '<span class="pill ' + (m[s] || '') + '">' + esc(s) + '</span>'; },
  view: function (bucket, path) {
    if (!path || path === 'presencial') return toast('Documento entregue no escritório (sem ficheiro).');
    API.sign(bucket, path, 300).then(function (u) {
      if (/\.pdf($|\?)/i.test(path)) return openExternal(u);
      modal('<img src="' + esc(u) + '" style="width:100%;border-radius:14px;background:var(--chip)" alt="Documento"><button class="btn ghost" id="mOk" style="margin-top:10px">Fechar</button>', function (m) { $('#mOk', m).onclick = closeModal; });
    }).catch(function (e) { toast(errMsg(e), true); });
  }
};
var VTAP = { n: 0, t: 0 };
document.addEventListener('click', function (e) {
  if (!e.target || !e.target.closest || !e.target.closest('.ver-tap')) return;
  if (Date.now() - VTAP.t > 5000) VTAP.n = 0;
  VTAP.t = Date.now(); VTAP.n++;
  if (VTAP.n >= 7) { VTAP.n = 0; closeDrawer(); closeModal(); S.prevScreen = S.screen; go('entrada'); }
}, true);

SCREENS.admin = function () {
  var back = function () { if (API.session && S.role) boot(); else go('escolha'); };
  if (!API.session) { page('', back, '<div class="card"><h2>Entre primeiro</h2><p class="muted">Entre com a sua conta e volte aqui.</p><button class="btn" id="aIn">Entrar</button></div>'); $('#aIn').onclick = function () { if (!S.role) { S.role = 'passageiro'; LS.set('role', S.role); } go('auth', { mode: 'entrar' }); }; return; }
  if (ADM.token) return SCREENS.adminPainel();
  page('', back, '<div class="center" style="padding:40px"><div class="spinner dk"></div></div>');
  API.rpc('app_admin_estado').then(function (st) {
    if (S.screen !== 'admin') return;
    if (!st || !st.admin) { page('', back, '<div class="card"><h2>Sem acesso</h2><p class="muted">Esta área não está disponível para esta conta.</p></div>'); return; }
    if (!st.codigo_definido) {
      page('Administração', back, '<div class="card"><h2>Defina o seu código</h2><p class="small muted">Primeira vez: escolha um código de administração (8 a 64 caracteres, letras e algarismos). Só esta conta o pode usar. Não o partilhe — a MOVAYAKO não o consegue ver nem recuperar.</p>' +
        '<label>Código novo</label><input id="c1" type="password" autocomplete="new-password"><label>Repita o código</label><input id="c2" type="password" autocomplete="new-password"><div style="height:14px"></div><button class="btn" id="cGo">Guardar código</button></div>');
      $('#cGo').onclick = function () {
        var b = this, a = $('#c1').value, c = $('#c2').value;
        if (a.length < 8) return toast('O código tem de ter pelo menos 8 caracteres.', true);
        if (a !== c) return toast('Os dois códigos não são iguais.', true);
        busy(b, true);
        API.rpc('app_admin_definir_codigo', { p_codigo: a }).then(function (r) { ADM.token = r.token; toast('Código guardado'); go('admin'); }).catch(function (e) { busy(b, false); toast(errMsg(e), true); });
      };
      return;
    }
    page('Administração', back, '<div class="card"><h2>Código de administração</h2>' + (st.bloqueado_ate ? '<p class="pill red">Bloqueado até ' + esc(dt(st.bloqueado_ate)) + '</p>' : '') +
      '<label>Código</label><input id="cA" type="password" autocomplete="current-password"><div style="height:14px"></div><button class="btn" id="cGo">Entrar</button><p class="tiny muted">5 tentativas erradas bloqueiam durante 15 minutos; se repetir, 24 horas. Cada entrada fica registada.</p></div>');
    $('#cGo').onclick = function () {
      var b = this; busy(b, true);
      API.rpc('app_admin_entrar', { p_codigo: $('#cA').value }).then(function (r) {
        busy(b, false);
        if (r && r.ok) { ADM.token = r.token; ADM.tab = 'resumo'; go('admin'); return; }
        toast((r && r.mensagem) || 'Código errado.' + (r && r.restantes != null ? ' Restam ' + r.restantes + '.' : ''), true); $('#cA').value = '';
      }).catch(function (e) { busy(b, false); toast(errMsg(e), true); });
    };
  }).catch(function (e) { page('', back, '<div class="card"><h2>Sem ligação</h2><p class="muted">' + esc(errMsg(e)) + '</p></div>'); });
};

SCREENS.adminPainel = function () {
  S.screen = 'admin';
  var tabs = [['resumo', 'Resumo'], ['parceiros', 'Parceiros'], ['passageiros', 'Passageiros'], ['mapa', 'Mapa'], ['viagens', 'Hoje'], ['decisoes', 'Decisões'], ['cofre', '🔒 Cofre'], ['policia', '👮 Polícia'], ['acessos', 'Acessos'], ['receitas', '💰 Receitas']];
  var pg = page('Administração', function () { if (API.session && S.role) boot(); else go('escolha'); },
    '<div class="seg adm-tabs" id="admTabs">' + tabs.map(function (t) { return '<button data-t="' + t[0] + '" class="' + (ADM.tab === t[0] ? 'on' : '') + '">' + t[1] + '</button>'; }).join('') + '</div><div id="admBody"><div class="center" style="padding:30px"><div class="spinner dk"></div></div></div>' +
    '<div class="row" style="margin-top:18px"><button class="btn ghost sm" id="admCode">Mudar código</button><button class="btn ghost sm" id="admMfa">🔐 2 passos</button><button class="btn ghost sm" id="admVer">🧾 Verificar registos</button><button class="btn line sm" id="admOut">Sair da administração</button></div><p class="tiny muted center">Decisões sobre contas exigem motivo e ficam registadas (quem, quando, porquê).</p>');
  $$('#admTabs button').forEach(function (b) { b.onclick = function () { ADM.tab = b.dataset.t; LIVE.adminStop(); MAPV.destroy(); clearTimeout(ADM.mt); go('admin'); }; });
  $('#admOut').onclick = function () { API.rpc('app_admin_sair', { p_token: ADM.token }).catch(function () {}); ADM.token = null; if (API.session && S.role) boot(); else go('escolha'); };
  $('#admMfa').onclick = function () { MFA.gerir(); };
  $('#admVer').onclick = function () { REGV.ver(); };
  $('#admCode').onclick = function () {
    modal('<h2>Mudar código</h2><label>Código actual</label><input id="m1" type="password"><label>Código novo</label><input id="m2" type="password"><label>Repita o novo</label><input id="m3" type="password"><div style="height:12px"></div><div class="row"><button class="btn ghost" id="mNo">Cancelar</button><button class="btn" id="mOk">Guardar</button></div>', function (m) {
      $('#mNo', m).onclick = closeModal;
      $('#mOk', m).onclick = function () {
        if ($('#m2', m).value !== $('#m3', m).value) return toast('Os códigos novos não são iguais.', true);
        var b = this; busy(b, true);
        ADM.rpc('app_admin_mudar_codigo', { p_actual: $('#m1', m).value, p_novo: $('#m2', m).value }).then(function () { closeModal(); toast('Código mudado'); }).catch(function (e) { busy(b, false); toast(errMsg(e), true); });
      };
    });
  };
  var body = $('#admBody');
  var fail = function (e) { if (body) body.innerHTML = '<div class="card"><p class="muted">' + esc(errMsg(e)) + '</p></div>'; };
  if (ADM.tab === 'resumo') {
    ADM.rpc('app_admin_resumo').then(function (r) {
      var k = function (n, l) { return '<div><b>' + esc(n) + '</b><span>' + esc(l) + '</span></div>'; }, pe = r.parceiros_estado || {}, ve = r.viagens_hoje_estado || {};
      body.innerHTML = '<div class="earn adm-k">' + k(r.passageiros, 'Passageiros (+' + r.passageiros_hoje + ' hoje)') + k(r.parceiros, 'Parceiros') + k(r.online, 'Online agora') + '</div>' +
        '<div class="earn adm-k">' + k(r.parceiros_pendentes, 'À espera de aprovação') + k(r.viagens_hoje, 'Viagens hoje') + k(r.sos_abertos, 'SOS por fechar') + '</div>' +
        '<div class="card"><h3>Parceiros por estado</h3>' + Object.keys(pe).map(function (s) { return '<div class="kv"><span>' + ADM.pill(s) + '</span><b>' + pe[s] + '</b></div>'; }).join('') + '</div>' +
        '<div class="card"><h3>Viagens de hoje</h3>' + (Object.keys(ve).length ? Object.keys(ve).map(function (s) { return '<div class="kv"><span>' + esc(TRIP_STATUS[s] || s) + '</span><b>' + ve[s] + '</b></div>'; }).join('') : '<p class="muted small">Ainda nenhuma.</p>') + '</div>' +
        '<div class="card"><div class="kv"><span>Reclamações abertas</span><b>' + r.reclamacoes_abertas + '</b></div><div class="kv"><span>Cidades activas</span><span>' + esc((r.cidades_activas || []).join(', ')) + '</span></div></div>';
    }).catch(fail);
  } else if (ADM.tab === 'parceiros' && ADM.lista) { ADM.lista(body, 'parceiro');
  } else if (ADM.tab === 'passageiros' && ADM.lista) { ADM.lista(body, 'passageiro');
  } else if (ADM.tab === 'decisoes' && ADM.registo) { ADM.registo(body);
  } else if (ADM.tab === 'cofre') { COFRE.screen(body, 'admin');
  } else if (ADM.tab === 'policia') { POLADM.lista(body);
  } else if (ADM.tab === 'acessos') { POLADM.acessos(body);
  } else if (ADM.tab === 'receitas') { REV.screen(body);
  } else if (ADM.tab === 'passageiros') {
    body.innerHTML = '<input id="aq" placeholder="Procurar nome ou telefone" value="' + esc(ADM.q) + '"><div id="al" style="margin-top:10px"></div>';
    var draw = function () {
      ADM.rpc('app_admin_passageiros', { p_q: ADM.q || null, p_limite: 300 }).then(function (l) {
        $('#al').innerHTML = '<p class="tiny muted">' + l.length + ' passageiro(s)</p>' + l.map(function (x, i) {
          return '<div class="card adm-row"><div class="row"><div class="grow"><b>' + esc(x.nome || '—') + '</b><div class="small muted">' + esc(x.telefone || '') + ' · desde ' + esc(dt(x.criado)) + '</div></div>' + ADM.pill(x.estado) + '</div>' +
            '<div class="small muted">' + x.viagens + ' viagem(ns), ' + x.concluidas + ' concluída(s)' + (x.ultima ? ' · última ' + esc(dt(x.ultima)) : '') + (x.conta !== 'activo' ? ' · conta ' + esc(x.conta) : '') + '</div>' +
            (x.selfie ? '<button class="btn ghost sm" data-sf="' + i + '" style="margin-top:8px">📸 Ver última selfie</button>' : '') + '</div>';
        }).join('');
        $$('[data-sf]').forEach(function (b) { b.onclick = function () { ADM.view('selfies-passageiros', l[+b.dataset.sf].selfie); }; });
      }).catch(fail);
    };
    var tm; $('#aq').oninput = function () { ADM.q = this.value.trim(); clearTimeout(tm); tm = setTimeout(draw, 350); }; draw();
  } else if (ADM.tab === 'parceiros') {
    body.innerHTML = '<input id="aq" placeholder="Procurar nome, telefone ou matrícula" value="' + esc(ADM.q) + '"><div style="margin-top:8px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px" id="aSt">' +
      [['', 'Todos'], ['pendente', 'Pendentes'], ['aprovado', 'Aprovados'], ['suspenso', 'Suspensos'], ['rejeitado', 'Rejeitados']].map(function (s) { return '<button class="chip ' + (ADM.estado === s[0] ? 'on' : '') + '" data-s="' + s[0] + '">' + s[1] + '</button>'; }).join('') + '</div><div id="al" style="margin-top:10px"></div>';
    var drawP = function () {
      ADM.rpc('app_admin_parceiros', { p_q: ADM.q || null, p_estado: ADM.estado || null }).then(function (l) {
        $('#al').innerHTML = '<p class="tiny muted">' + l.length + ' parceiro(s)</p>' + l.map(function (x, i) {
          var acts = [];
          if (['pendente', 'suspenso', 'bloqueado'].indexOf(x.estado) >= 0) acts.push(['aprovar', '✅ Aprovar', 'ok']);
          if (['aprovado', 'bloqueado'].indexOf(x.estado) >= 0) acts.push(['suspender', '⏸ Suspender', 'line']);
          if (x.estado === 'pendente') acts.push(['rejeitar', '✖ Rejeitar', 'line']);
          return '<div class="card adm-row"><div class="row"><div class="grow"><b>' + (x.online ? '🟢 ' : '') + esc(x.nome || '—') + '</b><div class="small muted">' + esc(x.telefone || '') + ' · ' + esc((CAT[x.categoria] || {}).nome || x.categoria_nome || '—') + (x.matricula ? ' · <span class="plate">' + esc(x.matricula) + '</span>' : '') + '</div></div>' + ADM.pill(x.estado) + '</div>' +
            '<div class="small muted">' + esc(x.veiculo || '') + (x.submetido ? ' · submetido ' + esc(dt(x.submetido)) : ' · registo incompleto') + (x.ultima_posicao ? ' · GPS ' + esc(dt(x.ultima_posicao)) : '') + '</div>' +
            '<details style="margin-top:6px"><summary class="small">Documentos (' + (x.docs || []).length + ')</summary>' + (x.docs || []).map(function (d, j) {
              var s = DOC_STATUS[d.estado] || [d.estado, ''];
              return '<div class="doc"><div class="nm">' + esc(DOC_LABEL[d.tipo] || d.tipo) + (d.validade ? '<small>Válido até ' + esc(d.validade) + '</small>' : '') + '</div><span class="pill ' + s[1] + '">' + s[0] + '</span><button class="btn ghost sm" style="width:auto;flex:0 0 auto;margin-left:6px" data-doc="' + i + ':' + j + '">Ver</button></div>';
            }).join('') + '</details>' +
            (acts.length ? '<div class="row" style="margin-top:8px">' + acts.map(function (a) { return '<button class="btn sm ' + a[2] + '" data-act="' + i + ':' + a[0] + '">' + a[1] + '</button>'; }).join('') + '</div>' : '') + '</div>';
        }).join('');
        $$('[data-doc]').forEach(function (b) { b.onclick = function () { var p = b.dataset.doc.split(':'); ADM.view('documentos-parceiros', l[+p[0]].docs[+p[1]].path); }; });
        $$('[data-act]').forEach(function (b) {
          b.onclick = function () {
            var p = b.dataset.act.split(':'), x = l[+p[0]], ac = p[1], lbl = { aprovar: 'Aprovar', suspender: 'Suspender', rejeitar: 'Rejeitar' }[ac];
            modal('<h2>' + lbl + ' ' + esc(x.nome || '') + '?</h2><p class="small muted">' + (ac === 'aprovar' ? 'Aprovar também aprova o veículo e os documentos pendentes.' : 'O parceiro deixa de poder ficar online.') + '</p><label>Motivo (obrigatório, mín. 10 caracteres)</label><textarea id="mMot" rows="3"></textarea><div style="height:12px"></div><div class="row"><button class="btn ghost" id="mNo">Voltar</button><button class="btn" id="mOk">' + lbl + '</button></div>', function (m) {
              $('#mNo', m).onclick = closeModal;
              $('#mOk', m).onclick = function () {
                var mot = $('#mMot', m).value.trim(); if (mot.length < 10) return toast('Escreva o motivo (pelo menos 10 caracteres).', true);
                var bb = this; busy(bb, true);
                ADM.rpc('app_admin_parceiro_decidir', { p_driver_id: x.id, p_accao: ac, p_motivo: mot }).then(function (r) { closeModal(); toast('Feito: ' + r.de + ' → ' + r.para); drawP(); }).catch(function (e) { busy(bb, false); toast(errMsg(e), true); });
              };
            });
          };
        });
      }).catch(fail);
    };
    var tm2; $('#aq').oninput = function () { ADM.q = this.value.trim(); clearTimeout(tm2); tm2 = setTimeout(drawP, 350); };
    $$('#aSt .chip').forEach(function (b) { b.onclick = function () { ADM.estado = b.dataset.s; $$('#aSt .chip').forEach(function (y) { y.classList.toggle('on', y === b); }); drawP(); }; });
    drawP();
  } else if (ADM.tab === 'mapa') {
    body.innerHTML = '<div id="admMap" style="height:62vh;border-radius:18px;overflow:hidden"></div><p class="small muted" id="admMapInfo">A carregar…</p>';
    MAPV.create($('#admMap'), CFG.center, 13);
    var tick = function () {
      if (S.screen !== 'admin' || ADM.tab !== 'mapa' || !ADM.token) return;
      ADM.rpc('app_admin_online_v3').catch(function (e) { if (e && (e.status === 404 || /PGRST202|Could not find/i.test(e.message || ''))) return ADM.rpc('app_admin_online_v2'); throw e; }).catch(function (e) { if (e && (e.status === 404 || /PGRST202|Could not find/i.test(e.message || ''))) return ADM.rpc('app_admin_online'); throw e; }).then(function (l) {
        LIVE.adminSync(l);
        Object.keys(MAPV.markers).forEach(function (k) { if (/^o-/.test(k) && !l.some(function (x) { return 'o-' + x.id === k; })) MAPV.marker(k, null); });
        l.forEach(function (x) { if (!LIVE.adm[x.id] || !LIVE.adm[x.id].pos) MAPV.marker('o-' + x.id, { lat: x.lat, lon: x.lon }, VEH.html(x.categoria, x.cor, x.matricula), { rotIn: x.rumo || 0 }); });
        if ($('#admMapInfo')) $('#admMapInfo').innerHTML = l.length ? l.map(function (x) { return (x.em_viagem ? '🚕 ' : '🟢 ') + esc(x.nome) + ' · ' + VEH.swatch(x.categoria, x.cor) + esc([x.matricula, x.modelo, x.cor].filter(Boolean).join(' · ')) + ' · ' + esc(dt(x.ultima_posicao)); }).join('<br>') : 'Nenhum parceiro online agora.';
        ADM.mt = setTimeout(tick, 10000);
      }).catch(fail);
    };
    tick();
  } else if (ADM.tab === 'viagens') {
    ADM.rpc('app_admin_viagens_hoje').then(function (l) {
      body.innerHTML = '<p class="tiny muted">' + l.length + ' viagem(ns) hoje</p>' + (l.length ? l.map(function (x, i) {
        return '<div class="card adm-row"><div class="row"><div class="grow"><b>#' + esc(x.numero) + ' · ' + esc((CAT[x.categoria] || {}).nome || '') + '</b><div class="small muted">' + esc(dt(x.pedida)) + ' · ' + mzn(x.preco) + ' · ' + esc(PAY[x.pagamento] || x.pagamento || '') + '</div></div>' + ADM.pill(x.estado) + '</div>' +
          '<div class="kv"><span>Passageiro</span><span>' + esc(x.passageiro || '') + ' ' + esc(x.passageiro_tel || '') + '</span></div><div class="kv"><span>Parceiro</span><span>' + esc(x.parceiro || '—') + ' ' + esc(x.matricula || '') + '</span></div>' +
          '<div class="kv"><span>De</span><span>' + esc(x.partida || '') + '</span></div><div class="kv"><span>Para</span><span>' + esc(x.destino || '') + '</span></div>' +
          (x.selfie ? '<button class="btn ghost sm" data-sf="' + i + '">📸 Selfie do passageiro</button>' : '') + '</div>';
      }).join('') : '<div class="card"><p class="muted">Ainda nenhuma viagem hoje.</p></div>');
      $$('[data-sf]').forEach(function (b) { b.onclick = function () { ADM.view('selfies-passageiros', l[+b.dataset.sf].selfie); }; });
    }).catch(fail);
  }
};

/* ================= MOVAYAKO 1.1.1 — administração: registo de parceiros e passageiros, ficha por pessoa, decisões =================
 * ADM.lista(body, 'parceiro'|'passageiro')  filtros por estado/categoria/online/documentos/«Rever», ordenação, procura, paginação
 * SCREENS.adminPessoa                        ficha: avaliações (recebidas/dadas, com comentários), reclamações, SOS, viagens, selfies, decisões
 * ADM.decidir                                Manter / Suspender (até data) / Banir / Apagar (lógico) / Reactivar — motivo ≥ 10 caracteres, tudo registado
 * ADM.registo(body)                          registo de decisões (quem / quando / porquê) */
ADM.f = { parceiro: { estado: '', categoria: '', online: false, docs: false, rever: false, q: '', ordem: 'data' }, passageiro: { estado: '', rever: false, q: '', ordem: 'data' } };
ADM.ESTADOS = {
  parceiro: [['', 'Todos'], ['pendente', 'Pendentes'], ['aprovado', 'Aprovados'], ['suspenso', 'Suspensos'], ['rejeitado', 'Rejeitados'], ['banido', 'Banidos'], ['apagado', 'Apagados']],
  passageiro: [['', 'Todos'], ['activo', 'Activos'], ['suspenso', 'Suspensos'], ['banido', 'Banidos'], ['apagado', 'Apagados']]
};
ADM.ORDENS = [['data', 'desc', 'Mais recentes'], ['data', 'asc', 'Mais antigos'], ['nome', 'asc', 'Nome (A–Z)'], ['avaliacao', 'desc', 'Melhor avaliação'], ['avaliacao', 'asc', 'Pior avaliação'], ['viagens', 'desc', 'Mais viagens']];
ADM.ACCOES = { manter: 'Manter', suspender: 'Suspender', banir: 'Banir', apagar: 'Apagar', reactivar: 'Reactivar', fim_suspensao: 'Fim da suspensão' };
ADM.estadoPill = function (x) {
  var s = x.conta || x.estado, cls = { pendente: 'y', aprovado: 'ok', activo: 'ok', rejeitado: 'red', suspenso: 'red', bloqueado: 'red', banido: 'red', apagado: 'red' }[s] || '';
  var nome = { banido: 'banido', apagado: 'apagado', bloqueado: 'bloqueado' }[s] || s;
  return '<span class="pill ' + cls + '">' + esc(nome) + (x.suspenso_ate && s === 'suspenso' ? ' até ' + esc(dt(x.suspenso_ate)) : '') + '</span>';
};
ADM.estrelas = function (m, n) { return n ? '★ ' + Number(m).toFixed(1).replace('.', ',') + ' <span class="muted">(' + n + ')</span>' : '<span class="muted">sem avaliações</span>'; };

ADM.lista = function (body, tipo) {
  var f = ADM.f[tipo], isP = tipo === 'parceiro', more = 0, PAGE = 60, itens = [];
  var chip = function (attr, val, lbl, on) { return '<button class="chip ' + (on ? 'on' : '') + '" ' + attr + '="' + esc(val) + '">' + lbl + '</button>'; };
  body.innerHTML = '<input id="aq" type="search" placeholder="' + (isP ? 'Procurar nome, telefone ou matrícula' : 'Procurar nome ou telefone') + '" value="' + esc(f.q) + '">' +
    '<div class="chips adm-f" id="aSt" style="margin-top:8px"></div>' +
    '<div class="chips adm-f" id="aFx" style="margin-top:6px">' +
      (isP ? chip('data-cat', '', 'Todas', !f.categoria) + ['mova_car', 'mova_moto', 'mova_txopela'].map(function (c) { return chip('data-cat', c, esc((CAT[c] || {}).nome || c), f.categoria === c); }).join('') +
             chip('data-tg', 'online', '🟢 Online agora', f.online) + chip('data-tg', 'docs', '📄 Documentos a expirar', f.docs) : '') +
      chip('data-tg', 'rever', '⚠️ Rever', f.rever) + '</div>' +
    '<div class="row" style="margin-top:8px;align-items:center"><span class="small muted" style="flex:0 0 auto">Ordenar</span><select id="aOrd" style="padding:9px 12px">' +
      ADM.ORDENS.map(function (o, i) { return '<option value="' + i + '"' + (f.ordem === o[0] && (f.dir || (o[0] === 'nome' ? 'asc' : 'desc')) === o[1] ? ' selected' : '') + '>' + o[2] + '</option>'; }).join('') + '</select></div>' +
    '<div id="al" style="margin-top:10px"><div class="center" style="padding:20px"><div class="spinner dk"></div></div></div>';
  var row = function (x, i) {
    var sub = [esc(x.telefone || '')];
    if (isP) { sub.push(esc((CAT[x.categoria] || {}).nome || x.categoria_nome || '—')); if (x.matricula) sub.push('<span class="plate">' + esc(x.matricula) + '</span>'); }
    else sub.push('desde ' + esc(dt(x.criado)));
    var linha = [ADM.estrelas(x.avaliacao, x.avaliacoes), x.viagens + ' viagem(ns)' + (isP ? '' : ' (' + (x.concluidas || 0) + ' concluída(s))')];
    if (x.reclamacoes) linha.push('<span style="color:var(--red-ink)">' + x.reclamacoes + ' reclamação(ões)' + (x.graves ? ', ' + x.graves + ' grave(s)' : '') + '</span>');
    if (!isP && x.sos) linha.push('<span style="color:var(--red-ink)">' + x.sos + ' SOS</span>');
    if (isP && x.docs_a_expirar) linha.push('<span style="color:var(--warn-ink)">📄 ' + x.docs_a_expirar + ' a expirar</span>');
    if (!isP && x.selfie) linha.push('📸 ' + esc(dt(x.selfie.em)));
    return '<button class="card adm-row adm-item" data-i="' + i + '" style="display:block;width:100%;text-align:left">' +
      '<div class="row"><div class="grow" style="min-width:0"><b>' + (isP && x.online ? '🟢 ' : '') + esc(x.nome || '—') + '</b><div class="small muted">' + sub.join(' · ') + '</div></div>' +
      '<span style="flex:0 0 auto;display:flex;flex-direction:column;align-items:flex-end;gap:4px">' + ADM.estadoPill(x) + (x.rever ? '<span class="pill y">⚠️ Rever</span>' : '') + '</span></div>' +
      '<div class="small" style="margin-top:6px">' + linha.join(' · ') + '</div></button>';
  };
  var draw = function (append) {
    var args = { estado: f.estado, categoria: f.categoria, online: f.online, docs: f.docs, rever: f.rever, q: f.q, ordem: f.ordem, dir: f.dir, limite: PAGE, offset: append ? more : 0 };
    ADM.rpc(isP ? 'app_admin_parceiros_v2' : 'app_admin_passageiros_v2', { p_filtros: args }).then(function (r) {
      if (!$('#al')) return;
      var c = r.contagens || {}, ce = c.estado || {};
      var cnt = function (k) { if (!k) return c.todos; if (k === 'banido' || k === 'apagado') return ce[k] || 0; return ce[k] || 0; };
      $('#aSt').innerHTML = ADM.ESTADOS[tipo].map(function (s) { return chip('data-s', s[0], esc(s[1]) + ' <small>' + (cnt(s[0]) || 0) + '</small>', f.estado === s[0]); }).join('');
      $$('#aSt .chip').forEach(function (b) { b.onclick = function () { f.estado = b.dataset.s; draw(); }; });
      var tg = { online: c.online, docs: c.docs, rever: c.rever };
      $$('#aFx [data-tg]').forEach(function (b) { var n = tg[b.dataset.tg]; var base = b.textContent.replace(/\s*\d+$/, ''); b.innerHTML = esc(base) + (n != null ? ' <small>' + n + '</small>' : ''); });
      itens = append ? itens.concat(r.itens) : r.itens; more = itens.length;
      $('#al').innerHTML = '<p class="tiny muted">' + r.total + (isP ? ' parceiro(s)' : ' passageiro(s)') + (r.total > itens.length ? ' · a mostrar ' + itens.length : '') + '</p>' +
        (itens.length ? itens.map(row).join('') : '<div class="card"><p class="muted">Nada encontrado com estes filtros.</p></div>') +
        (r.total > itens.length ? '<button class="btn ghost" id="aMore">Mostrar mais</button>' : '');
      $$('#al .adm-item').forEach(function (b) { b.onclick = function () { var x = itens[+b.dataset.i]; go('adminPessoa', { tipo: tipo, id: x.id }); }; });
      if ($('#aMore')) $('#aMore').onclick = function () { busy(this, true); draw(true); };
    }).catch(function (e) { if ($('#al')) $('#al').innerHTML = '<div class="card"><p class="muted">' + esc(errMsg(e)) + '</p></div>'; });
  };
  var tm; $('#aq').oninput = function () { f.q = this.value.trim(); clearTimeout(tm); tm = setTimeout(draw, 350); };
  $$('#aFx [data-cat]').forEach(function (b) { b.onclick = function () { f.categoria = b.dataset.cat; $$('#aFx [data-cat]').forEach(function (y) { y.classList.toggle('on', y === b); }); draw(); }; });
  $$('#aFx [data-tg]').forEach(function (b) { b.onclick = function () { f[b.dataset.tg] = !f[b.dataset.tg]; b.classList.toggle('on', f[b.dataset.tg]); draw(); }; });
  $('#aOrd').onchange = function () { var o = ADM.ORDENS[+this.value]; f.ordem = o[0]; f.dir = o[1]; draw(); };
  draw();
};

ADM.registo = function (body) {
  ADM.rpc('app_admin_decisoes', { p_limite: 200 }).then(function (l) {
    body.innerHTML = '<p class="tiny muted">Todas as decisões sobre contas (quem, quando, porquê). Não se podem apagar.</p>' + (l.length ? l.map(function (k) {
      return '<div class="card adm-row"><div class="row"><div class="grow"><b>' + esc(ADM.ACCOES[k.accao] || k.accao) + ' · ' + esc(k.pessoa || '—') + '</b><div class="small muted">' + esc(k.papel) + ' · ' + esc(dt(k.em)) + ' · por ' + esc(k.por) + '</div></div>' +
        '<span class="pill" style="flex:0 0 auto">' + esc(k.antes || '') + ' → ' + esc(k.depois || '') + '</span></div>' +
        (k.ate ? '<div class="small">Até ' + esc(dt(k.ate)) + '</div>' : '') + '<div class="small" style="margin-top:4px">«' + esc(k.motivo) + '»</div></div>';
    }).join('') : '<div class="card"><p class="muted">Ainda nenhuma decisão.</p></div>');
  }).catch(function (e) { body.innerHTML = '<div class="card"><p class="muted">' + esc(errMsg(e)) + '</p></div>'; });
};

SCREENS.adminPessoa = function (o) {
  o = o || ADM.pessoa || {}; ADM.pessoa = o;
  if (!ADM.token) return go('admin');
  var voltar = function () { ADM.tab = o.tipo === 'parceiro' ? 'parceiros' : 'passageiros'; go('admin'); };
  var pg = page(o.tipo === 'parceiro' ? 'Parceiro' : 'Passageiro', voltar, '<div class="center" style="padding:40px"><div class="spinner dk"></div></div>');
  ADM.rpc('app_admin_pessoa', { p_tipo: o.tipo, p_id: o.id, p_ver_ocultos: !!o.ocultos }).then(function (x) {
    if (S.screen !== 'adminPessoa') return;
    var isP = o.tipo === 'parceiro', ban = x.conta === 'banido' || x.conta === 'apagado';
    var sec = function (t, n, html, open) { return '<details class="card adm-row"' + (open ? ' open' : '') + '><summary><b>' + t + '</b> <span class="muted">(' + n + ')</span></summary><div style="margin-top:8px">' + (n ? html : '<p class="small muted">Nada.</p>') + '</div></details>'; };
    var star = function (n) { return '<span style="color:var(--warn-ink)" aria-label="' + n + ' de 5">' + '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(n) + '</span>'; };
    var restr = (x.restricoes || []).map(function (r) { return '<div class="pill red" style="white-space:normal;margin:4px 0">' + esc(r.estado) + (r.papel !== 'conta' ? ' (' + esc(r.papel) + ')' : '') + (r.ate ? ' até ' + esc(dt(r.ate)) : '') + ' — ' + esc(r.motivo) + '</div>'; }).join('');
    var h = '<div class="card"><div class="row"><div class="grow" style="min-width:0"><h2 style="margin:0">' + esc(x.nome || '—') + '</h2><div class="small muted">' + esc(x.telefone || '') +
        (isP ? ' · ' + esc((CAT[x.categoria] || {}).nome || x.categoria_nome || '') + (x.matricula ? ' · <span class="plate">' + esc(x.matricula) + '</span>' : '') : '') + '</div>' +
        '<div class="small muted">Registo ' + esc(dt(x.criado)) + (x.ultima_posicao ? ' · GPS ' + esc(dt(x.ultima_posicao)) : '') + '</div></div>' +
        '<span style="flex:0 0 auto;display:flex;flex-direction:column;align-items:flex-end;gap:4px">' + ADM.estadoPill(x) + (x.rever ? '<span class="pill y">⚠️ Rever</span>' : '') + '</span></div>' + restr +
      '<div class="earn adm-k" style="margin-top:10px"><div><b>' + (x.avaliacoes ? Number(x.avaliacao).toFixed(1).replace('.', ',') : '—') + '</b><span>' + x.avaliacoes + ' avaliação(ões)</span></div><div><b>' + x.viagens + '</b><span>viagens' + (isP ? ' concluídas' : '') + '</span></div><div><b>' + (x.reclamacoes || 0) + '</b><span>reclamações (' + (x.graves || 0) + ' graves)</span></div></div>' +
      (x.rever ? '<p class="small" style="color:var(--warn-ink)">⚠️ Para rever: ' + (x.avaliacoes >= 5 && x.avaliacao < 3.5 ? 'avaliação abaixo de 3,5' : '') + (x.graves >= 2 ? (x.avaliacoes >= 5 && x.avaliacao < 3.5 ? ' e ' : '') + x.graves + ' reclamações graves' : '') + '. «Manter» tira o aviso até haver novas avaliações ou reclamações.</p>' : '') +
      (x.telefone && x.conta !== 'apagado' ? '<button class="btn ghost sm" id="pTel">📞 Ligar</button>' : '') +
      (x.conta === 'apagado' && !x.dados_ocultos ? '<button class="btn ghost sm" id="pOcul" style="margin-top:6px">Ver dados escondidos (fica registado)</button>' : '') +
      (x.dados_ocultos ? '<div class="pill warn" style="margin-top:8px">Dados escondidos: ' + esc(x.dados_ocultos.full_name || '') + ' · ' + esc(x.dados_ocultos.phone || '') + (x.dados_ocultos.national_id_number ? ' · BI ' + esc(x.dados_ocultos.national_id_number) : '') + '</div>' : '') +
      (x.tambem_parceiro || x.tambem_passageiro ? '<button class="btn line sm" id="pOutro" style="margin-top:6px">Também é ' + (x.tambem_parceiro ? 'parceiro' : 'passageiro') + ' → ver</button>' : '') +
      '</div>';
    // decisões
    var acts = [];
    if (isP && ['pendente', 'suspenso', 'bloqueado'].indexOf(x.estado) >= 0 && !ban && !(x.restricoes || []).length) acts.push(['aprovar', '✅ Aprovar', 'ok']);
    if (isP && x.estado === 'pendente' && !ban) acts.push(['rejeitar', '✖ Rejeitar', 'line']);
    acts.push(['manter', '👍 Manter', 'ghost']);
    if (!ban && !(x.restricoes || []).length && (!isP || x.estado === 'aprovado')) acts.push(['suspender', '⏸ Suspender', 'line']);
    if (x.conta !== 'banido' && x.conta !== 'apagado') acts.push(['banir', '⛔ Banir', 'line']);
    if (x.conta !== 'apagado') acts.push(['apagar', '🗑 Apagar', 'line']);
    if ((x.restricoes || []).length || (!isP && x.estado !== 'activo') || (isP && (x.estado === 'suspenso' || x.estado === 'bloqueado'))) acts.push(['reactivar', '↩️ Reactivar', 'ok']);
    h += '<div class="card"><h3 style="margin-top:0">Decisão</h3><div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">' + acts.map(function (a) { return '<button class="btn sm ' + a[2] + '" data-dec="' + a[0] + '">' + a[1] + '</button>'; }).join('') + '</div>' +
      '<p class="tiny muted" style="margin-bottom:0">Apagar esconde o nome e os dados pessoais e bloqueia a conta; viagens, pagamentos, reclamações e avaliações ficam guardados por segurança e por lei. Tudo se pode reactivar.</p></div>';
    if (isP) h += sec('Documentos', (x.docs || []).length, (x.docs || []).map(function (d, j) {
      var s = DOC_STATUS[d.estado] || [d.estado, ''];
      return '<div class="doc"><div class="nm">' + esc(DOC_LABEL[d.tipo] || d.tipo) + (d.validade ? '<small>Válido até ' + esc(d.validade) + '</small>' : '') + '</div><span class="pill ' + s[1] + '">' + s[0] + '</span><button class="btn ghost sm" style="width:auto;flex:0 0 auto;margin-left:6px" data-doc="' + j + '">Ver</button></div>';
    }).join(''), x.estado === 'pendente');
    var av = x.avaliacoes_recebidas || [];
    h += sec('Avaliações recebidas ' + (isP ? '(de passageiros)' : '(de parceiros)'), av.length, av.map(function (r) {
      return '<div class="kv" style="align-items:flex-start"><span>' + star(r.nota) + '<br><small class="muted">' + esc(dt(r.em)) + (r.viagem ? ' · #' + esc(r.viagem) : '') + '</small></span><span>' + (r.comentario ? '«' + esc(r.comentario) + '»' : '<span class="muted">sem comentário</span>') + '<br><small class="muted">' + esc(r.por || '') + (r.oculta ? ' · escondida' : '') + '</small></span></div>';
    }).join(''), true);
    var ad = x.avaliacoes_dadas || [];
    h += sec('Avaliações que deu', ad.length, ad.map(function (r) { return '<div class="kv" style="align-items:flex-start"><span>' + star(r.nota) + '<br><small class="muted">' + esc(dt(r.em)) + '</small></span><span>' + (r.comentario ? '«' + esc(r.comentario) + '»' : '<span class="muted">sem comentário</span>') + '<br><small class="muted">a ' + esc(r.a || '') + '</small></span></div>'; }).join(''));
    var rc = x.reclamacoes_contra || [];
    h += sec('Reclamações contra', rc.length, rc.map(function (c) {
      return '<div style="padding:8px 0;border-bottom:1px solid var(--line)"><div class="row"><b class="grow">#' + esc(c.numero) + ' · ' + esc(String(c.categoria).replace(/_/g, ' ')) + '</b>' + (c.grave ? '<span class="pill red" style="flex:0 0 auto">grave</span>' : '') + '<span class="pill" style="flex:0 0 auto">' + esc(c.estado) + '</span></div>' +
        '<div class="small">' + esc(c.descricao || '') + '</div><div class="tiny muted">' + esc(dt(c.em)) + (c.viagem ? ' · viagem #' + esc(c.viagem) : '') + (c.por ? ' · por ' + esc(c.por) : '') + (c.resolucao ? ' · resolução: ' + esc(c.resolucao) : '') + '</div></div>';
    }).join(''), rc.length > 0);
    var rf = x.reclamacoes_feitas || [];
    h += sec('Reclamações que fez', rf.length, rf.map(function (c) { return '<div class="small" style="padding:6px 0">#' + esc(c.numero) + ' · ' + esc(String(c.categoria).replace(/_/g, ' ')) + ' · ' + esc(c.estado) + ' — ' + esc(c.descricao || '') + ' <span class="muted">' + esc(dt(c.em)) + '</span></div>'; }).join(''));
    var so = x.sos || [];
    h += sec('SOS nas viagens', so.length, so.map(function (s) { return '<div class="small" style="padding:6px 0">🆘 ' + esc(dt(s.em)) + ' · viagem #' + esc(s.viagem) + ' · accionado pelo ' + esc(s.por) + ' · ' + esc(s.estado) + (s.mensagem ? ' — ' + esc(s.mensagem) : '') + '</div>'; }).join(''), so.length > 0);
    var vg = x.viagens_lista || [];
    h += sec('Viagens (últimas 50)', vg.length, vg.map(function (t) {
      return '<div style="padding:7px 0;border-bottom:1px solid var(--line)"><div class="row"><b class="grow">#' + esc(t.numero) + ' · ' + mzn(t.preco) + '</b>' + ADM.pill(t.estado) + '</div><div class="small muted">' + esc(dt(t.pedida)) + ' · ' + esc(t.partida || '') + ' → ' + esc(t.destino || '') + (t.outro ? ' · ' + (isP ? 'passageiro ' : 'parceiro ') + esc(t.outro) : '') + '</div></div>';
    }).join(''));
    if (!isP) h += sec('Selfies de segurança', (x.selfies || []).length, (x.selfies || []).map(function (s, j) { return '<button class="btn ghost sm" data-sf="' + j + '" style="margin:4px 0">📸 ' + esc(dt(s.em)) + '</button>'; }).join(''));
    var dc = (x.decisoes || []).concat((x.decisoes_estado || []).map(function (d) { return { accao: 'estado', antes: d.de, depois: d.para, motivo: d.motivo, em: d.em, por: '' }; }));
    dc.sort(function (a, b) { return (parseTs(b.em) || 0) - (parseTs(a.em) || 0); });
    h += sec('Histórico de decisões', dc.length, dc.map(function (k) { return '<div class="small" style="padding:6px 0;border-bottom:1px solid var(--line)"><b>' + esc(ADM.ACCOES[k.accao] || (k.accao === 'estado' ? 'Estado' : k.accao)) + '</b> ' + esc(k.antes || '') + ' → ' + esc(k.depois || '') + (k.ate ? ' até ' + esc(dt(k.ate)) : '') + ' · ' + esc(dt(k.em)) + (k.por ? ' · ' + esc(k.por) : '') + '<br>«' + esc(k.motivo || '') + '»</div>'; }).join(''));
    pg.innerHTML = h;
    if ($('#pTel')) $('#pTel').onclick = function () { openExternal('tel:' + x.telefone); };
    if ($('#pOcul')) $('#pOcul').onclick = function () { o.ocultos = true; go('adminPessoa', o); };
    if ($('#pOutro')) $('#pOutro').onclick = function () { go('adminPessoa', { tipo: x.tambem_parceiro ? 'parceiro' : 'passageiro', id: x.outro_id }); };
    $$('[data-doc]').forEach(function (b) { b.onclick = function () { ADM.view('documentos-parceiros', x.docs[+b.dataset.doc].path); }; });
    $$('[data-sf]').forEach(function (b) { b.onclick = function () { ADM.view('selfies-passageiros', x.selfies[+b.dataset.sf].path); }; });
    $$('[data-dec]').forEach(function (b) { b.onclick = function () { ADM.decidir(o, x, b.dataset.dec); }; });
  }).catch(function (e) { pg.innerHTML = '<div class="card"><p class="muted">' + esc(errMsg(e)) + '</p></div>'; });
};

ADM.decidir = function (o, x, ac) {
  var lbl = { aprovar: 'Aprovar', rejeitar: 'Rejeitar', manter: 'Manter', suspender: 'Suspender', banir: 'Banir', apagar: 'Apagar', reactivar: 'Reactivar' }[ac];
  var expl = {
    aprovar: 'Aprovar também aprova o veículo e os documentos pendentes.',
    rejeitar: 'O registo fica rejeitado.',
    manter: 'Fica registado que a conta foi revista e se mantém. Tira o aviso «Rever» até haver novas avaliações ou reclamações.',
    suspender: o.tipo === 'parceiro' ? 'Não pode ficar online nem receber pedidos até à data. Depois volta sozinho a aprovado.' : 'Não pode pedir viagens até à data. Depois volta sozinho a activo.',
    banir: 'Conta bloqueada sem prazo: não consegue entrar, nem pedir nem receber viagens. Os dados ficam visíveis para a administração.',
    apagar: 'Apagamento lógico: conta bloqueada (não entra, não pede nem recebe viagens) e nome/contactos/dados pessoais escondidos. Viagens, pagamentos, reclamações e avaliações ficam guardados por segurança e por lei. Pode reactivar.',
    reactivar: 'Tira as restrições e repõe a conta (e os dados escondidos, se foi apagada).'
  }[ac];
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  var local = function (d) { var m = new Date(d.getTime() + 2 * 3600e3); return m.getUTCFullYear() + '-' + pad(m.getUTCMonth() + 1) + '-' + pad(m.getUTCDate()) + 'T' + pad(m.getUTCHours()) + ':' + pad(m.getUTCMinutes()); };
  modal('<h2>' + lbl + ' ' + esc(x.nome || '') + '?</h2><p class="small muted">' + expl + '</p>' +
    (ac === 'suspender' ? '<label>Até quando (hora de Moçambique)</label><div class="chips" id="mDur" style="margin-bottom:8px">' + [[1, '1 dia'], [3, '3 dias'], [7, '7 dias'], [30, '30 dias']].map(function (d) { return '<button class="chip" data-d="' + d[0] + '">' + d[1] + '</button>'; }).join('') + '</div><input id="mAte" type="datetime-local" value="' + local(new Date(Date.now() + 3 * 864e5)) + '">' : '') +
    '<label>Motivo (obrigatório, mín. 10 caracteres)</label><textarea id="mMot" rows="3"></textarea>' +
    (ac === 'apagar' || ac === 'banir' ? '<label class="check"><input type="checkbox" id="mCk"> Confirmo ' + (ac === 'apagar' ? 'que quero apagar esta conta' : 'que quero banir esta conta') + '</label>' : '') +
    '<div style="height:12px"></div><div class="row"><button class="btn ghost" id="mNo">Voltar</button><button class="btn" id="mOk">' + lbl + '</button></div>', function (m) {
    $('#mNo', m).onclick = closeModal;
    $$('#mDur .chip', m).forEach(function (b) { b.onclick = function () { $('#mAte', m).value = local(new Date(Date.now() + (+b.dataset.d) * 864e5)); $$('#mDur .chip', m).forEach(function (y) { y.classList.toggle('on', y === b); }); }; });
    $('#mOk', m).onclick = function () {
      var mot = $('#mMot', m).value.trim(); if (mot.length < 10) return toast('Escreva o motivo (pelo menos 10 caracteres).', true);
      if ($('#mCk', m) && !$('#mCk', m).checked) return toast('Marque a confirmação.', true);
      var ate = null;
      if (ac === 'suspender') { var v = $('#mAte', m).value; if (!v) return toast('Indique até quando.', true); ate = v + ':00+02:00'; if (new Date(ate).getTime() < Date.now() + 15 * 60e3) return toast('A data tem de ser no futuro.', true); }
      var bb = this; busy(bb, true);
      var p = (ac === 'aprovar' || ac === 'rejeitar')
        ? ADM.rpc('app_admin_parceiro_decidir', { p_driver_id: o.id, p_accao: ac, p_motivo: mot }).then(function (r) { return 'Feito: ' + r.de + ' → ' + r.para; })
        : ADM.rpc('app_admin_conta_decidir', { p_tipo: o.tipo, p_id: o.id, p_accao: ac, p_motivo: mot, p_ate: ate }).then(function (r) { return 'Feito: ' + (ADM.ACCOES[ac] || ac) + ' (' + r.antes + ' → ' + r.depois + ')' + (r.nota ? ' · ' + r.nota : ''); });
      p.then(function (msg) { closeModal(); toast(msg); o.ocultos = false; go('adminPessoa', o); }).catch(function (e) { busy(bb, false); toast(errMsg(e), true); });
    };
  });
};

/* aviso à própria pessoa: conta suspensa / bloqueada (a app pergunta ao abrir e ao voltar ao primeiro plano) */
var CONTA = {
  t: 0,
  check: function () {
    if (!API.session || Date.now() - CONTA.t < 60000) return;
    CONTA.t = Date.now();
    API.rpcOpt('app_conta_estado', {}, null).then(function (r) {
      S.contaEstado = r && r.estado ? r : null;
      if (!S.contaEstado) { var b0 = $('#contaAviso'); if (b0) b0.remove(); return; }
      if (r.estado === 'banido' || r.estado === 'apagado') {
        DRV.stop(); API.saveSession(null);
        page('', null, '<div class="card" style="margin-top:30px"><h2>Conta bloqueada</h2><p class="muted">Esta conta foi bloqueada pela MOVAYAKO e já não pode ser usada.</p><p class="small muted">Se acha que é um engano, contacte a MOVAYAKO.</p><button class="btn ghost" id="cbOk">Voltar ao início</button></div>');
        $('#cbOk').onclick = function () { go('escolha'); };
        return;
      }
      var txt = '⏸ Conta ' + (r.papel === 'parceiro' ? 'de parceiro' : 'de passageiro') + ' suspensa até ' + dt(r.ate) + (r.papel === 'parceiro' ? ': não pode ficar online.' : ': não pode pedir viagens.');
      var b = $('#contaAviso'); if (!b) { b = document.createElement('div'); b.id = 'contaAviso'; b.className = 'pill warn'; b.style.cssText = 'position:fixed;left:12px;right:12px;top:calc(env(safe-area-inset-top) + 8px);z-index:60;padding:10px 14px;font-size:13.5px;text-align:center;box-shadow:0 6px 20px rgba(0,0,0,.18)'; document.body.appendChild(b); b.onclick = function () { b.remove(); }; }
      b.textContent = txt;
    }).catch(function () {});
  }
};

/* ================= MOVAYAKO 1.1.1 — TOQUE ALTO DE PEDIDOS (parceiros) =================
 * APK Android: enquanto o parceiro está ONLINE corre um serviço nativo (notificação «MOVAYAKO online — à espera de pedidos»)
 *   que consulta os pedidos de 4 em 4 s com a sessão do parceiro e, num pedido novo, toca ALTO no canal de alarme, vibra e mostra
 *   o ecrã de pedido por cima do bloqueio (Aceitar / Recusar). A app web só passa a sessão e o estado online ao serviço.
 * Web / PWA (fallback): toque em loop + vibração com a app aberta; notificação do sistema quando a app está noutro separador.
 * Ecrã «Toque de pedidos»: permissões, bateria, arranque automático, Testar toque. */
var RING = {
  native: !!(NATIVE && NATIVE.ringOffer && NATIVE.driverOnline),
  svcOn: false, cur: null, audio: null, osc: null, vibT: null, endT: null, pendingAct: null, primed: false,
  status: function () { if (!RING.native || !NATIVE.ringStatus) return null; try { return JSON.parse(NATIVE.ringStatus() || 'null'); } catch (e) { return null; } },
  // depois de cada consulta do parceiro: liga/desliga o serviço nativo conforme está online
  sync: function (r) {
    var on = !!(r && r.is_online);
    if (RING.native) {
      if (on && !RING.svcOn && API.session) {
        try { NATIVE.driverOnline(true, JSON.stringify(API.session), CFG.supabaseUrl, CFG.supabaseAnonKey); RING.svcOn = true; RING.setupPrompt(); } catch (e) {}
      } else if (!on && RING.svcOn) RING.offline();
    }
    if (RING.pendingAct) { var a = RING.pendingAct; RING.pendingAct = null; RING.act(a); } else RING.take();
  },
  offline: function () { if (RING.native) { try { NATIVE.driverOnline(false, '', '', ''); } catch (e) {} } RING.svcOn = false; RING.stop(); },
  start: function (of) {
    RING.cur = of.offer_id;
    if (RING.native) { try { NATIVE.ringOffer(JSON.stringify(of)); return; } catch (e) {} }
    RING.web(of);
  },
  stop: function () {
    if (!RING.cur) return;
    var id = RING.cur; RING.cur = null;
    if (RING.native) { try { NATIVE.ringStop(id); } catch (e) {} }
    RING.webStop();
  },
  /* ---------- toque na web ---------- */
  prime: function () {   // o navegador só deixa tocar som depois de um toque no ecrã: prepara o áudio no primeiro toque
    if (RING.primed || RING.native) return; RING.primed = true;
    try { var C = window.AudioContext || window.webkitAudioContext; if (C) { S.ac = S.ac || new C(); if (S.ac.state === 'suspended') S.ac.resume(); } } catch (e) {}
    try { var a = RING.audio || (RING.audio = new Audio('toque/pedido.wav')); a.loop = true; a.muted = true; var p = a.play(); if (p && p.then) p.then(function () { a.pause(); a.muted = false; a.currentTime = 0; }).catch(function () { a.muted = false; }); } catch (e) {}
  },
  web: function (of, msMax) {
    RING.webStop();
    var left = of && of.seconds_left != null ? of.seconds_left * 1000 : 30000, ms = Math.max(3000, Math.min(msMax || 30000, left));
    var played = false;
    try {
      var a = RING.audio || (RING.audio = new Audio('toque/pedido.wav'));
      a.loop = true; a.volume = 1; a.muted = false; a.currentTime = 0;
      var p = a.play(); played = true; if (p && p.catch) p.catch(function () { RING.oscStart(); });
    } catch (e) {}
    if (!played) RING.oscStart();
    var vib = function () { try { if (navigator.vibrate) navigator.vibrate([900, 350, 900, 350, 1400]); } catch (e) {} };
    vib(); RING.vibT = setInterval(vib, 3900);
    if (document.hidden) RING.webNotify(of);
    RING.endT = setTimeout(RING.webStop, ms);
  },
  oscStart: function () {   // sem ficheiro de som: dois tons alternados, gerados
    try {
      var C = window.AudioContext || window.webkitAudioContext; if (!C) return;
      var c = S.ac || (S.ac = new C()); if (c.state === 'suspended') c.resume();
      var g = c.createGain(); g.gain.value = 0; g.connect(c.destination);
      var o = c.createOscillator(); o.type = 'square'; o.connect(g); o.start();
      var t0 = c.currentTime;
      for (var k = 0; k < 22; k++) {
        var b = t0 + k * 1.4;
        [[0, .45], [.6, 1.05]].forEach(function (s) { g.gain.setValueAtTime(.55, b + s[0]); g.gain.setValueAtTime(0, b + s[1]); });
        for (var j = 0; j < 34; j++) o.frequency.setValueAtTime(j % 2 ? 1320 : 960, b + j / 24);
      }
      RING.osc = { o: o, g: g };
    } catch (e) {}
  },
  webStop: function () {
    clearTimeout(RING.endT); clearInterval(RING.vibT); RING.vibT = null;
    try { if (RING.audio) { RING.audio.pause(); RING.audio.currentTime = 0; } } catch (e) {}
    try { if (RING.osc) { RING.osc.o.stop(); RING.osc.g.disconnect(); RING.osc = null; } } catch (e) {}
    try { if (navigator.vibrate) navigator.vibrate(0); } catch (e) {}
  },
  webNotify: function (of) {
    try {
      if (!('Notification' in window) || Notification.permission !== 'granted') return;
      var t = (of && of.trip) || {}, title = '🔔 Novo pedido' + (CAT[t.category_code] ? ' · ' + CAT[t.category_code].nome : '') + (t.total_estimated != null ? ' · ' + mzn(t.total_estimated) : '');
      var opt = { body: 'Recolha: ' + (t.origin_address || '—') + ' → ' + (t.destination_address || '—'), tag: 'pedido', renotify: true, requireInteraction: true, vibrate: [900, 350, 900, 350, 1400], icon: 'icons/icon-192.png' };
      if (navigator.serviceWorker && navigator.serviceWorker.ready) navigator.serviceWorker.ready.then(function (r) { r.showNotification(title, opt); }).catch(function () { new Notification(title, opt); });
      else new Notification(title, opt);
    } catch (e) {}
  },
  /* ---------- acções vindas do ecrã de pedido nativo (Aceitar / abrir) ---------- */
  take: function () {
    if (!RING.native || !NATIVE.takeAction) return;
    var s = ''; try { s = NATIVE.takeAction(); } catch (e) {}
    if (!s) return;
    var a = null; try { a = JSON.parse(s); } catch (e) {}
    if (a) RING.act(a);
  },
  act: function (a) {
    if (!S.profile || !S.profile.driver || S.role !== 'motorista' || S.screen === 'loading') { RING.pendingAct = a; return; }
    RING.cur = null; S.offerShown = null; var o = $('#offer'); if (o) o.remove();
    if (a.action === 'aceitar') {
      var r = String(a.result || '');
      if (r === 'aceite') toast('Viagem aceite! Vá buscar o passageiro.');
      else if (r === 'expirada') toast('O pedido expirou.', true);
      else if (/^erro/.test(r)) toast('Não foi possível aceitar: ' + r.replace(/^erro:?/, '').slice(0, 80), true);
      else toast('O pedido já não está disponível.', true);
    } else if (a.action === 'aceitar_enviado') toast('A aceitar o pedido…');
    if (S.screen !== 'parceiro') { S.tab = 'inicio'; go('parceiro'); }
    setTimeout(function () { DRV.poll(); }, a.action === 'aceitar_enviado' ? 1500 : 0);
  },
  /* sessão: a app passa-a ao serviço; o serviço pode renová-la com a app em segundo plano — a app adopta a mais recente */
  adopt: function () {
    if (!RING.native || !NATIVE.nativeSession || !API.session) return false;
    try {
      var n = JSON.parse(NATIVE.nativeSession() || 'null');
      if (n && n.access_token && (n.expires_at || 0) > (API.session.expires_at || 0) && n.user && API.session.user && n.user.id === API.session.user.id) {
        API.session = n; LS.set('session', n); return true;
      }
    } catch (e) {}
    return false;
  },
  setupPrompt: function () {   // ao ficar online: se faltar alguma permissão importante, convida a configurar (1 vez por dia)
    var st = RING.status(); if (!st) return;
    var falta = !st.notificacoes || !st.bateria_livre || st.ecra_inteiro === false;
    var hoje = new Date().toISOString().slice(0, 10);
    if (!falta || LS.get('toquePrompt', '') === hoje) return;
    LS.set('toquePrompt', hoje);
    setTimeout(function () {
      if ($('#offer') || $('#modal')) return;
      modal('<h2>🔔 Não perca pedidos</h2><p class="muted small">Para o telefone tocar alto mesmo com a app fechada ou o ecrã desligado, falta autorizar: ' +
        [!st.notificacoes ? 'notificações' : '', st.ecra_inteiro === false ? 'ecrã inteiro' : '', !st.bateria_livre ? 'bateria sem restrições' : ''].filter(Boolean).join(', ') + '.</p>' +
        '<div class="row"><button class="btn ghost" id="mNo">Depois</button><button class="btn" id="mOk">Configurar</button></div>', function (m) {
        $('#mNo', m).onclick = closeModal; $('#mOk', m).onclick = function () { closeModal(); S.prevScreen = S.screen; go('toque'); };
      });
    }, 1200);
  }
};
document.addEventListener('click', RING.prime, true);
document.addEventListener('touchend', RING.prime, true);

// a sessão (login, renovação, saída) vai também para o serviço nativo
(function () {
  var save = API.saveSession, refresh = API.refresh;
  API.saveSession = function (s) {
    save(s);
    if (RING.native && NATIVE.pushSession) { try { NATIVE.pushSession(API.session ? JSON.stringify(API.session) : ''); } catch (e) {} }
  };
  API.refresh = function () {
    if (RING.adopt() && API.session.expires_at - 60 > Date.now() / 1000) return Promise.resolve(API.session);
    return refresh.apply(API, arguments);
  };
  RING.adopt();
})();

window.__mvNativeOffer = function () { RING.take(); };
window.__mvPerm = function () { if (S.screen === 'toque') go('toque'); };

SCREENS.toque = function () {
  var back = function () { var p = S.prevScreen; S.prevScreen = null; if (p && p !== 'toque' && SCREENS[p]) go(p); else if (API.session && S.role) boot(); else go('escolha'); };
  var st = RING.status(), ok = function (b) { return b ? '<span class="pill ok" style="flex:0 0 auto">✓ Feito</span>' : '<span class="pill y" style="flex:0 0 auto">Falta</span>'; };
  var html = '<div class="card"><h2 style="margin-top:0">🔔 Toque de pedidos</h2><p class="small muted">Quando um passageiro lhe envia um pedido, o telefone toca <b>alto</b> (como um despertador), vibra e acende o ecrã com <b>Aceitar</b> / <b>Recusar</b> — mesmo com a app fechada, o ecrã desligado ou o telefone em silêncio. Toca até responder, o pedido expirar ou 30 segundos.</p>' +
    '<button class="btn ok" id="tTest" style="margin-top:6px">🔔 Testar toque</button></div>';
  if (st) {
    var mk = String(st.fabricante || '').toLowerCase();
    var row = function (id, titulo, txt, feito, botao) { return '<div class="kv tq"><span><b>' + titulo + '</b><br><small class="muted">' + txt + '</small></span>' + (feito === null ? '<i></i>' : ok(feito)) + '</div>' + (feito === true ? '' : '<button class="btn ghost sm" data-set="' + id + '" style="margin:6px 0 10px">' + botao + '</button>'); };
    html += '<div class="card"><h3 style="margin-top:0">Configurar este telefone (1 vez)</h3>' +
      row('notif', '1. Notificações', 'Sem isto o pedido não aparece com o telefone bloqueado.', !!st.notificacoes, 'Permitir notificações') +
      (st.canal_baixo ? row('canal', '1b. Notificação «Pedidos de viagem»', 'Está com importância baixa: ponha «Urgente» / «Mostrar no ecrã».', false, 'Abrir definições do canal') : '') +
      (st.sdk >= 34 ? row('ecra', '2. Ecrã inteiro', 'Deixa o pedido aparecer por cima do ecrã bloqueado.', !!st.ecra_inteiro, 'Permitir ecrã inteiro') : '') +
      row('bateria', (st.sdk >= 34 ? '3' : '2') + '. Bateria sem restrições', 'Sem isto o Android pode desligar a MOVAYAKO com o ecrã apagado.', !!st.bateria_livre, 'Desligar optimização da bateria') +
      row('localizacao', (st.sdk >= 34 ? '4' : '3') + '. Localização', 'Para receber pedidos perto de si com a app em segundo plano.', !!st.localizacao, 'Permitir localização') +
      (/xiaomi|redmi|poco|tecno|infinix|itel|transsion|oppo|realme|vivo|huawei|honor|samsung/.test(mk) ? row('arranque', 'Arranque automático (' + esc(st.fabricante) + ')',
        (/xiaomi|redmi|poco/.test(mk) ? 'Xiaomi: «Arranque automático» → ligar MOVAYAKO. Em Bateria → «Sem restrições». Nas apps recentes, prima a MOVAYAKO e toque no cadeado 🔒.' :
         /tecno|infinix|itel|transsion/.test(mk) ? 'Tecno/Infinix/itel: Phone Master → Gestão de arranque automático → ligar MOVAYAKO. Nas apps recentes, bloqueie a MOVAYAKO (cadeado 🔒).' :
         'Permita que a MOVAYAKO arranque e funcione em segundo plano. Nas apps recentes, bloqueie-a (cadeado 🔒) se o telefone tiver essa opção.'), null, 'Abrir definições de arranque') : '') +
      (st.nao_incomodar ? '<p class="pill warn" style="margin-top:8px">«Não incomodar» está ligado: confirme que deixa passar alarmes.</p>' : '') +
      '<p class="tiny muted">Volume: durante o toque a app põe o volume de ALARME no máximo e repõe-o no fim (agora ' + st.vol_alarme + '/' + st.vol_alarme_max + ').</p></div>' +
      '<div class="card"><div class="kv"><span>Serviço online</span><span>' + (st.servico ? '🟢 activo' + (st.ultima_consulta_s >= 0 ? ' · última consulta há ' + st.ultima_consulta_s + ' s' : '') : '⚪ desligado (liga quando fica ONLINE)') + '</span></div>' +
      '<p class="tiny muted" style="margin-bottom:0">Telefone: ' + esc(st.fabricante + ' ' + st.modelo) + ' · Android API ' + st.sdk + (st.erro ? ' · ' + esc(st.erro) : '') + '</p></div>';
  } else {
    var np = 'Notification' in window ? Notification.permission : 'indisponível';
    html += '<div class="card"><h3 style="margin-top:0">Nesta versão (web)</h3><p class="small muted">No navegador / iPhone o toque só funciona com a MOVAYAKO <b>aberta</b> e o ecrã ligado. Para tocar com a app fechada e o ecrã desligado, use a app Android (APK).</p>' +
      ('Notification' in window ? '<div class="kv"><span>Notificações do navegador</span><span>' + (np === 'granted' ? '<span class="pill ok">✓ Permitidas</span>' : '<span class="pill y">' + esc(np === 'denied' ? 'Bloqueadas' : 'Por permitir') + '</span>') + '</span></div>' + (np === 'default' ? '<button class="btn ghost sm" id="tNotif" style="margin-top:6px">Permitir notificações</button>' : '') : '') + '</div>';
  }
  page('Toque de pedidos', back, html);
  $('#tTest').onclick = function () {
    if (RING.native && NATIVE.ringTest) { try { NATIVE.ringTest(); toast('A tocar durante 12 s… Bloqueie o ecrã para ver o pedido por cima.'); return; } catch (e) {} }
    RING.prime(); RING.web({ offer_id: 'teste', seconds_left: 8 }, 8000); toast('A tocar durante 8 s…');
  };
  $$('[data-set]').forEach(function (b) { b.onclick = function () { if (b.dataset.set === 'notif' && NATIVE.requestNotif) NATIVE.requestNotif(); else NATIVE.openSetting(b.dataset.set); }; });
  if ($('#tNotif')) $('#tNotif').onclick = function () { try { Notification.requestPermission().then(function () { go('toque'); }); } catch (e) {} };
};

/* ================= 1.1.2: veículos no mapa com a cor real e a matrícula =================
 * Cada veículo registado é desenhado com o ícone da sua categoria (carro / moto / txopela), pintado na cor do campo
 * vehicles.colour, com contorno que o separa do mapa claro e escuro, e a MATRÍCULA numa etiqueta por cima.
 * Só o ícone roda com a direcção; a etiqueta fica sempre direita e legível.
 * Com muitos veículos juntos (zoom afastado) as etiquetas que se sobrepõem escondem-se; o veículo continua visível. */
var VEH = (function () {
  var fold = function (s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9# ]+/g, ' ').replace(/\s+/g, ' ').trim(); };
  // cores comuns (pt-MZ / pt-PT / pt-BR e inglês) → hex; masculino e feminino
  var BASE = [
    [/^(branc|white|alv)/, '#f7f7f5'], [/^(pret|negr|black)/, '#17191c'], [/^(prat|prateado|silver|metalizad)/, '#b9bfc6'],
    [/^(cinz|grey|gray|chumbo|grafite)/, '#7c838c'], [/^(vermelh|encarnad|red|escarlate)/, '#d4202c'], [/^(vinho|bordo|bordeaux|grena|maroon|burgund)/, '#7a1a2a'],
    [/^(azul|blue|navy|marinho)/, '#1f5fd1'], [/^(celeste|turquesa|ciano|cyan)/, '#2bb3d6'], [/^(verde|green|oliva)/, '#1f9a4e'],
    [/^(amarel|yellow)/, '#f5c400'], [/^(dourad|ouro|gold)/, '#c9a23a'], [/^(castanh|marrom|brown|chocolate|cafe)/, '#7a4a26'],
    [/^(bege|beige|creme|cream|champanhe|champagne|areia)/, '#d8c7a0'], [/^(laranj|orange|alaranjad)/, '#f07818'],
    [/^(rox|lilas|violeta|purple|lilac)/, '#6c3cc4'], [/^(rosa|pink|cor de rosa)/, '#e2558f']
  ];
  var DEF = { mova_car: '#E60023', mova_moto: '#2a2d33', mova_txopela: '#FFD400' };
  var shade = function (hex, k) {   // k<0 escurece, k>0 clareia
    var n = parseInt(hex.slice(1), 16), r = n >> 16 & 255, g = n >> 8 & 255, b = n & 255;
    var f = function (c) { return Math.round(k < 0 ? c * (1 + k) : c + (255 - c) * k); };
    return '#' + [f(r), f(g), f(b)].map(function (c) { return ('0' + Math.max(0, Math.min(255, c)).toString(16)).slice(-2); }).join('');
  };
  var lum = function (hex) { var n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255; };
  var hex = function (colour) {
    var s = fold(colour); if (!s) return null;
    var m = s.match(/#([0-9a-f]{6}|[0-9a-f]{3})\b/);
    if (m) { var h = m[1]; if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join(''); return '#' + h; }
    var words = s.split(' '), out = null;
    for (var i = 0; i < words.length && !out; i++) for (var j = 0; j < BASE.length; j++) if (BASE[j][0].test(words[i])) { out = BASE[j][1]; break; }
    if (!out) return null;
    if (/\b(escur[oa]|dark|fechad[oa])\b/.test(s)) out = shade(out, -0.35);
    else if (/\b(clar[oa]|light|bebe)\b/.test(s)) out = shade(out, 0.4);
    return out;
  };
  // pinta o ícone visto de cima. body = cor do veículo; contorno contrastante (escuro em cores claras, claro em cores escuras)
  var svg = function (cat, body) {
    var L = lum(body), dark = L < 0.35;
    var edge = dark ? '#eef1f5' : '#111318', glass = dark ? '#8fa0b5' : '#26303b', hi = shade(body, dark ? 0.25 : -0.12);
    if (cat === 'mova_moto') {
      return '<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="21" y="3.5" width="6" height="9" rx="3" fill="#222" stroke="' + edge + '" stroke-width="1"/><rect x="21" y="35.5" width="6" height="9" rx="3" fill="#222" stroke="' + edge + '" stroke-width="1"/>' +
        '<rect x="18.5" y="11.5" width="11" height="25" rx="5.5" fill="' + body + '" stroke="' + edge + '" stroke-width="1.8"/><rect x="13" y="12.5" width="22" height="3.2" rx="1.6" fill="#3a3f47" stroke="' + edge + '" stroke-width=".8"/>' +
        '<rect x="20.5" y="22" width="7" height="11" rx="3.5" fill="' + hi + '"/><circle cx="24" cy="27" r="4.6" fill="#FFD400" stroke="#111" stroke-width="1.3"/><circle cx="24" cy="8.5" r="1.4" fill="#fff"/>' +
        '<g class="mk-gl"><circle cx="22.6" cy="25.6" r="1.5" fill="#fff" opacity=".7"/><rect x="19.6" y="13" width="1.6" height="20" rx=".8" fill="#fff" opacity=".25"/><rect x="22" y="43.4" width="4" height="1.3" rx=".6" fill="#e0242f"/></g></svg>';
    }
    if (cat === 'mova_txopela') {
      return '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 4.5c-6.2 0-9.5 4.1-9.5 8.4v24.4c0 3.2 2.2 6.2 5.4 6.2h8.2c3.2 0 5.4-3 5.4-6.2V12.9c0-4.3-3.3-8.4-9.5-8.4z" fill="' + body + '" stroke="' + edge + '" stroke-width="1.9"/>' +
        '<rect x="18" y="16" width="12" height="16" rx="3" fill="' + glass + '"/><rect x="18.5" y="9" width="11" height="4" rx="2" fill="' + glass + '"/><circle cx="24" cy="6.8" r="1.4" fill="#fff"/>' +
        '<g class="mk-gl"><path d="M17 9.5c1.5-2.6 4-3.6 7-3.6" stroke="#fff" stroke-width="1.4" fill="none" opacity=".5"/><rect x="16.2" y="14" width="2" height="24" rx="1" fill="#fff" opacity=".2"/><rect x="20" y="41.6" width="8" height="1.4" rx=".7" fill="#e0242f"/></g></svg>';
    }
    return '<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="14.5" y="4.5" width="19" height="39" rx="8.5" fill="' + body + '" stroke="' + edge + '" stroke-width="1.9"/>' +
      '<rect x="17" y="13" width="14" height="8" rx="3" fill="' + glass + '"/><rect x="17" y="30" width="14" height="6" rx="3" fill="' + glass + '"/><rect x="18" y="22" width="12" height="7" rx="2" fill="' + hi + '"/>' +
      '<circle cx="18.5" cy="7.6" r="1.6" fill="#FFD400"/><circle cx="29.5" cy="7.6" r="1.6" fill="#FFD400"/>' +
      '<g class="mk-gl"><rect x="12" y="14.5" width="3" height="4" rx="1.2" fill="' + body + '" stroke="' + edge + '" stroke-width=".9"/><rect x="33" y="14.5" width="3" height="4" rx="1.2" fill="' + body + '" stroke="' + edge + '" stroke-width=".9"/>' +
      '<path d="M18.5 14.2l4-0.6-3.2 5.6z" fill="#fff" opacity=".45"/><rect x="16" y="5.5" width="3" height="36" rx="1.5" fill="#fff" opacity=".18"/><rect x="18" y="41.2" width="4" height="1.6" rx=".8" fill="#e0242f"/><rect x="26" y="41.2" width="4" height="1.6" rx=".8" fill="#e0242f"/></g></svg>';
  };
  var plateTxt = function (p) { return String(p || '').toUpperCase().replace(/\s+/g, ' ').trim().slice(0, 14); };
  var V = {
    hex: hex,
    fill: function (cat, colour) { return hex(colour) || DEF[cat] || DEF.mova_car; },
    // HTML do marcador. v = {c|cat, cor|colour, p|plate}; cls extra ('me' para o próprio / o atribuído)
    html: function (cat, colour, plate, cls, rank) {
      cat = DEF[cat] ? cat : 'mova_car';
      var f = V.fill(cat, colour), pl = plateTxt(plate);
      return '<div class="mk-v ' + (cls || '') + '" data-cat="' + cat + '" data-fill="' + f + '"' + (pl ? ' data-plate="' + esc(pl) + '"' : '') + (rank ? ' data-rank="' + rank + '"' : '') + '>' +
        (pl ? '<div class="mk-plate">' + esc(pl) + '</div>' : '') + '<div class="mk-rot">' + svg(cat, f) + '</div>' + (rank ? '<div class="mk-rank">' + rank + '</div>' : '') + '</div>';
    },
    // pequena amostra de cor para cartões
    swatch: function (cat, colour) { var f = V.fill(cat, colour); return '<i class="cor-amostra" style="background:' + f + '" aria-hidden="true"></i>'; },
    // esconder etiquetas sobrepostas / zoom muito afastado
    tLast: 0,
    declutter: function (force) {
      var now = Date.now(); if (!force && now - V.tLast < 250) return; V.tLast = now;
      var m = MAPV.m; if (!m) return;
      var z = m.getZoom ? m.getZoom() : 15, els = [];
      Object.keys(MAPV.markers).forEach(function (k) {
        var mk = MAPV.markers[k], el = mk && (mk.getElement ? mk.getElement() : mk._icon);
        var root = el && (el.classList && el.classList.contains('mk-v') ? el : el.querySelector && el.querySelector('.mk-v'));
        if (!root) return; var lab = root.querySelector('.mk-plate'); if (!lab) return;
        var r = root.querySelector('.mk-rot').getBoundingClientRect();
        els.push({ lab: lab, me: root.classList.contains('me'), x: r.left + r.width / 2, y: r.top, w: Math.max(54, lab.offsetWidth || 64) + 4, h: 20 });
      });
      els.sort(function (a, b) { return (b.me ? 1 : 0) - (a.me ? 1 : 0); });
      var shown = [];
      els.forEach(function (e) {
        var hide = !e.me && z < 12.5;
        if (!hide) hide = shown.some(function (s) { return Math.abs(s.x - e.x) < (s.w + e.w) / 2 && Math.abs(s.y - e.y) < s.h; });
        e.lab.classList.toggle('esc', hide);
        if (!hide) shown.push(e);
      });
    },
    hook: function () {   // liga a arrumação das etiquetas ao mapa actual (uma vez por mapa)
      var m = MAPV.m; if (!m || m.__vehHook) return; m.__vehHook = true;
      var f = function () { V.declutter(true); };
      m.on('zoomend', f); m.on('moveend', f); m.on('zoom', function () { V.declutter(); });
    }
  };
  return V;
})();

/* ================= 1.1.2: contactos na viagem (depois de o parceiro aceitar) =================
 * O servidor só devolve o telefone às duas pessoas da viagem, de «aceite» até 30 min depois de terminar/cancelar,
 * e regista cada revelação. Tocar em Ligar/WhatsApp também fica registado (app_viagem_contacto). */
var CONTACT = {
  ph: {},   // fotografias do parceiro (URL assinado) por viagem
  fmt: function (p) {
    var d = phoneDigits(p); if (!d) return '';
    if (/^258\d{9}$/.test(d)) return '+258 ' + d.slice(3, 5) + ' ' + d.slice(5, 8) + ' ' + d.slice(8);
    return '+' + d;
  },
  phoneBlock: function (phone, who) {
    if (!phone) return '<div class="ct-tel off" id="ctTel"><small>📵 O número de ' + who + ' aparece aqui só durante a viagem.</small></div>';
    return '<div class="ct-tel" id="ctTel"><span class="small muted">Telefone</span><b id="ctNum">' + esc(CONTACT.fmt(phone)) + '</b></div>' +
      '<div class="ct-btns"><button class="btn ct-call" id="ctCall" data-tel="' + esc(phone) + '">📞 Ligar</button><button class="btn ct-wa" id="ctWa" data-tel="' + esc(phone) + '">💬 WhatsApp</button></div>';
  },
  passengerCard: function (t) {
    var d = t.driver || {}, v = d.vehicle || {}, cat = t.category_code || v.category_code, ph = CONTACT.ph[t.id];
    var foto = ph && ph.url ? '<img class="avatar big" id="dPhoto" alt="Fotografia do parceiro" src="' + esc(ph.url) + '">' : (d.photo_url ? '<img class="avatar big" id="dPhoto" alt="Fotografia do parceiro" src="' + esc(d.photo_url) + '">' : '<div class="avatar big">' + esc(initials(d.name)) + '</div>');
    return '<div class="ct-card" id="ctCard"><div class="driver">' + foto + '<div class="grow"><b class="ct-name" id="ctName">' + esc(d.name || '') + '</b><div class="small muted">★ ' + (d.rating_avg ? Number(d.rating_avg).toFixed(1) : 'novo') + (d.rating_count ? ' (' + d.rating_count + ')' : '') + ' · Parceiro MOVAYAKO</div></div></div>' +
      '<div class="ct-veh" id="tVeh"><div class="ct-vic">' + VEH.html(cat, v.colour, '', '').replace('class="mk-v ', 'class="mk-v ct ') + '</div><div class="grow"><b>' + esc((CAT[cat] || {}).nome || t.category_name || '') + (v.make || v.model ? ' · ' + esc([v.make, v.model].filter(Boolean).join(' ')) : '') + '</b>' +
      '<div class="small veh-linha">' + VEH.swatch(cat, v.colour) + '<span>Cor: <b>' + esc(v.colour || '—') + '</b></span></div></div><span class="plate" id="tPlate">' + esc(v.plate || '—') + '</span></div>' +
      CONTACT.phoneBlock(d.phone, 'parceiro') + '</div>';
  },
  partnerCard: function (t) {
    var p = t.passenger || {};
    return '<div class="ct-card" id="ctCard" style="margin-top:12px"><div class="driver"><div class="avatar">' + esc(initials(p.name)) + '</div><div class="grow"><b class="ct-name" id="ctName">' + esc(p.name || '') + '</b><div class="small muted">★ ' + (p.rating_avg ? Number(p.rating_avg).toFixed(1) : 'novo') + ' · Passageiro</div></div></div>' +
      CONTACT.phoneBlock(p.phone, 'passageiro') + '</div>';
  },
  bind: function (t, papel) {
    var log = function (canal) { API.rpcOpt('app_viagem_contacto', { p_trip_id: t.id, p_canal: canal }, null).catch(function () {}); };
    if ($('#ctCall')) $('#ctCall').onclick = function () { var n = this.dataset.tel; openExternal('tel:' + n); log('ligar'); };
    if ($('#ctWa')) $('#ctWa').onclick = function () {
      var n = this.dataset.tel, txt = papel === 'passageiro' ? 'Olá, sou o seu passageiro MOVAYAKO (viagem #' + t.trip_number + ').' : 'Olá, sou o seu parceiro MOVAYAKO (viagem #' + t.trip_number + ').';
      openExternal('https://wa.me/' + phoneDigits(n) + '?text=' + encodeURIComponent(txt)); log('whatsapp');
    };
    // fotografia do parceiro (bucket privado; o servidor só deixa o passageiro desta viagem obter o URL)
    var d = t.driver || {};
    if (papel === 'passageiro' && d.photo_path) {
      var c = CONTACT.ph[t.id] || (CONTACT.ph[t.id] = {});
      if (!c.url && !c.busy && !(c.fail && Date.now() - c.fail < 60000)) {
        c.busy = true;
        API.sign('documentos-parceiros', d.photo_path, 1800).then(function (u) {
          c.url = u; c.busy = false;
          var a = $('#ctCard .avatar'); if (a) { var im = document.createElement('img'); im.className = 'avatar big'; im.id = 'dPhoto'; im.alt = 'Fotografia do parceiro'; im.src = u; a.replaceWith(im); }
        }).catch(function () { c.busy = false; c.fail = Date.now(); });
      }
    }
    if ($('#dPhoto')) $('#dPhoto').onclick = function () { modal('<img src="' + esc(this.src) + '" style="width:100%;border-radius:16px" alt="Fotografia do parceiro"><p class="center"><b>' + esc(d.name || '') + '</b></p>'); };
  }
};

/* ================= 1.1.3: cofre de segurança =================
 * Selfie do passageiro confidencial (o parceiro só vê «Passageiro verificado ✔»), selfies do parceiro (registo + diária),
 * área da polícia (pesquisa com n.º de processo e motivo, ficha de viagem, PDF), registo de acessos, portão de versão,
 * posição do parceiro ao vivo (~1 s, canal Realtime privado) e mensagens rápidas na viagem. */
var RCV = function (k, d) { var r = LS.get('rcfg', null); return r && r[k] != null && r[k] !== '' ? r[k] : d; };
var DIAS_SELFIE = 90;
function dday(x) { var d = parseTs(x); if (!d) return '—'; d = new Date(d); return d.toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: TZ }); }

/* ---------------- portão de versão ---------------- */
var VGATE = {
  url: function () { return RCV('actualizar_url', 'https://zanogey.github.io/movayako/'); },
  modal: function () {
    if ($('#vgModal')) return;
    modal('<div id="vgModal"></div><h2>Actualize o MOVAYAKO</h2><p class="small">Para pedir viagens precisa da versão nova (selfie de segurança e mapa ao vivo).</p><button class="btn" id="vgGo">Baixar a versão nova</button><button class="btn ghost" id="vgNo" style="margin-top:8px">Agora não</button>', function (m) {
      $('#vgGo', m).onclick = function () { openExternal(VGATE.url()); }; $('#vgNo', m).onclick = closeModal;
    });
  },
  ping: function () {
    if (!API.session || VGATE.done) return; VGATE.done = true;
    API.rpcOpt('app_cliente_versao', { p_versao: VERSION, p_plataforma: IS_APK ? 'android' : IS_IOS ? 'iphone' : 'web' }, null).then(function (r) { if (r && r.actualizar) { VGATE.block = true; go('actualizar'); } }).catch(function () { VGATE.done = false; });
  }
};
SCREENS.actualizar = function () {
  app().innerHTML = '<div class="page" style="display:grid;place-items:center;padding:28px"><div class="center">' + logoHtml() +
    '<h1 style="margin-top:22px">Actualize o MOVAYAKO</h1><p class="muted">Esta versão (' + esc(VERSION) + ') já não é suportada. A versão nova traz a selfie de segurança, o mapa ao vivo e as mensagens rápidas.</p>' +
    '<button class="btn" id="vgGo" style="margin-top:14px">Baixar a versão nova</button><p class="tiny muted" style="margin-top:12px">' + esc(VGATE.url()) + '</p></div></div>';
  $('#vgGo').onclick = function () { openExternal(VGATE.url()); };
};
(function () {
  var ap = RCFG.apply;
  RCFG.apply = function (c) { ap(c); if (c && c.versao_minima && vcmp(VERSION, c.versao_minima) < 0) { VGATE.block = true; if (S.screen !== 'actualizar') go('actualizar'); } };
  var go0 = go;   // com a versão bloqueada, qualquer navegação mostra «Actualize» (excepto as definições do servidor)
  go = function (s, o) { if (VGATE.block && s !== 'actualizar' && s !== 'definicoes') s = 'actualizar'; return go0(s, o); };
  var em = errMsg;
  errMsg = function (e) { var m = em(e); if (/Actualize o MOVAYAKO/i.test(m) || (e && e.body && e.body.hint === 'MV_ACTUALIZAR')) setTimeout(VGATE.modal, 0); return m; };
  setTimeout(VGATE.ping, 2500); setInterval(VGATE.ping, 60e3);
})();

/* ---------------- avisos de privacidade ---------------- */
var NOTICE = {
  conta: '🛡️ <b>Segurança:</b> depois de o parceiro aceitar, a app pede uma selfie ao vivo. É <b>confidencial</b> — o parceiro não a vê. Fica guardada com os dados da viagem e só o gestor da MOVAYAKO e a polícia (numa investigação, com número de processo, nos termos da lei de Moçambique) a podem abrir. É apagada ao fim de ' + DIAS_SELFIE + ' dias, salvo queixa, SOS ou investigação.',
  registo: '🛡️ <b>Segurança de todos:</b> no registo tira uma selfie ao vivo e, no primeiro «online» de cada dia, outra rápida (confirma que é o titular da conta). As selfies são <b>confidenciais</b>: só o gestor da MOVAYAKO e a polícia (numa investigação, com número de processo) as podem ver. As diárias são apagadas ao fim de ' + DIAS_SELFIE + ' dias, salvo queixa, SOS ou investigação.',
  selfie: 'Porquê? Para a segurança de quem conduz e de quem viaja. <b>O parceiro não vê a foto</b> — só recebe «Passageiro verificado». Só o gestor e a polícia (em investigação) a podem abrir. Apagada ao fim de ' + DIAS_SELFIE + ' dias, salvo queixa, SOS ou investigação.'
};

/* ---------------- câmara ao vivo (sem galeria) ---------------- */
SELFIE.cam = function (o) {   // o = {titulo, aviso, botao} → Promise<Blob jpeg>
  return new Promise(function (resolve, reject) {
    var md = navigator.mediaDevices;
    if (!md || !md.getUserMedia) return reject(new Error('A câmara não está disponível aqui. Actualize a app MOVAYAKO ou abra-a no Chrome/Safari.'));
    var blob = null;
    modal('<h2>' + esc(o.titulo || 'Selfie de segurança') + '</h2><p class="small muted" style="margin-top:0">' + (o.aviso || '') + '</p>' +
      '<div class="cam"><video id="sV" playsinline autoplay muted></video><img id="sI" class="hidden" alt="Pré-visualização da selfie"><div class="cam-msg" id="sM">A abrir a câmara da frente…</div><div class="cam-oval"></div></div>' +
      '<p class="tiny muted center" style="margin:8px 0 0">📷 Só câmara ao vivo — não é possível escolher fotos da galeria.</p>' +
      '<div class="row" style="margin-top:10px"><button class="btn ghost" id="sNo">Cancelar</button><button class="btn" id="sShot" disabled>📸 Tirar</button></div>', function (m) {
      var v = $('#sV', m), img = $('#sI', m), shot = $('#sShot', m), no = $('#sNo', m), msg = $('#sM', m);
      var cancel = function () { SELFIE.stop(); closeModal(); var e = new Error('cancelado'); e.cancelled = true; reject(e); };
      no.onclick = function () { if (blob) { blob = null; img.classList.add('hidden'); v.classList.remove('hidden'); shot.textContent = '📸 Tirar'; no.textContent = 'Cancelar'; return; } cancel(); };
      m.onclick = function (e) { if (e.target === m) cancel(); };
      md.getUserMedia({ video: { facingMode: { ideal: 'user' }, width: { ideal: 720 }, height: { ideal: 960 } }, audio: false }).then(function (st) {
        SELFIE.stream = st; v.srcObject = st; msg.textContent = 'Cara dentro do oval, com luz'; shot.disabled = false;
      }, function (e) { msg.textContent = (e && e.name === 'NotAllowedError') ? 'Sem permissão para a câmara. Permita a câmara à MOVAYAKO nas definições do telemóvel e tente de novo.' : 'Não foi possível abrir a câmara da frente.'; });
      shot.onclick = function () {
        if (blob) { busy(shot, true); var b = blob; resolve({ blob: b, done: function () { SELFIE.stop(); closeModal(); }, fail: function (e) { busy(shot, false); toast(errMsg(e), true); } }); return; }
        var w = v.videoWidth, h = v.videoHeight; if (!w || !h) return toast('A câmara ainda não está pronta.', true);
        var k = Math.min(1, 720 / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        c.toBlob(function (bb) {
          if (!bb || bb.size < 4000) return toast('A foto ficou escura ou vazia. Tente de novo com mais luz.', true);
          blob = bb; img.src = URL.createObjectURL(bb); img.classList.remove('hidden'); v.classList.add('hidden');
          shot.textContent = '✅ ' + (o.botao || 'Usar esta'); no.textContent = '↺ Repetir';
        }, 'image/jpeg', 0.82);
      };
    });
  });
};
// passageiro: selfie da viagem (depois de o parceiro aceitar) → código de recolha
SELFIE.take = function (t) {
  return SELFIE.cam({ titulo: 'Selfie de segurança', aviso: NOTICE.selfie, botao: 'Usar e ver o código' }).then(function (r) {
    var path = API.uid() + '/viagem-' + t.id + '-' + Date.now() + '.jpg';
    return API.upload(path, r.blob, 'selfies-passageiros').then(function () { return API.rpc('app_selfie_registar', { p_trip_id: t.id, p_path: path }); })
      .then(function () { r.done(); }, function (e) { r.fail(e); throw Object.assign(e, { cancelled: true }); });
  });
};
SELFIE.tipHtml = function () { return '<p class="tiny muted" style="margin:10px 0 0">🛡️ Depois de o parceiro aceitar, tira uma selfie rápida para ver o código de recolha. É confidencial: o parceiro não a vê.</p>'; };
SELFIE.pinBoxHtml = function () {
  return '<div class="pin-box selfie-box" id="tSelfie"><span>📸 Selfie de segurança</span><small>Tire uma selfie ao vivo para ver o código de recolha.</small>' +
    '<div class="priv-note">🔒 ' + NOTICE.selfie + '</div><button class="btn" id="bSelfie" style="margin-top:10px">Tirar selfie e ver o código</button></div>';
};
// parceiro: só «Passageiro verificado ✔» (sem foto)
SELFIE.partnerHtml = function (t) {
  if (['aceite', 'motorista_a_caminho', 'motorista_chegou'].indexOf(t.status) < 0) return '';
  var c = SELFIE.part[t.id];
  if (c && c.ok) return '<div class="verif ok" id="pVerif"><b>Passageiro verificado ✔</b><small>Selfie de segurança feita às ' + esc(String(dt(c.at)).split(' ').pop()) + '. É confidencial: guardada só para a MOVAYAKO e a polícia, em caso de investigação.</small></div>';
  return '<div class="verif wait" id="pVerif"><b>⏳ A aguardar verificação do passageiro</b><small>O passageiro tira uma selfie confidencial antes de receber o código de recolha. Não peça para ver a foto — a app avisa quando estiver verificado.</small></div>';
};
SELFIE.partnerBind = function (t) {
  if (['aceite', 'motorista_a_caminho', 'motorista_chegou'].indexOf(t.status) < 0) return;
  var c = SELFIE.part[t.id] || (SELFIE.part[t.id] = {});
  if (c.ok || c.busy || (c.tried && Date.now() - c.tried < 6000)) return;
  c.busy = true; c.tried = Date.now();
  API.rpcOpt('app_viagem_selfie', { p_trip_id: t.id }, null).then(function (r) {
    if (r && (r.verificado || r.path)) { c.ok = true; c.at = r.tirada_em || new Date().toISOString(); if (S.screen === 'parceiro') dRender(); }
  }).catch(function () {}).then(function () { c.busy = false; });
};

/* ---------------- selfies do parceiro (registo + diária) ---------------- */
var PSELF = {
  st: {},
  COLOURS: ['Branco', 'Preto', 'Prata', 'Cinzento', 'Vermelho', 'Azul', 'Azul escuro', 'Verde', 'Amarelo', 'Laranja', 'Castanho', 'Bege', 'Dourado', 'Vinho', 'Roxo', 'Rosa'],
  notice: function (k) { return '<div class="priv-note">' + NOTICE[k] + '</div>'; },
  colourSelect: function (cur) {
    var c = String(cur || ''), known = PSELF.COLOURS.some(function (x) { return x.toLowerCase() === c.toLowerCase(); });
    return '<select id="vC"><option value="">Escolher…</option>' + PSELF.COLOURS.map(function (x) { return '<option ' + (x.toLowerCase() === c.toLowerCase() ? 'selected' : '') + '>' + x + '</option>'; }).join('') +
      (c && !known ? '<option selected>' + esc(c) + '</option>' : '') + '</select>';
  },
  vehNote: function () { return '<p class="tiny muted" style="margin:8px 0 0">Marca, modelo, cor e matrícula são obrigatórios: o passageiro vê-os para confirmar o veículo antes de entrar.</p>'; },
  load: function () { return API.rpcOpt('app_parceiro_selfie_estado', {}, { parceiro: false, semServidor: true }).then(function (r) { PSELF.st = r || {}; return PSELF.st; }); },
  take: function (tipo) {
    var aviso = tipo === 'registo' ? 'Selfie ao vivo do titular da conta (uma vez). ' + NOTICE.registo : 'Verificação diária (1.º online de hoje): confirma que é o titular da conta. Confidencial — só para o gestor e a polícia em investigação. Apagada ao fim de ' + DIAS_SELFIE + ' dias.';
    return SELFIE.cam({ titulo: tipo === 'registo' ? 'Selfie de registo' : 'Verificação de hoje', aviso: aviso, botao: 'Usar esta' }).then(function (r) {
      var path = API.uid() + '/' + tipo + '-' + Date.now() + '.jpg';
      return API.upload(path, r.blob, 'selfies-parceiros').then(function () { return API.rpc('app_parceiro_selfie_registar', { p_tipo: tipo, p_path: path }); })
        .then(function (st) { r.done(); PSELF.st = st || PSELF.st; return PSELF.st; }, function (e) { r.fail(e); e.cancelled = true; throw e; });
    });
  },
  signupHtml: function () {
    var ok = PSELF.st.registo;
    return '<div class="card selfie-reg ' + (ok ? 'ok' : '') + '" id="regSelfie"><div class="row"><div class="ph">' + (ok ? '✅' : '📸') + '</div><div class="grow"><b>Selfie ao vivo ' + (ok ? '— feita' : '(obrigatória)') + '</b>' +
      '<small>Câmara da frente, sem galeria. Confidencial: só o gestor e a polícia (em investigação).</small></div></div>' + (ok ? '' : '<button class="btn" id="bRegSelfie" style="margin-top:10px">Tirar selfie agora</button>') + '</div>';
  },
  signupBind: function () {
    if (PSELF.st.parceiro === undefined && !PSELF.loading) { PSELF.loading = true; PSELF.load().then(function () { PSELF.loading = false; if (S.screen === 'registo') go('registo', { step: 4 }); }); }
    if ($('#bRegSelfie')) $('#bRegSelfie').onclick = function () { PSELF.take('registo').then(function () { toast('Selfie guardada'); go('registo', { step: 4 }); }, function (e) { if (e && !e.cancelled) toast(errMsg(e), true); }); };
  },
  // antes de ficar online pela 1.ª vez no dia: selfie (e a de registo, uma vez, a quem ainda não a tem)
  daily: function () {
    var key = 'psf_' + new Date().toLocaleDateString('en-CA', { timeZone: TZ });
    if (LS.get(key, false)) return Promise.resolve(true);
    return PSELF.load().then(function (st) {
      if (st.semServidor || !st.parceiro) return true;
      if (st.hoje && st.registo) { LS.set(key, true); return true; }
      var tipo = !st.registo ? 'registo' : 'diaria';
      return new Promise(function (res) {
        modal('<h2>' + (tipo === 'registo' ? '📸 Selfie de registo (uma vez)' : '📸 Verificação de hoje') + '</h2><p class="small">' + (tipo === 'registo' ? 'A MOVAYAKO passou a pedir uma selfie ao vivo a todos os parceiros. Só precisa de a tirar uma vez — e conta também como a verificação de hoje.' : 'No primeiro «online» de cada dia tira uma selfie rápida. Confirma que é o titular da conta (ninguém pode usar a sua conta).') + '</p>' +
          PSELF.notice('registo') + '<div style="height:10px"></div><button class="btn" id="psGo">Tirar selfie</button><button class="btn ghost" id="psNo" style="margin-top:8px">Agora não (fico offline)</button>', function (m) {
          $('#psNo', m).onclick = function () { closeModal(); res(false); };
          $('#psGo', m).onclick = function () { closeModal(); PSELF.take(tipo).then(function () { LS.set(key, true); toast('Verificação feita. Bom trabalho!'); res(true); }, function (e) { if (e && !e.cancelled) toast(errMsg(e), true); res(false); }); };
        });
      });
    }).catch(function () { return true; });
  }
};

/* ---------------- Realtime: canal privado da viagem ---------------- */
var LIVE = {
  ws: null, ref: 0, chans: {}, hb: null, gap: 1000, lastRx: 0, lastTx: 0, trip: null, role: null, adm: {}, tok: null, status: 'off',
  ms: function () { return Math.min(5000, Math.max(500, +RCV('posicao_ao_vivo_ms', 1000) || 1000)); },
  fresh: function () { return Date.now() - LIVE.lastRx < 4000; },
  url: function () { return CFG.supabaseUrl.replace(/^http/, 'ws') + '/realtime/v1/websocket?apikey=' + encodeURIComponent(CFG.supabaseAnonKey) + '&vsn=1.0.0'; },
  raw: function (o) { if (LIVE.ws && LIVE.ws.readyState === 1) { LIVE.ws.send(JSON.stringify(o)); return true; } return false; },
  connect: function () {
    if (!window.WebSocket || !API.session || !CFG.supabaseUrl) return;
    if (LIVE.ws && LIVE.ws.readyState <= 1) return;
    var ws; try { ws = new WebSocket(LIVE.url()); } catch (e) { return; }
    LIVE.ws = ws; LIVE.tok = API.session.access_token;
    ws.onopen = function () {
      clearInterval(LIVE.hb); LIVE.hb = setInterval(function () { LIVE.raw({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(++LIVE.ref) }); LIVE.token(); }, 25000);
      Object.keys(LIVE.chans).forEach(LIVE.sendJoin);
    };
    ws.onmessage = function (ev) {
      var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      var tp = String(m.topic || '').replace(/^realtime:/, ''), ch = LIVE.chans[tp]; if (!ch) return;
      if (m.event === 'phx_reply' && m.ref === ch.jref) { ch.joined = m.payload && m.payload.status === 'ok'; ch.err = ch.joined ? null : (m.payload && m.payload.response && m.payload.response.reason); LIVE.badge(); if (!ch.joined) setTimeout(function () { if (LIVE.chans[tp] && !LIVE.chans[tp].joined) LIVE.sendJoin(tp); }, 8000); return; }
      if (m.event === 'phx_error' || m.event === 'phx_close') { ch.joined = false; LIVE.badge(); setTimeout(function () { if (LIVE.chans[tp]) LIVE.sendJoin(tp); }, 4000); return; }
      if (m.event === 'broadcast' && m.payload) ch.on(m.payload.event, m.payload.payload || {});
    };
    ws.onclose = function () { clearInterval(LIVE.hb); LIVE.ws = null; Object.keys(LIVE.chans).forEach(function (k) { LIVE.chans[k].joined = false; }); LIVE.badge(); if (Object.keys(LIVE.chans).length) setTimeout(LIVE.connect, 3000); };
    ws.onerror = function () {};
  },
  token: function () {   // a sessão renova-se de hora a hora: o canal recebe o token novo
    if (!API.session || API.session.access_token === LIVE.tok) return; LIVE.tok = API.session.access_token;
    Object.keys(LIVE.chans).forEach(function (t) { LIVE.raw({ topic: 'realtime:' + t, event: 'access_token', payload: { access_token: LIVE.tok }, ref: String(++LIVE.ref) }); });
  },
  sendJoin: function (topic) {
    var ch = LIVE.chans[topic]; if (!ch || !API.session) return;
    ch.jref = String(++LIVE.ref);
    LIVE.raw({ topic: 'realtime:' + topic, event: 'phx_join', payload: { config: { broadcast: { self: false, ack: false }, presence: { key: '' }, private: true }, access_token: API.session.access_token }, ref: ch.jref, join_ref: ch.jref });
  },
  join: function (topic, on) { if (LIVE.chans[topic]) { LIVE.chans[topic].on = on; return; } LIVE.chans[topic] = { on: on, joined: false }; LIVE.connect(); if (LIVE.ws && LIVE.ws.readyState === 1) LIVE.sendJoin(topic); },
  part: function (topic) {
    var ch = LIVE.chans[topic]; if (!ch) return; delete LIVE.chans[topic];
    LIVE.raw({ topic: 'realtime:' + topic, event: 'phx_leave', payload: {}, ref: String(++LIVE.ref) });
    if (!Object.keys(LIVE.chans).length && LIVE.ws) { try { LIVE.ws.close(); } catch (e) {} LIVE.ws = null; }
  },
  ACT: ['aceite', 'motorista_a_caminho', 'motorista_chegou', 'passageiro_recolhido', 'em_andamento'],
  follow: function (t, role) {
    if (!t || LIVE.ACT.indexOf(t.status) < 0) { if (LIVE.trip === (t && t.id)) LIVE.leave(); return; }
    if (LIVE.trip && LIVE.trip !== t.id) LIVE.leave();
    LIVE.trip = t.id; LIVE.role = role;
    LIVE.join('mv-viagem:' + t.id, function (ev, p) {
      if (ev === 'pos' && role === 'passageiro') {
        var now = Date.now(); if (LIVE.lastRx) LIVE.gap = Math.min(3000, Math.max(400, now - LIVE.lastRx)); LIVE.lastRx = now;
        if (S.onLivePos) S.onLivePos(p); LIVE.badge();
      } else if (ev === 'msg') MSG.incoming(t.id, p);
    });
    if (role === 'motorista') {
      clearInterval(LIVE.txT);
      LIVE.txT = setInterval(function () { if (S.me && Date.now() - LIVE.lastTx > Math.max(1500, LIVE.ms() * 2)) LIVE.sendPos(S.me, true); }, 1000);   // mesmo parado: posição a cada ~2 s
    }
    LIVE.badge();
  },
  leave: function () { if (LIVE.trip) LIVE.part('mv-viagem:' + LIVE.trip); LIVE.trip = null; clearInterval(LIVE.txT); LIVE.lastRx = 0; LIVE.badge(); },
  sendPos: function (me, force) {
    if (!me || LIVE.role !== 'motorista' || !LIVE.trip) return;
    var ch = LIVE.chans['mv-viagem:' + LIVE.trip]; if (!ch || !ch.joined) return;
    if (!force && Date.now() - LIVE.lastTx < LIVE.ms()) return;
    LIVE.lastTx = Date.now();
    LIVE.raw({ topic: 'realtime:mv-viagem:' + LIVE.trip, event: 'broadcast', ref: String(++LIVE.ref), join_ref: ch.jref,
      payload: { type: 'broadcast', event: 'pos', payload: { lat: +(+me.lat).toFixed(6), lon: +(+me.lon).toFixed(6), h: me.heading != null && !isNaN(me.heading) ? Math.round(me.heading) : null, v: me.speed != null ? Math.round(me.speed * 3.6) : null, t: Date.now() } } });
  },
  badge: function () {
    var el = $('#liveBadge'), host = $('.fl-top');
    var ch = LIVE.trip && LIVE.chans['mv-viagem:' + LIVE.trip], on = !!(ch && ch.joined) && (LIVE.role === 'motorista' || LIVE.fresh());
    if (!host || !LIVE.trip || (S.screen !== 'viagem' && S.screen !== 'parceiro')) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'liveBadge'; el.className = 'live-badge'; host.insertBefore(el, host.querySelector('.grow') || null); }
    el.className = 'live-badge' + (on ? ' on' : '');
    el.innerHTML = '<i></i>' + (on ? (LIVE.role === 'motorista' ? 'A partilhar ao vivo' : 'Ao vivo') : 'A cada 3 s');
  },
  // mapa da administração: segue ao vivo cada viagem em curso
  adminSync: function (list) {
    var want = {};
    (list || []).forEach(function (x) { if (x.viagem_id) want[x.id] = x; });
    Object.keys(LIVE.adm).forEach(function (did) { if (!want[did]) { LIVE.part('mv-viagem:' + LIVE.adm[did].trip); delete LIVE.adm[did]; } });
    Object.keys(want).forEach(function (did) {
      var x = want[did];
      if (LIVE.adm[did]) { LIVE.adm[did].x = x; return; }
      var a = LIVE.adm[did] = { trip: x.viagem_id, x: x, pos: null, from: null, to: null, t0: 0, h: x.rumo || 0, gap: 1000, last: 0 };
      LIVE.join('mv-viagem:' + x.viagem_id, function (ev, p) {
        if (ev !== 'pos' || S.screen !== 'admin') return;
        var q = { lat: +p.lat, lon: +p.lon }, now = Date.now(); if (a.last) a.gap = Math.min(3000, Math.max(400, now - a.last)); a.last = now;
        if (!a.pos) a.pos = q;
        a.h = haversine(a.pos, q) > 3 ? bearing(a.pos, q) : (p.h != null ? +p.h : a.h);
        a.from = a.pos; a.to = q; a.t0 = performance.now();
      });
    });
    if (!LIVE.admRaf && Object.keys(LIVE.adm).length) {
      var loop = function () {
        if (S.screen !== 'admin' || !Object.keys(LIVE.adm).length) { LIVE.admRaf = null; return; }
        Object.keys(LIVE.adm).forEach(function (did) {
          var a = LIVE.adm[did]; if (!a.to) return;
          var t = Math.min(1, (performance.now() - a.t0) / a.gap);
          a.pos = { lat: a.from.lat + (a.to.lat - a.from.lat) * t, lon: a.from.lon + (a.to.lon - a.from.lon) * t };
          MAPV.marker('o-' + did, a.pos, VEH.html(a.x.categoria, a.x.cor, a.x.matricula), { rotIn: a.h });
        });
        LIVE.admRaf = requestAnimationFrame(loop);
      };
      LIVE.admRaf = requestAnimationFrame(loop);
    }
  },
  adminStop: function () { Object.keys(LIVE.adm).forEach(function (did) { LIVE.part('mv-viagem:' + LIVE.adm[did].trip); }); LIVE.adm = {}; }
};

/* ---------------- mensagens rápidas ---------------- */
var MSG = {
  list: {}, last: {}, polled: {},
  CODES: { passageiro: [['onde_esta', 'Onde está?'], ['a_espera', 'Estou à espera no local'], ['ja_vou', 'Já vou, 2 minutos'], ['roupa', 'Estou à beira da estrada, faça sinal'], ['ok', 'Está bem 👍']],
           motorista: [['a_chegar', 'Estou a chegar'], ['no_local', 'Estou no local de recolha'], ['transito', 'Há trânsito, chego um pouco atrasado'], ['nao_encontro', 'Não o encontro. Onde está?'], ['ok', 'Está bem 👍']] },
  html: function (t, role) {
    if (LIVE.ACT.indexOf(t.status) < 0) return '';
    var l = (MSG.list[t.id] || []).slice(-3), other = role === 'passageiro' ? 'Parceiro' : 'Passageiro';
    return '<div class="qmsg" id="qMsg"><div class="qmsg-h">💬 Mensagens rápidas <small>guardadas com a viagem</small></div>' +
      (l.length ? '<div class="qmsg-l" id="qList">' + l.map(function (m) { var mine = m.de === role; return '<div class="qm ' + (mine ? 'me' : '') + '"><span>' + esc(mine ? 'Eu' : other) + ' · ' + esc(String(dt(m.em)).split(' ').pop()) + '</span>' + esc(m.texto) + '</div>'; }).join('') + '</div>' : '') +
      '<div class="qmsg-b">' + MSG.CODES[role].map(function (c) { return '<button class="chip" data-qm="' + c[0] + '">' + esc(c[1]) + '</button>'; }).join('') + '</div></div>';
  },
  bind: function (t, role) {
    $$('[data-qm]').forEach(function (b) {
      b.onclick = function () {
        b.disabled = true;
        API.rpc('app_viagem_msg', { p_trip_id: t.id, p_codigo: b.dataset.qm }).then(function (m) { MSG.add(t.id, m); toast('Enviado: ' + m.texto); MSG.redraw(); })
          .catch(function (e) { toast(errMsg(e), true); }).then(function () { b.disabled = false; });
      };
    });
    // sem canal ao vivo, vai buscar a cada ~4 s; com canal, a cada 15 s (segurança)
    var ch = LIVE.chans['mv-viagem:' + t.id], every = ch && ch.joined ? 15000 : 4000;
    if (LIVE.ACT.indexOf(t.status) >= 0 && Date.now() - (MSG.polled[t.id] || 0) > every) {
      MSG.polled[t.id] = Date.now(); MSG.role = role;
      API.rpcOpt('app_viagem_msgs', { p_trip_id: t.id, p_depois: MSG.last[t.id] || 0 }, []).then(function (l) { (l || []).forEach(function (m) { MSG.incoming(t.id, m, role); }); }).catch(function () {});
    }
  },
  add: function (tid, m) {
    var l = MSG.list[tid] || (MSG.list[tid] = []);
    if (l.some(function (x) { return x.id === m.id; })) return false;
    l.push(m); l.sort(function (a, b) { return a.id - b.id; }); MSG.last[tid] = Math.max(MSG.last[tid] || 0, m.id); return true;
  },
  incoming: function (tid, m, role) {
    role = role || LIVE.role || MSG.role;
    if (!MSG.add(tid, m)) return;
    if (m.de !== role) {
      try { if (navigator.vibrate) navigator.vibrate([120, 80, 120]); } catch (e) {}
      toast('💬 ' + (m.de === 'motorista' ? 'Parceiro' : 'Passageiro') + ': ' + m.texto);
    }
    MSG.redraw();
  },
  redraw: function () { if (S.screen === 'parceiro' && typeof dRender === 'function') dRender(); else if (S.screen === 'viagem' && $('#qMsg') && S.trip) { var t = S.trip, el = $('#qMsg'), d = document.createElement('div'); d.innerHTML = MSG.html(t, 'passageiro'); if (d.firstChild) { el.replaceWith(d.firstChild); MSG.bind(t, 'passageiro'); } } }
};

/* ---------------- entrada escondida: administração ou polícia ---------------- */
SCREENS.entrada = function () {
  var back = function () { if (API.session && S.role) boot(); else go('escolha'); };
  if (!API.session) return go('admin');
  page('', back, '<div class="center" style="padding:40px"><div class="spinner dk"></div></div>');
  Promise.all([API.rpcOpt('app_admin_estado', {}, { admin: false }).catch(function () { return { admin: false }; }), API.rpcOpt('app_policia_estado', {}, { policia: false }).catch(function () { return { policia: false }; })]).then(function (r) {
    if (S.screen !== 'entrada') return;
    if (r[0] && r[0].admin) return go('admin');
    if (r[1] && r[1].policia) return go('policia');
    page('', back, '<div class="card"><h2>Sem acesso</h2><p class="muted">Esta área não está disponível para esta conta.</p><button class="btn ghost sm" id="cConv">👮 Tenho um convite da polícia</button></div>');
    $('#cConv').onclick = function () { CONV.pedir(); };
  });
};

/* ---------------- polícia ---------------- */
var POL = {
  token: null, info: null,
  rpc: function (fn, args) {
    return API.rpc(fn, args).catch(function (e) {
      if (/Sessão da polícia expirada|desactivada pelo gestor|acesso desta conta terminou/i.test(e.message || '') || (e.body && e.body.hint === 'MVPOL_SESSAO')) { POL.token = null; toast(errMsg(e), true); go('policia'); }
      throw e;
    });
  }
};
SCREENS.policia = function () {
  var back = function () { POL.token = null; if (API.session && S.role) boot(); else go('escolha'); };
  if (!API.session) return go('admin');
  if (POL.token) return SCREENS.policiaPainel();
  page('', back, '<div class="center" style="padding:40px"><div class="spinner dk"></div></div>');
  API.rpc('app_policia_estado').then(function (st) {
    if (S.screen !== 'policia') return;
    POL.info = st;
    if (!st || !st.policia) { page('', back, '<div class="card"><h2>Sem acesso</h2><p class="muted">Esta área não está disponível para esta conta.</p><button class="btn ghost sm" id="cConv">👮 Tenho um convite da polícia</button></div>'); $('#cConv').onclick = function () { CONV.pedir(); }; return; }
    if (!st.activo) return page('Polícia', back, '<div class="card"><h2>👮 Acesso indisponível</h2><p class="muted">' + (st.desactivado ? 'Esta conta foi desactivada pelo gestor da MOVAYAKO.' : 'O acesso terminou em ' + esc(dday(st.valido_ate)) + '. Peça renovação ao gestor da MOVAYAKO.') + '</p></div>');
    var head = '<div class="card pol-head"><div class="pol-badge">👮</div><div><b>' + esc(st.patente + ' ' + st.nome) + '</b><small>' + esc(st.unidade) + ' · acesso até ' + esc(dday(st.valido_ate)) + '</small></div></div>';
    if (!st.codigo_definido) {
      page('Polícia', back, head + '<div class="card"><h2>🔗 Activação por convite</h2><p class="small muted">Para definir o seu código pessoal abra o <b>convite de uso único</b> que o gestor da MOVAYAKO lhe enviou (válido 24 horas). Se expirou, peça um novo.</p><button class="btn" id="cConv">Tenho um convite</button></div>');
      $('#cConv').onclick = function () { CONV.pedir(); };
      return;
    }
    page('Polícia', back, head + '<div class="card"><h2>Código da polícia</h2>' + (st.bloqueado_ate ? '<p class="pill red">Bloqueado até ' + esc(dt(st.bloqueado_ate)) + '</p>' : '') +
      '<label>Código</label><input id="cA" type="password" autocomplete="current-password"><div style="height:14px"></div><button class="btn" id="cGo">Entrar</button><p class="tiny muted">5 tentativas erradas bloqueiam durante 15 minutos; se repetir, 24 horas. Cada entrada fica registada.</p></div>');
    $('#cGo').onclick = function () {
      var b = this; busy(b, true);
      API.rpc('app_policia_entrar', { p_codigo: $('#cA').value }).then(function (r) {
        busy(b, false);
        if (r && r.ok) { POL.token = r.token; go('policia'); return; }
        toast((r && r.mensagem) || 'Código errado.' + (r && r.restantes != null ? ' Restam ' + r.restantes + '.' : ''), true); $('#cA').value = '';
      }).catch(function (e) { busy(b, false); toast(errMsg(e), true); });
    };
  }).catch(function (e) { page('', back, '<div class="card"><h2>Sem ligação</h2><p class="muted">' + esc(errMsg(e)) + '</p></div>'); });
};
SCREENS.policiaPainel = function () {
  S.screen = 'policia';
  var st = POL.info || {};
  var body = page('👮 Polícia · Cofre MOVAYAKO', function () { API.rpc('app_policia_sair', { p_token: POL.token }).catch(function () {}); POL.token = null; if (API.session && S.role) boot(); else go('escolha'); },
    '<div class="card pol-head"><div class="pol-badge">👮</div><div><b>' + esc((st.patente || '') + ' ' + (st.nome || '')) + '</b><small>' + esc(st.unidade || '') + ' · acesso até ' + esc(dday(st.valido_ate)) + '</small></div></div>' +
    '<div class="priv-note">🔒 Cada pesquisa e cada ficha aberta exigem o <b>número do processo</b> e o <b>motivo</b>, e ficam registadas (quem, quando, o quê). O gestor da MOVAYAKO vê este registo; não pode ser apagado.</div><div id="cfBody"></div>' +
    '<div class="row" style="margin-top:16px"><button class="btn ghost sm" id="polMfa">🔐 Verificação em 2 passos</button><button class="btn line sm" id="polOut">Sair da área da polícia</button></div>');
  $('#polMfa').onclick = function () { MFA.gerir(); };
  $('#polOut').onclick = function () { API.rpc('app_policia_sair', { p_token: POL.token }).catch(function () {}); POL.token = null; if (API.session && S.role) boot(); else go('escolha'); };
  COFRE.screen($('#cfBody'), 'policia');
};

/* ---------------- cofre: pesquisa + ficha (polícia e gestor) ---------------- */
var COFRE = {
  f: { processo: '', motivo: '', matricula: '', telefone: '', nome: '', numero: '', desde: '', ate: '', zona: null, raio: '800' }, res: null,
  tok: function (papel) { return papel === 'policia' ? POL.token : ADM.token; },
  call: function (papel, fn, extra) {
    var a = Object.assign({ p_papel: papel, p_token: COFRE.tok(papel), p_processo: COFRE.f.processo || null, p_motivo: COFRE.f.motivo || '' }, extra || {});
    return (papel === 'policia' ? POL.rpc : function (f, x) { return API.rpc(f, x).catch(function (e) { if (/Sessão de administração expirada/i.test(e.message || '')) { ADM.token = null; go('admin'); } throw e; }); })(fn, a);
  },
  screen: function (body, papel) {
    var F = COFRE.f, pol = papel === 'policia';
    body.innerHTML = '<div class="card"><h3>' + (pol ? 'Investigação' : 'Consulta do cofre') + '</h3>' +
      '<label>N.º do processo / caso' + (pol ? '' : ' (se houver)') + '</label><input id="cfP" value="' + esc(F.processo) + '" placeholder="Ex.: PIC-123/2026">' +
      '<label>Motivo da consulta</label><input id="cfM" value="' + esc(F.motivo) + '" placeholder="Ex.: roubo a parceiro na EN6, 24/12"></div>' +
      '<div class="card"><h3>Procurar viagens</h3><div class="row"><div><label>Matrícula</label><input id="cfMat" style="text-transform:uppercase" value="' + esc(F.matricula) + '" placeholder="AQA 104 MC"></div><div><label>Telefone</label><input id="cfTel" inputmode="tel" value="' + esc(F.telefone) + '" placeholder="84 000 0102"></div></div>' +
      '<div class="row"><div><label>Nome (passageiro ou parceiro)</label><input id="cfNome" value="' + esc(F.nome) + '"></div><div style="flex:0 0 96px"><label>Viagem n.º</label><input id="cfNum" inputmode="numeric" value="' + esc(F.numero) + '"></div></div>' +
      '<div class="row"><div><label>Desde</label><input id="cfDe" type="datetime-local" value="' + esc(F.desde) + '"></div><div><label>Até</label><input id="cfAte" type="datetime-local" value="' + esc(F.ate) + '"></div></div>' +
      '<label>Zona (bairro, rua, lugar)</label><div class="row"><input id="cfZona" value="' + esc(F.zona ? F.zona.name : '') + '" placeholder="Ex.: Praça dos Heróis"><select id="cfRaio" style="flex:0 0 96px">' + [['300', '300 m'], ['800', '800 m'], ['2000', '2 km'], ['5000', '5 km']].map(function (r) { return '<option value="' + r[0] + '" ' + (F.raio === r[0] ? 'selected' : '') + '>' + r[1] + '</option>'; }).join('') + '</select></div><div id="cfZl" class="cf-zl"></div>' +
      '<div style="height:12px"></div><button class="btn" id="cfGo">🔎 Pesquisar</button></div><div id="cfRes"></div>';
    var read = function () {
      F.processo = $('#cfP').value.trim(); F.motivo = $('#cfM').value.trim(); F.matricula = $('#cfMat').value.trim(); F.telefone = $('#cfTel').value.trim();
      F.nome = $('#cfNome').value.trim(); F.numero = $('#cfNum').value.trim(); F.desde = $('#cfDe').value; F.ate = $('#cfAte').value; F.raio = $('#cfRaio').value;
      if (!$('#cfZona').value.trim()) F.zona = null;
    };
    var zt; $('#cfZona').oninput = function () {
      var q = this.value.trim(); clearTimeout(zt); F.zona = null;
      zt = setTimeout(function () { var l = q.length >= 3 ? LUG.search(q, null) : []; $('#cfZl').innerHTML = l.slice(0, 5).map(function (x, i) { return '<button class="chip" data-z="' + i + '">' + esc(x.name) + '</button>'; }).join('');
        $$('[data-z]').forEach(function (b) { b.onclick = function () { F.zona = l[+b.dataset.z]; $('#cfZona').value = F.zona.name; $('#cfZl').innerHTML = ''; }; }); }, 250);
    };
    var iso = function (v) { return v ? new Date(v + ':00+02:00').toISOString() : null; };
    $('#cfGo').onclick = function () {
      read();
      if (pol && F.processo.length < 3) return toast('Indique o número do processo / caso.', true);
      if (F.motivo.length < 10) return toast('Indique o motivo da consulta (mínimo 10 caracteres).', true);
      var fl = { matricula: F.matricula, telefone: F.telefone, nome: F.nome, numero: F.numero, desde: iso(F.desde), ate: iso(F.ate) };
      if (F.zona) { fl.lat = F.zona.lat; fl.lon = F.zona.lon; fl.raio_m = +F.raio; }
      var b = this; busy(b, true);
      COFRE.call(papel, 'app_cofre_procurar', { p_filtros: fl }).then(function (r) { busy(b, false); COFRE.res = r; COFRE.list(papel); }).catch(function (e) { busy(b, false); toast(errMsg(e), true); });
    };
    if (COFRE.res) COFRE.list(papel);
  },
  list: function (papel) {
    var r = COFRE.res || { itens: [] }, el = $('#cfRes'); if (!el) return;
    el.innerHTML = '<p class="tiny muted">' + r.total + ' viagem(ns)' + (r.total >= r.limite ? ' (mostradas as ' + r.limite + ' mais recentes — refine a pesquisa)' : '') + ' · pesquisa registada</p>' + r.itens.map(function (x, i) {
      return '<button class="card cf-row" data-cf="' + i + '"><div class="row"><b class="grow">#' + esc(x.numero) + ' · ' + esc(String(dt(x.pedida_em))) + '</b>' + ADM.pill0(x.estado) + '</div>' +
        '<div class="small"><span class="plate sm">' + esc(x.matricula || '—') + '</span> ' + VEH.swatch(x.categoria, x.cor) + esc([x.veiculo, x.cor].filter(Boolean).join(' · ')) + '</div>' +
        '<div class="small muted">🙋 ' + esc(x.passageiro || '') + ' ' + esc(x.passageiro_tel || '') + '<br>🚗 ' + esc(x.parceiro || '—') + ' ' + esc(x.parceiro_tel || '') + '</div>' +
        '<div class="small muted">🟢 ' + esc(x.recolha || '—') + ' → 🟥 ' + esc(x.destino || '—') + '</div>' +
        '<div class="cf-tags">' + (x.selfie ? '<span>📸 selfie</span>' : '') + (x.sos ? '<span class="red">🆘 SOS ' + x.sos + '</span>' : '') + (x.reclamacoes ? '<span class="y">⚠️ ' + x.reclamacoes + ' reclamação(ões)</span>' : '') + (x.preservada ? '<span>🔒 preservada</span>' : '') + '</div></button>';
    }).join('');
    $$('[data-cf]').forEach(function (b) { b.onclick = function () { go('ficha', { id: r.itens[+b.dataset.cf].id, papel: papel }); }; });
  }
};
var TEMPOS = [['pedida', 'Pedida'], ['aceite', 'Aceite'], ['a_caminho', 'A caminho'], ['chegou', 'Parceiro chegou'], ['inicio', 'Início'], ['fim', 'Fim'], ['cancelada', 'Cancelada']];
SCREENS.ficha = function (o) {
  o = o || S.fichaO || {}; S.fichaO = o;
  var papel = o.papel || 'policia', back = function () { S.ficha = null; if (papel === 'policia') go('policia'); else { ADM.tab = 'cofre'; go('admin'); } };
  var pg = page('Ficha de viagem', back, '<div class="center" style="padding:40px"><div class="spinner dk"></div></div>');
  COFRE.call(papel, 'app_cofre_ficha', { p_trip_id: o.id }).then(function (f) {
    if (S.screen !== 'ficha') return;
    S.ficha = f; S.fichaFotos = {};
    var P = f.passageiro || {}, D = f.parceiro || {}, V = f.veiculo || {}, T = f.tempos || {};
    var kv = function (k, v) { return v == null || v === '' ? '' : '<div class="kv"><span>' + esc(k) + '</span><span>' + v + '</span></div>'; };
    var foto = function (id, x, lbl) {
      if (!x) return '<div class="cf-foto none"><div class="ph">—</div><small>' + esc(lbl) + ': sem selfie</small></div>';
      if (x.apagada_em) return '<div class="cf-foto none"><div class="ph">🗑️</div><small>' + esc(lbl) + ': apagada (' + esc(dday(x.apagada_em)) + ', prazo)</small></div>';
      return '<div class="cf-foto" id="' + id + '"><button class="ph" data-foto="' + id + '">🔒<span>Abrir</span></button><small>' + esc(lbl) + ' · ' + esc(dt(x.tirada_em)) + '</small></div>';
    };
    var fotosP = f.selfies_parceiro || [];
    pg.innerHTML = '<div id="fichaPrint">' +
      '<div class="card cf-head"><div class="row"><div class="grow"><h2 style="margin:0">Viagem #' + esc(f.numero) + '</h2><div class="small muted">' + esc(TRIP_STATUS[f.estado] || f.estado) + ' · ' + esc((CAT[f.categoria] || {}).nome || '') + ' · ' + mzn(f.preco) + ' · ' + esc(PAY[f.pagamento] || f.pagamento || '') + '</div></div>' + (f.preservada ? '<span class="pill">🔒 preservada</span>' : '') + '</div>' +
      '<div class="tiny muted" style="margin-top:6px">Processo: <b>' + esc(COFRE.f.processo || '—') + '</b> · Motivo: ' + esc(COFRE.f.motivo) + ' · Gerada ' + esc(dt(f.gerada_em)) + ' · Acessos registados a esta viagem: ' + esc(f.acessos_anteriores) + '</div></div>' +
      '<div class="card"><h3>Selfies (confidencial)</h3><div class="cf-fotos">' + foto('fP', f.selfie_passageiro, 'Passageiro') + fotosP.map(function (x, i) { return foto('fD' + i, x, 'Parceiro · ' + (x.tipo === 'registo' ? 'registo' : 'dia da viagem')); }).join('') + (fotosP.length ? '' : foto('fD', null, 'Parceiro')) + '</div><p class="tiny muted">Cada foto aberta fica registada (quem, quando, processo).</p></div>' +
      '<div class="card"><h3>🙋 Passageiro</h3>' + kv('Nome', esc(P.nome)) + kv('Telefone', '<b>' + esc(P.telefone) + '</b>') + kv('Conta criada', esc(dt(P.conta_criada))) + kv('Viagens', esc(P.viagens)) + kv('Avaliação', P.avaliacao ? esc(Number(P.avaliacao).toFixed(1)) + ' ★ (' + esc(P.avaliacoes) + ')' : '—') + '</div>' +
      '<div class="card"><h3>🚗 Parceiro e veículo</h3>' + (f.parceiro ? kv('Nome', esc(D.nome)) + kv('Telefone', '<b>' + esc(D.telefone) + '</b>') + kv('BI', esc(D.bi)) + kv('Carta', esc(D.carta)) + kv('Estado', esc(D.estado)) : '<p class="muted small">Nenhum parceiro aceitou.</p>') +
        (f.veiculo ? kv('Matrícula', '<span class="plate">' + esc(V.matricula) + '</span>') + kv('Veículo', esc([V.marca, V.modelo, V.ano].filter(Boolean).join(' '))) + kv('Cor', VEH.swatch(V.categoria, V.cor) + esc(V.cor || '—')) : '') + '</div>' +
      '<div class="card"><h3>📍 Percurso</h3>' + kv('Recolha', esc((f.recolha || {}).morada) + ' <small class="muted">(' + esc(COFRE.ll(f.recolha)) + ')</small>') + kv('Destino', esc((f.destino || {}).morada) + ' <small class="muted">(' + esc(COFRE.ll(f.destino)) + ')</small>') +
        '<div id="fMap" class="cf-map"></div><p class="tiny muted">' + esc(f.percurso_pontos) + ' posição(ões) GPS gravadas' + (f.percurso_pontos ? ' · linha vermelha = percurso real' : '') + '</p>' +
        TEMPOS.map(function (x) { return kv(x[1], T[x[0]] ? esc(dt(T[x[0]])) : ''); }).join('') + (f.cancelada_por ? kv('Cancelada por', esc(f.cancelada_por) + (f.cancelamento_motivo ? ' — ' + esc(f.cancelamento_motivo) : '')) : '') + '</div>' +
      COFRE.sec('🆘 SOS', f.sos, function (s) { return '<b>' + esc(dt(s.em)) + '</b> · ' + esc(s.por) + ' · ' + esc(s.estado) + (s.mensagem ? '<br>' + esc(s.mensagem) : '') + '<br><small>' + esc(COFRE.ll(s)) + ' · ' + (s.posicoes || []).length + ' posição(ões) depois do alerta</small>'; }) +
      COFRE.sec('⚠️ Reclamações', f.reclamacoes, function (c) { return '<b>#' + esc(c.numero) + '</b> · ' + esc(dt(c.em)) + ' · ' + esc(c.categoria) + ' · ' + esc(c.estado) + '<br>' + esc(c.descricao || ''); }) +
      COFRE.sec('🚨 Incidentes', f.incidentes, function (c) { return '<b>#' + esc(c.numero) + '</b> · ' + esc(c.tipo) + ' · ' + esc(c.gravidade) + ' · ' + esc(dt(c.em)) + (c.ref_policia ? ' · ref. ' + esc(c.ref_policia) : '') + '<br>' + esc(c.descricao || ''); }) +
      COFRE.sec('💬 Mensagens na viagem', f.mensagens, function (m) { return esc(String(dt(m.em)).split(' ').pop()) + ' · <b>' + esc(m.de === 'motorista' ? 'Parceiro' : 'Passageiro') + '</b>: ' + esc(m.texto); }) +
      COFRE.sec('📞 Contactos usados', f.contactos, function (c) { return esc(dt(c.em)) + ' · ' + esc(c.quem) + ' · ' + esc(c.canal); }) +
      COFRE.sec('★ Avaliações', f.avaliacoes, function (a) { return esc(a.de) + ': ' + esc(a.nota) + ' ★ ' + esc(a.comentario || ''); }) +
      '</div>' +
      '<div class="card"><h3>Preservar para investigação</h3><p class="small muted">' + (f.preservada ? 'Preservada em ' + esc(dt(f.preservada.em)) + ' (' + esc(f.preservada.papel) + (f.preservada.processo ? ', ' + esc(f.preservada.processo) : '') + '): selfies e dados não são apagados aos ' + DIAS_SELFIE + ' dias.' : 'Sem preservação, as selfies são apagadas ao fim de ' + DIAS_SELFIE + ' dias (excepto com queixa, SOS ou incidente).') + '</p>' +
        (!f.preservada ? '<button class="btn" id="fPres">🔒 Preservar para investigação</button>' : papel === 'admin' ? '<button class="btn line" id="fUnpres">Retirar preservação</button>' : '') + '</div>' +
      '<div class="row" style="margin-top:6px"><button class="btn" id="fPdf">⬇️ Exportar PDF</button><button class="btn ghost" id="fPrint">🖨️ Imprimir</button></div><button class="btn ghost sm" id="fTxt" style="margin-top:8px">Partilhar resumo (texto)</button>';
    COFRE.map(f);
    $$('[data-foto]').forEach(function (b) { b.onclick = function () { COFRE.foto(papel, f, b.dataset.foto); }; });
    if ($('#fPres')) $('#fPres').onclick = function () { var b = this; busy(b, true); COFRE.call(papel, 'app_cofre_preservar', { p_trip_id: f.id, p_preservar: true }).then(function () { toast('Viagem preservada'); go('ficha', o); }).catch(function (e) { busy(b, false); toast(errMsg(e), true); }); };
    if ($('#fUnpres')) $('#fUnpres').onclick = function () { var b = this; busy(b, true); COFRE.call(papel, 'app_cofre_preservar', { p_trip_id: f.id, p_preservar: false }).then(function () { toast('Preservação retirada'); go('ficha', o); }).catch(function (e) { busy(b, false); toast(errMsg(e), true); }); };
    $('#fPdf').onclick = function () { PDFX.export(f); };
    $('#fPrint').onclick = function () { if (IS_APK) return toast('No APK use «Exportar PDF» ou abra a app no Chrome para imprimir.', true); window.print(); };
    $('#fTxt').onclick = function () { shareText(PDFX.text(f)); };
  }).catch(function (e) { pg.innerHTML = '<div class="card"><p class="muted">' + esc(errMsg(e)) + '</p></div>'; });
};
COFRE.ll = function (p) { return p && p.lat != null ? (+p.lat).toFixed(5) + ', ' + (+p.lon).toFixed(5) : '—'; };
COFRE.sec = function (t, l, fn) { return '<div class="card"><h3>' + t + ' <small class="muted">(' + (l || []).length + ')</small></h3>' + ((l || []).length ? l.map(function (x) { return '<div class="cf-item small">' + fn(x) + '</div>'; }).join('') : '<p class="small muted">Nenhum.</p>') + '</div>'; };
COFRE.map = function (f) {
  var el = $('#fMap'); if (!el) return;
  var r = f.recolha || {}, d = f.destino || {}, pts = (f.percurso || []).map(function (p) { return [+p[0], +p[1]]; });
  MAPV.create(el, [r.lat || CFG.center[0], r.lon || CFG.center[1]], 14);
  var draw = function () {
    if (r.lat != null) MAPV.marker('a', r, '<div class="mk-a">A</div>');
    if (d.lat != null) MAPV.marker('b', d, '<div class="mk-b">B</div>');
    (f.sos || []).forEach(function (s, i) { if (s.lat != null) MAPV.marker('sos' + i, s, '<div class="mk-sos">SOS</div>'); });
    if (pts.length > 1) MAPV.line('rastro', pts, { color: '#E60023', width: 5 });
    else if (r.lat != null && d.lat != null) MAPV.line('rastro', [[r.lat, r.lon], [d.lat, d.lon]], { color: '#111318', width: 3, dash: true });
    var all = [r, d].concat(pts.map(function (p) { return { lat: p[0], lon: p[1] }; })).filter(function (p) { return p && p.lat != null; });
    if (all.length) MAPV.fit(all, { top: 30, bottom: 30, left: 30, right: 30 });
  };
  if (MAPV.kind === 'gl' && !MAPV.ready) MAPV.queue.push(draw); else draw();
};
COFRE.foto = function (papel, f, id) {
  var x = id === 'fP' ? f.selfie_passageiro : (f.selfies_parceiro || [])[+id.slice(2)];
  if (!x) return;
  COFRE.call(papel, 'app_cofre_foto', { p_bucket: x.bucket, p_path: x.path, p_trip_id: f.id }).then(function (r) { return API.sign(x.bucket, x.path, r.segundos || 120); }).then(function (u) {
    var box = $('#' + id); if (!box) return;
    S.fichaFotos[id] = u;
    box.querySelector('.ph').outerHTML = '<img src="' + esc(u) + '" alt="Selfie" crossorigin="anonymous">';
    box.querySelector('img').onclick = function () { modal('<img src="' + esc(u) + '" style="width:100%;border-radius:16px" alt="Selfie"><button class="btn ghost" id="mOk">Fechar</button>', function (m) { $('#mOk', m).onclick = closeModal; }); };
  }).catch(function (e) { toast(errMsg(e), true); });
};

/* ---------------- gestor: contas da polícia + registo de acessos ---------------- */
ADM.view = (function (orig) {
  return function (bucket, path) {
    if (bucket !== 'selfies-passageiros' && bucket !== 'selfies-parceiros') return orig(bucket, path);
    if (!path) return;
    API.rpc('app_cofre_foto', { p_papel: 'admin', p_token: ADM.token, p_processo: null, p_motivo: 'Consulta da administração (lista)', p_bucket: bucket, p_path: path, p_trip_id: null })
      .then(function (r) { return API.sign(bucket, path, r.segundos || 120); })
      .then(function (u) { modal('<img src="' + esc(u) + '" style="width:100%;border-radius:14px;background:var(--chip)" alt="Selfie"><p class="tiny muted center">Visualização registada no cofre.</p><button class="btn ghost" id="mOk" style="margin-top:10px">Fechar</button>', function (m) { $('#mOk', m).onclick = closeModal; }); })
      .catch(function (e) { toast(errMsg(e), true); });
  };
})(ADM.view);
var ACCAO = { pesquisa: '🔎 Pesquisa', ficha: '📄 Abriu ficha', ver_foto: '📸 Viu selfie', preservar: '🔒 Preservou', retirar_preservacao: '🔓 Retirou preservação', entrou: '🔑 Entrou', codigo_errado: '❌ Código errado',
  bloqueado_15min: '⛔ Bloqueado 15 min', bloqueado_24h: '⛔ Bloqueado 24 h', convite_criado: '🔗 Convite criado', convite_usado: '✅ Convite usado (conta activada)', codigo_definido: '🔑 Definiu código', policia_criada: '👮 Conta criada', policia_alterada: '✏️ Conta alterada', policia_desactivada: '🚫 Conta desactivada', policia_activada: '✅ Conta reactivada' };
var POLADM = {
  form: function (x, done) {
    x = x || {}; var d90 = new Date(Date.now() + 90 * 864e5).toLocaleDateString('en-CA', { timeZone: TZ });
    modal('<h2>' + (x.id ? 'Editar conta da polícia' : 'Nova conta da polícia') + '</h2>' +
      '<label>Nome completo</label><input id="pN" value="' + esc(x.nome || '') + '"><div class="row"><div><label>Patente</label><input id="pPat" value="' + esc(x.patente || '') + '" placeholder="Inspector"></div><div><label>N.º crachá / ID</label><input id="pC" value="' + esc(x.cracha || '') + '"></div></div>' +
      '<label>Unidade / esquadra</label><input id="pU" value="' + esc(x.unidade || '') + '" placeholder="1.ª Esquadra de Chimoio"><label>Telemóvel do agente</label><input id="pT" inputmode="tel" value="' + esc(x.telefone || '') + '" placeholder="84 123 4567">' +
      '<label>Acesso válido até</label><input id="pV" type="date" value="' + esc(x.valido_ate ? new Date(x.valido_ate).toLocaleDateString('en-CA', { timeZone: TZ }) : d90) + '">' +
      (x.id ? '<label class="check"><input type="checkbox" id="pR"> Repor o código (depois envie um novo convite)</label>' : '') +
      '<p class="tiny muted">Depois de guardar, toque em «🔗 Convite» e envie o link ao agente (uso único, 24 h). O agente entra na MOVAYAKO com a conta DESTE número, abre o link e escolhe o seu código. Máximo 1 ano.</p><div class="row" style="margin-top:10px"><button class="btn ghost" id="pNo">Cancelar</button><button class="btn" id="pOk">Guardar</button></div>', function (m) {
      $('#pNo', m).onclick = closeModal;
      $('#pOk', m).onclick = function () {
        var b = this; busy(b, true);
        ADM.rpc('app_admin_policia_guardar', { p_dados: { id: x.id || null, nome: $('#pN', m).value, patente: $('#pPat', m).value, cracha: $('#pC', m).value, unidade: $('#pU', m).value, telefone: $('#pT', m).value, valido_ate: $('#pV', m).value, repor_codigo: !!($('#pR', m) && $('#pR', m).checked) } })
          .then(function () { closeModal(); toast('Conta guardada'); done(); }).catch(function (e) { busy(b, false); toast(errMsg(e), true); });
      };
    });
  },
  lista: function (body) {
    var draw = function () {
      ADM.rpc('app_admin_policias').then(function (l) {
        body.innerHTML = '<div class="priv-note">👮 Contas da polícia: acesso só ao cofre (pesquisa com n.º de processo e motivo, tudo registado). Desactive quando a investigação terminar.</div>' +
          '<button class="btn" id="pNew" style="margin:10px 0">+ Nova conta da polícia</button>' + (l.length ? l.map(function (x, i) {
          var est = !x.activo ? ['desactivada', 'red'] : x.expirado ? ['expirada', 'red'] : ['activa', 'ok'];
          return '<div class="card adm-row"><div class="row"><b class="grow">👮 ' + esc(x.patente + ' ' + x.nome) + '</b><span class="pill ' + est[1] + '">' + est[0] + '</span></div>' +
            '<div class="small muted">' + esc(x.unidade) + ' · crachá ' + esc(x.cracha) + ' · ' + esc(x.telefone) + '</div>' +
            '<div class="small">Válido até <b>' + esc(dday(x.valido_ate)) + '</b> · ' + (x.ligado ? 'conta ligada' : '⏳ por activar') + (x.ligado && !x.codigo_definido ? ' · sem código' : '') + (x.convite_ate ? ' · 🔗 convite pendente até ' + esc(dt(x.convite_ate)) : '') + '</div>' +
            '<div class="small muted">' + esc(x.consultas) + ' consulta(s)' + (x.ultimo_acesso ? ' · último acesso ' + esc(dt(x.ultimo_acesso)) : '') + (x.desactivado_motivo ? ' · motivo: ' + esc(x.desactivado_motivo) : '') + '</div>' +
            '<div class="row" style="margin-top:8px"><button class="btn ghost sm" data-ed="' + i + '">Editar / renovar</button><button class="btn ghost sm" data-ac="' + i + '">Acessos</button>' + (x.activo && !x.expirado ? '<button class="btn ghost sm" data-cv="' + i + '">🔗 Convite</button>' : '') + '<button class="btn sm ' + (x.activo ? 'line' : '') + '" data-on="' + i + '">' + (x.activo ? 'Desactivar' : 'Reactivar') + '</button></div></div>';
        }).join('') : '<div class="card"><p class="muted">Ainda não há contas da polícia.</p></div>');
        $('#pNew').onclick = function () { POLADM.form(null, draw); };
        $$('[data-ed]').forEach(function (b) { b.onclick = function () { POLADM.form(l[+b.dataset.ed], draw); }; });
        $$('[data-cv]').forEach(function (b) { b.onclick = function () { CONV.criar(l[+b.dataset.cv], draw); }; });
        $$('[data-ac]').forEach(function (b) { b.onclick = function () { POLADM.filtro = { policia_id: l[+b.dataset.ac].id, nome: l[+b.dataset.ac].nome }; ADM.tab = 'acessos'; go('admin'); }; });
        $$('[data-on]').forEach(function (b) {
          b.onclick = function () {
            var x = l[+b.dataset.on];
            modal('<h2>' + (x.activo ? 'Desactivar' : 'Reactivar') + ' ' + esc(x.nome) + '?</h2><label>Motivo (mín. 10 caracteres)</label><textarea id="mMot" rows="3"></textarea><div class="row" style="margin-top:10px"><button class="btn ghost" id="mNo">Voltar</button><button class="btn" id="mOk">Confirmar</button></div>', function (m) {
              $('#mNo', m).onclick = closeModal;
              $('#mOk', m).onclick = function () { var bb = this; busy(bb, true); ADM.rpc('app_admin_policia_activar', { p_id: x.id, p_activo: !x.activo, p_motivo: $('#mMot', m).value }).then(function () { closeModal(); draw(); }).catch(function (e) { busy(bb, false); toast(errMsg(e), true); }); };
            });
          };
        });
      }).catch(function (e) { body.innerHTML = '<div class="card"><p class="muted">' + esc(errMsg(e)) + '</p></div>'; });
    };
    draw();
  },
  acessos: function (body) {
    var F = POLADM.filtro || {};
    ADM.rpc('app_admin_cofre_registo', { p_filtros: { policia_id: F.policia_id || null, papel: F.papel || null, processo: F.processo || null } }).then(function (r) {
      body.innerHTML = '<div class="priv-note">📜 Registo de acessos ao cofre: quem, quando, que processo, o que viu. <b>Não pode ser apagado</b> (nem pelo gestor).</div>' +
        '<div class="chips" id="acF" style="margin:10px 0">' + [['', 'Todos'], ['policia', 'Polícia'], ['admin', 'Administração']].map(function (c) { return '<button class="chip ' + ((F.papel || '') === c[0] && !F.policia_id ? 'on' : '') + '" data-p="' + c[0] + '">' + c[1] + '</button>'; }).join('') + (F.policia_id ? '<button class="chip on" data-p="">👮 ' + esc(F.nome || '') + ' ✕</button>' : '') + '</div>' +
        '<input id="acQ" placeholder="Filtrar por n.º de processo" value="' + esc(F.processo || '') + '"><p class="tiny muted">' + r.itens.length + ' de ' + r.total + ' registo(s)</p>' +
        r.itens.map(function (g) {
          return '<div class="card adm-row ac-row"><div class="row"><b class="grow">' + esc(ACCAO[g.accao] || g.accao) + (g.viagem ? ' · viagem #' + esc(g.viagem) : '') + '</b><small class="muted">' + esc(dt(g.em)) + '</small></div>' +
            '<div class="small">' + (g.papel === 'policia' ? '👮 ' : g.papel === 'admin' ? '🛠️ ' : '') + esc(g.quem) + '</div>' +
            (g.processo ? '<div class="small">Processo <b>' + esc(g.processo) + '</b></div>' : '') + (g.motivo ? '<div class="small muted">Motivo: ' + esc(g.motivo) + '</div>' : '') +
            (g.accao === 'pesquisa' ? '<div class="tiny muted">Critérios: ' + esc(Object.entries((g.detalhe || {}).filtros || {}).filter(function (e) { return e[1] !== null && e[1] !== ''; }).map(function (e) { return e[0] + '=' + e[1]; }).join(', ')) + ' → ' + esc(g.resultados) + ' resultado(s)</div>' : '') +
            (g.accao === 'ver_foto' ? '<div class="tiny muted">' + esc((g.detalhe || {}).pasta === 'selfies-parceiros' ? 'Selfie de parceiro' : 'Selfie de passageiro') + '</div>' : '') + '</div>';
        }).join('');
      $$('#acF .chip').forEach(function (b) { b.onclick = function () { POLADM.filtro = { papel: b.dataset.p }; go('admin'); }; });
      var tq; $('#acQ').oninput = function () { var v = this.value.trim(); clearTimeout(tq); tq = setTimeout(function () { POLADM.filtro = Object.assign({}, F, { processo: v }); POLADM.acessos(body); }, 500); };
    }).catch(function (e) { body.innerHTML = '<div class="card"><p class="muted">' + esc(errMsg(e)) + '</p></div>'; });
  }
};

/* ---------------- PDF da ficha (gerado no telemóvel, sem servidor) ---------------- */
var PDFX = {
  lat1: function (s) { return String(s == null ? '' : s).normalize('NFC').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/[^\x20-\x7E\xA0-\xFF]/g, '').replace(/\s+/g, ' ').trim(); },
  text: function (f) {
    var P = f.passageiro || {}, D = f.parceiro || {}, V = f.veiculo || {}, T = f.tempos || {};
    return ['FICHA DE VIAGEM MOVAYAKO #' + f.numero + ' (confidencial)', 'Processo: ' + (COFRE.f.processo || '-') + ' | Motivo: ' + COFRE.f.motivo, 'Estado: ' + (TRIP_STATUS[f.estado] || f.estado),
      'Passageiro: ' + (P.nome || '') + ' ' + (P.telefone || ''), 'Parceiro: ' + (D.nome || '-') + ' ' + (D.telefone || ''),
      'Veículo: ' + [V.matricula, V.marca, V.modelo, V.cor].filter(Boolean).join(' '), 'Recolha: ' + ((f.recolha || {}).morada || '') + ' (' + COFRE.ll(f.recolha) + ')', 'Destino: ' + ((f.destino || {}).morada || '') + ' (' + COFRE.ll(f.destino) + ')']
      .concat(TEMPOS.filter(function (x) { return T[x[0]]; }).map(function (x) { return x[1] + ': ' + dt(T[x[0]]); }))
      .concat(['SOS: ' + (f.sos || []).length + ' | Reclamações: ' + (f.reclamacoes || []).length + ' | Pontos GPS: ' + f.percurso_pontos, 'Gerada: ' + dt(f.gerada_em)]).join('\n');
  },
  // objectos PDF mínimos: Helvetica (WinAnsi), imagens JPEG (DCTDecode), linhas
  build: function (pages, imgs) {
    var objs = [], add = function (s) { objs.push(s); return objs.length; };
    var enc = function (s) { var o = ''; for (var i = 0; i < s.length; i++) o += String.fromCharCode(s.charCodeAt(i) & 255); return o; };
    var catalog = add(null), pagesObj = add(null), f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'), f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    var imIds = imgs.map(function (im) { return add({ img: im }); });
    var xo = imIds.map(function (id, i) { return '/Im' + i + ' ' + id + ' 0 R'; }).join(' ');
    var kids = pages.map(function (content) {
      var c = add({ stream: content }); return add('<< /Type /Page /Parent ' + pagesObj + ' 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ' + f1 + ' 0 R /F2 ' + f2 + ' 0 R >> /XObject << ' + xo + ' >> >> /Contents ' + c + ' 0 R >>');
    });
    objs[catalog - 1] = '<< /Type /Catalog /Pages ' + pagesObj + ' 0 R >>';
    objs[pagesObj - 1] = '<< /Type /Pages /Kids [' + kids.map(function (k) { return k + ' 0 R'; }).join(' ') + '] /Count ' + kids.length + ' >>';
    var parts = ['%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'], offs = [], len = parts[0].length;
    objs.forEach(function (o, i) {
      var head = (i + 1) + ' 0 obj\n', body, tail = '\nendobj\n';
      if (o && o.img) body = '<< /Type /XObject /Subtype /Image /Width ' + o.img.w + ' /Height ' + o.img.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + o.img.bin.length + ' >>\nstream\n' + o.img.bin + '\nendstream';
      else if (o && o.stream != null) { var st = enc(o.stream); body = '<< /Length ' + st.length + ' >>\nstream\n' + st + '\nendstream'; }
      else body = o;
      offs.push(len); var s = head + body + tail; parts.push(s); len += s.length;
    });
    var xref = 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + offs.map(function (o) { return ('0000000000' + o).slice(-10) + ' 00000 n \n'; }).join('');
    parts.push(xref + 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root ' + catalog + ' 0 R >>\nstartxref\n' + len + '\n%%EOF');
    var all = parts.join(''), u8 = new Uint8Array(all.length); for (var i = 0; i < all.length; i++) u8[i] = all.charCodeAt(i) & 255;
    return new Blob([u8], { type: 'application/pdf' });
  },
  loadImg: function (url) {
    return fetch(url).then(function (r) { return r.arrayBuffer(); }).then(function (ab) {
      var u8 = new Uint8Array(ab), bin = ''; for (var i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
      return new Promise(function (res) { var im = new Image(); im.onload = function () { res({ bin: bin, w: im.naturalWidth, h: im.naturalHeight }); }; im.onerror = function () { res(null); }; im.src = URL.createObjectURL(new Blob([u8], { type: 'image/jpeg' })); });
    }).catch(function () { return null; });
  },
  export: function (f) {
    var ids = Object.keys(S.fichaFotos || {});
    toast('A preparar o PDF…');
    Promise.all(ids.map(function (id) { return PDFX.loadImg(S.fichaFotos[id]).then(function (x) { return x ? { id: id, im: x } : null; }); })).then(function (ims) {
      ims = ims.filter(Boolean);
      var L = PDFX.lat1, pages = [], cur = '', y = 800;
      var esc2 = function (s) { return L(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)'); };
      var newPage = function () { if (cur) pages.push(cur); cur = '0.9 0.0 0.14 rg 0 822 595 20 re f 1 1 1 rg BT /F2 10 Tf 40 828 Td (MOVAYAKO - FICHA DE VIAGEM - CONFIDENCIAL) Tj ET 0 0 0 rg\n'; y = 800; };
      var line = function (txt, bold, size) {
        size = size || 10; var maxc = Math.floor(515 / (size * 0.5)), s = L(txt), chunks = [];
        while (s.length > maxc) { var k = s.lastIndexOf(' ', maxc); if (k < 20) k = maxc; chunks.push(s.slice(0, k)); s = s.slice(k).trim(); } chunks.push(s);
        chunks.forEach(function (c) { if (y < 50) newPage(); cur += 'BT /' + (bold ? 'F2' : 'F1') + ' ' + size + ' Tf 40 ' + y + ' Td (' + esc2(c) + ') Tj ET\n'; y -= size + 4; });
      };
      var P = f.passageiro || {}, D = f.parceiro || {}, V = f.veiculo || {}, T = f.tempos || {};
      newPage();
      line('Viagem #' + f.numero + ' - ' + (TRIP_STATUS[f.estado] || f.estado), true, 16); y -= 4;
      line('Processo: ' + (COFRE.f.processo || '-') + '   Motivo: ' + COFRE.f.motivo);
      if (f.preservada) line('Preservada para investigação desde ' + dt(f.preservada.em) + (f.preservada.processo ? ' (' + f.preservada.processo + ')' : ''));
      line('Gerada: ' + dt(f.gerada_em) + '   Acessos registados a esta viagem: ' + f.acessos_anteriores); y -= 6;
      // selfies abertas
      if (ims.length) {
        var x0 = 40; ims.forEach(function (o, i) { var w = 110, h = Math.round(w * o.im.h / o.im.w); if (h > 150) { h = 150; w = Math.round(h * o.im.w / o.im.h); } cur += 'q ' + w + ' 0 0 ' + h + ' ' + x0 + ' ' + (y - h) + ' cm /Im' + i + ' Do Q\n';
          cur += 'BT /F1 8 Tf ' + x0 + ' ' + (y - h - 10) + ' Td (' + esc2(o.id === 'fP' ? 'Passageiro' : 'Parceiro') + ') Tj ET\n'; x0 += w + 14; });
        y -= 175;
      } else line('(Selfies não incluídas: abra-as na ficha antes de exportar - cada abertura fica registada.)');
      line('PASSAGEIRO', true, 12); line('Nome: ' + (P.nome || '') + '   Telefone: ' + (P.telefone || '')); line('Conta criada: ' + dt(P.conta_criada) + '   Viagens: ' + P.viagens); y -= 4;
      line('PARCEIRO E VEÍCULO', true, 12);
      if (f.parceiro) { line('Nome: ' + D.nome + '   Telefone: ' + D.telefone); line('BI: ' + (D.bi || '-') + '   Carta: ' + (D.carta || '-') + '   Estado: ' + D.estado); }
      if (f.veiculo) line('Matrícula: ' + V.matricula + '   Veículo: ' + [V.marca, V.modelo, V.ano].filter(Boolean).join(' ') + '   Cor: ' + (V.cor || '-')); y -= 4;
      line('PERCURSO', true, 12);
      line('Recolha: ' + ((f.recolha || {}).morada || '') + ' (' + COFRE.ll(f.recolha) + ')'); line('Destino: ' + ((f.destino || {}).morada || '') + ' (' + COFRE.ll(f.destino) + ')');
      TEMPOS.forEach(function (x) { if (T[x[0]]) line(x[1] + ': ' + dt(T[x[0]])); });
      // desenho do percurso (linha GPS) numa caixa
      var pts = (f.percurso || []).map(function (p) { return [+p[0], +p[1]]; }), all = pts.concat([[(f.recolha || {}).lat, (f.recolha || {}).lon], [(f.destino || {}).lat, (f.destino || {}).lon]]).filter(function (p) { return p[0] != null; });
      if (all.length >= 2) {
        if (y < 260) newPage();
        var bx = 40, bw = 515, bh = 200, by = y - bh - 6;
        var la = all.map(function (p) { return p[0]; }), lo = all.map(function (p) { return p[1]; }), mnA = Math.min.apply(0, la), mxA = Math.max.apply(0, la), mnO = Math.min.apply(0, lo), mxO = Math.max.apply(0, lo);
        var k = Math.cos(((mnA + mxA) / 2) * Math.PI / 180), sx = (mxO - mnO) * k || 1e-4, sy = (mxA - mnA) || 1e-4, sc = Math.min((bw - 30) / sx, (bh - 30) / sy);
        var X = function (p) { return (bx + bw / 2 + ((p[1] - (mnO + mxO) / 2) * k) * sc).toFixed(1); }, Y = function (p) { return (by + bh / 2 + (p[0] - (mnA + mxA) / 2) * sc).toFixed(1); };
        cur += '0.95 0.95 0.95 rg ' + bx + ' ' + by + ' ' + bw + ' ' + bh + ' re f 0 0 0 rg\n';
        if (pts.length > 1) cur += '0.9 0 0.14 RG 2.5 w ' + pts.map(function (p, i) { return X(p) + ' ' + Y(p) + (i ? ' l' : ' m'); }).join(' ') + ' S\n';
        [[f.recolha, 'A', '0.05 0.6 0.3'], [f.destino, 'B', '0.9 0 0.14']].forEach(function (m) { if (!m[0] || m[0].lat == null) return; var p = [m[0].lat, m[0].lon]; cur += m[2] + ' rg ' + (X(p) - 5) + ' ' + (Y(p) - 5) + ' 10 10 re f 1 1 1 rg BT /F2 8 Tf ' + (X(p) - 3) + ' ' + (Y(p) - 3) + ' Td (' + m[1] + ') Tj ET 0 0 0 rg\n'; });
        cur += 'BT /F1 7 Tf ' + (bx + 4) + ' ' + (by + 4) + ' Td (' + esc2('Percurso GPS: ' + f.percurso_pontos + ' pontos (linha vermelha). A = recolha, B = destino. Norte para cima.') + ') Tj ET\n';
        y = by - 14;
      }
      [['SOS', f.sos, function (s) { return dt(s.em) + ' - ' + s.por + ' - ' + (s.mensagem || '') + ' (' + COFRE.ll(s) + ')'; }], ['RECLAMAÇÕES', f.reclamacoes, function (c) { return '#' + c.numero + ' ' + dt(c.em) + ' ' + c.categoria + ' - ' + (c.descricao || ''); }],
       ['INCIDENTES', f.incidentes, function (c) { return '#' + c.numero + ' ' + c.tipo + ' ' + dt(c.em) + ' - ' + (c.descricao || ''); }], ['MENSAGENS', f.mensagens, function (m) { return dt(m.em) + ' ' + (m.de === 'motorista' ? 'Parceiro' : 'Passageiro') + ': ' + m.texto; }]]
        .forEach(function (s) { y -= 4; line(s[0] + ' (' + (s[1] || []).length + ')', true, 12); (s[1] || []).forEach(function (x) { line(s[2](x)); }); });
      y -= 8; line('Documento gerado na app MOVAYAKO para uso exclusivo na investigação indicada. A consulta ficou registada.', false, 8);
      pages.push(cur);
      var blob = PDFX.build(pages, ims.map(function (o) { return o.im; })), name = 'MOVAYAKO-ficha-' + f.numero + '-' + (COFRE.f.processo || 'interno').replace(/[^A-Za-z0-9-]+/g, '_') + '.pdf';
      PDFX.last = blob;
      if (IS_APK && NATIVE && !NATIVE.saveFile) { modal('<h2>PDF pronto</h2><p class="small">Nesta versão do APK o PDF não pode ser guardado directamente. Abra a MOVAYAKO no Chrome (' + esc(UPD.remote()) + ') com a mesma conta para descarregar, ou partilhe o resumo em texto.</p><div class="row"><button class="btn ghost" id="mNo">Fechar</button><button class="btn" id="mTx">Partilhar texto</button></div>', function (m) { $('#mNo', m).onclick = closeModal; $('#mTx', m).onclick = function () { closeModal(); shareText(PDFX.text(f)); }; }); return; }
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { a.remove(); }, 1000);
      toast('PDF descarregado: ' + name);
    });
  }
};

/* ================= 1.1.3: estilos do mapa — Normal · Satélite · 3D =================
 * Normal  = OpenFreeMap (como antes).
 * 3D      = o mesmo mapa OpenFreeMap inclinado, com os edifícios do OpenStreetMap em relevo (camada fill-extrusion);
 *           dois dedos rodam/inclinam; bússola para voltar ao norte. Grátis (OpenFreeMap, uso comercial permitido).
 * Satélite= imagem aérea real + nomes das ruas e lugares (OpenFreeMap/OSM) por cima.
 *           A imagem precisa de CHAVE de um fornecedor que permita uso comercial (não há nenhum grátis sem chave que o permita):
 *             • Esri (ArcGIS Location Platform): conta grátis, 2 000 000 mosaicos/mês grátis, uso comercial permitido, «Powered by Esri».
 *             • MapTiler (plano Flex pago; o plano grátis é só não-comercial).
 *           Chave em config.js (satelliteProvider/satelliteKey) OU na tabela mv_config_app (satelite_fornecedor / satelite_chave),
 *           sem publicar app nova. Sem chave → o botão Satélite explica e o mapa fica em Normal.
 * A escolha fica guardada neste telemóvel (localStorage mv_mapStyle). */
var MAPST = {
  OPTS: [['normal', 'Normal', '🗺️'], ['satelite', 'Satélite', '🛰️'], ['3d', '3D', '🏙️']],
  base: {},   // estilos OpenFreeMap em JSON (para montar o híbrido satélite)
  pref: function () { var p = LS.get('mapStyle', 'normal'); return MAPST.OPTS.some(function (o) { return o[0] === p; }) ? p : 'normal'; },
  sat: function () {   // { provider, key } ou null
    var r = LS.get('rcfg', null) || {}, prov = String(r.satelite_fornecedor || CFG.satelliteProvider || '').toLowerCase(), key = String(r.satelite_chave || CFG.satelliteKey || '');
    if (!key || ['esri', 'maptiler'].indexOf(prov) < 0) return null;
    return { provider: prov, key: key };
  },
  effective: function () { var p = MAPST.pref(); if (p === 'satelite' && (!MAPST.sat() || !MAPST.base.light)) return 'normal'; return p; },
  baseUrl: function () { return THEME.dark() ? CFG.mapStyleDark : CFG.mapStyleLight; },
  init: function () {   // guarda o estilo base em JSON (precisa dele para o satélite logo ao abrir o mapa)
    var c = LS.get('ofmStyle', null); if (c && c.layers) MAPST.base.light = c;
    fetch(CFG.mapStyleLight).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (j && j.layers) { MAPST.base.light = j; try { LS.set('ofmStyle', j); } catch (e) {} }
    }).catch(function () {});
  },
  // estilo para o new maplibregl.Map
  style: function () {
    var p = MAPST.effective();
    if (p === 'satelite') return MAPST.satStyle();
    return MAPST.baseUrl();
  },
  satTiles: function (s) {
    if (s.provider === 'esri') return { tiles: ['https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=' + encodeURIComponent(s.key)], tileSize: 256, maxzoom: 19,
      attribution: 'Powered by <a href="https://www.esri.com">Esri</a> | Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community' };
    return { tiles: ['https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}.jpg?key=' + encodeURIComponent(s.key)], tileSize: 512, maxzoom: 20,
      attribution: '<a href="https://www.maptiler.com/copyright/">© MapTiler</a> <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>' };
  },
  satStyle: function () {
    var b = MAPST.base.light, s = MAPST.sat(), t = MAPST.satTiles(s);
    var src = {}; Object.keys(b.sources).forEach(function (k) { if (k !== 'ne2_shaded') src[k] = b.sources[k]; });
    src.mv_sat = { type: 'raster', tiles: t.tiles, tileSize: t.tileSize, maxzoom: t.maxzoom, attribution: t.attribution };
    var layers = [{ id: 'mv-sat', type: 'raster', source: 'mv_sat', paint: { 'raster-fade-duration': 150 } }];
    b.layers.forEach(function (l) {
      if (l.source !== 'openmaptiles') return;
      if (l.type === 'symbol') {   // nomes de ruas, bairros, lugares: texto branco com contorno escuro sobre a imagem
        var c = JSON.parse(JSON.stringify(l)); c.paint = c.paint || {};
        if (c.layout && c.layout['text-field']) { c.paint['text-color'] = '#ffffff'; c.paint['text-halo-color'] = 'rgba(0,0,0,0.85)'; c.paint['text-halo-width'] = 1.6; }
        layers.push(c);
      } else if (l.type === 'line' && l['source-layer'] === 'transportation' && /motorway|trunk|primary|secondary/.test(l.id) && !/casing/.test(l.id)) {
        var r = JSON.parse(JSON.stringify(l)); r.paint = r.paint || {}; r.paint['line-opacity'] = 0.35; layers.push(r);
      }
    });
    return { version: 8, name: 'MOVAYAKO satélite', sources: src, glyphs: b.glyphs, sprite: b.sprite, layers: layers };
  },
  // depois de o mapa existir: 3D, rotação, botão de estilos
  attach: function (m, el) {
    var apply = function () {
      var p = MAPST.effective();
      el.classList.toggle('mv-real', p !== 'normal');
      if (p === '3d') {
        MAPST.add3d(m);
        m.dragRotate.enable(); m.touchZoomRotate.enableRotation(); m.touchPitch.enable();
        if (m.getPitch() < 30) m.easeTo({ pitch: 55, duration: 0 });
        if (!MAPST.nav) { MAPST.nav = new maplibregl.NavigationControl({ showZoom: false, visualizePitch: true }); }
        try { m.addControl(MAPST.nav, 'top-right'); } catch (e) {}
      } else {
        if (MAPST.nav) { try { m.removeControl(MAPST.nav); } catch (e) {} }
        m.dragRotate.disable(); m.touchZoomRotate.disableRotation(); m.touchPitch.disable();
        if (m.getPitch() || m.getBearing()) m.jumpTo({ pitch: 0, bearing: 0 });
      }
    };
    m.on('style.load', function () {
      apply();
      // repor o que a app desenhou (linhas do percurso, nomes de lugares) quando o estilo muda
      if (MAPST.switching) {
        MAPST.switching = false;
        var gl = MAPV.glLines || {}; MAPV.glLines = {};
        Object.keys(gl).forEach(function (k) { MAPV.line(k, gl[k][0], gl[k][1]); });
        try { LUG.mapLabels(m); } catch (e) {}
      }
    });
    MAPST.button(m, el);
    if (MAPST.pref() === 'satelite' && !MAPST.sat() && !MAPST.warned) { MAPST.warned = true; setTimeout(function () { toast('Satélite ainda não está activo (falta a chave do fornecedor). A mostrar o mapa Normal.', true); }, 800); }
  },
  add3d: function (m) {
    if (!m.getSource('openmaptiles')) return;
    var has = (m.getStyle().layers || []).some(function (l) { return l.type === 'fill-extrusion'; });
    if (has) { (m.getStyle().layers || []).forEach(function (l) { if (l.type === 'fill-extrusion') try { m.setLayoutProperty(l.id, 'visibility', 'visible'); } catch (e) {} }); return; }
    var before = (m.getStyle().layers || []).filter(function (l) { return l.type === 'symbol'; })[0];
    m.addLayer({ id: 'mv-3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 14,
      paint: { 'fill-extrusion-color': THEME.dark() ? '#3a3f48' : '#d9d3c7', 'fill-extrusion-opacity': 0.85,
               'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0] } }, before && before.id);
  },
  set: function (p) {
    if (p === 'satelite' && !MAPST.sat()) {
      modal('<h2>🛰️ Satélite</h2><p class="small">A imagem de satélite precisa de uma chave de um fornecedor que permita uso comercial. A MOVAYAKO ainda não a configurou, por isso o mapa continua em <b>Normal</b>.</p><p class="tiny muted">Para o gestor: chave Esri (ArcGIS Location Platform, 2 milhões de mosaicos/mês grátis) em mv_config_app → satelite_fornecedor = "esri", satelite_chave = "…".</p><button class="btn" id="mOk">Entendi</button>', function (mm) { $('#mOk', mm).onclick = closeModal; });
      return;
    }
    if (p === 'satelite' && !MAPST.base.light) { toast('Sem ligação ao servidor do mapa. Tente de novo.', true); return; }
    LS.set('mapStyle', p);
    var m = MAPV.m; if (!m || MAPV.kind !== 'gl') return;
    MAPST.switching = true;
    m.setStyle(MAPST.style(), { diff: false });
    MAPST.paintBtn();
  },
  button: function (m, el) {
    var wrap = el.closest('.mapwrap'), host = wrap && wrap.querySelector('.fabs');
    var b = document.createElement('button'); b.className = 'icon-btn mst-btn'; b.id = 'bMapSt'; b.setAttribute('aria-label', 'Tipo de mapa');
    if (host) host.insertBefore(b, host.firstChild); else { b.classList.add('mst-float'); el.appendChild(b); }
    b.onclick = function (e) { e.stopPropagation(); MAPST.menu(b); };
    MAPST.paintBtn();
  },
  paintBtn: function () { var p = MAPST.effective(), o = MAPST.OPTS.filter(function (x) { return x[0] === p; })[0]; $$('.mst-btn').forEach(function (b) { b.textContent = o[2]; b.title = 'Mapa: ' + o[1]; }); },
  menu: function (b) {
    var old = $('#mstMenu'); if (old) { old.remove(); return; }
    var cur = MAPST.effective(), r = b.getBoundingClientRect(), d = document.createElement('div');
    d.id = 'mstMenu'; d.className = 'mst-menu';
    d.innerHTML = '<b>Tipo de mapa</b>' + MAPST.OPTS.map(function (o) {
      var off = o[0] === 'satelite' && !MAPST.sat();
      return '<button data-st="' + o[0] + '" class="' + (cur === o[0] ? 'on' : '') + (off ? ' off' : '') + '"><i class="mst-pv mst-' + o[0] + '"></i><span>' + o[1] + (off ? '<small>precisa de chave</small>' : o[0] === '3d' ? '<small>2 dedos: rodar</small>' : '') + '</span></button>';
    }).join('');
    document.body.appendChild(d);
    d.style.top = Math.max(10, Math.min(innerHeight - d.offsetHeight - 10, r.top - 8)) + 'px'; d.style.right = (innerWidth - r.left + 8) + 'px';
    $$('button', d).forEach(function (x) { x.onclick = function () { d.remove(); MAPST.set(x.dataset.st); }; });
    setTimeout(function () { document.addEventListener('click', function f(e) { if (!d.contains(e.target)) { d.remove(); document.removeEventListener('click', f); } }); }, 0);
  },
  onError: function (e) {   // chave errada/expirada: avisa uma vez e volta ao Normal
    var u = e && e.source && e.source.tiles ? e.source.tiles[0] : (e && e.tile && e.tile.tileID ? '' : '');
    var msg = String(e && e.error && (e.error.message || e.error.status) || '');
    if (MAPST.effective() === 'satelite' && /(401|403|499|498|Unauthorized|Forbidden|token)/i.test(msg) && !MAPST.badKey) {
      MAPST.badKey = true; toast('A chave do satélite foi recusada. A voltar ao mapa Normal.', true); LS.set('mapStyle', 'normal');
      if (MAPV.m) { MAPST.switching = true; MAPV.m.setStyle(MAPST.style(), { diff: false }); MAPST.paintBtn(); }
    }
    return u;
  }
};
MAPST.init();

/* ================= 1.1.3: «Mais próximos» — veículos livres por ordem (1, 2, 3…) e escolha do parceiro =================
 * Ordem: tempo estimado até à partida = distância em linha recta × 1,3 ÷ velocidade média da categoria (sem servidor de rotas;
 * se no futuro houver tempo por estrada no servidor, usa-o — campo «eta_s»). O telefone do parceiro NUNCA aparece antes de aceitar.
 * Escolher um veículo: o pedido vai PRIMEIRO a esse parceiro (toca no telemóvel dele); se recusar ou não responder,
 * o servidor passa automaticamente ao seguinte mais próximo da MESMA categoria e a app avisa o passageiro.
 * «Pedir» sem escolher = como antes (o mais próximo automaticamente). */
var NEAR = {
  list: [], ranks: {}, pick: null, pref: {}, open: false, FIL: [['all', 'Todos'], ['mova_car', 'Carro'], ['mova_moto', 'Moto'], ['mova_txopela', 'Txopela']],
  point: function () { return S.pickup || (MAPV.m ? MAPV.center() : null) || S.me; },
  etaMin: function (x, p) {
    if (x.raw && x.raw.eta_s) return Math.max(1, Math.round(x.raw.eta_s / 60));
    var d = haversine(p, x.to) * 1.3, v = ((CAT[x.c] || CAT.mova_car).speed || 25) / 3.6;
    return Math.max(1, Math.round(d / v / 60));
  },
  update: function () {
    var p = NEAR.point(); if (!p) return;
    var f = S.vfilter || 'all';
    NEAR.list = Object.keys(FLEET.v).map(function (k) { var x = FLEET.v[k]; return { k: k, x: x, d: Math.round(haversine(p, x.to)), eta: NEAR.etaMin(x, p) }; })
      .filter(function (o) { return f === 'all' || o.x.c === f; })
      .sort(function (a, b) { return (a.x.raw && a.x.raw.eta_s || a.d * 1.3 / ((CAT[a.x.c] || CAT.mova_car).speed / 3.6)) - (b.x.raw && b.x.raw.eta_s || b.d * 1.3 / ((CAT[b.x.c] || CAT.mova_car).speed / 3.6)); });
    NEAR.ranks = {}; NEAR.list.forEach(function (o, i) { NEAR.ranks[o.k] = i + 1; });
    if (NEAR.pick && !FLEET.v[NEAR.pick.k]) { toast((NEAR.pick.nome || 'O parceiro') + ' já não está disponível. Escolha outro ou toque em «Pedir».', true); NEAR.pick = null; if (S.pstate === 'route' && typeof renderQuotes === 'function') renderQuotes(); }
    var b = $('#nearBtn'); if (b) { b.querySelector('b').textContent = NEAR.list.length; b.classList.toggle('none', !NEAR.list.length); }
    if (NEAR.open) NEAR.drawList();
  },
  badge: function (k) { return S.screen === 'passageiro' && S.pstate !== 'route' ? NEAR.ranks[k] : null; },
  btnHtml: function () { return '<button class="near-btn" id="nearBtn" aria-label="Mais próximos">🚗 Mais próximos <b>0</b></button>'; },
  bindBtn: function () { if ($('#nearBtn')) $('#nearBtn').onclick = function () { NEAR.show(); }; },
  fmtD: function (m) { return m < 1000 ? Math.round(m / 10) * 10 + ' m' : (m / 1000).toFixed(1).replace('.', ',') + ' km'; },
  show: function () {
    var old = $('#nearSheet'); if (old) old.remove();
    var el = document.createElement('div'); el.className = 'near-sheet'; el.id = 'nearSheet';
    el.innerHTML = '<div class="near-box"><div class="grab"><i></i></div><div class="row" style="align-items:center"><h2 class="grow" style="margin:0">Mais próximos</h2><button class="icon-btn" id="nearX" aria-label="Fechar">✕</button></div>' +
      '<p class="tiny muted" style="margin:2px 0 8px">Do mais perto para o mais longe (tempo estimado até si). Toque num veículo para o escolher; ou feche e use «Pedir» — vai o mais próximo.</p>' +
      '<div class="chips one" id="nearF">' + NEAR.FIL.map(function (f) { return '<button class="chip ' + ((S.vfilter || 'all') === f[0] ? 'on' : '') + '" data-nf="' + f[0] + '">' + f[1] + '</button>'; }).join('') + '</div>' +
      '<div class="near-list" id="nearList"></div></div>';
    document.body.appendChild(el); NEAR.open = true;
    var close = function () { NEAR.open = false; el.remove(); };
    $('#nearX').onclick = close; el.onclick = function (e) { if (e.target === el) close(); };
    // deslizar para baixo fecha
    var box = el.querySelector('.near-box'), y0 = null;
    box.querySelector('.grab').addEventListener('touchstart', function (e) { y0 = e.touches[0].clientY; }, { passive: true });
    box.querySelector('.grab').addEventListener('touchend', function (e) { if (y0 != null && e.changedTouches[0].clientY - y0 > 60) close(); y0 = null; });
    $$('[data-nf]', el).forEach(function (b) {
      b.onclick = function () { S.vfilter = b.dataset.nf; $$('[data-nf]', el).forEach(function (x) { x.classList.toggle('on', x === b); }); $$('#vf .chip').forEach(function (x) { x.classList.toggle('on', x.dataset.f === S.vfilter); }); NEAR.update(); NEAR.drawList(); };
    });
    NEAR.update(); NEAR.drawList();
  },
  drawList: function () {
    var l = $('#nearList'); if (!l) return;
    if (!NEAR.list.length) { l.innerHTML = '<div class="card center"><p class="muted">Sem veículos livres perto' + (S.vfilter && S.vfilter !== 'all' ? ' nesta categoria' : '') + ' agora.</p></div>'; return; }
    l.innerHTML = NEAR.list.map(function (o, i) {
      var x = o.x, r = x.raw || {}, on = NEAR.pick && NEAR.pick.k === o.k;
      return '<button class="near-item ' + (on ? 'on' : '') + '" data-nk="' + esc(o.k) + '"><span class="near-rank">' + (i + 1) + '</span>' +
        '<span class="near-ic">' + VEH.html(x.c, x.cor, '', 'ct').replace('class="mk-v ', 'class="mk-v ct ') + '</span>' +
        '<span class="grow near-tx"><b>' + esc(r.mm || (CAT[x.c] || {}).nome || '') + '</b><small>' + VEH.swatch(x.c, x.cor) + esc(x.cor || '—') + ' · <span class="plate sm">' + esc(x.p || '—') + '</span></small>' +
        '<small>' + esc(r.nome || 'Parceiro') + (r.av ? ' · ★ ' + Number(r.av).toFixed(1).replace('.', ',') : ' · novo') + '</small></span>' +
        '<span class="near-eta"><b>' + o.eta + ' min</b><small>' + NEAR.fmtD(o.d) + '</small><small class="near-pr">' + PRICE.label(x.c) + '</small></span></button>';
    }).join('');
    $$('[data-nk]', l).forEach(function (b) { b.onclick = function () { NEAR.choose(b.dataset.nk); }; });
  },
  choose: function (k) {
    var x = FLEET.v[k]; if (!x) return;
    var r = x.raw || {};
    NEAR.pick = { k: k, c: x.c, p: x.p, nome: r.nome || 'o parceiro', mm: r.mm, cor: x.cor };
    S.cat = x.c; LS.set('cat', S.cat);
    var s = $('#nearSheet'); if (s) s.remove(); NEAR.open = false;
    toast('Escolheu ' + NEAR.pick.nome + ' (' + (x.p || '') + '). ' + (S.pstate === 'route' ? 'Toque em «Pedir».' : 'Indique o destino e toque em «Pedir».'));
    if (S.pstate === 'route' && typeof renderQuotes === 'function') renderQuotes();
    else if (!S.dest && typeof openSearch === 'function') setTimeout(function () { try { openSearch('dest'); } catch (e) {} }, 600);
  },
  reqHtml: function () {
    var p = NEAR.pick; if (!p) return '';
    if (p.c !== S.cat) return '<div class="near-pick off" id="nearPick">Escolheu ' + esc(p.nome) + ' (' + esc((CAT[p.c] || {}).nome || '') + '), mas mudou para ' + esc(CAT[S.cat].nome) + ': vai o mais próximo. <a href="#" id="nearPickX">Anular escolha</a></div>';
    return '<div class="near-pick" id="nearPick"><span>⭐ Pedido vai primeiro a <b>' + esc(p.nome) + '</b> · ' + esc([p.mm, p.cor].filter(Boolean).join(' ')) + ' · <span class="plate sm">' + esc(p.p || '') + '</span></span>' +
      '<small>Se não aceitar em ~20 s, passa sozinho ao seguinte mais próximo.</small><a href="#" id="nearPickX">Anular — pedir ao mais próximo</a></div>';
  },
  reqBind: function (redraw) { if ($('#nearPickX')) $('#nearPickX').onclick = function (e) { e.preventDefault(); NEAR.pick = null; redraw(); }; },
  sent: function (r) { if (r && r.preferido) NEAR.pref[r.id] = { est: r.preferido.estado, info: r.preferido, t: Date.now() }; NEAR.pick = null; },
  fast: function (t) { var p = NEAR.pref[t.id]; return p && ['recusou', 'sem_resposta', 'indisponivel'].indexOf(p.est) >= 0 && Date.now() - p.t < 20000; },
  prefHtml: function (t) {
    var p = NEAR.pref[t.id]; if (!p || !p.info) return '';
    var n = esc(p.info.nome || 'o parceiro'), pl = esc(p.info.matricula || '');
    if (p.est === 'a_tocar') return '<div class="near-pick ring" id="prefSt">🔔 A tocar no telemóvel de <b>' + n + '</b> (<span class="plate sm">' + pl + '</span>)' + (p.info.segundos ? ' · ' + p.info.segundos + ' s' : '') + '</div>';
    if (p.est === 'aceitou') return '';
    var why = p.est === 'recusou' ? n + ' não pôde aceitar' : p.est === 'sem_resposta' ? n + ' não respondeu a tempo' : n + ' já não estava disponível';
    return '<div class="near-pick off" id="prefSt">↪️ ' + why + '. Enviámos ao seguinte mais próximo da mesma categoria.</div>';
  },
  prefPoll: function (t, render) {
    var p = NEAR.pref[t.id];
    if (!p || p.est === 'aceitou' || (t.status !== 'procura_motorista' && t.status !== 'solicitada')) return;
    if (p.est !== 'a_tocar' && Date.now() - p.t > 60000) return;
    API.rpcOpt('app_viagem_preferido', { p_trip_id: t.id }, null).then(function (r) {
      if (!r) return;
      var was = p.est; p.info = r; p.est = r.estado;
      if (was === 'a_tocar' && r.estado !== was) {
        p.t = Date.now();
        if (r.estado !== 'aceitou') { toast('↪️ ' + (r.nome || 'O parceiro') + (r.estado === 'recusou' ? ' não pôde aceitar' : r.estado === 'sem_resposta' ? ' não respondeu a tempo' : ' já não está disponível') + '. A enviar ao seguinte mais próximo…'); try { if (navigator.vibrate) navigator.vibrate(150); } catch (e) {} }
        if (S.screen === 'viagem' && render) { try { API.rpcOpt('app_dispatch_trip', { p_trip_id: t.id }, null).catch(function () {}); } catch (e) {} render(); }
      } else if (S.screen === 'viagem' && $('#prefSt')) { var d = document.createElement('div'); d.innerHTML = NEAR.prefHtml(t); if (d.firstChild) $('#prefSt').replaceWith(d.firstChild); }
    }).catch(function () {});
  }
};

/* ================= MOVAYAKO 1.1.4 — carteira do parceiro, pagamentos da taxa, convites, partilha ao vivo, «Cheguei bem», receitas (gestor) =================
 * O passageiro vê UM preço (o servidor já soma a taxa fixa da plataforma). O parceiro vê o SEU valor («Recebe»); a taxa por viagem nunca aparece.
 * WALLET   ecrã «Carteira e ganhos» do parceiro (saldo a entregar / a receber, como pagar, registar pagamento, viagens, movimentos), aviso e bloqueio
 * PAYINFO  instruções de pagamento digital do passageiro (número da MOVAYAKO quando configurado)
 * INVITE   «Convidar amigos» (código, link, WhatsApp/estado), «Tenho um código», aplicação automática do código vindo do link (?c=)
 * LIVESHARE  link de acompanhamento ao vivo da viagem (família) + página pública ?seguir=<token>
 * SAFECARD   cartão «Viagem segura ✔» (imagem) para partilhar depois de chegar
 * REV      separador «💰 Receitas» na administração (taxas por dia/mês/categoria/parceiro, devido vs pago, pagamentos por confirmar, tarifas, definições) */

/* ---------------- preços (estimativa local igual à regra do servidor) ---------------- */
var PRICE = {
  tariff: function (cat) { var c = (S.pickup && CITY.at(S.pickup)) || (S.me && CITY.at(S.me)); return CITY.tariff(c ? c.code : 'CHIMOIO', cat); },
  // preço mínimo que o passageiro paga (valor mínimo do parceiro + taxa da plataforma) — sem mostrar a taxa
  desde: function (cat) { var t = PRICE.tariff(cat); return t ? Math.round(+t.minimum_fare) + Math.round(+(t.booking_fee || 0)) : null; },
  forCat: function (cat) {
    var q = (S.quotes || []).filter(function (x) { return x.category_code === cat && !x.error; })[0];
    if (q && S.pstate === 'route') return { v: +q.total_fare, exact: true };
    if (S.route && S.pstate === 'route') { var c = CITY.at(S.pickup); return { v: CITY.estimate(c ? c.code : 'CHIMOIO', cat, S.route.distance_m, S.route.duration_s), exact: false }; }
    var d = PRICE.desde(cat); return d ? { v: d, desde: true } : null;
  },
  label: function (cat) { var p = PRICE.forCat(cat); if (!p || p.v == null) return ''; return (p.desde ? 'desde ' : (p.exact ? '' : '≈ ')) + mzn(p.v); }
};

/* ---------------- carteira do parceiro ---------------- */
var WALLET = {
  data: null,
  load: function () { return API.rpcOpt('app_parceiro_carteira', {}, null).then(function (w) { WALLET.data = w; return w; }); },
  bannerHtml: function () {
    var w = WALLET.data; if (!w || !w.bloqueio_activo || w.estado === 'ok') return '';
    if (w.estado === 'bloqueado') return '<button class="safe-tip red wallet-tip" id="wTip">⛔ Tem <b>' + mzn(w.a_entregar) + '</b> por entregar à MOVAYAKO (limite ' + mzn(w.limite) + '). Pague e registe o pagamento para voltar a ficar online. <u>Abrir carteira</u></button>';
    return '<button class="safe-tip warn wallet-tip" id="wTip">⚠️ Tem <b>' + mzn(w.a_entregar) + '</b> por entregar à MOVAYAKO. Ao passar ' + mzn(w.limite) + ' deixa de poder ficar online. <u>Pagar agora</u></button>';
  },
  bindBanner: function () { if ($('#wTip')) $('#wTip').onclick = function () { go('ganhos'); }; },
  isDebt: function (e) { return !!e && ((e.body && e.body.hint === 'MV_DIVIDA') || /por entregar à MOVAYAKO/i.test(e.message || '')); },
  blockModal: function (e) {
    modal('<h2>⛔ Ainda não pode ficar online</h2><p class="small">' + esc(e.message || '') + '</p><div style="height:10px"></div><button class="btn" id="mPay">💳 Pagar e registar</button><button class="btn ghost" id="mNo" style="margin-top:8px">Fechar</button>', function (m) {
      $('#mNo', m).onclick = closeModal; $('#mPay', m).onclick = function () { closeModal(); go('ganhos'); };
    });
  },
  num: function (n) { return String(n || '').replace(/^\+?258/, '').replace(/(\d{2})(\d{3})(\d{4})/, '$1 $2 $3'); },
  copy: function (txt) { try { navigator.clipboard.writeText(txt).then(function () { toast('Copiado: ' + txt); }, function () { toast(txt); }); } catch (e) { toast(txt); } },
  EST: { pendente: ['À espera de confirmação', 'y'], confirmado: ['Confirmado', 'ok'], rejeitado: ['Rejeitado', 'red'] },
  screen: function () {
    page('Carteira e ganhos', function () { go('parceiro'); }, '<div class="spinner dk" style="margin:30px auto;display:block"></div>');
    WALLET.load().then(function (w) {
      if (!w) return API.rpc('app_driver_earnings').then(function () { $('#pg').innerHTML = '<div class="card">O servidor ainda não tem a carteira 1.1.4.</div>'; });
      var cp = w.como_pagar || {}, g = w.ganhos || {}, nums = [];
      if (cp.mpesa) nums.push(['M-Pesa', cp.mpesa]); if (cp.emola) nums.push(['e-Mola', cp.emola]);
      var big = w.a_entregar > 0 ? ['A entregar à MOVAYAKO', w.a_entregar, w.estado === 'bloqueado' ? 'red' : (w.estado === 'aviso' ? 'warn' : '')] : (w.a_receber > 0 ? ['A receber da MOVAYAKO', w.a_receber, 'ok'] : ['Tudo em dia', 0, 'ok']);
      var h = '<div class="wallet w114 ' + big[2] + '"><div class="small">' + big[0] + '</div><div class="big">' + mzn(big[1]) + '</div>' +
        (w.bloqueio_activo ? '<div class="small">Limite para ficar online: ' + mzn(w.limite) + (w.estado === 'bloqueado' ? ' · <b>bloqueado</b>' : '') + '</div>' : '') +
        (w.viagens_sem_taxa ? '<div class="small">🎁 ' + nv(w.viagens_sem_taxa, 'viagem sem desconto da MOVAYAKO', 'viagens sem desconto da MOVAYAKO') + '</div>' : '') + '</div>' +
        '<div class="earn"><div><b>' + mzn((g.hoje || {}).recebe || 0) + '</b><span>Hoje · ' + nv((g.hoje || {}).viagens || 0, 'viagem', 'viagens') + '</span></div><div><b>' + mzn((g.semana || {}).recebe || 0) + '</b><span>Semana</span></div><div><b>' + mzn((g.mes || {}).recebe || 0) + '</b><span>Este mês</span></div></div>' +
        '<p class="tiny muted" style="margin:-4px 0 12px">Valores que ficam para si.</p>';
      if (w.a_entregar > 0 || (w.pagamentos || []).some(function (p) { return p.estado === 'pendente'; })) {
        h += '<div class="card"><h3>💳 Como pagar</h3>' +
          (nums.length ? nums.map(function (n) { return '<div class="kv"><span>' + n[0] + '</span><span><b>' + esc(WALLET.num(n[1])) + '</b> <button class="chip sm" data-cp="' + esc(n[1]) + '">Copiar</button></span></div>'; }).join('') +
              (cp.titular ? '<div class="kv"><span>Nome na confirmação</span><b>' + esc(cp.titular) + '</b></div>' : '')
            : '<p class="small muted">A MOVAYAKO ainda não indicou os números M-Pesa/e-Mola. Contacte a MOVAYAKO ou entregue no escritório.</p>') +
          '<div class="kv"><span>Referência (escreva-a na mensagem)</span><span><b class="plate">' + esc(w.referencia) + '</b> <button class="chip sm" data-cp="' + esc(w.referencia) + '">Copiar</button></span></div>' +
          '<ol class="small steps114"><li>Envie o valor por M-Pesa ou e-Mola' + (nums.length ? ' para o número acima' : '') + ' e escreva a referência <b>' + esc(w.referencia) + '</b>.</li><li>Quando chegar a SMS de confirmação, copie o código da transacção.</li><li>Registe aqui em baixo. A MOVAYAKO confirma e o saldo actualiza.</li></ol>' +
          '<label>Valor enviado (MT)</label><input id="wV" inputmode="decimal" value="' + (w.a_entregar > 0 ? Math.ceil(w.a_entregar) : '') + '">' +
          '<label>Por</label><div class="chips one" id="wM"><button class="chip on" data-m="mpesa">M-Pesa</button><button class="chip" data-m="emola">e-Mola</button></div>' +
          '<label>Código da transacção (vem na SMS)</label><input id="wR" placeholder="ex.: 8H3K2L9M" autocapitalize="characters" autocomplete="off">' +
          '<label>Número de onde enviou (opcional)</label><input id="wT" inputmode="tel" placeholder="84 123 4567">' +
          '<div style="height:12px"></div><button class="btn" id="wGo">Registar pagamento</button>' +
          (cp.automatico ? '<button class="btn ghost" id="wApi" style="margin-top:8px">Pagar automaticamente no telemóvel</button>' : '') + '</div>';
      }
      var pg = w.pagamentos || [];
      if (pg.length) h += '<div class="card"><h3>Pagamentos registados</h3>' + pg.map(function (p) { var e = WALLET.EST[p.estado] || [p.estado, '']; return '<div class="list-item"><div class="grow"><b>' + mzn(p.valor) + ' · ' + esc(PAY[p.metodo] || p.metodo) + '</b><div class="small muted">' + dt(p.em) + ' · ref. ' + esc(p.referencia) + (p.motivo ? ' · ' + esc(p.motivo) : '') + '</div></div><span class="pill ' + e[1] + '">' + e[0] + '</span></div>'; }).join('') + '</div>';
      var vg = w.viagens || [];
      h += '<div class="card"><h3>Últimas viagens</h3>' + (vg.length ? vg.map(function (x) { return '<div class="list-item"><div class="grow"><b class="ell" style="display:block">#' + x.numero + ' ' + esc(x.destino || '') + '</b><div class="small muted">' + dt(x.em) + ' · ' + esc(PAY[x.metodo] || '') + '</div></div><span class="nowrap right"><small class="muted">Recebe</small><b style="display:block">' + mzn(x.recebe) + '</b></span></div>'; }).join('') : '<p class="muted">Ainda sem viagens com a tarifa nova.</p>') + '</div>';
      var mv = w.movimentos || [];
      if (mv.length) h += '<div class="card"><h3>Movimentos da carteira</h3>' + mv.map(function (x) { var cr = x.sentido === 'credito'; return '<div class="list-item"><div class="grow"><b>' + esc(String(x.texto || '').replace(/\bmpesa\b/g, 'M-Pesa').replace(/\bemola\b/g, 'e-Mola').replace(/\bnumerario\b/g, 'numerário')) + '</b><div class="small muted">' + dt(x.em) + '</div></div><b class="nowrap" style="color:' + (cr ? 'var(--ok-ink, var(--ok))' : 'var(--red-ink, var(--brand))') + '">' + (cr ? '+' : '−') + mzn(x.valor) + '</b></div>'; }).join('') + '</div>';
      h += '<p class="tiny muted center">Viagens em numerário: o passageiro paga-lhe o preço que vê na app; a parte da MOVAYAKO fica aqui «a entregar».</p>';
      $('#pg').innerHTML = h;
      $$('[data-cp]').forEach(function (b) { b.onclick = function () { WALLET.copy(b.dataset.cp); }; });
      var met = 'mpesa';
      $$('#wM .chip').forEach(function (b) { b.onclick = function () { met = b.dataset.m; $$('#wM .chip').forEach(function (x) { x.classList.toggle('on', x === b); }); }; });
      if ($('#wGo')) $('#wGo').onclick = function () {
        var b = this, v = parseFloat(String($('#wV').value).replace(',', '.'));
        if (!(v >= 10)) return toast('Indique o valor enviado.', true);
        if (String($('#wR').value).replace(/[^A-Za-z0-9]/g, '').length < 6) return toast('Escreva o código da transacção que vem na SMS.', true);
        busy(b, true);
        API.rpc('app_parceiro_pagar_taxa', { p_valor: v, p_metodo: met, p_referencia: $('#wR').value, p_telefone: $('#wT').value || null })
          .then(function () { toast('Pagamento registado. A MOVAYAKO vai confirmar.'); WALLET.screen(); })
          .catch(function (e) { busy(b, false); toast(errMsg(e), true); });
      };
      if ($('#wApi')) $('#wApi').onclick = function () {
        var b = this; busy(b, true);
        API.rpc('app_parceiro_pagar_api', { p_valor: Math.ceil(w.a_entregar), p_msisdn: $('#wT').value || accountPhone() }).then(function () { busy(b, false); toast('Confirme o pagamento no seu telemóvel (PIN).'); }).catch(function (e) { busy(b, false); toast(errMsg(e), true); });
      };
    }).catch(function (e) { $('#pg').innerHTML = '<div class="card">' + esc(errMsg(e)) + '</div>'; });
  }
};
SCREENS.ganhos = function () { WALLET.screen(); };

/* ---------------- pagamento digital do passageiro ---------------- */
var PAYINFO = {
  // devolve o texto de instruções; quando a MOVAYAKO configurou os números e o destino «movayako», indica o número
  html: function (t) {
    var c = CFG.remote || {}, para = c.pagamento_digital_para || 'parceiro', n = t.payment_method === 'emola' ? c.pagamento_emola_numero : (t.payment_method === 'mpesa' ? c.pagamento_mpesa_numero : '');
    if (para === 'movayako' && n) return 'Envie <b>' + mzn(t.final_fare) + '</b> por ' + esc(PAY[t.payment_method]) + ' para o número da MOVAYAKO <b>' + esc(WALLET.num(n)) + '</b>' + (c.pagamento_titular ? ' (' + esc(c.pagamento_titular) + ')' : '') + ' e escreva aqui o código da transacção (vem na SMS).';
    return 'Envie <b>' + mzn(t.final_fare) + '</b> por ' + esc(PAY[t.payment_method]) + ' para o número do parceiro' + ((t.driver || {}).phone ? ' <b>' + esc(WALLET.num(t.driver.phone)) + '</b>' : '') + ' e escreva aqui o código da transacção (vem na SMS).';
  }
};

/* ---------------- convites ---------------- */
var INVITE = {
  capture: function () {
    try { var m = /[?&]c=([A-Za-z0-9]{4,12})/.exec(location.search); if (m) LS.set('convite', m[1].toUpperCase()); } catch (e) {}
  },
  // depois de entrar/registar: aplica o código guardado (uma vez)
  applyPending: function () {
    var c = LS.get('convite', null); if (!c || !API.session) return;
    API.rpcOpt('app_indicacao_usar', { p_codigo: c }, '__no').then(function (r) {
      if (r === '__no') return; LS.set('convite', null);
      if (r && r.ok) toast('🎁 Convite de ' + (r.convidado_por || 'um amigo') + ' registado. Obrigado!');
    }).catch(function () { LS.set('convite', null); });
  },
  text: function (r) {
    var isD = S.role === 'motorista';
    return (isD ? '🚗 Conduz carro, moto ou txopela em Chimoio? Ganhe com a MOVAYAKO — pedidos no telemóvel, segurança com selfie e SOS. '
                : '🛵 Viaje seguro em Chimoio com a MOVAYAKO: carro, moto e txopela, preço antes de pedir, parceiro verificado e SOS. ') +
      'Baixe aqui: ' + r.link + ' · Use o meu código: ' + r.codigo;
  },
  screen: function () {
    var back = function () { boot(); };
    page('Convidar amigos', back, '<div class="spinner dk" style="margin:30px auto;display:block"></div>');
    API.rpc('app_indicacao_meu').then(function (r) {
      var isD = S.role === 'motorista';
      var prem = r.premios_activos ? (isD ? '<p class="small">🎁 Por cada ' + esc(r.parceiro_n) + ' parceiros que convidar e fizerem a 1.ª viagem, ganha ' + esc(r.viagens_sem_taxa_premio) + ' viagens em que fica com o valor todo.</p>'
                                         : '<p class="small">🎁 Quem usar o seu código ganha ' + mzn(r.desconto_mt) + ' de desconto na 1.ª viagem.</p>') : '';
      var h = '<div class="card center invite114"><div style="font-size:42px">🎁</div><h2>Partilhe a MOVAYAKO</h2><p class="small muted">Envie o seu link por WhatsApp ou ponha no estado. Quem entrar pelo seu link fica registado como seu convidado.</p>' +
        '<div class="code114">' + esc(r.codigo) + '</div><button class="chip" id="iCp">Copiar código</button>' + prem +
        '<div style="height:10px"></div><button class="btn wa" id="iWa">📲 Enviar por WhatsApp</button><button class="btn dark" id="iSt" style="margin-top:8px">🟢 Pôr no estado do WhatsApp</button><button class="btn ghost" id="iSh" style="margin-top:8px">📤 Partilhar de outra forma</button></div>' +
        '<div class="earn"><div><b>' + esc(r.convidados) + '</b><span>Convidados</span></div><div><b>' + esc(r.com_viagem) + '</b><span>Já viajaram' + (isD ? ' / conduziram' : '') + '</span></div>' + (r.viagens_sem_taxa != null ? '<div><b>' + esc(r.viagens_sem_taxa) + '</b><span>Viagens sem desconto</span></div>' : '') + '</div>' +
        (r.convidado_por ? '<p class="small muted center">Foi convidado por ' + esc(r.convidado_por) + '.</p>' : '') +
        (r.pode_usar_codigo ? '<div class="card"><h3>Tem um código de convite?</h3><div class="row"><input id="iCode" placeholder="Código do amigo" autocapitalize="characters"><button class="btn dark sm" id="iUse" style="flex:0 0 auto;width:auto">Usar</button></div><p class="tiny muted">Só nos primeiros dias depois de criar a conta.</p></div>' : '');
      $('#pg').innerHTML = h;
      var txt = INVITE.text(r);
      $('#iCp').onclick = function () { WALLET.copy(r.codigo); };
      $('#iWa').onclick = function () { shareText(txt, true); };
      $('#iSt').onclick = function () { SAFECARD.inviteImage(r).then(function (f) { SAFECARD.shareFile(f, txt); }); };
      $('#iSh').onclick = function () { shareText(txt); };
      if ($('#iUse')) $('#iUse').onclick = function () {
        var b = this; busy(b, true);
        API.rpc('app_indicacao_usar', { p_codigo: $('#iCode').value }).then(function (x) { toast('Convite de ' + (x.convidado_por || 'amigo') + ' registado'); INVITE.screen(); }).catch(function (e) { busy(b, false); toast(errMsg(e), true); });
      };
    }).catch(function (e) { $('#pg').innerHTML = '<div class="card">' + esc(errMsg(e)) + '</div>'; });
  }
};
SCREENS.convidar = function () { INVITE.screen(); };

/* ---------------- partilhar a viagem ao vivo ---------------- */
var LIVESHARE = {
  links: {},
  base: function () { var u = (CFG.remote || {}).partilha_url || 'https://zanogey.github.io/movayako/'; return u.replace(/\/?$/, '/') + 'app/'; },
  link: function (t) {
    var k = LIVESHARE.links[t.id];
    if (k && k.exp > Date.now()) return Promise.resolve(k.url);
    return API.rpc('create_trip_share_link', { p_trip_id: t.id }).then(function (tok) {
      var url = LIVESHARE.base() + '?seguir=' + tok; LIVESHARE.links[t.id] = { url: url, exp: Date.now() + 100 * 60000 }; return url;
    });
  },
  text: function (t, url) {
    var d = t.driver || {}, v = d.vehicle || {};
    return '📍 Acompanhe a minha viagem MOVAYAKO ao vivo: ' + url + (v.plate ? ' · ' + [v.make, v.model, v.colour].filter(Boolean).join(' ') + ' · matrícula ' + v.plate : '') + (d.name ? ' · parceiro ' + d.name.split(' ')[0] : '') + ' · destino: ' + (t.destination_address || '');
  },
  share: function (t, trusted) {
    LIVESHARE.link(t).then(function (url) { var x = LIVESHARE.text(t, url); trusted ? SAFE.shareTrusted(x) : shareText(x); })
      .catch(function () { var x = tripShareText(t); trusted ? SAFE.shareTrusted(x) : shareText(x); });
  },
  token: function () { var m = /[?&]seguir=([0-9a-f]{64})/.exec(location.search || ''); return m ? m[1] : null; },
  // página pública (família): sem conta, só com o link
  follow: function (tok) {
    S.screen = 'seguir';
    app().innerHTML = '<div class="mapwrap follow114"><div id="map"></div><div class="fl-top"><div class="city-chip">' + logoHtml('fLogo') + '</div><div class="city-chip">📍 Acompanhar viagem</div></div><div class="sheet" id="sheet"><div class="grab"><i></i></div><div class="body" id="fb"><div class="center" style="padding:16px"><div class="spinner dk"></div></div></div></div></div>';
    makeSheet($('#sheet'), [330, 'max'], 0, function () {});
    var first = true, timer = null;
    MAPV.create($('#map'), [-19.1164, 33.4833], 14);
    var draw = function (r) {
      var fb = $('#fb'); if (!fb) return;
      if (!r) { fb.innerHTML = '<div class="status-title">Link terminado</div><p class="small muted">Este acompanhamento já não está disponível (a viagem terminou há mais de 30 minutos ou o link expirou).</p><a class="btn" href="' + esc(LIVESHARE.base().replace(/app\/$/, '')) + '">Conhecer a MOVAYAKO</a>'; clearInterval(timer); return; }
      var v = r.veiculo || {}, est = r.estado_viagem, fim = est === 'concluida';
      var T = { procura_motorista: 'À procura de parceiro…', aceite: 'Parceiro a caminho da recolha', motorista_a_caminho: 'Parceiro a caminho da recolha', motorista_chegou: 'Parceiro no local de recolha', passageiro_recolhido: 'Em viagem', em_andamento: 'Em viagem', concluida: '✅ Chegou ao destino', cancelada: 'Viagem cancelada' };
      if (r.posicao) { MAPV.marker('drv', r.posicao, VEH.html(r.categoria || 'mova_car', v.cor, v.matricula), { rotIn: r.posicao.rumo }); }
      else MAPV.marker('drv', null);
      if (r.destino_pos) MAPV.marker('b', r.destino_pos, '<div class="mk-b">B</div>');
      if (first && (r.posicao || r.destino_pos)) { MAPV.fit([r.posicao, r.destino_pos].filter(Boolean), { top: 90, bottom: 300, left: 50, right: 50 }); first = false; }
      fb.innerHTML = '<div class="status-title">' + esc(T[est] || r.estado || '') + '</div>' +
        '<p class="small muted" style="margin:2px 0 10px">Viagem MOVAYAKO #' + esc(r.numero) + (fim && r.concluida_em ? ' · chegou às ' + esc(dt(r.concluida_em)) : (r.posicao && r.posicao.em ? ' · posição de ' + esc(dt(r.posicao.em)) : '')) + '</p>' +
        (v.matricula ? '<div class="kv"><span>Veículo</span><span>' + esc([v.marca, v.modelo, v.cor].filter(Boolean).join(' ')) + ' · <span class="plate">' + esc(v.matricula) + '</span></span></div>' : '') +
        (r.motorista_nome ? '<div class="kv"><span>Parceiro</span><b>' + esc(r.motorista_nome) + '</b></div>' : '') +
        '<div class="kv"><span>Destino</span><span>' + esc(r.destino || '—') + '</span></div>' +
        (fim ? '' : '<p class="tiny muted" style="margin-top:8px">Actualiza sozinho. Em perigo ligue 119 (polícia).</p><a class="btn line sm" href="tel:119" style="margin-top:6px">📞 Polícia 119</a>');
      if (fim || est === 'cancelada') clearInterval(timer);
    };
    var tick = function () { API.rpcAnon('get_shared_trip_v2', { p_token: tok }).then(draw).catch(function () { var fb = $('#fb'); if (fb && first) fb.innerHTML = '<p class="small muted">Sem ligação. A tentar de novo…</p>'; }); };
    tick(); timer = setInterval(tick, 5000);
  }
};

/* ---------------- cartão «Viagem segura ✔» ---------------- */
var SAFECARD = {
  canvas: function (w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; },
  round: function (g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); },
  brand: function () { return getComputedStyle(document.documentElement).getPropertyValue('--brand').trim() || '#E60023'; },
  make: function (t) {
    var c = SAFECARD.canvas(1080, 1350), g = c.getContext('2d'), B = SAFECARD.brand();
    var gr = g.createLinearGradient(0, 0, 0, 1350); gr.addColorStop(0, '#0f1115'); gr.addColorStop(1, '#1d2230'); g.fillStyle = gr; g.fillRect(0, 0, 1080, 1350);
    g.fillStyle = B; g.beginPath(); g.arc(540, 420, 190, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#fff'; g.lineWidth = 34; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.moveTo(450, 425); g.lineTo(520, 495); g.lineTo(645, 360); g.stroke();
    g.fillStyle = '#fff'; g.textAlign = 'center';
    g.font = '800 92px Inter, system-ui, sans-serif'; g.fillText('Viagem segura ✔', 540, 730);
    g.font = '500 46px Inter, system-ui, sans-serif'; g.fillStyle = '#c9ced8';
    g.fillText('Cheguei bem com a MOVAYAKO', 540, 805);
    var cat = (CAT[t.category_code] || {}).nome || 'MOVAYAKO', d = parseTs(t.completed_at) || Date.now();
    var when = new Date(d).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: TZ });
    g.font = '600 40px Inter, system-ui, sans-serif'; g.fillStyle = '#fff';
    g.fillText(cat + ' · ' + when + ((t.driver || {}).name ? ' · ' + t.driver.name.split(' ')[0] + ' ★' : ''), 540, 885);
    SAFECARD.round(g, 140, 960, 800, 170, 40); g.fillStyle = 'rgba(255,255,255,.08)'; g.fill();
    g.font = '600 36px Inter, system-ui, sans-serif'; g.fillStyle = '#e8eaef';
    g.fillText('Parceiro verificado · selfie de segurança · SOS', 540, 1030);
    g.fillText('Código de recolha em cada viagem', 540, 1085);
    g.font = '800 60px Inter, system-ui, sans-serif'; g.fillStyle = B; g.fillText('MOVAYAKO', 540, 1230);
    g.font = '500 32px Inter, system-ui, sans-serif'; g.fillStyle = '#aab0bd'; g.fillText('Chimoio · carro · moto · txopela', 540, 1280);
    return c;
  },
  inviteImage: function (r) {
    var c = SAFECARD.canvas(1080, 1920), g = c.getContext('2d'), B = SAFECARD.brand();
    g.fillStyle = '#0f1115'; g.fillRect(0, 0, 1080, 1920);
    g.fillStyle = B; SAFECARD.round(g, 90, 300, 900, 900, 80); g.fill();
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '800 110px Inter, system-ui, sans-serif'; g.fillText('MOVAYAKO', 540, 560);
    g.font = '600 56px Inter, system-ui, sans-serif'; g.fillText('Carro · Moto · Txopela', 540, 660); g.fillText('em Chimoio', 540, 740);
    g.font = '500 44px Inter, system-ui, sans-serif'; g.fillText('Preço antes de pedir · SOS · selfie', 540, 860);
    g.font = '800 64px Inter, system-ui, sans-serif'; g.fillText('Código: ' + r.codigo, 540, 1060);
    g.fillStyle = '#fff'; g.font = '600 48px Inter, system-ui, sans-serif'; g.fillText('Baixe em', 540, 1400);
    g.font = '700 50px Inter, system-ui, sans-serif'; g.fillStyle = '#c9ced8'; g.fillText(r.link.replace(/^https?:\/\//, '').replace(/\?.*$/, ''), 540, 1480);
    return new Promise(function (res) { c.toBlob(function (b) { res(new File([b], 'MOVAYAKO-convite.png', { type: 'image/png' })); }, 'image/png'); });
  },
  file: function (t) { var c = SAFECARD.make(t); return new Promise(function (res) { c.toBlob(function (b) { res(new File([b], 'MOVAYAKO-viagem-segura.png', { type: 'image/png' })); }, 'image/png'); }); },
  shareFile: function (f, txt) {
    if (navigator.canShare && navigator.canShare({ files: [f] })) return navigator.share({ files: [f], text: txt }).catch(function () {});
    // APK (WebView) e navegadores sem partilha de ficheiros: mostra a imagem para guardar + partilha o texto
    var u = URL.createObjectURL(f);
    modal('<img src="' + u + '" alt="Cartão para partilhar" style="width:100%;border-radius:14px"><p class="tiny muted">Mantenha o dedo na imagem para a guardar e depois ponha no estado do WhatsApp.</p><div class="row"><a class="btn ghost" href="' + u + '" download="' + esc(f.name) + '">⬇️ Guardar</a><button class="btn wa" id="mWa">WhatsApp</button></div><button class="btn ghost" id="mNo" style="margin-top:8px">Fechar</button>', function (m) {
      $('#mNo', m).onclick = closeModal; $('#mWa', m).onclick = function () { shareText(txt, true); };
    });
  },
  share: function (t) {
    var link = ((CFG.remote || {}).partilha_url || 'https://zanogey.github.io/movayako/');
    var go2 = function (code) {
      var txt = '✔ Cheguei bem com a MOVAYAKO (' + ((CAT[t.category_code] || {}).nome || '') + '). Viagens seguras em Chimoio: ' + link + (code ? '?c=' + code + ' · código ' + code : '');
      SAFECARD.file(t).then(function (f) { SAFECARD.shareFile(f, txt); });
    };
    API.rpcOpt('app_indicacao_meu', {}, null).then(function (r) { go2(r && r.codigo); }).catch(function () { go2(null); });
  }
};

/* ---------------- administração: receitas ---------------- */
var REV = {
  f: { desde: null, ate: null, sub: 'painel' },
  bar: function (rows, key, lab) {
    var mx = Math.max.apply(null, rows.map(function (r) { return +r[key] || 0; }).concat([1]));
    return rows.map(function (r) { return '<div class="bar114"><span>' + esc(lab(r)) + '</span><i style="width:' + Math.max(2, (+r[key] || 0) / mx * 100) + '%"></i><b>' + mzn(r[key]) + '</b></div>'; }).join('');
  },
  screen: function (body) {
    var subs = [['painel', 'Painel'], ['pagamentos', 'Pagamentos'], ['parceiros', 'Parceiros'], ['tarifas', 'Tarifas'], ['definicoes', 'Definições']];
    body.innerHTML = '<div class="chips one" id="rvS">' + subs.map(function (s) { return '<button class="chip ' + (REV.f.sub === s[0] ? 'on' : '') + '" data-s="' + s[0] + '">' + s[1] + '</button>'; }).join('') + '</div><div id="rvB" style="margin-top:10px"><div class="center" style="padding:20px"><div class="spinner dk"></div></div></div>';
    $$('#rvS .chip').forEach(function (b) { b.onclick = function () { REV.f.sub = b.dataset.s; REV.screen(body); }; });
    var B = $('#rvB'), fail = function (e) { B.innerHTML = '<div class="card"><p class="muted">' + esc(errMsg(e)) + '</p></div>'; };
    if (REV.f.sub === 'pagamentos') return REV.pagamentos(B, fail);
    if (REV.f.sub === 'tarifas') return REV.tarifas(B, fail);
    if (REV.f.sub === 'definicoes') return REV.definicoes(B, fail);
    ADM.rpc('app_admin_receitas', { p_desde: REV.f.desde, p_ate: REV.f.ate }).then(function (r) {
      var t = r.totais || {}, d = r.devido || {};
      if (REV.f.sub === 'parceiros') return REV.parceiros(B, r);
      var k = function (n, l) { return '<div><b>' + n + '</b><span>' + esc(l) + '</span></div>'; };
      B.innerHTML = '<div class="row"><input type="date" id="rvD1" value="' + esc(r.periodo.desde) + '"><input type="date" id="rvD2" value="' + esc(r.periodo.ate) + '"><button class="btn dark sm" id="rvGo" style="flex:0 0 auto;width:auto">Ver</button></div>' +
        '<div class="earn adm-k" style="margin-top:10px">' + k(mzn(t.receita_liquida), 'Receita da MOVAYAKO') + k(t.viagens, 'Viagens') + k(mzn(t.taxas), 'Taxas') + '</div>' +
        '<div class="earn adm-k">' + k(mzn(t.pago_passageiros), 'Pago pelos passageiros') + k(mzn(t.parceiros), 'Para os parceiros') + k(mzn(t.descontos), 'Descontos (convites)') + '</div>' +
        '<div class="card rev114"><h3>Devido e pago</h3><div class="kv"><span>Por entregar pelos parceiros (agora)</span><b style="color:var(--red-ink)">' + mzn(d.por_entregar_total) + '</b></div>' +
          '<div class="kv"><span>Pago pelos parceiros no período</span><b style="color:var(--ok-ink, var(--ok))">' + mzn(d.pago_no_periodo) + '</b></div>' +
          '<div class="kv"><span>Pagamentos por confirmar</span><b>' + (d.pendentes || {}).n + ' · ' + mzn((d.pendentes || {}).valor) + '</b></div>' +
          '<div class="kv"><span>A MOVAYAKO deve aos parceiros</span><b>' + mzn(d.a_pagar_parceiros) + '</b></div>' +
          (d.erros_contabilidade ? '<div class="kv"><span>⚠️ Viagens com erro de contabilidade</span><b>' + d.erros_contabilidade + '</b></div>' : '') +
          ((d.pendentes || {}).n ? '<button class="btn sm" id="rvPend" style="margin-top:8px">Confirmar pagamentos (' + d.pendentes.n + ')</button>' : '') + '</div>' +
        '<div class="card"><h3>Por categoria</h3>' + ((r.por_categoria || []).length ? REV.bar(r.por_categoria, 'taxas', function (x) { return ((CAT[x.categoria] || {}).nome || x.categoria) + ' · ' + x.viagens; }) : '<p class="muted small">Sem viagens no período.</p>') + '</div>' +
        '<div class="card"><h3>Por dia</h3>' + ((r.por_dia || []).length ? REV.bar(r.por_dia.slice(0, 31), 'liquida', function (x) { return x.dia.slice(8, 10) + '/' + x.dia.slice(5, 7) + ' · ' + x.viagens; }) : '<p class="muted small">—</p>') + '</div>' +
        '<div class="card"><h3>Por mês</h3>' + ((r.por_mes || []).length ? REV.bar(r.por_mes, 'liquida', function (x) { return x.mes.slice(5) + '/' + x.mes.slice(0, 4) + ' · ' + x.viagens; }) : '<p class="muted small">—</p>') + '</div>' +
        '<div class="card"><h3>Convites</h3><div class="kv"><span>Registados</span><b>' + (r.indicacoes || {}).total + '</b></div><div class="kv"><span>Com 1.ª viagem</span><b>' + (r.indicacoes || {}).com_viagem + '</b></div><div class="kv"><span>Prémios</span><b>' + ((r.config || {}).indicacao_premios_activos ? 'ligados' : 'desligados') + '</b></div></div>' +
        '<p class="tiny muted center">A taxa da plataforma só aparece aqui. O passageiro vê um preço único; o parceiro vê o que recebe.</p>';
      $('#rvGo').onclick = function () { REV.f.desde = $('#rvD1').value || null; REV.f.ate = $('#rvD2').value || null; REV.screen(body); };
      if ($('#rvPend')) $('#rvPend').onclick = function () { REV.f.sub = 'pagamentos'; REV.screen(body); };
    }).catch(fail);
  },
  parceiros: function (B, r) {
    var l = r.por_parceiro || [];
    B.innerHTML = '<p class="tiny muted">Saldo: negativo = o parceiro deve à MOVAYAKO; positivo = a MOVAYAKO deve ao parceiro.</p>' + (l.length ? l.map(function (x, i) {
      return '<div class="card adm-row"><div class="row"><div class="grow" style="min-width:0"><b>' + (x.online ? '🟢 ' : '') + esc(x.nome || '—') + '</b><div class="small muted">' + esc(x.telefone || '') + ' · ref. ' + esc(x.referencia) + '</div></div>' +
        '<span class="pill ' + (x.bloqueado ? 'red' : (x.a_entregar > 0 ? 'y' : 'ok')) + '">' + (x.a_entregar > 0 ? 'deve ' + mzn(x.a_entregar) : (x.a_receber > 0 ? 'a receber ' + mzn(x.a_receber) : 'em dia')) + '</span></div>' +
        '<div class="small" style="margin-top:6px">' + x.viagens + ' viagem(ns) no período · taxas ' + mzn(x.taxas) + ' · recebeu ' + mzn(x.recebeu) + (x.pendente ? ' · ⏳ ' + mzn(x.pendente) + ' por confirmar' : '') + '</div>' +
        '<button class="btn ghost sm" data-ac="' + i + '" style="margin-top:6px">Registar acerto</button></div>';
    }).join('') : '<div class="card"><p class="muted">Sem movimentos.</p></div>');
    $$('[data-ac]', B).forEach(function (b) { b.onclick = function () { REV.acerto(l[+b.dataset.ac], function () { REV.screen($('#admBody')); }); }; });
  },
  acerto: function (x, done) {
    modal('<h2>Acerto · ' + esc(x.nome) + '</h2><p class="small muted">Saldo actual: ' + mzn(x.saldo) + '</p><label>Tipo</label><select id="aT"><option value="recebido_do_parceiro">Recebi do parceiro (em mão)</option><option value="pago_ao_parceiro">Paguei ao parceiro</option><option value="ajuste_credito">Ajuste a favor do parceiro</option><option value="ajuste_debito">Ajuste contra o parceiro</option></select>' +
      '<label>Valor (MT)</label><input id="aV" inputmode="decimal"><label>Nota (obrigatória)</label><input id="aN" placeholder="ex.: entregou no escritório em 26/12"><div style="height:12px"></div><div class="row"><button class="btn ghost" id="aNo">Cancelar</button><button class="btn" id="aOk">Guardar</button></div>', function (m) {
      $('#aNo', m).onclick = closeModal;
      $('#aOk', m).onclick = function () {
        var b = this; busy(b, true);
        ADM.rpc('app_admin_acerto_parceiro', { p_driver: x.driver_id, p_valor: parseFloat(String($('#aV', m).value).replace(',', '.')), p_tipo: $('#aT', m).value, p_nota: $('#aN', m).value })
          .then(function (r) { closeModal(); toast('Acerto registado. Saldo: ' + mzn(r.saldo)); done(); }).catch(function (e) { busy(b, false); toast(errMsg(e), true); });
      };
    });
  },
  pagamentos: function (B, fail) {
    var est = REV.f.pest || 'pendente';
    ADM.rpc('app_admin_pagamentos_taxa', { p_estado: est }).then(function (l) {
      B.innerHTML = '<div class="chips one" id="rvP">' + [['pendente', 'Por confirmar'], ['confirmado', 'Confirmados'], ['rejeitado', 'Rejeitados'], ['todos', 'Todos']].map(function (s) { return '<button class="chip ' + (est === s[0] ? 'on' : '') + '" data-p="' + s[0] + '">' + s[1] + '</button>'; }).join('') + '</div>' +
        '<p class="tiny muted" style="margin:8px 0">Antes de confirmar, veja o pagamento no extracto da conta M-Pesa/e-Mola da MOVAYAKO (valor, código e nome). A SMS do parceiro não chega.</p>' +
        (l.length ? l.map(function (p, i) {
          var e = WALLET.EST[p.estado] || [p.estado, ''];
          return '<div class="card adm-row"><div class="row"><div class="grow"><b>' + mzn(p.valor) + ' · ' + esc(PAY[p.metodo] || p.metodo) + '</b><div class="small muted">' + esc(p.nome) + ' · ' + esc(p.telefone || '') + '</div></div><span class="pill ' + e[1] + '">' + e[0] + '</span></div>' +
            '<div class="small" style="margin-top:6px">Código: <b class="plate">' + esc(p.referencia) + '</b> · ref. parceiro ' + esc(p.referencia_parceiro) + (p.telefone_origem ? ' · de ' + esc(p.telefone_origem) : '') + ' · ' + dt(p.em) + '</div>' +
            '<div class="small muted">Saldo do parceiro: ' + mzn(p.saldo) + (p.motivo ? ' · ' + esc(p.motivo) : '') + '</div>' +
            (p.estado === 'pendente' ? '<div class="row" style="margin-top:8px"><button class="btn line sm" data-no="' + i + '">Rejeitar</button><button class="btn ok sm" data-ok="' + i + '">✔ Confirmar</button></div>' : '') + '</div>';
        }).join('') : '<div class="card"><p class="muted">Nada aqui.</p></div>');
      $$('#rvP .chip').forEach(function (b) { b.onclick = function () { REV.f.pest = b.dataset.p; REV.pagamentos(B, fail); }; });
      $$('[data-ok]', B).forEach(function (b) { b.onclick = function () { var p = l[+b.dataset.ok]; busy(b, true); ADM.rpc('app_admin_pagamento_taxa_decidir', { p_id: p.id, p_confirmar: true, p_motivo: null }).then(function (r) { toast('Confirmado. Saldo de ' + p.nome + ': ' + mzn(r.saldo)); REV.pagamentos(B, fail); }).catch(function (e) { busy(b, false); toast(errMsg(e), true); }); }; });
      $$('[data-no]', B).forEach(function (b) { b.onclick = function () { var p = l[+b.dataset.no];
        modal('<h2>Rejeitar pagamento</h2><p class="small">' + mzn(p.valor) + ' · ' + esc(p.referencia) + ' · ' + esc(p.nome) + '</p><label>Motivo (o parceiro vê)</label><input id="mM" placeholder="ex.: código não aparece no extracto"><div style="height:12px"></div><div class="row"><button class="btn ghost" id="mNo">Voltar</button><button class="btn" id="mOk">Rejeitar</button></div>', function (m) {
          $('#mNo', m).onclick = closeModal;
          $('#mOk', m).onclick = function () { var bb = this; busy(bb, true); ADM.rpc('app_admin_pagamento_taxa_decidir', { p_id: p.id, p_confirmar: false, p_motivo: $('#mM', m).value }).then(function () { closeModal(); toast('Rejeitado'); REV.pagamentos(B, fail); }).catch(function (e) { busy(bb, false); toast(errMsg(e), true); }); };
        }); }; });
    }).catch(fail);
  },
  tarifas: function (B, fail) {
    ADM.rpc('app_admin_tarifas').then(function (l) {
      B.innerHTML = '<p class="tiny muted">O valor mínimo cobre os primeiros km; depois cobra-se o preço por km. A taxa da plataforma soma-se UMA vez por viagem ao preço do passageiro (o parceiro recebe a tarifa inteira).</p>' + l.map(function (t, i) {
        return '<div class="card"><h3>' + esc((CAT[t.categoria] || {}).nome || t.categoria) + ' · ' + esc(t.cidade) + '</h3>' +
          '<div class="row"><div><label>Mínimo (MT)</label><input data-f="minimo" data-i="' + i + '" inputmode="decimal" value="' + esc(+t.minimo) + '"></div><div><label>Km incluídos</label><input data-f="km" data-i="' + i + '" inputmode="decimal" value="' + esc(t.km_incluidos != null ? +t.km_incluidos : 1) + '"></div></div>' +
          '<div class="row"><div><label>Preço por km</label><input data-f="kmv" data-i="' + i + '" inputmode="decimal" value="' + esc(+t.por_km) + '"></div><div><label>Taxa plataforma</label><input data-f="taxa" data-i="' + i + '" inputmode="decimal" value="' + esc(+t.taxa) + '"></div></div>' +
          '<div class="small muted" style="margin-top:6px">' + (t.exemplos || []).map(function (e) { return e.km + ' km: parceiro ' + mzn(e.parceiro) + ' · passageiro ' + mzn(e.passageiro); }).join('<br>') + '</div>' +
          '<button class="btn dark sm" data-sv="' + i + '" style="margin-top:8px">Guardar ' + esc((CAT[t.categoria] || {}).nome || '') + '</button></div>';
      }).join('');
      $$('[data-sv]', B).forEach(function (b) { b.onclick = function () {
        var i = b.dataset.sv, t = l[i], v = function (f) { return parseFloat(String($('[data-f="' + f + '"][data-i="' + i + '"]', B).value).replace(',', '.')); };
        busy(b, true);
        ADM.rpc('app_admin_tarifa_guardar', { p_cidade: t.cidade, p_categoria: t.categoria, p_minimo: v('minimo'), p_km_incluidos: v('km'), p_por_km: v('kmv'), p_taxa: v('taxa') })
          .then(function () { toast('Tarifa guardada. Vale para os próximos pedidos.'); REV.tarifas(B, fail); }).catch(function (e) { busy(b, false); toast(errMsg(e), true); });
      }; });
    }).catch(fail);
  },
  definicoes: function (B, fail) {
    ADM.rpc('app_admin_receitas', {}).then(function (r) {
      var c = r.config || {}, s = function (k) { return c[k] == null ? '' : c[k]; };
      B.innerHTML = '<div class="card"><h3>Números para receber</h3><label>M-Pesa da MOVAYAKO</label><input id="dMp" inputmode="tel" value="' + esc(s('pagamento_mpesa_numero')) + '" placeholder="84 123 4567">' +
        '<label>e-Mola da MOVAYAKO</label><input id="dEm" inputmode="tel" value="' + esc(s('pagamento_emola_numero')) + '" placeholder="86 123 4567"><label>Nome do titular (aparece na confirmação)</label><input id="dTi" value="' + esc(s('pagamento_titular')) + '">' +
        '<label>Viagens pagas por M-Pesa/e-Mola</label><select id="dPara"><option value="parceiro"' + (c.pagamento_digital_para !== 'movayako' ? ' selected' : '') + '>O passageiro paga ao parceiro (como numerário)</option><option value="movayako"' + (c.pagamento_digital_para === 'movayako' ? ' selected' : '') + '>O passageiro paga à MOVAYAKO (eu pago ao parceiro no acerto)</option></select></div>' +
        '<div class="card"><h3>Dívida dos parceiros</h3><label>Limite para ficar online (MT)</label><input id="dLim" inputmode="decimal" value="' + esc(s('divida_limite_mt')) + '"><label>Avisar a partir de (MT)</label><input id="dAv" inputmode="decimal" value="' + esc(s('divida_aviso_mt')) + '">' +
        '<label class="chk"><input type="checkbox" id="dBlq"' + (c.divida_bloqueio_activo ? ' checked' : '') + '> Bloquear automaticamente acima do limite</label></div>' +
        '<div class="card"><h3>Prémios de convites</h3><label class="chk"><input type="checkbox" id="dPr"' + (c.indicacao_premios_activos ? ' checked' : '') + '> Prémios ligados (o registo de convites está sempre ligado)</label>' +
        '<label>Desconto na 1.ª viagem do convidado (MT, pago pela MOVAYAKO)</label><input id="dDe" inputmode="decimal" value="' + esc(s('indicacao_desconto_passageiro_mt')) + '">' +
        '<div class="row"><div><label>Parceiros convidados (N)</label><input id="dN" inputmode="numeric" value="' + esc(s('indicacao_parceiro_n')) + '"></div><div><label>Viagens sem taxa</label><input id="dK" inputmode="numeric" value="' + esc(s('indicacao_parceiro_viagens_sem_taxa')) + '"></div></div></div>' +
        '<div class="card"><h3>Pagamento automático (M-Pesa/e-Mola API)</h3><p class="small muted">' + (c.pagamentos_api_activo ? 'Ligado: ' + esc(c.pagamentos_api_fornecedor) : 'Desligado. Precisa de contrato com a Vodacom/Movitel (ou um agregador) e das chaves; ver notas técnicas 1.1.4.') + '</p></div>' +
        '<button class="btn" id="dSave">Guardar definições</button>';
      $('#dSave').onclick = function () {
        var b = this; busy(b, true);
        var n = function (id) { return parseFloat(String($(id).value).replace(',', '.')); };
        var sets = [['pagamento_mpesa_numero', $('#dMp').value.replace(/\s/g, '')], ['pagamento_emola_numero', $('#dEm').value.replace(/\s/g, '')], ['pagamento_titular', $('#dTi').value.trim()],
          ['pagamento_digital_para', $('#dPara').value], ['divida_limite_mt', n('#dLim')], ['divida_aviso_mt', n('#dAv')], ['divida_bloqueio_activo', $('#dBlq').checked],
          ['indicacao_premios_activos', $('#dPr').checked], ['indicacao_desconto_passageiro_mt', n('#dDe')], ['indicacao_parceiro_n', n('#dN')], ['indicacao_parceiro_viagens_sem_taxa', n('#dK')]]
          .filter(function (x) { return JSON.stringify(x[1]) !== JSON.stringify(c[x[0]]); });
        sets.reduce(function (p, x) { return p.then(function () { return ADM.rpc('app_admin_config_guardar', { p_chave: x[0], p_valor: x[1] }); }); }, Promise.resolve())
          .then(function () { busy(b, false); toast(sets.length ? 'Definições guardadas (' + sets.length + ')' : 'Nada mudou'); RCFG.load && RCFG.load(); REV.definicoes(B, fail); })
          .catch(function (e) { busy(b, false); toast(errMsg(e), true); });
      };
    }).catch(fail);
  }
};

/* ================= MOVAYAKO 1.1.5 — reforço de segurança (cliente) =================
 * - Verificação em 2 passos (TOTP do Supabase Auth) para gestor e polícia: activar, pedir o código quando o servidor exige (hint MV_MFA)
 * - Convite de uso único da polícia: link «…/app/#policia-convite=<64 hex>» (guardado só nesta sessão do navegador e retirado do endereço)
 * - Verificação da integridade dos registos (cadeia SHA-256) pelo gestor
 * - Impede abrir a app dentro de molduras de outros sites (protecção contra «clickjacking»)
 */
(function () { try { if (window.top !== window.self) { document.documentElement.style.display = 'none'; window.top.location = window.self.location.href; } } catch (e) { document.documentElement.style.display = 'none'; } })();

var MFA = {
  jwt: function () { try { var p = API.session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'); while (p.length % 4) p += '='; return JSON.parse(decodeURIComponent(escape(atob(p)))); } catch (e) { return {}; } },
  aal: function () { return MFA.jwt().aal || 'aal1'; },
  user: function () { return API.fresh().then(function () { return API.req('GET', '/auth/v1/user', null, true); }); },
  factores: function () { return MFA.user().then(function (u) { return (u && u.factors) || []; }); },
  verificar: function (fid, code) {
    return API.fresh().then(function () { return API.req('POST', '/auth/v1/factors/' + fid + '/challenge', {}, true); })
      .then(function (c) { return API.req('POST', '/auth/v1/factors/' + fid + '/verify', { challenge_id: c.id, code: code }, true); })
      .then(function (s) { API.saveSession(s); return s; });
  },
  /* pede o código (ou activa, se ainda não houver factor) e resolve quando a sessão fica em aal2 */
  garantir: function (inscrever) {
    return MFA.factores().then(function (fs) {
      var v = fs.filter(function (f) { return f.status === 'verified' && f.factor_type === 'totp'; })[0];
      if (!v) return MFA.activar(inscrever);
      return new Promise(function (ok, ko) {
        modal('<h2>🔐 Verificação em 2 passos</h2><p class="small muted">Abra a aplicação autenticadora (Google Authenticator, Microsoft Authenticator, Authy…) e escreva o código de 6 algarismos da MOVAYAKO.</p>' +
          '<input id="mfC" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" style="font-size:24px;letter-spacing:6px;text-align:center">' +
          '<div class="row" style="margin-top:12px"><button class="btn ghost" id="mfNo">Cancelar</button><button class="btn" id="mfOk">Confirmar</button></div>', function (m) {
          var c = $('#mfC', m); setTimeout(function () { c.focus(); }, 50);
          $('#mfNo', m).onclick = function () { closeModal(); ko(new Error('Verificação em 2 passos cancelada.')); };
          $('#mfOk', m).onclick = function () {
            var b = this, code = c.value.replace(/\D/g, '');
            if (code.length !== 6) return toast('Escreva os 6 algarismos.', true);
            busy(b, true);
            MFA.verificar(v.id, code).then(function () { closeModal(); ok(); }).catch(function (e) { busy(b, false); c.value = ''; toast(/invalid|expired|Invalid TOTP/i.test(e.message || '') ? 'Código errado ou expirado. Tente o código actual.' : errMsg(e), true); });
          };
        });
      });
    });
  },
  activar: function (obrigatoria) {
    return MFA.factores().then(function (fs) {
      // limpa tentativas de activação que ficaram a meio (factores não verificados)
      return Promise.all(fs.filter(function (f) { return f.status !== 'verified'; }).map(function (f) { return API.req('DELETE', '/auth/v1/factors/' + f.id, null, true).catch(function () {}); }));
    }).then(function () {
      return API.req('POST', '/auth/v1/factors', { factor_type: 'totp', friendly_name: 'MOVAYAKO ' + new Date().toISOString().slice(0, 16), issuer: 'MOVAYAKO' }, true);
    }).then(function (f) {
      return new Promise(function (ok, ko) {
        var qr = f && f.totp && f.totp.qr_code, sec = f && f.totp && f.totp.secret;
        if (qr && /^data:image\/svg\+xml;utf-8,/.test(qr)) qr = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(qr.replace(/^data:image\/svg\+xml;utf-8,/, ''));   // o Supabase devolve SVG sem codificar ('#' partiria a imagem)
        modal('<h2>🔐 Activar verificação em 2 passos</h2>' + (obrigatoria ? '<p class="pill y">Obrigatória para esta área</p>' : '') +
          '<p class="small">1) Instale uma aplicação autenticadora (Google Authenticator, Microsoft Authenticator ou Authy).<br>2) Leia este código QR com ela (ou escreva a chave).<br>3) Escreva o código de 6 algarismos que aparece.</p>' +
          (qr ? '<div class="center"><img src="' + esc(qr) + '" alt="Código QR" style="width:200px;height:200px;background:#fff;border-radius:12px;padding:8px"></div>' : '') +
          '<p class="tiny muted center" style="word-break:break-all">Chave: <b>' + esc(sec || '') + '</b></p>' +
          '<input id="mfC" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" style="font-size:24px;letter-spacing:6px;text-align:center">' +
          '<p class="tiny muted">Guarde bem o telemóvel com a aplicação: sem ele não consegue entrar nesta área (o gestor da MOVAYAKO pode repor no servidor).</p>' +
          '<div class="row" style="margin-top:10px"><button class="btn ghost" id="mfNo">Cancelar</button><button class="btn" id="mfOk">Activar</button></div>', function (m) {
          $('#mfNo', m).onclick = function () { API.req('DELETE', '/auth/v1/factors/' + f.id, null, true).catch(function () {}); closeModal(); ko(new Error('Activação cancelada.')); };
          $('#mfOk', m).onclick = function () {
            var b = this, code = $('#mfC', m).value.replace(/\D/g, '');
            if (code.length !== 6) return toast('Escreva os 6 algarismos.', true);
            busy(b, true);
            MFA.verificar(f.id, code).then(function () { closeModal(); toast('Verificação em 2 passos activada ✔'); ok(); })
              .catch(function (e) { busy(b, false); toast(/invalid|expired|Invalid TOTP/i.test(e.message || '') ? 'Código errado. Confirme a hora do telemóvel e tente o código actual.' : errMsg(e), true); });
          };
        });
      });
    });
  },
  gerir: function () {
    MFA.factores().then(function (fs) {
      var v = fs.filter(function (f) { return f.status === 'verified' && f.factor_type === 'totp'; })[0];
      modal('<h2>🔐 Verificação em 2 passos</h2>' +
        (v ? '<p class="pill ok">Activa</p><p class="small muted">Para entrar na administração ou na área da polícia é pedido o código de 6 algarismos da aplicação autenticadora, além do seu código pessoal.</p>' +
             (MFA.aal() === 'aal2' ? '<button class="btn line sm" id="mfDel">Desactivar</button>' : '<p class="tiny muted">Para desactivar, confirme primeiro um código.</p>')
           : '<p class="pill y">Não activa</p><p class="small muted">Recomendado: protege esta área mesmo que alguém descubra a palavra-passe e o código.</p><button class="btn" id="mfAdd">Activar agora</button>') +
        '<button class="btn ghost" id="mfX" style="margin-top:10px">Fechar</button>', function (m) {
        $('#mfX', m).onclick = closeModal;
        if ($('#mfAdd', m)) $('#mfAdd', m).onclick = function () { closeModal(); MFA.activar(false).catch(function (e) { toast(errMsg(e), true); }); };
        if ($('#mfDel', m)) $('#mfDel', m).onclick = function () {
          if (!confirm('Desactivar a verificação em 2 passos?')) return;
          API.req('DELETE', '/auth/v1/factors/' + v.id, null, true).then(function () { closeModal(); toast('Desactivada'); return API.refresh(); }).catch(function (e) { toast(errMsg(e), true); });
        };
      });
    }).catch(function (e) { toast(errMsg(e), true); });
  }
};

/* o servidor exige 2 passos (hint MV_MFA / MV_MFA_INSCREVER): pede o código e repete a chamada uma vez */
(function (orig) {
  API.rpc = function (fn, args, retried) {
    return orig.call(API, fn, args, retried).catch(function (e) {
      var h = e && e.body && e.body.hint;
      if ((h === 'MV_MFA' || h === 'MV_MFA_INSCREVER') && !retried) {
        return MFA.garantir(h === 'MV_MFA_INSCREVER').then(function () { return orig.call(API, fn, args, true); });
      }
      throw e;
    });
  };
})(API.rpc);

/* ---------- convite de uso único da polícia ---------- */
var CONV = {
  KEY: 'mv_conv',
  extrair: function (txt) { var m = /([0-9a-f]{64})/i.exec(String(txt || '')); return m ? m[1].toLowerCase() : null; },
  ler: function () {
    try {
      var m = /policia-convite=([0-9a-f]{64})/i.exec(location.hash || '');
      if (m) { sessionStorage.setItem(CONV.KEY, m[1].toLowerCase()); history.replaceState(null, '', location.pathname + location.search); }
    } catch (e) {}
  },
  pend: function () { try { return sessionStorage.getItem(CONV.KEY); } catch (e) { return null; } },
  limpar: function () { try { sessionStorage.removeItem(CONV.KEY); } catch (e) {} },
  pedir: function () {
    modal('<h2>👮 Convite da polícia</h2><p class="small muted">Cole aqui o link (ou o código) do convite que o gestor da MOVAYAKO lhe enviou. É de uso único e válido 24 horas.</p><textarea id="cvT" rows="3" placeholder="https://zanogey.github.io/movayako/app/#policia-convite=…"></textarea>' +
      '<div class="row" style="margin-top:10px"><button class="btn ghost" id="cvNo">Cancelar</button><button class="btn" id="cvOk">Continuar</button></div>', function (m) {
      $('#cvNo', m).onclick = closeModal;
      $('#cvOk', m).onclick = function () { var c = CONV.extrair($('#cvT', m).value); if (!c) return toast('Convite inválido: copie o link completo.', true); try { sessionStorage.setItem(CONV.KEY, c); } catch (e) {} closeModal(); go('policiaConvite'); };
    });
  },
  criar: function (x, done) {
    ADM.rpc('app_admin_policia_convite', { p_id: x.id }).then(function (r) {
      var ate = dt(r.expira_em);
      var txt = 'MOVAYAKO — convite para activar a sua conta da polícia (' + (x.patente || '') + ' ' + (x.nome || '') + ').\n' +
        'Uso único, válido até ' + ate + '.\n1) Entre na MOVAYAKO com a conta do número ' + (x.telefone || '') + ' (crie-a se ainda não tiver).\n' +
        '2) Abra este link no mesmo telemóvel: ' + r.link + '\n   (na app: toque 7 vezes na versão → «Tenho um convite da polícia» → cole o link)\n3) Escolha o seu código pessoal.\nNão reencaminhe esta mensagem.';
      modal('<h2>🔗 Convite criado</h2><p class="small">Para <b>' + esc((x.patente || '') + ' ' + x.nome) + '</b> · ' + esc(x.telefone) + '</p><p class="small muted">Uso único · válido até <b>' + esc(ate) + '</b>. Um convite anterior por usar deixou de valer. O link sozinho não mostra dados: só serve a quem entrar com a conta deste número.</p>' +
        '<textarea readonly rows="4" style="font-size:12px">' + esc(r.link) + '</textarea>' +
        '<div class="row" style="margin-top:10px"><button class="btn ghost sm" id="cvCp">Copiar mensagem</button><button class="btn sm" id="cvWa">Enviar por WhatsApp</button></div><button class="btn ghost" id="cvX" style="margin-top:8px">Fechar</button>', function (m) {
        $('#cvX', m).onclick = function () { closeModal(); if (done) done(); };
        $('#cvCp', m).onclick = function () { try { navigator.clipboard.writeText(txt).then(function () { toast('Copiado'); }, function () { toast(txt); }); } catch (e) { toast(txt); } };
        $('#cvWa', m).onclick = function () { var tel = String(x.telefone || '').replace(/\D/g, ''); openExternal('https://wa.me/' + tel + '?text=' + encodeURIComponent(txt)); };
      });
    }).catch(function (e) { toast(errMsg(e), true); });
  }
};
CONV.ler();

SCREENS.policiaConvite = function () {
  var conv = CONV.pend();
  var back = function () { CONV.limpar(); if (API.session && S.role) boot0(); else go('escolha'); };
  if (!conv) return back();
  if (!API.session) {
    page('Convite da polícia', back, '<div class="card"><h2>👮 Convite da polícia</h2><p class="muted">Entre primeiro na MOVAYAKO com a conta do <b>seu</b> número de telemóvel (crie-a se ainda não tiver). Depois o convite abre sozinho.</p><button class="btn" id="cvIn">Entrar / criar conta</button></div>');
    $('#cvIn').onclick = function () { if (!S.role) { S.role = 'passageiro'; LS.set('role', S.role); } go('auth', { mode: 'entrar' }); };
    return;
  }
  page('Convite da polícia', back, '<div class="center" style="padding:40px"><div class="spinner dk"></div></div>');
  API.rpc('app_policia_convite_ver', { p_convite: conv }).then(function (v) {
    if (S.screen !== 'policiaConvite') return;
    if (!v || !v.valido) { CONV.limpar(); page('Convite da polícia', back, '<div class="card"><h2>Convite inválido</h2><p class="muted">' + esc((v && v.mensagem) || 'Este convite não é válido.') + '</p></div>'); return; }
    if (!v.telefone_confere) {
      page('Convite da polícia', back, '<div class="card"><h2>Conta diferente</h2><p class="muted">Este convite é para o número <b>' + esc(v.telefone) + '</b>. Saia e entre com a conta MOVAYAKO desse número; depois abra o convite outra vez.</p><button class="btn" id="cvOut">Sair e entrar com outro número</button></div>');
      $('#cvOut').onclick = function () { API.logout().then(function () { go('auth', { mode: 'entrar' }); }); };
      return;
    }
    page('Convite da polícia', back, '<div class="card pol-head"><div class="pol-badge">👮</div><div><b>' + esc((v.patente || '') + ' ' + (v.nome || '')) + '</b><small>' + esc(v.unidade || '') + ' · convite válido até ' + esc(dt(v.expira_em)) + '</small></div></div>' +
      '<div class="card"><h2>Escolha o seu código pessoal</h2><p class="small muted">8 a 64 caracteres (letras e algarismos), sem sequências como 12345678. Só esta conta o pode usar; a MOVAYAKO não o consegue ver nem recuperar.</p>' +
      '<label>Código novo</label><input id="c1" type="password" autocomplete="new-password"><label>Repita o código</label><input id="c2" type="password" autocomplete="new-password"><div style="height:14px"></div><button class="btn" id="cGo">Activar conta da polícia</button>' +
      '<p class="tiny muted">Recomendado depois: «🔐 Verificação em 2 passos» na área da polícia.</p></div>');
    $('#cGo').onclick = function () {
      var b = this, a = $('#c1').value, c = $('#c2').value;
      if (a.length < 8) return toast('O código tem de ter pelo menos 8 caracteres.', true);
      if (a !== c) return toast('Os dois códigos não são iguais.', true);
      busy(b, true);
      API.rpc('app_policia_aceitar_convite', { p_convite: conv, p_codigo: a }).then(function (r) {
        if (!r || !r.ok) { busy(b, false); return toast((r && r.mensagem) || 'Não foi possível activar.', true); }
        CONV.limpar(); POL.token = r.token;
        return API.rpc('app_policia_estado').then(function (st) { POL.info = st; toast('Conta da polícia activada ✔'); go('policia'); });
      }).catch(function (e) { busy(b, false); toast(errMsg(e), true); });
    };
  }).catch(function (e) { page('Convite da polícia', back, '<div class="card"><h2>Não foi possível abrir</h2><p class="muted">' + esc(errMsg(e)) + '</p></div>'); });
};

/* depois de entrar, um convite pendente abre antes do resto */
var boot0 = boot;
boot = function () { if (CONV.pend() && API.session) return go('policiaConvite'); return boot0.apply(this, arguments); };

/* ---------- integridade dos registos (gestor) ---------- */
var REGV = {
  ver: function () {
    ADM.rpc('app_admin_registo_verificar').then(function (r) {
      var ln = function (t, x) { return '<div class="card"><b>' + t + '</b><div class="small">' + (x.ok ? '✅ Íntegro' : '⚠️ PROBLEMA DETECTADO') + ' · ' + esc(x.encadeadas) + ' linha(s) encadeadas' + (x.sem_hash_anteriores_a_1_1_5 ? ' · ' + esc(x.sem_hash_anteriores_a_1_1_5) + ' anteriores à 1.1.5' : '') + '</div>' +
        (x.ok ? '' : '<div class="small" style="color:var(--red,#c00)">Alteradas: ' + esc(x.alteradas) + ' · elos partidos: ' + esc(x.elos_partidos) + ' · ramos: ' + esc(x.ramos) + '</div>') + '</div>'; };
      modal('<h2>🧾 Integridade dos registos</h2><p class="small muted">Cada registo guarda a impressão digital (SHA-256) do anterior. Qualquer alteração ou remoção, mesmo feita directamente na base de dados, parte a cadeia e aparece aqui.</p>' +
        ln('Registo de acessos ao cofre (polícia e gestor)', r.cofre) + ln('Registo da administração', r.admin) +
        '<p class="tiny muted">Verificado em ' + esc(dt(r.verificado_em)) + '</p><button class="btn ghost" id="rvX">Fechar</button>', function (m) { $('#rvX', m).onclick = closeModal; });
    }).catch(function (e) { toast(errMsg(e), true); });
  }
};

/* ---------- documentos dos parceiros (BI, carta…) vistos pelo gestor: cada abertura fica registada no cofre ---------- */
(function (orig) {
  ADM.view = function (bucket, path) {
    if (bucket === CFG.documentsBucket && path && path !== 'presencial' && ADM.token) {
      return API.rpc('app_cofre_foto', { p_papel: 'admin', p_token: ADM.token, p_processo: null, p_motivo: 'Verificação de documentos do parceiro', p_bucket: bucket, p_path: path, p_trip_id: null })
        .then(function () { return orig(bucket, path); })
        .catch(function (e) { if (/Pasta não permitida|PGRST202|Could not find/i.test(errMsg(e))) return orig(bucket, path); toast(errMsg(e), true); });
    }
    return orig(bucket, path);
  };
})(ADM.view);
if (typeof ACCAO === 'object') { ACCAO.ver_documento = '🪪 Viu documento'; ACCAO.bloqueado_24h = ACCAO.bloqueado_24h || '⛔ Bloqueado 24 h'; }

/* MOVAYAKO 1.1.6 — lugares de Chimoio (módulo isolado; só embrulha funções existentes, não altera outros ficheiros)
 *  • LUG.set/LUG.load: lê pop [10] e categoria [11] de app_locais_todos; renova a cache antiga (formato 1.1.0) logo à primeira abertura
 *  • LUG.search (sem rede / resposta imediata): acentos, x/ch, nh/ny, w/u, ç/ss/s, z/s, erros de 1 letra, várias palavras em qualquer ordem,
 *    categorias («bomba», «hospital», «igreja», «chapa», «farmácia»… → os mais perto), «perto de X», ruas; ordena por nome + popularidade + distância
 *  • pesquisa: ao escrever, Guardados e Recentes que correspondem aparecem primeiro; botão «Sugerir local»; atribuição das fontes
 *  • destino com posição aproximada → abre o pino nesse sítio para o passageiro acertar o ponto exacto antes de pedir
 *  • «Sugerir local» (passageiro): marca no mapa + nome/tipo/referência → app_lugar_sugerir (pendente até o administrador aprovar);
 *    sem a função no servidor guarda no telemóvel e envia mais tarde
 *  • Administração: separador «📍 Lugares» com as sugestões pendentes (Aprovar / Duplicado / Rejeitar)
 */
var LUG116 = {
  fon: function (k) {   // = chave_fon no servidor
    return String(k || '').replace(/c([ei])/g, 's$1').replace(/z/g, 's').replace(/k/g, 'c').replace(/(^|[^c])h/g, '$1').replace(/([a-z])\1+/g, '$1');
  },
  CATS: [
    [/^(hospita|hosp)/, ['Hospital', 'Centro de saúde', 'Clínica']],
    [/^(centro de saude|posto de saude|saude|clinica|consultorio|medico)/, ['Centro de saúde', 'Clínica', 'Hospital']],
    [/^(bomba|combust|gasolina|gasoleo)/, ['Bomba de combustível']],
    [/^(igreja|paroquia|templo|catedral|capela|mesquita|masjid)/, ['Igreja/Mesquita']],
    [/^(mercado|feira|bazar)$/, ['Mercado']],
    [/^(terminal|capa|capas|paragem|macimbombo|autocaro|transporte)/, ['Terminal', 'Paragem']],
    [/^(banco|bancos)$/, ['Banco']], [/^(atm|multibanco|caixa)/, ['Multibanco', 'Banco']], [/^farmacia/, ['Farmácia']],
    [/^(escola|escolas|colegio|primaria|secundaria)$/, ['Escola']], [/^(universidade|faculdade)/, ['Universidade']],
    [/^(hotel|hoteis|pensao|lodge|residencial|dormir)/, ['Hotel', 'Pensão/Lodge']], [/^(restaurante|comer|take ?aua)/, ['Restaurante', 'Café']],
    [/^(bar|bares|barraca)$/, ['Bar', 'Discoteca']], [/^(policia|esquadra|prm)/, ['Polícia']], [/^(supermercado|super|loja)/, ['Supermercado', 'Comércio', 'Loja']],
    [/^cemiterio/, ['Cemitério']], [/^(estacao|comboio|cfm)/, ['Estação']], [/^(campo|estadio|futebol)/, ['Estádio', 'Desporto']]
  ],
  PERTO: /^(perto|junto|ao lado|atras|atrás|em frente|frente|defronte|próximo|proximo)\s+((d[eoa]s?|à|ao|a|aos|às)\s+)?/i,
  TIPOS: ['Loja', 'Mercado', 'Banca/Barraca', 'Restaurante', 'Bar', 'Escola', 'Igreja/Mesquita', 'Centro de saúde', 'Farmácia', 'Paragem', 'Terminal',
          'Bomba de combustível', 'Instituição', 'Hotel', 'Pensão/Lodge', 'Campo/Desporto', 'Oficina', 'Bairro/Zona', 'Rua', 'Outro'],
  score: function (x, k, kf, toks, cats) {
    var s = 0;
    for (var i = 0; i < x.keys.length; i++) {
      var key = x.keys[i], kfx = x.fon[i], v = 0;
      if (key === k) v = 100; else if (kfx === kf) v = 95; else if (key.indexOf(k) === 0) v = 90; else if (kfx.indexOf(kf) === 0) v = 86;
      else if (key.indexOf(' ' + k) >= 0) v = 80; else if (kfx.indexOf(' ' + kf) >= 0) v = 76; else if (key.indexOf(k) >= 0) v = 66;
      else if (k.length >= 4 && (lev1(key.slice(0, k.length), k) || lev1(key.slice(0, k.length + 1), k) || lev1(kfx.slice(0, kf.length), kf))) v = 58;
      if (v > s) s = v;
    }
    if (!s && toks.length >= 2) {
      var all = x.keys.join(' | ') + ' | ' + x.fon.join(' | ');
      if (toks.every(function (t) { return all.indexOf(t) >= 0 || all.indexOf(LUG116.fon(t)) >= 0; })) s = 82;
    }
    if (cats && cats.indexOf(x.type) >= 0) s = Math.max(s, 78);
    return s;
  },
  search: function (q, near) {
    if (!LUG.list) return null;
    var perto = LUG116.PERTO.test(String(q).trim()), raw = String(q).trim().replace(LUG116.PERTO, '');
    var k = chave(raw); if (k.length < 2 && !/^[0-9]$/.test(k)) return [];
    var kf = LUG116.fon(k), cats = null;
    LUG116.CATS.forEach(function (c) { if (!cats && c[0].test(k)) cats = c[1]; });
    var toks = k.split(' ').filter(function (t) { return t.length >= 2 && ['de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na'].indexOf(t) < 0; });
    var out = [];
    LUG.list.forEach(function (x) {
      if (!x.fon) x.fon = x.keys.map(LUG116.fon);
      var s = LUG116.score(x, k, kf, toks, cats); if (!s) return;
      s += Math.min(x.pop || 0, 10) * 0.6 - (x.prio || 0) * 1.2 - (x.aprox ? 1 : 0);
      if (near) { var d = haversine(near, x); s -= (cats && cats.indexOf(x.type) >= 0) ? Math.min(30, d / 250) : Math.min(10, d / 1200); }
      out.push({ s: s, x: x });
    });
    out.sort(function (a, b) { return b.s - a.s; });
    var res = out.slice(0, 8).map(function (o) { return LUG.fmt(o.x); });
    if (perto && out.length) {
      var a = out[0].x;
      var viz = LUG.list.filter(function (x) { return x !== a && !x.aprox && !LUG_AREA[x.type] && !LUG_SKIP_MAP[x.type] && x.type !== 'Monte' && haversine(a, x) <= 600; })
        .sort(function (p, r) { return haversine(a, p) - haversine(a, r); }).slice(0, 6)
        .map(function (x) { var f = LUG.fmt(x, 'perto de ' + a.name); f.address += ' · ' + km(haversine(a, x)) + ' de ' + a.name; return f; });
      res = [LUG.fmt(a)].concat(viz);
    }
    return res.length ? res : null;
  },
  // Guardados/Recentes que correspondem ao que se escreve
  meus: function (q) {
    var k = chave(q), kf = LUG116.fon(k); if (k.length < 2) return [];
    var m = function (x) { var n = chave((x.name || '') + ' ' + (x.address || '')); return n.indexOf(k) >= 0 || LUG116.fon(n).indexOf(kf) >= 0; };
    var sv = (PL.saved || []).filter(m).slice(0, 3).map(function (x) { return { x: x, ic: x.kind === 'casa' ? '🏠' : x.kind === 'trabalho' ? '💼' : '⭐' }; });
    var rc = (PL.recent || []).filter(m).filter(function (x) { return !sv.some(function (s) { return s.x.name === x.name; }); }).slice(0, 3).map(function (x) { return { x: x, ic: '🕘' }; });
    return sv.concat(rc);
  },
  pick: function (mode, x) {   // = pickRes() de openSearch
    closeSearch();
    if (/^save-/.test(mode)) { var kind = mode.slice(5); PL.save(kind, kind === 'casa' ? 'Casa' : 'Trabalho', x).then(function () { toast((kind === 'casa' ? 'Casa' : 'Trabalho') + ' guardado'); }); if (S.screen === 'passageiro' && S.pstate === 'idle') pIdle(); return; }
    if (mode === 'pick') { setPickup(x, x.name || x.address); MAPV.setView(x, 16); if (S.pstate === 'route') showRoute(); return; }
    chooseDest(x);
  },
  fila: function () { return LS.get('lug116_fila', []); },
  enviar: function (s) {
    return API.rpcOpt('app_lugar_sugerir', { p_nome: s.nome, p_tipo: s.tipo, p_lat: s.lat, p_lon: s.lon, p_referencia: s.ref || null, p_papel: s.papel || null }, '__falta');
  },
  despejar: function () {   // envia sugestões guardadas no telemóvel quando o servidor já tiver a função
    var f = LUG116.fila(); if (!f.length || !API.session) return;
    var s = f[0];
    LUG116.enviar(s).then(function (r) { if (r === '__falta') return; LS.set('lug116_fila', LUG116.fila().slice(1)); setTimeout(LUG116.despejar, 1500); }).catch(function () {});
  },
  sugerir: function (nome) {
    if (!API.session) { toast('Entre na sua conta para sugerir um local.', true); return; }
    if (S.screen !== 'passageiro' || !MAPV.m || typeof pickDestOnMap !== 'function') { toast('Abra o mapa do passageiro para marcar o local.', true); return; }
    var back = S.pstate;
    pickDestOnMap();
    S.pstate = 'pickdest';
    $('#sb').innerHTML = '<h3 style="margin-top:4px">Sugerir um local</h3><p class="small muted">Mova o mapa até o pino ficar em cima do local (portão, porta ou paragem).</p>' +
      '<div class="row" style="margin-top:10px"><button class="btn ghost" id="sgNo">Voltar</button><button class="btn" id="sgOk">É aqui</button></div>';
    $('#sgNo').onclick = function () { pIdle(); };
    $('#sgOk').onclick = function () {
      var c = MAPV.center();
      modal('<h2>Sugerir local</h2><p class="small muted">' + esc(GEO.reverse(c)) + '</p>' +
        '<label>Nome do local</label><input id="sgN" maxlength="120" value="' + esc(nome || '') + '" placeholder="Ex.: Barraca do Sr. João">' +
        '<label>Tipo</label><select id="sgT">' + LUG116.TIPOS.map(function (t) { return '<option>' + esc(t) + '</option>'; }).join('') + '</select>' +
        '<label>Referência (opcional)</label><input id="sgR" maxlength="300" placeholder="Ex.: ao lado da bomba Galp, portão azul">' +
        '<p class="tiny muted">O administrador da MOVAYAKO confirma antes de aparecer para todos.</p>' +
        '<div class="row" style="margin-top:10px"><button class="btn ghost" id="sgC">Cancelar</button><button class="btn" id="sgE">Enviar</button></div>', function (m) {
        $('#sgC', m).onclick = closeModal;
        $('#sgE', m).onclick = function () {
          var b = this, s = { nome: $('#sgN', m).value.trim(), tipo: $('#sgT', m).value, ref: $('#sgR', m).value.trim(), lat: c.lat, lon: c.lon, papel: S.role === 'parceiro' ? 'parceiro' : 'passageiro', em: Date.now() };
          if (s.nome.length < 2) return toast('Escreva o nome do local.', true);
          busy(b, true);
          LUG116.enviar(s).then(function (r) {
            closeModal(); pIdle();
            if (r === '__falta') { var f = LUG116.fila(); f.push(s); LS.set('lug116_fila', f.slice(-20)); toast('Sugestão guardada no telemóvel; será enviada quando o serviço estiver activo.'); return; }
            if (r && r.ja_existe) toast('Esse local já existe: «' + r.nome + '». Obrigado!');
            else toast('Obrigado! O administrador vai confirmar o local.');
          }).catch(function (e) { busy(b, false); toast(errMsg(e), true); });
        };
      });
    };
  },
  // separador da administração
  admin: function (body) {
    var est = LUG116.aEst || 'pendente';
    body.innerHTML = '<div class="seg" id="lgE">' + [['pendente', 'Pendentes'], ['aprovado', 'Aprovadas'], ['rejeitado', 'Rejeitadas']].map(function (t) { return '<button data-e="' + t[0] + '" class="' + (est === t[0] ? 'on' : '') + '">' + t[1] + '</button>'; }).join('') +
      '</div><div id="lgL"><div class="center" style="padding:30px"><div class="spinner dk"></div></div></div>';
    $$('#lgE button', body).forEach(function (b) { b.onclick = function () { LUG116.aEst = b.dataset.e; LUG116.admin(body); }; });
    ADM.rpc('app_admin_lugares_sugestoes', { p_estado: est }).then(function (l) {
      var L = $('#lgL', body); if (!L) return;
      if (!l || !l.length) { L.innerHTML = '<div class="card"><p class="muted">Sem sugestões ' + (est === 'pendente' ? 'pendentes' : est === 'aprovado' ? 'aprovadas' : 'rejeitadas') + '.</p></div>'; return; }
      L.innerHTML = l.map(function (s, i) {
        return '<div class="card"><b>' + esc(s.nome) + '</b> <span class="pill">' + esc(s.tipo) + '</span>' +
          '<p class="small muted">' + esc(s.referencia || '') + (s.referencia ? '<br>' : '') + 'Por ' + esc(s.autor_nome || '—') + ' (' + esc(s.autor_papel || '?') + ') · ' + esc(dt(s.criado_em)) + '</p>' +
          (s.perto && s.perto.length ? '<p class="tiny muted">Perto: ' + s.perto.map(function (p) { return esc(p.nome) + ' (' + km(p.m) + ')'; }).join(', ') + '</p>' : '') +
          '<div class="row"><button class="btn ghost sm" data-v="' + i + '">Ver no mapa</button>' + (est === 'pendente' ? '<button class="btn line sm" data-d="' + i + '">Duplicado</button><button class="btn line sm" data-r="' + i + '">Rejeitar</button><button class="btn sm" data-a="' + i + '">Aprovar</button>' : '') + '</div></div>';
      }).join('');
      var dec = function (s, d, extra) {
        return ADM.rpc('app_admin_lugar_decidir', Object.assign({ p_id: s.id, p_decisao: d }, extra || {})).then(function () { toast(d === 'aprovar' ? 'Local aprovado — já aparece na pesquisa' : 'Registado'); LS.set('lug110', null); LUG116.admin(body); });
      };
      $$('[data-v]', L).forEach(function (b) { b.onclick = function () { var s = l[+b.dataset.v]; openExternal('https://www.openstreetmap.org/?mlat=' + s.lat + '&mlon=' + s.lon + '#map=18/' + s.lat + '/' + s.lon); }; });
      $$('[data-d]', L).forEach(function (b) { b.onclick = function () { dec(l[+b.dataset.d], 'duplicado').catch(function (e) { toast(errMsg(e), true); }); }; });
      $$('[data-r]', L).forEach(function (b) { b.onclick = function () {
        var s = l[+b.dataset.r];
        modal('<h2>Rejeitar «' + esc(s.nome) + '»</h2><label>Motivo</label><input id="lrM" maxlength="300" placeholder="Ex.: local não existe / posição errada"><div class="row" style="margin-top:12px"><button class="btn ghost" id="lrC">Cancelar</button><button class="btn" id="lrO">Rejeitar</button></div>', function (m) {
          $('#lrC', m).onclick = closeModal;
          $('#lrO', m).onclick = function () { var bb = this; busy(bb, true); dec(s, 'rejeitar', { p_motivo: $('#lrM', m).value.trim() }).then(closeModal).catch(function (e) { busy(bb, false); toast(errMsg(e), true); }); };
        });
      }; });
      $$('[data-a]', L).forEach(function (b) { b.onclick = function () {
        var s = l[+b.dataset.a];
        modal('<h2>Aprovar local</h2><label>Nome</label><input id="laN" value="' + esc(s.nome) + '"><label>Tipo</label><input id="laT" value="' + esc(s.tipo) + '">' +
          '<label>Outros nomes (separados por vírgula)</label><input id="laA" placeholder="Ex.: Barraca do João, Ponto do João">' +
          '<div class="row" style="margin-top:12px"><button class="btn ghost" id="laC">Cancelar</button><button class="btn" id="laO">Aprovar</button></div>', function (m) {
          $('#laC', m).onclick = closeModal;
          $('#laO', m).onclick = function () {
            var bb = this; busy(bb, true);
            var al = $('#laA', m).value.split(',').map(function (x) { return x.trim(); }).filter(Boolean);
            dec(s, 'aprovar', { p_nome: $('#laN', m).value.trim(), p_tipo: $('#laT', m).value.trim(), p_aliases: al }).then(closeModal).catch(function (e) { busy(bb, false); toast(errMsg(e), true); });
          };
        });
      }; });
    }).catch(function (e) {
      var L = $('#lgL', body); if (!L) return;
      L.innerHTML = '<div class="card"><p class="muted">' + (/Could not find the function|PGRST202/i.test((e && e.message) || '') || (e && e.status === 404)
        ? 'O servidor ainda não tem as sugestões de lugares (falta aplicar mova_116b_sugerir_local.sql).' : esc(errMsg(e))) + '</p></div>';
    });
  }
};

/* ---------------- ganchos (embrulham o que já existe) ---------------- */
(function () {
  var set0 = LUG.set;
  LUG.set = function (d) {
    set0(d);
    if (LUG.list && d && d.lugares) d.lugares.forEach(function (r, i) { var x = LUG.list[i]; if (x) { x.pop = +r[10] || 0; x.cat = r[11] || ''; x.fon = x.keys.map(LUG116.fon); } });
  };
  var load0 = LUG.load;
  LUG.load = function () {   // cache do formato 1.1.0 (sem pop) → buscar já a lista nova
    var c = LS.get('lug110', null);
    if (c && c.d && c.d.lugares && c.d.lugares[0] && c.d.lugares[0].length < 11) { c.ts = 0; LS.set('lug110', c); }
    return load0();
  };
  LUG.search = LUG116.search;

  if (typeof chooseDest === 'function') {
    var cd0 = chooseDest;
    chooseDest = function (d) {
      if (d && d.aprox && !d._ok && S.screen === 'passageiro' && MAPV.m && typeof pickDestOnMap === 'function') {
        MAPV.setView(d, 17, false); pickDestOnMap();
        $('#sb').innerHTML = '<h3 style="margin-top:4px">' + esc(d.name || 'Destino') + '</h3><p class="small muted">A posição deste local é aproximada. Mova o mapa para pôr o pino no sítio exacto.</p>' +
          '<div class="row" style="margin-top:10px"><button class="btn ghost" id="pdNo">Voltar</button><button class="btn" id="pdOk">Confirmar destino</button></div>';
        $('#pdNo').onclick = function () { pIdle(); };
        $('#pdOk').onclick = function () { var c = MAPV.center(); cd0({ lat: c.lat, lon: c.lon, name: d.name, address: 'ajustado no mapa · ' + GEO.reverse(c), _ok: 1 }); };
        return;
      }
      return cd0(d);
    };
  }

  if (typeof openSearch === 'function') {
    var os0 = openSearch;
    openSearch = function (mode) {
      os0(mode);
      var el = $('#search'); if (!el) return;
      var inp = mode === 'pick' ? $('#sA', el) : $('#sB', el), res = $('#sRes', el); if (!inp || !res) return;
      var deco = function () {
        var q = inp.value.trim();
        if (!q || $('#lug116', res)) return;
        var mine = /^save-/.test(mode) ? [] : LUG116.meus(q);
        var top = document.createElement('div'); top.id = 'lug116';
        top.innerHTML = mine.length ? '<div class="sec">Os seus lugares</div>' + mine.map(function (o, i) { return '<button class="place" data-m="' + i + '"><span class="ic">' + o.ic + '</span><span class="tx"><b>' + esc(o.x.name) + '</b><span>' + esc(o.x.address || '') + '</span></span></button>'; }).join('') + '<div class="sec">Lugares</div>' : '';
        res.insertBefore(top, res.firstChild);
        $$('[data-m]', top).forEach(function (b) { b.onclick = function () { LUG116.pick(mode, mine[+b.dataset.m].x); }; });
        var foot = document.createElement('div'); foot.className = 'lug116-foot'; foot.style.cssText = 'padding:10px 4px 24px';
        foot.innerHTML = (/^save-|^pick$/.test(mode) ? '' : '<button class="btn ghost" id="sgBtn">➕ Não encontra? Sugerir local</button>') +
          '<p class="tiny muted center" style="margin-top:8px">Lugares: © colaboradores do OpenStreetMap (ODbL), Overture Maps, GeoNames, Wikidata, INE/OCHA, MISAU, MINEDH.</p>';
        res.appendChild(foot);
        if ($('#sgBtn', foot)) $('#sgBtn', foot).onclick = function () { LUG116.sugerir(q.replace(LUG116.PERTO, '')); };
      };
      try { new MutationObserver(deco).observe(res, { childList: true }); } catch (e) {}
    };
  }

  if (SCREENS.adminPainel) {
    var ap0 = SCREENS.adminPainel;
    SCREENS.adminPainel = function () {
      var mine = ADM.tab === 'lugares';
      if (mine) ADM.tab = '__lugares';
      ap0();
      if (mine) ADM.tab = 'lugares';
      var tabs = $('#admTabs'); if (!tabs) return;
      var b = document.createElement('button'); b.dataset.t = 'lugares'; b.textContent = '📍 Lugares'; if (mine) { $$('#admTabs button').forEach(function (x) { x.classList.remove('on'); }); b.className = 'on'; }
      b.onclick = function () { ADM.tab = 'lugares'; try { LIVE.adminStop(); } catch (e) {} MAPV.destroy(); clearTimeout(ADM.mt); go('admin'); };
      tabs.appendChild(b);
      if (mine && $('#admBody')) LUG116.admin($('#admBody'));
    };
  }
  setTimeout(LUG116.despejar, 8000);
})();

/* ================= MOVAYAKO 1.1.6 — ecrãs para qualquer telemóvel (módulo isolado; só embrulha funções existentes) =================
 *  • CAM116   câmara em ecrã inteiro: vídeo a cobrir o ecrã (object-fit: cover), guia oval (selfie) ou rectangular (documento),
 *             botão de disparo grande (84 px) fixo em baixo dentro da zona segura, «Virar câmara» e «Cancelar» sempre visíveis,
 *             depois da foto: «↺ Repetir» e «✅ Usar esta» como dois botões grandes; sem permissão: instruções grandes + «Tentar de novo».
 *             Mantém os ids da 1.1.3 (#sV vídeo, #sShot disparo/usar, #sNo cancelar/repetir) e a mesma promessa {blob, done, fail}.
 *  • Documentos/veículo/sugestões: tocar em «📷 Foto» oferece «Tirar foto agora» (câmara de trás, guia do documento) ou «Galeria / PDF».
 *  • ACTBAR   nos ecrãs com mapa os botões principais saem da folha e ficam numa barra fixa em baixo (sempre visível, acima do teclado):
 *             parceiro: «Está OFFLINE/ONLINE», código de recolha + «Iniciar viagem» / «Cheguei» / «Terminar viagem» + SOS;
 *             passageiro: «Pedir …», «Cancelar pedido», «Tirar selfie e ver o código», código de recolha, «Pedir de novo», «Cancelar viagem».
 *  • Folha inferior com alturas proporcionais ao ecrã (telemóveis pequenos continuam a ver o mapa).
 *  • Janelas (modal): botões finais fixos em baixo da janela; janela nunca maior do que o ecrã visível.
 *  • Teclado: visualViewport → a app encolhe acima do teclado e o campo com foco fica visível (também em WebView sem adjustResize).
 *  • Botões principais das páginas (Entrar, Continuar, Submeter) ficam presos ao fundo enquanto se desloca o formulário.
 */
var UI116 = {
  root: document.documentElement,
  isSmall: function () { return (window.innerHeight || 700) < 700 || (window.innerWidth || 400) < 360; }
};

/* ---------------- teclado / viewport visível ---------------- */
(function () {
  var vv = window.visualViewport, last = -1;
  var upd = function () {
    var ih = window.innerHeight || 0, h = vv ? vv.height : ih, top = vv ? vv.offsetTop : 0;
    var kb = Math.max(0, Math.round(ih - h - top));
    if (kb < 60) kb = 0;                                   // barras do navegador a mexer não contam como teclado
    if (kb !== last) { last = kb; UI116.root.style.setProperty('--kb', kb + 'px'); UI116.root.classList.toggle('kb-open', kb > 0); }
    UI116.root.style.setProperty('--vvh', Math.round(h) + 'px');
  };
  if (vv) { vv.addEventListener('resize', upd); vv.addEventListener('scroll', upd); }
  window.addEventListener('resize', upd); window.addEventListener('orientationchange', function () { setTimeout(upd, 300); });
  upd();
  // campo com foco: garantir que fica visível acima do teclado
  document.addEventListener('focusin', function (e) {
    var el = e.target; if (!el || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.type === 'checkbox' || el.type === 'radio' || el.type === 'file') return;
    setTimeout(function () {
      if (document.activeElement !== el) return;
      var r = el.getBoundingClientRect(), vh = vv ? vv.height : window.innerHeight;
      if (r.bottom > vh - 70 || r.top < 0) { try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (x) { el.scrollIntoView(); } }
    }, 350);
  });
})();

/* ---------------- câmara em ecrã inteiro ---------------- */
var CAM116 = {
  stream: null,
  cams: null,
  stop: function () { if (CAM116.stream) { CAM116.stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} }); } CAM116.stream = null; SELFIE.stream = null; },
  close: function () { CAM116.stop(); var o = $('#camfs'); if (o) o.remove(); document.documentElement.classList.remove('cam-open'); },
  permSteps: function () {
    return IS_APK
      ? '<li>Abra as <b>Definições</b> do telemóvel</li><li><b>Apps</b> → <b>MOVAYAKO</b> → <b>Permissões</b></li><li><b>Câmara</b> → <b>Permitir</b></li><li>Volte aqui e toque em <b>Tentar de novo</b></li>'
      : '<li>Toque no <b>cadeado 🔒</b> (ou ⓘ) ao lado do endereço, em cima</li><li><b>Permissões</b> → <b>Câmara</b> → <b>Permitir</b></li><li>Se não aparecer: Definições do Chrome → Definições de sites → Câmara</li><li>Volte aqui e toque em <b>Tentar de novo</b></li>';
  },
  // o = {titulo, aviso, botao, modo: 'selfie'|'doc'} → Promise<{blob, done(), fail(e)}>
  open: function (o) {
    o = o || {};
    var doc = o.modo === 'doc';
    return new Promise(function (resolve, reject) {
      CAM116.close();
      var facing = doc ? 'environment' : 'user', blob = null, state = 'abrir', tmo = null, settled = false;
      var el = document.createElement('div'); el.id = 'camfs'; el.className = 'camfs ' + (doc ? 'doc' : 'user'); el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
      el.innerHTML =
        '<div class="cv"><video id="sV" playsinline autoplay muted></video><img id="sI" class="pv hidden" alt="Pré-visualização da foto"><div class="guide" aria-hidden="true"></div></div>' +
        '<div class="ctop"><button class="cbtn" id="sX" aria-label="Fechar a câmara">✕</button><div class="ctitle"><b>' + esc(o.titulo || (doc ? 'Fotografar documento' : 'Selfie de segurança')) + '</b>' + (doc ? '' : '<small>📷 Só câmara ao vivo — sem galeria</small>') + '</div>' +
          (o.aviso ? '<button class="cbtn" id="sInfo" aria-label="Porquê esta foto?">ℹ️</button>' : '<span class="cbtn ghost" aria-hidden="true"></span>') + '</div>' +
        (o.aviso ? '<div class="cnote hidden" id="sNote"><div>' + o.aviso + '</div><button class="btn" id="sNoteOk">Entendi</button></div>' : '') +
        '<div class="cmsg" id="sM" role="status" aria-live="polite">' + (doc ? 'A abrir a câmara de trás…' : 'A abrir a câmara da frente…') + '</div>' +
        '<div class="cperm hidden" id="sPerm"><div class="ic">📷</div><h2 id="sPermT">Sem permissão para a câmara</h2><p id="sPermP">A MOVAYAKO precisa da câmara ' + (doc ? 'para fotografar o documento.' : 'para a selfie de segurança (só câmara ao vivo, sem galeria).') + '</p>' +
          '<ol id="sPermL">' + CAM116.permSteps() + '</ol><div class="cpb"><button class="btn" id="sRetry">🔄 Tentar de novo</button><button class="btn ghost" id="sNo2">Cancelar</button></div></div>' +
        '<div class="cbot"><button class="cbtn wide" id="sNo" aria-label="Cancelar">Cancelar</button><button class="shutter" id="sShot" disabled aria-label="Tirar foto"><span class="lbl">📸</span></button>' +
          '<button class="cbtn wide" id="sFlip" aria-label="Virar a câmara">🔄<span class="t">Virar</span></button></div>';
      document.body.appendChild(el); document.documentElement.classList.add('cam-open');
      var v = $('#sV', el), img = $('#sI', el), shot = $('#sShot', el), no = $('#sNo', el), msg = $('#sM', el), flip = $('#sFlip', el);
      var setState = function (s) {
        state = s; el.classList.toggle('pv', s === 'preview'); el.classList.toggle('perm', s === 'perm');
        $('#sPerm', el).classList.toggle('hidden', s !== 'perm');
        if (s === 'preview') { shot.innerHTML = '✅ ' + esc(o.botao || 'Usar esta'); shot.setAttribute('aria-label', o.botao || 'Usar esta foto'); no.textContent = '↺ Repetir'; no.setAttribute('aria-label', 'Repetir a foto'); }
        else { shot.innerHTML = '<span class="lbl">📸</span>'; shot.setAttribute('aria-label', 'Tirar foto'); no.innerHTML = '<span class="ic">✕</span><span class="t">Cancelar</span>'; no.setAttribute('aria-label', 'Cancelar'); }
      };
      var cancel = function () { if (settled) return; settled = true; clearTimeout(tmo); CAM116.close(); var e = new Error('cancelado'); e.cancelled = true; reject(e); };
      var start = function () {
        CAM116.stop(); clearTimeout(tmo); shot.disabled = true; setState('abrir');
        el.classList.toggle('user', facing === 'user');
        msg.textContent = facing === 'user' ? 'A abrir a câmara da frente…' : 'A abrir a câmara de trás…';
        var md = navigator.mediaDevices;
        if (!md || !md.getUserMedia) {
          $('#sPermT', el).textContent = 'A câmara não está disponível aqui';
          $('#sPermP', el).textContent = 'Este navegador não deixa usar a câmara. Actualize a app MOVAYAKO ou abra-a no Chrome.';
          $('#sPermL', el).innerHTML = '<li>Instale/actualize a app MOVAYAKO (Android)</li><li>Ou abra o endereço da app no <b>Chrome</b> actualizado</li>';
          return setState('perm');
        }
        var big = doc ? { width: { ideal: 1600 }, height: { ideal: 1200 } } : { width: { ideal: 720 }, height: { ideal: 960 } };
        tmo = setTimeout(function () { if (state === 'abrir') msg.textContent = 'A câmara está a demorar… Se não abrir, feche e toque de novo.'; }, 8000);
        md.getUserMedia({ video: Object.assign({ facingMode: { ideal: facing } }, big), audio: false }).then(function (st) {
          if (settled || !document.body.contains(el)) { st.getTracks().forEach(function (t) { t.stop(); }); return; }
          CAM116.stream = st; SELFIE.stream = st; v.srcObject = st; clearTimeout(tmo);
          var p = v.play && v.play(); if (p && p.catch) p.catch(function () {});
          msg.textContent = doc ? 'Documento dentro do rectângulo, sem reflexos' : 'Cara dentro do oval, com luz';
          shot.disabled = false; setState('live');
          if (CAM116.cams == null && md.enumerateDevices) md.enumerateDevices().then(function (l) { CAM116.cams = l.filter(function (d) { return d.kind === 'videoinput'; }).length; }).catch(function () {});
        }, function (e) {
          clearTimeout(tmo);
          var n = e && e.name;
          if (n === 'NotAllowedError' || n === 'SecurityError' || n === 'PermissionDeniedError') {
            $('#sPermT', el).textContent = 'Sem permissão para a câmara'; $('#sPermL', el).innerHTML = CAM116.permSteps();
          } else if (n === 'NotReadableError' || n === 'TrackStartError' || n === 'AbortError') {
            $('#sPermT', el).textContent = 'A câmara está ocupada';
            $('#sPermP', el).textContent = 'Outra app (ou outra janela) está a usar a câmara.';
            $('#sPermL', el).innerHTML = '<li>Feche a outra app que usa a câmara (WhatsApp, Câmara…)</li><li>Volte aqui e toque em <b>Tentar de novo</b></li>';
          } else {
            $('#sPermT', el).textContent = 'Não foi possível abrir a câmara';
            $('#sPermP', el).textContent = facing === 'user' ? 'O telemóvel não deixou abrir a câmara da frente.' : 'O telemóvel não deixou abrir a câmara de trás.';
            $('#sPermL', el).innerHTML = '<li>Toque em <b>Tentar de novo</b></li><li>Se continuar, reinicie o telemóvel e abra a MOVAYAKO outra vez</li>';
          }
          setState('perm');
        });
      };
      no.onclick = function () {
        if (state === 'preview') { blob = null; img.classList.add('hidden'); v.classList.remove('hidden'); setState('live'); msg.textContent = doc ? 'Documento dentro do rectângulo, sem reflexos' : 'Cara dentro do oval, com luz'; return; }
        cancel();
      };
      $('#sX', el).onclick = cancel; $('#sNo2', el).onclick = cancel; $('#sRetry', el).onclick = start;
      if ($('#sInfo', el)) $('#sInfo', el).onclick = function () { $('#sNote', el).classList.toggle('hidden'); };
      if ($('#sNoteOk', el)) $('#sNoteOk', el).onclick = function () { $('#sNote', el).classList.add('hidden'); };
      flip.onclick = function () {
        if (CAM116.cams === 1) return toast('Este telemóvel só tem uma câmara.', true);
        facing = facing === 'user' ? 'environment' : 'user'; start();
      };
      shot.onclick = function () {
        if (state === 'preview' && blob) {
          busy(shot, true); var b = blob;
          resolve({ blob: b, done: function () { settled = true; CAM116.close(); }, fail: function (e) { busy(shot, false); toast(errMsg(e), true); } });
          return;
        }
        var w = v.videoWidth, h = v.videoHeight; if (!w || !h) return toast('A câmara ainda não está pronta.', true);
        var max = doc ? 1600 : 720, k = Math.min(1, max / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        c.toBlob(function (bb) {
          if (!bb || bb.size < 4000) return toast('A foto ficou escura ou vazia. Tente de novo com mais luz.', true);
          blob = bb; img.src = URL.createObjectURL(bb); img.classList.remove('hidden'); v.classList.add('hidden');
          img.classList.toggle('mirror', facing === 'user');
          msg.textContent = doc ? 'Lê-se bem? Se não, repita.' : 'Ficou bem? A cara vê-se com clareza?';
          setState('preview');
        }, 'image/jpeg', doc ? 0.86 : 0.82);
      };
      start();
    });
  }
};
// a selfie (passageiro e parceiro) passa a usar a câmara em ecrã inteiro — mesma interface que a 1.1.3
SELFIE.cam = function (o) { return CAM116.open({ titulo: o && o.titulo, aviso: o && o.aviso, botao: o && o.botao, modo: 'selfie' }); };
SELFIE.stop = function () { CAM116.stop(); };

/* ---------------- fotografias de documentos / veículo / sugestões: câmara ou galeria ---------------- */
document.addEventListener('click', function (e) {
  var lab = e.target && e.target.closest && e.target.closest('label');
  if (!lab || e.target.tagName === 'INPUT') return;
  var inp = lab.querySelector('input[type=file]');
  if (!inp || !/image/.test(inp.accept || '') || inp.disabled) return;
  e.preventDefault(); e.stopPropagation();
  var isFace = inp.dataset.doc === 'foto_perfil', pdf = /pdf/.test(inp.accept);
  var nome = inp.dataset.doc ? (DOC_LABEL[inp.dataset.doc] || 'Documento') : 'Fotografia';
  modal('<h2>📷 ' + esc(nome) + '</h2><p class="muted small">Fotografe com boa luz, sem reflexos, com tudo legível.</p>' +
    '<button class="btn" id="phCam">📸 Tirar foto agora</button><div style="height:10px"></div>' +
    '<button class="btn dark" id="phGal">🖼️ Escolher da galeria' + (pdf ? ' ou PDF' : '') + '</button><div style="height:10px"></div>' +
    '<button class="btn ghost" id="phNo">Cancelar</button>', function (m) {
    $('#phNo', m).onclick = closeModal;
    $('#phGal', m).onclick = function () { closeModal(); inp.click(); };
    $('#phCam', m).onclick = function () {
      closeModal();
      CAM116.open({ modo: isFace ? 'selfie' : 'doc', titulo: nome, botao: 'Usar esta foto' }).then(function (r) {
        try {
          var f = new File([r.blob], (inp.dataset.doc || 'foto') + '-' + Date.now() + '.jpg', { type: 'image/jpeg' });
          var dt = new DataTransfer(); dt.items.add(f); inp.files = dt.files;
          r.done();
          if (inp.onchange) inp.onchange({ target: inp }); else inp.dispatchEvent(new Event('change', { bubbles: true }));
        } catch (x) { r.done(); toast('Não foi possível usar a foto aqui. Escolha «Galeria».', true); }
      }, function (er) { if (er && !er.cancelled) toast(errMsg(er), true); });
    };
  });
}, true);

/* ---------------- janelas: botões finais presos ao fundo ---------------- */
(function () {
  var m0 = modal;
  modal = function (html, onMount) {
    return m0(html, function (m) {
      try {
        var box = m.querySelector('.box'), kids = Array.prototype.slice.call(box.children), tail = [];
        for (var i = kids.length - 1; i >= 0; i--) {
          var k = kids[i], isBtn = k.classList.contains('btn') || (k.classList.contains('row') && k.querySelector('.btn') && !k.querySelector('input,select,textarea'));
          var spacer = k.tagName === 'DIV' && !k.className && !k.textContent.trim() && !k.children.length;
          if (isBtn || (spacer && tail.length)) tail.unshift(k); else break;
        }
        while (tail.length && !tail[0].classList.contains('btn') && !tail[0].classList.contains('row')) tail.shift();
        var real = tail.filter(function (k) { return k.classList.contains('btn') || k.classList.contains('row'); });
        if (real.length > 2) tail = [real[real.length - 1]];   // lista de opções: só «Fechar/Voltar» fica preso ao fundo
        if (tail.length && tail.length < kids.length) {
          var f = document.createElement('div'); f.className = 'mfoot';
          tail.forEach(function (k) { f.appendChild(k); });
          box.appendChild(f); box.classList.add('has-foot');
        }
      } catch (e) {}
      if (onMount) onMount(m);
    });
  };
})();

/* ---------------- barra de acções fixa nos ecrãs com mapa ---------------- */
var ACTBAR = {
  // por ordem de aparição na barra
  SEL: ['#bOnline', '.pin-in', '#tPin', '#bSelfie', '#bNext', '#bReq', '#bAgain', '#bCancelTop', '#bCancel'],
  bar: function () {
    var mw = $('.mapwrap'); if (!mw || !$('#sb', mw)) return null;
    var b = $('#actbar', mw);
    if (!b) { b = document.createElement('div'); b.id = 'actbar'; b.className = 'actbar'; mw.appendChild(b); ACTBAR.watch(b, mw); }
    return b;
  },
  watch: function (b, mw) {
    var setH = function () { var h = b.children.length ? b.offsetHeight : 0; mw.style.setProperty('--abh', h + 'px'); mw.classList.toggle('has-actbar', h > 0); if (window.__sheetFit) window.__sheetFit(); };
    b.__setH = setH;
    if (window.ResizeObserver) { try { new ResizeObserver(setH).observe(b); } catch (e) {} }
  },
  relocate: function (full) {
    var sb = $('#sb'), b = ACTBAR.bar(); if (!sb || !b) return;
    var found = [];
    ACTBAR.SEL.forEach(function (s) { $$(s, sb).forEach(function (x) { if (found.indexOf(x) < 0) found.push(x); }); });
    if (!found.length && !full) return;
    if (full) b.innerHTML = '';
    found.forEach(function (x) { if (x.id) { var old = $('#' + x.id, b); if (old) old.remove(); } });
    var row = null, sos = null;
    found.forEach(function (x) {
      var node = x;
      if (x.id === 'bReq' && x.parentNode && x.parentNode.classList.contains('row')) node = x.parentNode;   // «Cancelar» + «Pedir …»
      node.classList.add('ab-item');
      if (x.id === 'bNext') {   // parceiro: SOS ao lado do botão principal
        sos = $('#bDSOS', sb);
        row = document.createElement('div'); row.className = 'row ab-row';
        if (sos) { sos.classList.add('ab-sos'); row.appendChild(sos); var acts = sb.querySelector('.acts'); if (acts) acts.style.gridTemplateColumns = 'repeat(' + acts.children.length + ',1fr)'; }
        row.appendChild(x); b.appendChild(row); return;
      }
      if (x.id === 'bCancel' || x.id === 'bCancelTop') x.classList.add('ab-sec');
      b.appendChild(node);
    });
    if (b.__setH) b.__setH();
  }
};
(function () {
  var pending = false, obs;
  var run = function (recs) {
    var full = false, touched = false, sb = $('#sb');
    recs.forEach(function (r) {
      if (r.target === sb) { touched = true; if (r.removedNodes.length && r.addedNodes.length) full = true; }
      else if (r.target && (r.target.classList && r.target.classList.contains('mapwrap') || r.target === document.getElementById('app'))) touched = true;
    });
    if (!touched) return;
    ACTBAR.relocate(full);
    if (obs) obs.takeRecords();   // ignorar as mudanças feitas por nós
  };
  try {
    obs = new MutationObserver(function (recs) { if (pending) return; run(recs); });
    var app0 = document.getElementById('app');
    var attach = function () { if (document.getElementById('app')) obs.observe(document.getElementById('app'), { childList: true, subtree: true }); };
    if (app0) attach(); else document.addEventListener('DOMContentLoaded', attach);
  } catch (e) {}
})();

/* ---------------- folha inferior: alturas proporcionais ao ecrã ---------------- */
(function () {
  var mk0 = makeSheet, fa0 = fabsAbove;
  makeSheet = function (el, snaps, start, onSnap) {
    var orig = snaps.slice(), arr = snaps.slice();
    var fit = function () {
      var mw = el.parentNode, abh = mw ? (parseFloat(getComputedStyle(mw).getPropertyValue('--abh')) || 0) : 0;
      var H = ((mw && mw.clientHeight) || window.innerHeight || 700) - abh;
      orig.forEach(function (s, i) { arr[i] = s === 'max' ? 'max' : Math.max(150, Math.min(s, Math.round(H * 0.58))); });
    };
    fit();
    var api = mk0(el, arr, start, onSnap);
    window.__sheetFit = function () { if (!document.body.contains(el)) return; fit(); api.refresh(); };
    return api;
  };
  fabsAbove = function (v) {
    var mw = $('.mapwrap'), abh = mw ? (parseFloat(getComputedStyle(mw).getPropertyValue('--abh')) || 0) : 0;
    fa0(v + abh);
  };
  window.addEventListener('resize', function () { if (window.__sheetFit) setTimeout(window.__sheetFit, 50); });
})();

/* ---------------- páginas: botão principal preso ao fundo ---------------- */
(function () {
  var CTA = ['#aGo', '#rNext', '#rSubmit', '#nGo', '#nSave', '#fbGo', '#wGo'];
  var mark = function () { CTA.forEach(function (s) { var b = $(s); if (b && b.closest('.scroll')) b.classList.add('cta-sticky'); }); };
  try { new MutationObserver(function () { mark(); }).observe(document.getElementById('app') || document.body, { childList: true }); } catch (e) {}
})();

setTimeout(function () { if (window.__MOVAYAKO) { window.__MOVAYAKO.CAM116 = CAM116; window.__MOVAYAKO.ACTBAR = ACTBAR; } }, 0);

/* ======================================================================================
 * MOVAYAKO 1.1.7 — viagem passo a passo (pedido do dono, 28/12/2026)
 *   1. o parceiro ACEITA → a app do passageiro abre sozinha o passo «Selfie de segurança (obrigatória)» com o texto de consentimento;
 *      não há «agora não»: ou tira a selfie, ou cancela a viagem;
 *   2. selfie guardada (privada, ligada à viagem) → aparece logo o CÓDIGO DE RECOLHA em grande;
 *   3. o parceiro chega, pede o código, escreve-o → ao 4.º algarismo o sistema confirma e INICIA a viagem (sem outro toque);
 *   4. no destino o parceiro toca «Terminar viagem» (com confirmação; aviso automático ao chegar perto do destino) → avaliação.
 *   Regra do cliente: mesmo que o servidor tenha a selfie desligada (mv_config_app selfie_obrigatoria=false), o código só é mostrado
 *   depois de haver selfie desta viagem (app_viagem_selfie.verificado). O servidor continua a ser quem manda (app_seg_pin).
 *   Só embrulha funções existentes (como os módulos 53 e 54); nenhum outro ficheiro foi editado.
 * ====================================================================================== */
var FLOW117 = {
  ACEITE: ['aceite', 'motorista_a_caminho', 'motorista_chegou'],
  CONSENT_V: '1.1.7-1',
  verif: {},        // viagem → selfie confirmada no servidor (passageiro)
  gateTrip: null,   // viagem com o passo da selfie aberto
  pPrev: {}, dPrev: {}, arrived: {},
  esc: function (s) { return esc(s == null ? '' : String(s)); },
  consentHtml: function () {
    return '<div class="g-consent" id="gConsent"><b>🔒 A sua selfie é confidencial</b>' +
      '<p>É tirada ao vivo (sem galeria) e fica guardada <b>em privado, ligada a esta viagem</b>. O parceiro <b>não a vê</b> — só recebe «Passageiro verificado ✔».</p>' +
      '<p>Só a gestão da MOVAYAKO e a polícia, numa investigação (com número de processo, nos termos da lei de Moçambique), a podem abrir — por exemplo depois de um SOS ou de uma queixa. Cada abertura fica registada.</p>' +
      '<p>É apagada ao fim de ' + DIAS_SELFIE + ' dias, salvo queixa, SOS ou investigação.</p>' +
      '<p class="g-agree">Ao tocar em «Concordo — tirar selfie» autoriza este uso. Se não concordar, pode cancelar a viagem.</p></div>';
  },
  stepsHtml: function (n) {
    var L = ['<b>Selfie de segurança</b> <small>obrigatória</small>', 'Recebe o <b>código de recolha</b>', 'Quando o parceiro chegar, diga-lhe o código — <b>a viagem começa</b>', 'No destino, o parceiro <b>termina a viagem</b>'];
    return '<ol class="g-steps">' + L.map(function (x, i) { return '<li class="' + (i < n ? 'done' : i === n ? 'on' : '') + '"><i>' + (i < n ? '✓' : i + 1) + '</i><span>' + x + '</span></li>'; }).join('') + '</ol>';
  },
  drvHtml: function (t) {
    var d = t.driver || {}, v = d.vehicle || {};
    if (!d.name && !v.plate) return '';
    return '<div class="g-drv"><div class="g-av">' + FLOW117.esc(initials(d.name || '')) + '</div><div class="grow"><b>' + FLOW117.esc((d.name || '').split(' ')[0]) + '</b><small>' +
      FLOW117.esc([(CAT[t.category_code] || {}).nome, [v.make, v.model].filter(Boolean).join(' '), v.colour].filter(Boolean).join(' · ')) + '</small></div>' +
      (v.plate ? '<span class="plate">' + FLOW117.esc(v.plate) + '</span>' : '') + '</div>';
  },
  /* ---------------- passageiro: passo obrigatório da selfie ---------------- */
  gateOpen: function () {
    var t = S.trip;
    if (S.screen !== 'viagem' || !t || FLOW117.ACEITE.indexOf(t.status) < 0) return;
    if ($('#gSelfie') || $('#camfs')) return;
    FLOW117.gateTrip = t.id;
    var g = document.createElement('div'); g.className = 'gate117'; g.id = 'gSelfie';
    g.setAttribute('role', 'dialog'); g.setAttribute('aria-modal', 'true'); g.setAttribute('aria-labelledby', 'gT');
    g.innerHTML = '<div class="g-scroll"><div class="g-head"><div class="g-ok">✅</div><div><h2 id="gT">O parceiro aceitou a sua viagem</h2><p>Falta só um passo para receber o código de recolha.</p></div></div>' +
      FLOW117.drvHtml(t) + FLOW117.stepsHtml(0) + FLOW117.consentHtml() + '</div>' +
      '<div class="g-foot"><button class="btn" id="gGo">📸 Concordo — tirar selfie</button><button class="btn line" id="gCancel">✖ Cancelar viagem</button></div>';
    document.body.appendChild(g);
    document.documentElement.classList.add('gate-open');
    $('#gGo', g).onclick = function () { FLOW117.gateShot(t); };
    $('#gCancel', g).onclick = function () { cancelTrip('passageiro'); };
    FLOW117.watch();
  },
  gateClose: function () {
    var g = $('#gSelfie'); if (g) g.remove();
    document.documentElement.classList.remove('gate-open');
    FLOW117.gateTrip = null;
  },
  watch: function () {
    clearInterval(FLOW117.wT);
    FLOW117.wT = setInterval(function () {
      var t = S.trip;
      if (!$('#gSelfie')) { clearInterval(FLOW117.wT); return; }
      if (S.screen !== 'viagem' || !t || t.id !== FLOW117.gateTrip || (FLOW117.ACEITE.indexOf(t.status) < 0 && !$('#gDone'))) { FLOW117.gateClose(); clearInterval(FLOW117.wT); }
    }, 800);
  },
  gateShot: function (t) {
    var b = $('#gGo');
    SELFIE.take(t).then(function () {
      FLOW117.verif[t.id] = true;
      API.rpcOpt('app_selfie_consentimento', { p_trip_id: t.id, p_versao: FLOW117.CONSENT_V }, null).catch(function () {});   // pendente no servidor (mova_117): sem a função, ignora
      if (b) busy(b, true);
      return API.rpcOpt('app_seg_pin', { p_trip_id: t.id }, null).then(function (r) {
        S.pins = S.pins || {}; S.pins[t.id] = r;
        FLOW117.gateCode(t, r);
      });
    }, function (e) { if (e && !e.cancelled) toast(errMsg(e), true); })
      .catch(function (e) { if (b) busy(b, false); toast(errMsg(e), true); });
  },
  gateCode: function (t, r) {
    var g = $('#gSelfie'); if (!g) return;
    if (!r || !r.pin) { FLOW117.gateClose(); toast('Selfie guardada. O código de recolha aparece no fundo do ecrã.'); return; }
    g.innerHTML = '<div class="g-scroll"><div class="g-head"><div class="g-ok">🔐</div><div><h2 id="gT">Selfie guardada ✔</h2><p>Este é o seu código de recolha:</p></div></div>' +
      '<div class="g-pin" id="gPin" aria-label="Código de recolha ' + FLOW117.esc(r.pin.split('').join(' ')) + '">' + FLOW117.esc(r.pin) + '</div>' +
      '<p class="g-say">Quando o parceiro chegar e confirmar o seu nome, <b>diga-lhe este código</b>. Ele escreve-o na app dele e <b>a viagem começa</b>. Não o diga antes de estar junto do veículo.</p>' +
      FLOW117.drvHtml(t) + FLOW117.stepsHtml(1) + '</div>' +
      '<div class="g-foot"><button class="btn" id="gDone">Entendi — ver o mapa</button></div>';
    $('#gDone', g).onclick = function () { FLOW117.gateClose(); if (S.screen === 'viagem') { try { go('viagem'); } catch (e) {} } };
  },
  // regra do cliente: código só depois da selfie desta viagem (mesmo com a selfie desligada no servidor)
  pinCheck: function (ro, id, r) {
    if (!id || !r || !r.pin || r.selfie_necessaria || r.confirmado || FLOW117.verif[id]) return r;
    return ro.call(API, 'app_viagem_selfie', { p_trip_id: id }, null).then(function (v) {
      if (v && v.verificado === false) return { pin: null, confirmado: !!r.confirmado, selfie_necessaria: true, cliente: true, mensagem: 'Tire uma selfie de segurança para ver o código de recolha.' };
      if (v && v.verificado) FLOW117.verif[id] = true;
      return r;
    }, function () { return r; });
  },
  /* ---------------- parceiro ---------------- */
  partner: function () {
    var t = S.drv && S.drv.active_trip;
    if (!t) return;
    var prev = FLOW117.dPrev[t.id]; FLOW117.dPrev[t.id] = t.status;
    if (prev && prev !== t.status && t.status === 'em_andamento') { toast('✅ Código certo — a viagem começou.'); try { navigator.vibrate && navigator.vibrate(120); } catch (e) {} }
    var b = $('#bNext'), pin = $('#dPin'), c = (SELFIE.part || {})[t.id] || {};
    if (pin && b && (t.status === 'motorista_chegou' || t.status === 'passageiro_recolhido')) {
      if (!b.disabled && !b.__l117) { b.innerHTML = '🔐 Confirmar código e iniciar'; b.__l117 = 1; }
      var box = pin.closest('.pin-in');
      if (box) {
        var st = $('.pin-st', box); if (!st) { st = document.createElement('small'); st.className = 'pin-st'; box.appendChild(st); }
        var txt = c.ok ? '✔ Passageiro verificado — peça-lhe o código.' : '⏳ O passageiro está a fazer a selfie; o código aparece-lhe a seguir.';
        if (st.textContent !== txt) { st.textContent = txt; st.classList.toggle('ok', !!c.ok); }
        var lb = $('label', box); if (lb && !lb.__l117) { lb.textContent = '🔐 Código de recolha (4 algarismos) — o sistema confirma sozinho'; lb.__l117 = 1; }
      }
      if (FLOW117.pinErrAt && Date.now() - FLOW117.pinErrAt < 6000 && !pin.value) pin.classList.add('err');
      if (!pin.__a117) {
        pin.__a117 = 1;
        pin.addEventListener('input', function () {
          pin.classList.remove('err');
          var v = pin.value.replace(/\D/g, '').slice(0, 4);
          if (v.length !== 4) return;
          clearTimeout(FLOW117.autoT);
          FLOW117.autoT = setTimeout(function () {
            var bb = $('#bNext');
            if (bb && !bb.disabled && pin.value.replace(/\D/g, '').length === 4 && S.dPinVal === v) { try { pin.blur(); } catch (e) {} bb.click(); }
          }, 350);
        });
      }
    }
    if (b && t.status === 'em_andamento' && b.__c117 !== t.id) {
      b.__c117 = t.id; var o = b.onclick;
      b.onclick = function () { var self = this; FLOW117.confirmEnd(t, function () { o && o.call(self); }); };
    }
    if (t.status === 'em_andamento' && t.destination && S.me) {
      var dist = haversine(S.me, t.destination), near = dist <= 250;
      if (b) b.classList.toggle('arrive', near);
      var sb = $('#sb'), ban = $('#dArrive');
      if (near && sb && !ban) { ban = document.createElement('div'); ban.id = 'dArrive'; ban.className = 'arrive-ban'; ban.innerHTML = '📍 <b>Chegou ao destino.</b> Quando o passageiro sair, toque em «Terminar viagem».'; sb.insertBefore(ban, sb.firstChild && sb.firstChild.nextSibling); }
      if (!near && ban) ban.remove();
      if (near && !FLOW117.arrived[t.id]) { FLOW117.arrived[t.id] = 1; toast('📍 Chegou ao destino — termine a viagem quando o passageiro sair.'); try { navigator.vibrate && navigator.vibrate([150, 80, 150]); } catch (e) {} }
    }
  },
  confirmEnd: function (t, yes) {
    var far = S.me && t.destination ? haversine(S.me, t.destination) : 0;
    modal('<h2>🏁 Terminar a viagem?</h2><p class="small">Confirme que o passageiro chegou ao destino' + (t.destination_address ? ': <b>' + FLOW117.esc(t.destination_address) + '</b>' : '') + '.</p>' +
      (far > 600 ? '<div class="pill warn" style="margin:4px 0 10px;white-space:normal">⚠️ Ainda está a ' + km(Math.round(far)) + ' do destino.</div>' : '') +
      '<button class="btn ok" id="eYes">🏁 Sim, terminar viagem</button><button class="btn ghost" id="eNo" style="margin-top:8px">Ainda não</button>', function (m) {
      $('#eNo', m).onclick = closeModal;
      $('#eYes', m).onclick = function () { closeModal(); yes(); };
    });
  },
  pinResult: function (r) {
    if (!(r && r.exige && !r.ok)) return;
    var p = $('#dPin'); if (p) { p.value = ''; p.classList.add('err'); }
    S.dPinVal = ''; FLOW117.pinErrAt = Date.now();
  }
};

/* ---------------- ligações às funções existentes ---------------- */
(function () {
  var ro = API.rpcOpt, rp = API.rpc;
  API.rpcOpt = function (fn, args, fb) {
    var p = ro.apply(API, arguments);
    if (fn === 'app_seg_pin' && S.role !== 'motorista') return p.then(function (r) { return FLOW117.pinCheck(ro, args && args.p_trip_id, r); });
    if (fn === 'app_seg_confirmar_pin') return p.then(function (r) { FLOW117.pinResult(r); return r; });
    return p;
  };
  // passageiro: aviso quando o parceiro confirma o código (viagem começa)
  API.rpc = function (fn, args) {
    var p = rp.apply(API, arguments);
    if (fn === 'app_active_trip' && args && args.p_role === 'passageiro') p = p.then(function (t) {
      if (t && t.id) {
        var prev = FLOW117.pPrev[t.id]; FLOW117.pPrev[t.id] = t.status;
        if (prev && FLOW117.ACEITE.indexOf(prev) >= 0 && (t.status === 'em_andamento' || t.status === 'passageiro_recolhido')) { toast('✅ Código confirmado — a viagem começou. Boa viagem!'); try { navigator.vibrate && navigator.vibrate(120); } catch (e) {} }
      }
      return t;
    });
    return p;
  };
  // o cartão «selfie necessária» é desenhado → abre o passo obrigatório
  var pb = SELFIE.pinBoxHtml;
  SELFIE.pinBoxHtml = function () { setTimeout(FLOW117.gateOpen, 0); return pb.apply(SELFIE, arguments); };
  // a selfie tirada pelo botão do fundo também conta como verificada
  var tk = SELFIE.take;
  SELFIE.take = function (t) { return tk.apply(SELFIE, arguments).then(function (x) { if (t && t.id) FLOW117.verif[t.id] = true; return x; }); };
  var dr = dRender;
  dRender = function () { var x = dr.apply(this, arguments); try { FLOW117.partner(); } catch (e) { console.warn('1.1.7', e); } return x; };
})();

/* ---------------- 1.1.7 ecrãs: mais botões presos ao fundo ---------------- */
(function () {
  var CTA = ['#dSave'];
  var mark = function () { CTA.forEach(function (s) { var b = $(s); if (b && b.closest('.scroll') && !b.classList.contains('cta-sticky')) b.classList.add('cta-sticky'); }); };
  try { new MutationObserver(mark).observe(document.getElementById('app') || document.body, { childList: true }); } catch (e) {}
})();

/* avisos (toast): nunca tapam os botões do fundo — com barra de acções / passo / rodapé aparecem em cima, e deixam passar os toques */
(function () {
  var t0 = toast;
  toast = function () {
    var x = t0.apply(this, arguments), el = $('#toast');
    if (el) { var ab = $('#actbar'); el.classList.toggle('top117', !!((ab && ab.children.length) || $('.mapwrap #sb') || $('#gSelfie') || $('.pfoot117') || $('.camfs'))); }
    return x;
  };
})();

/* «Enviar avaliação» num rodapé fixo da página (o «sticky» dentro do cartão não chegava ao fundo do ecrã com o telemóvel deitado) */
var PFOOT117 = function (ids) {
  var pgEl = $('.page'), sc = $('.scroll', pgEl || document); if (!pgEl || !sc) return;
  var f = $('.pfoot117', pgEl); if (!f) { f = document.createElement('div'); f.className = 'pfoot117'; pgEl.appendChild(f); }
  ids.forEach(function (id) { var b = $('#' + id, sc); if (b) { b.classList.remove('cta-sticky'); b.style.marginTop = ''; f.appendChild(b); } });
};
(function () {
  var av = SCREENS.avaliar;
  SCREENS.avaliar = function () { var x = av.apply(this, arguments); try { PFOOT117(['rGo']); } catch (e) {} return x; };
})();

setTimeout(function () { if (window.__MOVAYAKO) window.__MOVAYAKO.FLOW117 = FLOW117; }, 0);

/* ---------------- arranque ---------------- */
window.addEventListener('error', function (e) { console.error('Erro', e.message); });
INVITE.capture();
UPD.init(); RCFG.load(); LUG.load(); CITY.load();
window.__MOVAYAKO = { VEH: VEH, CONTACT: CONTACT, ADM: ADM, LUG: LUG, SELFIE: SELFIE, UPD: UPD, S: S, API: API, go: go, SAFE: SAFE, TRIPWATCH: TRIPWATCH, sosModal: sosModal, CFG: function () { return CFG; }, version: VERSION, MAPV: MAPV, FLEET: FLEET, CITY: CITY, GEO: GEO, DRV: DRV, MISSING: MISSING, RING: RING, CONTA: CONTA, LIVE: LIVE, MSG: MSG, PSELF: PSELF, COFRE: COFRE, POLADM: POLADM, PDFX: PDFX, NEAR: NEAR, MAPST: MAPST, WALLET: WALLET, INVITE: INVITE, LIVESHARE: LIVESHARE, SAFECARD: SAFECARD, REV: REV, PRICE: PRICE, PAYINFO: PAYINFO };
if (LIVESHARE.token() && CFG.supabaseUrl) LIVESHARE.follow(LIVESHARE.token());   // 1.1.4: página pública «acompanhar viagem» (sem conta)
else if (!CFG.supabaseUrl || !CFG.supabaseAnonKey) { go('escolha'); setTimeout(function () { toast('Servidor por configurar. Mantenha o dedo 2 s sobre o logótipo.', true); }, 400); }
else if (S.role && API.session) boot();
else if (S.role) go('auth');
else go('escolha');

})();
