/**
 * Chunking service — splits extracted text into overlapping chunks
 * suitable for embedding and semantic search.
 *
 * Strategy:
 *  - Target ~900 chars per chunk (~225 tokens)
 *  - Overlap ~150 chars (~37 tokens) between consecutive chunks
 *  - Split on paragraph boundaries first, then sentence boundaries
 *  - Never produce empty chunks
 */

const TARGET_CHUNK_SIZE = 900;
const OVERLAP_SIZE = 150;
const MIN_CHUNK_SIZE = 50;

export function chunkText(text, documentId) {
  if (!text || text.trim().length < MIN_CHUNK_SIZE) return [];

  // Normalize whitespace
  const normalized = text
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Split into paragraphs
  const paragraphs = normalized.split(/\n\n+/).filter(p => p.trim().length > 0);

  const chunks = [];
  let currentChunk = '';
  let chunkIndex = 0;

  for (const paragraph of paragraphs) {
    // If adding this paragraph exceeds target, finalize current chunk
    if (currentChunk.length + paragraph.length > TARGET_CHUNK_SIZE && currentChunk.length >= MIN_CHUNK_SIZE) {
      chunks.push(buildChunk(currentChunk.trim(), documentId, chunkIndex++));
      // Start new chunk with overlap from end of previous
      currentChunk = getOverlap(currentChunk) + '\n\n' + paragraph;
    } else {
      currentChunk = currentChunk ? currentChunk + '\n\n' + paragraph : paragraph;
    }

    // If single paragraph exceeds target, split by sentences
    while (currentChunk.length > TARGET_CHUNK_SIZE * 1.5) {
      const splitPoint = findSentenceBoundary(currentChunk, TARGET_CHUNK_SIZE);
      chunks.push(buildChunk(currentChunk.slice(0, splitPoint).trim(), documentId, chunkIndex++));
      currentChunk = getOverlap(currentChunk.slice(0, splitPoint)) + currentChunk.slice(splitPoint);
    }
  }

  // Don't forget the last chunk
  if (currentChunk.trim().length >= MIN_CHUNK_SIZE) {
    chunks.push(buildChunk(currentChunk.trim(), documentId, chunkIndex++));
  }

  return chunks;
}

function buildChunk(content, documentId, index) {
  return {
    document_id: documentId,
    content,
    chunk_index: index,
    page_number: null,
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
