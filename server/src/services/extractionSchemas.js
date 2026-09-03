/**
 * Extraction Schemas — centralized definitions for structured extraction.
 *
 * Each schema defines:
 *   - type: extraction type identifier
 *   - label: human-readable name
 *   - fields: array of { name, label, type, description }
 *   - retrievalQuery: search query to find relevant chunks
 */

export const EXTRACTION_SCHEMAS = {
  invoice: {
    type: 'invoice',
    label: 'Invoice',
    retrievalQuery: 'invoice vendor amount tax total due date payment number',
    fields: [
      { name: 'vendor',        label: 'Vendor',         type: 'string',  description: 'The company or person issuing the invoice' },
      { name: 'invoiceNumber', label: 'Invoice Number',  type: 'string',  description: 'The invoice reference number' },
      { name: 'amount',        label: 'Amount',          type: 'number',  description: 'The total amount before tax' },
      { name: 'dueDate',       label: 'Due Date',        type: 'string',  description: 'The payment due date' },
      { name: 'tax',           label: 'Tax',             type: 'number',  description: 'The tax amount' },
    ],
  },

  general: {
    type: 'general',
    label: 'General Document',
    retrievalQuery: 'title author organization date subject summary purpose',
    fields: [
      { name: 'title',        label: 'Title',         type: 'string', description: 'The document title or main heading' },
      { name: 'documentType', label: 'Document Type',  type: 'string', description: 'Type of document (e.g., report, policy, memo, lab report)' },
      { name: 'date',         label: 'Date',           type: 'string', description: 'The document date or publication date' },
      { name: 'organization', label: 'Organization',   type: 'string', description: 'The organization or author institution' },
      { name: 'summary',      label: 'Summary',        type: 'string', description: 'A brief summary of the document content' },
    ],
  },
};

/**
 * Get a schema by type.
 * @param {string} type
 * @returns {object|null}
 */
export function getSchema(type) {
  return EXTRACTION_SCHEMAS[type] || null;
}

/**
 * List all available extraction types.
 * @returns {Array<{type: string, label: string}>}
 */
export function listExtractionTypes() {
  return Object.values(EXTRACTION_SCHEMAS).map(({ type, label }) => ({ type, label }));
}
