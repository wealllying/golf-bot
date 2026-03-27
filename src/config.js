import 'dotenv/config';

const required = ['CPS_USERNAME', 'CPS_PASSWORD'];
for (const key of required) {
    if (!process.env[key]) {
        console.error(`❌ Missing required env var: ${key}`);
        console.error('   Copy .env.example to .env and fill in your credentials.');
        process.exit(1);
    }
}

/** All valid Bergen County courses */
const ALL_COURSES = [
    'Darlington',
    'Orchard Hills',
    'Overpeck',
    'Rockleigh',
    'Soldier Hill',
    'Valley Brook',
];

/** Parse preferred courses from env or default to all */
function parseCourses(raw) {
    if (!raw || raw.trim() === '') return ALL_COURSES;
    const parsed = raw.split(',').map(c => c.trim()).filter(Boolean);
    const invalid = parsed.filter(c => !ALL_COURSES.includes(c));
    if (invalid.length) {
        console.warn(`⚠️  Unknown course(s): ${invalid.join(', ')}`);
        console.warn(`   Valid options: ${ALL_COURSES.join(', ')}`);
    }
    return parsed.filter(c => ALL_COURSES.includes(c));
}

/** Compute the next bookable target day (membership = 3 days in advance) */
function getNextTargetDate() {
    const now = new Date();
    const preferredDayNum = DAY_MAP[config.preferredDay] ?? 6; // default Saturday

    // Find the NEXT occurrence of the preferred day (e.g. Saturday)
    const todayDay = now.getDay();
    let daysUntilTarget = (preferredDayNum - todayDay + 7) % 7;
    if (daysUntilTarget === 0) daysUntilTarget = 0; // today IS the target day

    const targetDate = new Date(now);
    targetDate.setDate(targetDate.getDate() + daysUntilTarget);
    targetDate.setHours(0, 0, 0, 0);

    // If that Saturday is more than 3 days out, it's not bookable yet.
    // The bot will still try — the API will just say "not available yet"
    // which is fine, it means you're running it early.
    return targetDate;
}

const DAY_MAP = {
    Sunday: 0, Monday: 1, Tuesday: 2, Wednesday: 3,
    Thursday: 4, Friday: 5, Saturday: 6,
};

const config = {
    // Credentials
    username: process.env.CPS_USERNAME,
    password: process.env.CPS_PASSWORD,

    // Booking preferences
    preferredCourses: parseCourses(process.env.PREFERRED_COURSES),
    preferredDay: process.env.PREFERRED_DAY || 'Saturday',
    preferredTimeStart: process.env.PREFERRED_TIME_START || '07:00',
    preferredTimeEnd: process.env.PREFERRED_TIME_END || '09:00',
    numPlayers: parseInt(process.env.NUM_PLAYERS, 10) || 4,

    // Notification
    notifyEmail: process.env.NOTIFY_EMAIL || '',
    smtp: {
        host: process.env.SMTP_HOST || 'smtp.gmail.com',
        port: parseInt(process.env.SMTP_PORT, 10) || 587,
        user: process.env.SMTP_USER || '',
        pass: process.env.SMTP_PASS || '',
    },
    telegram: {
        botToken: process.env.TELEGRAM_BOT_TOKEN || '',
        chatId: process.env.TELEGRAM_CHAT_ID || '',
    },

    // Technical
    headless: process.env.HEADLESS !== 'false',
    portalUrl: process.env.CPS_PORTAL_URL || 'https://bergencountygolf.cps.golf/onlineresweb/search-teetime',

    // Computed
    allCourses: ALL_COURSES,
    getNextTargetDate,
};

export default config;
