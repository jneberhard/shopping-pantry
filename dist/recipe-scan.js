import { allUnits } from './units.js';

export const maxRecipePages=12, maxRecipePageText=20000, maxRecipeIngredients=100, maxRecipeSteps=20000;
const aliases={teaspoon:'tsp',teaspoons:'tsp',tsp:'tsp',t:'tsp',tablespoon:'tbsp',tablespoons:'tbsp',tbsp:'tbsp',tbs:'tbsp',cup:'cup',cups:'cup',c:'cup',ounce:'oz',ounces:'oz',oz:'oz',pound:'lb',pounds:'lb',lb:'lb',lbs:'lb',gram:'g',grams:'g',g:'g',kilogram:'kg',kilograms:'kg',kg:'kg',milliliter:'ml',milliliters:'ml',ml:'ml',liter:'l',liters:'l',l:'l',clove:'clove',cloves:'clove',slice:'slice',slices:'slice',can:'can',cans:'can',jar:'jar',jars:'jar',bottle:'bottle',bottles:'bottle',bag:'bag',bags:'bag',box:'box',boxes:'box',package:'package',packages:'package',each:'each'};
const fractions={'\u00bd':'1/2','\u00bc':'1/4','\u00be':'3/4','\u2153':'1/3','\u2154':'2/3','\u215b':'1/8','\u215c':'3/8','\u215d':'5/8','\u215e':'7/8','\u2155':'1/5','\u2156':'2/5','\u2157':'3/5','\u2158':'4/5','\u2159':'1/6','\u215a':'5/6'};
const clean=s=>s.trim().replace(/^[\u2022\u25cf\u25aa]\s*|^[-*]\s+/,'').trim();
const fractionValue=s=>s.split(/\s+/).reduce((sum,p)=>{const [a,b]=p.split('/').map(Number);return sum+(b===undefined?a:a/b);},0);
const instructionStart=/^(?:step\s+\d+[:.) -]*|\d+[.)]\s+|(?:preheat|heat|combine|mix|stir|add|pour|bake|cook|place|whisk|chop|bring|simmer|reduce|serve|spread|melt|beat|fold|transfer|season|cover|remove|set|let|drain|rinse|in a|in the)\b)/i;
const ingredientHeading=/^(?:ingredients?|what you(?:'ll| will) need)\s*[:.]?\s*$/i;
const stepsHeading=/^(?:instructions?|directions?|method|preparation|steps?|how to make(?: it)?|cooking instructions)\s*[:.]?\s*$/i;
const noteHeading=/^(?:notes?|tips?|nutrition(?: facts| information)?|storage|serving suggestions|equipment)\s*[:.]?\s*$/i;
const pageLine=/^(?:page\s*\d+(?:\s*(?:of|\/)\s*\d+)?|\d+\s*\/\s*\d+|\(?continued(?:\s+on\s+next\s+page)?\)?\.?|\d+)$/i;

/** Parse a proposed ingredient; uncertain amounts are flagged for review, never silently converted. */
export function recipeIngredient(raw){
  const text=clean(raw).replace(/[\u00bc\u00bd\u00be\u2153-\u215e]/g,m=>fractions[m]?' '+fractions[m]+' ':m).replace(/(\d)\s*\/\s*(\d)/g,'$1/$2').replace(/^(\d+)-(\d+\/\d+)/,'$1 $2').replace(/\s+/g,' ').trim();
  const m=text.match(/^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?|\.\d+)\s*(.*)$/);
  if(!m || !m[2] || /^[-\u2013\u2014]\s*\d/.test(m[2]))return {name:clean(raw).slice(0,100),quantity:1,unit:'each',uncertain:true};
  let quantity=fractionValue(m[1]),rest=m[2].trim(),unit='each',uncertain=false;
  if(!Number.isFinite(quantity)||quantity<0.001||quantity>1000000)return {name:clean(raw).slice(0,100),quantity:1,unit,uncertain:true};
  const u=rest.match(/^([a-zA-Z]+)\.?\s+(.+)$/);
  if(u&&aliases[u[1].toLowerCase()]){unit=u[1]==='T'?'tbsp':aliases[u[1].toLowerCase()];rest=u[2].replace(/^of\s+/i,'').trim();}
  // Unknown measures and package sizes stay in the ingredient text for manual correction.
  else if(/^(?:pinch|dash|handful|bunch|sprig|stick|head|quart|pint|gallon|packet|scoop|drop|small|medium|large)\b|\(\d/i.test(rest))uncertain=true;
  if(!allUnits.includes(unit)||!rest||rest.length>100||/\b(?:to taste|as needed|optional)\b/i.test(rest))uncertain=true;
  return {name:rest.slice(0,100)||clean(raw).slice(0,100),quantity,unit,uncertain};
}

/** Combine pages in the chosen order, retaining the section across page boundaries. */
export function parseRecipePages(pages){
  if(!Array.isArray(pages)||pages.length>maxRecipePages)throw Error('Add up to 12 recipe pages.');
  if(pages.some(p=>typeof p!=='string'||p.length>maxRecipePageText))throw Error('Each page may contain up to 20,000 characters.');
  let name='',description='',minutes=0,prep=0,cook=0,servings=0,section='',ingredients=[],steps=[],warnings=[];
  for(const page of pages){
    for(const original of page.split(/\r?\n/)){
      const line=clean(original);
      if(!line||pageLine.test(line)||line.toLowerCase()===name.toLowerCase())continue;
      const serving=line.match(/^(?:serves|servings?|yield|makes)\s*:?\s*(\d+)(?:\s+(?:servings?|people|portions?))?\s*$/i);
      if(serving){if(+serving[1]>0&&+serving[1]<=100)servings=+serving[1];continue;}
      const time=line.match(/^(total(?: time)?|prep(?:aration)?(?: time)?|cook(?:ing)?(?: time)?|time)\s*:?\s*(?:(\d+)\s*(?:hours?|hrs?|h)\s*)?(?:(\d+)\s*(?:minutes?|mins?|m))?\s*$/i);
      if(time&&(time[2]||time[3])){const n=Number(time[2]||0)*60+Number(time[3]||0);if(n>0&&n<=1440){if(/^prep/i.test(time[1]))prep=n;else if(/^cook/i.test(time[1]))cook=n;else minutes=n;}continue;}
      if(ingredientHeading.test(line)){section='ingredients';continue;}
      if(stepsHeading.test(line)){section='steps';continue;}
      if(noteHeading.test(line)){section='notes';warnings.push('Notes or nutrition text was not included; review the source pages.');continue;}
      if(section==='notes')continue;
      if(!name&&!section&&!instructionStart.test(line)&&!/^\d/.test(line)){name=line.slice(0,100);continue;}
      if(section==='steps'||instructionStart.test(line)){
        section='steps';
        const numbered=/^(?:step\s+\d+[:.) -]*|\d+[.)]\s+)/i.test(line);
        const step=line.replace(/^(?:step\s+\d+[:.) -]*|\d+[.)]\s+)/i,'').trim();
        if(!step)continue;
        if(!numbered&&steps.length&&!instructionStart.test(line)&&!/^[A-Z]/.test(line))steps[steps.length-1]+=' '+step;
        else steps.push(step);
        continue;
      }
      if(section==='ingredients'||/^(?:\d|\.\d|[\u00bc\u00bd\u00be\u2153-\u215e])/.test(line)){
        section='ingredients';ingredients.push(recipeIngredient(line));continue;
      }
      if(name&&!description)description=line.slice(0,300);
      else if(name)warnings.push('Some text before the ingredients was not imported; review the source pages.');
    }
  }
  if(ingredients.length>maxRecipeIngredients)throw Error('More than 100 ingredients detected. Edit the page text or split into separate recipes.');
  const stepText=steps.join('\n');if(stepText.length>maxRecipeSteps)throw Error('Cooking instructions exceed 20,000 characters. Edit the page text before reviewing.');
  if(!name)warnings.push('Recipe name was not detected; enter it before saving.');
  if(!ingredients.length)warnings.push('No ingredients were detected. Add an Ingredients heading in the page text, or enter them manually.');
  if(!steps.length)warnings.push('No instructions were detected. Add a Directions heading in the page text, or enter them manually.');
  if(ingredients.some(i=>i.uncertain))warnings.push('Some measurements could not be interpreted. Check each ingredient and its quantity/unit.');
  if(!servings)warnings.push('Serving count was not detected; verify the suggested serving count.');
  if(!minutes&&!prep&&!cook)warnings.push('Cooking time was not detected; verify the suggested time.');
  return {name,description,minutes:minutes||Math.min(prep+cook,1440)||30,servings:servings||2,category:'Other',ingredients,steps:stepText,warnings:[...new Set(warnings)]};
}
