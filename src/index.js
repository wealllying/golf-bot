import { chromium } from 'playwright';
import { exec, execSync } from 'child_process';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import config from './config.js';
import { login, isLoggedIn } from './auth.js';
import { extractSessionData, fastSearchAllCourses, apiLockTeeTime, apiReserveTeeTime, syncServerTime } from './api.js';
import { bookBestSlot } from './book.js';
import { sendConfirmation, sendFailureNotice } from './notify.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// === CLI Flags ===
const args = process.argv.slice(2);
const LOGIN_ONLY = args.includes('--login-only');
const SEARCH_ONLY = args.includes('--search-only');
const NO_WAIT = args.includes('--no-wait');
const MANUAL_LOGIN = args.includes('--manual-login');

/**
 * Find Chrome natively across OS/Docker
 */
function findChrome() {
    if (process.env.CHROME_BIN && fs.existsSync(process.env.CHROME_BIN)) {
        return process.env.CHROME_BIN;
    }
    const paths = [
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Chromium.app/Contents/MacOS/Chromium',
        '/usr/bin/google-chrome',
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser'
    ];
    for (const p of paths) {
        if (fs.existsSync(p)) return p;
    }
    return null;
}

/**
 * Launch Chrome as a NORMAL process (not via Playwright) with remote debugging.
 */
async function launchNativeChrome(userDataDir, debugPort = 9222) {
    const chromePath = findChrome();
    if (!chromePath) {
        console.error('❌ Google Chrome not found. Please install Chrome.');
        process.exit(1);
    }

    try {
        execSync(`lsof -ti:${debugPort} | xargs kill -9 2>/dev/null || true`, { stdio: 'ignore' });
    } catch { }

    console.log(`🌐 Launching Chrome (native, debug port ${debugPort})...`);

    // In Docker or when HEADLESS=true, run without UI
    const headlessFlag = config.headless && !MANUAL_LOGIN ? '--headless=new --disable-gpu --no-sandbox' : '';

    const chromeProcess = exec(`"${chromePath}" \
    --remote-debugging-port=${debugPort} \
    --user-data-dir="${userDataDir}" \
    --no-first-run \
    --no-default-browser-check \
    --window-size=1280,800 \
    ${headlessFlag} \
    "https://bergencountygolf.cps.golf/onlineresweb/search-teetime"`, {
        stdio: 'ignore',
    });
    chromeProcess.unref();

    let connected = false;
    for (let i = 0; i < 30; i++) {
        await new Promise(r => setTimeout(r, 1000));
        try {
            const resp = await fetch(`http://127.0.0.1:${debugPort}/json/version`);
            if (resp.ok) { connected = true; break; }
        } catch { }
    }

    if (!connected) {
        console.error('❌ Failed to connect to Chrome debug protocol.');
        process.exit(1);
    }

    return { chromeProcess, debugPort };
}

/**
 * Intercept the transactionId from the Angular app's API requests.
 * Watch network requests for the TeeTimes endpoint and extract the transactionId from the URL.
 */
async function captureTransactionId(page) {
    return new Promise((resolve) => {
        let resolved = false;

        // Set up route interception on the API endpoint
        page.route('**/onlinereservation/**', (route) => {
            const url = route.request().url();
            const txnMatch = url.match(/transactionId=([a-f0-9-]+)/i);
            if (txnMatch && !resolved) {
                resolved = true;
                console.log(`   🔑 Captured transactionId: ${txnMatch[1]}`);
                resolve(txnMatch[1]);
            }
            route.continue(); // Let the request proceed
        });

        // Trigger a search by interacting with the page
        setTimeout(async () => {
            try {
                // Click a player toggle to trigger a search API call
                const playerBtn = page.locator('button[id*="mat-button-toggle"]').first();
                if (await playerBtn.count() > 0) {
                    await playerBtn.click({ force: true });
                }
            } catch { }
        }, 2000);

        // Timeout fallback: if we can't capture, try extracting from page
        setTimeout(async () => {
            if (resolved) return;
            // Try to find it from any already-loaded data
            const txnId = await page.evaluate(() => {
                // Check performance entries for API calls
                const entries = performance.getEntriesByType('resource');
                for (const entry of entries) {
                    const m = entry.name.match(/transactionId=([a-f0-9-]+)/i);
                    if (m) return m[1];
                }
                return null;
            }).catch(() => null);

            if (txnId) {
                resolved = true;
                console.log(`   🔑 Captured transactionId (from perf entries): ${txnId}`);
                resolve(txnId);
            } else {
                resolved = true;
                console.log('   ⚠️  Could not capture transactionId, generating one...');
                resolve(crypto.randomUUID());
            }
        }, 10000);
    });
}

