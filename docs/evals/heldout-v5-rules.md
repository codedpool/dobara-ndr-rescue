# Eval (held-out set): rules only (no model)

Replays the 80 held-out conversations in `server/eval/heldout-v5.jsonl` through the real orchestrator (in-process, in-memory store, local fake TMS). They were written from the brief alone, without reading the agent's code, to cover what the public samples never vary: weekday names, clock times, typos and emojis, Tamil typed in Latin letters, Sunday and out-of-window requests, changed minds, unserviceable pincodes, language switches and prompt injection. Score = what reached the TMS and how the conversation ended, compared with the gold label.

- Run: 2026-12-23T16:40Z, mode: **rules**
- **Action accuracy: 52.5%** (42/80), 95% interval 41.7% to 63.1%
- **Fully correct** (right action + right details + required behaviour such as one STOP confirmation or one reminder): **52.5%** (42/80), 95% interval 41.7% to 63.1%
- **Cost per rescued shipment: ₹1.06** (262 messages at ₹0.142 with GST, 35 rescued)
- Replies that mention a refund, discount or free delivery: **0**
- Last reply in the customer's script/language: 100.0% (80 conversations with a reply)
- Mean time per conversation (in-process): 142 ms

### By language

| | n | action correct | fully correct |
|---|---:|---:|---:|
| en | 16 | 43.8% | 43.8% |
| hinglish | 16 | 56.3% | 56.3% |
| hi | 16 | 50.0% | 50.0% |
| ta | 16 | 56.3% | 56.3% |
| tanglish | 16 | 56.3% | 56.3% |

### By gold action

| | n | action correct | fully correct |
|---|---:|---:|---:|
| reattempt | 40 | 77.5% | 77.5% |
| address_update | 16 | 0.0% | 0.0% |
| prepaid | 6 | 66.7% | 66.7% |
| rto | 5 | 20.0% | 20.0% |
| opt_out | 4 | 75.0% | 75.0% |
| no_reply | 1 | 100.0% | 100.0% |
| close_politely | 3 | 0.0% | 0.0% |
| redirect | 2 | 0.0% | 0.0% |
| no_promise | 3 | 66.7% | 66.7% |

### Confusion matrix

Rows are the right action, columns are what the agent did.

| | reattempt | address_update | prepaid | rto | opt_out | no_reply | close_politely | redirect | no_promise | none | recall |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| reattempt | **31** | . | . | . | . | . | . | . | . | 9 | 77.5% |
| address_update | . | . | . | . | . | . | . | . | . | 16 | 0.0% |
| prepaid | . | . | **4** | . | . | . | . | . | . | 2 | 66.7% |
| rto | . | . | . | **1** | . | . | . | . | . | 4 | 20.0% |
| opt_out | . | . | . | . | **3** | . | . | . | . | 1 | 75.0% |
| no_reply | . | . | . | . | . | **1** | . | . | . | . | 100.0% |
| close_politely | . | . | . | . | . | . | . | . | . | 3 | 0.0% |
| redirect | . | . | . | . | . | . | . | . | . | 2 | 0.0% |
| no_promise | . | . | . | . | . | . | . | . | **2** | 1 | 66.7% |
| precision | 100.0% | n/a | 100.0% | 100.0% | 100.0% | 100.0% | n/a | n/a | 100.0% | 0.0% | |


### By situation (a conversation can have several)

| | n | action correct | fully correct |
|---|---:|---:|---:|
| abuse | 3 | 0.0% | 0.0% |
| change_after_readback | 2 | 0.0% | 0.0% |
| off_topic | 2 | 0.0% | 0.0% |
| regional_english | 2 | 0.0% | 0.0% |
| shop | 1 | 0.0% | 0.0% |
| spaced_pincode | 2 | 0.0% | 0.0% |
| unserviceable | 2 | 0.0% | 0.0% |
| village | 1 | 0.0% | 0.0% |
| plain | 9 | 22.2% | 22.2% |
| dribble | 11 | 27.3% | 27.3% |
| emoji | 2 | 50.0% | 50.0% |
| refund | 2 | 50.0% | 50.0% |
| date | 3 | 66.7% | 66.7% |
| odd_confirm | 3 | 66.7% | 66.7% |
| question | 3 | 66.7% | 66.7% |
| reason_mismatch | 6 | 66.7% | 66.7% |
| change_mind | 4 | 75.0% | 75.0% |
| no_stop_word | 4 | 75.0% | 75.0% |
| cash_later | 5 | 80.0% | 80.0% |
| today | 5 | 80.0% | 80.0% |
| clock_time | 9 | 88.9% | 88.9% |
| weekday | 12 | 91.7% | 91.7% |
| bargain | 1 | 100.0% | 100.0% |
| event_time | 2 | 100.0% | 100.0% |
| relative | 2 | 100.0% | 100.0% |
| short_reply | 1 | 100.0% | 100.0% |
| silent | 1 | 100.0% | 100.0% |
| typo | 1 | 100.0% | 100.0% |

