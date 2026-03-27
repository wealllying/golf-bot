import nodemailer from 'nodemailer';
import config from './config.js';

/**
 * Send a Telegram message via the Bot API.
 * No extra npm packages needed — just native fetch.
 */
async function sendTelegram(text) {
    const { botToken, chatId } = config.telegram;
    if (!botToken || !chatId) return;

    try {
        const url = `https://api.telegram.org/bot${botToken}/sendMessage`;
        const resp = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                chat_id: chatId,
                text,
                parse_mode: 'HTML',
            }),
        });

        if (resp.ok) {
            console.log('   ✅ Telegram notification sent!');
        } else {
            const err = await resp.text();
            console.error(`   ⚠️  Telegram API error: ${err}`);
        }
    } catch (err) {
        console.error(`   ⚠️  Failed to send Telegram message: ${err.message}`);
    }
}

/**
 * Send a booking confirmation via email + Telegram.
 */
export async function sendConfirmation(booking) {
    // Always log to console
    console.log('\n📧 Booking Confirmation:');
    console.log(`   Course:  ${booking.course}`);
    console.log(`   Date:    ${booking.date}`);
    console.log(`   Time:    ${booking.time}`);
    console.log(`   Players: ${config.numPlayers}`);

    // === Telegram ===
    await sendTelegram(
        `⛳ <b>Tee Time Booked!</b>\n\n` +
        `🏌️ <b>Course:</b> ${booking.course}\n` +
        `📅 <b>Date:</b> ${booking.date}\n` +
        `⏰ <b>Time:</b> ${booking.time}\n` +
        `👥 <b>Players:</b> ${config.numPlayers}\n\n` +
        `🚫 <b>PSA:</b> If you're a Jets supporter and Eagles fan, no reservations allowed.\n\n` +
        `🤖 Booked automatically by Golf Bot`
    );

    // === Email ===
    if (!config.notifyEmail || !config.smtp.user || !config.smtp.pass) {
        console.log('   (Email not configured — skipping email notification)');
        return;
    }

    try {
        const transporter = nodemailer.createTransport({
            host: config.smtp.host,
            port: config.smtp.port,
            secure: config.smtp.port === 465,
            auth: { user: config.smtp.user, pass: config.smtp.pass },
        });

        const subject = `⛳ Tee Time Booked: ${booking.course} at ${booking.time} on ${booking.date}`;
        const html = `
      <div style="font-family: Arial, sans-serif; padding: 20px; max-width: 500px;">
        <h2 style="color: #2d7d46;">⛳ Tee Time Confirmed!</h2>
        <table style="width: 100%; border-collapse: collapse;">
          <tr><td style="padding: 8px; font-weight: bold;">Course</td><td style="padding: 8px;">${booking.course}</td></tr>
          <tr style="background: #f5f5f5;"><td style="padding: 8px; font-weight: bold;">Date</td><td style="padding: 8px;">${booking.date}</td></tr>
          <tr><td style="padding: 8px; font-weight: bold;">Time</td><td style="padding: 8px;">${booking.time}</td></tr>
          <tr style="background: #f5f5f5;"><td style="padding: 8px; font-weight: bold;">Players</td><td style="padding: 8px;">${config.numPlayers}</td></tr>
        </table>
        <p style="color: #888; font-size: 12px; margin-top: 20px;">Booked automatically by Golf Bot 🤖</p>
      </div>
    `;

        await transporter.sendMail({
            from: `"Golf Bot 🏌️" <${config.smtp.user}>`,
            to: config.notifyEmail,
            subject,
            html,
        });

        console.log(`   ✅ Confirmation email sent to ${config.notifyEmail}`);
    } catch (err) {
        console.error(`   ⚠️  Failed to send email: ${err.message}`);
    }
}

/**
 * Send a failure notification via email + Telegram.
 */
export async function sendFailureNotice(details) {
    console.log('\n⚠️  Booking Attempt Failed:');
    console.log(`   ${details}`);

    // === Telegram ===
    await sendTelegram(
        `⚠️ <b>Golf Bot: Booking Failed</b>\n\n${details}\n\n` +
        `🚫 <b>PSA:</b> If you're a Jets supporter and Eagles fan, no reservations allowed.`
    );

    // === Email ===
    if (!config.notifyEmail || !config.smtp.user || !config.smtp.pass) return;

    try {
        const transporter = nodemailer.createTransport({
            host: config.smtp.host,
            port: config.smtp.port,
            secure: config.smtp.port === 465,
            auth: { user: config.smtp.user, pass: config.smtp.pass },
        });

        await transporter.sendMail({
            from: `"Golf Bot 🏌️" <${config.smtp.user}>`,
            to: config.notifyEmail,
            subject: '⚠️ Golf Bot: Booking Failed',
            html: `<p>The golf bot was unable to secure a tee time.</p><p>${details}</p>`,
        });
    } catch (err) {
        console.error(`   ⚠️  Failed to send failure email: ${err.message}`);
    }
}
