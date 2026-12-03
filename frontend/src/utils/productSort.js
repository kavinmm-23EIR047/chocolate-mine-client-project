const CHOCO_KEYWORDS = [
  'choco',
  'chocolate',
  'truffle',
  'fudge',
  'oreo',
  'brownie',
  'nutella',
  'ferrero',
  'cocoa',
  'mud',
  'dark',
  'black forest',
];

const toLowerText = (val) => {
  if (Array.isArray(val)) return val.join(' ').toLowerCase();
  if (typeof val === 'string') return val.toLowerCase();
  return '';
};

export const isChristmasProduct = (p) => {
  if (!p) return false;
  const combined = `${toLowerText(p.category)} ${toLowerText(p.subCategory)} ${toLowerText(p.occasion)} ${toLowerText(p.name)}`;
  return /\b(christmas|x[\s-]?mas)\b/i.test(combined) || combined.includes('christmas');
};

export const isChocoProduct = (p) => {
  if (!p) return false;
  const flavoursStr = Array.isArray(p.flavours)
    ? p.flavours.map((f) => f?.name || '').join(' ').toLowerCase()
    : '';
  const combinedText = `${toLowerText(p.name)} ${toLowerText(p.subCategory)} ${toLowerText(p.category)} ${toLowerText(p.description)} ${flavoursStr}`;
  return CHOCO_KEYWORDS.some((keyword) => combinedText.includes(keyword));
};

/**
 * Comparator placing Christmas category products first, then chocolate items.
 */
export const compareChristmasFirst = (a, b) => {
  const aXmas = isChristmasProduct(a);
  const bXmas = isChristmasProduct(b);
  if (aXmas && !bXmas) return -1;
  if (!aXmas && bXmas) return 1;

  const aChoco = isChocoProduct(a);
  const bChoco = isChocoProduct(b);
  if (aChoco && !bChoco) return -1;
  if (!aChoco && bChoco) return 1;

  return 0;
};
