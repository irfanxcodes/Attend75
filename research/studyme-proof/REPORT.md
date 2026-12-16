# StudyMe adaptive compiler: first proof

## Scope

This proof used two existing sources without changing production:

- Theory: **Group Theory and Process**, 21 pages (`ob5.pdf`).
- Numerical: **Investment Criteria and NPV**, pages 589–602 of `fm.pdf`.

It tested source extraction, OCR/vision, adaptive topic maps, material-emphasis ranking, topic explanations and deterministic numerical verification. The reference maps are provisional human annotations for this proof, not claims about examination probability.

## 1. Current StudyMe baseline

The production extractor was run unchanged on both sources.

### Theory baseline

- Took 105 seconds and made a retry.
- Produced 12 flat concepts rather than a chapter hierarchy.
- Reported only **45.5% heading coverage**, even though most major topics appeared.
- Its citations are shifted by one page because the PDF backend page number is incremented again.
- It generated misconceptions and exam questions that are not present in the source.

### NPV baseline

- Took 150 seconds.
- Pages 591–593 have no native PDF text, so the current parser entirely missed the NPV definition, full formula, variable meanings, problem statement and cash-flow timeline.
- Despite missing those pages, its heading metric reported **100% coverage** because it only scored headings the parser happened to find.
- It converted the initial investment into **10,000,000**, then subtracted **1,000,000** in the steps.
- It copied the source's incorrect year-5 present value and incorrect total, and marked the resulting sequence as a solved example.
- It cited pages relative to the extracted subset, not the actual source PDF.

This confirms the user's complaint: the current output can look complete while missing the defining source pages and publishing inconsistent arithmetic.

## 2. OCR and visual extraction

Pages 591–593 visibly contain content but return zero native text.

| Engine | Proof score | Result | Runtime |
|---|---:|---|---:|
| Gemini 3.8 Flash vision | 100.0 | Preserved formula, currency, fields and timeline | 115.17 s |
| Gemini Flash-Lite vision | 90.9 | Preserved formula and values; one extra comma and less spatial detail | 5.06 s |
| EasyOCR | 36.4 | Read ordinary text but lost ₹, damaged formula and missed timeline positions | 99.19 s |
| Basic PaddleOCR | 27.3 | Faster on plain text but lost ₹/formula; failed on timeline page in this runtime | 21.35 s for 2 pages |

The source itself contains an important inconsistency. Pages 592 and 593 state an initial investment of ₹1,00,000, while page 596 subtracts ₹10,00,000. Gemini vision transcribed this faithfully rather than silently changing it.

**Decision:** use native extraction first, Flash-Lite vision for textless/visually structured pages, and Gemini 3.8 only when confidence checks fail. EasyOCR can be a last local fallback. Basic PaddleOCR is not sufficient here. Full PP-StructureV3 still needs a fair Linux x86 test; the present Mac runtime is not representative, and official PaddlePaddle Linux ARM wheels are unavailable for an Oracle A1 deployment.

## 3. Chapter-map model bake-off

Each model received the same source text and adaptive-map prompt. Each source/model combination was attempted three times where practical. Scores are internal diagnostics against the provisional references, not general benchmarks.

| Model | Usable / attempts | Schema-valid | Mean usable score | Mean successful latency |
|---|---:|---:|---:|---:|
| Gemini 3.8 Flash | 4 / 6 | 4 / 6 | 94.3 | 85.8 s |
| Gemini Flash-Lite | 5 / 6 | 4 / 6 | 92.0 | 11.2 s |
| Groq GPT-OSS 120B | 6 / 6 | 6 / 6 | 83.6 | 9.4 s |
| Gemini 4 Hydrogen | 0 / 3 | 0 / 3 | — | all real prompts returned 503 |

### What the models did well

- All usable outputs found the major theory and numerical topics.
- Gemini models generally produced the most sensible representation plans.
- Gemini 3.8 detected the initial-investment contradiction in both successful NPV runs.
- Gemini 3.8 produced stable theory structure even when it split or merged subtopics differently.
- Groq was fast and operationally reliable.

### What they did poorly

- Importance ranking was not objective. Gemini 3.8 ranked Group Properties first; Flash-Lite ranked the Five-Stage Model first; the provisional human reference ranked Group Decision Making first. Transparent reasons are therefore essential, and the ranking must be editable.
- Groq tended to preserve source order as the ranking rather than judging material emphasis.
- Groq detected none of the four numerical inconsistencies during map generation.
- Gemini 3.8 detected only one or two of the four inconsistencies without a deterministic ledger.
- Flash-Lite emitted invalid JSON in two NPV runs due to unescaped formula text; one was conservatively repairable.
- Gemini 3.8 had one 503 and one 240-second timeout. Hydrogen handled a tiny probe but failed every chapter-sized request with 503.

