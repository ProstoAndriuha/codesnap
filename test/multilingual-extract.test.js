import test from 'node:test';
import assert from 'node:assert/strict';
import { extractVerification } from '../lib/index.js';
import { extractCodes, extractActionLinks, siteIdentity, lifetimeSeconds } from '../src/core.js';

// Multilingual OTP & activation-link fixtures for issue #156.
// Each language has: a 6-digit OTP email, an alphanumeric code, an
// activation-link email with a native-language CTA label, and negative
// cases where order IDs / years must NOT be extracted as codes.

function verify(mail, origin) {
  const now = Date.now();
  return extractVerification({ ...mail, timestamp: now - 1000 }, origin ? { origin, now } : { now });
}

test('German (de): OTP, alphanumeric code, activation link, order/year negatives', () => {
  const otp = verify({
    from: 'Sicherheit <sicherheit@beispiel.de>',
    subject: 'Ihr Bestätigungscode',
    body: 'Hallo,\nIhr Bestätigungscode lautet 519382.\nDer Code ist 10 Minuten gültig. Bitte geben Sie ihn nicht weiter.\nIhre Bestellnummer: 847291.'
  });
  assert.equal(otp.code, '519382');
  assert.deepEqual(otp.codes, ['519382']);

  assert.deepEqual(extractCodes('Ihr Bestätigungscode lautet A7K92P.'), ['A7K92P']);
  assert.deepEqual(extractCodes('Geben Sie den folgenden Sicherheitscode ein: 284917'), ['284917']);

  const link = verify({
    from: 'Beispiel <noreply@app.example.de>',
    subject: 'Bitte bestätigen Sie Ihre E-Mail-Adresse',
    body: 'Bitte klicken Sie auf den Link, um Ihre E-Mail-Adresse zu bestätigen.',
    html: '<p>Bitte klicken Sie auf den Link, um Ihre E-Mail-Adresse zu bestätigen:</p><a href="https://app.example.de/verify?token=abcdefgh12345678">E-Mail-Adresse bestätigen</a><p><a href="https://app.example.de/abmelden">Abmelden</a></p>'
  }, 'https://app.example.de');
  assert.equal(link.link?.url, 'https://app.example.de/verify?token=abcdefgh12345678');

  assert.deepEqual(extractCodes('Ihre Bestellnummer: 483921.'), []);
  assert.deepEqual(extractCodes('Ihre Bestellnummer lautet 483921. Ihr Bestätigungscode lautet 519382.'), ['519382']);
  assert.deepEqual(extractCodes('© 2026 Beispiel GmbH. Ihr Bestätigungscode lautet 519382.'), ['519382']);
});

test('French (fr): OTP, alphanumeric code, activation link, order/year negatives', () => {
  const otp = verify({
    from: 'Sécurité <securite@exemple.fr>',
    subject: 'Votre code de vérification',
    body: 'Bonjour,\nVotre code de vérification est 628491.\nCe code est valable pendant 10 minutes. Ne le partagez avec personne.\nVotre numéro de commande est le 847291.'
  });
  assert.equal(otp.code, '628491');
  assert.deepEqual(otp.codes, ['628491']);

  assert.deepEqual(extractCodes('Votre code de vérification est AB12CD.'), ['AB12CD']);
  assert.deepEqual(extractCodes('Voici votre code de confirmation : 739201. Ce code est valable pendant 10 minutes.'), ['739201']);

  const link = verify({
    from: 'Exemple <noreply@app.example.fr>',
    subject: 'Confirmez votre adresse e-mail',
    body: 'Cliquez sur le lien pour confirmer votre adresse e-mail.',
    html: '<p>Cliquez sur le lien pour confirmer votre adresse e-mail :</p><a href="https://app.example.fr/verify?token=abcdefgh12345678">Confirmer mon adresse e-mail</a><p><a href="https://app.example.fr/desinscription">Se désinscrire</a></p>'
  }, 'https://app.example.fr');
  assert.equal(link.link?.url, 'https://app.example.fr/verify?token=abcdefgh12345678');

  assert.deepEqual(extractCodes('Votre numéro de commande est le 483921.'), []);
  assert.deepEqual(extractCodes('Votre numéro de commande est le 483921. Votre code de vérification est 628491.'), ['628491']);
  assert.deepEqual(extractCodes('Merci pour votre inscription en 2026. Votre code de vérification est 628491.'), ['628491']);
});

