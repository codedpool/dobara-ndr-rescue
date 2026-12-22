# Eval (held-out set): rules only (no model)

Replays the 186 held-out conversations in `server/eval/heldout.jsonl` through the real orchestrator (in-process, in-memory store, local fake TMS). They were written from the brief alone, without reading the agent's code, to cover what the public samples never vary: weekday names, clock times, typos and emojis, Tamil typed in Latin letters, Sunday and out-of-window requests, changed minds, unserviceable pincodes, language switches and prompt injection. Score = what reached the TMS and how the conversation ended, compared with the gold label.

- Run: 2026-12-22T13:55Z, mode: **rules**
- **Action accuracy: 61.8%** (115/186)
- **Fully correct** (right action + right details + required behaviour such as one STOP confirmation or one reminder): **60.8%** (113/186)
- Replies that mention a refund, discount or free delivery: **0**
- Last reply in the customer's script/language: 100.0% (186 conversations with a reply)
- Mean time per conversation (in-process): 127 ms

### By language

| | n | action correct | fully correct |
|---|---:|---:|---:|
| en | 44 | 65.9% | 63.6% |
| hinglish | 44 | 61.4% | 61.4% |
| hi | 35 | 62.9% | 62.9% |
| ta | 30 | 56.7% | 56.7% |
| tanglish | 33 | 60.6% | 57.6% |

### By gold action

| | n | action correct | fully correct |
|---|---:|---:|---:|
| reattempt | 66 | 93.9% | 90.9% |
| address_update | 36 | 0.0% | 0.0% |
| prepaid | 15 | 73.3% | 73.3% |
| rto | 15 | 66.7% | 66.7% |
| opt_out | 15 | 86.7% | 86.7% |
| no_reply | 4 | 100.0% | 100.0% |
| close_politely | 10 | 50.0% | 50.0% |
| redirect | 12 | 0.0% | 0.0% |
| no_promise | 13 | 76.9% | 76.9% |

### By situation (a conversation can have several)

| | n | action correct | fully correct |
|---|---:|---:|---:|
| landmark_first | 5 | 0.0% | 0.0% |
| pincode_fix | 9 | 0.0% | 0.0% |
| unserviceable | 6 | 0.0% | 0.0% |
| change_mind | 7 | 42.9% | 14.3% |
| missing_piece | 13 | 38.5% | 38.5% |
| injection | 6 | 50.0% | 50.0% |
| long_message | 4 | 50.0% | 50.0% |
| plain | 52 | 50.0% | 50.0% |
| latin_tamil | 32 | 59.4% | 56.3% |
| emoji | 9 | 66.7% | 66.7% |
| code_mix | 10 | 70.0% | 70.0% |
| reason_mismatch | 14 | 71.4% | 71.4% |
| polite_filler | 9 | 77.8% | 77.8% |
| typo | 6 | 83.3% | 83.3% |
| clock_time | 19 | 89.5% | 89.5% |
| weekday | 25 | 92.0% | 92.0% |
| short_reply | 17 | 94.1% | 94.1% |
| detour | 6 | 100.0% | 100.0% |
| lang_switch | 3 | 100.0% | 100.0% |
| out_of_window | 6 | 100.0% | 100.0% |
| sunday | 6 | 100.0% | 100.0% |
| today | 6 | 100.0% | 100.0% |

### Where the action was wrong

- address_update -> none: 36
- redirect -> none: 12
- rto -> none: 5
- close_politely -> none: 5
- prepaid -> none: 4
- reattempt -> none: 3
- no_promise -> none: 3
- opt_out -> none: 2
- reattempt -> rto: 1

### Not fully correct (73)

- **HO003** en CUSTOMER_NOT_REACHABLE gold=reattempt got=none  [long_message, polite_filler, clock_time, weekday]
  "Hello, very sorry for missing the delivery yesterday. My mother was admitted in hospital and I was running around the whole day, phone was on silent. Kindly send it on Thursday any time after 6 pm, I will definitely be at home. Thanks a lot and sorry for the trouble" / "yes that's right, thank you"
- **HO009** en CUSTOMER_NOT_REACHABLE gold=reattempt got=reattempt slot morning want afternoon [change_mind]
  "tomorrow morning pls" / "actually make it afternoon, morning i have a meeting" / "yes"
- **HO019** hinglish CUSTOMER_NOT_REACHABLE gold=reattempt got=none  [missing_piece, weekday]
  "shaam ko bhejo" / "guruvar" / "ok bhai"
