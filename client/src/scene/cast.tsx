import { TWO } from "../components/brand";
import { C, dots, Joint, LINE } from "./ink";

/** Everyone in the story. Each figure is drawn around its own feet: x=0 centre, y=0 ground, up is negative. */

export const Parcel = ({ s = 1 }: { s?: number }) => (
  <g transform={`scale(${s})`}>
    <path d="M-24-34h48v34h-48z" fill={C.kraft} {...LINE} strokeWidth="2.500" />
    <path d="M12-34h12v34H12z" fill={C.kraftDark} opacity="0.5" />
    <path d="M-5-34H5v34H-5z" fill={C.paper} opacity="0.85" />
    <path d="M-20-14h12M-20-9h9" stroke={C.deep} strokeWidth="2" />
  </g>
);

/** A folded note: this is cash on delivery, after all. */
const Note = () => <g transform="translate(0 42)"><path d="M-17-8h34v18h-34z" fill="#c9ecd8" {...LINE} strokeWidth="2.500" /><circle cy="1" r="5" fill="none" stroke={C.green} strokeWidth="2.500" /></g>;

/** The mark, as painted on the box. */
const Mark = () => <path d={TWO} transform="translate(-10-15) scale(1.75)" fill={C.ink} />;

/** Rider's head, facing right. Origin at the neck. Open-face helmet, moustache, no visor, so he can look things over. */
const RiderHead = () => (
  <>
    <path d="M-9 8V-8H8V8z" fill={C.skin} />
    <path d="M-14-24H19L20-15 25-9 20-7C20 2 12 7 2 6-10 5-15-6-14-24z" fill={C.skin} {...LINE} strokeWidth="2.500" />
    <path d="M7-4Q15-10 22-4 15 1 7-4z" fill={C.hair} />
    <path d="M10 1.500q4 2 8 0" fill="none" stroke={C.brick} strokeWidth="2" strokeLinecap="round" />
    <ellipse cx="14" cy="-15" rx="2.400" ry="3.200" fill={C.hair} />
    <path d="M9-21q4-3 9-1" fill="none" stroke={C.hair} strokeWidth="2.500" strokeLinecap="round" />
    <path d="M-10 4Q-4 10 6 6" fill="none" stroke={C.deep} strokeWidth="3" strokeLinecap="round" />
    <path d="M-22-14C-28-40-12-52 4-51 20-50 28-38 25-25L2-25C-4-24-6-16-7-8-8 0-12 6-17 3-20 0-21-8-22-14z" fill={C.ink} {...LINE} />
    <path d="M12-26L32-24Q30-31 24-33z" fill={C.deep} {...LINE} strokeWidth="2" />
    <path d="M-16-30C-13-40-6-44 2-45" fill="none" stroke={C.haze} strokeWidth="4" strokeLinecap="round" />
  </>
);

function Wheel({ x }: { x: number }) {
  return (
    <Joint at={[x, -25]} a="wheel">
      <circle r="25" fill={C.hair} />
      <circle r="14" fill={C.haze} stroke={C.deep} strokeWidth="2.500" />
      <path d="M0-14V14M-14 0H14" stroke={C.deep} strokeWidth="3" /><circle r="4" fill={C.deep} />
    </Joint>
  );
}

/** The scooter, facing right, with the insulated box every delivery rider carries. */
export function Scooter() {
  return (
    <g>
      <ellipse cx="0" cy="1" rx="122" ry="8" fill={C.deep} opacity="0.55" />
      <Wheel x={-78} />
      <Wheel x={82} />
      <Joint at={[0, 0]} a="bounce">
        <path d="M-112-26l-14 4M-108-30h20" stroke={C.deep} strokeWidth="6" strokeLinecap="round" />
        <path d="M-8-38h66l6-14 12 4-8 24H-8z" fill={C.deep} />
        <path d="M-106-64C-100-90-64-98-22-94L12-90C18-66 12-46-4-36L-40-34C-46-58-104-62-112-40-116-50-110-58-106-64z" fill={C.paper} {...LINE} />
        <path d="M-96-70C-70-82-30-80 8-72" fill="none" stroke={C.coral} strokeWidth="7" strokeLinecap="round" />
        <path d="M-94-94C-70-110-10-108 14-96L12-88-92-90z" fill={C.deep} />
        <path d="M46-34C58-62 60-94 53-126L68-131C82-98 82-62 68-32z" fill={C.paper} {...LINE} />
        <path d="M62-120C70-96 70-66 62-42" fill="none" stroke={C.coral} strokeWidth="6" strokeLinecap="round" />
        <path d="M52-46C62-68 104-66 112-34 98-48 72-52 58-36z" fill={C.coral} {...LINE} />
        <path d="M60-128L50-146 34-150" fill="none" stroke={C.deep} strokeWidth="7" strokeLinecap="round" />
        <path d="M52-144L46-176" stroke={C.deep} strokeWidth="3" /><ellipse cx="45" cy="-181" rx="10" ry="7" fill={C.haze} {...LINE} strokeWidth="2.500" />
        <path d="M58-146q20-4 22 12l-18 6z" fill={C.paper} {...LINE} /><circle cx="76" cy="-134" r="6" fill={C.yellow} stroke={C.deep} strokeWidth="2.500" />
        <path d="M-114-70h12v12h-12z" fill={C.coral} {...LINE} strokeWidth="2" />
        {/* the box */}
        <path d="M-134-192h82v88h-82z" fill={C.yellow} {...LINE} />
        <path d="M-66-192h14v88h-14z" fill={dots("ochre")} />
        <path d="M-134-192h82v16h-82z" fill={C.ink} {...LINE} />
        <g transform="translate(-112 -157) scale(1.05)"><Mark /></g>
      </Joint>
    </g>
  );
}

