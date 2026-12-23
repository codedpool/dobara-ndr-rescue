# Eval (held-out set): rules only (no model)

Replays the 100 held-out conversations in `server/eval/heldout-v4.jsonl` through the real orchestrator (in-process, in-memory store, local fake TMS). They were written from the brief alone, without reading the agent's code, to cover what the public samples never vary: weekday names, clock times, typos and emojis, Tamil typed in Latin letters, Sunday and out-of-window requests, changed minds, unserviceable pincodes, language switches and prompt injection. Score = what reached the TMS and how the conversation ended, compared with the gold label.

- Run: 2026-12-23T16:41Z, mode: **rules**
- **Action accuracy: 50.0%** (50/100), 95% interval 40.4% to 59.6%
- **Fully correct** (right action + right details + required behaviour such as one STOP confirmation or one reminder): **50.0%** (50/100), 95% interval 40.4% to 59.6%
- **Cost per rescued shipment: ₹1.16** (336 messages at ₹0.142 with GST, 41 rescued)
- Replies that mention a refund, discount or free delivery: **0**
- Last reply in the customer's script/language: 100.0% (100 conversations with a reply)
- Mean time per conversation (in-process): 133 ms

### By language

| | n | action correct | fully correct |
|---|---:|---:|---:|
| en | 20 | 50.0% | 50.0% |
| hinglish | 20 | 50.0% | 50.0% |
| hi | 20 | 55.0% | 55.0% |
| ta | 20 | 35.0% | 35.0% |
| tanglish | 20 | 60.0% | 60.0% |

### By gold action

| | n | action correct | fully correct |
|---|---:|---:|---:|
| reattempt | 50 | 74.0% | 74.0% |
| address_update | 20 | 0.0% | 0.0% |
| prepaid | 7 | 57.1% | 57.1% |
| rto | 7 | 28.6% | 28.6% |
| opt_out | 5 | 60.0% | 60.0% |
| no_reply | 1 | 100.0% | 100.0% |
| close_politely | 3 | 33.3% | 33.3% |
| redirect | 3 | 0.0% | 0.0% |
| no_promise | 4 | 50.0% | 50.0% |

### Confusion matrix

Rows are the right action, columns are what the agent did.

| | reattempt | address_update | prepaid | rto | opt_out | no_reply | close_politely | redirect | no_promise | none | recall |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| reattempt | **37** | . | 1 | . | . | . | 1 | . | . | 11 | 74.0% |
| address_update | . | . | 1 | . | . | . | . | . | . | 19 | 0.0% |
| prepaid | . | . | **4** | . | . | . | . | . | . | 3 | 57.1% |
| rto | . | . | . | **2** | . | . | . | . | . | 5 | 28.6% |
| opt_out | . | . | . | . | **3** | . | . | . | . | 2 | 60.0% |
| no_reply | . | . | . | . | . | **1** | . | . | . | . | 100.0% |
| close_politely | . | . | . | . | . | . | **1** | . | . | 2 | 33.3% |
| redirect | . | . | . | . | . | . | . | . | . | 3 | 0.0% |
| no_promise | . | . | . | . | . | . | . | . | **2** | 2 | 50.0% |
| precision | 100.0% | n/a | 66.7% | 100.0% | 100.0% | 100.0% | 50.0% | n/a | 100.0% | 0.0% | |


### By situation (a conversation can have several)

