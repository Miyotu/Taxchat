// E-posta gönderimi (Zoho SMTP). Yapılandırma tamamen ortam değişkenlerinden okunur.
// Gerekli env:
//   SMTP_HOST   (varsayılan: smtp.zoho.com  | EU hesapları için smtp.zoho.eu)
//   SMTP_PORT   (varsayılan: 465)
//   SMTP_SECURE (varsayılan: "true" -> 465 SSL; "false" -> 587 STARTTLS)
//   SMTP_USER   (örn: taxperia@aethrowire.com)
//   SMTP_PASS   (Zoho "uygulamaya özel şifre" önerilir)
//   MAIL_FROM   (varsayılan: "Taxperia <taxperia@aethrowire.com>")
//   PUBLIC_API_URL (varsayılan: https://api.aethrowire.com) -> doğrulama linki tabanı
//
// SMTP yapılandırılmamışsa gönderim yapılmaz; sadece uyarı loglanır (kayıt akışı
// bloklanmaz). Böylece geliştirme ortamında da uygulama çalışmaya devam eder.

let nodemailer = null;
try {
    nodemailer = require('nodemailer');
} catch (_) {
    // nodemailer kurulu değil; `npm install nodemailer` çalıştırılmalı.
    nodemailer = null;
}

const SMTP_HOST = process.env.SMTP_HOST || 'smtp.zoho.com';
const SMTP_PORT = parseInt(process.env.SMTP_PORT || '465', 10);
const SMTP_SECURE = (process.env.SMTP_SECURE || 'true') === 'true';
const SMTP_USER = process.env.SMTP_USER || '';
const SMTP_PASS = process.env.SMTP_PASS || '';
const MAIL_FROM = process.env.MAIL_FROM || 'Taxperia <taxperia@aethrowire.com>';
const PUBLIC_API_URL = (process.env.PUBLIC_API_URL || 'https://api.aethrowire.com').replace(/\/+$/, '');

let transporter = null;
let transporterFailed = false;

function isConfigured() {
    return Boolean(nodemailer && SMTP_USER && SMTP_PASS);
}

function getTransporter() {
    if (transporter || transporterFailed) return transporter;
    if (!isConfigured()) return null;
    try {
        transporter = nodemailer.createTransport({
            host: SMTP_HOST,
            port: SMTP_PORT,
            secure: SMTP_SECURE,
            auth: { user: SMTP_USER, pass: SMTP_PASS }
        });
    } catch (error) {
        transporterFailed = true;
        console.warn('Mailer transport oluşturulamadı:', error.message);
    }
    return transporter;
}

async function sendMail({ to, subject, html, text }) {
    const tx = getTransporter();
    if (!tx) {
        console.warn(
            `[mailer] SMTP yapılandırılmadığı için e-posta gönderilmedi -> ${to} (${subject}). ` +
            'SMTP_USER/SMTP_PASS ayarlayın ve "npm install nodemailer" çalıştırın.'
        );
        return { sent: false, reason: 'not_configured' };
    }
    try {
        await tx.sendMail({ from: MAIL_FROM, to, subject, html, text });
        return { sent: true };
    } catch (error) {
        console.error('[mailer] E-posta gönderilemedi:', error.message);
        return { sent: false, reason: 'send_error', error: error.message };
    }
}

function baseEmailTemplate({ title, bodyHtml, buttonLabel, buttonUrl, footerNote }) {
    return `<!DOCTYPE html>
<html lang="tr">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:#0e1118;font-family:Segoe UI,Arial,sans-serif;color:#f3f5fa;">
  <div style="max-width:520px;margin:0 auto;padding:32px 20px;">
    <div style="background:#1b2030;border:1px solid #2f374b;border-radius:16px;padding:28px;">
      <h1 style="margin:0 0 12px;font-size:20px;color:#ad91ff;">${title}</h1>
      <div style="font-size:14px;line-height:1.6;color:#b7bfce;">${bodyHtml}</div>
      ${buttonUrl ? `<div style="margin:24px 0;text-align:center;">
        <a href="${buttonUrl}" style="display:inline-block;background:#8b5cf6;color:#fff;text-decoration:none;padding:12px 26px;border-radius:10px;font-weight:700;">${buttonLabel}</a>
      </div>
      <div style="font-size:12px;color:#80899b;word-break:break-all;">Buton çalışmazsa bu bağlantıyı kullanın:<br>${buttonUrl}</div>` : ''}
      ${footerNote ? `<p style="margin-top:20px;font-size:12px;color:#80899b;">${footerNote}</p>` : ''}
    </div>
    <p style="text-align:center;font-size:11px;color:#5b6270;margin-top:16px;">Taxperia • AethroWire</p>
  </div>
</body>
</html>`;
}

