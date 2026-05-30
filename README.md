# Quote/Estimate Generator — Resolvé Tus Multas

Generate a branded PDF quote ("presupuesto") from competitor fine-analysis PDFs (e.g. SinFotoMultas) in under a minute.

## What it does

1. Upload a competitor PDF (drag & drop)
2. Extract fines data with an LLM via OpenRouter (structured JSON)
3. Run deterministic calculations (no AI) for pricing and savings
4. Generate a multi-page branded PDF (PDFKit) and download it as `PLATE.pdf`

## Redesign / architecture

This system was redesigned to avoid using AI for the full pipeline:

- **LLM = data extraction only** (PDF text → normalized JSON)
- **Code = calculations + PDF rendering** (deterministic formulas + PDF library)

This reduces token usage and operational cost, and keeps the output consistent and easy to validate.

## Setup

### Requirements

- Node.js 18+ (recommended)

### Install

1. Install dependencies:
   ```bash
   npm install
   ```
2. Create your env file:
   - Windows (PowerShell / CMD):
     ```bash
     copy .env.local.example .env.local
     ```
   - macOS / Linux:
     ```bash
     cp .env.local.example .env.local
     ```
3. Set your OpenRouter API key in `.env.local`:
   - `OPENROUTER_API_KEY` (required)
   - `OPENROUTER_MODEL` (optional, default: `openai/gpt-4o-mini`)
  - Optional: `OPENROUTER_BASE_URL`, `OPENROUTER_APP_NAME`, `OPENROUTER_APP_URL`
4. Start the dev server:
   ```bash
   npm run dev
   ```
5. Open http://localhost:3000

## Usage

1. Upload a PDF (only `application/pdf` is accepted; max size: 15 MB)
2. The app generates the quote PDF and downloads it automatically

## Business rules (built-in)

- **Cash / transfer price**: 65% of total debt (fees included)
- **Installments / card price**: cash price + 20%
- **Savings**: total debt − cash price
- **Savings percent**: fixed at 35%
- **Validity**: 7 days from issue date
- **Resolution time** (based on detected jurisdictions):
  - default: 48 business hours
  - includes CABA: 7 business days
  - includes PBA: 15 business days
  - if multiple, the longest time is shown

## Technical notes

- API route: `POST /api/generar-presupuesto`
- Pipeline:
  - PDF → text via `pdf-parse`
  - text → structured JSON via OpenRouter (LLM)
  - LLM input is capped to the first ~140k characters to keep token usage bounded
  - JSON is validated/normalized before calculations
  - final PDF is rendered with `pdfkit` (auto-pagination included)
- If the configured OpenRouter model is unavailable, the API tries a small fallback list.
- The sequential case number ("tramite") is persisted at `.data/tramite-counter.json`.
- Optional header photo: add `public/abogada.jpg` or `public/abogada.jpeg`.
- The API response includes:
  - `X-Patente` (used as the downloaded filename)
  - `X-Tramite` (displayed in the UI success message)

## Cost per run

Cost depends on the configured OpenRouter model and the size/complexity of the PDF. Since the LLM is only used for extraction (not for calculations or PDF layout), token usage is significantly reduced compared to an end-to-end AI generation approach.
