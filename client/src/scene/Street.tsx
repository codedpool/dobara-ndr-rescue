import type { ReactNode } from "react";
import { Dog, KavyaStanding, KavyaWithPhone, RiderStanding } from "./cast";
import { C, dots, Joint, LINE, nightInks, Prop } from "./ink";
import { Balcony, Glow, House, Lamplight, Skyline, Toran, Wall, WindowGrilles } from "./Set";
import { KAVYA_BOX, RIDER_BOX, type Box } from "./story";

/** A figure that can be anywhere: its box is drawn around its feet at 0,0 and moved with a transform. */
export function Actor({ name, box, z, children }: { name: string; box: Box; z: number; children: ReactNode }) {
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

/**
 * 14/2 and the wall beside it, with everything that belongs there and nobody in the picture. The night printing is
 * `still`: washing, door and dog have no names for the choreography to find, so it is never redrawn, only faded.
 */
function Place({ sign = true, still = false }: { sign?: boolean; still?: boolean }) {
  const wash = still ? undefined : "wash";
  return (
    <>
      <Skyline />
      <Wall sign={sign} />
      <House />
      <Prop box={[1090, 140, 300, 130]} z={4}>
        <Joint at={[1140, 159]} a={wash}><path d="M0 0H70V78Q52 70 36 80 18 88 0 76z" fill={C.coral} {...LINE} strokeWidth="2.500" /><path d="M0 62Q18 74 36 66 52 56 70 64" fill="none" stroke={C.yellow} strokeWidth="6" /></Joint>
        <Joint at={[1228, 164]} a={wash}><path d="M0 0H12Q22 8 32 0H44L58 18 46 28 44 22V58H0V22L-2 28-14 18z" fill={C.paper} {...LINE} strokeWidth="2.500" /></Joint>
        <Joint at={[1304, 162]} a={wash}><path d="M0 0H46V44H0z" fill={C.mid} {...LINE} strokeWidth="2.500" /><path d="M8 0v44M38 0v44" stroke={C.paper} strokeWidth="4" /></Joint>
      </Prop>
      <WindowGrilles />
      <Prop box={[1186, 538, 104, 194]} z={8}>
        <Joint at={[1188, 540]} a={still ? undefined : "door"}>
          <path d="M0 0H100V190H0z" fill={C.ink} {...LINE} />
          <path d="M14 14H44V78H14zM56 14H86V78H56zM14 94H44V174H14zM56 94H86V174H56z" fill={C.mid} opacity="0.55" stroke={C.deep} strokeWidth="2.500" />
          <circle cx="90" cy="92" r="4.500" fill={C.yellow} stroke={C.deep} strokeWidth="2" />
          <g transform="translate(50 34)"><g data-a="slip"><path d="M-17 0H17V46l-6-4-5 4-6-4-6 4-5-4-6 4z" fill={C.paper} {...LINE} strokeWidth="2" /><path d="M-11 10H11M-11 17H4M-11 24H8" stroke={C.coral} strokeWidth="2.500" /></g></g>
        </Joint>
      </Prop>
      <Toran />
      <Prop box={[1360, 680, 140, 74]} z={9}><g transform="translate(1428 746)"><Dog still={still} /></g></Prop>
    </>
  );
}

/**
 * The street with the people who live and work on it. By day it is printed in day inks; the night printing lies over it
 * and fades in, and whatever is lit goes on top of that. Who is where is decided by the choreography (story.ts) on the
 * landing page and by `data-scene` everywhere else (styles/street.css).
 */
export function Street({ sign }: { sign?: boolean }) {
  return (
    <>
      <Prop box={[770, 220, 220, 220]} z={1} name="sun">
        <circle cx="880" cy="330" r="96" fill={C.yellow} /><circle cx="880" cy="330" r="96" fill={dots("ochre-lo")} />
      </Prop>
      <Prop box={[960, 40, 120, 120]} z={16} name="moon">
        <path d="M1040 50a46 46 0 1 0 30 76 50 50 0 0 1-30-76z" fill="#fff3b0" />
      </Prop>
      <Place sign={sign} />
      <Actor name="kavya" box={KAVYA_BOX} z={7}><KavyaStanding /></Actor>
      <Prop box={[1180, 744, 120, 24]} z={9} name="kolam">
        <g fill="none" stroke={C.paper} strokeWidth="2.500"><ellipse cx="1240" cy="755" rx="50" ry="9" /><path d="M1190 755q25-16 50 0t50 0M1190 755q25 16 50 0t50 0M1240 746v18M1215 748l50 14M1265 748l-50 14" /></g>
      </Prop>
      <Actor name="rider" box={RIDER_BOX} z={10}><RiderStanding /></Actor>

      <div className="plate" data-a="night" style={nightInks}><Place sign={sign} still /></div>
      <Glow />
      <Lamplight />
      <Prop box={[1160, 330, 120, 164]} z={17} name="kavya-up"><g transform="translate(1226 492) scale(0.86)"><KavyaWithPhone /></g></Prop>
      <div className="over"><Balcony /></div>
    </>
  );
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
