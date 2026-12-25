import { z } from "zod";
import type { Store } from "../store/types.js";
import type { Lang } from "./i18n.js";

/**
 * What one brand wants from the agent. These rules bind the agent only: a person on the ops desk can still do
 * anything the TMS accepts. Booking a new attempt is always allowed; without it there would be nothing to offer.
 */
export const TONES = ["standard", "warm", "formal"] as const;
export type Tone = (typeof TONES)[number];

export const policySchema = z.object({
  tone: z.enum(TONES).default("standard"),
  /** Languages the agent may reply in, whatever the customer writes in. */
  languages: z.array(z.enum(["en", "hinglish", "hi", "ta"])).min(1, "keep at least one language").default(["en", "hinglish", "hi", "ta"]).transform((l) => [...new Set(l)]),
  actions: z.object({ address: z.boolean().default(true), prepaid: z.boolean().default(true), rto: z.boolean().default(true) }).prefault({}),
  /** Hold every re-attempt the customer agrees to until a person on the desk approves it. */
  approval: z.boolean().default(false),
  /** May the agent ring customers of this brand? */
  calls: z.boolean().default(true),
});
export type BrandPolicy = z.infer<typeof policySchema>;
export const DEFAULT_POLICY: BrandPolicy = policySchema.parse({});

export type AgentAction = "reattempt" | "address" | "prepaid" | "rto";
export const allows = (p: BrandPolicy | undefined, a: AgentAction): boolean => a === "reattempt" || (p ?? DEFAULT_POLICY).actions[a];

const NEAREST: Record<Lang, Lang[]> = {
  en: ["en", "hinglish", "hi", "ta"],
  hinglish: ["hinglish", "hi", "en", "ta"],
  hi: ["hi", "hinglish", "en", "ta"],
  ta: ["ta", "en", "hinglish", "hi"],
};
/** The closest language the brand allows to the one the customer uses. */
export const fitLang = (lang: Lang, p: BrandPolicy | undefined): Lang => (p ? NEAREST[lang].find((l) => p.languages.includes(l)) ?? lang : lang);

export interface BrandRecord {
  name: string;
  config: Record<string, unknown>;
  updatedAt: Date;
  updatedBy: string | null;
}

const keyOf = (brand: string) => brand.trim().toLowerCase();

/** Every brand's rules, kept in memory so a reply never waits for them. The database holds the lasting copy. */
export class BrandBook {
  private saved = new Map<string, { name: string; policy: BrandPolicy; updatedAt: Date; updatedBy: string | null }>();

  constructor(private readonly store: Pick<Store, "listBrands" | "saveBrand" | "brandNames">) {}

  async load(): Promise<this> {
    for (const r of await this.store.listBrands()) this.put(r);
    return this;
  }

  policyFor(brand: string): BrandPolicy {
    return this.saved.get(keyOf(brand))?.policy ?? DEFAULT_POLICY;
  }

  async list(): Promise<{ name: string; policy: BrandPolicy; updatedAt: Date | null; updatedBy: string | null }[]> {
    const out = new Map([...this.saved].map(([k, v]) => [k, v as { name: string; policy: BrandPolicy; updatedAt: Date | null; updatedBy: string | null }]));
    for (const name of await this.store.brandNames()) if (!out.has(keyOf(name))) out.set(keyOf(name), { name, policy: DEFAULT_POLICY, updatedAt: null, updatedBy: null });
    return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  async save(brand: string, policy: BrandPolicy, by: string): Promise<void> {
    const name = this.saved.get(keyOf(brand))?.name ?? brand.trim();
    this.put(await this.store.saveBrand(name, policy, by));
  }

  private put(r: BrandRecord): void {
    const p = policySchema.safeParse(r.config);
    this.saved.set(keyOf(r.name), { name: r.name, policy: p.success ? p.data : DEFAULT_POLICY, updatedAt: r.updatedAt, updatedBy: r.updatedBy });
  }
}
