import { assertEquals } from "jsr:@std/assert@1";
import { publishableKey } from "./keys.ts";

Deno.test("sign-in checks use the project's publishable key, or the app's, never an old anon key", () => {
  assertEquals(publishableKey('{"default":"sb_publishable_new"}'), "sb_publishable_new");
  const app = publishableKey(undefined);
  assertEquals(app.startsWith("sb_publishable_"), true);
  for (const odd of ["", "not json", "null", "{}", '{"default":"eyJold.anon.key"}']) assertEquals(publishableKey(odd), app);
});
