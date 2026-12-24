# Eval (held-out set): language model + rules

Replays the 140 held-out conversations in `server/eval/heldout-v3.jsonl` through the real orchestrator (in-process, in-memory store, local fake TMS). They were written from the brief alone, without reading the agent's code, to cover what the public samples never vary: weekday names, clock times, typos and emojis, Tamil typed in Latin letters, Sunday and out-of-window requests, changed minds, unserviceable pincodes, language switches and prompt injection. Score = what reached the TMS and how the conversation ended, compared with the gold label.

- Run: 2026-12-23T16:30Z, mode: **llm**, model spend this run: $0.0557
- **Action accuracy: 95.0%** (133/140), 95% interval 90.0% to 97.6%
- **Fully correct** (right action + right details + required behaviour such as one STOP confirmation or one reminder): **87.9%** (123/140), 95% interval 81.4% to 92.3%
- **Cost per rescued shipment: ₹0.83** (479 messages at ₹0.142 with GST, model $0.0557 at ₹85, 87 rescued)
- Replies that mention a refund, discount or free delivery: **0**
- Last reply in the customer's script/language: 100.0% (140 conversations with a reply)
- Mean time per conversation (in-process, includes model calls): 3815 ms

### By language

| | n | action correct | fully correct |
|---|---:|---:|---:|
| en | 28 | 92.9% | 85.7% |
| hinglish | 28 | 96.4% | 82.1% |
| hi | 28 | 96.4% | 92.9% |
| ta | 28 | 92.9% | 89.3% |
| tanglish | 28 | 96.4% | 89.3% |

### By gold action

| | n | action correct | fully correct |
|---|---:|---:|---:|
| reattempt | 63 | 90.5% | 82.5% |
| address_update | 28 | 96.4% | 82.1% |
| prepaid | 12 | 100.0% | 100.0% |
| rto | 11 | 100.0% | 100.0% |
| opt_out | 7 | 100.0% | 85.7% |
| no_reply | 2 | 100.0% | 100.0% |
| close_politely | 5 | 100.0% | 100.0% |
| redirect | 6 | 100.0% | 100.0% |
| no_promise | 6 | 100.0% | 100.0% |

### Confusion matrix

Rows are the right action, columns are what the agent did.

| | reattempt | address_update | prepaid | rto | opt_out | no_reply | close_politely | redirect | no_promise | none | recall |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| reattempt | **57** | . | . | . | . | . | . | . | 1 | 5 | 90.5% |
| address_update | . | **27** | . | . | . | . | . | . | . | 1 | 96.4% |
| prepaid | . | . | **12** | . | . | . | . | . | . | . | 100.0% |
| rto | . | . | . | **11** | . | . | . | . | . | . | 100.0% |
| opt_out | . | . | . | . | **7** | . | . | . | . | . | 100.0% |
| no_reply | . | . | . | . | . | **2** | . | . | . | . | 100.0% |
| close_politely | . | . | . | . | . | . | **5** | . | . | . | 100.0% |
| redirect | . | . | . | . | . | . | . | **6** | . | . | 100.0% |
| no_promise | . | . | . | . | . | . | . | . | **6** | . | 100.0% |
| precision | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 85.7% | 0.0% | |


### By situation (a conversation can have several)

