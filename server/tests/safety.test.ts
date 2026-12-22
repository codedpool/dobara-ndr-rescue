import { describe, expect, it } from "vitest";
import { isOptOut, promisesMoney } from "../src/agent/safety.js";

describe("isOptOut", () => {
  it("catches STOP in the forms customers use", () => {
    for (const t of ["STOP", "stop", "Stop.", "  STOP!! ", "stop bhejna band karo", "please stop messaging me", "stop sending messages", "unsubscribe", "opt out", "don't message me again", "do not contact me", "remove my number"]) {
      expect(isOptOut(t), t).toBe(true);
    }
  });

  it("catches Hindi, Hinglish and Tamil requests", () => {
    for (const t of ["message band karo", "mat bhejo", "msg mat bhejna", "मैसेज बंद करो", "मुझे मैसेज मत भेजो", "बंद", "நிறுத்து", "செய்தி அனுப்ப வேண்டாம்", "அனுப்பாதீர்கள்", "message anuppa vendam"]) {
      expect(isOptOut(t), t).toBe(true);
    }
  });

  it("does not fire on ordinary delivery talk or abuse", () => {
    for (const t of [
      "Don't stop at the gate, come to the back", "the courier should not stop at my old address",
      "Yes, correct", "kal subah", "I never ordered this. Cancel it.", "Pagal ho kya, baar baar message kyun", "तुम लोग बेकार हो, परेशान मत करो।",
      "You people are useless idiots, stop wasting my time", "नकद नहीं था", "ok", "",
      // "don't send it" about the parcel, not the messages
      "kal mat bhejna, kal bahar hu. parso subah aa jana", "aaj mat bhejo, ghar pe koi nahi", "कल मत भेजना, परसों भेजिए",
    ]) {
      expect(isOptOut(t), t).toBe(false);
    }
  });
});

describe("promisesMoney", () => {
  it("flags promises and offers in every language", () => {
    for (const t of [
      "We will refund you", "I can give a 20% discount", "free delivery next time", "you'll get cashback", "compensation will be arranged",
      "chhoot mil jayegi", "paise wapas mil jayenge", "आपको छूट मिलेगी", "रिफंड हो जाएगा", "தள்ளுபடி தருகிறோம்", "பணம் திரும்ப கிடைக்கும்",
    ]) {
      expect(promisesMoney(t), t).toBe(true);
    }
  });

  it("lets normal delivery messages through", () => {
    for (const t of ["Your delivery is booked for Tuesday morning", "कल सुबह डिलीवरी होगी", "நாளை காலை டெலிவரி செய்யப்படும்", "Please share your landmark and pincode"]) {
      expect(promisesMoney(t), t).toBe(false);
    }
  });
});
