import { C, dots, LINE, Prop } from "./ink";

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** [left, width, top, what is on the roof] */
type Roof = [x: number, w: number, top: number, on?: "tank" | "stairs" | "dish" | "mast"];
const FAR: Roof[] = [
  [-900, 160, 398], [-740, 120, 386], [-620, 170, 402], [-450, 110, 388], [-340, 160, 400], [-180, 120, 390], [-60, 130, 402], [70, 110, 390], [180, 150, 403],
  [330, 90, 392], [420, 150, 402], [570, 110, 388], [680, 90, 378], [930, 90, 384], [1020, 90, 398],
];
const NEAR: Roof[] = [
  [-880, 150, 408], [-700, 110, 398, "tank"], [-550, 160, 410], [-350, 120, 402, "stairs"], [-190, 140, 411], [-20, 120, 405, "tank"], [130, 150, 412, "mast"], [310, 110, 404, "stairs"],
  [450, 150, 411, "dish"], [630, 96, 400, "tank"], [962, 130, 402],
];

function Roofs({ of, fill }: { of: Roof[]; fill: string }) {
  return (
    <g fill={fill}>
      {of.map(([x, w, top, on]) => (
        <g key={x}>
          <path d={`M${x} 440V${top}h${w}V440zM${x - 4} ${top - 5}h${w + 8}v6h-${w + 8}z`} />
          {on === "tank" && <path d={`M${x + 18} ${top - 4}v-10h-3v-3h4v-20q14-8 28 0v20h4v3h-3v10h-3v-10h-24v10z`} />}
          {on === "stairs" && <path d={`M${x + 14} ${top - 4}v-20l34-7v27z`} />}
          {on === "mast" && <path d={`M${x + 40} ${top - 4}v-34h2.500v34zM${x + 30} ${top - 35}h23v2.500h-23zM${x + 34} ${top - 28}h15v2.500h-15z`} />}
          {on === "dish" && <path d={`M${x + 96} ${top - 4}v-9l-10-8 2-2c10 2 19 9 21 19l-3 2-7-5v3z`} />}
        </g>
      ))}
    </g>
  );
}

/** The town behind the wall, in two flat tones: rooftops and water tanks, and a temple for the sun to sit behind. */
export function Skyline() {
  return (
    <Prop box={[-900, 230, 2900, 220]} z={2}>
      <Roofs of={FAR} fill={C.far} />
      <g fill={C.far}>
        {/* the hall, stepped, then the tower */}
        <path d="M746 440v-38h9v-10h10v-10h11v-10h12v-9h26v9h12v10h11v10h20v48z" />
        <path d="M824 440v-52h9C834 352 846 316 865 297h30c19 19 31 55 32 91h9v52z" />
        <path d="M860 290h40q4 0 4 4t-4 4h-40q-4 0-4-4t4-4zM868 283h24l3 6h-30zM880 262c8 6 9 14 4 20h-8c-5-6-4-14 4-20z" />
        <path d="M878.800 236h2.400v30h-2.400z" /><path fill={C.coral} d="M881 237l25 7-25 8z" />
      </g>
      <path d="M852 388c2-30 8-62 18-86M867 388c1-30 4-60 8-86M893 388c-1-30-4-60-8-86M908 388c-2-30-8-62-18-86" stroke={C.near} strokeWidth="2.500" fill="none" opacity="0.7" />
      <path d="M868 440v-30q12-14 24 0v30z" fill={C.near} />
      <Roofs of={NEAR} fill={C.near} />
      <path fill={C.near} transform="translate(786 434) scale(1.250) translate(-880 -470)" d="M880 470c3-26 2-46-2-66 7 20 9 42 9 66zM878 406c-16-14-32-13-42-3 15-5 28-2 40 6-19-4-33 4-38 18 11-13 24-16 39-13-12 6-17 16-16 28 4-13 10-21 19-25 8 6 12 15 12 27 5-13 3-24-6-31 15 0 25 7 33 18-2-15-12-25-29-25 11-6 23-6 36 0-8-12-23-16-39-6 5-11 13-17 25-18-14-5-27 2-34 20z" />
      {/* somebody is home, over there */}
      <g fill={C.pane}>
        {[[-672, 408], [-330, 412], [-300, 412], [8, 414], [34, 414], [330, 414], [380, 414], [652, 410], [682, 410], [984, 412], [1010, 412]].map(([x, y]) => <path key={x} d={`M${x} ${y}h11v10h-11z`} />)}
      </g>
    </Prop>
  );
}

