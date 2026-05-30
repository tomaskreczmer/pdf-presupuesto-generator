import { NextRequest, NextResponse } from 'next/server'
import { existsSync, readFileSync } from 'node:fs'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import OpenAI from 'openai'
import PDFDocument from 'pdfkit/js/pdfkit.standalone.js'

export const runtime = 'nodejs'

const OPENROUTER_MODEL = process.env.OPENROUTER_MODEL?.trim() || 'openai/gpt-4o-mini'
const OPENROUTER_BASE_URL = process.env.OPENROUTER_BASE_URL?.trim() || 'https://openrouter.ai/api/v1'
const OPENROUTER_APP_NAME = process.env.OPENROUTER_APP_NAME?.trim() || 'presupuestos-app'
const OPENROUTER_APP_URL = process.env.OPENROUTER_APP_URL?.trim() || 'http://localhost:3000'
const TRAMITE_COUNTER_BASE = 25572
const TRAMITE_COUNTER_PATH = path.join(process.cwd(), '.data', 'tramite-counter.json')
const HEADER_PHOTO_BASE64 = (() => {
  const candidates = [
    path.join(process.cwd(), 'public', 'abogada.jpg'),
    path.join(process.cwd(), 'public', 'abogada.jpeg'),
  ]
  for (const candidate of candidates) {
    try {
      if (existsSync(candidate)) {
        return readFileSync(candidate).toString('base64')
      }
    } catch {
      // continue
    }
  }
  console.warn('Header photo not found')
  return null
})()

let counterQueue: Promise<void> = Promise.resolve()

function getOpenRouterModelCandidates(): string[] {
  const preferred = OPENROUTER_MODEL
  const fallbacks = [
    'openai/gpt-4o-mini',
    'google/gemini-2.0-flash-001',
    'anthropic/claude-3.5-sonnet',
  ]
  const seen = new Set<string>()

  return [preferred, ...fallbacks].filter((model) => {
    if (!model || seen.has(model)) {
      return false
    }
    seen.add(model)
    return true
  })
}

function isOpenRouterModelUnavailableError(error: unknown): boolean {
  const status = typeof error === 'object' && error !== null && 'status' in error
    ? Number((error as { status?: unknown }).status)
    : undefined
  const message = error instanceof Error ? error.message : String(error)

  return (
    status === 404 ||
    message.includes('No endpoints found to run') ||
    message.includes('model_not_found') ||
    message.includes('does not exist') ||
    message.includes('not available') ||
    message.includes('[404') ||
    message.includes('not found for API version') ||
    message.includes('is not supported for generateContent')
  )
}

interface Multa {
  acta: string
  patente: string
  descripcion: string
  fecha: string
  monto: number
}

interface JurisdiccionData {
  nombre: string
  multas: Multa[]
  subtotal: number
}

interface ExtractedPresupuestoData {
  cliente: string | null
  patente: string
  jurisdicciones: JurisdiccionData[]
  totalDeuda: number
}

interface PresupuestoData extends ExtractedPresupuestoData {
  totalResolves: number
  totalCuotas: number
  ahorroPesos: number
  ahorroPercent: number
  tiempoResolucion: string
  numeroTramite: number
  fecha: string
  vigencia: string
}

