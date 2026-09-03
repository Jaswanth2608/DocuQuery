/**
 * Chunking service — splits extracted text into overlapping chunks
 * suitable for embedding and semantic search.
 *
 * Strategy:
 *  - Target ~900 chars per chunk (~225 tokens)
 *  - Overlap ~150 chars (~37 tokens) between consecutive chunks
 *  - Split on paragraph boundaries first, then sentence boundaries
 *  - Never produce empty chunks
 *  - For PDFs with per-page data, tracks page numbers per chunk
 */

const TARGET_CHUNK_SIZE = 900;
const OVERLAP_SIZE = 150;
const MIN_CHUNK_SIZE = 50;

/**
 * Chunk text from a document.
 * @param {string} text — full extracted text
 * @param {string} documentId
 * @param {Array<{ page: number, text: string }>} [pages] — per-page text for PDFs
 * @returns {Array<object>} chunks with document_id, content, chunk_index, page_number
 */
export function chunkText(text, documentId, pages) {
  if (!text || text.trim().length < MIN_CHUNK_SIZE) return [];

  // If we have per-page data, use page-aware chunking
  if (pages && pages.length > 0) {
    return chunkTextWithPages(text, documentId, pages);
  }

  // Fallback: plain text chunking (no page info)
  const normalized = text
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const paragraphs = normalized.split(/\n\n+/).filter(p => p.trim().length > 0);

  const chunks = [];
  let currentChunk = '';
  let chunkIndex = 0;

  for (const paragraph of paragraphs) {
    if (currentChunk.length + paragraph.length > TARGET_CHUNK_SIZE && currentChunk.length >= MIN_CHUNK_SIZE) {
      chunks.push(buildChunk(currentChunk.trim(), documentId, chunkIndex++, null));
      currentChunk = getOverlap(currentChunk) + '\n\n' + paragraph;
    } else {
      currentChunk = currentChunk ? currentChunk + '\n\n' + paragraph : paragraph;
    }

    while (currentChunk.length > TARGET_CHUNK_SIZE * 1.5) {
      const splitPoint = findSentenceBoundary(currentChunk, TARGET_CHUNK_SIZE);
      chunks.push(buildChunk(currentChunk.slice(0, splitPoint).trim(), documentId, chunkIndex++, null));
      currentChunk = getOverlap(currentChunk.slice(0, splitPoint)) + currentChunk.slice(splitPoint);
    }
  }

  if (currentChunk.trim().length >= MIN_CHUNK_SIZE) {
    chunks.push(buildChunk(currentChunk.trim(), documentId, chunkIndex++, null));
  }

  return chunks;
}

/**
 * Page-aware chunking — each chunk knows its page number.
 * Chunks are built within each page first, then any overflow carries the page number.
 */
function chunkTextWithPages(text, documentId, pages) {
  const chunks = [];
  let chunkIndex = 0;
  let carryOver = ''; // text that spans from previous page

  for (const pageData of pages) {
    const pageNum = pageData.page;
    const pageText = pageData.text.trim();
    if (!pageText) continue;

    const fullText = carryOver ? carryOver + '\n\n' + pageText : pageText;
    const paragraphs = fullText.split(/\n\n+/).filter(p => p.trim().length > 0);
    carryOver = '';

    let currentChunk = '';

    for (const paragraph of paragraphs) {
      if (currentChunk.length + paragraph.length > TARGET_CHUNK_SIZE && currentChunk.length >= MIN_CHUNK_SIZE) {
        chunks.push(buildChunk(currentChunk.trim(), documentId, chunkIndex++, pageNum));
        carryOver = getOverlap(currentChunk) + '\n\n' + paragraph;
        currentChunk = '';
      } else {
        currentChunk = currentChunk ? currentChunk + '\n\n' + paragraph : paragraph;
      }

      while (currentChunk.length > TARGET_CHUNK_SIZE * 1.5) {
        const splitPoint = findSentenceBoundary(currentChunk, TARGET_CHUNK_SIZE);
        chunks.push(buildChunk(currentChunk.slice(0, splitPoint).trim(), documentId, chunkIndex++, pageNum));
        carryOver = getOverlap(currentChunk.slice(0, splitPoint)) + currentChunk.slice(splitPoint);
        currentChunk = '';
      }
    }

    // If there's text remaining on this page, keep it as carry-over
    if (currentChunk.trim().length >= MIN_CHUNK_SIZE) {
      if (paragraphs.length > 0 && currentChunk.trim().length < TARGET_CHUNK_SIZE) {
        // Small remaining chunk — attach to next page or finalize
        carryOver = currentChunk.trim();
      } else {
        chunks.push(buildChunk(currentChunk.trim(), documentId, chunkIndex++, pageNum));
      }
    }
  }

  // Finalize any carry-over from last page
  if (carryOver.trim().length >= MIN_CHUNK_SIZE) {
    const lastPageNum = pages[pages.length - 1]?.page || null;
    chunks.push(buildChunk(carryOver.trim(), documentId, chunkIndex++, lastPageNum));
  }

  return chunks;
}

function buildChunk(content, documentId, index, pageNumber) {
  return {
    document_id: documentId,
    content,
    chunk_index: index,
    page_number: pageNumber,
    metadata: { char_count: content.length },
  };
}

function getOverlap(text) {
  if (text.length <= OVERLAP_SIZE) return text;
  return text.slice(-OVERLAP_SIZE);
}

function findSentenceBoundary(text, targetLength) {
  // Try to split at sentence boundary near target length
  const searchStart = Math.max(targetLength - 200, 0);
  const searchEnd = Math.min(targetLength + 200, text.length);
  const searchRegion = text.slice(searchStart, searchEnd);

  // Look for sentence endings (. ! ?) followed by space
  const matches = [...searchRegion.matchAll(/[.!?]\s+/g)];
  if (matches.length > 0) {
    // Find closest to target
    let best = matches[0];
    for (const m of matches) {
      if (Math.abs(searchStart + m.index - targetLength) < Math.abs(searchStart + best.index - targetLength)) {
        best = m;
      }
    }
    return searchStart + best.index + best[0].length;
  }

  // Fallback: split at word boundary near target
  const spaceIdx = text.lastIndexOf(' ', targetLength);
  return spaceIdx > 0 ? spaceIdx : targetLength;
}
