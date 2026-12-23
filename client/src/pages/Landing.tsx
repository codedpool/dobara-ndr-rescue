import { useRef } from "react";
import { Logo } from "../components/brand";
import { Link } from "../lib/router";
import { DeskPerson, KavyaWithPhone } from "../scene/cast";
import { C, dots } from "../scene/ink";
import { BEATS, Scene, usePlayback } from "../scene/Scene";
import { Sky } from "../scene/Street";

/** One evening and one morning outside 14/2, and two posters on the wall asking who you are. */
export function LandingPage() {
  const root = useRef<HTMLElement>(null);
  const story = usePlayback(root);

  return (
    <main className="landing" ref={root} data-night={story.night}>
      <Sky />
      <Scene />

      <div className="landing-words">
        <p className="landing-brand"><Logo size={32} />Dobara <small lang="hi">दोबारा</small></p>
        <h1><span>Nobody was home. </span><span>Dobara sends the </span><span>parcel round again.</span></h1>
        <p className="landing-lede">
          About 18% of cash-on-delivery orders in India fail on the first attempt.<span className="roomy"> Dobara asks the customer why, fixes it and books the next one.</span>
        </p>
      </div>

      <nav className="bills" aria-labelledby="which-side">
        <h2 id="which-side">Which side of the door are you on?</h2>
        <div className="bills-row">
          <Link className="bill bill-customer" href="/try" transition="customer">
            <span className="bill-paper" aria-hidden="true">
              <svg viewBox="-70 -186 120 156"><circle cx="0" cy="-92" r="66" fill={C.ochre} opacity="0.45" /><circle cx="0" cy="-92" r="66" fill={dots("ochre")} /><g transform="translate(4 0)"><KavyaWithPhone /></g></svg>
            </span>
            <strong>I'm the customer</strong>
            <span className="bill-what">My parcel didn't come.</span>
            <span className="bill-go">Try the chat</span>
          </Link>
          <Link className="bill bill-desk" href="/console" transition="desk">
            <span className="bill-paper" aria-hidden="true">
              <svg viewBox="-84 -172 158 226"><circle cx="0" cy="-74" r="82" fill={C.pale} /><DeskPerson /></svg>
            </span>
            <strong>I'm at the{"\u00a0"}desk</strong>
            <span className="bill-what">Show me who needs help.</span>
            <span className="bill-go">Open the console</span>
          </Link>
        </div>
      </nav>

      <div className="lane" role="group" aria-label="The story">
        <button type="button" className="lane-play" data-playing={story.playing || undefined} onClick={story.toggle} aria-label={story.playing ? "Pause the story" : undefined}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d={story.playing ? "M4 2h3v12H4zM9 2h3v12H9z" : "M4 2l10 6-10 6z"} fill="currentColor" /></svg>
          {!story.playing && <span>Play the story</span>}
        </button>
        <div className="lane-beats">
          {BEATS.map((b, i) => (
            <button type="button" key={b.label} style={{ flexGrow: b.to - b.from }} title={b.label} aria-label={b.label} aria-current={story.beat === i ? "step" : undefined} onClick={() => story.jump(i)}><i><i data-a={`lane-${i}`} /></i></button>
          ))}
        </div>
        <p className="lane-caption" aria-hidden="true">{BEATS[story.beat]!.caption}</p>
      </div>
    </main>
  );
}
