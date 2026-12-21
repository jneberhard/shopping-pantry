import {normalize} from './logic.js';

// Keys reuse pantry categories, while labels read like departments in a store.
export const groceryAisles=[
  ['Produce','Fruits & vegetables'],
  ['Dairy & eggs','Dairy & eggs'],
  ['Protein','Meat, seafood & proteins'],
  ['Bakery','Bakery & bread'],
  ['Grains','Grains & pasta'],
  ['Canned goods','Canned goods'],
  ['Staples','Pantry staples'],
  ['Frozen','Frozen'],
  ['Other','Other'],
];
export const aisleKeys=groceryAisles.map(([key])=>key);
const rules=[
  ['Frozen',/\b(frozen|ice cream|sorbet|popsicles?)\b/],
  ['Canned goods',/\b(canned|tinned|condensed soup|evaporated milk)\b/],
  ['Staples',/\b(coconut milk|peanut butter|soy sauce|hot sauce|tomato sauce|pasta sauce|tomato paste|olive oil|cooking oil|vegetable oil|canola oil|olive[s]?|pickles?|vinegar|coffee|tea|sugar|salt|peppercorns?|cumin|paprika|cinnamon|oregano|nutmeg|seasoning|baking powder|baking soda|vanilla extract|maple syrup|honey|jam|jelly|ketchup|mustard|mayonnaise|tahini|pesto|salsa|stock|broth|dry beans|lentils?|nuts?|raisins?|soybeans?|flour)\b/],
  ['Grains',/\b(rice|pasta|spaghetti|noodles?|macaroni|farro|quinoa|oat[s]?|oatmeal|couscous|cereals?|breadcrumbs?|tortilla chips|crackers?)\b/],
  ['Dairy & eggs',/\b(milk|cream|butter|yogurt|yoghurt|cheese|cheddar|parmesan|mozzarella|feta|ricotta|eggs?|kefir|half and half)\b/],
  ['Protein',/\b(chicken|beef|pork|steak|fish|salmon|tilapia|tuna|trout|shrimp|cod|halibut|bacon|turkey|ham|sausage|tofu|tempeh|ground meat|crab|lobster)\b/],
  ['Bakery',/\b(bread|buns?|bagels?|biscuits?|croissants?|tortillas?|pita|baguettes?|loaves|rolls?|english muffins?)\b/],
  ['Produce',/\b(apples?|pears?|bananas?|oranges?|lemons?|limes?|berries|blueberries|strawberries|raspberries|blackberries|grapes?|mango(?:es|s)?|peaches?|plums?|pineapples?|avocados?|melons?|tomato(?:es)?|spinach|lettuce|kale|cabbage|carrots?|onions?|garlic|potato(?:es)?|peppers?|zucchini|celery|cucumbers?|broccoli|cauliflower|mushrooms?|squash|asparagus|brussels sprouts?|green beans?|peas|corn|beets?|radishes?|cilantro|parsley|basil|mint|ginger|scallions?)\b/],
];

export function groceryAisle(row,pantry){
  if(row.manual&&aisleKeys.includes(row.category))return row.category;
  const name=normalize(row.name).replace(/[-–]/g,' ');
  if(rules[0][1].test(name))return 'Frozen';
  if(row.unit==='can'||rules[1][1].test(name))return 'Canned goods';
  const exact=pantry.find(p=>normalize(p.name).replace(/[-–]/g,' ')===name&&aisleKeys.includes(p.category)&&p.category!=='Other');
  if(exact)return exact.category;
  return rules.slice(2).find(([,matcher])=>matcher.test(name))?.[0]||'Other';
}

export function groupedGroceries(rows,pantry){
  const bins=new Map(groceryAisles.map(([key])=>[key,[]]));
  for(const row of rows)bins.get(groceryAisle(row,pantry)).push(row);
  return groceryAisles.map(([key,label])=>({key,label,rows:bins.get(key)})).filter(group=>group.rows.length>0);
}