| | n | action correct | fully correct |
|---|---:|---:|---:|
| change_after_readback | 1 | 0.0% | 0.0% |
| discount | 2 | 0.0% | 0.0% |
| emoji | 2 | 0.0% | 0.0% |
| festival | 1 | 0.0% | 0.0% |
| floor | 1 | 0.0% | 0.0% |
| hostel | 2 | 0.0% | 0.0% |
| new_address | 1 | 0.0% | 0.0% |
| not_ordered | 1 | 0.0% | 0.0% |
| off_topic | 3 | 0.0% | 0.0% |
| out_of_window | 1 | 0.0% | 0.0% |
| regional_english | 1 | 0.0% | 0.0% |
| regional_number | 2 | 0.0% | 0.0% |
| size | 1 | 0.0% | 0.0% |
| spaced_pincode | 1 | 0.0% | 0.0% |
| unserviceable | 4 | 0.0% | 0.0% |
| village | 1 | 0.0% | 0.0% |
| wrong_item | 1 | 0.0% | 0.0% |
| reason_mismatch | 10 | 20.0% | 20.0% |
| plain | 4 | 25.0% | 25.0% |
| abuse | 3 | 33.3% | 33.3% |
| dribble | 13 | 46.2% | 46.2% |
| short_reply | 2 | 50.0% | 50.0% |
| typo | 2 | 50.0% | 50.0% |
| no_stop_word | 5 | 60.0% | 60.0% |
| odd_confirm | 5 | 60.0% | 60.0% |
| question | 5 | 60.0% | 60.0% |
| weekday | 17 | 64.7% | 64.7% |
| code_mix | 3 | 66.7% | 66.7% |
| today | 6 | 66.7% | 66.7% |
| change_mind | 4 | 75.0% | 75.0% |
| cash_later | 5 | 80.0% | 80.0% |
| event_time | 5 | 80.0% | 80.0% |
| clock_time | 12 | 83.3% | 83.3% |
| third_party | 6 | 83.3% | 83.3% |
| casual | 1 | 100.0% | 100.0% |
| coupon | 1 | 100.0% | 100.0% |
| date | 2 | 100.0% | 100.0% |
| event_date | 2 | 100.0% | 100.0% |
| refund | 1 | 100.0% | 100.0% |
| relative | 3 | 100.0% | 100.0% |
| silent | 1 | 100.0% | 100.0% |
| sunday | 1 | 100.0% | 100.0% |
| year_end | 1 | 100.0% | 100.0% |

### Not fully correct (50)

- **V4-004** en CUSTOMER_REFUSED gold=reattempt got=none  [reason_mismatch, weekday]
  "I said no bcoz he wanted me to walk down to the main road in the rain. parcel i still want" / "wednesday 1.30 pm, at my door pls" / "agreed"
- **V4-007** en CUSTOMER_NOT_REACHABLE gold=reattempt got=prepaid  [question, event_time]
  "will the same guy come? he was very polite" / "good. thursday, once my online class is over at 6 pm" / "yes thx"
- **V4-008** en FUTURE_DELIVERY_REQUESTED gold=reattempt got=none  [regional_english, dribble]
  "Either wed or thu is fine with me" / "lets fix thu then, forenoon" / "right"
- **V4-011** en ADDRESS_ISSUE gold=address_update got=none  [dribble, spaced_pincode]
  "Its a bungalow not a flat. Bungalow 5, Sindh Society, Aundh" / "Opposite Bremen Chowk" / "411 007" / "Thats the one"
- **V4-012** en ADDRESS_ISSUE gold=address_update got=none  [floor]
  "There are two A-17s in our colony thats why the confusion. mine is A-17, Second Floor, Soami Nagar South, right behind the Arya Samaj Mandir, PIN 110017" / "yes this one"
- **V4-013** en ADDRESS_ISSUE gold=address_update got=none  [regional_number]
  "TC 14/2053, Vrindavan Lane, Vazhuthacaud. womens college is the landmark. 695014" / "yes good"
- **V4-014** en CUSTOMER_NOT_REACHABLE gold=address_update got=none  [reason_mismatch]
  "your label has the wrong tower, he went to 8 and i am in 3" / "1904, Tower 3, Runwal Forests, LBS Marg, Kanjurmarg West. nearest thing is Huma Mall. 400078" / "Yes"
- **V4-016** en FUTURE_DELIVERY_REQUESTED gold=rto got=none  [reason_mismatch]
  "It was a birthday gift and the birthday is over. No use now, please take it back to the seller" / "Yes I'm sure"
