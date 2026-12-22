/* MOVAYAKO 1.0.2 — ícones SVG próprios (sem direitos de terceiros). */
window.MV_ICONS = (function () {
  // vistas de cima (rodam com a direcção no mapa)
  var top = {
    mova_car: '<svg viewBox="0 0 48 48"><rect x="15" y="5" width="18" height="38" rx="8" fill="#E60023"/><rect x="17" y="13" width="14" height="8" rx="3" fill="#1d2430"/><rect x="17" y="30" width="14" height="6" rx="3" fill="#1d2430"/><rect x="18" y="22" width="12" height="7" rx="2" fill="#ff4d68"/><circle cx="18.5" cy="7.5" r="1.6" fill="#FFD400"/><circle cx="29.5" cy="7.5" r="1.6" fill="#FFD400"/></svg>',
    mova_moto: '<svg viewBox="0 0 48 48"><rect x="21" y="4" width="6" height="9" rx="3" fill="#222"/><rect x="21" y="35" width="6" height="9" rx="3" fill="#222"/><rect x="19" y="12" width="10" height="24" rx="5" fill="#111"/><rect x="14" y="13" width="20" height="3" rx="1.5" fill="#444"/><circle cx="24" cy="26" r="5.5" fill="#FFD400" stroke="#111" stroke-width="1.5"/><circle cx="24" cy="9" r="1.4" fill="#fff"/></svg>',
    mova_txopela: '<svg viewBox="0 0 48 48"><path d="M24 5c-6 0-9 4-9 8v24c0 3 2 6 5 6h8c3 0 5-3 5-6V13c0-4-3-8-9-8z" fill="#FFD400" stroke="#111" stroke-width="1.6"/><rect x="18" y="16" width="12" height="16" rx="3" fill="#2d3540"/><rect x="18.5" y="9" width="11" height="4" rx="2" fill="#2d3540"/><circle cx="24" cy="7" r="1.4" fill="#fff"/></svg>'
  };
  // vistas de lado (cartões de categoria)
  var side = {
    mova_car: '<svg viewBox="0 0 64 44"><path d="M6 30c0-5 3-7 7-8l7-8c2-2 4-3 7-3h12c3 0 5 1 7 3l6 8c5 1 7 3 7 8v3H6z" fill="#E60023"/><path d="M22 15h8v8H16zM33 15h7c1.5 0 2.5.5 3.5 1.5L49 23H33z" fill="#cfe6ff"/><circle cx="18" cy="34" r="6" fill="#1d2430"/><circle cx="18" cy="34" r="2.5" fill="#cfd3d9"/><circle cx="48" cy="34" r="6" fill="#1d2430"/><circle cx="48" cy="34" r="2.5" fill="#cfd3d9"/><rect x="54" y="26" width="4" height="3" rx="1" fill="#FFD400"/></svg>',
    mova_moto: '<svg viewBox="0 0 64 44"><circle cx="15" cy="32" r="8" fill="none" stroke="#1d2430" stroke-width="4"/><circle cx="49" cy="32" r="8" fill="none" stroke="#1d2430" stroke-width="4"/><path d="M15 32l10-12h12l6 12" fill="none" stroke="#111" stroke-width="3.5" stroke-linejoin="round"/><path d="M24 19h14l-3 7H26z" fill="#FFD400" stroke="#111" stroke-width="1.5"/><path d="M41 14l6 1 2 17" fill="none" stroke="#111" stroke-width="3"/><rect x="44" y="11" width="7" height="3" rx="1.5" fill="#111"/></svg>',
    mova_txopela: '<svg viewBox="0 0 64 44"><path d="M10 33V16c0-4 3-7 7-7h22c5 0 8 3 10 7l6 10v7z" fill="#FFD400" stroke="#111" stroke-width="1.6"/><path d="M15 14h12v11H15zM30 14h8c3 0 5 2 6 4l3 7H30z" fill="#2d3540"/><circle cx="17" cy="35" r="5.5" fill="#1d2430"/><circle cx="17" cy="35" r="2" fill="#cfd3d9"/><circle cx="49" cy="35" r="5.5" fill="#1d2430"/><circle cx="49" cy="35" r="2" fill="#cfd3d9"/></svg>'
  };
  var person = '<svg viewBox="0 0 40 40"><circle cx="20" cy="13" r="7" fill="#fff"/><path d="M7 34c1-8 7-12 13-12s12 4 13 12z" fill="#fff"/></svg>';
  var pin = function (color, letter) {
    return '<svg width="44" height="58" viewBox="0 0 44 58"><path d="M22 2C11 2 3 10 3 21c0 14 19 33 19 33s19-19 19-33C41 10 33 2 22 2z" fill="' + color + '" stroke="#fff" stroke-width="3"/><circle cx="22" cy="21" r="8" fill="#fff"/>' + (letter ? '<text x="22" y="25.5" text-anchor="middle" font-size="12" font-weight="900" fill="' + color + '" font-family="system-ui,Arial">' + letter + '</text>' : '') + '</svg>';
  };
  return { top: top, side: side, person: person, pin: pin };
})();
