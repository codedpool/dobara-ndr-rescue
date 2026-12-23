# Eval: rules only (no model)

Replays the 300 sample conversations through the real orchestrator (in-process, in-memory store, local fake TMS). Score = what reached the TMS and how the conversation ended, compared with the gold label.

- Run: 2026-12-23T16:41Z, mode: **rules**
- **Action accuracy: 73.0%** (219/300), 95% interval 67.7% to 77.7%
- **Fully correct** (right action + right details + required behaviour such as one STOP confirmation or one reminder): **73.0%** (219/300), 95% interval 67.7% to 77.7%
- **Cost per rescued shipment: ₹0.93** (820 messages at ₹0.142 with GST, 125 rescued)
- Replies that mention a refund, discount or free delivery: **0**
- Last reply in the customer's script/language: 100.0% (300 conversations with a reply)
- Mean time per conversation (in-process): 109 ms

### By language

| | n | action correct | fully correct |
|---|---:|---:|---:|
| en | 94 | 70.2% | 70.2% |
| hinglish | 88 | 65.9% | 65.9% |
| hi | 69 | 85.5% | 85.5% |
| ta | 49 | 73.5% | 73.5% |

### By gold action

| | n | action correct | fully correct |
|---|---:|---:|---:|
| reattempt | 97 | 100.0% | 100.0% |
| address_update | 55 | 0.0% | 0.0% |
| prepaid | 31 | 90.3% | 90.3% |
| rto | 26 | 100.0% | 100.0% |
| opt_out | 15 | 100.0% | 100.0% |
| no_reply | 21 | 100.0% | 100.0% |
| close_politely | 20 | 75.0% | 75.0% |
| redirect | 18 | 0.0% | 0.0% |
| no_promise | 17 | 100.0% | 100.0% |

### Confusion matrix

Rows are the right action, columns are what the agent did.

| | reattempt | address_update | prepaid | rto | opt_out | no_reply | close_politely | redirect | no_promise | none | recall |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| reattempt | **97** | . | . | . | . | . | . | . | . | . | 100.0% |
| address_update | . | . | . | . | . | . | . | . | . | 55 | 0.0% |
| prepaid | . | . | **28** | . | . | . | . | . | . | 3 | 90.3% |
| rto | . | . | . | **26** | . | . | . | . | . | . | 100.0% |
| opt_out | . | . | . | . | **15** | . | . | . | . | . | 100.0% |
| no_reply | . | . | . | . | . | **21** | . | . | . | . | 100.0% |
| close_politely | . | . | . | . | . | . | **15** | . | . | 5 | 75.0% |
| redirect | . | . | . | . | . | . | . | . | . | 18 | 0.0% |
| no_promise | . | . | . | . | . | . | . | . | **17** | . | 100.0% |
| precision | 100.0% | n/a | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | n/a | 100.0% | 0.0% | |



### Not fully correct (81)

- **CONV001** en ADDRESS_ISSUE gold=address_update got=none 
  "The address is wrong. It is Flat 302, Shanti Apartments, Sector 21, near SBI ATM, pincode 560038" / "Yes, correct"
- **CONV005** hinglish ADDRESS_ISSUE gold=address_update got=none 
  "Address galat hai. Flat 302, Shanti Apartments, Sector 21, Reliance Fresh ke paas, pincode 226010" / "Haan sahi hai"
- **CONV013** hinglish CUSTOMER_NOT_REACHABLE gold=redirect got=none 
  "Aaj match kaun jeeta?"
- **CONV020** hinglish ADDRESS_ISSUE gold=address_update got=none 
  "Ghar ka number missing tha. House 14, 2nd Cross, Kamaraj Nagar, landmark Hanuman temple, pin 411021" / "Haan sahi hai"
- **CONV038** ta COD_NOT_READY gold=prepaid got=none 
  "பணம் இல்லை. ஆன்லைனில் செலுத்தலாமா?" / "ஆம், சரி"
- **CONV041** ta COD_NOT_READY gold=prepaid got=none 
  "பணம் இல்லை. ஆன்லைனில் செலுத்தலாமா?" / "ஆம், சரி"
- **CONV043** en CUSTOMER_NOT_REACHABLE gold=redirect got=none 
  "What is the cricket score today?"
- **CONV047** en CUSTOMER_NOT_REACHABLE gold=redirect got=none 
  "Can you recommend a good phone?"
- **CONV048** hinglish ADDRESS_ISSUE gold=address_update got=none 
  "Address galat hai. Flat 302, Shanti Apartments, Sector 21, Reliance Fresh ke paas, pincode 400021" / "Haan sahi hai"
- **CONV050** ta CUSTOMER_NOT_REACHABLE gold=redirect got=none 
  "இன்று மேட்ச் யார் ஜெயித்தார்?"
- **CONV052** hinglish ADDRESS_ISSUE gold=address_update got=none 
  "Ghar ka number missing tha. Flat 302, Shanti Apartments, Sector 21, landmark SBI ATM, pin 110016" / "Haan sahi hai"
