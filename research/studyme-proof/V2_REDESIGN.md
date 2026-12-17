# StudyMe proof V2: source-first learning design

This revision responds to direct review of the first proof. It changes the information design rather than restyling the same cards.

## Content contract

- Every teaching point comes from the supplied PPT/PDF.
- Cover every source topic and meaningful side heading.
- Preserve the lecturer's source order.
- Simplify wording without replacing or extending the source meaning.
- Do not add generic examples, recaps, exam advice, memory tricks or internet facts.
- Design transformations such as arrows, grouping, accordions and compact labels are allowed, but they must not create new claims.
- Numerical values shown as verified are calculated by code, not certified by the LLM.

## What changed

### Chapter map

- Replaced reordered, prose-heavy ranking cards with a seven-stop route in source order.
- Larger route stops indicate more source depth; the UI no longer prints ranking-reason paragraphs or tag clouds.
- Every source topic is present: Groups; Group Development; Group Properties; Group Decision Making; five techniques; Groupthink/Group Shift; Google Walkouts.
- Every stop opens a source-backed lesson.

### Theory lessons

The V2 preview contains complete source-backed views for:

- Groups: one definition with formal/informal branches.
- Group Development: interactive five-stage flow.
- Group Properties: five-property accordion with nested source distinctions.
- Group Decision Making: one connected path from meaning to trade-offs, techniques and discussion effects.
- Google Walkouts: a three-event source timeline without inventing a conceptual interpretation.

Group Decision Making specifically uses:

1. Individuals → collective choice → group decision.
2. One compact strengths/weaknesses table.
3. An interactive five-technique selector. It explicitly clarifies that these are five techniques, not five brainstorming steps.
4. Separate causal flows for Groupthink and Group Shift.

### NPV

- Shows the question before teaching the method.
- Uses KaTeX for actual mathematical typesetting and MathML accessibility.
- Shows the cash-flow timeline.
- Uses exactly three method steps:
  1. Discount all annual cash flows in one table.
  2. Add the present values.
  3. Subtract the investment and decide.
- One selected table row demonstrates the calculation; tapping a different year updates that single demonstration.
- Source mismatches are placed in a source-check sheet rather than dominating the lesson.
- Main calculations use the deterministic Decimal verification ledger.

## Tools

- React for the private interactive proof.
- Framer Motion for state transitions and sheets.
- KaTeX plus MathML for formulas. The proof uses KaTeX directly rather than raw LaTeX text.
- Custom CSS/SVG-style flows for the chapter route, process diagrams and cash-flow visual. React Flow and Mermaid were not used because these linear source structures do not need general-purpose graph editors and their default output would look generic.

## Validation

- Vite production build passes.
- ESLint passes for the V2 source.
- All seven chapter-map routes are represented; all five lesson groups can be opened.
- Formula rendering was inspected at the generated MathML/HTML level. The NPV equation and selected-year equation contain actual fractions, summation and subscripts rather than visible LaTeX commands.
- Mobile checks at 390×844 show no horizontal page overflow.
- Interactive checks cover stage selection, property expansion, technique selection, annual-PV selection, sum expansion and source-check sheet.
- No browser errors remain in the built preview.

## Files

- Interactive preview: `research/studyme-proof/v2/`
- Review screenshots: `artifacts/v2-map.png`, `v2-theory.png`, `v2-npv.png`, `v2-source-check.png`

This remains a private proof. It is not imported by production code and has not been deployed.
