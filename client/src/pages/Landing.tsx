import { useRef } from "react";
import { Logo } from "../components/brand";
import { Link } from "../lib/router";
import { BEATS, Scene, Sky, usePlayback } from "../scene/Scene";

/** One evening and one morning outside 14/2, and two bills on the wall asking who you are. */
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
          About 18% of cash-on-delivery orders in India fail on the first attempt. Dobara messages the customer, sorts out what went wrong<span className="roomy"> and tells the courier when to come back</span>.
        </p>
      </div>

      <nav className="bills" aria-labelledby="which-side">
        <h2 id="which-side">Which side of the door are you on?</h2>
        <div className="bills-row">
          <Link className="bill bill-customer" href="/try" transition="customer">
            <span className="bill-top">Customer copy<i aria-hidden="true" /></span>
            <strong>I'm the customer</strong>
            <span className="bill-what">My parcel didn't come. Let me sort it out in the chat.</span>
            <span className="bill-go">Try the chat</span>
          </Link>
          <Link className="bill bill-desk" href="/console" transition="desk">
            <span className="bill-top">Desk copy<i aria-hidden="true" /></span>
            <strong>I'm at the desk</strong>
            <span className="bill-what">Show me every conversation, and let me step in.</span>
            <span className="bill-go">Open the console</span>
          </Link>
        </div>
      </nav>

      <div className="lane" role="group" aria-label="Animation">
        <button type="button" className="lane-play" onClick={story.toggle} aria-label={story.playing ? "Pause the animation" : "Play the animation"}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d={story.playing ? "M4 2h3v12H4zM9 2h3v12H9z" : "M4 2l10 6-10 6z"} fill="currentColor" /></svg>
          {!story.playing && <span>Play</span>}
        </button>
        <div className="lane-beats">
          {BEATS.map((b, i) => <button type="button" key={b.label} aria-current={story.beat === i ? "step" : undefined} onClick={() => story.jump(i)}>{b.label}</button>)}
        </div>
        <p className="lane-caption" aria-hidden="true">{BEATS[story.beat]!.caption}</p>
      </div>
    </main>
  );
}
