import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const source = readFileSync(new URL('../src/fields.js', import.meta.url), 'utf8');
function page(html) {
  const dom = new JSDOM(html, { url: 'https://new-provider.test/verify', runScripts: 'outside-only' });
  dom.window.eval(source);
  return dom;
}

for (const depth of [1, 4, 7]) {
  for (const label of ['Верификация по эл. почте', 'Email verification', 'Verificare prin email', 'Vérification par courriel']) {
    test(`generic verification label survives ${depth} wrappers: ${label}`, () => {
      const dom = page(`<section><p>${label}</p>${'<div>'.repeat(depth)}<input type="number" placeholder="Enter">${'</div>'.repeat(depth)}<a>Switch to Google Authenticator instead</a></section>`);
      const field = dom.window.VerificationFields.detect(dom.window.document);
      assert.equal(field?.channel, 'email');
      assert.equal(field?.type, 'single');
      dom.window.close();
    });
  }
}

test('accessible descriptions and nearest source distinguish app and email codes', () => {
  const dom = page('<p>Email verification</p><section><div id="help">Code from your authentication app</div><input aria-describedby="help" maxlength="6"></section>');
  assert.equal(dom.window.VerificationFields.detect(dom.window.document)?.channel, 'authenticator');
  dom.window.close();
  const email = page('<p id="help">Email authentication code</p><input aria-describedby="help" maxlength="6">');
  assert.equal(email.window.VerificationFields.detect(email.window.document)?.channel, 'email');
  email.window.close();
});

test('active security dialog wins over background code fields', () => {
  const dom = page('<label>Email verification code<input id="background" maxlength="6"></label><div role="dialog"><p>Enter security code sent by email</p><input id="modal" maxlength="6"></div>');
  assert.equal(dom.window.VerificationFields.detect(dom.window.document)?.inputs[0].id, 'modal');
  dom.window.close();
});

test('hidden, inert and unrelated fields cannot become code targets', () => {
  for (const html of [
    '<section style="display:none"><label>Email code<input maxlength="6"></label></section>',
    '<section style="visibility:hidden"><label>Email code<input maxlength="6"></label></section>',
    '<section hidden><label>Email code<input maxlength="6"></label></section>',
    '<section inert><label>Email code<input maxlength="6"></label></section>',
    '<input id="quantity" maxlength="6" inputmode="numeric">',
    '<label>Security code<input name="cvv" maxlength="4"></label>',
    '<label>Promo code<input name="promo-code" maxlength="6"></label>',
    '<label>Enter verification code<input autocomplete="current-password" type="password"></label>',
    '<p>Your email verification code will be sent after login</p><input placeholder="Введите эл. почту">'
  ]) {
    const dom = page(html);
    dom.window.document.querySelector('input').focus();
    assert.equal(dom.window.VerificationFields.detect(dom.window.document), null, html);
    dom.window.close();
  }
});

test('fields named as promo, CVV or postal codes only by their label or nearest text are ignored', () => {
  for (const html of [
    '<label for="f1">Promo code</label><input id="f1" maxlength="8"><p>We sent a code to your email</p>',
    '<label for="f1">CVV (security code)</label><input id="f1" inputmode="numeric" maxlength="4">',
    '<label>CVV security code</label><input inputmode="numeric" maxlength="4">',
    '<label for="f1">Verify your postal code</label><input id="f1" inputmode="numeric" maxlength="5">',
    '<span id="l">Promo code</span><input aria-labelledby="l" name="code" maxlength="8">',
    '<label for="f1">Code</label><input id="f1" maxlength="8" inputmode="numeric" name="code" aria-describedby="d"><p id="d">Voucher from your receipt</p>',
    '<h2>Checkout verification</h2><div>Promo code</div><input inputmode="numeric" maxlength="8">',
    '<div><h3>Voucher code</h3><div><input name="code" inputmode="numeric" maxlength="8"></div></div>'
  ]) {
    const dom = page(html);
    assert.equal(dom.window.VerificationFields.detect(dom.window.document), null, html);
    dom.window.close();
  }
});

