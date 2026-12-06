/* FaceMoz Mercado — configuração de ligação ao Supabase.
 * Deixe SUPABASE_URL vazio para correr em MODO DEMONSTRAÇÃO (dados de exemplo no aparelho, sem servidor).
 * Para ligar ao seu projecto: Supabase → Project Settings → API → copie "Project URL" e a chave "anon public".
 * A chave anon é pública por natureza (a segurança está nas políticas RLS do schema.sql). NUNCA coloque aqui a service_role. */
window.FACEMOZ_CONFIG = {
  SUPABASE_URL: "https://gvxulctnmnjzscziyyle.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imd2eHVsY3RubW5qenNjeml5eWxlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY1ODAzMzMsImV4cCI6MjExMjE1NjMzM30.WORLZbuIQaICXvWmN_41x9Z2OsYi4W8jFIN7CQwCWuQ",
  BUCKET_FOTOS: "fotos",
  /* Entrada: "sms" (código por SMS — exige fornecedor de SMS configurado no Supabase, pago) ou
     "dispositivo" (conta anónima deste aparelho + número de WhatsApp declarado; grátis; número não confirmado) */
  AUTH: "dispositivo"
};