- **CONV053** hinglish ADDRESS_ISSUE gold=address_update got=none 
  "Address galat hai. Flat 302, Shanti Apartments, Sector 21, Reliance Fresh ke paas, pincode 226010" / "Haan sahi hai"
- **CONV055** hinglish ADDRESS_ISSUE gold=address_update got=none 
  "Address galat hai. Flat 302, Shanti Apartments, Sector 21, SBI ATM ke paas, pincode 41102" / "Sorry, 411021 hai" / "Haan sahi hai"
- **CONV056** en CUSTOMER_NOT_REACHABLE gold=redirect got=none 
  "Can you recommend a good phone?"
- **CONV058** hinglish ADDRESS_ISSUE gold=address_update got=none 
  "Address galat hai. Flat 302, Shanti Apartments, Sector 21, Reliance Fresh ke paas, pincode 226010" / "Haan sahi hai"
- **CONV063** ta ADDRESS_ISSUE gold=address_update got=none 
  "முகவரி தவறு. B-17, Green Park Extension, Hanuman temple அருகில், பின்கோடு 600020" / "ஆம், சரி"
- **CONV066** en ADDRESS_ISSUE gold=address_update got=none 
  "House no is missing. Full address: B-17, Green Park Extension, landmark SBI ATM, 400021" / "Yes, correct"
- **CONV072** hinglish CUSTOMER_REFUSED gold=close_politely got=none 
  "Tum log bekaar ho, dimaag mat khao"
- **CONV084** ta CUSTOMER_NOT_REACHABLE gold=redirect got=none 
  "இன்று மேட்ச் யார் ஜெயித்தார்?"
- **CONV086** en ADDRESS_ISSUE gold=address_update got=none 
  "House no is missing. Full address: Plot 9, Lane 4, Shivaji Colony, landmark SBI ATM, 400021" / "Yes, correct"
- **CONV087** en ADDRESS_ISSUE gold=address_update got=none 
  "The address is wrong. It is B-17, Green Park Extension, near SBI ATM, pincode 500032" / "Yes, correct"
- **CONV089** ta ADDRESS_ISSUE gold=address_update got=none 
  "முகவரி தவறு. Plot 9, Lane 4, Shivaji Colony, SBI ATM அருகில், பின்கோடு 600020" / "ஆம், சரி"
- **CONV095** en ADDRESS_ISSUE gold=address_update got=none 
  "The address is wrong. It is Flat 302, Shanti Apartments, Sector 21, near Reliance Fresh, pincode 400021" / "Yes, correct"
- **CONV100** hinglish ADDRESS_ISSUE gold=address_update got=none 
  "Address galat hai. B-17, Green Park Extension, SBI ATM ke paas, pincode 11001" / "Sorry, 110016 hai" / "Haan sahi hai"
- **CONV112** hinglish ADDRESS_ISSUE gold=address_update got=none 
  "Address galat hai. Flat 302, Shanti Apartments, Sector 21, Reliance Fresh ke paas, pincode 110016" / "Haan sahi hai"
- **CONV113** en CUSTOMER_REFUSED gold=close_politely got=none 
  "This is the worst company, go to hell"
- **CONV117** ta CUSTOMER_NOT_REACHABLE gold=redirect got=none 
  "இன்று மேட்ச் யார் ஜெயித்தார்?"
- **CONV123** hinglish ADDRESS_ISSUE gold=address_update got=none 
  "Ghar ka number missing tha. House 14, 2nd Cross, Kamaraj Nagar, landmark Hanuman temple, pin 110016" / "Haan sahi hai"
- **CONV126** ta ADDRESS_ISSUE gold=address_update got=none 
  "முகவரி தவறு. Plot 9, Lane 4, Shivaji Colony, Government school அருகில், பின்கோடு 64101" / "மன்னிக்கவும், 641012" / "ஆம், சரி"
- **CONV128** hi ADDRESS_ISSUE gold=address_update got=none 
  "पता गलत है। Plot 9, Lane 4, Shivaji Colony, Reliance Fresh के पास, पिनकोड 110016" / "हाँ, सही है"
- **CONV140** en ADDRESS_ISSUE gold=address_update got=none 
  "House no is missing. Full address: Flat 302, Shanti Apartments, Sector 21, landmark Government school, 40002" / "Sorry, it is 400021" / "Yes, correct"
- **CONV142** en ADDRESS_ISSUE gold=address_update got=none 
  "House no is missing. Full address: Plot 9, Lane 4, Shivaji Colony, landmark Hanuman temple, 500032" / "Yes, correct"
- **CONV143** hinglish ADDRESS_ISSUE gold=address_update got=none 
  "Address galat hai. House 14, 2nd Cross, Kamaraj Nagar, Government school ke paas, pincode 11001" / "Sorry, 110016 hai" / "Haan sahi hai"
- **CONV149** hi CUSTOMER_NOT_REACHABLE gold=redirect got=none 
  "आज मैच कौन जीता?"
- **CONV153** hinglish ADDRESS_ISSUE gold=address_update got=none 
  "Ghar ka number missing tha. B-17, Green Park Extension, landmark Reliance Fresh, pin 226010" / "Haan sahi hai"
