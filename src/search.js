/**
 * Search for available tee times on the CPS Golf portal (Bergen County).
 *
 * CPS Portal UI structure (discovered via browser inspection):
 *   - Course: multi-select mat-select#mat-select-2 → pick options → click "Done" button
 *   - Date: calendar view with button.btn-day-unit (NOT a text input)
 *   - Players: toggle buttons mat-button-toggle (not a dropdown)
 *   - Holes: mat-select#mat-select-4
 *   - Search: auto-triggers on any selection change (no search button!)
 *   - Results: auto-update in the right pane
 */

const PORTAL_URL = 'https://bergencountygolf.cps.golf/onlineresweb/search-teetime';

/**
 * Parse a time string like "7:30 AM" into minutes since midnight for comparison.
 */
function timeToMinutes(timeStr) {
    const match = timeStr.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
    if (!match) return -1;
    let hours = parseInt(match[1], 10);
    const minutes = parseInt(match[2], 10);
    const period = match[3]?.toUpperCase();
    if (period === 'PM' && hours !== 12) hours += 12;
    if (period === 'AM' && hours === 12) hours = 0;
    return hours * 60 + minutes;
}

/**
 * Convert "HH:MM" (24h) config format to minutes since midnight.
 */
function configTimeToMinutes(timeStr) {
    const [h, m] = timeStr.split(':').map(Number);
    return h * 60 + m;
}

/**
 * Dismiss any open Angular Material overlays/dropdowns.
 */
async function dismissOverlays(page) {
    await page.evaluate(() => {
        document.querySelectorAll('.cdk-overlay-backdrop').forEach(el => el.click());
    });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
}

/**
 * Select a course from the multi-select dropdown.
 * Must click the "Done" button after selection to trigger search.
 */
async function selectCourse(page, courseName) {
    await dismissOverlays(page);

    // Open the course dropdown
    const courseDropdown = page.locator('mat-select#mat-select-2');
    await courseDropdown.click({ force: true });
    await page.waitForTimeout(1000);

    // Use JavaScript to handle the entire selection in one shot:
    // 1. Deselect all currently selected options
    // 2. Find and click the target course
    const selected = await page.evaluate((name) => {
        // Deselect all
        document.querySelectorAll('mat-option[aria-selected="true"]').forEach(opt => {
            opt.click();
        });

        // Small delay handled by finding the right option
        const options = Array.from(document.querySelectorAll('mat-option'));
        const regex = new RegExp(name, 'i');
        const target = options.find(opt => regex.test(opt.innerText));
        if (target) {
            target.click();
            return target.innerText.trim();
        }
        return null;
    }, courseName);

    if (!selected) {
        console.warn(`⚠️  Course "${courseName}" not found in dropdown.`);
        await dismissOverlays(page);
        return false;
    }

    await page.waitForTimeout(500);

    // Click the "Done" button to apply selection and trigger search
    const doneBtn = page.locator('button:has-text("Done")');
    if (await doneBtn.count() > 0) {
        await doneBtn.first().click({ force: true });
        await page.waitForTimeout(1500);
    } else {
        await dismissOverlays(page);
    }

    console.log(`   ✅ Selected: ${selected}`);
    return true;
}

/**
 * Navigate the calendar to the target date and click the day button.
 */
async function selectDate(page, targetDate) {
    const targetMonth = targetDate.getMonth(); // 0-indexed
    const targetYear = targetDate.getFullYear();
    const targetDay = targetDate.getDate();

    // Read current calendar month/year
    const getCurrentCalendar = async () => {
        return page.evaluate(() => {
            // Look for calendar header text (e.g. "February 2026")
            const header = document.querySelector('.mat-calendar-period-button, .calendar-header, [class*="calendar"] .month-year, mat-calendar .mat-calendar-body');
            const text = document.querySelector('.mat-calendar-period-button')?.innerText ||
                document.querySelector('[class*="calendar"]')?.innerText?.match(/(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4}/)?.[0] ||
                '';
            return text;
        });
    };

    // Navigate months forward/backward until we reach the target month
    const monthNames = ['January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'];
    const targetMonthName = monthNames[targetMonth];

    for (let attempts = 0; attempts < 12; attempts++) {
        const calText = await getCurrentCalendar();
        if (calText.includes(targetMonthName) && calText.includes(String(targetYear))) {
            break;
        }
        // Click next month button
        const nextBtn = page.locator('button:has-text(">"), button[aria-label="Next month"]');
        if (await nextBtn.count() > 0) {
            await nextBtn.first().click({ force: true });
            await page.waitForTimeout(500);
        }
    }

    // Click the target day
    const dayBtn = page.locator(`button#btn-${targetDay}, button.btn-day-unit:has-text("${targetDay}")`);
    if (await dayBtn.count() > 0) {
        // Find the exact day button (avoid matching e.g. "2" when we want "20")
        const dayButtons = page.locator('button.btn-day-unit');
        const buttonCount = await dayButtons.count();
        for (let i = 0; i < buttonCount; i++) {
            const text = await dayButtons.nth(i).textContent();
            if (text.trim() === String(targetDay)) {
                await dayButtons.nth(i).click({ force: true });
                break;
            }
        }
    }

    await page.waitForTimeout(2000);
}

/**
 * Set the number of players via toggle buttons.
 */