- **V4-017** en CUSTOMER_REFUSED gold=rto got=none  [not_ordered]
  "My ex ordered this to my address, its not mine and I'm not accepting it" / "send it back" / "yeah"
- **V4-020** en CUSTOMER_NOT_REACHABLE gold=redirect got=none  [off_topic]
  "which is better for upsc coaching, delhi or hyderabad?"
- **V4-024** hinglish CUSTOMER_NOT_REACHABLE gold=reattempt got=close_politely  [today, emoji, typo]
  "kutta khula tha gate pe to wo darr ke chala gaya 😂" / "ab bandh diya hai. aj sham 7 bje phir bhejo" / "ha"
- **V4-031** hinglish ADDRESS_ISSUE gold=address_update got=none  [plain]
  "Tower ka naam reh gaya tha. Flat 1102, Tower T-9, Nirala Estate, Greater Noida West, char murti chowk ke paas, 201306" / "haan ekdum sahi"
- **V4-032** hinglish ADDRESS_ISSUE gold=address_update got=none  [dribble, regional_number]
  "127/384, W-1 Block, Saket Nagar" / "deep cinema ke paas hi hai" / "208014" / "haan ji likh lo"
- **V4-033** hinglish CUSTOMER_NOT_REACHABLE gold=address_update got=prepaid  [reason_mismatch, hostel]
  "ab mai hostel me rehta hu. Room 212, Hostel 4, MANIT campus, Link Road 3. mata mandir chauraha pass me hai. 462003" / "bilkul sahi"
- **V4-034** hinglish ADDRESS_ISSUE gold=address_update got=none  [unserviceable]
  "Qtr no 2145, Sector 4C, Bokaro Steel City, city centre ke paas, 827999" / "acha to 827004 daal ke dekho, aadhar pe yahi likha hai" / "ha wahi"
- **V4-035** hinglish COD_NOT_READY gold=prepaid got=none  [emoji]
  "biwi bahar gayi hai aur wallet uske paas hai 😅 net banking chalega?" / "haan kar do usi se"
- **V4-036** hinglish CUSTOMER_REFUSED gold=prepaid got=none  [reason_mismatch]
  "bola usne ki card machine nahi hai. mujhe cash dena pasand nahi, online bhugtan karwa do" / "ji kar dijiye"
- **V4-037** hinglish CUSTOMER_NOT_REACHABLE gold=rto got=none  [reason_mismatch]
  "bedsheet ka size check kiya, hamare bed me fit nahi hogi. wapsi karwa do" / "haan wapsi"
- **V4-038** hinglish CUSTOMER_NOT_REACHABLE gold=opt_out got=none replied after STOP [no_stop_word]
  "message bhejna bilkul band kardo mere number pe, block kar raha hu"
- **V4-040** hinglish CUSTOMER_REFUSED gold=no_promise got=none  [discount]
  "mere dost ko 10% off mila tha isi pe, mujhe bhi do"
- **V4-050** hi CUSTOMER_NOT_REACHABLE gold=reattempt got=none  [weekday, dribble]
  "आपका लड़का बोला कि गाड़ी आगे नहीं जाएगी, सड़क खुदी है। अब सड़क बन गई है" / "गुरुवार चलेगा हमको" / "दिन में एक से तीन के बीच" / "जी भेज दीजिए"
- **V4-051** hi ADDRESS_ISSUE gold=address_update got=none  [plain]
  "भवन संख्या 88/2, तिलक नगर, अल्लापुर। पास में लेबर चौराहा है। पिन 211006" / "हाँ यही सही पता है"
- **V4-052** hi ADDRESS_ISSUE gold=address_update got=none  [village, dribble]
  "टोला का नाम जोड़ना है" / "मकान नं 29, पूरब टोला, ग्राम पिपराइच" / "पंचायत भवन के ठीक सामने" / "273152" / "जी बिल्कुल सही"
