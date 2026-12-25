import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Bubble } from "../components/chat";
import { api, type BrandRow, type BrandPolicy, type Lang4 } from "../lib/api";
import { clock, day, label, LANGUAGE } from "../lib/words";

const LANGS: Lang4[] = ["en", "hinglish", "hi", "ta"];
const TONES: { key: BrandPolicy["tone"]; name: string; note: string }[] = [
  { key: "standard", name: "Plain", note: "Polite and to the point" },
  { key: "warm", name: "Warm", note: "First-name friendly, an emoji here and there" },
  { key: "formal", name: "Formal", note: "Dear and ji, no emoji" },
];
const ACTIONS: { key: keyof BrandPolicy["actions"]; name: string; off: string }[] = [
  { key: "address", name: "Correct the address", off: "Address problems go straight to the desk" },
  { key: "prepaid", name: "Switch to online payment", off: "Never mentioned; a customer who asks is passed to the desk" },
  { key: "rto", name: "Send the order back", off: "Never offered; a refusal is passed to the desk" },
];

const same = (a: BrandPolicy, b: BrandPolicy) =>
  a.tone === b.tone && a.calls === b.calls && a.approval === b.approval && LANGS.every((l) => a.languages.includes(l) === b.languages.includes(l)) && ACTIONS.every((x) => a.actions[x.key] === b.actions[x.key]);

const changedFromDefault = (p: BrandPolicy) =>
  [p.tone !== "standard" && TONES.find((t) => t.key === p.tone)!.name, p.languages.length < 4 && `${p.languages.length} ${p.languages.length === 1 ? "language" : "languages"}`,
    !p.actions.address && "no address changes", !p.actions.prepaid && "no prepaid", !p.actions.rto && "no returns", p.approval && "bookings need approval", !p.calls && "no calls"].filter(Boolean).join(", ");

