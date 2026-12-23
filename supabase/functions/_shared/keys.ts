// The key Hord's functions send to Supabase Auth when they check a sign-in: the project's publishable key. It used
// to come from SUPABASE_ANON_KEY, a variable named for the older keys Supabase is retiring (Keith, 23 Dec 2026).

// The app carries this same key (app/src/lib/api.ts); it is public by design.
const APP_KEY = "sb_publishable_GU1FVCM8tIsiGP8Zy_wZOQ_qac1hgnt";

// Supabase gives functions the project's publishable keys as JSON, by name.
export function publishableKey(given: string | undefined): string {
  try {
    const k = JSON.parse(given ?? "").default;
    if (typeof k === "string" && k.startsWith("sb_publishable_")) return k;
  } catch { /* not set, or not JSON: the app's key */ }
  return APP_KEY;
}
