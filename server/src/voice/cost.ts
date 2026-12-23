/** Rupees. List prices in December 2026; assumptions, like the other rates on the metrics page. */
export const VOICE_RATES = { rumikPer1kChars: 0.99, cartesiaPer1kChars: 3.3, sttPerMinute: 0.57 };

export const callCostInr = (u: { rumik: number; cartesia: number; sttSeconds: number }): number =>
  Math.round(((u.rumik * VOICE_RATES.rumikPer1kChars + u.cartesia * VOICE_RATES.cartesiaPer1kChars) / 1000 + (u.sttSeconds / 60) * VOICE_RATES.sttPerMinute) * 10_000) / 10_000;
