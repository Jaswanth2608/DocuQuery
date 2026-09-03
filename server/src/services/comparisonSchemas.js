/**
 * Comparison Schemas — definitions for document comparison types.
 */

export const COMPARISON_SCHEMAS = {
  general: {
    type: 'general',
    label: 'General Comparison',
    retrievalQuery: 'compare differences similarities features characteristics key points',
    // Row-based comparison: each row is a category to compare
    categories: [
      'Price / Cost',
      'Features / Capabilities',
      'Quality / Performance',
      'Delivery / Timeline',
      'Support / Service',
      'Terms / Conditions',
    ],
  },

  vendor_proposal: {
    type: 'vendor_proposal',
    label: 'Vendor Proposal',
    retrievalQuery: 'price cost warranty delivery support requirements terms proposal vendor',
    categories: [
      'Price',
      'Warranty',
      'Delivery Time',
      'Support Level',
      'Requirements Met',
    ],
  },
};

export function getComparisonSchema(type) {
  return COMPARISON_SCHEMAS[type] || null;
}

export function listComparisonTypes() {
  return Object.values(COMPARISON_SCHEMAS).map(({ type, label }) => ({ type, label }));
}
