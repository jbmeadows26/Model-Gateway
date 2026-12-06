// Bounded US-English dictionary frontend for Kokoro. No remote fallback or fixture-specific pronunciation overrides.
// CMUdict data is provided separately with its own copyright and license.
const vowels={AA:'ɑ',AE:'æ',AH:'ʌ',AO:'ɔ',AW:'W',AY:'I',EH:'ɛ',ER:'ɜɹ',EY:'A',IH:'ɪ',IY:'i',OW:'O',OY:'Y',UH:'ʊ',UW:'u'};
const consonants={B:'b',CH:'ʧ',D:'d',DH:'ð',F:'f',G:'ɡ',HH:'h',JH:'ʤ',K:'k',L:'l',M:'m',N:'n',NG:'ŋ',P:'p',R:'ɹ',S:'s',SH:'ʃ',T:'t',TH:'θ',V:'v',W:'w',Y:'j',Z:'z',ZH:'ʒ'};
export function parseDictionary(raw){
 const lexicon=new Map();
 for(const line of raw.split(/\r?\n/)){
  const m=line.match(/^([a-z'][a-z'._-]*)\s+([A-Z0-2 ]+?)(?:\s+#.*)?$/);
  if(!m)continue;
  if(!lexicon.has(m[1]))lexicon.set(m[1],m[2].trim().split(/\s+/));
 }
 if(lexicon.size<100000)throw Error('Pronunciation dictionary incomplete.');
 return lexicon;
}
export function phonesForText(input,lexicon){
 if(typeof input!=='string'||!input.trim()||input.length>160)throw Error('Enter up to 160 characters of English text.');
 const normalized=input.trim().replace(/[‘’]/g,"'").replace(/\s+/g,' ').toLowerCase();
 if(!/^[a-z' .,!?;:-]+$/.test(normalized))throw Error('Unsupported text: use English words and basic punctuation.');
 const pieces=normalized.match(/[a-z]+(?:'[a-z]+)*|[ .,!?;:-]/g)||[];
 if(!pieces.some(x=>/[a-z]/.test(x)))throw Error('Text must contain words.');
 let result='';
 for(const piece of pieces){
  if(!/[a-z]/.test(piece)){result+=piece==='-'?' ':piece;continue;}
  const phones=lexicon.get(piece);
  if(!phones)throw Error('Unsupported pronunciation: '+piece);
  for(const phone of phones){
   const m=phone.match(/^([A-Z]+)([012])?$/);if(!m)throw Error('Invalid dictionary phone');
   const [,base,stress]=m;
   if(Object.hasOwn(vowels,base)){
    if(stress===undefined)throw Error('Vowel stress missing');
    const value=base==='AH'&&stress==='0'?'ə':base==='ER'&&stress==='0'?'əɹ':vowels[base];
    result+=(stress==='1'?'ˈ':stress==='2'?'ˌ':'')+value;
   }else if(Object.hasOwn(consonants,base)&&stress===undefined)result+=consonants[base];
   else throw Error('Unsupported dictionary phone: '+phone);
  }
 }
 return result.replace(/ +/g,' ').trim();
}
export function toTokens(input,lexicon,vocab){
 const phones=phonesForText(input,lexicon);
 const tokens=Array.from(phones,ch=>{
  if(!Object.hasOwn(vocab,ch)||!Number.isInteger(vocab[ch])||vocab[ch]<1||vocab[ch]>177)throw Error('Unsupported Kokoro phoneme: '+ch);
  return vocab[ch];
 });
 if(tokens.length<1||tokens.length>200)throw Error('Pronunciation exceeds local synthesis limit.');
 return {phones,tokens};
}