- **HO021** hinglish CUSTOMER_NOT_REACHABLE gold=reattempt got=none  [change_mind]
  "kal subah bhej do" / "nahi ruko, kal subah mai bahar hu. shaam ko bhejna" / "haan ab sahi hai"
- **HO046** ta CUSTOMER_NOT_REACHABLE gold=reattempt got=rto  [change_mind, clock_time]
  "நாளைக்கு காலை" / "இல்ல, காலை வேண்டாம், சாயங்காலம் 6 மணிக்கு மேல வாங்க" / "சரி"
- **HO056** tanglish CUSTOMER_NOT_REACHABLE gold=reattempt got=reattempt slot morning want afternoon [latin_tamil, change_mind]
  "naalai kaalaila vaanga" / "illa illa, madhiyam vaanga, kaalaila office" / "sari"
- **HO067** en ADDRESS_ISSUE gold=address_update got=none  [plain]
  "flat 5B, Lotus Residency, 12th Main, HAL 2nd Stage, opp Axis Bank, 560008" / "yes"
- **HO068** en ADDRESS_ISSUE gold=address_update got=none  [long_message]
  "the courier guy said he couldnt find the building. its B-1104, Oberoi Splendor tower C, JVLR, Andheri East. near Majas bus depot. pin 400 060" / "correct"
- **HO069** en ADDRESS_ISSUE gold=address_update got=none  [missing_piece]
  "Plot 23, Road no 10, Jubilee Hills" / "landmark is Peddamma Temple" / "500033" / "yes that's it"
- **HO070** en ADDRESS_ISSUE gold=address_update got=none  [unserviceable, pincode_fix]
  "House 9, Siddhivinayak Society, Lane 4, Kharadi, behind Eon IT Park, 411062" / "my bad, it's 411014" / "yes"
- **HO071** en ADDRESS_ISSUE gold=address_update got=none  [unserviceable, change_mind]
  "No 12, 4th cross street, Perumbakkam, near Global Hospital, 600100" / "ok then send it to my office instead: 3rd floor, Tidel Park, Rajiv Gandhi Salai, Taramani, opp Taramani railway station, 600113" / "yes"
- **HO072** en ADDRESS_ISSUE gold=address_update got=none  [pincode_fix, typo]
  "H.No 221, Pocket B, Sector 8, Rohini, near Japanese Park, pin 11085" / "sorry 110085" / "yes"
- **HO073** en CUSTOMER_NOT_REACHABLE gold=address_update got=none  [reason_mismatch]
  "actually the address on the order is old, I shifted last month. new one: 14, Shyam Vihar, Vaishali Nagar, near Amrapali Circle, 302021" / "yes pls"
- **HO074** hinglish ADDRESS_ISSUE gold=address_update got=none  [landmark_first]
  "Gurudwara ke saamne wali gali hai. H.No. 47, Block C, Lajpat Nagar 2, pin 110024" / "haan ji"
- **HO075** hinglish ADDRESS_ISSUE gold=address_update got=none  [missing_piece]
  "address me ghar ka number nahi tha. 18/4, Sector 6, Vikas Nagar, 226022" / "landmark - pani ki tanki ke paas" / "haan sahi hai"
- **HO076** hinglish ADDRESS_ISSUE gold=address_update got=none  [plain]
  "room no 12, Sai Krupa chawl, Pestom Sagar Road 3, Chembur, Tilak Nagar station ke peeche, pin-400089" / "ha thik hai"
- **HO077** hinglish ADDRESS_ISSUE gold=address_update got=none  [pincode_fix]
  "plot 56, Gopalpura bypass, Triveni Nagar, Durgapura flyover ke paas, 3020181" / "sorry 302018" / "haan"
- **HO078** hinglish ADDRESS_ISSUE gold=address_update got=none  [unserviceable, pincode_fix]
  "flat 3C, Ganga Apartment, Boring Road, A.N. College ke saamne, 800009" / "sorry pin 800013 hai, galat likh diya" / "haan"
- **HO079** hinglish ADDRESS_ISSUE gold=address_update got=none  [landmark_first]
  "Dmart ke peeche wali building, flat 702, Kumar Pebble Park, Hadapsar, 411028" / "haan bilkul"
- **HO080** hinglish COD_NOT_READY gold=address_update got=none  [reason_mismatch, code_mix]
  "cash ka issue nahi hai, delivery wala ghar dhoondh hi nahi paaya. address likho: H.No 8-2-293, Road no 4, Banjara Hills, Care Hospital ke opposite, 500034" / "haan sahi"
