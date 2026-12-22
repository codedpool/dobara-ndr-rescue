import { useCallback, useEffect, useState } from "react";
import { api, type Breakdown, type Metrics } from "../lib/api";
import { useLive, useThrottled } from "../lib/live";
import { label, LANGUAGE, OUTCOME, REASON, rupees, SOURCE } from "../lib/words";

const TARGET_INR = 10;

export function MetricsPage() {
  const [source, setSource] = useState("");
  const [m, setM] = useState<Metrics | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<Metrics>(`/api/console/metrics${source ? `?source=${source}` : ""}`).then(
      (r) => {
        setM(r);
        setError(null);
      },
      (e: unknown) => setError(e instanceof Error ? e.message : "Could not load metrics"),
    );
  }, [source]);
  useEffect(load, [load]);
  const refetch = useThrottled(load, 2000);
  useLive("/api/console/events", "conversation", refetch);

  return (
    <main className="metrics">
      <div className="metrics-bar">
        <h1>How the rescue is going</h1>
        <label className="field metrics-source">
          <span>Conversations from</span>
          <select className="select" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">Everywhere</option>
            {Object.entries(SOURCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
      </div>
      {error && <p className="error">{error}</p>}
      {!m ? !error && <p className="hint">Loading…</p> : m.conversations === 0 ? (
        <p className="hint">No conversations{source ? ` from ${label(SOURCE, source).toLowerCase()}` : ""} yet, so there is nothing to measure.</p>
      ) : (
        <>
          <section className="hero-stat" aria-label="Rescued shipments">
            <p className="hero-number">{m.rescuedPct === null ? "—" : `${m.rescuedPct}%`}</p>
            <div>
              <p className="hero-label">of contacted customers rescued</p>
              <p className="hint">
                {m.rescued} of {m.contacted} contacted chose a new slot, fixed their address or switched to prepaid, and the TMS confirmed it.
              </p>
            </div>
          </section>

          <section className="stat-grid" aria-label="Key numbers">
            <Stat value={m.contactedWithin30Pct === null ? "—" : `${m.contactedWithin30Pct}%`} label="messaged within 30 minutes of the failed attempt" />
            <Stat value={m.resolveMinutesMedian === null ? "—" : `${fmtMin(m.resolveMinutesMedian)}`} label={`median time from first message to fix${m.resolveMinutesP90 !== null ? `; slowest 10% take ${fmtMin(m.resolveMinutesP90)} or more` : ""}`} />
            <Stat
              value={m.cost.perRescuedInr === null ? "—" : rupees(m.cost.perRescuedInr, 2)}
              label={`per rescued shipment (target ${rupees(TARGET_INR)}; a return costs ₹150 to ₹200)`}
              flag={m.cost.perRescuedInr !== null && m.cost.perRescuedInr > TARGET_INR}
            />
            <Stat value={String(m.needsHuman)} label="waiting for a person" flag={m.needsHuman > 0} />
          </section>

          <section className="metrics-cols">
            <div className="panel">
              <h2>Where they ended up</h2>
              <dl className="counts">
                <Count n={m.conversations} label="Conversations" />
                <Count n={m.active} label="Still talking" />
                <Count n={m.resolved} label="Resolved" />
                <Count n={m.rto} label="Returning to seller" />
                <Count n={m.noReply} label="No reply after a reminder" />
                <Count n={m.optedOut} label="Opted out" />
              </dl>
              <Bars rows={m.byOutcome.map((o) => ({ key: o.key, n: o.n }))} total={m.conversations} name={(k) => label(OUTCOME, k === "open" ? null : k, "Still open")} unit="conversations" />
            </div>
            <Breakdowns title="By language" rows={m.byLanguage} name={(k) => label(LANGUAGE, k)} />
            <Breakdowns title="By failure reason" rows={m.byReason} name={(k) => label(REASON, k)} />
            <Breakdowns title="By brand" rows={m.byBrand} name={(k) => k} />
            <div className="panel">
              <h2>What it cost</h2>
              <dl className="counts">
                <Count n={rupees(m.cost.totalInr, 2)} label="Total" />
                <Count n={rupees(m.cost.llmInr, 2)} label="Language model" />
                <Count n={rupees(m.cost.channelInr, 2)} label={`Messages (${m.cost.messagesSent} sent at ${rupees(m.cost.model.msgCostInr, 2)} + ${Math.round(m.cost.model.gstRate * 100)}% GST)`} />
              </dl>
              <p className="hint">
                Model budget used: ${m.llmBudget.spentUsd.toFixed(m.llmBudget.spentUsd < 0.1 ? 4 : 2)} of ${m.llmBudget.capUsd.toFixed(2)}. Past the cap the agent falls back to rules and keeps working.
                Dollars converted at ₹{m.cost.model.usdInr}.
              </p>
            </div>
          </section>
        </>
      )}
    </main>
  );
}

const fmtMin = (min: number) => (min < 1 ? "under a minute" : min < 60 ? `${Math.round(min)} min` : `${(min / 60).toFixed(1)} h`);

function Stat({ value, label: text, flag }: { value: string; label: string; flag?: boolean }) {
  return (
    <div className="stat">
      <p className="stat-value">{flag ? <span className="marker">{value}</span> : value}</p>
      <p className="stat-label">{text}</p>
    </div>
  );
}

function Count({ n, label: text }: { n: number | string; label: string }) {
  return (
    <>
      <dt>{text}</dt>
      <dd>{n}</dd>
    </>
  );
}

/** One bar per row: rescued share drawn in ink, the rest of that group's conversations as a pale track. */
function Breakdowns({ title, rows, name }: { title: string; rows: Breakdown[]; name: (k: string) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className="panel">
      <h2>{title}</h2>
      <p className="hint">Dark part: rescued. Full bar: all conversations.</p>
      <table className="bars">
        <thead className="sr-only"><tr><th>Group</th><th>Rescued of total</th><th>Chart</th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const tip = `${name(r.key)}: ${r.rescued} rescued of ${r.n} (${r.n ? Math.round((100 * r.rescued) / r.n) : 0}%)`;
            return (
              <tr key={r.key} tabIndex={0} data-tip={tip} aria-label={tip}>
                <th scope="row">{name(r.key)}</th>
                <td className="num">{r.rescued}/{r.n}</td>
                <td className="bar-cell">
                  <span className="bar-track" style={{ width: `${(100 * r.n) / max}%` }}>
                    {r.rescued > 0 && <span className="bar-fill" style={{ width: `${(100 * r.rescued) / r.n}%` }} />}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Bars({ rows, total, name, unit }: { rows: { key: string; n: number }[]; total: number; name: (k: string) => string; unit: string }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <table className="bars">
      <thead className="sr-only"><tr><th>Outcome</th><th>Count</th><th>Chart</th></tr></thead>
      <tbody>
        {rows.map((r) => {
          const tip = `${name(r.key)}: ${r.n} ${unit} (${total ? Math.round((100 * r.n) / total) : 0}%)`;
          return (
            <tr key={r.key} tabIndex={0} data-tip={tip} aria-label={tip}>
              <th scope="row">{name(r.key)}</th>
              <td className="num">{r.n}</td>
              <td className="bar-cell"><span className="bar-track solid" style={{ width: `${(100 * r.n) / max}%` }} /></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