async function main() {
    console.log('');
    console.log('⛳ ═══════════════════════════════════════');
    console.log('   Golf Tee Time Sniper Bot');
    console.log('   Bergen County Golf — CPS Portal');
    console.log('⛳ ═══════════════════════════════════════');
    console.log('');

    const targetDate = config.getNextTargetDate();
    console.log(`📋 Config:`);
    console.log(`   Courses:  ${config.preferredCourses.join(', ')}`);
    console.log(`   Day:      ${config.preferredDay}`);
    console.log(`   Time:     ${config.preferredTimeStart} – ${config.preferredTimeEnd}`);
    console.log(`   Players:  ${config.numPlayers}`);
    console.log(`   Target:   ${targetDate.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}`);
    console.log('');

    const userDataDir = process.env.BROWSER_DIR 
        ? path.resolve(process.env.BROWSER_DIR) 
        : path.join(__dirname, '..', '.browser-data');
        
    const configuredPort = process.env.DEBUG_PORT ? parseInt(process.env.DEBUG_PORT, 10) : 9222;

    if (MANUAL_LOGIN) {
        console.log('🖐️  MANUAL LOGIN MODE');
        console.log('   Chrome will open — it is your REAL Chrome, no automation markers.');
        console.log('   Log in normally, then CLOSE the browser window to save your session.\n');

        const { chromeProcess, debugPort } = await launchNativeChrome(userDataDir, configuredPort);
        console.log('   ✅ Chrome launched! Log in now...');
        console.log('   ⏳ Waiting for you to close Chrome...\n');

        await new Promise(resolve => {
            chromeProcess.on('exit', resolve);
            const poll = setInterval(async () => {
                try {
                    await fetch(`http://127.0.0.1:${debugPort}/json/version`);
                } catch {
                    clearInterval(poll);
                    resolve();
                }
            }, 2000);
        });

        console.log('✅ Session saved! The bot will use this session for future runs.');
        console.log('   You can now run: npm start');
        return;
    }

    // ═══════════════════════════════════════
    // NORMAL MODE: Launch Chrome & connect via CDP
    // ═══════════════════════════════════════
    const { chromeProcess, debugPort } = await launchNativeChrome(userDataDir, configuredPort);
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`);
    const context = browser.contexts()[0];
    const page = context.pages()[0] || await context.newPage();

    try {
        await page.waitForLoadState('networkidle').catch(() => { });

        // === Step 1: Check login status ===
        let loggedIn = await isLoggedIn(page);

        if (loggedIn) {
            console.log('🔑 Already logged in from previous session!');
        } else {
            const loginOk = await login(page, { username: config.username, password: config.password });
            if (!loginOk) {
                console.error('\n💡 TIP: If reCAPTCHA is blocking login, run:');
                console.error('   npm run manual-login');
                await sendFailureNotice('Login failed. Try running with: npm run manual-login');
                await cleanup(browser, chromeProcess);
                return;
            }
        }

        if (LOGIN_ONLY) {
            console.log('\n✅ Login test complete. Exiting (--login-only).');
            await cleanup(browser, chromeProcess);
            return;
        }

        // === Step 2: Extract session data for fast API calls ===
        console.log('\n🔑 Extracting session data for fast API mode...');
        await page.goto('https://bergencountygolf.cps.golf/onlineresweb/search-teetime', {
            waitUntil: 'networkidle', timeout: 30000,
        });
        await page.waitForTimeout(2000);

        const sessionData = await extractSessionData(page);
        console.log(`   Session ID: ${sessionData.sessionId || 'none (guest mode)'}`);
        console.log(`   Auth token: ${sessionData.authToken ? 'found ✅' : 'none (guest search still works)'}`);

        // Capture the transactionId from the Angular app
        console.log('   Capturing transactionId...');
        const transactionId = await captureTransactionId(page);

        // === Step 3: Wait for 7:00 PM (if not --no-wait) ===
        if (!NO_WAIT && !SEARCH_ONLY) {
            await waitForDropTime(page);
        }

        // === Step 4: FAST API SEARCH (SNIPER MODE) ===
        console.log('\n🚀 FAST MODE: Searching all courses via direct API (parallel)...\n');

        let slots = [];
        // If we waited for drop, we snipe for up to 15 seconds. 
        // If it's a test run (NO_WAIT), we only run once.
        const snipeDuration = (NO_WAIT || SEARCH_ONLY) ? 0 : 15000;
        const stopTime = Date.now() + snipeDuration;
        let attempt = 1;

        do {
            if (attempt > 1) console.log(`   🔄 Sniper retry #${attempt}...`);

            slots = await fastSearchAllCourses({
                courses: config.preferredCourses,
                date: targetDate,
                numPlayers: config.numPlayers,
                timeStart: config.preferredTimeStart,
                timeEnd: config.preferredTimeEnd,
                authToken: sessionData.authToken,
                transactionId,
            });

            if (slots.length > 0) break; // Found slots!
            if (Date.now() >= stopTime) break; // Timeout

            // Wait 300ms before next shot to avoid rate limits
            await new Promise(r => setTimeout(r, 300));
            attempt++;
        } while (Date.now() < stopTime);

        if (slots.length === 0) {
            console.log('\n😞 No available tee times found in your preferred window.');
            await sendFailureNotice(
                `No ${config.preferredTimeStart}–${config.preferredTimeEnd} slots found on ${targetDate.toDateString()} at: ${config.preferredCourses.join(', ')}`
            );
            await cleanup(browser, chromeProcess);
            return;
        }

        console.log(`\n🎯 Found ${slots.length} available slot(s)!`);

        if (SEARCH_ONLY) {
            console.log('\n✅ Search test complete. Exiting (--search-only).');
            console.log('\nAvailable slots:');
            slots.forEach((s, i) => {
                console.log(`   ${i + 1}. ${s.course} — ${s.time} (${s.holes}H, $${s.price})`);
            });
            await cleanup(browser, chromeProcess);
            return;
        }

        // === Step 5: BOOK the best slot ===
        // Try API booking first, fall back to browser-based booking
        let booking = null;

        if (sessionData.authToken && slots[0].teeTimeId) {
            console.log('\n⚡ Attempting fast API booking...');
            const lockResult = await apiLockTeeTime(slots[0].teeTimeId, sessionData.authToken);
            if (lockResult) {
                const reserveResult = await apiReserveTeeTime(lockResult, sessionData.authToken);
                if (reserveResult) {
                    booking = {
                        course: slots[0].course,
                        time: slots[0].time,
                        date: slots[0].date,
                        players: config.numPlayers,
                        confirmation: reserveResult,
                    };
                    console.log('✅ BOOKED via fast API!');
                }
            }
        }

        // Fallback to browser-based booking if API booking didn't work
        if (!booking) {
            console.log('\n🔄 Falling back to browser-based booking...');
            booking = await bookBestSlot(page, slots);
        }

        if (booking) {
            await sendConfirmation(booking);
        } else {
            await sendFailureNotice('All booking attempts failed. Slots may have been taken.');
        }
    } catch (err) {
        console.error(`\n💥 Unexpected error: ${err.message}`);
        console.error(err.stack);
        await sendFailureNotice(`Unexpected error: ${err.message}`);
    } finally {
        await cleanup(browser, chromeProcess);
        console.log('\n🏁 Done.');
    }
}