**Decision:** Flash-Lite is the default map generator. Escalate ambiguous structures and numerical material to Gemini 3.8. Groq is a fast fallback, but not the final numerical authority. Hydrogen is not reliable enough at present.

## 4. Adaptive explanation bake-off

The theory task covered Group Decision Making. The numerical task covered the NPV method and received a deterministic verification ledger.

| Model | Theory score / latency | NPV score / latency |
|---|---:|---:|
| Gemini 3.8 Flash | 95.0 / 197.14 s | **93.5 / 55.38 s** |
| Gemini Flash-Lite | **100.0 / 3.49 s** | **45.0 / 4.83 s** |
| Groq GPT-OSS 120B | 95.0 / 2.58 s | **60.0 / 7.07 s** |

### Theory

Flash-Lite's result was best for this straightforward source. It selected only four fitting blocks:

1. Direct explanation.
2. Strengths-versus-weaknesses contrast.
3. Decision-technique catalogue.
4. Groupthink and group-shift catalogue.

It covered every supplied distinction without adding a recap, examination advice or outside example. This demonstrates that a smaller model can handle clean theory material when the source packet and output grammar are good.

### Numerical

Gemini 3.8 was the only output safe enough to publish:

- It distinguished source values from verified values.
- It used the verified year-5 PV, total PV and NPV.
- It exposed both the initial-investment contradiction and the year-5/total discrepancy.
- It kept the decision rule source-backed.

Flash-Lite labelled two incorrect source calculations as `verified: true`, then described a ₹479.62 error as a minor rounding difference. Groq reproduced the verified PV values but stated the initial investment as ₹1,00,000 while deriving an NPV that requires ₹10,00,000. Neither can publish numerical lessons without a hard validator.

**Decision:** route by task difficulty. Flash-Lite for ordinary theory; Gemini 3.8 plus deterministic checks for numerical content. No model is allowed to self-certify arithmetic.

## 5. Deterministic NPV check

For cash flows ₹2,00,000, ₹2,00,000, ₹3,00,000, ₹3,00,000 and ₹3,50,000 at 10%, with intended initial investment ₹10,00,000:

- Correct year-5 PV: **₹2,17,322.46**, not ₹2,17,802.
- Correct total PV: **₹9,94,728.38**, not ₹9,95,208.
- Correct NPV: **₹−5,271.62**, which rounds to the source's final ₹−5,272.
- Decision remains **reject**.

The source's final answer happens to be correct even though its intermediate table and total are wrong. This is exactly why the LLM must explain a computation verified by code rather than generate or copy arithmetic.

## 6. Recommended first production architecture

1. **Source IR:** preserve Unicode, real source pages, text geometry, side headings, tables and images.
2. **Selective vision:** invoke vision only for pages with zero/low-confidence native extraction.
3. **Adaptive map:** Flash-Lite proposes hierarchy, material-emphasis reasons and representation types.
4. **Confidence gate:** structural ambiguity or numerical content escalates to Gemini 3.8.
5. **Numerical verifier:** Decimal and SymPy/NumPy own every published calculation.
6. **Adaptive content blocks:** the model selects only fitting blocks from a finite renderer library.
7. **Source gate:** every block cites source pages; unsupported claims and invalid pages block publication.
8. **Artifact cache:** save by source hash, parser version, model ID, prompt version and schema version.
9. **Human correction:** ranking and hierarchy remain editable because importance is partly judgement.

## 7. Remaining proof limitations

- Only two source selections were tested. This is enough to expose architecture defects, not enough to select a permanent model.
- The ranking reference is provisional and needs lecturer/user review.
- Full PaddleOCR PP-StructureV3 was not tested on a compatible Linux x86 machine.
- Cloudflare Workers AI was not tested because the configured token returned HTTP 403 for Workers AI permission.
- No OpenAI/Claude API baseline was run because those credentials are not configured. The unchanged StudyMe pipeline was run as the product baseline.
- The PNGs are content/interaction proofs, not final production UI.

## 8. Recommendation

Proceed to a second proof on 8 additional chapters before production integration:

- three theory chapters with different natural structures;
- three numerical chapters with distinct problem families;
- one mixed chapter;
- one scanned/table-heavy chapter.

The first proof supports the architecture, but it also shows that model routing and deterministic validation are mandatory. A single free model cannot safely generate every lesson type.
