import type { CSSProperties, ReactNode, Ref } from "react";

/**
 * The illustration is drawn like a spot-colour print: carbon-copy blue, marker yellow, coral and green on paper,
 * with halftone dots for shade. Everything is in "world" units (900 tall, ground at y=738) and placed with --u,
 * the length of one unit, so the same drawing fits a laptop, a TV or a phone.
 */
const DAY = {
  deep: "#14245e",
  ink: "#1f3a93",
  mid: "#5f7ccb",
  haze: "#9fb4e6",
  pale: "#cbd7f4",
  paper: "#f6f8fd",
  yellow: "#f7dc2b",
  ochre: "#dcb516",
  coral: "#ee5f3d",
  bloom: "#ff8b6b",
  marigold: "#ff9a3c",
  brick: "#bb3f25",
  green: "#1e7a4f",
  leaf: "#2f9a66",
  kraft: "#d59a5f",
  kraftDark: "#a96f3a",
  skin: "#a5623c",
  skinLight: "#bd7a50",
  hair: "#1a1a33",
  tank: "#22284a",
  road: "#192c74",
  far: "#b3c3ee",
  near: "#8da5df",
  pane: "#b9c9f1",
} as const;
type Ink = keyof typeof DAY;

/** The same street after dark is a second printing, not a filter: every ink has its own night colour. */
const NIGHT: Record<Ink, string> = {
  deep: "#0a1238", ink: "#16256a", mid: "#2f4596", haze: "#33489c", pale: "#2b3d8c", paper: "#7f93d6",
  yellow: "#2e4299", ochre: "#24367f", coral: "#7c3c66", bloom: "#99507a", marigold: "#8a5a72", brick: "#532c58",
  green: "#163f5c", leaf: "#1f5570", kraft: "#5d5380", kraftDark: "#463f6d", skin: "#4b3a63", skinLight: "#5b4670",
  hair: "#0a1034", tank: "#101a4d", road: "#0f1b50", far: "#1f3079", near: "#17276a", pane: "#f7dc2b",
};

/** An ink by name. Anything drawn with these changes colour when it is wrapped in `nightInks`. */
export const C = Object.fromEntries(Object.entries(DAY).map(([k, v]) => [k, `var(--c-${k}, ${v})`])) as Record<Ink, string>;

const SCREENS = { ochre: ["ochre", 2.3, 8], "ochre-lo": ["ochre", 1.3, 8], deep: ["deep", 2.2, 8], brick: ["brick", 1.7, 7] } as const;
type ScreenName = keyof typeof SCREENS;
/** Halftone shade, to be used as a fill. */
export const dots = (name: ScreenName) => `var(--ht-${name}, url(#ht-${name}))`;

export const nightInks = Object.fromEntries([
  ...Object.entries(NIGHT).map(([k, v]) => [`--c-${k}`, v]),
  ...Object.keys(SCREENS).map((k) => [`--ht-${k}`, `url(#ht-${k}-n)`]),
]) as CSSProperties;

export const LINE = { stroke: C.deep, strokeWidth: 3, strokeLinecap: "round", strokeLinejoin: "round" } as const;

/** The halftone screens, one set per printing. Render once per page. */
export function Screens() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <defs>
        {[["", DAY], ["-n", NIGHT]].map(([end, inks]) => (Object.keys(SCREENS) as ScreenName[]).map((name) => {
          const [ink, r, step] = SCREENS[name];
          return (
            <pattern key={`${name}${end}`} id={`ht-${name}${end}`} width={step} height={step} patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
              <circle cx={step / 2} cy={step / 2} r={r} fill={(inks as Record<Ink, string>)[ink]} />
            </pattern>
          );
        }))}
      </defs>
    </svg>
  );
}

/** A window onto the world: an svg whose own coordinates are world coordinates. */
export function Prop({ box: [x, y, w, h], name, className, z, children, ref }: {
  box: [number, number, number, number]; name?: string; className?: string; z?: number; children: ReactNode; ref?: Ref<SVGSVGElement>;
}) {
  return (
    <svg
      ref={ref} data-a={name} className={className ? `prop ${className}` : "prop"} viewBox={`${x} ${y} ${w} ${h}`} aria-hidden="true" focusable="false"
      style={{ left: `calc(var(--u) * ${x})`, top: `calc(var(--u) * ${y})`, width: `calc(var(--u) * ${w})`, height: `calc(var(--u) * ${h})`, zIndex: z }}
    >
      {children}
    </svg>
  );
}

/** Something that turns around its own origin: `at` is the joint, `a` the name the choreography uses. */
export function Joint({ at: [x, y], a, r = 0, children }: { at: [number, number]; a?: string; r?: number; children: ReactNode }) {
  return (
    <g transform={`translate(${x} ${y})${r ? ` rotate(${r})` : ""}`}>
      <g data-a={a}>{children}</g>
    </g>
  );
}
