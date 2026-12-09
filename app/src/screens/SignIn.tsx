// Sign in: the 6-digit code only. The emailed link would open Hopper's address, so Hord doesn't use it.
import { useState } from "react";
import { supabase } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function SignIn({ message, onIn }: { message: string; onIn: () => void }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [msg, setMsg] = useState(message);
  return (
    <section id="signin" className="screen">
      <div className="signin-box">
        <img src="/icons/emblem.svg" alt="" width={64} height={64} />
        <h1>Hord</h1>
        {step === "email" ? (
          <form id="email-form" onSubmit={async (e) => {
            e.preventDefault(); setMsg("Sending…");
            const { error } = await (await supabase()).auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: false } });
            if (error) { setMsg(`Couldn't send a code: ${error.message}`); return; }
            setStep("code"); setMsg("A code is on its way. Type it here; the link in that email opens Hopper, not Hord.");
          }}>
            <label htmlFor="email">Email</label>
            <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            <Button type="submit">Send a code</Button>
          </form>
        ) : (
          <form id="code-form" onSubmit={async (e) => {
            e.preventDefault(); setMsg("Checking…");
            const { error } = await (await supabase()).auth.verifyOtp({ email: email.trim(), token: code.trim(), type: "email" });
            if (error) { setMsg(/expired|invalid/i.test(error.message) ? "That code didn't work. Each new code cancels the ones before it, so use the newest." : error.message); return; }
            setCode(""); onIn();
          }}>
            <label htmlFor="code">Code from the email</label>
            <Input id="code" inputMode="numeric" autoComplete="one-time-code" maxLength={12} required autoFocus value={code} onChange={(e) => setCode(e.target.value)} />
            <Button type="submit">Sign in</Button>
            <Button type="button" variant="link" onClick={() => { setStep("email"); setMsg(""); }}>Use another email</Button>
          </form>
        )}
        <p id="signin-msg" className="note" role="status">{msg}</p>
      </div>
    </section>
  );
}