function formatMoney(amount: number): string {
  return new Intl.NumberFormat('es-AR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount)
}

function formatDate(date: Date): string {
  return date.toLocaleDateString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

function removeDiacritics(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

function normalizeSpaces(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function getResolutionTime(jurisdictions: string[]): string {
  let highestPriority = 1
  let label = '48 hs habiles'

  for (const jurisdiction of jurisdictions) {
    const normalized = removeDiacritics(jurisdiction).toLowerCase()

    if (normalized.includes('pba') && highestPriority < 3) {
      highestPriority = 3
      label = '15 dias habiles'
      continue
    }

    if (normalized.includes('caba') && highestPriority < 2) {
      highestPriority = 2
      label = '7 dias habiles'
    }
  }

  return label
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asString(value: unknown): string {
  if (typeof value !== 'string') {
    return ''
  }

  return normalizeSpaces(value)
}

function normalizePatente(value: unknown): string {
  const raw = asString(value)
  if (!raw) {
    return ''
  }

  return removeDiacritics(raw.toUpperCase()).replace(/[^A-Z0-9]/g, '')
}

function sanitizePatenteForFilename(value: string): string {
  const cleaned = normalizePatente(value)

  if (!cleaned) {
    return 'PRESUPUESTO'
  }

  return cleaned.slice(0, 20)
}

function parseMoney(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return Math.round(value)
  }

  if (typeof value !== 'string') {
    return null
  }

  const normalized = value
    .replace(/\./g, '')
    .replace(/,/g, '.')
    .replace(/[^\d.-]/g, '')
    .trim()

  if (!normalized) {
    return null
  }

  const parsed = Number.parseFloat(normalized)

  if (Number.isFinite(parsed)) {
    return Math.round(Math.abs(parsed))
  }

  const digits = value.replace(/\D/g, '')
  return digits ? Number.parseInt(digits, 10) : null
}

function normalizeDate(value: unknown): string {
  const raw = asString(value)

  if (!raw) {
    return 'S/D'
  }

  const match = raw.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})$/)

  if (match) {
    const [, d, m, y] = match
    const day = d.padStart(2, '0')
    const month = m.padStart(2, '0')
    const year = y.length === 2 ? `20${y}` : y
    return `${day}/${month}/${year}`
  }

  const parsed = new Date(raw)
  if (!Number.isNaN(parsed.getTime())) {
    return formatDate(parsed)
  }

  return raw
}

function parseModelJson(rawText: string): unknown {
  const clean = rawText.replace(/```json|```/gi, '').trim()
  return JSON.parse(clean)
}

function normalizeMulta(raw: unknown, fallbackPatente: string): Multa | null {
  if (!isRecord(raw)) {
    return null
  }

  const monto = parseMoney(raw.monto)
  if (monto === null) {
    return null
  }

  const patente = normalizePatente(raw.patente) || fallbackPatente || 'S/D'

  return {
    acta: asString(raw.acta) || 'S/D',
    patente,
    descripcion: asString(raw.descripcion) || 'Infraccion',
    fecha: normalizeDate(raw.fecha),
    monto,
  }
}

function normalizeExtractedData(raw: unknown): ExtractedPresupuestoData {
  if (!isRecord(raw)) {
    throw new Error('La IA no devolvio un objeto JSON valido')
  }

  const initialPatente = normalizePatente(raw.patente)
  const rawJurisdicciones = Array.isArray(raw.jurisdicciones) ? raw.jurisdicciones : []

  const jurisdicciones: JurisdiccionData[] = rawJurisdicciones
    .map((entry) => {
      if (!isRecord(entry)) {
        return null
      }

      const nombre = asString(entry.nombre) || 'Sin jurisdiccion'
      const multasInput = Array.isArray(entry.multas) ? entry.multas : []
      const multas = multasInput
        .map((multa) => normalizeMulta(multa, initialPatente))
        .filter((multa): multa is Multa => Boolean(multa))

      const subtotalFromInput = parseMoney(entry.subtotal)
      const subtotalFromRows = multas.reduce((sum, multa) => sum + multa.monto, 0)
      const subtotal = subtotalFromInput ?? subtotalFromRows

      if (subtotal <= 0 && multas.length === 0) {
        return null
      }

      return {
        nombre,
        multas,
        subtotal,
      }
    })
    .filter((item): item is JurisdiccionData => Boolean(item))

  if (jurisdicciones.length === 0) {
    throw new Error('No se pudieron identificar multas por jurisdiccion en el PDF')
  }

  const patenteFromRows = jurisdicciones
    .flatMap((jurisdiccion) => jurisdiccion.multas.map((multa) => multa.patente))
    .find((patente) => Boolean(patente))

  const patente = initialPatente || patenteFromRows || 'PRESUPUESTO'

  for (const jurisdiccion of jurisdicciones) {
    for (const multa of jurisdiccion.multas) {
      if (!multa.patente || multa.patente === 'S/D') {
        multa.patente = patente
      }
    }

    if (jurisdiccion.subtotal <= 0) {
      jurisdiccion.subtotal = jurisdiccion.multas.reduce((sum, multa) => sum + multa.monto, 0)
    }
  }

  const subtotalGeneral = jurisdicciones.reduce((sum, jurisdiccion) => sum + jurisdiccion.subtotal, 0)
  const totalDeudaFromInput = parseMoney(raw.totalDeuda)
  const totalDeuda =
    totalDeudaFromInput && Math.abs(totalDeudaFromInput - subtotalGeneral) <= 1
      ? totalDeudaFromInput
      : subtotalGeneral

  if (totalDeuda <= 0) {
    throw new Error('No se pudo determinar un total de deuda valido')
  }

  const cliente = asString(raw.cliente) || null

  return {
    cliente,
    patente,
    jurisdicciones,
    totalDeuda,
  }
}

async function getNextTramiteNumber(): Promise<number> {
  let next = TRAMITE_COUNTER_BASE + 1

  const job = counterQueue.then(async () => {
    await fs.mkdir(path.dirname(TRAMITE_COUNTER_PATH), { recursive: true })

    let current = TRAMITE_COUNTER_BASE
    try {
      const raw = await fs.readFile(TRAMITE_COUNTER_PATH, 'utf8')
      const parsed: unknown = JSON.parse(raw)

      if (
        isRecord(parsed) &&
        typeof parsed.last === 'number' &&
        Number.isFinite(parsed.last) &&
        parsed.last >= TRAMITE_COUNTER_BASE
      ) {
        current = Math.floor(parsed.last)
      }
    } catch (error) {
      const fileError = error as NodeJS.ErrnoException
      if (fileError.code !== 'ENOENT') {
        console.warn('No se pudo leer el correlativo anterior, se reutiliza base.', fileError)
      }
    }

    next = current + 1

    await fs.writeFile(
      TRAMITE_COUNTER_PATH,
      JSON.stringify(
        {
          last: next,
          updatedAt: new Date().toISOString(),
        },
        null,
        2
      ),
      'utf8'
    )
  })

  counterQueue = job.then(() => undefined, () => undefined)
  await job

  return next
}

async function extractDataWithOpenRouter(pdfText: string): Promise<ExtractedPresupuestoData> {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim()

  if (!apiKey) {
    throw new Error('Falta OPENROUTER_API_KEY en las variables de entorno')
  }

  const client = new OpenAI({
    apiKey,
    baseURL: OPENROUTER_BASE_URL,
    defaultHeaders: {
      'HTTP-Referer': OPENROUTER_APP_URL,
      'X-Title': OPENROUTER_APP_NAME,
    },
  })

  const modelCandidates = getOpenRouterModelCandidates()
  const limitedText = pdfText.slice(0, 140_000)

  const prompt = `Extrae datos de multas y responde SOLO JSON valido.

Reglas obligatorias:
- Sin markdown
- Sin texto adicional
- Fechas en DD/MM/AAAA
- Montos numericos enteros sin simbolos

JSON esperado:
{
  "cliente": "string o null",
  "patente": "string",
  "jurisdicciones": [
    {
      "nombre": "string",
      "multas": [
        {
          "acta": "string",
          "patente": "string",
          "descripcion": "string",
          "fecha": "DD/MM/AAAA",
          "monto": 0
        }
      ],
      "subtotal": 0
    }
  ],
  "totalDeuda": 0
}

Contenido del PDF:
${limitedText}`

  let lastError: unknown = null

  for (const model of modelCandidates) {
    try {
      const completion = await client.chat.completions.create({
        model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'Sos un extractor de datos de multas. Devolves solo JSON valido sin markdown ni texto extra.',
          },
          {
            role: 'user',
            content: prompt,
          },
        ],
      })

      const text = completion.choices[0]?.message?.content?.trim() || ''
      if (!text) {
        throw new Error(`OpenRouter no devolvio contenido para procesar con el modelo ${model}`)
      }

      const extracted = parseModelJson(text)
      return normalizeExtractedData(extracted)
    } catch (error) {
      lastError = error

      if (isOpenRouterModelUnavailableError(error)) {
        console.warn(`Modelo OpenRouter no disponible: ${model}. Se prueba fallback.`)
        continue
      }

      throw error
    }
  }

  const detail = lastError instanceof Error ? lastError.message : String(lastError)
  throw new Error(
    `No se encontro un modelo OpenRouter compatible para generar contenido. Revisa OPENROUTER_MODEL. Detalle: ${detail}`
  )
}

