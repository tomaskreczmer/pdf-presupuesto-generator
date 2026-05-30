declare module 'pdf-parse' {
  function pdfParse(dataBuffer: Buffer, options?: object): Promise<{ text: string; numpages: number; info: object }>
  export = pdfParse
}

declare module 'pdf-parse/lib/pdf-parse.js' {
  function pdfParse(dataBuffer: Buffer, options?: object): Promise<{ text: string; numpages: number; info: object }>
  export = pdfParse
}

declare module 'pdfkit/js/pdfkit.standalone.js' {
  import PDFDocument = require('pdfkit')
  export default PDFDocument
}
