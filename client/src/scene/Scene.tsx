import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Auto, Crow, Dog, KavyaStanding, KavyaWithPhone, RiderSeated, RiderStanding, Scooter } from "./cast";
import { C, Joint, LINE, Prop, Screens } from "./ink";
import { Balcony, Glow, House, HouseDusk, LampPost, Skyline, Toran, Wall, WindowGrilles } from "./Set";
import { AUTO_BOX, BEATS, CROW_BOX, direct, isNight, KAVYA_BOX, LENGTH, RIDER_BOX, SCOOTER_BOX, STILL, type Box } from "./story";
import type { Timeline } from "../lib/timeline";

const stillOnly = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function Actor({ name, box, z, children }: { name: string; box: Box; z: number; children: ReactNode }) {
  const [x, y, w, h] = box;
  return (
    <svg
      data-a={name} className="prop actor" viewBox={`${x} ${y} ${w} ${h}`} aria-hidden="true" focusable="false"
      style={{ left: `calc(var(--u) * ${x})`, top: `calc(var(--u) * ${y})`, width: `calc(var(--u) * ${w})`, height: `calc(var(--u) * ${h})`, zIndex: z, transformOrigin: `${(-100 * x) / w}% ${(-100 * y) / h}%` }}
    >
      {children}
    </svg>
  );
}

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

/** Full-bleed skies. Flat bands, like a print, never a blend. */
export const Sky = () => (
  <div className="skies" aria-hidden="true">
    <div className="sky sky-afternoon" />
    <div className="sky sky-morning" data-a="sky-morning" />
    <div className="sky sky-dusk" data-a="sky-dusk" />
    <div className="sky sky-night" data-a="sky-night" />
  </div>
);

