import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Timeline } from "../lib/timeline";
import { Auto, Crow, RiderSeated, Scooter } from "./cast";
import { C, Joint, Prop, Screens } from "./ink";
import { AUTO_BOX, BEATS, CROW_BOX, direct, isNight, SCOOTER_BOX, STILL } from "./story";
import { Actor, Street } from "./Street";

const stillOnly = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export interface Playback { beat: number; night: boolean; playing: boolean; toggle: () => void; jump: (beat: number) => void }

/** Runs the story inside `root` and reports where it is. Holds still when the tab is hidden or motion is unwelcome. */
export function usePlayback(root: React.RefObject<HTMLElement | null>): Playback {
  const tl = useRef<Timeline | null>(null);
  const [time, setTime] = useState({ beat: 0, night: false });
  const [playing, setPlaying] = useState(() => !stillOnly());

  const read = () => {
    const t = tl.current?.time ?? 0;
    const beat = Math.max(0, BEATS.findIndex((b) => t >= b.from && t < b.to));
    const night = isNight(t);
    setTime((p) => (p.beat === beat && p.night === night ? p : { beat, night }));
  };

  useLayoutEffect(() => {
    if (!root.current) return;
    const it = direct(root.current);
    tl.current = it;
    it.seek(stillOnly() ? STILL : 0);
    read();
    return () => it.destroy();
  }, [root]);

  useEffect(() => {
    const sync = () => (playing && !document.hidden ? tl.current?.play() : tl.current?.pause());
    sync();
    const every = setInterval(read, 200);
    document.addEventListener("visibilitychange", sync);
    return () => { clearInterval(every); document.removeEventListener("visibilitychange", sync); };
  }, [playing]);

  return {
    ...time, playing,
    toggle: () => setPlaying((p) => !p),
    jump: (i) => {
      const b = BEATS[i]!;
      tl.current?.seek(playing ? b.from : b.still);
      if (playing) tl.current?.play();
      read();
    },
  };
}

const Wing = () => <Joint at={[-2, 0]} a="wing"><path d="M-6 0Q-10-18-20-20 2-22 8 0z" fill={C.hair} /></Joint>;

export function Scene() {
  return (
    <div className="world" role="img" aria-label="A street in the evening. A delivery rider rings the bell of a yellow house and nobody answers. That night a woman on the balcony settles a new time in a chat. In the morning the rider comes back, the door opens and she takes her parcel.">
      <Screens />
      <Street />
      <Prop box={[1080, 500, 140, 70]} z={11}>
        <g transform="translate(1148 541) rotate(-7)"><g data-a="tring"><text className="tring" textAnchor="middle">ट्रिंग!</text></g></g>
      </Prop>

      <div className="talk" aria-hidden="true">
        <p data-a="b1" className="talk-in">Kavya, your parcel came today but nobody was home. When should it come back?</p>
        <p data-a="b2" className="talk-out">Kal subah aa jao</p>
        <p data-a="b3" className="talk-in">Booked for tomorrow morning.</p>
      </div>
      <div className="stamp-at" aria-hidden="true">
        <p data-a="stamp-missed" className="big-stamp" data-tone="missed"><b>Not delivered</b><span>Attempt 1, nobody home</span></p>
        <p data-a="stamp-delivered" className="big-stamp" data-tone="delivered"><b>Delivered</b><span>Attempt 2</span></p>
      </div>

      <Actor name="crow-1" box={CROW_BOX} z={2}><Crow /><Wing /></Actor>
      <Actor name="crow-2" box={CROW_BOX} z={2}><Crow /><Wing /></Actor>
      <Prop box={[790, 770, 130, 80]} z={22}><Joint at={[880, 826]} a="puff"><circle cx="-10" cy="-8" r="13" fill={C.pale} /><circle cx="-32" cy="-4" r="9" fill={C.pale} /><circle cx="-24" cy="-20" r="7" fill={C.pale} /></Joint></Prop>
      <Actor name="scooter" box={SCOOTER_BOX} z={22}><Scooter /><g data-a="seated"><RiderSeated /></g></Actor>
      <Actor name="auto" box={AUTO_BOX} z={23}><Auto /></Actor>
    </div>
  );
}

export { BEATS };