/**
 * Clean up: disconnect Playwright and kill Chrome
 */
async function cleanup(browser, chromeProcess) {
    try { await browser.close(); } catch { }
    try { chromeProcess.kill(); } catch { }
}

/**
 * Wait until almost 7:00 PM ET for tee time drop.
 * Returns 2 seconds early to allow for "sniper" pre-firing.
 */
async function waitForDropTime(page) {
    // 1. Sync with the server clock to get millisecond-level precision
    const timeDelta = await syncServerTime();

    let now = new Date(Date.now() + timeDelta);
    const dropTime = new Date(now);
    dropTime.setHours(19, 0, 0, 0); // 7:00:00.000 PM exact

    // If it's already past 7:01 PM, just go
    if (now > new Date(dropTime.getTime() + 60000)) {
        console.log('⏰ It\'s past 7:00 PM — tee times should already be available. Proceeding...');
        return;
    }

    const msUntilDrop = dropTime - now;
    const minutesUntilDrop = Math.floor(msUntilDrop / 60000);

    console.log(`\n⏰ Waiting for 7:00 PM tee time drop...`);
    console.log(`   Current time: ${now.toLocaleTimeString()}`);
    console.log(`   Drop time:    7:00:00 PM`);
    console.log(`   Waiting:      ${minutesUntilDrop} minutes`);
    console.log(`   (Bot will start "sniping" 2 seconds before drop to beat network latency)\n`);

    const coarseWait = msUntilDrop - 10000;
    if (coarseWait > 0) {
        const refreshInterval = 5 * 60 * 1000;
        let remaining = coarseWait;

        while (remaining > 0) {
            const sleepTime = Math.min(remaining, refreshInterval);
            await new Promise(resolve => setTimeout(resolve, sleepTime));
            remaining -= sleepTime;

            if (remaining > 0) {
                console.log(`   ⏳ ${Math.ceil(remaining / 60000)} min remaining... (refreshing session)`);
                await page.reload({ waitUntil: 'networkidle' }).catch(() => { });
            }
        }
    }

    console.log('   🎯 Final countdown...');
    // Return 2 seconds BEFORE 7:00 PM based on the SERVER'S clock
    const sniperTime = dropTime.getTime() - 2000;

    // We adjust Date.now() by our calculated delta to know what time the server thinks it is
    while ((Date.now() + timeDelta) < sniperTime) {
        await new Promise(resolve => setTimeout(resolve, 50));
    }
    console.log('   🚀 SNIPER MODE ENGAGED: Starting pre-fire sequence! \n');
}

main();