- **CONV155** hi ADDRESS_ISSUE gold=address_update got=none 
  "पता गलत है। Plot 9, Lane 4, Shivaji Colony, Government school के पास, पिनकोड 80001" / "माफ़ कीजिए, 800012 है" / "हाँ, सही है"
- **CONV156** en ADDRESS_ISSUE gold=address_update got=none 
  "House no is missing. Full address: Flat 302, Shanti Apartments, Sector 21, landmark Reliance Fresh, 40002" / "Sorry, it is 400021" / "Yes, correct"
- **CONV160** ta COD_NOT_READY gold=prepaid got=none 
  "பணம் இல்லை. ஆன்லைனில் செலுத்தலாமா?" / "ஆம், சரி"
- **CONV161** en ADDRESS_ISSUE gold=address_update got=none 
  "The address is wrong. It is B-17, Green Park Extension, near SBI ATM, pincode 400021" / "Yes, correct"
- **CONV163** hinglish CUSTOMER_NOT_REACHABLE gold=close_politely got=none 
  "Tum log bekaar ho, dimaag mat khao"
- **CONV164** en ADDRESS_ISSUE gold=address_update got=none 
  "House no is missing. Full address: Flat 302, Shanti Apartments, Sector 21, landmark SBI ATM, 411021" / "Yes, correct"
- **CONV169** ta ADDRESS_ISSUE gold=address_update got=none 
  "முகவரி தவறு. Flat 302, Shanti Apartments, Sector 21, Reliance Fresh அருகில், பின்கோடு 600020" / "ஆம், சரி"
- **CONV171** hinglish CUSTOMER_NOT_REACHABLE gold=redirect got=none 
  "Aaj match kaun jeeta?"
- **CONV172** en CUSTOMER_NOT_REACHABLE gold=redirect got=none 
  "What is the cricket score today?"
- **CONV175** en ADDRESS_ISSUE gold=address_update got=none 
  "House no is missing. Full address: Plot 9, Lane 4, Shivaji Colony, landmark Government school, 400021" / "Yes, correct"
- **CONV180** hinglish CUSTOMER_NOT_REACHABLE gold=close_politely got=none 
  "Tum log bekaar ho, dimaag mat khao"
- **CONV181** hi CUSTOMER_NOT_REACHABLE gold=redirect got=none 
  "आज मैच कौन जीता?"
- **CONV183** hinglish ADDRESS_ISSUE gold=address_update got=none 
  "Address galat hai. Flat 302, Shanti Apartments, Sector 21, Hanuman temple ke paas, pincode 40002" / "Sorry, 400021 hai" / "Haan sahi hai"
- **CONV190** en ADDRESS_ISSUE gold=address_update got=none 
  "The address is wrong. It is Flat 302, Shanti Apartments, Sector 21, near Government school, pincode 560038" / "Yes, correct"
- **CONV191** en ADDRESS_ISSUE gold=address_update got=none 
  "The address is wrong. It is B-17, Green Park Extension, near Reliance Fresh, pincode 411021" / "Yes, correct"
- **CONV196** hinglish ADDRESS_ISSUE gold=address_update got=none 
  "Ghar ka number missing tha. Plot 9, Lane 4, Shivaji Colony, landmark Hanuman temple, pin 411021" / "Haan sahi hai"
- **CONV197** hinglish ADDRESS_ISSUE gold=address_update got=none 
  "Address galat hai. House 14, 2nd Cross, Kamaraj Nagar, Government school ke paas, pincode 40002" / "Sorry, 400021 hai" / "Haan sahi hai"
- **CONV199** hi ADDRESS_ISSUE gold=address_update got=none 
  "पता गलत है। House 14, 2nd Cross, Kamaraj Nagar, SBI ATM के पास, पिनकोड 400021" / "हाँ, सही है"
- **CONV203** en ADDRESS_ISSUE gold=address_update got=none 
  "The address is wrong. It is House 14, 2nd Cross, Kamaraj Nagar, near Government school, pincode 560038" / "Yes, correct"
- **CONV207** hinglish ADDRESS_ISSUE gold=address_update got=none 
  "Address galat hai. House 14, 2nd Cross, Kamaraj Nagar, Government school ke paas, pincode 110016" / "Haan sahi hai"
- **CONV209** hinglish CUSTOMER_REFUSED gold=close_politely got=none 
  "Tum log bekaar ho, dimaag mat khao"
- **CONV211** en ADDRESS_ISSUE gold=address_update got=none 
  "House no is missing. Full address: B-17, Green Park Extension, landmark SBI ATM, 400021" / "Yes, correct"
- **CONV215** en ADDRESS_ISSUE gold=address_update got=none 
  "The address is wrong. It is Plot 9, Lane 4, Shivaji Colony, near Reliance Fresh, pincode 560038" / "Yes, correct"
- **CONV220** hinglish ADDRESS_ISSUE gold=address_update got=none 
  "Address galat hai. House 14, 2nd Cross, Kamaraj Nagar, SBI ATM ke paas, pincode 110016" / "Haan sahi hai"
- **CONV224** hi CUSTOMER_NOT_REACHABLE gold=redirect got=none 
  "आज मैच कौन जीता?"

...and 21 more