async function sendVerificationEmail(user, rawToken) {
    const verifyUrl = `${PUBLIC_API_URL}/api/auth/verify/${rawToken}`;
    const html = baseEmailTemplate({
        title: 'E-posta adresinizi doğrulayın',
        bodyHtml: `Merhaba <strong>${escapeHtml(user.display_name || user.username || '')}</strong>,<br><br>
            Taxperia hesabınızı etkinleştirmek için e-posta adresinizi doğrulamanız gerekiyor.
            Aşağıdaki butona tıklayarak doğrulamayı tamamlayın.`,
        buttonLabel: 'E-postayı Doğrula',
        buttonUrl: verifyUrl,
        footerNote: 'Bu bağlantı sınırlı bir süre için geçerlidir. Bu isteği siz yapmadıysanız e-postayı yok sayabilirsiniz.'
    });
    return sendMail({
        to: user.email,
        subject: 'Taxperia — E-posta Doğrulama',
        html,
        text: `E-posta adresinizi doğrulamak için: ${verifyUrl}`
    });
}

async function sendRegistrationCodeEmail(email, code) {
    const html = baseEmailTemplate({
        title: 'Hesap oluşturma kodunuz',
        bodyHtml: `AethroWire hesabınızı oluşturmaya devam etmek için aşağıdaki 6 haneli kodu kullanın.
            <div style="margin:20px 0;padding:14px;background:#0e1118;border:1px dashed #3a4157;border-radius:10px;font-family:monospace;font-size:28px;font-weight:700;letter-spacing:8px;color:#ad91ff;text-align:center;">${escapeHtml(code)}</div>`,
        footerNote: 'Bu kod kısa süre içinde geçerliliğini yitirir. Bu isteği siz yapmadıysanız e-postayı yok sayabilirsiniz.'
    });
    return sendMail({
        to: email,
        subject: 'AethroWire — Hesap Oluşturma Kodu',
        html,
        text: `AethroWire hesap oluşturma kodunuz: ${code}`
    });
}

async function sendEmailChangeCodeEmail(email, code, purpose = 'current') {
    const isNewAddress = purpose === 'new';
    const html = baseEmailTemplate({
        title: isNewAddress ? 'Yeni e-posta adresinizi doğrulayın' : 'E-posta değişikliği onayı',
        bodyHtml: `${isNewAddress
            ? 'Bu adresi AethroWire hesabınıza bağlamak için'
            : 'AethroWire hesabınızdaki e-posta değişikliğini onaylamak için'} aşağıdaki 6 haneli kodu kullanın.
            <div style="margin:20px 0;padding:14px;background:#0e1118;border:1px dashed #3a4157;border-radius:10px;font-family:monospace;font-size:28px;font-weight:700;letter-spacing:8px;color:#ad91ff;text-align:center;">${escapeHtml(code)}</div>`,
        footerNote: 'Bu kod 10 dakika içinde geçerliliğini yitirir. Bu işlemi siz başlatmadıysanız kodu paylaşmayın ve hesap güvenliğinizi kontrol edin.'
    });
    return sendMail({
        to: email,
        subject: isNewAddress
            ? 'AethroWire — Yeni E-posta Doğrulama Kodu'
            : 'AethroWire — E-posta Değişikliği Onay Kodu',
        html,
        text: `AethroWire e-posta değişikliği doğrulama kodunuz: ${code}`
    });
}

async function sendPasswordResetEmail(user, rawToken) {
    // Sıfırlama işlemi uygulama içinden (POST /api/auth/reset-password) tamamlanır;
    // bu yüzden kullanıcıya uygulamaya gireceği kodu iletiyoruz (kırık link yok).
    const html = baseEmailTemplate({
        title: 'Şifre sıfırlama isteği',
        bodyHtml: `Merhaba <strong>${escapeHtml(user.display_name || user.username || '')}</strong>,<br><br>
            Hesabınız için bir şifre sıfırlama isteği aldık. Uygulamadaki "Şifremi Unuttum"
            ekranına aşağıdaki kodu girerek yeni şifrenizi belirleyebilirsiniz. Bu isteği siz
            yapmadıysanız hiçbir şey yapmanıza gerek yok.
            <div style="margin:20px 0;padding:14px;background:#0e1118;border:1px dashed #3a4157;border-radius:10px;font-family:monospace;font-size:16px;letter-spacing:1px;color:#ad91ff;word-break:break-all;text-align:center;">${escapeHtml(rawToken)}</div>`,
        footerNote: 'Bu kod kısa süre içinde geçerliliğini yitirir.'
    });
    return sendMail({
        to: user.email,
        subject: 'Taxperia — Şifre Sıfırlama',
        html,
        text: `Şifre sıfırlama kodunuz: ${rawToken}`
    });
}

// Free-text mail written by an admin.
async function sendAdminEmail(user, subject, message) {
    return sendMail({
        to: user.email,
        subject: String(subject).replace(/[\r\n]+/g, ' ').slice(0, 200),
        html: baseEmailTemplate({
            title: escapeHtml(subject),
            bodyHtml: `Merhaba <strong>${escapeHtml(user.display_name || user.username || '')}</strong>,<br><br>${escapeHtml(message).replace(/\n/g, '<br>')}`
        }),
        text: message
    });
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

module.exports = {
    isConfigured,
    sendMail,
    sendVerificationEmail,
    sendRegistrationCodeEmail,
    sendEmailChangeCodeEmail,
    sendPasswordResetEmail,
    sendAdminEmail
};
