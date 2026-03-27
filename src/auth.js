import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const COOKIES_PATH = path.join(__dirname, '..', 'cookies.json');

/**
 * Attempt to restore a previous session from saved cookies.
 * Returns true if cookies were loaded successfully.
 */
export async function loadSession(context) {
    try {
        if (!fs.existsSync(COOKIES_PATH)) return false;

        const raw = fs.readFileSync(COOKIES_PATH, 'utf-8');
        const cookies = JSON.parse(raw);

        // Check if cookies are expired (older than 12 hours)
        const savedAt = cookies._savedAt || 0;
        const twelveHours = 12 * 60 * 60 * 1000;
        if (Date.now() - savedAt > twelveHours) {
            console.log('🔑 Saved session expired, will re-login.');
            return false;
        }

        const cookieData = cookies.cookies || [];
        if (cookieData.length === 0) return false;

        await context.addCookies(cookieData);
        console.log('🔑 Restored session from saved cookies.');
        return true;
    } catch (err) {
        console.warn('⚠️  Failed to load saved session:', err.message);
        return false;
    }
}

/**
 * Save current session cookies to disk for reuse.
 */
export async function saveSession(context) {
    try {
        const cookies = await context.cookies();
        const data = {
            _savedAt: Date.now(),
            cookies,
        };
        fs.writeFileSync(COOKIES_PATH, JSON.stringify(data, null, 2));
        console.log('💾 Session cookies saved.');
    } catch (err) {
        console.warn('⚠️  Failed to save session:', err.message);
    }
}

/**
 * Login to the CPS Golf portal.
 * CPS uses a TWO-STEP login flow:
 *   Step 1: Enter username → click NEXT  (URL: /auth/verify-email)
 *   Step 2: Enter password → click SIGN IN (URL: /auth/login)
 */
export async function login(page, { username, password }) {
    console.log('🔐 Logging in to CPS Golf portal...');

    const portalBase = 'https://bergencountygolf.cps.golf';

    // Navigate to the portal search page
    await page.goto(`${portalBase}/onlineresweb/search-teetime`, {
        waitUntil: 'networkidle',
        timeout: 30000,
    });

    // Click the "Sign In" button in the top nav
    const signInBtn = page.locator('button.event-wrapper:has-text("Sign In"), button:has-text("Sign In"), a:has-text("Sign In")');
    await signInBtn.first().click();
    await page.waitForLoadState('networkidle');

    // ══════════════════════════════════════
    // STEP 1: Username → NEXT
    // ══════════════════════════════════════
    console.log('   Step 1: Entering username...');

    // Wait for the username input to appear
    await page.waitForSelector('input[name="username"], input[formcontrolname="username"], input[placeholder="Username"]', {
        timeout: 10000,
    });

    const usernameInput = page.locator(
        'input[name="username"], input[formcontrolname="username"], input[placeholder="Username"]'
    ).first();
    await usernameInput.click();
    await usernameInput.fill(username);

    // Small delay for Angular to enable the button
    await page.waitForTimeout(800);

    // Click the NEXT button
    const nextBtn = page.locator('button[type="submit"]:has-text("NEXT"), button[type="submit"]').first();
    await nextBtn.click();

    // Wait for the password step to load
    await page.waitForTimeout(2000);
    await page.waitForLoadState('networkidle').catch(() => { });

    // ══════════════════════════════════════
    // STEP 2: Password → SIGN IN
    // ══════════════════════════════════════
    console.log('   Step 2: Entering password...');

    // Wait for the password input to appear
    await page.waitForSelector('input[type="password"], input[name="password"], input[formcontrolname="password"]', {
        timeout: 10000,
    });

    const passwordInput = page.locator(
        'input[type="password"], input[name="password"], input[formcontrolname="password"]'
    ).first();
    await passwordInput.click();
    await passwordInput.fill(password);

    // Small delay to let reCAPTCHA settle (real browser + human-like timing helps)
    await page.waitForTimeout(1500);

    // Click the SIGN IN button
    const signInSubmit = page.locator('button[type="submit"]:has-text("SIGN IN"), button[type="submit"]:has-text("Sign In"), button[type="submit"]').first();
    await signInSubmit.click();

    // Wait for navigation back to search page after login
    try {
        await page.waitForURL('**/search-teetime**', { timeout: 15000 });
        console.log('✅ Login successful!');
        return true;
    } catch {
        // Check if there's an error message on the page
        const errorText = await page.locator('.error, .alert-danger, mat-error, .login-error, .mat-error').textContent().catch(() => '');
        if (errorText) {
            console.error(`❌ Login failed: ${errorText.trim()}`);
        } else {
            console.error('❌ Login failed: Timed out waiting for redirect.');
            // Take a screenshot for debugging
            const screenshotDir = path.join(__dirname, '..', 'screenshots');
            if (!fs.existsSync(screenshotDir)) fs.mkdirSync(screenshotDir, { recursive: true });
            await page.screenshot({ path: path.join(screenshotDir, 'login-failure.png') });
            console.error('   Screenshot saved to screenshots/login-failure.png');
        }
        return false;
    }
}

/**
 * Check if the user is currently logged in by looking for auth indicators.
 * Two methods: look for Sign Out button, or check that Sign In button is ABSENT.
 */
export async function isLoggedIn(page) {
    try {
        // Method 1: Look for explicit sign-out/logout indicators
        const logoutBtn = page.locator(
            'button:has-text("Sign Out"), button:has-text("Logout"), button:has-text("Log Out"), a:has-text("Sign Out")'
        );
        const hasLogout = await logoutBtn.first().isVisible({ timeout: 2000 }).catch(() => false);
        if (hasLogout) return true;

        // Method 2: If the Sign In button is NOT visible, user is likely logged in
        // (CPS hides Sign In and shows user info when authenticated)
        const signInBtn = page.locator(
            'button:has-text("Sign In"), a:has-text("Sign In")'
        );
        const hasSignIn = await signInBtn.first().isVisible({ timeout: 2000 }).catch(() => false);
        if (!hasSignIn) {
            // Double-check we're actually on the right page
            const url = page.url();
            if (url.includes('cps.golf')) {
                console.log('🔑 Sign In button not found — user appears to be logged in.');
                return true;
            }
        }

        return false;
    } catch {
        return false;
    }
}
