# StudyMe reusable compiler: eight-chapter test

## Scope

The approved V2 design was converted into strict reusable backend contracts and tested on eight additional chapters. No production StudyMe code or database was changed.

| Case | Type | Pages | Topics mapped | Representative compiled topic |
|---|---|---:|---:|---|
| OB2 | Theory | 33 | 8 | Big Five Personality Model |
| OB4 | Theory | 20 | 7 | Herzberg's Two-Factor Theory |
| OB11 | Theory | 19 | 6 | Creating and Sustaining Culture |
| QBM2 | Numerical | 33 | 9 | Graphical Solution of Maximization Model |
| QBM5 | Numerical | 20 | 8 | Hungarian Algorithm Basic Reduction Steps |
| QBM7 | Numerical | 23 | 12 | Fast-Food Drive-Up Window and Clinic Problems |
| CCFA8 | Mixed/technical | 40 | 13 | Application Programming Interface (API) |
| QBM4 | Difficult/table-heavy | 67 | 8 | North-West Corner Method |

Total: **255 pages and 71 mapped topics**.

## What was implemented

### Strict adaptive schemas

The private compiler now has validated models for:

- source pages, exact spans, coordinates, headings and extraction warnings;
- source-ordered chapter maps and topic hierarchy;
- visible material-emphasis evidence, separate from exam probability;
- adaptive prose, flow, hierarchy, comparison, catalogue, formula, worked-method, decision-rule, source-case and source-warning blocks;
- numerical families and deterministic verification results;
- a final publish gate between generated output and learner-visible output.

The LLM cannot emit HTML or arbitrary component code. It can select only validated block types, while the frontend controls presentation.

### Source extraction and selective vision

The parser preserves Unicode, source page numbers, text geometry, font metadata and images. Gemini vision recovered pages with missing or corrupted native text.

The first benchmark eagerly processed 108 image-dominant pages. Analysis split these into:

- 39 pages where vision was required because text was absent or formulas were corrupted;
- 69 pages where vision was only potentially helpful.

The compiler policy was then changed to two stages:

1. Recover only required pages before mapping.
2. Visually enrich helpful pages only for the topic being compiled.

For the eight selected representative topics, this policy would process approximately **49 rather than 108 pages**, a 55% reduction.

### Model routing and fallback

- Chapter maps: Gemini Flash-Lite first.
- Normal theory: Gemini Flash-Lite.
- Difficult numerical explanations: Gemini 3.8 Flash.
- Fast fallback: Groq GPT-OSS 120B.

Seven maps used Flash-Lite. Organizational Culture required Gemini 3.8 because the Flash-Lite output failed the strict topic-order schema.

The Gemini 3.8 quota was exhausted while compiling the transportation example. The router fell back to Groq. The source method remained usable, while unverified worked examples were held back. This is the intended graceful-degradation behavior.

## Results

- Average meaningful-page mapping coverage: **98.9%**.
- Seven chapters reached 100% map coverage; OB2 reached 91.3%.
- All 255 source pages were readable after selective recovery; one decorative blank page was explicitly identified rather than treated as lost content.
- All eight representative lessons passed citation, source-page, length, block-count and repetition gates.
- All learner-visible formulas passed KaTeX parsing.
- No generated numerical step was allowed to self-mark as verified.
- Mobile generic-renderer checks passed at 390×844 with no horizontal page overflow or browser errors.

Lexical overlap between simplified learner text and its cited source ranged from 39% to 86%. This is diagnostic evidence, not proof of entailment. Every output still requires source-aware review before a production launch.

## Deterministic numerical verification

Five verifier tests pass:

1. NPV and discounted cash flow.
2. Two-variable graphical linear programming.
3. Assignment optimisation.
4. M/M/1 queue metrics and probabilities.
5. North-West Corner transportation allocation.

The source examples verified in this phase include:

- QBM2: optimal point `(24, 8)`, objective value `$1,360`.
- QBM5: minimum assignment cost `16` for the source 3×3 cost matrix.
- QBM7: utilization `0.8333`, Lq `4.167`, Ls `5`, Wq `10 minutes`, Ws `12 minutes`, P2 `0.1157`.
- QBM4: North-West Corner allocation for supply `[500, 600, 250]` and demand `[600, 400, 200, 150]`, with the required six basic allocations.

## Publish-gate decisions

| Case | Gate | Learner-visible result |
|---|---|---|
| OB2, OB4, OB11, CCFA8 | Source grounded | Compiled source-cited lesson |
| QBM2, QBM7 | Deterministically verified | Worked method with verified steps |
| QBM5 | Method only | Row/column reduction method; no invented solved result |
| QBM4 | Method only | NW-corner decision flow; three unverified model-transcribed examples withheld |

This gate prevents weak fallback output from being published simply because it is valid JSON.

## Content simplification safeguards

- Maximum eight blocks per compiled topic.
- Prose and structured-item word limits.
- Citation restrictions to the mapped topic's pages.
- Duplicate block detection and deterministic pruning.
- Source order preserved.
- No generated exam probability, outside examples, quizzes, memory tricks or generic recap.
- Numerical worked blocks remain unverified until a deterministic adapter accepts them.

The Hungarian output originally repeated the same two reduction steps as both a flow and a catalogue. The compiler detected the overlap and retained only the flow. The transportation output repeated its core procedure as prose and flow; the prose duplicate was removed.

## Private generic preview

A generic React renderer now reads the same schema for all eight chapters. It supports maps, source expansion, every adaptive block type, verified method states, method-only states, KaTeX formulas and interactive worked steps.

Local URL while the preview server is running:

`http://localhost:5200/`

## Important limitations

1. Only one representative topic was compiled per chapter. Every chapter topic was mapped, but the remaining topics have not all been rendered into lessons.
2. Numerical source inputs were manually normalized into verifier schemas for this proof. Automatic extraction of matrices, variables and units into those schemas is the next technical step.
3. QBM4's model-transcribed worked examples were withheld because their matrices were not independently normalized and checked.
4. Material-emphasis ranking remains judgement-based. It is transparent and editable, but not an objective examination prediction.
5. Free-tier reliability remains a real limit. Gemini 3.8 hit quota during this run.
6. Full PaddleOCR PP-StructureV3 still requires testing in a compatible Linux x86 environment.
7. No production integration, migration or deployment has occurred.

## Recommendation

The reusable architecture passed the eight-chapter structural test. Do not replace production yet. The next implementation gate is automatic numerical normalization:

- extract givens, units, matrices, formula family and desired result into strict verifier inputs;
- reject incomplete or ambiguous extraction;
- produce deterministic, source-cited verified blocks;
- compile every topic in these eight chapters, not only one representative sample;
- conduct a final content review before production migration.
