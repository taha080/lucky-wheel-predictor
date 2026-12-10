// Lucky Wheel Predictor — configuration.
// Same Supabase project as Lucky Race Predictor; wheel spins live in
// their own table (public.wheel_spins, see sql/wheel-spins.sql).
// The anon key is public by design — row level security protects data.
// NEVER put the service_role key here.
//
// If the wheel_spins table has not been created yet, the app still
// works: spins save on the device and can be synced to the cloud later
// from the Account tab once the SQL has been run.

// eslint-disable-next-line no-unused-vars
var LWP_CONFIG = {
  SUPABASE_URL: "https://alqqhzbgcodgdbbcrinm.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFscXFoemJnY29kZ2RiYmNyaW5tIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTUyMzY5MjMsImV4cCI6MjExMDgxMjkyM30.u9nWRGvL2CQSSOV0rgHOD3g3G7h3_riUopBhyuE9AfQ",

  // Recency weighting for history blending: the newest spin has weight
  // 1.0 and the weight halves every HISTORY_HALF_LIFE_SPINS spins.
  HISTORY_HALF_LIFE_SPINS: 25,

  // How strongly the ideal bell curve counts against real history,
  // measured in pseudo-spins. 50 = after ~50 logged spins, history and
  // curve pull about equally; after hundreds, history dominates.
  PRIOR_STRENGTH: 50,

  ADMIN_EMAILS: [
    "ahsantaha16@gmail.com"
  ],

  OWNER_WHATSAPP_NUMBER: "923087215460",
  OWNER_WHATSAPP_DISPLAY: "+92 308 7215460"
};

if (typeof window !== "undefined") {
  window.LWP_CONFIG = LWP_CONFIG;
}
