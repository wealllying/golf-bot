# ⛳ Golf Tee Time Sniper Bot

Automatically books Saturday morning tee times at **Bergen County Golf** courses the instant they become available.

> Tee times open **7 days in advance at 7:00 PM**. This bot logs in, waits for the exact drop time, and snipes your preferred slot before anyone else can.

## Quick Start

### 1. Install

```bash
npm install
npx playwright install chromium
```

### 2. Configure

```bash
cp .env.example .env
```

Edit `.env` with your CPS Golf portal credentials and preferences:

```env
CPS_USERNAME=your_username
CPS_PASSWORD=your_password
PREFERRED_COURSES=Darlington,Overpeck,Soldier Hill
PREFERRED_TIME_START=07:00
PREFERRED_TIME_END=09:00
NUM_PLAYERS=4
```

### 3. Test Your Login

```bash
npm run login
```

### 4. Test Search (Dry Run)

```bash
npm run test
```

This searches for tee times without booking — verify it finds slots.

### 5. Run the Bot

**One-shot** (books immediately, or waits until 7 PM if run earlier):
```bash
npm start
```

**Scheduled** (runs automatically every Saturday at 6:55 PM):
```bash
npm run schedule
```

## How It Works

```
6:55 PM  →  Bot wakes up, logs in
6:59 PM  →  Session active, precision timer starts
7:00 PM  →  🚀 Searches all courses simultaneously
7:00 PM  →  Picks best 7-9 AM slot, clicks "Book"
7:00 PM  →  Confirms reservation, sends you an email
```

## Available Courses

| Course | Holes |
|--------|-------|
| Darlington | 18 |
| Orchard Hills | 9 |
| Overpeck | 18 |
| Rockleigh | 18 |
| Soldier Hill | 18 |
| Valley Brook | 18 |

## CLI Flags

| Flag | Description |
|------|-------------|
| `--login-only` | Test login credentials, then exit |
| `--search-only` | Search for tee times without booking |
| `--no-wait` | Skip the 7 PM wait (book immediately) |

## Running 24/7 with PM2

```bash
npm install -g pm2
pm2 start src/scheduler.js --name golf-bot
pm2 save
pm2 startup  # Auto-start on reboot
```

## Email Notifications

Optional — add Gmail credentials to `.env`:

```env
NOTIFY_EMAIL=your@email.com
SMTP_USER=your@gmail.com
SMTP_PASS=your_app_password
```

> **Tip**: Use a [Gmail App Password](https://myaccount.google.com/apppasswords), not your regular password.

## Troubleshooting

| Issue | Fix |
|-------|-----|
| Login fails | Check username/password in `.env`. Try `HEADLESS=false` to watch the browser. |
| reCAPTCHA blocks login | Run with `HEADLESS=false` first — solve CAPTCHA manually once. Session cookies are saved for 12 hours. |
| No slots found | Try broadening your time window or adding more courses. |
| Booking fails but slots exist | Check `screenshots/` folder for what the bot saw. |

## Project Structure

```
golf-bot/
├── .env.example       # Config template
├── .env               # Your config (git-ignored)
├── package.json
├── README.md
├── src/
│   ├── index.js       # Main entry point
│   ├── config.js      # Config loader
│   ├── auth.js        # Login & session management
│   ├── search.js      # Tee time search
│   ├── book.js        # Booking logic
│   ├── notify.js      # Email notifications
│   └── scheduler.js   # Cron scheduler
├── cookies.json       # Saved session (git-ignored)
├── bookings.log       # Booking history (git-ignored)
└── screenshots/       # Booking screenshots (git-ignored)
```
