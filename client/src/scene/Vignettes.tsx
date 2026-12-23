import { C, LINE } from "./ink";

const L = { ...LINE, strokeWidth: 2.5 } as const;

/** One small picture per failure reason, from the same street. */
const PICTURE: Record<string, React.ReactNode> = {
  // a shut door, a bell nobody hears
  CUSTOMER_NOT_REACHABLE: (
    <>
      <path d="M62 14h42v76H62z" fill={C.ink} {...L} /><path d="M69 22h11v26H69zM86 22h11v26H86zM69 55h11v28H69zM86 55h11v28H86z" fill={C.mid} opacity="0.6" />
      <path d="M73 30h20v24l-4-3-3 3-3-3-3 3-3-3-4 3z" fill={C.paper} {...L} strokeWidth="2" /><path d="M77 36h12M77 42h8" stroke={C.coral} strokeWidth="2.500" />
      <path d="M24 38h18v26H24z" fill={C.paper} {...L} /><circle cx="33" cy="51" r="5" fill={C.coral} />
      <path d="M18 34l-7-6M33 29v-9M48 34l6-6" {...L} stroke={C.coral} strokeWidth="3.500" />
    </>
  ),
  // a number plate with the number missing
  ADDRESS_ISSUE: (
    <>
      <path d="M18 26h62v40H18z" fill={C.ink} {...L} /><path d="M23 31h52v30H23z" fill="none" stroke={C.paper} strokeWidth="1.500" />
      <path d="M30 38h14v16H30z" fill="none" stroke={C.yellow} strokeWidth="2.500" strokeDasharray="4 4" />
      <path d="M52 56l6-20" stroke={C.paper} strokeWidth="4" /><path d="M64 38q8 0 6 7l-7 9h9" fill="none" stroke={C.paper} strokeWidth="4" />
      <path d="M92 20a15 15 0 0 1 15 15c0 11-15 29-15 29S77 46 77 35a15 15 0 0 1 15-15z" fill={C.coral} {...L} /><circle cx="92" cy="35" r="5.500" fill={C.paper} />
    </>
  ),
  // a wall calendar, one day ringed
  FUTURE_DELIVERY_REQUESTED: (
    <>
      <path d="M32 18h56v60H32z" fill={C.paper} {...L} /><path d="M32 18h56v16H32z" fill={C.ink} {...L} />
      <path d="M46 12v10M74 12v10" {...L} strokeWidth="4" />
      {[0, 1, 2, 3].flatMap((x) => [0, 1, 2].map((y) => <rect key={`${x}${y}`} x={40 + x * 11} y={42 + y * 11} width="6" height="6" fill={C.haze} />))}
      <circle cx="65" cy="56" r="10" fill="none" stroke={C.coral} strokeWidth="3.500" />
    </>
  ),
  // a hand held up to the parcel
  CUSTOMER_REFUSED: (
    <>
      <path d="M12 38h40v36H12z" fill={C.kraft} {...L} /><path d="M27 38h10v36H27z" fill={C.paper} />
      <path d="M92 90V66" stroke={C.deep} strokeWidth="25" /><path d="M92 90V66" stroke={C.green} strokeWidth="20" />
      {[["M80 46V24", 0], ["M88 44V18", 1], ["M96 44V20", 2], ["M104 48V28", 3]].map(([d]) => <path key={d} d={d as string} stroke={C.deep} strokeWidth="11" strokeLinecap="round" />)}
      <path d="M75 42h34v20q-4 10-17 10T75 60z" fill={C.skinLight} {...L} /><path d="M77 58L67 46" stroke={C.deep} strokeWidth="12" strokeLinecap="round" /><path d="M79 60L67 46" stroke={C.skinLight} strokeWidth="7" strokeLinecap="round" />
      {["M80 46V24", "M88 44V18", "M96 44V20", "M104 48V28"].map((d) => <path key={d} d={d} stroke={C.skinLight} strokeWidth="6" strokeLinecap="round" />)}
    </>
  ),
  // an empty wallet
  COD_NOT_READY: (
    <>
      <path d="M22 34L92 22v18H22z" fill={C.kraftDark} {...L} /><path d="M22 36h76v40q0 4-4 4H26q-4 0-4-4z" fill={C.kraft} {...L} />
      <path d="M28 42h64" stroke={C.deep} strokeWidth="2" strokeDasharray="4 4" /><path d="M78 50h26v14H78q-6-7 0-14z" fill={C.kraftDark} {...L} /><circle cx="86" cy="57" r="3" fill={C.yellow} />
      <path d="M44 24q-8-8 0-14 8 8 14 0 4 8-6 10" fill="none" stroke={C.deep} strokeWidth="2" strokeDasharray="2 5" strokeLinecap="round" />
      <path d="M64 12q8-8 9 1 9-1 3 6-7 4-12-7z" fill={C.paper} {...L} strokeWidth="2" />
    </>
  ),
};

const GROUND: Record<string, string> = { CUSTOMER_NOT_REACHABLE: C.yellow, ADDRESS_ISSUE: C.yellow, FUTURE_DELIVERY_REQUESTED: C.pale, CUSTOMER_REFUSED: C.pale, COD_NOT_READY: C.yellow };

/** The whole picture always shows, standing on the bottom edge; the ground colour fills whatever shape it is given. */
export function ReasonPicture({ reason }: { reason: string }) {
  return <svg className="vignette" style={{ background: GROUND[reason] ?? C.pale }} viewBox="4 6 112 84" preserveAspectRatio="xMidYMax meet" aria-hidden="true">{PICTURE[reason]}</svg>;
}