export function Scene() {
  return (
    <div className="world" role="img" aria-label="A street in the evening. A delivery rider rings the bell of a yellow house and nobody answers. That night a woman on the balcony settles a new time in a chat. In the morning the rider comes back, the door opens and she takes her parcel.">
      <Screens />
      <Prop box={[850, 200, 200, 200]} z={1} name="sun">
        <circle cx="950" cy="300" r="78" fill={C.yellow} /><circle cx="950" cy="300" r="78" fill="url(#ht-ochre-lo)" />
      </Prop>
      <Prop box={[960, 60, 120, 120]} z={16} name="moon">
        <path d="M1040 70a46 46 0 1 0 30 76 50 50 0 0 1-30-76z" fill="#fff3b0" />
      </Prop>
      <Skyline />
      <Wall />
      <House />
      <Prop box={[1090, 140, 300, 130]} z={4}>
        <Joint at={[1140, 159]} a="wash"><path d="M0 0H70V78Q52 70 36 80 18 88 0 76z" fill={C.coral} {...LINE} strokeWidth="2.500" /><path d="M0 62Q18 74 36 66 52 56 70 64" fill="none" stroke={C.yellow} strokeWidth="6" /></Joint>
        <Joint at={[1228, 164]} a="wash"><path d="M0 0H12Q22 8 32 0H44L58 18 46 28 44 22V58H0V22L-2 28-14 18z" fill={C.paper} {...LINE} strokeWidth="2.500" /></Joint>
        <Joint at={[1304, 162]} a="wash"><path d="M0 0H46V44H0z" fill={C.mid} {...LINE} strokeWidth="2.500" /><path d="M8 0v44M38 0v44" stroke={C.paper} strokeWidth="4" /></Joint>
      </Prop>
      <WindowGrilles />
      <LampPost />

      <Actor name="kavya" box={KAVYA_BOX} z={7}><KavyaStanding /></Actor>
      <Prop box={[1186, 538, 104, 194]} z={8}>
        <Joint at={[1188, 540]} a="door">
          <path d="M0 0H100V190H0z" fill={C.ink} {...LINE} />
          <path d="M14 14H44V78H14zM56 14H86V78H56zM14 94H44V174H14zM56 94H86V174H56z" fill={C.mid} opacity="0.55" stroke={C.deep} strokeWidth="2.500" />
          <circle cx="90" cy="92" r="4.500" fill={C.yellow} stroke={C.deep} strokeWidth="2" />
          <g transform="translate(50 34)"><g data-a="slip"><path d="M-17 0H17V46l-6-4-5 4-6-4-6 4-5-4-6 4z" fill={C.paper} {...LINE} strokeWidth="2" /><path d="M-11 10H11M-11 17H4M-11 24H8" stroke={C.coral} strokeWidth="2.500" /></g></g>
        </Joint>
      </Prop>
      <Toran />
      <Prop box={[1180, 744, 120, 24]} z={9} name="kolam">
        <g fill="none" stroke={C.paper} strokeWidth="2.500"><ellipse cx="1240" cy="755" rx="50" ry="9" /><path d="M1190 755q25-16 50 0t50 0M1190 755q25 16 50 0t50 0M1240 746v18M1215 748l50 14M1265 748l-50 14" /></g>
      </Prop>
      <Prop box={[1360, 680, 140, 74]} z={9}><g transform="translate(1428 746)"><Dog /></g></Prop>
      <Actor name="rider" box={RIDER_BOX} z={10}><RiderStanding /></Actor>
      <Prop box={[1080, 500, 140, 70]} z={11}>
        <g transform="translate(1148 541) rotate(-7)"><g data-a="tring"><text className="tring" textAnchor="middle">ट्रिंग!</text></g></g>
      </Prop>

      {/* night: one flat tint, then everything that is lit is printed over it */}
      <div className="tint" data-a="tint" />
      <HouseDusk />
      <Prop box={[700, 220, 520, 560]} z={16} name="lamp">
        <path d="M950 246H986L1160 768H770z" fill="url(#ht-lamp)" /><ellipse cx="968" cy="242" rx="22" ry="9" fill="#fff6c2" />
      </Prop>
      <Glow />
      <Prop box={[1160, 330, 120, 164]} z={17} name="kavya-up"><g transform="translate(1226 492) scale(0.86)"><KavyaWithPhone /></g></Prop>
      <div className="over"><Balcony /></div>

      <div className="talk" aria-hidden="true">
        <p data-a="b1" className="talk-in">Kavya, your parcel came today but nobody was home. When should it come back?</p>
        <p data-a="b2" className="talk-out">Kal subah aa jao</p>
        <p data-a="b3" className="talk-in">Booked for tomorrow morning.</p>
      </div>
      <div className="stamp-at" aria-hidden="true">
        <p data-a="stamp-missed" className="big-stamp" data-tone="missed"><b>Not delivered</b><span>Attempt 1, nobody home</span></p>
        <p data-a="stamp-delivered" className="big-stamp" data-tone="delivered"><b>Delivered</b><span>Attempt 2</span></p>
      </div>

      <Actor name="crow-1" box={CROW_BOX} z={2}><Crow /><Joint at={[-2, 0]} a="wing"><path d="M-6 0Q-10-18-20-20 2-22 8 0z" fill={C.hair} /></Joint></Actor>
      <Actor name="crow-2" box={CROW_BOX} z={2}><Crow /><Joint at={[-2, 0]} a="wing"><path d="M-6 0Q-10-18-20-20 2-22 8 0z" fill={C.hair} /></Joint></Actor>
      <Prop box={[790, 770, 130, 80]} z={22}><Joint at={[880, 826]} a="puff"><circle cx="-10" cy="-8" r="13" fill={C.pale} /><circle cx="-32" cy="-4" r="9" fill={C.pale} /><circle cx="-24" cy="-20" r="7" fill={C.pale} /></Joint></Prop>
      <Actor name="scooter" box={SCOOTER_BOX} z={22}><Scooter /><g data-a="seated"><RiderSeated /></g></Actor>
      <Actor name="auto" box={AUTO_BOX} z={23}><Auto /></Actor>
    </div>
  );
}

export { BEATS, LENGTH };