async function buildPresupuestoData(extracted: ExtractedPresupuestoData): Promise<PresupuestoData> {
  const today = new Date()
  const vigencia = new Date(today)
  vigencia.setDate(vigencia.getDate() + 7)

  const totalResolves = Math.round(extracted.totalDeuda * 0.65)
  const totalCuotas = Math.round(totalResolves * 1.2)
  const ahorroPesos = extracted.totalDeuda - totalResolves
  const numeroTramite = await getNextTramiteNumber()
  const tiempoResolucion = getResolutionTime(extracted.jurisdicciones.map((j) => j.nombre))

  return {
    ...extracted,
    totalResolves,
    totalCuotas,
    ahorroPesos,
    ahorroPercent: 35,
    tiempoResolucion,
    numeroTramite,
    fecha: formatDate(today),
    vigencia: formatDate(vigencia),
  }
}

function generatePDF(data: PresupuestoData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 30, bottom: 30, left: 40, right: 40 },
    })

    const chunks: Buffer[] = []
    doc.on('data', (chunk: Buffer) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)

    const BORDO = '#7B1C2A'
    const DORADO = '#C9A84C'
    const WHITE = '#FFFFFF'
    const LIGHT_GRAY = '#F5F5F5'
    const SOFT_ROSE = '#F3ECEF'
    const SOFT_TABLE = '#EEE9EA'
    const SOFT_ALT_ROW = '#F8F3F4'
    const CREAM = '#FFF8E8'
    const BORDER_SOFT = '#D9C9CE'
    const TEXT_DARK = '#2F2F2F'
    const headerPhotoBuffer = HEADER_PHOTO_BASE64
      ? Buffer.from(HEADER_PHOTO_BASE64, 'base64')
      : null
    const headerPhotoDataUri = HEADER_PHOTO_BASE64
      ? `data:image/jpeg;base64,${HEADER_PHOTO_BASE64}`
      : null
    const leftX = doc.page.margins.left
    const rightX = doc.page.margins.right
    const topY = doc.page.margins.top
    const bottomY = doc.page.margins.bottom
    const contentWidth = doc.page.width - leftX - rightX

    let yPos = topY

    const pageBottom = () => doc.page.height - bottomY

    const drawHeader = (includeInfo: boolean) => {
      const headerHeight = 90
      doc.rect(leftX, topY, contentWidth, headerHeight).fill(BORDO)

      const photoX = leftX + 12
      const photoY = topY + 12
      const photoSize = 38
      const titleX = photoX + photoSize + 12

      doc.fillColor(WHITE).font('Times-Bold').fontSize(20).text('Resolvé Tus Multas', titleX, topY + 16)

      doc
        .fillColor(WHITE)
        .font('Times-Roman')
        .fontSize(10)
        .text('Estudio Jurídico  ·  Dra. Sofía Sola', titleX, topY + 45)

      doc
        .fillColor(DORADO)
        .font('Times-Roman')
        .fontSize(10)
        .text('wa.link/ResolveTusMultas', titleX, topY + 63)

      if (headerPhotoBuffer) {
        try {
          // pdfkit.standalone can mis-detect Buffer in Next bundling; data URI avoids fs fallback.
          doc.image(headerPhotoDataUri ?? headerPhotoBuffer, photoX, photoY, {
            width: photoSize,
            height: photoSize,
            cover: [photoSize, photoSize],
          })
        } catch (err) {
          console.warn('Could not draw header photo:', err)
          doc.rect(photoX, photoY, photoSize, photoSize).fill(DORADO)
        }
      } else {
        doc.rect(photoX, photoY, photoSize, photoSize).fill(DORADO)
      }

      yPos = topY + headerHeight + 10

      if (!includeInfo) {
        return
      }

      doc.rect(leftX, yPos, contentWidth, 46).fill(SOFT_ROSE)
      doc.rect(leftX, yPos, contentWidth, 46).lineWidth(1).strokeColor(BORDER_SOFT).stroke()

      doc
        .fillColor(TEXT_DARK)
        .font('Helvetica-Bold')
        .fontSize(10)
        .text(`Presupuesto N° ${data.numeroTramite}`, leftX + 10, yPos + 8)

      doc
        .fillColor(TEXT_DARK)
        .font('Helvetica')
        .fontSize(9)
        .text(`Cliente: ${data.cliente || data.patente}`, leftX + 10, yPos + 23)
        .text(`Patente: ${data.patente}`, leftX + 10, yPos + 34)

      doc
        .fillColor(TEXT_DARK)
        .font('Helvetica')
        .fontSize(9)
        .text(`Fecha: ${data.fecha}`, leftX + 330, yPos + 8)
        .text(`Vigencia: ${data.vigencia}`, leftX + 330, yPos + 20)
        .text(`Tiempo de resolucion: ${data.tiempoResolucion}`, leftX + 330, yPos + 32)

      yPos += 56
    }

    const ensureSpace = (requiredHeight: number) => {
      if (yPos + requiredHeight <= pageBottom()) {
        return
      }

      doc.addPage()
      drawHeader(false)
    }

    const drawJurisdictionHeader = (name: string) => {
      ensureSpace(38)

      doc.rect(leftX, yPos, contentWidth, 20).fill(BORDO)
      doc.fillColor(WHITE).font('Helvetica-Bold').fontSize(10).text(`Multas ${name}`, leftX + 8, yPos + 5)
      yPos += 20

      doc.rect(leftX, yPos, contentWidth, 18).fill(SOFT_TABLE)
      doc.fillColor(TEXT_DARK).font('Helvetica-Bold').fontSize(8)
      doc.text('N° Acta', leftX + 5, yPos + 5)
      doc.text('Patente', leftX + 130, yPos + 5)
      doc.text('Descripcion', leftX + 190, yPos + 5)
      doc.text('Fecha', leftX + 360, yPos + 5)
      doc.text('Deuda', leftX + 430, yPos + 5)
      yPos += 18
    }

    drawHeader(true)

    for (const jurisdiccion of data.jurisdicciones) {
      drawJurisdictionHeader(jurisdiccion.nombre)

      const multas = jurisdiccion.multas.length ? jurisdiccion.multas : []

      if (multas.length === 0) {
        ensureSpace(22 + 18 + 22 + 12)
        doc.rect(leftX, yPos, contentWidth, 22).fill('#FAF9F9')
        doc.fillColor('#666666').font('Helvetica').fontSize(8).text('Sin detalle de multas', leftX + 8, yPos + 7)
        yPos += 22
      }

      for (let index = 0; index < multas.length; index++) {
        if (yPos + 22 + 18 + 22 + 12 > pageBottom()) {
          doc.addPage()
          drawHeader(false)
          drawJurisdictionHeader(jurisdiccion.nombre)
        }

        const multa = multas[index]
        const rowBackground = index % 2 === 0 ? WHITE : SOFT_ALT_ROW

        doc.rect(leftX, yPos, contentWidth, 22).fill(rowBackground)
        doc.fillColor(TEXT_DARK).font('Helvetica').fontSize(7.5)
        doc.text(multa.acta, leftX + 5, yPos + 6, { width: 120, ellipsis: true })
        doc.text(multa.patente, leftX + 130, yPos + 6)
        doc.text(multa.descripcion, leftX + 190, yPos + 6, { width: 165, ellipsis: true })
        doc.text(multa.fecha, leftX + 360, yPos + 6)
        doc.font('Helvetica-Bold').text(`$${formatMoney(multa.monto)}`, leftX + 425, yPos + 6)
        yPos += 22
      }

      ensureSpace(18 + 22 + 12)

      doc.rect(leftX, yPos, contentWidth, 18).fill(SOFT_ROSE)
      doc
        .fillColor(TEXT_DARK)
        .font('Helvetica-Bold')
        .fontSize(9)
        .text('Subtotal:', leftX + 360, yPos + 4)
        .text(`$${formatMoney(jurisdiccion.subtotal)}`, leftX + 425, yPos + 4)
      yPos += 18

      doc.rect(leftX, yPos, contentWidth, 22).fill(DORADO)
      doc
        .fillColor(WHITE)
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .text(`LO RESOLVÉS POR: $${formatMoney(Math.round(jurisdiccion.subtotal * 0.65))}`, leftX, yPos + 6, {
          width: contentWidth,
          align: 'center',
        })
      yPos += 34
    }

    ensureSpace(74)
    doc.rect(leftX, yPos, contentWidth, 65).fill(BORDO)

    doc.fillColor(WHITE).font('Helvetica-Bold').fontSize(12).text('RESUMEN TOTAL', leftX + 8, yPos + 8)

    doc
      .fillColor(WHITE)
      .font('Helvetica')
      .fontSize(10)
      .text(
        `Deuda total: $${formatMoney(data.totalDeuda)}  ->  Lo resolves por: $${formatMoney(data.totalResolves)}`,
        leftX + 8,
        yPos + 26
      )

    doc
      .fillColor(DORADO)
      .font('Helvetica-Bold')
      .fontSize(13)
      .text(`Ahorras $${formatMoney(data.ahorroPesos)} (${data.ahorroPercent}%)`, leftX + 8, yPos + 44)

    yPos += 80

    ensureSpace(70)
    const halfWidth = (contentWidth - 10) / 2

    doc.rect(leftX, yPos, halfWidth, 55).fill(CREAM)
    doc.rect(leftX, yPos, halfWidth, 20).fill(BORDO)
    doc.fillColor(WHITE).font('Helvetica-Bold').fontSize(9).text('Transferencia bancaria', leftX + 8, yPos + 6)
    doc.fillColor(TEXT_DARK).font('Helvetica-Bold').fontSize(14).text(`$${formatMoney(data.totalResolves)}`, leftX + 8, yPos + 28)
    doc.fillColor('#555555').font('Helvetica').fontSize(8).text('Honorarios incluidos', leftX + 8, yPos + 46)

    const col2X = leftX + halfWidth + 10
    doc.rect(col2X, yPos, halfWidth, 55).fill(CREAM)
    doc.rect(col2X, yPos, halfWidth, 20).fill('#8E3142')
    doc.fillColor(WHITE).font('Helvetica-Bold').fontSize(9).text('Cuotas con tarjeta', col2X + 8, yPos + 6)
    doc.fillColor(TEXT_DARK).font('Helvetica-Bold').fontSize(14).text(`$${formatMoney(data.totalCuotas)}`, col2X + 8, yPos + 28)
    doc.fillColor('#555555').font('Helvetica').fontSize(8).text('Financiacion (+20%)', col2X + 8, yPos + 46)
    doc.rect(leftX, yPos, contentWidth, 55).lineWidth(1).strokeColor(BORDER_SOFT).stroke()

    yPos += 70

    const closingSectionHeight = 90 + 14 + 18 + 30
    ensureSpace(closingSectionHeight)
    doc.rect(leftX, yPos, contentWidth, 90).fill(CREAM)
    doc.rect(leftX, yPos, contentWidth, 90).lineWidth(1).strokeColor(BORDO).stroke()

    doc.fillColor(BORDO).font('Helvetica-Bold').fontSize(9).text('Importante', leftX + 12, yPos + 8)

    doc
      .fillColor('#444444')
      .font('Helvetica')
      .fontSize(8)
      .text(
        'Este presupuesto tiene vigencia de 7 dias desde la fecha de emision.\nPasado ese plazo, las multas se actualizan y el monto puede variar.',
        leftX + 12,
        yPos + 22,
        { width: contentWidth - 20 }
      )

    doc
      .fillColor(BORDO)
      .font('Helvetica')
      .fontSize(8)
      .text('Honorarios incluidos', leftX + 12, yPos + 52)
      .text('Garantia de devolucion si no se obtiene el resultado esperado', leftX + 12, yPos + 63)
      .text('Analisis realizado por la Dra. Sofia Sola - Resolve Tus Multas', leftX + 12, yPos + 74)

    yPos += 104
    yPos += 8

    doc.rect(leftX, yPos - 4, contentWidth, 18).lineWidth(1).strokeColor(BORDO).stroke()

    doc
      .fillColor(BORDO)
      .font('Helvetica-Bold')
      .fontSize(9)
      .text('Consultas y cierre: wa.link/ResolveTusMultas', leftX, yPos, { align: 'center', width: contentWidth })

    yPos += 28

    doc
      .fillColor('#7D7D7D')
      .font('Times-Italic')
      .fontSize(10)
      .text('Atentamente,', leftX, yPos, {
        align: 'right',
        width: contentWidth,
      })

    doc
      .fillColor(BORDO)
      .font('Times-Bold')
      .fontSize(16)
      .text('Dra. Sofia Sola — Resolvé Tus Multas', leftX, yPos + 12, {
        align: 'right',
        width: contentWidth,
      })

    doc.end()
  })
}

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData()
    const file = formData.get('pdf') as File

    if (!file || typeof file.arrayBuffer !== 'function') {
      return NextResponse.json({ error: 'No se recibió ningún PDF' }, { status: 400 })
    }

    if (file.size > 15 * 1024 * 1024) {
      return NextResponse.json({ error: 'El PDF supera el limite de 15 MB' }, { status: 400 })
    }

    // Convert file to buffer
    const arrayBuffer = await file.arrayBuffer()
    const buffer = Buffer.from(arrayBuffer)

    // Importa la implementacion directa para evitar el bloque debug de pdf-parse/index.js.
    const pdfParseModule = await import('pdf-parse/lib/pdf-parse.js')
    const pdfParse = (pdfParseModule.default ?? pdfParseModule) as (
      dataBuffer: Buffer,
      options?: object
    ) => Promise<{ text: string }>
    const pdfData = await pdfParse(buffer)
    const pdfText = pdfData.text

    if (!pdfText || pdfText.trim().length < 50) {
      return NextResponse.json({ error: 'No se pudo extraer texto del PDF' }, { status: 400 })
    }

    // Extract structured data with OpenRouter
    const extractedData = await extractDataWithOpenRouter(pdfText)
    const presupuestoData = await buildPresupuestoData(extractedData)

    // Generate PDF
    const pdfBuffer = await generatePDF(presupuestoData)

    const patente = sanitizePatenteForFilename(presupuestoData.patente)

    return new NextResponse(pdfBuffer as unknown as BodyInit, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${patente}.pdf"`,
        'Cache-Control': 'no-store',
        'X-Patente': patente,
        'X-Tramite': String(presupuestoData.numeroTramite),
      },
    })
  } catch (error) {
    console.error('Error generando presupuesto:', error)
    return NextResponse.json(
      { error: 'Error procesando el PDF: ' + (error as Error).message },
      { status: 500 }
    )
  }
}