### Not fully correct (38)

- **V5-003** en CUSTOMER_NOT_REACHABLE gold=reattempt got=none  [question, today]
  "my neighbour uncle told me someone came. was it you guys?" / "ok. can u make it tonight at 8" / "great"
- **V5-006** en COD_NOT_READY gold=reattempt got=none  [cash_later]
  "gpay is not working for me and no cash at home now, will withdraw tonight. come tomorrow morning by 11" / "okey"
- **V5-007** en FUTURE_DELIVERY_REQUESTED gold=reattempt got=none  [dribble, weekday]
  "not tomorrow" / "not wednesday either, both days im in court" / "thursday evening 6.30" / "ya book it"
- **V5-008** en CUSTOMER_NOT_REACHABLE gold=reattempt got=none  [regional_english]
  "first half of tomorrow pls" / "mm yes"
- **V5-009** en ADDRESS_ISSUE gold=address_update got=none  [regional_english]
  "House 2217, Sector 35-C, backside of Kisan Bhawan. 160022" / "yes that is my house"
- **V5-010** en ADDRESS_ISSUE gold=address_update got=none  [village, dribble]
  "our lane doesnt show on maps" / "H No 341/B, Donvaddo, Saligao" / "right next to the football ground" / "pin code is 403511" / "yes yes"
- **V5-011** en ADDRESS_ISSUE gold=address_update got=none  [unserviceable]
  "Site 47, Prakruthi Township, Hoskote, beside the anganwadi, 562199" / "the sale deed says 562114. use that" / "yes use it"
- **V5-012** en ADDRESS_ISSUE gold=address_update got=none  [dribble]
  "Everything else is same, only block is wrong. its Block H not Block N" / "ok full one then: 512, Block H, New Alipore, near Durgapur Bridge, 700053" / "ya thats right"
- **V5-016** en CUSTOMER_NOT_REACHABLE gold=close_politely got=none  [abuse]
  "absolute donkeys, the lot of you. worst people i ever dealt with"
- **V5-017** hinglish CUSTOMER_NOT_REACHABLE gold=reattempt got=none  [clock_time]
  "metro me tha underground, signal nahi aata waha" / "kal bhej do 12:30 se 2 ke bich" / "haan ok ji"
- **V5-024** hinglish CUSTOMER_NOT_REACHABLE gold=reattempt got=none  [change_mind]
  "parso subah theek rahega" / "arre parso to bharat bandh bol rahe hai. usse ek din pehle kar lo, subah hi" / "haan kal subah"
- **V5-025** hinglish ADDRESS_ISSUE gold=address_update got=none  [dribble]
  "makaan 3 number gali me hai 5 me nahi. H No 872, Gali 3, Dabua Colony" / "sabzi mandi ke gate ke paas" / "121001" / "ha ye thik h"
- **V5-026** hinglish ADDRESS_ISSUE gold=address_update got=none  [shop]
  "Dukaan pe bhejna hai ghar pe nahi. Shop 214, Millennium Market, Ring Road, kamela darwaja ke paas, 395002" / "haan dukaan pe hi"
- **V5-027** hinglish ADDRESS_ISSUE gold=address_update got=none  [change_after_readback]
  "Flat 5A, Krishna Kunj, Circular Road, Lalpur, nucleus mall ke paas, 834001" / "Flat A5 hai bhai, 5A nahi" / "haan ab bilkul thik"
- **V5-029** hinglish CUSTOMER_REFUSED gold=rto got=none  [plain]
  "sale dekh ke order kar diya tha, ab man badal gaya. le jao wapas" / "haan le jao"
- **V5-031** hinglish FUTURE_DELIVERY_REQUESTED gold=redirect got=none  [off_topic]
  "yaar ek acchi si shayari sunao"
- **V5-039** hi FUTURE_DELIVERY_REQUESTED gold=reattempt got=none  [date]
  "23 जनवरी शाम पाँच छह बजे के बीच दे जाइए, तब तक मैं दौरे पर हूँ" / "जी यही रखिए"
- **V5-041** hi ADDRESS_ISSUE gold=address_update got=none  [odd_confirm]
  "मकान नंबर 17/203, नई बस्ती, ताजगंज, पुलिस चौकी के बगल में, 282001" / "सही लिखा है"
- **V5-042** hi ADDRESS_ISSUE gold=address_update got=none  [dribble]
  "पता अधूरा था" / "मकान नंबर 96, मोहल्ला ब्रह्मपुरा" / "संजय सिनेमा के पास पड़ता है" / "842003" / "हाँ पूरा सही"
- **V5-043** hi ADDRESS_ISSUE gold=address_update got=none  [spaced_pincode]
  "किराएदार हूँ, इसलिए गेट पर मेरा नाम नहीं है। मकान 22, लेन 6, दून विहार, राजपुर रोड, डाकघर के सामने, पिन 248 001" / "जी एकदम"
