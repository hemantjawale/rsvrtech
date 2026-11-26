"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Fingerprint, ShieldCheck, Mail, Smartphone, Check, LockKeyhole, ChevronLeft,
  CircleHelp, X, LoaderCircle, LogOut, Monitor, KeyRound, Sparkles, CalendarDays, UserRound, Globe2 } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { emailSchema, phoneSchema, profileSchema, otpSchema, surnameSchema, normalizePhoneInput } from "@/lib/validation";

type Step = "details" | "verify" | "account";
type Profile = { surname: string; dob: string; contact: string };
const emptyProfile: Profile = { surname: "", dob: "", contact: "" };

/** Owns the signup state machine. Demo state never creates or imitates a server session. */
export function IdentityApp({ demo }: { demo: boolean }) {
  const [step, setStep] = useState<Step>("details");
  const [login, setLogin] = useState(false);
  const [channel, setChannel] = useState<"email" | "phone">("email");
  const [country, setCountry] = useState("91");
  const [profile, setProfile] = useState<Profile>(emptyProfile);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [sentAt, setSentAt] = useState(0);
  const [attempts, setAttempts] = useState(0);
  const [modal, setModal] = useState<"help" | "privacy" | "terms" | null>(null);
  const [passkeys, setPasskeys] = useState<{ id: string; name?: string | null }[]>([]);
  const [biometric, setBiometric] = useState(false);
  const [ready, setReady] = useState(demo);
  const otpInput = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const modalRef = useRef<HTMLDialogElement>(null);
  const identifier = channel === "email" ? profile.contact.trim().toLowerCase() : `+${country}${profile.contact.replace(/\D/g, "")}`;

  // Detect WebAuthn availability without making a biometric request on page load.
  useEffect(() => { setBiometric(window.isSecureContext && "PublicKeyCredential" in window); }, []);
  useEffect(() => {
    if (!cooldown) return;
    const timer = setTimeout(() => setCooldown(cooldown - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);
  useEffect(() => { if (step === "verify") otpInput.current?.focus(); else heading.current?.focus(); }, [step]);
  useEffect(() => { if (modal) modalRef.current?.showModal(); else modalRef.current?.close(); }, [modal]);

  // Re-check the live session on focus and periodically, so a revoked device exits the account view.
  useEffect(() => {
    if (demo) return;
    let mounted = true;
    async function refresh() {
      try {
        const result = await authClient.getSession();
        if (!mounted) return;
        if (result.error) { setError("Unable to check your session. Please try again."); return; }
        if (result.data) {
          const user = result.data.user;
          setProfile({ surname: user.surname || user.name, dob: user.dob || "", contact: user.phoneNumber || user.email });
          setStep("account");
        } else {
          setStep(previous => {
            if (previous === "account") setNotice("Your session ended. If you signed in on another device, continue there or sign in again.");
            return previous === "account" ? "details" : previous;
          });
        }
      } catch { if (mounted) setError("Connection unavailable. Please check your internet connection."); }
      finally { if (mounted) setReady(true); }
    }
    void refresh();
    const timer = setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    return () => { mounted = false; clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [demo]);

  useEffect(() => {
    if (demo || step !== "account") return;
    void authClient.passkey.listUserPasskeys().then(result => { if (result.data) setPasskeys(result.data); });
  }, [step, demo]);

  function reset(nextLogin = login) {
    setLogin(nextLogin); setStep("details"); setCode(""); setError(""); setNotice("");
  }
  function checkDetails() {
    const contact = channel === "email" ? emailSchema.safeParse(identifier) : phoneSchema.safeParse(identifier);
    if (!contact.success) throw new Error(contact.error.issues[0].message);
    if (!login) {
      const result = profileSchema.safeParse(profile);
      if (!result.success) throw new Error(result.error.issues[0].message);
    }
  }

  /** Sends via the selected Better Auth plugin; provider secrets never reach this component. */
  async function sendCode(event?: FormEvent) {
    event?.preventDefault(); setError(""); setNotice("");
    try {
      checkDetails(); setBusy(true);
      if (!demo) {
        const result = channel === "email"
          ? await authClient.emailOtp.sendVerificationOtp({ email: identifier, type: "sign-in" })
          : await authClient.phoneNumber.sendOtp({ phoneNumber: identifier });
        if (result.error) throw new Error(result.error.message || "Could not send the code. Try again.");
      }
      setSentAt(Date.now()); setCooldown(60); setAttempts(0); setCode(""); setStep("verify");
      if (event === undefined) setNotice(demo ? "A new demo code is ready: 123456." : "A new code has been sent.");
    } catch (e) { setError(e instanceof Error ? e.message : "Something went wrong. Please try again."); }
    finally { setBusy(false); }
  }

  /** Verification creates the real session only after the provider accepts the six-digit code. */
  async function verifyCode(event: FormEvent) {
    event.preventDefault(); setError(""); setNotice("");
    try {
      otpSchema.parse(code); setBusy(true);
      if (demo) {
        if (Date.now() - sentAt > 300_000) throw new Error("This demo code expired. Request a new code.");
        if (attempts >= 5) throw new Error("Too many attempts. Request a new code.");
        setAttempts(previous => previous + 1);
        if (code !== "123456") throw new Error("That code doesn’t match. Try 123456 in demo mode.");
        setProfile(previous => ({ ...previous, contact: identifier, ...(login ? { surname: "Alex", dob: "2000-06-15" } : {}) }));
      } else {
        const extra = login ? {} : { surname: profile.surname.trim(), dob: profile.dob, name: profile.surname.trim() };
        const result = channel === "email"
          ? await authClient.signIn.emailOtp({ email: identifier, otp: code, ...extra })
          : await authClient.phoneNumber.verify({ phoneNumber: identifier, code, ...extra });
        if (result.error) throw new Error(result.error.message || "Code verification failed. Please request a new code.");
        const session = await authClient.getSession();
        if (!session.data) throw new Error("Session could not be established. Please try signing in again.");
        const user = session.data.user;
        setProfile({ surname: user.surname || user.name, dob: user.dob || "", contact: user.phoneNumber || user.email });
      }
      setStep("account");
    } catch (e) { setError(e instanceof Error ? (/ZodError/.test(e.name) ? "Enter all 6 digits of your code." : e.message) : "Verification failed."); }
    finally { setBusy(false); }
  }

  async function usePasskey(register = false) {
    setError(""); setNotice("");
    if (demo) { setNotice("Passkeys need live mode, MongoDB and a secure origin. This demo does not register or verify biometrics."); return; }
    if (!biometric) { setError("Passkeys aren’t supported in this browser. Use a verification code instead."); return; }
    setBusy(true);
    try {
      const result = register
        ? await authClient.passkey.addPasskey({ name: "My device", authenticatorAttachment: "platform" })
        : await authClient.signIn.passkey();
      if (result.error) throw new Error(result.error.message || "Passkey request was cancelled. You can use a code instead.");
      if (register) {
        const keys = await authClient.passkey.listUserPasskeys();
        setPasskeys(keys.data || []); setNotice("Your passkey is ready for your next sign-in.");
      } else {
        const session = await authClient.getSession();
        if (!session.data) throw new Error("Please try signing in again.");
        const user = session.data.user;
        setProfile({ surname: user.surname || user.name, dob: user.dob || "", contact: user.phoneNumber || user.email });
        setStep("account");
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Passkey request did not complete."); }
    finally { setBusy(false); }
  }

  async function signOut() {
    setBusy(true); setError("");
    try {
      if (!demo) { const result = await authClient.signOut(); if (result.error) throw new Error("Unable to sign out. Please try again."); }
      setProfile(emptyProfile); setPasskeys([]); reset(true);
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to sign out."); }
    finally { setBusy(false); }
  }

  return <div className="app-shell">
    <header className="site-header">
      <a className="brand" href="/" aria-label="oneID home"><span className="brand-mark"><Fingerprint size={25} /></span>one<span className="brand-id">ID</span><span className="brand-period">.</span></a>
      <div className="header-right"><span className="secure-label"><ShieldCheck size={16} /> Your identity, protected</span><button className="help-button" onClick={() => setModal("help")}><CircleHelp size={17} /><span>Need help?</span></button></div>
    </header>

    <main id="main" className={`main-layout ${step === "account" ? "account-layout" : ""}`}>
      <section className="story-panel" aria-label="Welcome to oneID">
        <div className="eyebrow"><span className="tiny-spark">✦</span> A SIMPLER WAY TO BELONG</div>
        <h1>A little less friction.<br />A lot more <span className="you-word">you<svg viewBox="0 0 150 15" aria-hidden="true"><path d="M3 10 Q65 -1 145 8 M12 14 Q80 5 132 12" /></svg></span>.</h1>
        <p className="story-description">Your world moves fast. Getting into it should be easy.<br className="desktop-break" /> One secure identity. Zero passwords to remember.</p>
        <IdentityIllustration />
        <div className="feature-row">
          <div><span className="feature-icon"><KeyRound size={19} /></span><strong>Forget passwords</strong><p>A code is all you need.</p></div>
          <div><span className="feature-icon"><Fingerprint size={20} /></span><strong>Uniquely yours</strong><p>Sign in with a touch.</p></div>
          <div><span className="feature-icon"><ShieldCheck size={20} /></span><strong>One device. All you.</strong><p>You’re always in control.</p></div>
        </div>
        <div className="story-bottom"><span className="mini-lock"><LockKeyhole size={13} /></span> Built around your privacy. Designed around you.</div>
      </section>

      <section className="form-region" aria-label={step === "account" ? "Your account" : "Authentication"}>
        <div className="form-card">
          {demo && <div className="demo-badge"><span /> INTERACTIVE DEMO <button onClick={() => setModal("help")} aria-label="About demo mode"><CircleHelp size={13} /></button></div>}
          {!ready ? <div className="loading-state"><LoaderCircle className="spin" size={28} /><p>Checking your session…</p></div> : <div key={`${step}-${login}`} className="step-content">
            {step !== "account" && <div className="stepper" aria-label="Signup progress"><span className="step-active"><i>{step === "verify" ? <Check size={12} /> : "1"}</i>Your details</span><b /><span className={step === "verify" ? "step-active" : ""}><i>2</i>Verification</span><b /><span><i>3</i>You’re in</span></div>}
            {step === "details" && <>
              <div className="form-heading"><h2 ref={heading} tabIndex={-1}>{login ? "Good to see you again." : "Make yourself at home."}</h2><p>{login ? "Your account is just one secure step away." : "Your next chapter starts with a simple hello."}</p></div>
              <div className="channel-tabs" aria-label="Verification method"><button aria-pressed={channel === "email"} className={channel === "email" ? "selected" : ""} onClick={() => { setChannel("email"); setProfile({ ...profile, contact: "" }); setError(""); }}><Mail size={17} /> Email address</button><button aria-pressed={channel === "phone"} className={channel === "phone" ? "selected" : ""} onClick={() => { setChannel("phone"); setProfile({ ...profile, contact: "" }); setError(""); }}><Smartphone size={17} /> Phone number</button></div>
              <form onSubmit={sendCode}>
                <label htmlFor="contact">{channel === "email" ? "Email address" : "Phone number"}</label>
                <div className="input-wrap">{channel === "email" ? <Mail size={18} /> : <select aria-label="Country calling code" value={country} onChange={event => { setCountry(event.target.value); setProfile(previous => ({ ...previous, contact: normalizePhoneInput(previous.contact, event.target.value) })); setError(""); }}><option value="91">IN +91</option><option value="1">US +1</option><option value="44">UK +44</option></select>}<input id="contact" type={channel === "email" ? "email" : "tel"} autoComplete={channel === "email" ? "email" : "tel-national"} placeholder={channel === "email" ? "you@example.com" : "98765 43210"} required inputMode={channel === "email" ? "email" : "numeric"} pattern={channel === "email" ? "[^\\s@]+@[^\\s@]+\\.[^\\s@]+" : country === "91" ? "[0-9]{10}" : "[0-9]+"} title={channel === "email" ? "Use an email with @ and a domain, such as name@example.com" : country === "91" ? "Enter exactly 10 digits, without +91" : "Enter your national number using digits only"} maxLength={channel === "email" ? 254 : country === "91" ? 10 : 15 - country.length} value={profile.contact} onChange={event => { setProfile({ ...profile, contact: channel === "phone" ? normalizePhoneInput(event.target.value, country) : event.target.value }); setError(""); }} /></div>
                <p className="field-hint">{channel === "phone" && country === "91" ? "Enter exactly 10 digits, without +91. We’ll send a 6-digit code." : "We’ll send a 6-digit code. No password needed."}</p>
                {!login && <div className="personal-fields"><div><label htmlFor="surname">Surname</label><div className="input-wrap"><UserRound size={17} /><input id="surname" autoComplete="family-name" placeholder="Your surname" required maxLength={80} value={profile.surname} onBlur={event => { const result = surnameSchema.safeParse(event.target.value); event.target.setCustomValidity(result.success ? "" : result.error.issues[0].message); }} onChange={event => { event.target.setCustomValidity(""); setProfile({ ...profile, surname: event.target.value }); setError(""); }} /></div></div><div><label htmlFor="dob">Date of birth</label><div className="input-wrap date-input"><input id="dob" type="date" autoComplete="bday" required min="1900-01-01" max={new Date().toISOString().slice(0, 10)} value={profile.dob} onChange={event => setProfile({ ...profile, dob: event.target.value })} /></div></div></div>}
                <Feedback error={error} notice={notice} />
                <button className="primary-button" disabled={busy} type="submit">{busy ? <><LoaderCircle className="spin" size={18} /> Sending code…</> : login ? "Send sign-in code" : "Create my account"}</button>
                <p className="consent">By continuing, you agree to our <button type="button" onClick={() => setModal("terms")}>Terms of Service</button><br />and acknowledge our <button type="button" onClick={() => setModal("privacy")}>Privacy Policy</button>.</p>
              </form>
              <div className="divider"><span />{login ? "or sign in with" : "already have a passkey?"}<span /></div>
              <button className="passkey-button" disabled={busy} onClick={() => void usePasskey()}><Fingerprint size={21} /> Continue with a passkey</button>
              <p className="passkey-hint">Face ID, fingerprint, or your device PIN</p>
              <p className="switch-mode">{login ? "New around here?" : "Already part of oneID?"} <button onClick={() => reset(!login)}>{login ? "Create an account" : "Sign in"}</button></p>
            </>}

            {step === "verify" && <>
              <button className="back-button" onClick={() => reset()}><ChevronLeft size={16} /> Edit your details</button>
              <div className="verification-icon">{channel === "email" ? <Mail size={29} /> : <Smartphone size={29} />}</div>
              <div className="form-heading"><h2 ref={heading} tabIndex={-1}>A little check. Then you’re in.</h2><p>{demo ? "Your demo code is ready for" : "We sent a 6-digit code to"}<br /><strong className="contact-display">{identifier}</strong></p></div>
              {demo && <div className="demo-code"><Sparkles size={17} /><span>Try it out with <strong>123456</strong><small>No email or SMS is sent in demo mode.</small></span></div>}
              <form onSubmit={verifyCode}>
                <label htmlFor="otp">Verification code</label>
                <div className="otp-field" onClick={() => otpInput.current?.focus()}>
                  <div className="otp-slots" aria-hidden="true">{Array.from({ length: 6 }, (_, index) => <span key={index} className={index === code.length ? "active-slot" : ""}>{code[index] || "·"}</span>)}</div>
                  <input ref={otpInput} id="otp" aria-label="6-digit verification code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} required />
                </div>
                <Feedback error={error} notice={notice} />
                <button className="primary-button" disabled={busy || code.length !== 6}>{busy ? <><LoaderCircle className="spin" size={18} /> Verifying…</> : "Verify & continue"}</button>
              </form>
              <p className="resend-text">Didn’t get a code? <button disabled={cooldown > 0 || busy} onClick={() => void sendCode()}>{cooldown > 0 ? `Resend in ${cooldown}s` : "Send a new code"}</button></p>
              <div className="device-explainer"><ShieldCheck size={22} /><p><strong>A fresh start on this device.</strong>Signing in securely ends your previous device’s session. Just you, in one place.</p></div>
            </>}

            {step === "account" && <>
              <div className="account-top"><span className="welcome-avatar">{profile.surname[0]?.toUpperCase() || "A"}<i><Check size={12} /></i></span><span className="verified-pill"><ShieldCheck size={14} />{demo ? "Demo account" : "Verified account"}</span></div>
              <div className="form-heading"><h2 ref={heading} tabIndex={-1}>You’re home, {profile.surname}.</h2><p>A little less to remember. A little more peace of mind.</p></div>
              <div className="account-details"><div><UserRound size={18} /><span>Surname<strong>{profile.surname}</strong></span></div><div><CalendarDays size={18} /><span>Date of birth<strong>{profile.dob ? new Date(`${profile.dob}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "Not provided"}</strong></span></div><div><Mail size={18} /><span>Verified contact<strong>{profile.contact}</strong></span></div></div>
              <div className="device-card"><span className="device-icon"><Monitor size={23} /></span><div><strong>This device</strong><p>{demo ? "Preview session · UI only" : "Current browser · Active now"}</p></div><span className="current-pill">Current</span></div>
              <p className="device-caption"><ShieldCheck size={14} />One active session. Signing in elsewhere signs you out here.</p>
              <div className="passkey-enroll"><Fingerprint size={27} /><div><strong>{passkeys.length ? "Your passkey is ready." : "Next time, just a touch."}</strong><p>{passkeys.length ? "Sign in with your device’s built-in security." : "Add a passkey for an even smoother sign-in."}</p></div></div>
              <Feedback error={error} notice={notice} />
              <button className="primary-button" disabled={busy} onClick={() => void usePasskey(true)}>{busy ? <LoaderCircle className="spin" size={18} /> : <Fingerprint size={20} />}{passkeys.length ? "Add another passkey" : "Set up a passkey"}</button>
              <button className="signout-button" disabled={busy} onClick={() => void signOut()}><LogOut size={16} /> Sign out securely</button>
            </>}
          </div>}
        </div>
        <div className="under-card"><LockKeyhole size={14} /><span>Your details stay private. Always.</span><span className="under-dot">·</span><span>Secure by design</span></div>
      </section>
    </main>

    <footer className="site-footer"><span>© {new Date().getFullYear()} oneID. A more human way in.</span><div><button onClick={() => setModal("privacy")}>Privacy</button><button onClick={() => setModal("terms")}>Terms</button><span><Globe2 size={14} /> English</span></div></footer>

    <dialog ref={modalRef} onCancel={() => setModal(null)} onClick={event => { if (event.target === event.currentTarget) setModal(null); }} aria-labelledby="modal-title"><div className="modal-content"><button className="modal-close" aria-label="Close dialog" onClick={() => setModal(null)}><X size={21} /></button><span className="modal-icon"><ShieldCheck size={26} /></span><h2 id="modal-title">{modal === "help" ? "A simpler way in." : modal === "privacy" ? "Your privacy, in plain words." : "A few things to know."}</h2>
      {modal === "help" ? <><p>Use your email or phone number, surname, and date of birth to create an account. Enter your six-digit code to continue.</p><p>{demo ? "You’re exploring a demo. Enter 123456 to preview the account screen. No messages are sent and no real session or passkey is created." : "Email codes last five minutes. SMS expiry is set by the provider. You can request a fresh code after 60 seconds."}</p><p>After signing up, add a passkey on your account screen. Your device chooses Face ID, fingerprint, or a PIN. Signing in on another browser ends the previous session.</p></> : modal === "privacy" ? <><p>This assignment app uses your contact information to verify your identity, and stores your surname and date of birth in MongoDB in live mode.</p><p>Email codes are delivered by Brevo; SMS verification is provided by Message Central. Biometric data stays with your device: the app stores only passkey public credentials.</p><p>Demo form data stays in this page’s memory and disappears on reload. This is an assignment privacy summary; a production operator should add retention periods and a support contact before launch.</p></> : <><p>oneID is a demonstration built for a frontend development assignment. Use contact details you own and keep verification codes private.</p><p>Only one browser session can be active per account. A successful new sign-in revokes the previous session. Passkey availability depends on your browser and device.</p><p>This assignment does not provide a commercial service agreement. The operator must supply final terms and a support contact before a public launch.</p></>}
      <button className="primary-button" onClick={() => setModal(null)}>Got it</button></div></dialog>
  </div>;
}

function Feedback({ error, notice }: { error: string; notice: string }) {
  return <div aria-live="polite" aria-atomic="true">{error && <p role="alert" className="feedback error">{error}</p>}{notice && <p className="feedback notice">{notice}</p>}</div>;
}

/** Pure CSS illustration avoids heavy images and keeps the hero crisp at every screen size. */
function IdentityIllustration() {
  return <div className="identity-art" aria-hidden="true">
    <div className="art-orbit orbit-one" /><div className="art-orbit orbit-two" /><div className="art-orbit orbit-three" />
    <span className="art-star star-one">✦</span><span className="art-star star-two">✦</span><span className="art-dot dot-one" /><span className="art-dot dot-two" />
    <div className="floating-badge badge-secure"><span><ShieldCheck size={19} /></span>Safely, simply you.<Check size={14} /></div>
    <div className="identity-card"><div className="id-card-top"><span>one<span>ID</span>.</span><span className="id-label">YOUR DIGITAL IDENTITY</span></div><div className="fingerprint-halo"><div><Fingerprint strokeWidth={1.3} size={70} /></div></div><div className="id-card-bottom"><span><span className="id-small">ONE OF A KIND</span><strong>100% you.</strong></span><span className="id-check"><Check size={22} /></span></div><div className="card-shine" /></div>
    <div className="floating-badge badge-access"><span><Fingerprint size={25} /></span><div><strong>A touch. And you’re in.</strong><small>No passwords. No second guessing.</small></div></div>
    <span className="art-caption"><span /> YOUR IDENTITY. BEAUTIFULLY SIMPLE.</span>
  </div>;
}
