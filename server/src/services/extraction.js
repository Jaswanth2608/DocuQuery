import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { PDFParse } = require('pdf-parse');
import mammoth from 'mammoth';

const MAX_EXTRACT_CHARS = 500_000;

function cleanText(t) {
  return t
    .replace(/\r\n/g, '\n')
    .replace(/\t/g, ' ')
    .replace(/ {3,}/g, '  ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Extract text from a document buffer.
 * For PDFs, also returns per-page text with page numbers.
 * @returns {{ text: string, pages?: Array<{ page: number, text: string }> }}
 */
export async function extractText(buffer, fileType) {
  if (fileType === 'pdf') {
    const parser = new PDFParse({ data: buffer });
    const result = await parser.getText();
    let text = cleanText(result.text);

    // Build per-page text array from pdf-parse pages data
    const pages = [];
    if (result.pages && result.pages.length > 0) {
      let accumulated = 0;
      for (const pageData of result.pages) {
        const pageText = cleanText(pageData.text || '');
        if (pageText.length > 0) {
          pages.push({ page: pageData.num, text: pageText });
        }
        accumulated += pageText.length;
      }
    }

    if (!text || text.length < 10) {
      throw new Error('Could not extract meaningful text from document');
    }
    if (text.length > MAX_EXTRACT_CHARS) {
      text = text.slice(0, MAX_EXTRACT_CHARS);
    }

    return { text, pages: pages.length > 0 ? pages : undefined };
  } else if (fileType === 'docx') {
    const result = await mammoth.extractRawText({ buffer });
    let text = cleanText(result.value);

    if (!text || text.length < 10) {
      throw new Error('Could not extract meaningful text from document');
    }
    if (text.length > MAX_EXTRACT_CHARS) {
      text = text.slice(0, MAX_EXTRACT_CHARS);
    }

    // DOCX: no reliable page numbers — return text only
    return { text };
  } else {
    throw new Error(`Unsupported file type: ${fileType}`);
  }
}
