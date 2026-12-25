(function () {
/* MOVAYAKO 1.0.2 — app única: passageiro («Quero viajar») e parceiro («Quero conduzir»).
 * Fala com o Supabase do painel (chave anon + JWT do utilizador + RLS + RPC).
 * Mapa: MapLibre GL + mosaicos vectoriais OpenFreeMap (uso comercial permitido, sem chave).
 * Moradas: lista local de lugares (OpenStreetMap, ODbL) + Photon com atraso e cache.
 * Percurso: OpenRouteService se houver chave; senão linha recta × 1,3 (estimativa). */
'use strict';
var VERSION = '1.1.1';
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
    [/Password should be at least|weak password/i, 'A palavra-passe tem de ter pelo menos 6 caracteres.'],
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
    return { mova_car: { base_fare: 23, per_km: 13, per_minute: 3.5, minimum_fare: 70, booking_fee: 0 },
             mova_txopela: { base_fare: 17.5, per_km: 10, per_minute: 2.5, minimum_fare: 50, booking_fee: 0 },
             mova_moto: { base_fare: 11, per_km: 6, per_minute: 2, minimum_fare: 30, booking_fee: 0 } }[cat];
  },
  estimate: function (code, cat, dist, dur) {
    var t = CITY.tariff(code, cat); if (!t) return null;
    return Math.round(Math.max(+t.minimum_fare, +t.base_fare + +t.per_km * dist / 1000 + +t.per_minute * dur / 60) + +(t.booking_fee || 0));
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
      var m = new maplibregl.Map({ container: el, style: THEME.dark() ? CFG.mapStyleDark : CFG.mapStyleLight, center: [c[1], c[0]], zoom: z,
        attributionControl: false, pitchWithRotate: false, dragRotate: false, touchPitch: false, maxZoom: 18.5, minZoom: 5, fadeDuration: 150 });
      m.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
      m.touchZoomRotate.disableRotation();
      MAPV.m = m; MAPV.ready = false;
      m.on('load', function () { setTimeout(function () { var a = el.querySelector('.maplibregl-compact-show'); if (a) a.classList.remove('maplibregl-compact-show'); }, 4000); MAPV.ready = true; var q = MAPV.queue; MAPV.queue = []; q.forEach(function (f) { f(); }); try { LUG.mapLabels(m); } catch (e) { console.warn('rótulos', e); } });
      m.on('error', function (e) { console.warn('mapa', e && e.error && e.error.message); });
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
    MAPV.m = null; MAPV.markers = {}; MAPV.lines = {}; MAPV.ready = false; MAPV.queue = [];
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
    return mk;
  },
  line: function (key, coords, style) {
    if (!MAPV.m) return;
    style = style || {};
    if (MAPV.kind === 'gl') {
      if (!MAPV.ready) { MAPV.queue.push(function () { MAPV.line(key, coords, style); }); return; }
      var id = 'ln-' + key, m = MAPV.m;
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
  start: function (getPoint) {
    FLEET.stop(); FLEET.getPoint = getPoint; FLEET.tick();
    var loop = function () { FLEET.anim(); FLEET.raf = requestAnimationFrame(loop); }; FLEET.raf = requestAnimationFrame(loop);
  },
  stop: function () { clearTimeout(FLEET.timer); if (FLEET.raf) cancelAnimationFrame(FLEET.raf); FLEET.raf = null; FLEET.v = {}; },
  tick: function () {
    var p = FLEET.getPoint && FLEET.getPoint();
    if (!p || !API.session) { FLEET.timer = setTimeout(FLEET.tick, 3000); return; }
    API.rpcOpt('app_nearby_drivers', { p_lat: p.lat, p_lon: p.lon, p_category: null }, []).then(function (l) {
      FLEET.update(l || []); FLEET.timer = setTimeout(FLEET.tick, 5000);
    }).catch(function () { FLEET.timer = setTimeout(FLEET.tick, 8000); });
  },
  update: function (list) {
    var seen = {}, now = performance.now();
    list.forEach(function (x) {
      seen[x.k] = 1; var p = { lat: +x.lat, lon: +x.lon }, cur = FLEET.v[x.k];
      if (!cur) FLEET.v[x.k] = { c: x.c, from: p, to: p, pos: p, t0: now, h: x.h != null ? +x.h : Math.random() * 360, d: x.d };
      else {
        var h = haversine(cur.pos, p) > 4 ? bearing(cur.pos, p) : (x.h != null ? +x.h : cur.h);
        cur.from = cur.pos; cur.to = p; cur.t0 = now; cur.h = h; cur.c = x.c; cur.d = x.d;
      }
    });
    Object.keys(FLEET.v).forEach(function (k) { if (!seen[k]) { MAPV.marker('v-' + k, null); delete FLEET.v[k]; } });
    FLEET.list = list;
    if (FLEET.onUpdate) FLEET.onUpdate();
  },
  anim: function () {
    var now = performance.now();
    Object.keys(FLEET.v).forEach(function (k) {
      var x = FLEET.v[k], t = Math.min(1, (now - x.t0) / 4500), e = t * (2 - t);
      x.pos = { lat: x.from.lat + (x.to.lat - x.from.lat) * e, lon: x.from.lon + (x.to.lon - x.from.lon) * e };
      var show = S.vfilter === 'all' || S.vfilter === x.c;
      MAPV.marker('v-' + k, show ? x.pos : null, '<div class="mk-veh">' + (MV_ICONS.top[x.c] || MV_ICONS.top.mova_car) + '</div>', { rot: x.h });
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
    ? [['🏠', 'Início', function () { S.tab = 'inicio'; go('parceiro'); }], ['💰', 'Ganhos', function () { go('ganhos'); }], ['🧾', 'Viagens feitas', function () { go('historico'); }],
       ['🔔', 'Toque de pedidos', function () { S.prevScreen = S.screen; go('toque'); }], ['📄', 'Conta e documentos', function () { go('conta'); }], ['💬', 'Sugestões e reclamações', function () { go('feedback'); }], ['🙋', 'Quero viajar', function () { switchRole(); }]]
    : [['🧾', 'As minhas viagens', function () { go('historico'); }], ['⭐', 'Lugares guardados', function () { go('lugares'); }],
       ['💬', 'Sugestões e reclamações', function () { go('feedback'); }], ['👤', 'Conta e pagamento', function () { go('conta'); }], ['🚗', 'Quero conduzir', function () { switchRole(); }]];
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
         : '<label>Palavra-passe</label><input id="aW" type="password" autocomplete="' + (mode === 'criar' ? 'new-password' : 'current-password') + '" placeholder="mínimo 6 caracteres">') +
    '<div style="height:18px"></div><button class="btn" id="aGo">' + (otp ? 'Receber código' : (mode === 'criar' ? 'Criar conta' : 'Entrar')) + '</button></div>' +
    '<p class="small muted center">Ao continuar aceita os termos de utilização MOVAYAKO.<br>Conta de ' + (isD ? 'parceiro' : 'passageiro') + ' · <a href="#" id="aRole">mudar</a></p>');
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
      if (w.length < 6) { busy(b, false); return toast('A palavra-passe tem de ter pelo menos 6 caracteres.', true); }
      p = (mode === 'criar' ? API.signUp(phone, w, name) : API.signIn(phone, w)).then(function () { boot(); });
    }
    p.catch(function (e) { toast(errMsg(e), true); }).then(function () { busy(b, false); });
  };
};

/* ---------------- arranque ---------------- */
function boot() {
  if (!S.role) return go('escolha');
  if (!API.session) return go('auth');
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
    '<div class="route-chip hidden" id="rchip"></div>' +
    '<div class="sheet" id="sheet"><div class="grab"><i></i></div><div class="body" id="sb"></div></div></div>';
  var start = S.pickup || S.me || null;
  MAPV.create($('#map'), start ? [start.lat, start.lon] : CFG.center, 15);
  $('#bMenu').onclick = openDrawer;
  $('#zIn').onclick = function () { MAPV.zoom(1); }; $('#zOut').onclick = function () { MAPV.zoom(-1); };
  $$('#vf .chip').forEach(function (b) { b.onclick = function () { S.vfilter = b.dataset.f; $$('#vf .chip').forEach(function (x) { x.classList.toggle('on', x === b); }); }; });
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
  $('#cpin').classList.add('hidden'); $('#vf').classList.add('hidden');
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
    SELFIE.tipHtml() +
    '<div class="row" style="margin-top:12px"><button class="btn line" id="bRqCancel" style="flex:0 0 34%">Cancelar</button><button class="btn" id="bReq" ' + (sel && !sel.error ? '' : 'disabled') + '>Pedir ' + CAT[S.cat].nome + (sel && !sel.error ? ' · ' + mzn(sel.total_fare) : '') + '</button></div>' +
    '<p class="tiny muted center" style="margin:8px 0 0">' + (city ? 'Tarifa de ' + esc(city.nome) + '. ' : '') + (S.pay !== 'dinheiro' ? PAY[S.pay] + ': no fim indica a referência da transacção.' : 'Pague em numerário ao parceiro.') + (S.route.estimated ? ' Distância estimada.' : '') + '</p>';
  sb.innerHTML = html;
  $$('.cat', sb).forEach(function (b) { b.onclick = function () { S.cat = b.dataset.c; LS.set('cat', S.cat); renderQuotes(); }; });
  $$('.chip[data-p]', sb).forEach(function (b) { b.onclick = function () { S.pay = b.dataset.p; LS.set('pay', S.pay); renderQuotes(); }; });
  if ($('#qRe')) $('#qRe').onclick = function (e) { e.preventDefault(); fetchQuotes(); };
  $('#bRqCancel').onclick = function () { backToIdle(); };
  $('#bReq').onclick = function () {
    var b = this; busy(b, true);
    var doReq = function () { var s = S.quotes.filter(function (x) { return x.category_code === S.cat; })[0]; return API.rpc('app_request_trip', { p_quote_id: s.quote_id, p_payment_method: S.pay }); };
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
      var t = Math.min(1, (performance.now() - anim.t0) / 3800), e = t * (2 - t);
      anim.pos = { lat: anim.from.lat + (anim.to.lat - anim.from.lat) * e, lon: anim.from.lon + (anim.to.lon - anim.from.lon) * e };
      MAPV.marker('car', anim.pos, '<div class="mk-veh me">' + (MV_ICONS.top[S.trip && S.trip.category_code] || MV_ICONS.top.mova_car) + '</div>', { rot: anim.h });
    }
    raf = requestAnimationFrame(animate);
  };
  raf = requestAnimationFrame(animate);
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
      else if (haversine(anim.to, p) > 1) { anim.h = haversine(anim.pos, p) > 4 ? bearing(anim.pos, p) : (dl.heading || anim.h); anim.from = anim.pos; anim.to = p; anim.t0 = performance.now(); }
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
        '<button class="btn line" id="bCancelTop" style="margin:6px 0 4px">✖ Cancelar pedido</button>';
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
        '<div class="driver">' + (d.photo_url ? '<img class="avatar" id="dPhoto" alt="Fotografia do parceiro" src="' + esc(d.photo_url) + '">' : '<div class="avatar">' + esc(initials(d.name)) + '</div>') + '<div class="grow"><b class="ell" style="display:block">' + esc(d.name || '') + '</b><div class="small muted ell">★ ' + (d.rating_avg ? Number(d.rating_avg).toFixed(1) : 'novo') + ' · ' + esc((CAT[t.category_code] || {}).nome || t.category_name || '') + '</div><div class="small muted ell">' + esc([v.colour, v.make, v.model].filter(Boolean).join(' ')) + '</div></div><span class="plate">' + esc(v.plate || '') + '</span></div>' +
        (st !== 'em_andamento' && st !== 'passageiro_recolhido' ? '<div class="safe-tip" id="tCheck">✅ Antes de entrar confirme: nome <b>' + esc((d.name || '').split(' ')[0]) + '</b>, matrícula <b>' + esc(v.plate || '—') + '</b> e ' + esc(((CAT[t.category_code] || {}).nome || 'veículo').toLowerCase()) + '.' + (t.category_code === 'mova_moto' ? ' Use o capacete que o parceiro lhe dá.' : '') + '</div>' : '') +
        (pin && pin.selfie_necessaria && !pin.pin && st !== 'em_andamento' && st !== 'passageiro_recolhido' ? SELFIE.pinBoxHtml(pin) : '') +
        (pin && pin.pin && !pin.confirmado && st !== 'em_andamento' && st !== 'passageiro_recolhido' ? '<div class="pin-box" id="tPin"><span>🔐 Código de recolha</span><b>' + esc(pin.pin) + '</b><small>Diga-o ao parceiro só quando estiver junto do veículo. Sem este código a viagem não começa.</small></div>' : '') +
        (SAFE.night() ? '<div class="safe-tip night" id="tNight">🌙 Viagem nocturna: partilhe a viagem com alguém de confiança. <a href="#" id="bNight">Partilhar agora</a></div>' : '') +
        '<div class="acts">' + (d.phone ? '<a href="tel:' + esc(d.phone) + '"><i>📞</i>Ligar</a>' : '<button disabled><i>📞</i>Ligar</button>') + '<button id="bWa"><i>🟢</i>' + (SAFE.contact() ? 'Contacto' : 'WhatsApp') + '</button><button id="bShare"><i>📤</i>Partilhar</button><button class="sos" id="bSos2"><i>🆘</i>SOS</button></div>';
    }
    html += '<div style="margin-top:8px"><div class="kv"><span>Partida</span><span>' + esc(t.origin_address || '—') + '</span></div><div class="kv"><span>Destino</span><span>' + esc(t.destination_address || '—') + '</span></div><div class="kv"><span>Preço</span><b>' + mzn(t.total_estimated) + '</b></div><div class="kv"><span>Pagamento</span><span>' + esc(PAY[t.payment_method]) + '</span></div></div>';
    if (st !== 'em_andamento' && st !== 'passageiro_recolhido' && st !== 'procura_motorista' && st !== 'solicitada') html += '<button class="btn line" id="bCancel" style="margin-top:10px">✖ Cancelar viagem</button>';
    $('#sb').innerHTML = html;
    if ($('#bCancel')) $('#bCancel').onclick = function () { cancelTrip('passageiro'); };
    if ($('#bCancelTop')) $('#bCancelTop').onclick = function () { cancelTrip('passageiro'); };
    if ($('#bSelfie')) $('#bSelfie').onclick = function () { SELFIE.take(t).then(function () { delete S.pins[t.id]; toast('Selfie guardada. Já pode ver o código de recolha.'); render(); }, function (e) { if (e && !e.cancelled) toast(errMsg(e), true); }); };
    if ($('#bShare')) $('#bShare').onclick = function () { shareText(tripShareText(t)); };
    if ($('#bWa')) $('#bWa').onclick = function () { SAFE.shareTrusted(tripShareText(t)); };
    if ($('#bNight')) $('#bNight').onclick = function (e) { e.preventDefault(); SAFE.shareTrusted(tripShareText(t)); };
    if ($('#bSos2')) $('#bSos2').onclick = function () { sosModal(t); };
    sheet.refresh();
  };
  var tick = function () {
    API.rpc('app_active_trip', { p_role: 'passageiro' }).then(function (t) {
      if (S.screen !== 'viagem') return;
      if (!t) { S.trip = null; return go('passageiro'); }
      S.trip = t; render(); TRIPWATCH.check(t);
      if ((t.status === 'procura_motorista' || t.status === 'solicitada') && Date.now() - lastDispatch > 8000) { lastDispatch = Date.now(); API.rpcOpt('app_dispatch_trip', { p_trip_id: t.id }, null).catch(function () {}); }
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
    $('#sShare', m).onclick = function () { SAFE.shareTrusted('🆘 PRECISO DE AJUDA. ' + tripShareText(t)); };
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
        : '<p class="small muted">Envie ' + mzn(t.final_fare) + ' por ' + esc(PAY[t.payment_method]) + ' e escreva a referência da transacção (vem na SMS de confirmação).</p><div class="row"><input id="pRef" placeholder="Referência (ex.: 8H3K2L9M)"><button class="btn dark sm" id="pRefB" style="flex:0 0 auto;width:auto">Registar</button></div>');
  } else payHtml = '<div class="kv"><span>' + (t.payment_method === 'dinheiro' ? 'Receba em numerário' : 'Pagamento por ' + esc(PAY[t.payment_method])) + '</span><b>' + mzn(t.final_fare) + '</b></div>';
  var TAGS = role === 'passageiro' ? ['Condução segura', 'Simpatia', 'Pontualidade', 'Veículo limpo'] : ['Pontual', 'Educado', 'Pagou certo'];
  page('Viagem concluída', null, '<div class="card center"><div style="font-size:44px">🎉</div><h2>Chegou ao destino!</h2><p class="muted small">' + esc(t.destination_address || '') + '</p></div>' +
    '<div class="card">' + payHtml + '</div>' +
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
      '<div style="height:10px"></div><button class="btn" id="rNext" ' + (R.cat ? '' : 'disabled') + '>Continuar</button>';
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
      '<div class="row"><div><label>Ano</label><input id="vY" inputmode="numeric" value="' + esc(R.year || '') + '"></div><div><label>Cor</label><input id="vC" value="' + esc(R.colour || '') + '"></div></div></div>' +
      '<button class="btn" id="rNext">Guardar e continuar</button>';
  } else {
    var d = p.driver; var cat = (d && d.category_code) || R.cat || 'mova_car';
    var have = {}; ((d && d.documents) || []).forEach(function (x) { have[x.doc_type] = x; });
    html += '<h2>Documentos</h2><p class="muted small">Fotografe cada documento (legível, sem reflexos). Se preferir, toque em 🏢 e entregue o original no escritório MOVAYAKO.</p><div class="card">' +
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
      if (R.make.length < 2 || !R.model) return toast('Indique a marca e o modelo', true);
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
    $('#rSubmit').onclick = function () {
      var d = (S.profile || {}).driver; if (!d) return go('registo', { step: 1 });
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
  stop: function () { RING.offline(); DRV.on = false; clearTimeout(DRV.t); stopWatch(); hideOffer(); wake(false); S.drv = null; },
  watch: function () {
    startWatch(function (me) { if (S.screen === 'parceiro') MAPV.marker('me', me, myVehicleHtml(), { rot: me.heading }); reportLocation(false); });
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
        S.drvTrip = null;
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
function myVehicleHtml() { var d = (S.profile || {}).driver || {}; return '<div class="mk-veh me">' + (MV_ICONS.top[d.category_code] || MV_ICONS.top.mova_car) + '</div>'; }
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
  if (S.me) MAPV.marker('me', S.me, myVehicleHtml(), { rot: S.me.heading });
  locateOnce().then(function (p) { if (p && S.screen === 'parceiro') { if (!S.me) S.me = p; MAPV.setView(p, 15, false); MAPV.marker('me', S.me, myVehicleHtml(), { rot: S.me.heading }); } });
  S.dSheet = makeSheet($('#sheet'), [330, 'max'], 0, function (i, v) { fabsAbove(v); });
  S.earn = S.earn || null; S.fitTrip = null;
  loadEarnSummary(); API.rpc('app_profile').then(function (np) { S.profile = np; if (S.screen === 'parceiro') dRender(); }).catch(function () {});
  DRV.start(); dRender(); DRV.poll();
};
function loadEarnSummary() {
  API.rpc('app_driver_earnings').then(function (e) { S.earn = e; if (S.screen === 'parceiro') dRender(); }).catch(function () {});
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
      '<div class="row" style="align-items:flex-start"><div class="grow"><div class="status-title">' + esc(t.status === 'aceite' || t.status === 'motorista_a_caminho' ? 'Vá buscar o passageiro' : TRIP_STATUS[t.status]) + '</div><div class="small muted">#' + t.trip_number + ' · ' + esc(PAY[t.payment_method]) + '</div></div><div class="big" style="font-size:24px;flex:0 0 auto">' + mzn(t.total_estimated) + '</div></div>' +
      SELFIE.partnerHtml(t) +
      '<div class="driver" style="margin-top:12px"><div class="avatar">' + esc(initials(pas.name)) + '</div><div class="grow"><b class="ell" style="display:block">' + esc(pas.name || '') + '</b><div class="small muted">★ ' + (pas.rating_avg ? Number(pas.rating_avg).toFixed(1) : 'novo') + '</div></div>' + (pas.phone ? '<a class="icon-btn" style="box-shadow:none;background:var(--chip);text-decoration:none" href="tel:' + esc(pas.phone) + '" aria-label="Ligar">📞</a>' : '') + '</div>' +
      '<div style="margin-top:8px"><div class="kv"><span>🟢 Recolha</span><span>' + esc(t.origin_address || '—') + '</span></div><div class="kv"><span>🟥 Destino</span><span>' + esc(t.destination_address || '—') + '</span></div></div>' +
      '<div class="acts" style="grid-template-columns:repeat(3,1fr)"><button id="bNav"><i>🧭</i>Navegar</button>' + (t.status !== 'em_andamento' ? '<button id="bDC"><i>✖</i>Cancelar</button>' : '<button id="bShareD"><i>📤</i>Partilhar</button>') + '<button class="sos" id="bDSOS"><i>🆘</i>SOS</button></div>' +
      (next && next[0] === 'em_andamento' ? '<div class="pin-in"><label for="dPin">🔐 Código de recolha dito pelo passageiro</label><input id="dPin" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="0000" value="' + esc(S.dPinVal || '') + '"></div>' : '') +
      (t.status === 'aceite' || t.status === 'motorista_a_caminho' ? '<p class="tiny muted" style="margin:6px 0 0">Ao chegar, peça ao passageiro o código de recolha (4 algarismos).</p>' : '') +
      (next ? '<button class="btn ' + (next[0] === 'concluida' ? 'ok' : '') + '" id="bNext" style="margin-top:6px">' + next[1] + '</button>' : '');
    sb.innerHTML = html;
    SELFIE.partnerBind(t);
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
    '<button class="btn ghost sm" id="bEarn">Ver ganhos e carteira</button>';
  if (r.blockers && r.blockers.length) html += '<div style="margin-top:10px">' + r.blockers.map(function (b) { return '<div class="pill warn" style="margin:3px 0">' + esc(blockerText(b)) + '</div>'; }).join('<br>') + '</div>';
  sb.innerHTML = html;
  $('#bOnline').onclick = toggleOnline;
  $('#bEarn').onclick = function () { go('ganhos'); };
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
  safetyCheck(cat).then(function (ok) { if (ok) { if (SAFE.night()) toast('🌙 Turno nocturno: confirme o código de recolha e mantenha o SOS à mão.'); toggleOnlineGo(); } });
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
  }).catch(function (e) { b.disabled = false; toast(errMsg(e), true); });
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
    '<div class="row"><div class="big grow">' + mzn(t.total_estimated) + '</div><span class="pill" style="flex:0 0 auto">' + esc(PAY[t.payment_method] || '') + '</span></div>' +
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
  if (VTAP.n >= 7) { VTAP.n = 0; closeDrawer(); closeModal(); S.prevScreen = S.screen; go('admin'); }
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
      page('Administração', back, '<div class="card"><h2>Defina o seu código</h2><p class="small muted">Primeira vez: escolha um código de administração (6 a 32 caracteres). Só esta conta o pode usar. Não o partilhe — a MOVAYAKO não o consegue ver nem recuperar.</p>' +
        '<label>Código novo</label><input id="c1" type="password" autocomplete="new-password"><label>Repita o código</label><input id="c2" type="password" autocomplete="new-password"><div style="height:14px"></div><button class="btn" id="cGo">Guardar código</button></div>');
      $('#cGo').onclick = function () {
        var b = this, a = $('#c1').value, c = $('#c2').value;
        if (a.length < 6) return toast('O código tem de ter pelo menos 6 caracteres.', true);
        if (a !== c) return toast('Os dois códigos não são iguais.', true);
        busy(b, true);
        API.rpc('app_admin_definir_codigo', { p_codigo: a }).then(function (r) { ADM.token = r.token; toast('Código guardado'); go('admin'); }).catch(function (e) { busy(b, false); toast(errMsg(e), true); });
      };
      return;
    }
    page('Administração', back, '<div class="card"><h2>Código de administração</h2>' + (st.bloqueado_ate ? '<p class="pill red">Bloqueado até ' + esc(dt(st.bloqueado_ate)) + '</p>' : '') +
      '<label>Código</label><input id="cA" type="password" autocomplete="current-password"><div style="height:14px"></div><button class="btn" id="cGo">Entrar</button><p class="tiny muted">5 tentativas erradas bloqueiam durante 15 minutos.</p></div>');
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
  var tabs = [['resumo', 'Resumo'], ['parceiros', 'Parceiros'], ['passageiros', 'Passageiros'], ['mapa', 'Mapa'], ['viagens', 'Hoje'], ['decisoes', 'Decisões']];
  var pg = page('Administração', function () { if (API.session && S.role) boot(); else go('escolha'); },
    '<div class="seg adm-tabs" id="admTabs">' + tabs.map(function (t) { return '<button data-t="' + t[0] + '" class="' + (ADM.tab === t[0] ? 'on' : '') + '">' + t[1] + '</button>'; }).join('') + '</div><div id="admBody"><div class="center" style="padding:30px"><div class="spinner dk"></div></div></div>' +
    '<div class="row" style="margin-top:18px"><button class="btn ghost sm" id="admCode">Mudar código</button><button class="btn line sm" id="admOut">Sair da administração</button></div><p class="tiny muted center">Decisões sobre contas exigem motivo e ficam registadas (quem, quando, porquê).</p>');
  $$('#admTabs button').forEach(function (b) { b.onclick = function () { ADM.tab = b.dataset.t; MAPV.destroy(); clearTimeout(ADM.mt); go('admin'); }; });
  $('#admOut').onclick = function () { API.rpc('app_admin_sair', { p_token: ADM.token }).catch(function () {}); ADM.token = null; if (API.session && S.role) boot(); else go('escolha'); };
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
      ADM.rpc('app_admin_online').then(function (l) {
        Object.keys(MAPV.markers).forEach(function (k) { if (/^o-/.test(k) && !l.some(function (x) { return 'o-' + x.id === k; })) MAPV.marker(k, null); });
        l.forEach(function (x) { MAPV.marker('o-' + x.id, { lat: x.lat, lon: x.lon }, '<div class="mk-veh" title="' + esc(x.nome) + '">' + (MV_ICONS.top[x.categoria] || MV_ICONS.top.mova_car) + '</div>', { rot: x.rumo || 0 }); });
        if ($('#admMapInfo')) $('#admMapInfo').innerHTML = l.length ? l.map(function (x) { return (x.em_viagem ? '🚕 ' : '🟢 ') + esc(x.nome) + ' · ' + esc(x.matricula || '') + ' · ' + esc(dt(x.ultima_posicao)); }).join('<br>') : 'Nenhum parceiro online agora.';
        ADM.mt = setTimeout(tick, 15000);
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

/* ---------------- arranque ---------------- */
window.addEventListener('error', function (e) { console.error('Erro', e.message); });
UPD.init(); RCFG.load(); LUG.load(); CITY.load();
window.__MOVAYAKO = { ADM: ADM, LUG: LUG, SELFIE: SELFIE, UPD: UPD, S: S, API: API, go: go, SAFE: SAFE, TRIPWATCH: TRIPWATCH, sosModal: sosModal, CFG: function () { return CFG; }, version: VERSION, MAPV: MAPV, FLEET: FLEET, CITY: CITY, GEO: GEO, DRV: DRV, MISSING: MISSING, RING: RING, CONTA: CONTA };
if (!CFG.supabaseUrl || !CFG.supabaseAnonKey) { go('escolha'); setTimeout(function () { toast('Servidor por configurar. Mantenha o dedo 2 s sobre o logótipo.', true); }, 400); }
else if (S.role && API.session) boot();
else if (S.role) go('auth');
else go('escolha');

})();