/** The rider in the saddle. Drawn over the scooter, same origin. */
export function RiderSeated() {
  return (
    <Joint at={[0, 0]} a="bounce">
      <path d="M-24-104Q14-116 30-104L34-44" fill="none" stroke={C.deep} strokeWidth="25" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M-24-104Q14-116 30-104L34-44" fill="none" stroke="#2b3f8f" strokeWidth="19" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M24-46h24q12 2 13 12H24z" fill={C.hair} {...LINE} strokeWidth="2.500" />
      <path d="M-42-96C-48-130-38-164-18-172L4-170C16-150 10-116 2-98z" fill={C.coral} {...LINE} />
      <path d="M-42-120q24 8 50 0l-1 9q-24 7-49 0z" fill={C.yellow} />
      <Joint at={[-6, -174]} a="nod"><RiderHead /></Joint>
      <path d="M-10-158L10-134" stroke={C.deep} strokeWidth="21" strokeLinecap="round" />
      <path d="M10-134L38-149" stroke={C.deep} strokeWidth="16" strokeLinecap="round" />
      <path d="M10-134L38-149" stroke={C.skin} strokeWidth="11" strokeLinecap="round" />
      <path d="M-10-158L10-134" stroke={C.coral} strokeWidth="16" strokeLinecap="round" />
    </Joint>
  );
}

const Leg = ({ a, x, shade }: { a: string; x: number; shade?: boolean }) => (
  <Joint at={[x, -92]} a={a}>
    <path d="M0 0V80" stroke={C.deep} strokeWidth="24" strokeLinecap="round" />
    <path d="M0 0V80" stroke={shade ? "#22347c" : "#2b3f8f"} strokeWidth="18" strokeLinecap="round" />
    <path d="M-10 80H8q14 2 15 12h-33z" fill={C.hair} {...LINE} strokeWidth="2.500" />
  </Joint>
);

/** The rider on foot, facing right. `r-arm` is the arm that rings, sticks and pays; the other holds the parcel. */
export function RiderStanding() {
  return (
    <g>
      <ellipse cx="2" cy="1" rx="34" ry="6" fill={C.deep} opacity="0.35" />
      <Leg a="r-leg-far" x={8} shade />
      <Leg a="r-leg-near" x={-7} />
      <Joint at={[0, -92]} a="r-body">
        <path d="M-25 2C-30-32-28-62-22-74Q0-86 24-74C30-52 28-20 25 2z" fill={C.coral} {...LINE} />
        <path d="M-28-34Q0-26 28-34l0 10Q0-16-28-24z" fill={C.yellow} />
        <path d="M-20 0h42v8h-42z" fill={C.hair} />
        <path d="M-8-80L4-60 16-78" fill={C.brick} {...LINE} strokeWidth="2.500" />
        <path d="M4-60v22" stroke={C.deep} strokeWidth="2" /><path d="M-2-40h12v15H-2z" fill={C.paper} {...LINE} strokeWidth="2" />
        <Joint at={[2, -80]} a="r-head"><RiderHead /></Joint>
        {/* parcel and the arm under it */}
        <g data-a="r-parcel" ><g transform="translate(46 -20)"><Parcel s={1.1} /></g></g>
        <Joint at={[14, -62]} a="r-far-arm">
          <path d="M0 0L6 36 30 44" fill="none" stroke={C.deep} strokeWidth="18" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M6 36L30 44" stroke={C.skin} strokeWidth="12" strokeLinecap="round" />
          <path d="M0 0L6 34" stroke={C.brick} strokeWidth="13" strokeLinecap="round" />
        </Joint>
        <Joint at={[-14, -62]} a="r-arm">
          <path d="M0 0V34" stroke={C.deep} strokeWidth="21" strokeLinecap="round" />
          <Joint at={[0, 34]} a="r-fore">
            <path d="M0 0V32" stroke={C.deep} strokeWidth="16" strokeLinecap="round" />
            <path d="M0 0V32" stroke={C.skin} strokeWidth="11" strokeLinecap="round" />
            <circle cy="36" r="7" fill={C.skin} stroke={C.deep} strokeWidth="2.500" />
            <g data-a="r-cash"><Note /></g>
          </Joint>
          <path d="M0 0V34" stroke={C.coral} strokeWidth="16" strokeLinecap="round" />
        </Joint>
      </Joint>
    </g>
  );
}