test('unrelated excluded words near a real code field do not reject it', () => {
  for (const html of [
    '<p>Amount: 50 USD</p><label for="f1">Verification code</label><input id="f1" maxlength="6">',
    '<p>Amount: 50 USD</p><input placeholder="Verification code" maxlength="6">',
    '<p>Check your email for the code</p><p>Amount: 50 USD</p><input name="code" maxlength="6" inputmode="numeric">',
    '<label for="f1">Enter the verification code to confirm the amount of 50 USD</label><input id="f1" maxlength="6">',
    '<label for="f1">Code</label><input id="f1" maxlength="6" inputmode="numeric" aria-describedby="d"><p id="d">Enter the verification code we emailed to confirm the amount</p>',
    '<label for="f1">Confirm invite</label><input id="f1" autocomplete="one-time-code" maxlength="6">',
    '<h1>Promo codes</h1><section><h2>Enter the code sent to your email</h2><input maxlength="6" inputmode="numeric"></section>'
  ]) {
    const dom = page(html);
    assert.ok(dom.window.VerificationFields.detect(dom.window.document), html);
    dom.window.close();
  }
});

test('focusing an unrelated field near weak code text does not make it eligible', () => {
  const dom = page('<label>Project code<input></label>');
  const { document, VerificationFields } = dom.window;
  const input = document.querySelector('input');
  assert.equal(VerificationFields.detect(document), null);
  input.focus();
  assert.equal(document.activeElement, input);
  assert.equal(VerificationFields.detectAll(document).length, 0);
  assert.equal(VerificationFields.detect(document), null);
  dom.window.close();
});

test('focus breaks ties between eligible fields without outranking a stronger match', () => {
  const dom = page('<input autocomplete="one-time-code"><input autocomplete="one-time-code">');
  const { document, VerificationFields } = dom.window;
  const [first, second] = document.querySelectorAll('input');
  assert.equal(VerificationFields.detect(document).inputs[0], first);
  second.focus();
  assert.equal(VerificationFields.detect(document).inputs[0], second);
  first.maxLength = 6;
  assert.equal(VerificationFields.detect(document).inputs[0], first);
  dom.window.close();
});

test('a minimum-score tie stays ambiguous until one eligible field is focused', () => {
  const dom = page('<label>Verification code<input></label>'.repeat(2));
  const { document, VerificationFields } = dom.window;
  const second = document.querySelectorAll('input')[1];
  assert.equal(VerificationFields.detectAll(document).length, 2);
  assert.equal(VerificationFields.detect(document), null);
  second.focus();
  assert.equal(VerificationFields.detect(document)?.inputs[0], second);
  second.blur();
  assert.equal(VerificationFields.detect(document), null);
  dom.window.close();
});

test('the focused input breaks ties inside a shadow root', () => {
  const dom = page('<div></div>');
  const { document, VerificationFields } = dom.window;
  const root = document.querySelector('div').attachShadow({ mode: 'open' });
  root.innerHTML = '<input autocomplete="one-time-code">'.repeat(2);
  const second = root.querySelectorAll('input')[1];
  second.focus();
  assert.equal(root.activeElement, second);
  assert.equal(VerificationFields.detect(document)?.inputs[0], second);
  dom.window.close();
});

test('low-confidence email candidate cannot mask an explicit authenticator field', () => {
  const dom = page('<input id="email"><label>Google Authenticator code<input id="totp" maxlength="6"></label>');
  assert.equal(dom.window.VerificationFields.detect(dom.window.document)?.inputs[0].id, 'totp');
  dom.window.close();
});

test('email delivery and resend controls identify generic OTP without a code label', () => {
  const dom = page('<section><p>Sent to a***@example.com</p><div><div><input type="number"></div><button>Resend</button></div></section>');
  assert.equal(dom.window.VerificationFields.detect(dom.window.document)?.channel, 'email');
  dom.window.close();
});