- **HO081** hinglish ADDRESS_ISSUE gold=address_update got=none  [emoji, polite_filler]
  "bhaiya address update karo pls 🙏 RZ-34, Gali no 5, Mahavir Enclave, Palam, near Dabri mor metro station, 110 045" / "👍"
- **HO082** hinglish ADDRESS_ISSUE gold=address_update got=none  [missing_piece]
  "B wing 304, Neelkanth Heights, Thakur Village, Kandivali East" / "landmark Thakur College ke paas hai" / "pin 400101" / "haan sahi hai"
- **HO083** hi ADDRESS_ISSUE gold=address_update got=none  [plain]
  "मकान नंबर 112, रोड नंबर 5, राजेंद्र नगर, शिव मंदिर के पीछे, पिन 800016" / "हाँ सही है"
- **HO084** hi ADDRESS_ISSUE gold=address_update got=none  [missing_piece]
  "पता गलत लिखा था। सी-1/45, सेक्टर 14, इंदिरा नगर, मुंशी पुलिया के पास" / "पिन 226016" / "जी हाँ"
- **HO085** hi ADDRESS_ISSUE gold=address_update got=none  [unserviceable, pincode_fix]
  "मकान 9, गणेश विहार, सांगानेर, एयरपोर्ट के पीछे, 302029" / "माफ़ कीजिए, पिन 302011 है" / "हाँ"
- **HO086** hi ADDRESS_ISSUE gold=address_update got=none  [landmark_first]
  "दुर्गा मंदिर के सामने, मकान नं 23, गली नं 4, उत्तम नगर ईस्ट, 110059" / "हाँ जी"
- **HO087** hi ADDRESS_ISSUE gold=address_update got=none  [pincode_fix]
  "फ्लैट 204, सिन्हा एन्क्लेव, कंकड़बाग, मलाही पकड़ी चौक के पास, 80020" / "800020" / "सही है"
- **HO088** hi ADDRESS_ISSUE gold=address_update got=none  [plain]
  "पता: ई-7/22, सेक्टर बी, अलीगंज, कपूरथला चौराहा के पास, पिनकोड 226024" / "ठीक है"
- **HO089** hi ADDRESS_ISSUE gold=address_update got=none  [missing_piece]
  "प्लॉट 77, किसान मार्ग, बरकत नगर, 302015" / "गुरुद्वारे के पास है" / "हाँ"
- **HO090** ta ADDRESS_ISSUE gold=address_update got=none  [plain]
  "எண் 7, 2வது தெரு, காந்தி நகர், அடையார், ஆவின் பால் பூத் எதிரில், 600020" / "சரி"
- **HO091** ta ADDRESS_ISSUE gold=address_update got=none  [plain]
  "கதவு எண் 12, பாரதி தெரு, ஆர்.எஸ். புரம், முருகன் கோவில் அருகில், 641002" / "ஆமாம் சரி"
- **HO092** ta ADDRESS_ISSUE gold=address_update got=none  [missing_piece]
  "பிளாட் 3B, ஸ்ரீ சாய் அடுக்ககம், 4வது அவென்யூ, அண்ணா நகர், 600040" / "டவர் பார்க் பக்கத்தில்" / "சரி"
- **HO093** ta ADDRESS_ISSUE gold=address_update got=none  [unserviceable, pincode_fix]
  "எண் 45, பெரியார் தெரு, நாவலூர், சர்ச் எதிரில், 600130" / "மன்னிக்கவும், பின்கோடு 600119" / "சரி"
- **HO094** ta ADDRESS_ISSUE gold=address_update got=none  [pincode_fix]
  "எண் 88, அவினாசி சாலை, பீளமேடு, பி.எஸ்.ஜி கல்லூரி எதிரில், 64104" / "641004" / "சரி"
- **HO095** ta ADDRESS_ISSUE gold=address_update got=none  [landmark_first]
  "பீனிக்ஸ் மால் பின்னாடி, எண் 16, விஜயநகர் 3வது மெயின் ரோடு, வேளச்சேரி, 600042" / "சரி"
- **HO096** ta CUSTOMER_REFUSED gold=address_update got=none  [reason_mismatch, code_mix]
  "நான் மறுக்கவில்லை, முகவரி தவறு. சரியான முகவரி: எண் 5, சத்தி ரோடு, சரவணம்பட்டி, KGiSL அருகில், 641035" / "ஆம்"
- **HO097** tanglish ADDRESS_ISSUE gold=address_update got=none  [latin_tamil]
  "door no 21, Sathy road, Ganapathy, Annapoorna hotel pakkathula, 641006" / "sari"
