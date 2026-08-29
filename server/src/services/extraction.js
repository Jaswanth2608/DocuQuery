import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pdfParse = require('pdf-parse');
import mammoth from 'mammoth';

const MAX_EXTRACT_CHARS = 500_000;

export async function extractText(filePath, fileType) {
  let text;

  if (fileType === 'pdf') {
    const buffer = await fs.readFile(filePath);
    const result = await pdfParse(buffer);
    text = result.text;
  } else if (fileType === 'docx') {
    const buffer = await fs.readFile(filePath);
    const result = await mammoth.extractRawText({ buffer });
    text = result.value;
  } else {
    throw new Error(`Unsupported file type: ${fileType}`);
  }

  // Normalize whitespace
  text = text
    .replace(/\r\n/g, '\n')
    .replace(/\t/g, ' ')
    .replace(/ {3,}/g, '  ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!text || text.length < 10) {
    throw new Error('Could not extract meaningful text from document');
  }

  // Truncate if too long (safety measure)
  if (text.length > MAX_EXTRACT_CHARS) {
    text = text.slice(0, MAX_EXTRACT_CHARS);
  }

  return text;
}
