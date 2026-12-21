import { z } from "zod";

export const REASONS = [
  "CUSTOMER_NOT_REACHABLE",
  "ADDRESS_ISSUE",
  "FUTURE_DELIVERY_REQUESTED",
  "CUSTOMER_REFUSED",
  "COD_NOT_READY",
] as const;
export type ReasonCode = (typeof REASONS)[number];

export const slotSchema = z.enum(["morning", "afternoon", "evening"]);
export type Slot = z.infer<typeof slotSchema>;

export const addressSchema = z
  .object({
    line1: z.string(),
    city: z.string(),
    pincode: z.string(),
    landmark: z.string().nullish(),
  })
  .passthrough();

export const ndrEventSchema = z
  .object({
    ndr_id: z.string(),
    awb: z.string(),
    brand: z.string(),
    reason_code: z.string(),
    courier_remark: z.string().nullish(),
    attempt_no: z.number(),
    attempted_at: z.string(),
    payment_mode: z.string(),
    cod_amount: z.number(),
    customer: z
      .object({
        name: z.string(),
        phone: z.string(),
        preferred_language: z.string().nullable(),
      })
      .passthrough(),
    address: addressSchema,
    items: z.array(z.unknown()).default([]),
  })
  .passthrough();
export type NdrEvent = z.infer<typeof ndrEventSchema>;

export const ndrPageSchema = z
  .object({
    data: z.array(ndrEventSchema),
    page: z.number(),
    per_page: z.number(),
    total: z.number(),
    next_page: z.union([z.number(), z.string(), z.null()]).optional(),
  })
  .passthrough();
export type NdrPage = z.infer<typeof ndrPageSchema>;

const nextAttempt = z.object({ date: z.string(), slot: z.string() }).nullable();

export const writeResultSchema = z
  .object({
    awb: z.string(),
    status: z.string(),
    next_attempt: nextAttempt.optional(),
    address: addressSchema.optional(),
    payment_mode: z.string().optional(),
    payment_link: z.string().nullish(),
    opted_out: z.boolean().optional(),
  })
  .passthrough();
export type WriteResult = z.infer<typeof writeResultSchema>;

export const shipmentSchema = z
  .object({
    awb: z.string(),
    brand: z.string().optional(),
    status: z.string(),
    payment_mode: z.string().optional(),
    cod_amount: z.number().optional(),
    address: addressSchema.optional(),
    next_attempt: nextAttempt.optional(),
    opted_out: z.boolean().optional(),
    timeline: z
      .array(z.object({ at: z.string(), event: z.string(), detail: z.string().nullish() }).passthrough())
      .default([]),
  })
  .passthrough();
export type Shipment = z.infer<typeof shipmentSchema>;

export const pincodeSchema = z
  .object({ pincode: z.string(), valid: z.boolean(), serviceable: z.boolean() })
  .passthrough();
export type PincodeInfo = z.infer<typeof pincodeSchema>;

export const tenantSchema = z
  .object({ tenant_id: z.string(), api_key: z.string(), ndr_events: z.number().optional() })
  .passthrough();