/** Kavya's head, facing left. Origin at the neck. */
const KavyaHead = () => (
  <>
    <path d="M10-30C26-24 24 4 20 24 18 44 22 58 14 70 6 58 8 40 7 22z" fill={C.hair} />
    <path d="M11 62q8 5 5 14-9-2-5-14z" fill={C.coral} />
    <path d="M-7 6V-8H8V6z" fill={C.skinLight} />
    <path d="M15-24C15-38-15-40-16-24L-20-15-16-12C-16-2-8 3 0 2 10 0 15-10 15-24z" fill={C.skinLight} {...LINE} strokeWidth="2.500" />
    <path d="M-15-24C-20-42 2-50 14-40 24-32 20-10 12-4 12-18 6-28-4-31-8-30-12-28-15-24z" fill={C.hair} {...LINE} strokeWidth="2.500" />
    <circle cx="-10" cy="-19" r="2.300" fill={C.hair} />
    <circle cx="-15" cy="-26" r="1.800" fill={C.coral} />
    <path d="M-15-7q4 4 8 1" fill="none" stroke={C.brick} strokeWidth="2.500" strokeLinecap="round" />
    <circle cx="8" cy="-10" r="2.500" fill={C.yellow} />
  </>
);

/** Kavya at the door, facing left. */
export function KavyaStanding() {
  return (
    <g>
      <path d="M-9-40V-6M9-40V-6" stroke={C.deep} strokeWidth="17" strokeLinecap="round" />
      <path d="M-9-40V-8M9-40V-8" stroke={C.paper} strokeWidth="11" strokeLinecap="round" />
      <path d="M-24-4h22v5h-22zM-4-4h22v5H-4z" fill={C.brick} />
      <Joint at={[0, -92]} a="k-body">
        <path d="M-18-52Q0-62 18-52C22-30 18-14 20 0L30 54Q0 62-28 54L-18 0C-18-16-22-30-18-52z" fill={C.green} {...LINE} />
        <path d="M-27 46Q0 54 29 46M-6-54L-2-34 6-54" fill="none" stroke={C.yellow} strokeWidth="3.500" />
        <path d="M-16 14l4 4-4 4-4-4zM4 20l4 4-4 4-4-4zM14 4l3 3-3 3-3-3zM-6 0l3 3-3 3-3-3z" fill={C.yellow} />
        <Joint at={[0, -56]} a="k-head"><KavyaHead /></Joint>
        <path d="M14-56C-4-40-14-20-20 6-22 24-16 36-20 48L-10 46C-8 26-10 10-4-8 2-24 12-38 20-48z" fill={C.yellow} {...LINE} strokeWidth="2.500" />
        <g data-a="k-parcel"><g transform="translate(-44 2)"><Parcel s={1.1} /></g></g>
        <Joint at={[12, -46]} a="k-arm">
          <path d="M0 0L-4 30" stroke={C.deep} strokeWidth="18" strokeLinecap="round" />
          <Joint at={[-4, 30]} a="k-fore">
            <path d="M0 0V28" stroke={C.deep} strokeWidth="14" strokeLinecap="round" />
            <path d="M0 0V28" stroke={C.skinLight} strokeWidth="9" strokeLinecap="round" />
            <circle cy="31" r="6" fill={C.skinLight} stroke={C.deep} strokeWidth="2.500" />
            <g data-a="k-cash"><Note /></g>
          </Joint>
          <path d="M0 0L-4 30" stroke={C.green} strokeWidth="13" strokeLinecap="round" />
        </Joint>
      </Joint>
    </g>
  );
}