test('Spanish (es): OTP, alphanumeric code, activation link, order/year negatives', () => {
  const otp = verify({
    from: 'Seguridad <seguridad@ejemplo.es>',
    subject: 'Su código de verificación',
    body: 'Hola,\nSu código de verificación es 384920.\nEste código caduca en 10 minutos. No lo comparta con nadie.\nSu número de pedido es 847291.'
  });
  assert.equal(otp.code, '384920');
  assert.deepEqual(otp.codes, ['384920']);

  assert.deepEqual(extractCodes('Su código de confirmación es K9M4P2.'), ['K9M4P2']);
  assert.deepEqual(extractCodes('Tu código de acceso es 572910.'), ['572910']);

  const link = verify({
    from: 'Ejemplo <noreply@app.example.es>',
    subject: 'Confirma tu correo electrónico',
    body: 'Haz clic en el enlace para confirmar tu correo electrónico.',
    html: '<p>Haz clic en el enlace para confirmar tu correo electrónico:</p><a href="https://app.example.es/verify?token=abcdefgh12345678">Confirmar mi correo electrónico</a><p><a href="https://app.example.es/darse-de-baja">Darse de baja</a></p>'
  }, 'https://app.example.es');
  assert.equal(link.link?.url, 'https://app.example.es/verify?token=abcdefgh12345678');

  assert.deepEqual(extractCodes('Su número de pedido es 483921.'), []);
  assert.deepEqual(extractCodes('Su número de pedido es 483921. Su código de verificación es 384920.'), ['384920']);
  assert.deepEqual(extractCodes('Gracias por registrarte en 2026. Su código de verificación es 384920.'), ['384920']);
});

test('Ukrainian (uk): OTP, alphanumeric code, activation link, order/year negatives', () => {
  const otp = verify({
    from: 'Безпека <bezpeka@pryklad.ua>',
    subject: 'Ваш код підтвердження',
    body: 'Вітаємо,\nВаш код підтвердження: 573920.\nКод дійсний протягом 10 хвилин. Нікому не повідомляйте цей код.\nНомер вашого замовлення: 847291.'
  });
  assert.equal(otp.code, '573920');
  assert.deepEqual(otp.codes, ['573920']);

  assert.deepEqual(extractCodes('Ваш одноразовий код для входу: 839102'), ['839102']);
  assert.deepEqual(extractCodes('Ваш код підтвердження: A7K92P.'), ['A7K92P']);

  const link = verify({
    from: 'Приклад <noreply@app.example.ua>',
    subject: 'Підтвердьте свою електронну адресу',
    body: 'Перейдіть за посиланням, щоб підтвердити свою електронну адресу.',
    html: '<p>Перейдіть за посиланням, щоб підтвердити свою електронну адресу:</p><a href="https://app.example.ua/verify?token=abcdefgh12345678">Підтвердити електронну адресу</a><p><a href="https://app.example.ua/unsubscribe">Відписатися</a></p>'
  }, 'https://app.example.ua');
  assert.equal(link.link?.url, 'https://app.example.ua/verify?token=abcdefgh12345678');

  assert.deepEqual(extractCodes('Номер вашого замовлення: 483921.'), []);
  assert.deepEqual(extractCodes('Номер вашого замовлення: 483921. Ваш код підтвердження: 573920.'), ['573920']);
  assert.deepEqual(extractCodes('Дякуємо за реєстрацію у 2026 році. Ваш код підтвердження: 573920.'), ['573920']);
});

test('Japanese (ja): OTP, alphanumeric code, activation link, order/year negatives', () => {
  const otp = verify({
    from: 'セキュリティ <security@example.jp>',
    subject: '認証コードのお知らせ',
    body: 'こんにちは。\n認証コードは 483921 です。\nこのコードは10分間有効です。コードを他人と共有しないでください。\nご注文番号は 847291 です。'
  });
  assert.equal(otp.code, '483921');
  assert.deepEqual(otp.codes, ['483921']);

  assert.deepEqual(extractCodes('認証コードは K9M4P2 です。'), ['K9M4P2']);
  assert.deepEqual(extractCodes('確認コード：739201。このコードは10分間有効です。'), ['739201']);
  assert.deepEqual(extractCodes('ワンタイムパスワード：582914'), ['582914']);

  const link = verify({
    from: 'Example <noreply@app.example.jp>',
    subject: 'メールアドレスの確認',
    body: '以下のリンクをクリックして、メールアドレスを確認してください。',
    html: '<p>以下のリンクをクリックして、メールアドレスを確認してください：</p><a href="https://app.example.jp/verify?token=abcdefgh12345678">メールアドレスを確認する</a><p><a href="https://app.example.jp/unsubscribe">配信停止</a></p>'
  }, 'https://app.example.jp');
  assert.equal(link.link?.url, 'https://app.example.jp/verify?token=abcdefgh12345678');

  assert.deepEqual(extractCodes('ご注文番号は 483921 です。'), []);
  assert.deepEqual(extractCodes('ご注文番号は 483921 です。認証コードは 573920 です。'), ['573920']);
  assert.deepEqual(extractCodes('2026年にご登録ありがとうございます。認証コードは 483921 です。'), ['483921']);
});

