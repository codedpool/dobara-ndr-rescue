import type { ReactNode, Ref } from "react";

/**
 * The illustration is drawn like a spot-colour print: carbon-copy blue, marker yellow, coral and green on paper,
 * with halftone dots for shade. Everything is in "world" units (900 tall, ground at y=738) and placed with --u,
 * the length of one unit, so the same drawing fits a laptop, a TV or a phone.
 */
export const C = {
  deep: "#14245e",
  ink: "#1f3a93",
  mid: "#5f7ccb",
  haze: "#9fb4e6",
  pale: "#cbd7f4",
  paper: "#f6f8fd",
  yellow: "#f7dc2b",
  ochre: "#dcb516",
  coral: "#ee5f3d",
  brick: "#bb3f25",
  green: "#1e7a4f",
  leaf: "#2f9a66",
  kraft: "#d59a5f",
  kraftDark: "#a96f3a",
  skin: "#a5623c",
  skinLight: "#bd7a50",
  hair: "#1a1a33",
} as const;

export const LINE = { stroke: C.deep, strokeWidth: 3, strokeLinecap: "round", strokeLinejoin: "round" } as const;

/** Halftone screens, shared by every drawing on the page. Render once. */
export function Screens() {
  const dots = (id: string, fill: string, r: number, step = 8) => (
    <pattern id={id} width={step} height={step} patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
      <circle cx={step / 2} cy={step / 2} r={r} fill={fill} />
    </pattern>
  );
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <defs>
        {dots("ht-ochre", C.ochre, 2.3)}
        {dots("ht-ochre-lo", C.ochre, 1.3)}
        {dots("ht-deep", C.deep, 2.2)}
        {dots("ht-brick", C.brick, 1.7, 7)}
        {dots("ht-lamp", "#e8cf55", 1.9, 9)}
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
