import { TWO } from "../components/brand";
import { C, dots, Joint, LINE } from "./ink";

/**
 * The two people on the posters, head on and looking at you, each in the same doorway: one stands inside it, the
 * other works on the far side of it. Drawn in a 147 by 200 box and cut off by the poster's bottom edge.
 */

const DOOR = "M31 204V74a54 54 0 0 1 108 0V204z";
const INSIDE = "M40 204V76a45 45 0 0 1 90 0V204z";
const fine = { ...LINE, strokeWidth: 2.4 } as const;

/** Marigolds over a door, hung along a curve. */
const Toran = () => (
  <g>
    <path d="M34 60C44 14 126 14 136 60" fill="none" stroke={C.green} strokeWidth="2.4" />
    {[[34, 62], [38.500, 50], [46.500, 40], [57.500, 32], [70.500, 27.500], [85, 26], [99.500, 27.500], [112.500, 32], [123.500, 40], [131.500, 50], [136, 62]].map(([x, y], i) => (
      <circle key={x} cx={x} cy={y} r="5" fill={i % 2 ? C.marigold : C.coral} stroke={C.deep} strokeWidth="1.800" />
    ))}
  </g>
);

export function CustomerPoster() {
  return (
    <svg viewBox="0 0 147 200">
      <path d={DOOR} fill={C.paper} {...LINE} />
      <path d={INSIDE} fill="#ffe9a8" /><path d={INSIDE} fill={dots("ochre-lo")} opacity="0.55" />
      <Toran />

      {/* hair behind, body, plait */}
      <path d="M58 90C52 58 66 45 85 45s33 13 27 45c-1 12 2 20 5 27-10 9-20 8-32 5-10 4-20 3-28-5 3-9 2-17 1-27z" fill={C.hair} {...LINE} />
      <path d="M76 112h19v30H76z" fill={C.skin} />
      <path d="M36 204c1-42 8-63 38-72l11 14 12-14c30 9 38 32 39 72z" fill={C.green} {...LINE} />
      <path d="M73 130c1 14 6 24 12 30 7-6 12-16 13-30-4 4-7 5-12 5s-9-1-13-5z" fill={C.skinLight} />
      <path d="M73 131c1 14 6 24 12 30 7-6 12-16 13-30" fill="none" stroke={C.deep} strokeWidth="7.500" strokeLinejoin="round" /><path d="M73 131c1 14 6 24 12 30 7-6 12-16 13-30" fill="none" stroke={C.yellow} strokeWidth="3.600" strokeLinejoin="round" />
      {[172, 183, 194].map((y) => <circle key={y} cx="85" cy={y} r="2.200" fill={C.yellow} />)}
      {[[60, 160], [66, 182], [106, 168], [102, 190]].map(([x, y]) => <path key={y} d={`M${x} ${y! - 4}l3 4-3 4-3-4z`} fill={C.leaf} />)}
      <path d="M106 116c10 4 15 14 14 26s-5 18-3 30l-9 3c-5-12-1-22 0-32s-6-14-10-18z" fill={C.hair} {...fine} />
      <path d="M103 128q8 1 15-3M107 141q7 2 13-1M106 154q6 2 12 0" fill="none" stroke={C.mid} strokeWidth="1.800" strokeLinecap="round" />
      <path d="M107 170l11-3 1 6-10 3z" fill={C.coral} {...fine} strokeWidth="2" /><path d="M110 176l8-2 2 13-6-3-5 5z" fill={C.hair} {...fine} strokeWidth="2" />

      <Joint at={[85, 116]} a="p-head">
        <g transform="translate(-85 -116)">
          <path d="M61 82c0 23 11 39 24 39s24-16 24-39c0-19-9-29-24-29s-24 10-24 29z" fill={C.skinLight} {...LINE} />
          <path d="M66 102c5 12 12 18 19 18s14-6 19-18c-4 7-11 10-19 10s-15-3-19-10z" fill={C.skin} opacity="0.45" />
          <path d="M85 50C69 49 57 62 59 90c7-6 21-17 26-34 5 17 19 28 27 34 2-28-11-41-27-40z" fill={C.hair} {...fine} />
          <path d="M85 50v9" stroke={C.mid} strokeWidth="1.600" strokeLinecap="round" />
          <circle cx="85" cy="73" r="2.600" fill={C.coral} />
          <path d="M67.500 85.500q6-6 11.500-.5M103 85.500q-6-6-11.500-.5" fill="none" stroke={C.hair} strokeWidth="2" strokeLinecap="round" />
          <path d="M69 80q5-4 10-1M92 78q5-4 10 0" fill="none" stroke={C.hair} strokeWidth="2.600" strokeLinecap="round" />
          <ellipse cx="74.500" cy="88" rx="3" ry="3.800" fill={C.hair} /><ellipse cx="96" cy="88" rx="3" ry="3.800" fill={C.hair} />
          <circle cx="75.600" cy="86.600" r="1.100" fill={C.paper} /><circle cx="97.100" cy="86.600" r="1.100" fill={C.paper} />
          <path d="M86 90q3 7-2 8" fill="none" stroke={C.skin} strokeWidth="2.400" strokeLinecap="round" />
          <path d="M76 104q9 9 18-1c-3 1-6 1.500-9 1.500S79 105 76 104z" fill={C.paper} stroke={C.brick} strokeWidth="2.400" strokeLinejoin="round" />
          <circle cx="70" cy="98" r="4" fill={C.coral} opacity="0.3" /><circle cx="100.500" cy="98" r="4" fill={C.coral} opacity="0.3" />
          {[58.500, 111.500].map((x) => <g key={x}><path d={`M${x} 98v3`} {...fine} strokeWidth="2" /><path d={`M${x - 5} 108a5 6 0 0 1 10 0z`} fill={C.yellow} {...fine} strokeWidth="2" /></g>)}
        </g>
      </Joint>

      {/* the phone, held up for you to see */}
      <Joint at={[32, 196]} a="p-hand">
        <g transform="translate(-32 -196)">
          <path d="M54 204C50 188 45 176 43 160H17c0 16-3 30-2 44z" fill={C.green} {...LINE} />
          <path d="M15 158h30l1 10H14z" fill={C.yellow} {...fine} />
          <path d="M19 158c-3-10-8-14-9-26h38c1 12-1 18-5 26z" fill={C.skinLight} {...LINE} />
          <g transform="rotate(-7 28 112)">
            <rect x="9" y="76" width="38" height="66" rx="7" fill={C.hair} {...LINE} />
            <rect x="13" y="82" width="30" height="53" rx="3" fill={C.paper} />
            <path d="M16 87h16a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H16z" fill={C.haze} /><path d="M40 102H26a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h14z" fill={C.yellow} /><path d="M16 117h13a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H16z" fill={C.haze} />
            <path d="M19 91h11M19 94.500h7M28 106h9M28 109.500h6M19 121h8" stroke={C.deep} strokeWidth="1.500" strokeLinecap="round" />
          </g>
          {[100, 110, 120, 130].map((y, i) => <rect key={y} x={3 + i * 1.200} y={y} width="13" height="9" rx="4.500" fill={C.skinLight} {...fine} />)}
          <path d="M46 142c5-8 6-16 4-24-1-5-8-5-8 1 0 6-1 10-4 14z" fill={C.skinLight} {...fine} />
        </g>
      </Joint>
    </svg>
  );
}

