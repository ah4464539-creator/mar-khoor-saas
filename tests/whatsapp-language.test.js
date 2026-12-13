import test from 'node:test';
import assert from 'node:assert/strict';
import { detectLanguage, languageRule, conversationLanguage } from '../src/whatsapp-language.js';

test('short Pakistani chat spellings are Roman Urdu, not English', () => {
  assert.equal(detectLanguage('Menu ma kia ha'), 'roman_ur');
  assert.equal(detectLanguage('Mje koi Acha sa menu btao'), 'roman_ur');
  assert.equal(detectLanguage('Kitne ka hai?'), 'roman_ur');
  assert.equal(detectLanguage('mujhe 2 biryani chahiye'), 'roman_ur');
});

test('English is detected only when it reads like English', () => {
  assert.equal(detectLanguage('I want the main course, do you deliver?'), 'en');
  assert.equal(detectLanguage('Can I get two coffees please'), 'en');
  assert.equal(detectLanguage('Is it spicy?'), 'en');
  // Other Latin-script languages are left to the AI to mirror.
  assert.equal(detectLanguage('mnu lg rya me meta nal gal kr rai an'), null);
  assert.equal(detectLanguage('Je voudrais un café'), null);
});

test('short replies keep the conversation language', () => {
  const urdu = [{ role: 'user', content: 'Menu ma kia ha' }, { role: 'assistant', content: 'Hamare menu mein ...' }];
  for (const t of ['Order it', 'Yes', '1']) assert.equal(conversationLanguage(t, urdu), 'roman_ur', t);
  assert.equal(conversationLanguage('I would like to switch to English please', urdu), 'en');
  const english = [{ role: 'user', content: 'What is on the menu today please?' }];
  assert.equal(conversationLanguage('Yes', english), 'en');
  assert.equal(conversationLanguage('Yes', []), 'en');
  assert.equal(conversationLanguage('1', []), null);
});

test('the rule always asks for the customer language and allows switching', () => {
  assert.match(languageRule('roman_ur'), /Roman Urdu.*unless they ask for another language/);
  assert.match(languageRule(null), /whatever it is; if the customer asks you to use another language, switch to it/);
});
