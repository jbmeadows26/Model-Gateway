import test from 'node:test';
import assert from 'node:assert/strict';
import {phonesForText,toTokens,parseDictionary} from '../scripts/kokoro-english-phonemes.mjs';
const lexicon=new Map([['hello',['HH','AH0','L','OW1']],['world',['W','ER1','L','D']],['blue',['B','L','UW1']]]);
test('normal text becomes phonemes, not raw letters or fixed fixture IDs',()=>{
 assert.equal(phonesForText('Hello world.',lexicon),'həlˈO wˈɜɹld.');
 assert.equal(phonesForText('Blue!',lexicon),'blˈu!');
 const vocab=Object.fromEntries(Array.from(new Set('həlˈO wɜɹd.')).map((x,i)=>[x,i+1]));
 assert.equal(toTokens('Hello world.',lexicon,vocab).tokens.length,Array.from('həlˈO wˈɜɹld.').length);
});
test('unknown words, digits, unsupported characters and missing symbols fail closed',()=>{
 for(const input of ['zqxvzz','42','東京','!',''])assert.throws(()=>phonesForText(input,lexicon));
 assert.throws(()=>toTokens('hello',lexicon,{}));
 assert.throws(()=>parseDictionary('hello HH AH0 L OW1'));
});