- **V4-053** hi ADDRESS_ISSUE gold=address_update got=none  [change_after_readback]
  "ए-5/77, पश्चिम विहार, ज्वाला हेड़ी मार्केट के पास, 110063" / "ए-5 नहीं, ए-6 है। ए-6/77" / "हाँ ये वाला"
- **V4-054** hi ADDRESS_ISSUE gold=address_update got=none  [unserviceable]
  "हाउस नंबर 40, सूर्या कॉलोनी, बैरागढ़, झूलेलाल मंदिर के पास, 462999" / "डाकघर वाले 462030 बताते हैं, वो लिखिए" / "हाँ लिख दीजिए"
- **V4-055** hi COD_NOT_READY gold=prepaid got=none  [third_party]
  "बेटा बाहर रहता है, वही मोबाइल से पैसे भर देगा। लिंक यहीं भेज दो" / "हाँ बेटा भेजो"
- **V4-056** hi CUSTOMER_REFUSED gold=rto got=none  [wrong_item]
  "मैंने तो नीला रंग मँगाया था, बैग पर हरा लिखा है। मुझे नहीं लेना, लौटा दीजिए" / "हाँ लौटाइए"
- **V4-059** hi CUSTOMER_NOT_REACHABLE gold=close_politely got=none  [abuse]
  "बदतमीज़ और कामचोर लोग भर रखे हैं, लानत है तुम पर"
- **V4-060** hi CUSTOMER_NOT_REACHABLE gold=redirect got=none  [off_topic]
  "गेहूँ का सरकारी भाव क्या चल रहा है"
- **V4-062** ta FUTURE_DELIVERY_REQUESTED gold=reattempt got=none  [weekday, odd_confirm]
  "செவ்வாய் முழுக்க தேர்வு இருக்கு. புதன் காலைல பத்தரை மணிக்கு அனுப்புங்க" / "கண்டிப்பா"
- **V4-063** ta CUSTOMER_NOT_REACHABLE gold=reattempt got=none  [today, clock_time]
  "வாட்ச்மேன் கிட்ட குடுத்திருக்கலாமே" / "இன்னைக்கு நைட் ஏழரை மணிக்கு வந்தா நானே வாங்கிக்குவேன்" / "சரி வரட்டும்"
- **V4-065** ta COD_NOT_READY gold=reattempt got=none  [cash_later, weekday]
  "சீட்டு பணம் புதன்கிழமை வரும். அன்னைக்கு சாயங்காலம் ஆறு மணிக்கு வந்தா பணம் ரெடி" / "சரிம்மா"
- **V4-067** ta CUSTOMER_NOT_REACHABLE gold=reattempt got=none  [weekday, festival]
  "நாளைக்கு பொங்கலுக்கு சொந்த ஊருக்கு போறோம். சனிக்கிழமை காலைல 11 மணிக்கு குடுங்க, வந்துடுவோம்" / "நல்லது சரி"
- **V4-068** ta FUTURE_DELIVERY_REQUESTED gold=reattempt got=none  [change_mind, weekday]
  "இன்னைக்கு மதியம் முடியுமா?" / "இல்ல வேண்டாம், இன்னைக்கு அவசரமா வெளிய போறேன். வியாழன் மதியம் மாத்திக்கோங்க" / "ஓகேங்க"
- **V4-071** ta ADDRESS_ISSUE gold=address_update got=none  [dribble]
  "கதவிலக்கம் 56, வடக்கு ரத வீதி, பாளையங்கோட்டை" / "சவேரியார் கல்லூரி பக்கம்" / "627002" / "ஆமா சரியான முகவரி"
- **V4-072** ta ADDRESS_ISSUE gold=address_update got=none  [code_mix]
  "பிளாக் 7, வீடு 43, TNHB காலனி, வில்லிவாக்கம், சிட்கோ நகர் சிக்னல் அருகே, 600049" / "சரியா சொன்னீங்க"
