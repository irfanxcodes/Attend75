# StudyMe adaptive compiler proof

Private, isolated proof. Nothing under this directory is imported by production code.

## Sources

- `frontend/public/pdfs/ob/ob5.pdf`: theory chapter, Group Theory and Process.
- `frontend/public/pdfs/fm.pdf`, source pages 589–602: Investment Criteria and NPV.

The source PDFs remain in their existing tracked locations. This directory stores generated source IR, model responses, scores and review PNGs.

## Reproduce local source extraction

```bash
python3 research/studyme-proof/scripts/extract_sources.py
python3 research/studyme-proof/scripts/verify_npv.py
python3 research/studyme-proof/scripts/merge_vision_source.py \
  --source-ir research/studyme-proof/outputs/fm_npv-source-ir.json \
  --vision research/studyme-proof/outputs/ocr-gemini-3.8-flash.json \
  --output research/studyme-proof/outputs/fm_npv-source-complete.txt
```

## OCR environments used

All OCR dependencies were installed under `/tmp`; Attend75 dependencies were not changed.

- EasyOCR: Python 3.11, EasyOCR, torch 2.2.2, torchvision 0.17.2, NumPy 1.26.4.
- Basic PaddleOCR: Python 3.13, PaddleOCR 2.10.0, PaddlePaddle 3.0.0.
- Full PP-StructureV3 was not benchmarked. The current Intel macOS/Python runtime could not run the recent compatible stack; its legacy structure pipeline also required a large model download and was stopped. Production may be ARM, for which official PaddlePaddle Linux wheels are unavailable.

Example:

```bash
/tmp/studyme-easyocr-venv/bin/python research/studyme-proof/scripts/ocr_compare.py \
  --engine easy \
  --pages-dir research/studyme-proof/artifacts/fm_npv-pages \
  --pages 591 592 593 \
  --output research/studyme-proof/outputs/ocr-easy.json
```

## Model calls

The user explicitly approved sending these existing course materials to Gemini, Groq and Cloudflare for this proof. The configured Cloudflare token returned HTTP 403 for Workers AI, so Cloudflare was not benchmarked. Gemini and Groq results are under `outputs/maps` and `outputs/explanations`.

Run example:

```bash
python3 research/studyme-proof/scripts/run_chapter_map.py \
  --model gemini-flash \
  --source research/studyme-proof/outputs/ob5-source.txt \
  --run 1
```

## Scores

The scores are proof-specific diagnostics against the provisional human references in `inputs/gold-*.json`. They are not claims about general model intelligence or student learning.

```bash
python3 research/studyme-proof/scripts/score_ocr.py
python3 research/studyme-proof/scripts/score_maps.py
python3 research/studyme-proof/scripts/score_explanations.py
```

## Review images

First proof:

- `artifacts/proof-map.png`
- `artifacts/proof-theory.png`
- `artifacts/proof-npv.png`

Redesigned V2 proof:

- `artifacts/v2-map.png`
- `artifacts/v2-theory.png`
- `artifacts/v2-npv.png`
- `artifacts/v2-source-check.png`

Run the private interactive V2 preview:

```bash
cd research/studyme-proof/v2
ln -s /path/to/Attend75/frontend/node_modules node_modules
./node_modules/.bin/vite build
python3 -m http.server 5199 --bind ::1 --directory dist
```

The V2 implementation is not imported by production code. See `V2_REDESIGN.md` for the source-content contract and interaction changes.

## Reusable compiler and eight-chapter test

The next private phase lives under:

- `compiler/`: strict source, map, adaptive block, routing, verification and publish-gate modules.
- `eight-chapter/outputs/`: source IR, chapter maps, representative lessons, deterministic overlays and learner-safe projections.
- `eight-chapter/reports/`: grounding/readability audit and KaTeX formula validation.
- `eight-chapter/preview/`: generic React renderer for all eight chapters.
- `EIGHT_CHAPTER_REPORT.md`: results and remaining limitations.

Run the generic preview after building it:

```bash
python3 research/studyme-proof/scripts/build_eight_preview_data.py
cd research/studyme-proof/eight-chapter/preview
npm run build
python3 -m http.server 5200 --bind ::1 --directory dist
```

The private URL is `http://localhost:5200/`. No compiler or preview module is imported by production StudyMe.