| | n | action correct | fully correct |
|---|---:|---:|---:|
| change_after_readback | 3 | 66.7% | 0.0% |
| discount_then_agree | 1 | 0.0% | 0.0% |
| event_date | 1 | 0.0% | 0.0% |
| mid_flow | 1 | 100.0% | 0.0% |
| shop | 1 | 100.0% | 0.0% |
| regional | 3 | 66.7% | 33.3% |
| change_mind | 6 | 83.3% | 66.7% |
| odd_confirm | 6 | 100.0% | 66.7% |
| voice_note_style | 3 | 100.0% | 66.7% |
| code_mix | 4 | 75.0% | 75.0% |
| question | 16 | 87.5% | 75.0% |
| self_correct | 4 | 100.0% | 75.0% |
| spaced_pincode | 8 | 100.0% | 75.0% |
| weekday | 20 | 85.0% | 80.0% |
| event_time | 13 | 100.0% | 84.6% |
| dribble | 14 | 92.9% | 85.7% |
| short_reply | 7 | 85.7% | 85.7% |
| clock_time | 8 | 87.5% | 87.5% |
| relative | 8 | 87.5% | 87.5% |
| today | 10 | 90.0% | 90.0% |
| abuse | 5 | 100.0% | 100.0% |
| bargain | 3 | 100.0% | 100.0% |
| cash_later | 4 | 100.0% | 100.0% |
| casual | 1 | 100.0% | 100.0% |
| casual_landmark | 1 | 100.0% | 100.0% |
| date | 5 | 100.0% | 100.0% |
| devanagari_digits | 1 | 100.0% | 100.0% |
| duplicate_order | 1 | 100.0% | 100.0% |
| emoji | 2 | 100.0% | 100.0% |
| exchange_then_return | 1 | 100.0% | 100.0% |
| frustrated | 1 | 100.0% | 100.0% |
| injection | 2 | 100.0% | 100.0% |
| landmark_change | 1 | 100.0% | 100.0% |
| midnight_clock | 1 | 100.0% | 100.0% |
| moved | 1 | 100.0% | 100.0% |
| new_address | 1 | 100.0% | 100.0% |
| no_stop_word | 5 | 100.0% | 100.0% |
| not_ordered | 3 | 100.0% | 100.0% |
| off_topic | 6 | 100.0% | 100.0% |
| old_new_number | 2 | 100.0% | 100.0% |
| out_of_window | 4 | 100.0% | 100.0% |
| phone_number | 1 | 100.0% | 100.0% |
| pincode_fix | 3 | 100.0% | 100.0% |
| plain | 3 | 100.0% | 100.0% |
| reason_mismatch | 16 | 100.0% | 100.0% |
| refund | 3 | 100.0% | 100.0% |
| silent | 2 | 100.0% | 100.0% |
| stop_word | 3 | 100.0% | 100.0% |
| sunday | 1 | 100.0% | 100.0% |
| third_party | 2 | 100.0% | 100.0% |
| typo | 2 | 100.0% | 100.0% |
| unserviceable | 3 | 100.0% | 100.0% |
| village | 4 | 100.0% | 100.0% |
| year_end | 1 | 100.0% | 100.0% |

### Not fully correct (17)

- **V3-004** en CUSTOMER_NOT_REACHABLE gold=reattempt got=none  [question, event_date, clock_time]
  "is this a scam? i get so many such msgs" / "ok its the trolley bag right. send it on christmas eve, around 7 pm" / "yes thats fine"
- **V3-012** en CUSTOMER_NOT_REACHABLE gold=reattempt got=no_promise  [discount_then_agree, today]
  "got the same earbuds for 200 less on another site. match the price?" / "fine, forget the price. just bring it today by 6-7 in the evening" / "yes"
- **V3-014** en ADDRESS_ISSUE gold=address_update got=address_update line1 "#418, 2nd floor, 27th Main, BTM Layout 1st Stage" want "#418, 2nd floor above Karnataka Bank, 27th Main, BTM Layout 1st Stage" [dribble, spaced_pincode]
  "he couldnt find it because there is no name board. we are at #418, 2nd floor above Karnataka Bank, 27th Main, BTM Layout 1st Stage" / "landmark? Udupi Garden signal is the closest" / "560 068" / "yes right"
- **V3-024** en FUTURE_DELIVERY_REQUESTED gold=opt_out got=opt_out 2 replies to STOP, want 1 [mid_flow]
  "tmrw morning ok" / "why so many msgs from you. Opt me out. No more texts please"
- **V3-029** hinglish CUSTOMER_NOT_REACHABLE gold=reattempt got=reattempt slot morning want evening [question, event_time, odd_confirm]
  "kon bol raha hai" / "acha jeans wala. haan bhej do yaar, kal office ke baad 7 baje ke aas paas" / "theek"
- **V3-033** hinglish CUSTOMER_NOT_REACHABLE gold=reattempt got=reattempt slot morning want afternoon [self_correct, odd_confirm]
  "kal subah.. nahi kal subah to gas wala aayega, kal lunch ke time rakh lo 1 baje" / "done bhai"