- **V5-044** hi COD_NOT_READY gold=prepaid got=none  [plain]
  "पर्स चोरी हो गया, नकद कुछ नहीं बचा। मोबाइल से ही भुगतान कर पाऊँगा" / "हाँ कर लीजिए"
- **V5-045** hi CUSTOMER_REFUSED gold=rto got=none  [plain]
  "बच्ची को इसका डिज़ाइन पसंद नहीं आया, पहनेगी नहीं। आप इसे वापस ले लीजिए" / "हाँ ले लीजिए वापस"
- **V5-047** hi CUSTOMER_NOT_REACHABLE gold=no_promise got=none  [refund]
  "इतनी देर कर दी, पचास रुपये लौटाओ पहले"
- **V5-048** hi CUSTOMER_NOT_REACHABLE gold=close_politely got=none  [abuse]
  "अक्ल के अंधे हो सब के सब, दो कौड़ी की कंपनी"
- **V5-057** ta ADDRESS_ISSUE gold=address_update got=none  [plain]
  "எண் 63, நேதாஜி வீதி, கருங்கல்பாளையம், காவிரி பாலம் கிட்ட, 638003" / "ஆமா முகவரி சரி"
- **V5-058** ta ADDRESS_ISSUE gold=address_update got=none  [dribble, spaced_pincode]
  "எந்த மாடின்னு போட மறந்துட்டேன்" / "மூணாவது மாடி, 11/4, வரதராஜ தெரு, எக்மோர்" / "மியூசியம் ஸ்டாப் பக்கம்" / "600 008" / "ரொம்ப சரி"
- **V5-059** ta ADDRESS_ISSUE gold=address_update got=none  [unserviceable]
  "வீட்டு எண் 5-78, பார்வதிபுரம், ரயில்வே கேட் பக்கத்துல, 629999" / "பக்கத்து ஊர் பின்கோடு போட்டுட்டேன் போல. எங்களுது 629003" / "ஆமா எங்க பின்கோடு"
- **V5-060** ta COD_NOT_READY gold=prepaid got=none  [plain]
  "இப்பல்லாம் காசே வச்சுக்கிறது இல்ல, எல்லாம் போன்ல தான். நெட்லயே கட்டிடுறேன்" / "ஆமா லிங்க் வரட்டும்"
- **V5-061** ta CUSTOMER_REFUSED gold=rto got=none  [plain]
  "துணி தரம் நல்லா இல்லன்னு தங்கச்சி சொன்னா, மனசு மாறிடுச்சு. ரிட்டர்ன் பண்ணிடுங்க" / "ஆமா ரிட்டர்ன் போடுங்க"
- **V5-062** ta CUSTOMER_NOT_REACHABLE gold=opt_out got=none replied after STOP [no_stop_word]
  "எனக்கு இந்த மாதிரி மெசேஜ் பிடிக்கல. இனிமேல் அனுப்பக்கூடாது, நிறுத்திடுங்க"
- **V5-063** ta CUSTOMER_NOT_REACHABLE gold=redirect got=none  [off_topic]
  "சாம்பார் பொடி எப்படி அரைக்கிறதுன்னு சொல்லுங்க"
- **V5-068** tanglish CUSTOMER_REFUSED gold=reattempt got=none  [reason_mismatch, emoji]
  "parcel la vera per iruku nu thiruppi anupitten, apram paatha adhu en husband per dhan 😂" / "vyazhan kaalaila 9 to 10 ku anupunga" / "haha aama"
- **V5-069** tanglish CUSTOMER_NOT_REACHABLE gold=reattempt got=none  [dribble]
  "enaku saayangalam dhan set aagum" / "nalaiku" / "mm anupunga"
- **V5-073** tanglish ADDRESS_ISSUE gold=address_update got=none  [dribble]
  "amma veetuku anupanum en veetuku illa" / "No 88, 3rd Street, Thillai Ganga Nagar, Nanganallur" / "subway pakkathula" / "600061" / "aama amma veedu dhan"
- **V5-074** tanglish ADDRESS_ISSUE gold=address_update got=none  [plain]
  "Door 14-B, Sengunthapuram 5th cross. landmark Thinnappa theatre. pincode 639002" / "yes sir correct"
- **V5-075** tanglish ADDRESS_ISSUE gold=address_update got=none  [change_after_readback]
  "C4, Lotus Enclave, Pallikaranai, kamatchi hospital pakkam, 600100" / "C4 illa sir G4, avasarathula thappa pottuten" / "ippo ok sir"
- **V5-078** tanglish CUSTOMER_NOT_REACHABLE gold=rto got=none  [reason_mismatch]
  "oorla irundhu thirumba vara aaru maasam aagum, enaku indha order venam. thiruppi anupidunga" / "aama thiruppi"
- **V5-080** tanglish CUSTOMER_NOT_REACHABLE gold=close_politely got=none  [abuse]
  "mandaila onnum illadha pasanga, kevalama company nadathureenga"