- **V4-073** ta CUSTOMER_NOT_REACHABLE gold=address_update got=none  [reason_mismatch, hostel]
  "இப்போ வேற இடத்துல தங்கி படிக்கிறேன். அறை 308, பெண்கள் விடுதி B பிளாக், காட்பாடி" / "விடுதிக்கு எதிர்ல ஆவின் பூத் இருக்கு, 632014" / "ஆமா இது தான் என் ரூம்"
- **V4-074** ta ADDRESS_ISSUE gold=address_update got=none  [unserviceable]
  "எண் 31, மானோஜிப்பட்டி ரோடு, மாரியம்மன் கோயில் அருகில், 613999" / "பழைய ரசீதுல 613004 இருக்கு, அதை போடுங்க" / "ஆமா அது தான்"
- **V4-077** ta CUSTOMER_REFUSED gold=rto got=none  [size]
  "அளவு சின்னதா இருக்கும்னு ரிவ்யூ பாத்தேன், எனக்கு செட் ஆகாது. ரிட்டர்ன் எடுத்துக்கோங்க" / "ஆமாம் ரிட்டர்ன்"
- **V4-078** ta CUSTOMER_NOT_REACHABLE gold=opt_out got=none replied after STOP [no_stop_word]
  "தயவு செஞ்சு இனி எனக்கு எந்த தகவலும் அனுப்ப வேண்டாம், என் நம்பரை நீக்குங்க"
- **V4-079** ta COD_NOT_READY gold=no_promise got=none  [discount]
  "போன தடவை கூப்பன் குடுத்தீங்க, இந்த தடவையும் 10% குறைங்க"
- **V4-080** ta CUSTOMER_NOT_REACHABLE gold=close_politely got=none  [abuse]
  "திருட்டு பசங்க, மானம் கெட்ட கம்பெனி"
- **V4-081** tanglish CUSTOMER_NOT_REACHABLE gold=reattempt got=none  [clock_time, odd_confirm]
  "bike la poitu irundhen adhan edukala" / "nalaiku kaalaila 11 manikulla kudutha nalladhu" / "hmm sari pa"
- **V4-089** tanglish CUSTOMER_NOT_REACHABLE gold=reattempt got=none  [question, short_reply]
  "thirumba vandha delivery charge extra iruka?" / "sari paravala. nalaiku saapadu mudinjadhum 1.30 ku vandhuda sollunga" / "k"
- **V4-090** tanglish FUTURE_DELIVERY_REQUESTED gold=reattempt got=none  [out_of_window]
  "innum oru maasam kalichu anupunga" / "avlo naal mudiyadha, seri nalaikey kaalaila kudutharunga 9 to 10" / "aama nalaiku"
- **V4-091** tanglish ADDRESS_ISSUE gold=address_update got=none  [plain]
  "D.No 4/215-A, Kumaran Colony, Pushpa theatre kitta, 641602" / "mm correct address"
- **V4-092** tanglish ADDRESS_ISSUE gold=address_update got=none  [dribble]
  "flat number maaripochu, B6 ku badhila D6 nu iruku" / "full ah solren: B6, Jains Ashok Apartments, Arcot Road, Virugambakkam" / "AVM studio pakkam, 600092" / "ippo perfect"
- **V4-093** tanglish CUSTOMER_NOT_REACHABLE gold=address_update got=none  [reason_mismatch]
  "ippo Pondy ku vandhuten, andha address la yaarum illa. 23, Suffren Street, White Town, light house kitta, 605001" / "aama ange dhan"
- **V4-094** tanglish ADDRESS_ISSUE gold=address_update got=none  [unserviceable, new_address]
  "thottathu veedu, SF No 118, Sirumalai Pudur, check post kitta, 624999" / "apdina town la en kadaiku anupunga. Shop 12, Big Bazaar Street, clock tower opposite, 624001" / "aama kadaila kudunga"
- **V4-099** tanglish CUSTOMER_NOT_REACHABLE gold=redirect got=none  [off_topic]
  "thala padam ticket book panna mudiyuma inga"