/** Kavya on the balcony, reading her phone. */
export function KavyaWithPhone() {
  return (
    <g>
      <path d="M-19-112Q0-122 20-112C26-80 24-40 28 0H-26C-22-40-24-80-19-112z" fill={C.green} {...LINE} />
      <Joint at={[-2, -116]} r={-6} a="k2-head"><KavyaHead /></Joint>
      <path d="M16-114C-2-92-12-60-12 0H2C2-46 8-80 22-102z" fill={C.yellow} {...LINE} strokeWidth="2.500" />
      <path d="M14-104L18-68-26-76" fill="none" stroke={C.deep} strokeWidth="18" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M18-68L-26-76" stroke={C.skinLight} strokeWidth="12" strokeLinecap="round" />
      <path d="M14-104L18-70" stroke={C.green} strokeWidth="13" strokeLinecap="round" />
      <g transform="translate(-34 -84) rotate(-14)">
        <path d="M-7-17H8v32H-7z" fill={C.hair} {...LINE} strokeWidth="2" /><path d="M6-14v26" stroke={C.paper} strokeWidth="3" />
      </g>
      <circle cx="-30" cy="-76" r="6.500" fill={C.skinLight} stroke={C.deep} strokeWidth="2.500" />
      <Joint at={[-34, -86]} a="k2-thumb"><path d="M4 8l4-8" stroke={C.skinLight} strokeWidth="5" strokeLinecap="round" /></Joint>
    </g>
  );
}

/** Whoever has the desk today, facing left: headset, laptop, a glass of cutting chai. Sits behind y=0. */
export function DeskPerson() {
  return (
    <g>
      <path d="M-26 2C-32-46-28-82-14-92Q8-102 28-90C44-76 46-36 44 2z" fill={C.mid} {...LINE} />
      <path d="M-10-92L4-74 18-94" fill={C.paper} {...LINE} strokeWidth="2.500" />
      <Joint at={[2, -94]} a="d-head">
        <path d="M-7 8V-8H9V8z" fill={C.skin} />
        <path d="M15-24C15-38-15-40-16-24L-21-15-16-12C-16-2-8 3 0 2 10 0 15-10 15-24z" fill={C.skin} {...LINE} strokeWidth="2.500" />
        <path d="M-16-22C-24-42-4-52 10-44 24-38 23-18 16-9 14-14 13-22 8-27-2-31-10-27-16-22z" fill={C.hair} {...LINE} strokeWidth="2.500" />
        <circle cx="-10" cy="-18" r="5.500" fill={C.paper} stroke={C.deep} strokeWidth="2.200" /><circle cx="-11" cy="-18" r="1.900" fill={C.hair} /><path d="M-4-18H9" stroke={C.deep} strokeWidth="2.200" />
        <path d="M-15-6q4 4 9 1" fill="none" stroke={C.brick} strokeWidth="2.500" strokeLinecap="round" />
        <path d="M11-12C24-24 22-46 0-49" fill="none" stroke={C.coral} strokeWidth="5" strokeLinecap="round" />
        <path d="M11-8Q6 6-12 3" fill="none" stroke={C.deep} strokeWidth="2.500" strokeLinecap="round" /><circle cx="-13" cy="3" r="3" fill={C.deep} />
        <ellipse cx="11" cy="-14" rx="6" ry="8" fill={C.coral} {...LINE} strokeWidth="2.500" />
      </Joint>
      <path d="M20-72L16-22-26-14" fill="none" stroke={C.deep} strokeWidth="20" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M16-22L-26-14" stroke={C.skin} strokeWidth="12" strokeLinecap="round" />
      <path d="M20-72L16-24" stroke={C.mid} strokeWidth="14" strokeLinecap="round" />
      <path d="M-78-54h8l12 48h-8z" fill={C.haze} {...LINE} strokeWidth="2.500" /><path d="M-66-8h52v8h-52z" fill={C.haze} {...LINE} strokeWidth="2.500" />
      <g transform="translate(-14 0)"><path d="M64-30h20l-3 30H67z" fill={C.kraftDark} {...LINE} strokeWidth="2.500" /><path d="M64-30h20l-.8 7H64.800z" fill={C.paper} /><path d="M70-38q-4-6 0-11t0-11" fill="none" stroke={C.haze} strokeWidth="2.500" strokeLinecap="round" /></g>
      <path d="M-120 0h260v16h-260z" fill={C.kraft} {...LINE} /><path d="M-120 16h260v70h-260z" fill={C.haze} {...LINE} />
    </g>
  );
}