export function BrandsPage() {
  const [rows, setRows] = useState<BrandRow[] | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [draft, setDraft] = useState<BrandPolicy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const pick = useCallback((r: BrandRow) => {
    setName(r.name);
    setDraft(r.policy);
    setSaved(false);
    setError(null);
  }, []);
  useEffect(() => {
    api<{ items: BrandRow[] }>("/api/console/brands").then(
      (r) => {
        setRows(r.items);
        if (r.items[0]) pick(r.items[0]);
      },
      (e: unknown) => setError(e instanceof Error ? e.message : "Could not load the brands"),
    );
  }, [pick]);

  if (!rows) return <div className="empty"><p className={error ? "error" : undefined}>{error ?? "Loading…"}</p></div>;
  const row = rows.find((r) => r.name === name);
  if (!row || !draft) return <div className="empty"><p>No brands yet. A brand appears here with its first failed delivery.</p></div>;

  const dirty = !same(draft, row.policy);
  const edit = (p: Partial<BrandPolicy>) => {
    setDraft({ ...draft, ...p });
    setSaved(false);
  };
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const r = await api<{ items: BrandRow[] }>("/api/console/brands", { method: "POST", body: { brand: row.name, policy: draft } });
      setRows(r.items);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    }
    setSaving(false);
  };

  return (
    <main className="brands">
      <nav className="brand-list" aria-label="Brands">
        <h1>Brands</h1>
        <ul>
          {rows.map((r) => (
            <li key={r.name}>
              <button type="button" aria-current={r.name === row.name ? "true" : undefined} onClick={() => pick(r)}>
                <b>{r.name}</b><small>{changedFromDefault(r.policy) || "Default rules"}</small>
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <form className="brand-rules" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <header>
          <h2>{row.name}</h2>
          <p className="hint">{row.updatedAt ? `Last changed by ${row.updatedBy ?? "someone"}, ${day(row.updatedAt)}, ${clock(row.updatedAt)}.` : "Using the default rules."}</p>
        </header>
        <div className="brand-fields">
          <fieldset>
            <legend>How it sounds</legend>
            <div className="tone-picks">
              {TONES.map((t) => (
                <label key={t.key}><input type="radio" name="tone" checked={draft.tone === t.key} onChange={() => edit({ tone: t.key })} /><span><b>{t.name}</b><small>{t.note}</small></span></label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>Languages it replies in</legend>
            <div className="lang-picks">
              {LANGS.map((l) => {
                const on = draft.languages.includes(l);
                return (
                  <label key={l}>
                    <input type="checkbox" checked={on} disabled={on && draft.languages.length === 1} onChange={() => edit({ languages: LANGS.filter((x) => (x === l ? !on : draft.languages.includes(x))) })} />
                    <span>{label(LANGUAGE, l)}</span>
                  </label>
                );
              })}
            </div>
            <p className="hint">Customers can write in any language. Replies use the nearest one ticked here.</p>
          </fieldset>
          <fieldset>
            <legend>What it may do for a customer</legend>
            <Switch on locked name="Book a new delivery slot" note="Always on" />
            <Switch on={draft.approval} name="Hold each booking for approval" note={draft.approval ? "Nothing is booked until someone on the desk approves it" : ""} onChange={(v) => edit({ approval: v })} />
            {ACTIONS.map((a) => <Switch key={a.key} on={draft.actions[a.key]} name={a.name} note={draft.actions[a.key] ? "" : a.off} onChange={(v) => edit({ actions: { ...draft.actions, [a.key]: v } })} />)}
            <Switch on={draft.calls} name="Call customers who don't reply" note={draft.calls ? "" : "Silence goes to the desk after one reminder"} onChange={(v) => edit({ calls: v })} />
          </fieldset>
        </div>
        <footer>
          <button className="btn btn-primary" disabled={!dirty || saving}>{saving ? "Saving…" : "Save rules"}</button>
          {dirty && !saving && <button type="button" className="btn btn-quiet" onClick={() => edit(row.policy)}>Undo changes</button>}
          {error ? <p className="error" role="alert">{error}</p> : saved && !dirty ? <p className="brand-saved" role="status">Saved. The agent's next message follows these rules.</p> : null}
        </footer>
      </form>

      <Preview brand={row.name} policy={draft} />
    </main>
  );
}

function Switch({ on, locked, name, note, onChange }: { on: boolean; locked?: boolean; name: string; note: string; onChange?: (v: boolean) => void }) {
  return (
    <label className="switch-row">
      <input type="checkbox" role="switch" checked={on} disabled={locked} onChange={(e) => onChange?.(e.target.checked)} />
      <span className="switch" aria-hidden="true" />
      <span>{name}{note && <small>{note}</small>}</span>
    </label>
  );
}

/** The real templates under the rules being edited, before anything is saved. */
function Preview({ brand, policy }: { brand: string; policy: BrandPolicy }) {
  const [lang, setLang] = useState<Lang4>("en");
  const [seen, setSeen] = useState<{ allowed: boolean; messages: { when: string; text: string }[] } | null>(null);
  useEffect(() => {
    let live = true;
    api<NonNullable<typeof seen>>("/api/console/brands/preview", { method: "POST", body: { brand, policy, lang } }).then((r) => { if (live) setSeen(r); }, () => undefined);
    return () => { live = false; };
  }, [brand, policy, lang]);

  let body: ReactNode = <p className="wa-note">Loading…</p>;
  if (seen) {
    body = seen.messages.map((m) => (
      <div key={m.when} className="preview-one">
        <p className="wa-day">{m.when}</p>
        <Bubble side="in" tail text={m.text} />
      </div>
    ));
  }
  return (
    <section className="brand-preview" aria-label="What customers read">
      <header>
        <h2>What customers read</h2>
        <div className="segmented" role="group" aria-label="Customer's language">
          {LANGS.map((l) => <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)}>{label(LANGUAGE, l)}</button>)}
        </div>
      </header>
      <div className="messages">
        {seen && !seen.allowed && <p className="wa-note">{label(LANGUAGE, lang)} is off for {brand}, so these customers get the nearest language that is on.</p>}
        {body}
      </div>
    </section>
  );
}