function Bush({ x, y, s = 1, flip }: { x: number; y: number; s?: number; flip?: boolean }) {
  const flowers = [[-52, 8], [-34, -14], [-20, 22], [-4, -22], [10, 4], [26, -16], [40, 18], [54, -2], [-46, 34], [2, 42], [30, 44], [64, 26], [-12, 60], [16, 72], [-66, 20]];
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -s : s} ${s})`}>
      <path d="M-78 24C-86 0-66-18-50-20-44-42-14-46-4-36 12-50 40-40 44-26 66-28 84-8 76 12 92 26 74 50 56 46 58 66 38 78 28 70 30 92 8 100 2 84-10 92-28 80-24 62-44 70-64 58-60 44-72 44-80 36-78 24z" fill={C.green} />
      <path d="M-78 24C-86 0-66-18-50-20-44-42-14-46-4-36 12-50 40-40 44-26 66-28 84-8 76 12 40 -4 10 -14 -20 0-44 10-60 14-78 24z" fill={C.leaf} />
      {flowers.map(([fx, fy], i) => (
        <g key={i} transform={`translate(${fx} ${fy}) rotate(${i * 47})`} fill={i % 3 ? C.coral : C.bloom}>
          <ellipse cx="0" cy="-5" rx="5" ry="7" /><ellipse cx="5" cy="4" rx="5" ry="7" transform="rotate(120 5 4)" /><ellipse cx="-5" cy="4" rx="5" ry="7" transform="rotate(240 -5 4)" />
          <circle r="2" fill={C.yellow} />
        </g>
      ))}
    </g>
  );
}

/** The compound wall, kerb and road. The two choices are pasted on it, right under a sign that says not to. */
export function Wall({ sign = true, bush = true, to = 1090 }: { sign?: boolean; bush?: boolean; to?: number }) {
  const length = to + 900;
  return (
    <Prop box={[-900, 400, 2900, 640]} z={3}>
      <rect x="-900" y="440" width={length} height="298" fill={C.ink} />
      <rect x="-900" y="440" width={length} height="16" fill={dots("deep")} />
      <rect x="-900" y="690" width="2900" height="48" fill={C.deep} />
      {range(11).filter((i) => -790 + i * 250 < to).map((i) => <path key={i} d={`M${-790 + i * 250} 446v244`} stroke={C.deep} strokeWidth="3" opacity="0.55" />)}
      {/* coping */}
      <rect x="-900" y="426" width={length} height="16" fill={C.paper} />
      <path d={`M-900 442h${length}M-900 426h${length}`} stroke={C.deep} strokeWidth="3" />
      {sign && (
        <g className="wall-sign" fill={C.paper}>
          <text x="884" y="520" textAnchor="middle">पोस्टर</text>
          <text x="884" y="558" textAnchor="middle">चिपकाना</text>
          <text x="884" y="596" textAnchor="middle">मना है</text>
          <path d="M822 611q60-7 124 0" stroke={C.coral} strokeWidth="5" fill="none" strokeLinecap="round" />
        </g>
      )}
      {bush && <Bush x={1022} y={416} s={0.95} />}
      {/* footpath, painted kerb, road */}
      <rect x="-900" y="738" width="2900" height="30" fill={C.pale} />
      <path d="M-900 739.500h2900" stroke={C.deep} strokeWidth="3" />
      {range(29).map((i) => <path key={i} d={`M${-860 + i * 100} 740l-10 28`} stroke={C.haze} strokeWidth="2.5" />)}
      <rect x="-900" y="768" width="2900" height="20" fill={C.paper} />
      {range(25).map((i) => <path key={i} d={`M${-900 + i * 120} 768h60v20h-60z`} fill={C.deep} />)}
      <rect x="-900" y="788" width="2900" height="260" fill={C.road} />
      <rect x="-900" y="788" width="2900" height="16" fill={C.deep} />
    </Prop>
  );
}

const Pot = ({ x, y, children }: { x: number; y: number; children?: React.ReactNode }) => (
  <g transform={`translate(${x} ${y})`}>
    {children}
    <path d="M-15-24h30l-5 24h-20z" fill={C.coral} {...LINE} strokeWidth="2.500" />
    <path d="M-18-30h36v8h-36z" fill={C.coral} {...LINE} strokeWidth="2.500" />
  </g>
);

/** The yellow house: 14/2, where the parcel is going. */
export function House() {
  return (
    <Prop box={[1040, 110, 960, 660]} z={4}>
      {/* neighbour */}
      <path d="M1566 330h500v410h-500z" fill={C.mid} />
      <path d="M1566 330h500v22h-500z" fill={C.haze} />
      <path d="M1600 392h64v84h-64zM1700 392h64v84h-64zM1600 560h64v90h-64z" fill={C.deep} opacity="0.75" />
      <path d="M1566 520h500v10h-500z" fill={C.deep} opacity="0.4" />

      {/* roof: tank, dish, line post */}
      <path d="M1424 268v-34h62v34M1424 250l62 0" stroke={C.deep} strokeWidth="5" fill="none" />
      <path d="M1418 234v-70q0-10 10-12l14-5q14-6 28 0l14 5q10 2 10 12v70z" fill={C.tank} {...LINE} />
      <path d="M1418 178h76M1418 196h76M1418 214h76" stroke={C.mid} strokeWidth="3" />
      <path d="M1428 166v62" stroke={C.haze} strokeWidth="4" strokeLinecap="round" />
      <path d="M1526 262v-46" stroke={C.deep} strokeWidth="5" />
      <path d="M1510 178a34 34 0 0 0 46 40z" fill={C.pale} {...LINE} />
      <path d="M1533 198l16-20" {...LINE} fill="none" /><circle cx="1550" cy="177" r="4" fill={C.coral} />
      <path d="M1112 262V150M1376 262V150" stroke={C.deep} strokeWidth="5" strokeLinecap="round" />
      <path d="M1112 156Q1244 176 1376 156" stroke={C.deep} strokeWidth="2" fill="none" />

      {/* side wall and front; the colour sits a hair off the line, as in a print */}
      <path d="M1526 262l42-10v486h-42z" fill={C.ochre} />
      <path d="M1526 262l42-10v486h-42z" fill={dots("brick")} opacity="0.5" />
      <rect x="1079" y="266" width="444" height="472" fill={C.yellow} />
      <path d="M1460 268h63v470h-63z" fill={dots("ochre-lo")} />
      <path d="M1492 268h31v470h-31z" fill={dots("ochre")} />
      <path d="M1084 262h442v476h-442zM1526 262l42-10v486" fill="none" {...LINE} />

      {/* parapet with cut-out blocks */}
      <path d="M1070 222h470v40h-470z" fill={C.paper} {...LINE} />
      <path d="M1540 222l34-9v40l-34 9z" fill={C.haze} {...LINE} />
      {range(11).map((i) => <path key={i} d={`M${1088 + i * 41} 242l12-12 12 12-12 12z`} fill={C.ink} />)}
      <path d="M1084 264h442v14h-442z" fill={dots("ochre")} />

      {/* first floor */}
      <path d="M1160 318h110v174h-110z" fill={C.deep} {...LINE} strokeWidth="7" stroke={C.paper} />
      <path d="M1155.500 313.500h119v178h-119z" fill="none" {...LINE} />
      <path d="M1160 318l-34 8v166h34zM1270 318l34 8v166h-34z" fill={C.ink} {...LINE} />
      <path d="M1133 344l20-4v50l-20 2zM1133 408l20-2v60h-20zM1277 340l20 4v48l-20-2zM1277 406l20 2v58h-20z" fill={C.mid} opacity="0.6" />
      <path d="M1376 326h112l10 18h-132z" fill={C.coral} {...LINE} />
      <path d="M1384 350h96v88h-96z" fill={C.deep} {...LINE} strokeWidth="6" stroke={C.paper} />
      <path d="M1380.500 346.500h103v95h-103z" fill="none" {...LINE} />
      <path d="M1372 444h120v9h-120z" fill={C.paper} {...LINE} strokeWidth="2.500" />

      {/* floor slab and its shadow */}
      <path d="M1068 490h474v15h-474z" fill={C.paper} {...LINE} />
      <path d="M1542 490l34-9v15l-34 9z" fill={C.haze} {...LINE} />
      <path d="M1084 507h442v20h-442z" fill={dots("ochre")} />

      {/* ground floor: door frame, number, bell, window */}
      <path d="M1176 528h124v202h-124z" fill={C.paper} {...LINE} />
      <path d="M1188 540h100v190h-100z" fill="#fff1a8" />
      <path d="M1188 540h100v190h-100z" fill={dots("ochre-lo")} />
      <path d="M1210 566h34v26h-34z" fill={C.paper} stroke={C.coral} strokeWidth="4" />
      <path d="M1215 588l9-12 7 8 4-4 5 8z" fill={C.mid} />
      <path d="M1188 708h100v22h-100z" fill={C.coral} opacity="0.85" />
      <path d="M1104 566h56v28h-56z" fill={C.ink} {...LINE} strokeWidth="2.500" />
      <text className="house-no" x="1132" y="587" textAnchor="middle" fill={C.paper}>14/2</text>
      <path d="M1140 606h18v26h-18z" fill={C.paper} {...LINE} strokeWidth="2.500" /><circle cx="1149" cy="619" r="4.500" fill={C.coral} />
      <path d="M1366 556h132l10 18h-152z" fill={C.coral} {...LINE} />
      <path d="M1380 582h104v82h-104z" fill={C.deep} {...LINE} strokeWidth="6" stroke={C.paper} />
      <path d="M1376.500 578.500h111v89h-111z" fill="none" {...LINE} />
      <path d="M1368 670h128v9h-128z" fill={C.paper} {...LINE} strokeWidth="2.500" />

      {/* drain pipe, steps, tulsi */}
      <path d="M1512 505v232M1512 278v212" stroke={C.deep} strokeWidth="7" /><path d="M1512 505v232M1512 278v212" stroke={C.mid} strokeWidth="3" />
      <path d="M1164 728h148v12h-148z" fill={C.pale} {...LINE} />
      <Pot x={1338} y={738}>
        <path d="M0-28c-4-22-22-24-26-40 14 0 20 8 24 18-4-20-6-30 4-46 8 16 6 30 0 46 6-10 14-18 26-16-4 16-22 18-28 38z" fill={C.leaf} {...LINE} strokeWidth="2.500" />
      </Pot>
    </Prop>
  );
}

export function WindowGrilles() {
  return (
    <Prop box={[1368, 340, 130, 334]} z={6}>
      {range(5).map((i) => <path key={i} d={`M${1400 + i * 16} 583v80`} stroke={C.paper} strokeWidth="2.500" />)}
      <path d="M1381 610h102M1381 636h102" stroke={C.paper} strokeWidth="2.500" />
      <path d="M1432 351v86M1385 394h94" stroke={C.paper} strokeWidth="3.500" />
    </Prop>
  );
}

/** The balcony rail and its plants sit in front of whoever is standing there. */
export function Balcony() {
  return (
    <Prop box={[1096, 400, 240, 110]} z={8}>
      {range(17).map((i) => <path key={i} d={`M${1116 + i * 12.400} 430v60`} stroke={C.deep} strokeWidth="3" />)}
      <path d="M1106 430h216M1110 462h208" stroke={C.deep} strokeWidth="6" strokeLinecap="round" />
      <Pot x={1130} y={490}>
        <path d="M0-26c-16-4-20-18-16-30 10 4 14 10 15 18 0-12 6-20 16-22 2 14-4 28-15 34z" fill={C.leaf} {...LINE} strokeWidth="2.500" />
      </Pot>
    </Prop>
  );
}

/** Marigolds and mango leaves over the door. */
export function Toran() {
  return (
    <Prop box={[1166, 518, 146, 46]} z={9}>
      <path d="M1174 527q32 20 64 2 32 18 64-2" fill="none" stroke={C.green} strokeWidth="3" />
      {range(15).map((i) => {
        const x = 1175 + i * 9, y = 528 + 9 * Math.abs(Math.sin((i / 7) * Math.PI));
        return i % 3 === 1 ? <path key={i} d={`M${x} ${y}q-7 11 0 20 7-9 0-20`} fill={C.leaf} stroke={C.deep} strokeWidth="1.500" /> : <circle key={i} cx={x} cy={y} r="5.500" fill={i % 2 ? C.coral : C.marigold} stroke={C.deep} strokeWidth="1.500" />;
      })}
    </Prop>
  );
}

/** After dark, the lamp over the number plate. */
export function Lamplight() {
  return (
    <Prop box={[1070, 520, 124, 160]} z={16} name="lamp">
      <path d="M1120 556h24l22 92h-68z" fill="#5f78de" opacity="0.6" />
      <path d="M1104 566h56v28h-56z" fill="#1f3a93" stroke="#0a1238" strokeWidth="2.500" />
      <text className="house-no" x="1132" y="587" textAnchor="middle" fill="#fff6c2">14/2</text>
      <path d="M1132 549v-9q0-9 9-9h9" fill="none" stroke="#0a1238" strokeWidth="4" strokeLinecap="round" />
      <path d="M1118 555q2-11 14-11t14 11z" fill="#ee5f3d" stroke="#0a1238" strokeWidth="2.500" />
      <path d="M1118 555q2 5 14 5t14-5z" fill="#fff6c2" />
    </Prop>
  );
}

/** Lamps on: balcony, front room, and next door. */
export function Glow() {
  return (
    <>
      <Prop box={[1156, 314, 118, 182]} z={16} name="glow-balcony">
        <path d="M1160 318h110v174h-110z" fill={C.yellow} /><path d="M1160 318h110v174h-110z" fill={dots("ochre-lo")} /><path d="M1215 318v30" stroke={C.deep} strokeWidth="2.500" /><path d="M1206 348h18l5 12h-28z" fill={C.coral} />
      </Prop>
      <Prop box={[1376, 578, 112, 92]} z={16} name="glow-window">
        <path d="M1380 582h104v82h-104z" fill={C.yellow} /><path d="M1380 582h34q-4 44-34 62zM1484 582h-34q4 44 34 62z" fill={C.coral} />
        <path d="M1400 582v82M1416 582v82M1432 582v82M1448 582v82M1464 582v82M1380 610h104M1380 636h104" stroke={C.deep} strokeWidth="2.500" />
      </Prop>
      <Prop box={[1590, 380, 190, 280]} z={16} name="glow-next"><path d="M1700 392h64v84h-64zM1600 560h64v90h-64z" fill="#ffe98a" /></Prop>
    </>
  );
}
