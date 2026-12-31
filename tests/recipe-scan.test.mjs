import test from 'node:test';
import assert from 'node:assert/strict';
import {parseRecipePages,recipeIngredient,maxRecipePages,maxRecipePageText} from '../dist/recipe-scan.js';

test('two pages are combined in order, continuing ingredients and directions',()=>{
 const r=parseRecipePages(['Vegetable Soup\nServes 4\nPrep time: 15 minutes\nIngredients\n1 1/2 cups carrots\n2 cloves garlic','Page 2\n2 tbsp olive oil\n1/2 tsp salt\nCook time: 30 minutes\nDirections\n1. Heat oil.\n2. Add vegetables.\n3. Simmer until tender.']);
 assert.equal(r.name,'Vegetable Soup');assert.equal(r.servings,4);assert.equal(r.minutes,45);
 assert.deepEqual(r.ingredients.map(({name,quantity,unit})=>[name,quantity,unit]),[['carrots',1.5,'cup'],['garlic',2,'clove'],['olive oil',2,'tbsp'],['salt',0.5,'tsp']]);
 assert.equal(r.steps,'Heat oil.\nAdd vegetables.\nSimmer until tender.');
});
test('directions can span pages and repeated title/page numbers stay out of instructions',()=>{
 const r=parseRecipePages(['Baked Beans\nIngredients\n1 can beans\nDirections\n1. Drain beans.\n2. Heat pan.','Baked Beans\nPage 2 of 2\n3. Add beans.\n4. Serve.']);
 assert.equal(r.steps,'Drain beans.\nHeat pan.\nAdd beans.\nServe.');assert.equal(r.ingredients.length,1);
});
test('unicode fractions, mixed fractions, bound quantities, and uncertain measures',()=>{
 assert.deepEqual(recipeIngredient('1\u00bd cups flour'),{name:'flour',quantity:1.5,unit:'cup',uncertain:false});
 assert.deepEqual(recipeIngredient('\u00bc teaspoon salt'),{name:'salt',quantity:.25,unit:'tsp',uncertain:false});
 assert.equal(recipeIngredient('2-3 eggs').uncertain,true);
 assert.equal(recipeIngredient('Salt to taste').uncertain,true);
 assert.equal(recipeIngredient('1 pinch salt').uncertain,true);
 assert.equal(recipeIngredient('1/0 cups flour').uncertain,true);
});
test('page limit and excessive text raise errors instead of losing text',()=>{
 assert.throws(()=>parseRecipePages(Array(maxRecipePages+1).fill('text')),/12/);
 assert.throws(()=>parseRecipePages(['x'.repeat(maxRecipePageText+1)]),/20,000/);
});
test('empty and missing sections prompt review without fabricating instructions',()=>{
 const r=parseRecipePages(['Recipe title']);assert.equal(r.ingredients.length,0);assert.equal(r.steps,'');assert.ok(r.warnings.length>=4);
});
