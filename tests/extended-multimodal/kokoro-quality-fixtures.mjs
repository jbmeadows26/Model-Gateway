// Fixed before execution, English words only: existing frontend explicitly rejects literal digits.
export const ttsCases=Object.freeze([
 {id:'hello',text:'Hello world.'},
 {id:'sunshine',text:'The sun is shining and the sky is blue.'},
 {id:'spoken-numbers',text:'We counted seven books and twenty three pencils.'},
 {id:'spoken-date',text:'The meeting is on Monday, the fifth of May.'},
 {id:'proper-names',text:'Alice and Robert walked through London.'},
 {id:'punctuation',text:'Wait, please. Are you ready? Yes, I am.'},
 {id:'longer-passage',text:'The morning was quiet, and the birds were singing. We opened the window and watched the clouds move slowly across the sky.'}
].map(Object.freeze));
export const gate=Object.freeze({maxWER:0.2,maxCER:0.15,maxClippedFraction:0.01});
