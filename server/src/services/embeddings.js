import { pipeline, env } from '@huggingface/transformers';
import { resolve } from 'node:path';

const MODEL_ID = 'Xenova/bge-small-en-v1.5'; // ONNX export of BAAI/bge-small-en-v1.5
const DIMENSIONS = 384;
const BATCH_SIZE = 32;
const MAX_LENGTH = 512;

// Disable telemetry
env.DO_NOT_TRACK = true;

// Configure cache directory — persist across deploys on Render
// Falls back to library default if not set
if (process.env.HF_CACHE_DIR) {
  env.cacheDir = process.env.HF_CACHE_DIR;
} else if (process.env.RENDER) {
  // Render: use project directory for persistent caching
  env.cacheDir = resolve(process.env.RENDER_PROJECT_DIR || '.', '.hf-cache');
}

// Model cache — loaded once, reused for all requests
let extractor = null;
let loadingPromise = null;

async function getExtractor() {
  if (extractor) return extractor;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    console.log('[Embeddings] Loading BGE model...');
    const t0 = Date.now();
    const pipe = await pipeline('feature-extraction', MODEL_ID, {
      dtype: 'fp32',
      device: 'cpu',
    });
    console.log(`[Embeddings] Model loaded in ${Date.now() - t0}ms`);
    extractor = pipe;
    return pipe;
  })();

  return loadingPromise;
}

/**
 * Generate embeddings for an array of texts.
 * Returns number[][] where each embedding is DIMENSIONS-dimensional.
 */
export async function generateEmbeddings(texts) {
  if (!texts || texts.length === 0) return [];

  const pipe = await getExtractor();
  const allEmbeddings = [];

  // Process in batches
  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE);

    // pipeline() accepts an array of strings and runs as a batch
    const outputs = await pipe(batch, {
      pooling: 'cls',
      normalize: true,
      max_length: MAX_LENGTH,
    });

    // Each output is a Tensor of shape [1, seq_len, 384] or [batch, seq_len, 384]
    for (let j = 0; j < batch.length; j++) {
      // Get the [CLS] token embedding (first token) — already pooled by 'cls'
      // Shape: [1, 384] after pooling
      const embedding = Array.from(outputs[j].data.slice(0, DIMENSIONS));
      allEmbeddings.push(embedding);
    }
  }

  return allEmbeddings;
}

/** Expose dimensions for other modules */
export const EMBEDDING_DIMENSIONS = DIMENSIONS;