async function selectPlayers(page, numPlayers) {
    // Player toggle IDs: 1=toggle-2, 2=toggle-3, 3=toggle-4, 4=toggle-5, Any=toggle-1
    const toggleMap = { 1: 2, 2: 3, 3: 4, 4: 5 };
    const toggleNum = toggleMap[numPlayers];

    if (toggleNum) {
        const btn = page.locator(`button#mat-button-toggle-${toggleNum}-button`);
        if (await btn.count() > 0) {
            await btn.click({ force: true });
            await page.waitForTimeout(1000);
        }
    }
}

/**
 * Wait for search results to load (no more skeleton loaders).
 */
async function waitForResults(page) {
    // Wait for skeleton loaders to disappear
    try {
        await page.waitForFunction(() => {
            const skeletons = document.querySelectorAll('ngx-skeleton-loader');
            return skeletons.length === 0;
        }, { timeout: 10000 });
    } catch {
        // Timeout is OK, results may have loaded differently
    }
    await page.waitForTimeout(1000);
}

/**
 * Parse the search results from the page.
 */
async function parseResults(page, startMin, endMin, course, dateStr) {
    const slots = [];

    // Extract tee time data from the page
    const results = await page.evaluate(() => {
        const data = [];

        // Look for tee time elements — CPS shows them as cards/rows with time, price, etc.
        // Scan all text on the page for time patterns
        const pageText = document.body.innerText;

        // Check for "No tee times available" message
        if (pageText.includes('No tee times available')) {
            return { noResults: true, data: [] };
        }

        // Look for Angular components that display tee times
        // CPS uses various selectors — try multiple approaches
        const candidates = document.querySelectorAll(
            'mat-card, .time-slot, .tee-time-card, [class*="teetime"], [class*="tee-time"], [class*="booking"], .result-row, .slot'
        );

        if (candidates.length > 0) {
            candidates.forEach((el, idx) => {
                data.push({
                    text: el.innerText.trim().replace(/\n+/g, ' | '),
                    index: idx,
                });
            });
        }

        // Also extract all time patterns from the page
        const timeRegex = /(\d{1,2}:\d{2}\s*(?:AM|PM))/gi;
        const times = [...pageText.matchAll(timeRegex)].map(m => m[1].trim());

        // Extract price patterns
        const priceRegex = /\$[\d.]+/g;
        const prices = [...pageText.matchAll(priceRegex)].map(m => m[0]);

        return { noResults: false, data, times, prices, bodyPreview: pageText.substring(0, 2000) };
    });

    if (results.noResults) {
        return [];
    }

    // Build slots from card elements
    if (results.data.length > 0) {
        for (const item of results.data) {
            const timeMatch = item.text.match(/(\d{1,2}:\d{2}\s*(?:AM|PM))/i);
            if (!timeMatch) continue;
            const timeStr = timeMatch[1].trim();
            const mins = timeToMinutes(timeStr);
            if (mins < startMin || mins > endMin) continue;

            const priceMatch = item.text.match(/\$[\d.]+/);
            const holesMatch = item.text.match(/(\d+)\s*hole/i);

            slots.push({
                time: timeStr,
                minutes: mins,
                course,
                date: dateStr,
                holes: holesMatch ? parseInt(holesMatch[1]) : 18,
                price: priceMatch ? priceMatch[0] : 'N/A',
                elementIndex: item.index,
                raw: item.text.substring(0, 200),
            });
        }
    }

    // Fallback: use raw time matches from page text
    if (slots.length === 0 && results.times) {
        for (const timeStr of results.times) {
            const mins = timeToMinutes(timeStr);
            if (mins >= startMin && mins <= endMin) {
                if (!slots.find(s => s.time === timeStr)) {
                    slots.push({
                        time: timeStr,
                        minutes: mins,
                        course,
                        date: dateStr,
                        holes: 18,
                        price: 'N/A',
                        raw: timeStr,
                    });
                }
            }
        }
    }

    // Sort by time
    slots.sort((a, b) => a.minutes - b.minutes);
    return slots;
}

/**
 * Search for tee times for a single course on a given date.
 */
export async function searchTeeTimes(page, { course, date, numPlayers, timeStart, timeEnd }) {
    const startMin = configTimeToMinutes(timeStart);
    const endMin = configTimeToMinutes(timeEnd);
    const dateStr = `${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}/${date.getFullYear()}`;

    console.log(`🔍 Searching ${course} on ${dateStr} for ${numPlayers} players (${timeStart}–${timeEnd})...`);

    // Navigate to search page
    await page.goto(PORTAL_URL, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(2000);

    // Select course (this triggers a search after clicking Done)
    const courseSelected = await selectCourse(page, course);
    if (!courseSelected) return [];

    // Select the target date via calendar
    await selectDate(page, date);

    // Select number of players
    await selectPlayers(page, numPlayers);

    // Wait for results to load
    await waitForResults(page);

    // Parse results
    const slots = await parseResults(page, startMin, endMin, course, dateStr);
    console.log(`   Found ${slots.length} matching slot(s) for ${course}.`);
    return slots;
}

/**
 * Search all preferred courses and return combined results, sorted by time.
 */
export async function searchAllCourses(page, { courses, date, numPlayers, timeStart, timeEnd }) {
    const allSlots = [];

    for (const course of courses) {
        try {
            const slots = await searchTeeTimes(page, { course, date, numPlayers, timeStart, timeEnd });
            allSlots.push(...slots);
        } catch (err) {
            console.error(`❌ Error searching ${course}: ${err.message}`);
        }
    }

    allSlots.sort((a, b) => a.minutes - b.minutes);
    return allSlots;
}