export function DeskPoster() {
  return (
    <svg viewBox="0 0 147 200">
      <path d={DOOR} fill={C.paper} {...LINE} />
      <path d={INSIDE} fill={C.haze} />
      {/* pigeonholes of parcels behind */}
      <g stroke={C.mid} strokeWidth="2.400" fill="none"><path d="M40 92h90M42 62h86M40 122h90M60 36v88M108 36v88" /></g>
      <path d="M43 79h11v13H43zM114 78h12v14h-12zM114 107h14v15h-14zM42 109h13v13H42zM114 50h10v12h-10z" fill={C.kraft} stroke={C.deep} strokeWidth="1.800" />

      <path d="M74 110h20v22H74z" fill="#8a4f30" />
      <path d="M30 204c0-44 9-64 40-74h28c30 9 40 30 41 74z" fill={C.ink} {...LINE} />
      <path d="M71 127l13 18 14-18 7 6-13 22-8-10-9 10-12-22z" fill={C.paper} {...fine} />

      <Joint at={[84, 116]} a="p-head">
        <g transform="translate(-84 -116)">
          <path d="M57 86a5 7 0 0 0 4 13M111 86a5 7 0 0 1-4 13" fill={C.skin} {...fine} />
          <path d="M59 80c0 25 11 41 25 41s25-16 25-41c0-18-10-27-25-27s-25 9-25 27z" fill={C.skin} {...LINE} />
          <path d="M59 86c0 22 11 35 25 35s25-13 25-35c-2 9-5 13-10 14-5-5-25-5-30 0-5-1-8-5-10-14z" fill={C.hair} />
          <path d="M71 98q6-6 13-2 7-4 13 2-6 4-13 1-7 3-13-1z" fill={C.hair} />
          <path d="M77 105q7 6 14 0z" fill={C.paper} stroke={C.paper} strokeWidth="1.500" strokeLinejoin="round" />
          <path d="M57 82C52 54 66 42 85 42c20 0 31 13 26 40-4-4-6-10-7-16-13 3-28 0-36-7-5 6-9 13-11 23z" fill={C.hair} {...fine} />
          <path d="M66 77q6-4 11-1M91 76q6-3 11 1" fill="none" stroke={C.hair} strokeWidth="2.800" strokeLinecap="round" />
          {[73.500, 95].map((x) => (
            <g key={x}>
              <circle cx={x} cy="86" r="8.500" fill={C.paper} fillOpacity="0.32" stroke={C.deep} strokeWidth="2.400" />
              <ellipse cx={x} cy="86.500" rx="2.800" ry="3.500" fill={C.hair} /><circle cx={x + 1} cy="85" r="1.100" fill={C.paper} />
            </g>
          ))}
          <path d="M85 89q3 6-2 6.500" fill="none" stroke="#7d452a" strokeWidth="2.400" strokeLinecap="round" /><path d="M82 85q2-2 4.500 0" fill="none" stroke={C.deep} strokeWidth="2.400" />
          <path d="M54 82C52 28 116 28 114 82" fill="none" stroke={C.deep} strokeWidth="9.500" strokeLinecap="round" /><path d="M54 82C52 28 116 28 114 82" fill="none" stroke={C.coral} strokeWidth="4.800" strokeLinecap="round" />
          <rect x="47" y="76" width="13" height="23" rx="6" fill={C.coral} {...LINE} /><rect x="108" y="76" width="13" height="23" rx="6" fill={C.coral} {...LINE} />
          <path d="M53 99c0 12 7 17 17 16" fill="none" stroke={C.deep} strokeWidth="2.800" strokeLinecap="round" /><rect x="67" y="111" width="12" height="8.500" rx="4.200" fill={C.coral} {...fine} />
        </g>
      </Joint>

      {/* laptop, from behind */}
      <path d="M51 204c-2-14-3-22-1-34M118 204c2-14 3-22 1-34" fill="none" {...fine} />
      <path d="M49 160a5 5 0 0 1 5-5h61a5 5 0 0 1 5 5l3 46H46z" fill={C.pale} {...LINE} />
      <path d="M62 157h16L58 206H48.500z" fill={C.paper} opacity="0.7" />
      <path d={TWO} transform="translate(69 164) scale(0.980)" fill={C.ink} />
    </svg>
  );
}