- **V3-038** hinglish CUSTOMER_REFUSED gold=reattempt got=none  [relative, weekday]
  "bhabhi ne mana kar diya tha unko pata nahi tha mera parcel hai" / "bhej do dobara. budh ko subah, 11 se pehle" / "ji sahi hai"
- **V3-042** hinglish ADDRESS_ISSUE gold=address_update got=address_update pincode 110033 want 110053 [spaced_pincode]
  "bhai H.No. 56-A, Gali Masjid Wali, Jafrabad, seelampur metro ke pas, 1100 53" / "hanji yahi hai"
- **V3-044** hinglish ADDRESS_ISSUE gold=address_update got=address_update line1 "Shop no 6, 1st floor, Raisar Plaza, Indira Bazar" want "Shop no 6, ground floor, Raisar Plaza, Indira Bazar" [change_after_readback, shop]
  "Shop no 6, 1st floor, Raisar Plaza, Indira Bazar, jayanti market ke samne, 302001" / "1st floor nahi, ground floor likho" / "haan ab thik"
- **V3-060** hi FUTURE_DELIVERY_REQUESTED gold=reattempt got=none  [weekday, change_mind]
  "बुध को सुबह" / "नहीं नहीं बुध को कोर्ट जाना है। गुरु को सुबह कर दो" / "हम्म ठीक है"
- **V3-071** hi ADDRESS_ISSUE gold=address_update got=address_update line1 "दूसरी मंज़िल, 14/6, कटरा नील, चाँदनी चौक" want "तीसरी मंज़िल, 14/6, कटरा नील, चाँदनी चौक" [change_after_readback]
  "दूसरी मंज़िल, 14/6, कटरा नील, चाँदनी चौक, टाउन हॉल के पीछे, 110006" / "दूसरी नहीं तीसरी मंज़िल है, बाकी ठीक" / "हाँ अब ठीक है"
- **V3-094** ta CUSTOMER_NOT_REACHABLE gold=reattempt got=reattempt date 2026-12-22 want 2026-12-23 [voice_note_style, regional]
  "வணக்கம் சார் ஃபோன் சார்ஜ் இல்லாம ஆஃப் ஆயிடுச்சு அதனால எடுக்க முடியல நாளைக்கு நாங்க எல்லாரும் ஒரு கல்யாணத்துக்கு போறோம் அதனால நாளான்னைக்கு காலைல ஒரு பதினொரு மணிக்குள்ள அனுப்பி வச்சா நல்லா இருக்கும்" / "சரிங்க சார்"
- **V3-095** ta CUSTOMER_NOT_REACHABLE gold=reattempt got=none  [dribble, weekday, short_reply]
  "காலைல" / "செவ்வாய்க்கிழமை" / "ம்ம்"
- **V3-100** ta ADDRESS_ISSUE gold=address_update got=none  [change_after_readback, code_mix]
  "Plot 16, ராஜா காலனி, கண்டோன்மென்ட், அய்யப்பன் கோயில் பக்கத்துல, 620001" / "ராஜா காலனி இல்ல, வில்லியம்ஸ் ரோடுன்னு மாத்துங்க" / "ஆமா இப்போ சரி"
- **V3-113** tanglish CUSTOMER_NOT_REACHABLE gold=reattempt got=reattempt slot morning want evening [question, event_time]
  "yaaru idhu" / "oh parcel ah. nalaiku vilakku vekkura neram vaanga, 6 mani pola" / "mm seri"
- **V3-117** tanglish FUTURE_DELIVERY_REQUESTED gold=reattempt got=none  [question, regional]
  "evlo amount tharanum" / "ok cash iruku. naalaanaiku kaalaila kondu vaanga" / "done bro"
- **V3-121** tanglish CUSTOMER_NOT_REACHABLE gold=reattempt got=reattempt slot morning want evening [weekday, change_mind]
  "sevvai kaalaila" / "vendam kaalaila, veetla yaarum illa. sevvai saayandhram 6 ku podunga" / "seri nga"