test('Chinese (zh): OTP, alphanumeric code, activation link, order/year negatives', () => {
  const otp = verify({
    from: '安全中心 <security@example.cn>',
    subject: '您的验证码',
    body: '您好，\n您的验证码是 638291，有效期为 10 分钟。请勿将验证码告诉他人。\n您的订单号是 847291。'
  });
  assert.equal(otp.code, '638291');
  assert.deepEqual(otp.codes, ['638291']);

  assert.deepEqual(extractCodes('您的登录验证码为 A7K92P。'), ['A7K92P']);
  assert.deepEqual(extractCodes('本次提现验证码：847392'), ['847392']);

  const link = verify({
    from: 'Example <noreply@app.example.cn>',
    subject: '请确认您的邮箱地址',
    body: '请点击以下链接激活您的帐户。',
    html: '<p>请点击以下链接激活您的帐户：</p><a href="https://app.example.cn/verify?token=abcdefgh12345678">确认邮箱地址</a><p><a href="https://app.example.cn/unsubscribe">退订</a></p>'
  }, 'https://app.example.cn');
  assert.equal(link.link?.url, 'https://app.example.cn/verify?token=abcdefgh12345678');

  assert.deepEqual(extractCodes('您的订单号是 483921。'), []);
  assert.deepEqual(extractCodes('您的订单号是 483921。您的验证码是 638291。'), ['638291']);
  assert.deepEqual(extractCodes('感谢您在 2026 年注册。您的验证码是 638291。'), ['638291']);
});

test('multilingual expiry phrasing maps to the right code lifetime', () => {
  assert.equal(lifetimeSeconds('Ce code est valable pendant 10 minutes.'), 600);
  assert.equal(lifetimeSeconds('Este código caduca en 10 minutos.'), 600);
  assert.equal(lifetimeSeconds('Код дійсний протягом 10 хвилин.'), 600);
  assert.equal(lifetimeSeconds('Der Code ist 10 Minuten gültig.'), 600);
  assert.equal(lifetimeSeconds('このコードは10分間有効です。'), 600);
  assert.equal(lifetimeSeconds('您的验证码有效期为 10 分钟。'), 600);
});

test('native-language activation CTA labels are recognised without a tokenised URL', () => {
  // Token-less links on localised paths only score via the CTA label plus
  // domain relation, so these assertions fail without the native CTA stems
  // in CTA_LABEL_PATTERN.
  const cases = [
    ['de', 'https://app.example.de/konto/bestaetigen', '<a href="https://app.example.de/konto/bestaetigen">E-Mail-Adresse bestätigen</a>'],
    ['fr', 'https://app.example.fr/compte/verifier', '<a href="https://app.example.fr/compte/verifier">Vérifier votre adresse e-mail</a>'],
    ['es', 'https://app.example.es/cuenta/activar', '<a href="https://app.example.es/cuenta/activar">Activar tu cuenta</a>'],
    ['uk', 'https://app.example.ua/account/pidtverdzhennya', '<a href="https://app.example.ua/account/pidtverdzhennya">Підтвердити електронну адресу</a>'],
    ['ja', 'https://app.example.jp/account/ninsho', '<a href="https://app.example.jp/account/ninsho">メールアドレスを確認する</a>'],
    ['zh', 'https://app.example.cn/account/jihuo', '<a href="https://app.example.cn/account/jihuo">激活您的帐户</a>']
  ];
  for (const [lang, origin, html] of cases) {
    const links = extractActionLinks({ html, body: '' }, siteIdentity(origin));
    assert.equal(links.length, 1, lang);
    assert.equal(links[0].domainRelated, true, lang);
  }
});
