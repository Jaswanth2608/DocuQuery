/**
 * Review Schemas — definitions for document review types.
 */

export const REVIEW_SCHEMAS = {
  vendor_proposal: {
    type: 'vendor_proposal',
    label: 'Vendor Proposal',
    retrievalQuery: 'price cost warranty delivery support requirements terms proposal pricing delivery',
    criteria: [
      'Pricing Information',
      'Delivery Timeline',
      'Warranty Coverage',
      'Support and Service',
      'Requirements Coverage',
      'Important Terms and Conditions',
    ],
  },

  contract: {
    type: 'contract',
    label: 'Contract',
    retrievalQuery: 'parties effective date duration termination payment obligations restrictions terms',
    criteria: [
      'Parties Involved',
      'Effective Date and Duration',
      'Termination Provisions',
      'Payment Terms',
      'Obligations and Responsibilities',
      'Key Restrictions or Limitations',
      'Critical Missing Information',
    ],
  },

  invoice: {
    type: 'invoice',
    label: 'Invoice',
    retrievalQuery: 'vendor invoice number date due date subtotal tax total amount payment',
    criteria: [
      'Vendor Information',
      'Invoice Number',
      'Invoice Date',
      'Due Date',
      'Subtotal',
      'Tax',
      'Total Amount',
      'Payment Information',
    ],
  },

  policy: {
    type: 'policy',
    label: 'Policy',
    retrievalQuery: 'scope responsibilities requirements exceptions effective date review update policy',
    criteria: [
      'Scope and Applicability',
      'Responsibilities',
      'Effective Date',
      'Requirements and Compliance',
      'Exceptions',
      'Review and Update Information',
    ],
  },

  general: {
    type: 'general',
    label: 'General Review',
    retrievalQuery: 'purpose key information findings concerns important details summary',
    criteria: [
      'Document Purpose',
      'Key Information',
      'Important Findings',
      'Missing or Incomplete Information',
      'Notable Concerns',
    ],
  },
};

export function getReviewSchema(type) {
  return REVIEW_SCHEMAS[type] || null;
}

export function listReviewTypes() {
  return Object.values(REVIEW_SCHEMAS).map(({ type, label }) => ({ type, label }));
}