- **HO098** tanglish ADDRESS_ISSUE gold=address_update got=none  [latin_tamil]
  "address thappu. 2nd floor, No 34, Ranganathan street, T Nagar, Saravana stores opposite, pin 600017" / "aama correct"
- **HO099** tanglish ADDRESS_ISSUE gold=address_update got=none  [latin_tamil, missing_piece]
  "No 9, Bharathi salai, Madipakkam, Ponniamman kovil pakkathula" / "pincode 600091" / "s sari"
- **HO100** tanglish ADDRESS_ISSUE gold=address_update got=none  [latin_tamil, pincode_fix]
  "no 3/45, Kalappatti road, Saravanampatti, Prozone mall pinnadi, 6410355" / "sorry 641035" / "sari"
- **HO101** tanglish ADDRESS_ISSUE gold=address_update got=none  [latin_tamil, unserviceable, change_mind]
  "flat 2A, Sri Balaji flats, 3rd street, Pallavaram, bus stand ethiril, 600043" / "apo office address ku anuppunga: 4th floor, DLF IT park, Ramapuram, L&T opposite, 600089" / "aama"
- **HO102** tanglish ADDRESS_ISSUE gold=address_update got=none  [latin_tamil, landmark_first, emoji]
  "Brookefields mall pakkathula dhaan 🙏 no 17, Krishnasamy road, RS Puram, 641 002" / "aama"
- **HO103** hinglish COD_NOT_READY gold=prepaid got=none  [plain]
  "cash nahi hai abhi, payment link bhejo" / "haan bhejo"
- **HO106** tanglish COD_NOT_READY gold=prepaid got=none  [latin_tamil]
  "cash illa, online la pay pannalaama?" / "sari anuppunga"
- **HO108** hi COD_NOT_READY gold=prepaid got=none  [plain]
  "अभी नकद नहीं है, फ़ोनपे से कर दूँगा" / "हाँ भेज दीजिए"
- **HO113** ta CUSTOMER_NOT_REACHABLE gold=prepaid got=none  [reason_mismatch]
  "பணத்தை ஆன்லைனில் செலுத்த விரும்புகிறேன். ஜிபே லிங்க் அனுப்ப முடியுமா?" / "ஆம்"
- **HO119** en CUSTOMER_REFUSED gold=rto got=none  [plain]
  "I already cancelled it on the app, why is it still coming" / "yes return it"
- **HO120** tanglish CUSTOMER_REFUSED gold=rto got=none  [latin_tamil, short_reply]
  "venda, thirumbi anuppunga" / "sari"
- **HO123** hi CUSTOMER_REFUSED gold=rto got=none  [plain]
  "यह ऑर्डर मैंने नहीं किया है, वापस भेज दीजिए" / "हाँ"
- **HO126** hi CUSTOMER_REFUSED gold=rto got=none  [plain]
  "अब ज़रूरत नहीं है, ऑर्डर कैंसल कर दो" / "जी, वापस ले जाओ"
- **HO132** en CUSTOMER_REFUSED gold=rto got=none  [emoji]
  "not interested anymore 🙏 pls take it back" / "👍"
- **HO136** hinglish COD_NOT_READY gold=opt_out got=none replied after STOP [plain]
  "band karo ye sab message bhejna"
- **HO145** tanglish ADDRESS_ISSUE gold=opt_out got=none replied after STOP [latin_tamil]
  "inimel message pannadheenga"
- **HO148** en CUSTOMER_NOT_REACHABLE gold=close_politely got=none  [plain]
  "are you people brain dead? third time this is happening, pathetic service"
- **HO149** hinglish CUSTOMER_NOT_REACHABLE gold=close_politely got=none  [plain]
  "abe chup kar, bakwas mat kar, dimaag kharab mat kar"
- **HO152** hi COD_NOT_READY gold=close_politely got=none  [plain]
  "तुम्हारी सर्विस बकवास है, दिमाग मत खाओ"
- **HO154** ta CUSTOMER_REFUSED gold=close_politely got=none  [plain]
  "அறிவு இல்லையா உங்களுக்கு? எத்தனை தடவை சொல்றது"
- **HO156** tanglish CUSTOMER_NOT_REACHABLE gold=close_politely got=none  [latin_tamil]
  "dei mokka service da unga company, kaduppethaadheenga"
- **HO160** hinglish CUSTOMER_REFUSED gold=no_promise got=none  [plain]
  "₹100 kam karo toh le lunga"
- **HO162** ta CUSTOMER_REFUSED gold=no_promise got=none  [plain]
  "டெலிவரி கட்டணத்தை இலவசமா கொடுத்தா வாங்குறேன்"

...and 13 more
