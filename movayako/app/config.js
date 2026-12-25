/* MOVAYAKO — configuração do servidor (um só sítio).
 * A chave «anon» é PÚBLICA (o painel serve-a em /mova-config.js); a segurança vem do RLS e das RPC.
 * NUNCA coloque aqui a chave service_role. Pode ser alterada sem recompilar: mantenha o dedo
 * 2 segundos sobre o logótipo MOVAYAKO no ecrã inicial → «Definições do servidor». */
window.MOVAYAKO_DEFAULT_CONFIG = {
  supabaseUrl: "https://ypletdnmvnaqtimlsjdb.supabase.co",
  supabaseAnonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlwbGV0ZG5tdm5hcXRpbWxzamRiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc0MzQ2MDQsImV4cCI6MjExMzAxMDYwNH0.8gF8fykOHbhDYt-H4YTFNv2QjmBR2SbhV57_v9tSsa8",
  authMode: "password",
  authEmailDomain: "movayako.app",
  documentsBucket: "documentos-parceiros",
  // Mapa vectorial OpenFreeMap (gratuito, uso comercial permitido, sem chave) — atribuição obrigatória (já no mapa)
  mapStyleLight: "https://tiles.openfreemap.org/styles/liberty",
  mapStyleDark: "https://tiles.openfreemap.org/styles/dark",
  // Só se o telemóvel não tiver WebGL (raro): mosaicos OSM com atribuição, uso leve
  fallbackTileUrl: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  // Moradas: lista local (OSM) e, se faltar, Photon (komoot) com atraso de 700 ms, máx. 1/s e cache.
  // Para muito uso, instale um Photon próprio e ponha o endereço aqui.
  geocoder: "photon",
  photonUrl: "https://photon.komoot.io",
  // Percurso: "linha" = linha recta × 1,3 (sem servidor). "ors" + orsKey = OpenRouteService (plano gratuito, uso comercial permitido)
  routing: "linha",
  orsKey: "",
  center: [-19.1164, 33.4833],
  pollSeconds: 4,
  supportPhone: "",
  // 1.1.0: endereço da app publicada (o APK abre-a quando há Internet e a versão publicada é igual ou mais recente)
  remoteAppUrl: "https://zanogey.github.io/movayako/app/",
  // 1.1.3: mapa Satélite — precisa de chave de um fornecedor que permita uso comercial:
  //   "esri" = ArcGIS Location Platform (conta grátis, 2 milhões de mosaicos/mês grátis, «Powered by Esri»)
  //   "maptiler" = MapTiler Cloud plano Flex (pago; o plano grátis é só não-comercial)
  // Pode ficar vazio aqui e ser posto no servidor: mv_config_app satelite_fornecedor / satelite_chave (sem publicar app nova).
  satelliteProvider: "",
  satelliteKey: ""
};