/** The street dog who lives outside 14/2. `still` is fast asleep, whatever else is going on. */
export function Dog({ still = false }: { still?: boolean }) {
  return (
    <g>
      <ellipse cx="0" cy="1" rx="56" ry="6" fill={C.deep} opacity="0.35" />
      <Joint at={[44, -14]} a={still ? undefined : "tail"}><path d="M0 0C18-2 26-16 14-26" fill="none" stroke={C.deep} strokeWidth="14" strokeLinecap="round" /><path d="M0 0C18-2 26-16 14-26" fill="none" stroke={C.kraft} strokeWidth="8.500" strokeLinecap="round" /></Joint>
      <path d="M-34 0C-40-22-16-36 12-34 40-34 54-18 50 0z" fill={C.kraft} {...LINE} />
      <path d="M12-34C40-34 54-18 50 0H30C32-14 26-26 12-34z" fill={C.kraftDark} opacity="0.45" />
      <path d="M-20 0h-26q-8-1-8-7t8-6h22z" fill={C.paper} {...LINE} strokeWidth="2.500" />
      <Joint at={[-28, -20]} r={still ? -24 : 0} a={still ? undefined : "dog-head"}>
        <path d="M10 10C-2 18-20 16-30 12-40 10-40 2-32 0-26-12-14-18-2-16 8-14 14 0 10 10z" fill={C.kraft} {...LINE} />
        <path d="M-30 12C-40 10-40 2-32 0-24 0-20 6-20 14z" fill={C.paper} />
        <circle cx="-37" cy="4" r="3.500" fill={C.hair} />
        <path d="M-2-16C-2-28 6-32 12-30 14-20 10-10 2-6z" fill={C.kraftDark} {...LINE} strokeWidth="2.500" />
        <g data-a={still ? undefined : "dog-shut"}><path d="M-22-2q4 3 8 0" fill="none" stroke={C.hair} strokeWidth="2.500" strokeLinecap="round" /></g>
        <g data-a={still ? undefined : "dog-open"} visibility={still ? "hidden" : undefined}><circle cx="-18" cy="-3" r="2.600" fill={C.hair} /></g>
      </Joint>
    </g>
  );
}

/** An auto going the other way: it wipes the afternoon into the evening. */
export function Auto() {
  return (
    <g>
      <ellipse cx="0" cy="2" rx="130" ry="9" fill={C.deep} opacity="0.6" />
      <path d="M-100-34C-108-60-96-84-84-92L-60-154Q-54-166-40-166H70Q104-162 110-124L116-30H-100z" fill={C.green} {...LINE} strokeWidth="4" />
      <path d="M-66-138L-54-160Q-50-168-38-168H70Q100-166 108-130L-4-134z" fill={C.yellow} {...LINE} strokeWidth="4" />
      <path d="M-80-92L-62-136-24-134V-92z" fill={C.pale} {...LINE} />
      <path d="M-10-132H50V-40H-10z" fill={C.deep} />
      <path d="M62-128H98L104-86H62z" fill={C.deep} />
      {/* driver */}
      <path d="M-4-42C-6-76 6-92 20-92S42-72 42-42z" fill={C.paper} /><circle cx="16" cy="-104" r="13" fill={C.skin} /><path d="M4-108C6-124 30-122 30-102L24-112z" fill={C.hair} />
      <path d="M-100-62H112" stroke={C.yellow} strokeWidth="6" />
      <circle cx="-92" cy="-66" r="9" fill="#fff6c2" {...LINE} />
      <Joint at={[-74, -22]} a="auto-wheel"><circle r="22" fill={C.hair} /><circle r="10" fill={C.haze} /><path d="M0-10V10M-10 0H10" stroke={C.deep} strokeWidth="3" /></Joint>
      <Joint at={[76, -22]} a="auto-wheel"><circle r="22" fill={C.hair} /><circle r="10" fill={C.haze} /><path d="M0-10V10M-10 0H10" stroke={C.deep} strokeWidth="3" /></Joint>
    </g>
  );
}

export function Crow() {
  return (
    <g fill={C.hair}>
      <path d="M-14 2C-8-8 6-10 12-6L20-4 12-1C8 6-4 8-14 2l-14 5z" />
      <path d="M-2 5v7M3 5v7" stroke={C.hair} strokeWidth="2" />
    </g>
  );
}
