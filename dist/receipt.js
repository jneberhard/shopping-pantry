import { normalize } from './logic.js';
import { aisleKeys, groceryAisle } from './grocery-aisles.js';
import { storageLocations, maxStockQuantity } from './purchases.js';
import { allUnits } from './units.js';

export const maxReceiptItems = 100;
export const maxReceiptText = 20000;
const plain = text => text.replace(/\s+/g, ' ').trim();
const price = /(?:\s|^)\$?\s*-?\d{1,7}[.,]\d{2}\s*(?:[A-Z*]{1,3})?\s*$/i;
const nonItem = /^(?:\*+\s*)?(?:subtotal|sub\s*total|(?:grand\s+)?total\b|balance|amount\s+due|tax\b|sales\s+tax|vat\b|cash\b|change\b|credit\b|debit\b|visa\b|mastercard\b|amex\b|discover\b|ebt\b|payment\b|tender\b|card\b|account\b|auth(?:orization)?\b|approval\b|transaction\b|receipt\b|register\b|cashier\b|store\s*#|thank\b|savings\b|save\b|saved\b|you\s+saved\b|discount\b|coupon\b|rewards\b|loyalty\b|deposit\b|drink\s+deposit\b|bag\s+fee\b|rounding\b|refund\b|return\b|void\b|promo\b|member\b|items\s+sold\b|item\s+count\b|change\s+due\b)/i;
const total = /^(?:\*+\s*)?(?:sub\s*total|grand\s+total|total\b|amount\s+due|balance\s+due)/i;
const nonFood = /\b(?:detergent|laundry|soap|shampoo|conditioner|toothpaste|toothbrush|bleach|disinfectant|paper\s+towels?|toilet\s+paper|tissue|pet\s+food|dog\s+food|cat\s+food|diapers?|trash\s+bags?|gift\s+card|battery|batteries|napkins?|cleaner)\b/i;
const negative = /(?:^|\s)-\s*\$?\s*\d+[.,]\d{2}\s*[A-Z*]*$|\d+[.,]\d{2}\s*-\s*$/i;
const measure = { lb:'lb', lbs:'lb', oz:'oz', kg:'kg', g:'g', ml:'ml', l:'l' };

function amount(line) {
  const match = line.match(/^(\d+(?:[.,]\d+)?)\s*(lb|lbs|oz|kg|g|ml|l)?\s*(?:@|x|×)\s*\$?\s*\d+(?:[.,]\d{2})(?:\s*\/\s*(?:lb|kg|each))?(?:\s+\$?\d+[.,]\d{2})?$/i);
  if (!match) return null;
  const quantity = Number(match[1].replace(',', '.'));
  return quantity > 0 && quantity <= maxStockQuantity
    ? { quantity, unit: measure[match[2]?.toLowerCase()] || 'each' }
    : null;
}

function titleCase(name) {
  return name === name.toUpperCase() ? name.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()) : name;
}
export function receiptDefaults(name, pantry, unit='each') {
  const exact = pantry.find(item => normalize(item.name) === normalize(name) && item.unit === unit);
  const category = exact && aisleKeys.includes(exact.category) ? exact.category : groceryAisle({ name, unit }, pantry);
  const location = exact && storageLocations.includes(exact.location) ? exact.location
    : category === 'Frozen' ? 'Freezer' : ['Dairy & eggs', 'Protein', 'Produce'].includes(category) ? 'Fridge' : 'Pantry';
  return { category, location };
}

/** Receipt OCR output is a suggestion, never an inventory transaction. */
export function parseReceipt(text, pantry=[]) {
  if (typeof text !== 'string') return [];
  const rows = [];
  let previous = null;
  for (const raw of text.slice(0, maxReceiptText).split(/\r?\n/)) {
    const line = plain(raw);
    if (!line) continue;
    if (total.test(line)) break;
    if (nonItem.test(line) || negative.test(line) || /\b(?:coupon|discount|savings|refund|void)\b/i.test(line)) { previous=null; continue; }
    const detail = amount(line);
    if (detail) {
      if (previous) Object.assign(previous, detail, receiptDefaults(previous.name, pantry, detail.unit));
      previous=null;
      continue;
    }
    // Only suggest priced item lines; phone numbers, addresses and unpriced headers are ignored.
    if (!price.test(line)) { previous=null; continue; }
    let name = line.replace(price, '').trim()
      .replace(/^[A-Z*]\s+(?=\d{5,})/i, '')
      .replace(/^\d{5,14}\s+/, '').replace(/\s+\d{8,14}$/, '')
      .replace(/^[*#]+\s*/, '').trim();
    let quantity = 1, unit = 'each';
    const count = name.match(/^(\d+(?:[.,]\d+)?)\s*(lb|lbs|oz|kg|g|ml|l)?\s*(?:x|×|@)\s+(.+)$/i);
    if (count) {
      quantity=Number(count[1].replace(',', '.')); unit=measure[count[2]?.toLowerCase()]||'each'; name=count[3];
    }
    if (!/[a-z]{2}/i.test(name) || name.length>100 || quantity<=0 || quantity>maxStockQuantity || nonItem.test(name)
      || /^(?:\d+\s+)?(?:st|rd|ave|blvd|street|road)\b/i.test(name)) { previous=null; continue; }
    name=titleCase(plain(name));
    const row = { name, quantity, unit, ...receiptDefaults(name, pantry, unit), include: !nonFood.test(name), source:line };
    rows.push(row);
    previous=row;
    if (rows.length === maxReceiptItems) break;
  }
  return rows;
}

/** Apply reviewed rows atomically, leaving shopping-list records and packaged/barcoded stock intact. */
export function addReceiptItems(state, rows, makeId=()=>crypto.randomUUID()) {
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > maxReceiptItems) throw Error('Select between 1 and 100 receipt items.');
  const pantry = state.pantry.map(item => ({ ...item }));
  for (const row of rows) {
    const name = typeof row.name === 'string' ? plain(row.name) : '';
    const { quantity, unit, category, location } = row;
    if (!name || name.length > 100 || !Number.isFinite(quantity) || quantity <= 0 || quantity > maxStockQuantity ||
        !allUnits.includes(unit) || !aisleKeys.includes(category) || !storageLocations.includes(location)) {
      throw Error('Check each selected item’s name, positive quantity, unit, category and storage location.');
    }
    const existing = pantry.find(item => normalize(item.name) === normalize(name) && item.unit === unit
      && item.location === location && !item.barcode && item.packageQuantity == null && item.packageUnit == null
      && !item.expiry && item.category === category);
    if (existing) {
      const sum = existing.quantity + quantity;
      if (sum > maxStockQuantity) throw Error(name + ' would exceed the maximum pantry quantity.');
      existing.quantity=sum;
    } else {
      if (pantry.length >= 1000) throw Error('Your kitchen has reached the 1,000 pantry item limit.');
      pantry.push({ id:makeId(), name, quantity, unit, category, location, expiry:'' });
    }
  }
  return { ...state, pantry };
}
