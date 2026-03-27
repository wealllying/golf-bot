import cron from 'node-cron';
import { execFile } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import 'dotenv/config';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const DAY_MAP = {
    Sunday: 0, Monday: 1, Tuesday: 2, Wednesday: 3,
    Thursday: 4, Friday: 5, Saturday: 6,
};

const preferredDay = process.env.PREFERRED_DAY || 'Saturday';
const targetDayNum = DAY_MAP[preferredDay] ?? 6;

// Calculate which day of the week to run:
// If we want Saturday (6), and booking opens 7 days ahead at 7PM,
// we need to run on the PREVIOUS Saturday at 6:59 PM.
// DayToRun = (targetDayNum) % 7 = same day of week, one week prior
// Since cron runs weekly, we just match the day number.
const cronDay = targetDayNum; // Run on the same weekday, 7 days before

console.log('');
console.log('⛳ ═══════════════════════════════════════');
console.log('   Golf Bot — Scheduler Mode');
console.log('⛳ ═══════════════════════════════════════');
console.log('');
console.log(`📅 Target day: ${preferredDay}`);
console.log(`⏰ Will trigger at 6:55 PM every ${preferredDay}`);
console.log(`   (5 minutes before 7 PM tee time drop)`);
console.log('');
console.log('💡 Keep this process running. Use a process manager like pm2:');
console.log('   npm install -g pm2');
console.log('   pm2 start src/scheduler.js --name golf-bot');
console.log('   pm2 save');
console.log('');
console.log('📋 Waiting for next trigger...\n');

// Cron: At 6:55 PM on the target day
// Format: minute hour * * dayOfWeek
const cronExpression = `55 18 * * ${cronDay}`;

cron.schedule(cronExpression, () => {
    console.log(`\n🚀 [${new Date().toLocaleString()}] Trigger fired! Launching booking bot...\n`);

    const indexPath = path.join(__dirname, 'index.js');

    const child = execFile('node', [indexPath], {
        cwd: path.join(__dirname, '..'),
        env: { ...process.env },
        stdio: 'inherit',
    }, (error) => {
        if (error) {
            console.error(`❌ Bot process error: ${error.message}`);
        }
        console.log(`\n✅ [${new Date().toLocaleString()}] Bot run complete. Waiting for next trigger...\n`);
    });

    // Pipe child stdout/stderr to parent
    child.stdout?.pipe(process.stdout);
    child.stderr?.pipe(process.stderr);
}, {
    timezone: 'America/New_York',
});

// Also show a periodic heartbeat so you know it's alive
setInterval(() => {
    const now = new Date();
    const dayName = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][now.getDay()];
    console.log(`💓 [${now.toLocaleString()}] Scheduler alive. Today is ${dayName}. Next trigger: ${preferredDay} at 6:55 PM ET.`);
}, 60 * 60 * 1000); // Heartbeat every hour
