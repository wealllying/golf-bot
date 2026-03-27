import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Book a specific tee time slot.
 * This clicks on the slot in the search results and follows through the booking confirmation.
 */
export async function bookTeeTime(page, slot) {
    console.log(`\n🏌️ Attempting to book: ${slot.course} at ${slot.time} on ${slot.date}...`);

    // Navigate back to search page and re-do the search for this specific course
    // This ensures we're on a fresh results page
    await page.goto('https://bergencountygolf.cps.golf/onlineresweb/search-teetime', {
        waitUntil: 'networkidle',
        timeout: 30000,
    });

    // Select the course
    const courseDropdown = page.locator('mat-select').first();
    await courseDropdown.click();
    await page.waitForTimeout(500);
    const courseOption = page.locator(`mat-option:has-text("${slot.course}")`);
    await courseOption.first().click();
    await page.waitForTimeout(300);

    // Set the date
    const dateInput = page.locator('input[matinput][type="text"], input[placeholder*="date" i], input[aria-label*="date" i], input[formcontrolname*="date" i]').first();
    if (await dateInput.count() > 0) {
        await dateInput.click({ clickCount: 3 });
        await dateInput.fill(slot.date);
        await page.keyboard.press('Tab');
    }
    await page.waitForTimeout(300);

    // Search
    const searchBtn = page.locator('button:has-text("Search"), button:has-text("Find Tee Times"), button[type="submit"]').first();
    await searchBtn.click();
    await page.waitForTimeout(3000);
    await page.waitForLoadState('networkidle').catch(() => { });

    // Find and click the specific time slot
    // Look for elements containing the exact time
    const timeSlotLocator = page.locator(`text="${slot.time}"`).first();
    const slotExists = await timeSlotLocator.isVisible({ timeout: 5000 }).catch(() => false);

    if (!slotExists) {
        console.error(`❌ Slot ${slot.time} is no longer available!`);
        return { success: false, reason: 'Slot no longer available' };
    }

    // Click the time slot or its parent booking button
    // Try clicking the slot's nearest book/reserve button first
    const slotContainer = timeSlotLocator.locator('xpath=ancestor::*[contains(@class,"tee-time") or contains(@class,"teetime") or contains(@class,"search-result") or contains(@class,"mat-card") or contains(@class,"result")]').first();

    const bookBtnInSlot = slotContainer.locator('button:has-text("Book"), button:has-text("Reserve"), a:has-text("Book")').first();

    if (await bookBtnInSlot.isVisible({ timeout: 3000 }).catch(() => false)) {
        await bookBtnInSlot.click();
    } else {
        // Click the time slot itself — it might be the clickable element
        await timeSlotLocator.click();
    }

    // Wait for booking confirmation page/dialog
    await page.waitForTimeout(2000);
    await page.waitForLoadState('networkidle').catch(() => { });

    // === Handle Booking Confirmation ===
    // Look for a confirm/submit button on the booking page
    const confirmBtn = page.locator(
        'button:has-text("Confirm"), button:has-text("Complete"), button:has-text("Submit"), button:has-text("Reserve"), button:has-text("Book Now"), button:has-text("Finish")'
    ).first();

    if (await confirmBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
        await confirmBtn.click();
        await page.waitForTimeout(3000);
        await page.waitForLoadState('networkidle').catch(() => { });
    }

    // Check for success indicators
    const successIndicator = page.locator(
        'text=/confirmed|booked|success|reservation.*made|thank you/i'
    ).first();

    const isSuccess = await successIndicator.isVisible({ timeout: 10000 }).catch(() => false);

    // Take a screenshot regardless of outcome
    const screenshotDir = path.join(__dirname, '..', 'screenshots');
    if (!fs.existsSync(screenshotDir)) fs.mkdirSync(screenshotDir, { recursive: true });
    const screenshotName = `booking-${slot.course.replace(/\s+/g, '-')}-${slot.date.replace(/\//g, '-')}-${Date.now()}.png`;
    await page.screenshot({ path: path.join(screenshotDir, screenshotName), fullPage: true });

    if (isSuccess) {
        console.log(`✅ Successfully booked ${slot.course} at ${slot.time} on ${slot.date}!`);

        // Log the booking
        logBooking(slot, screenshotName);

        return {
            success: true,
            course: slot.course,
            time: slot.time,
            date: slot.date,
            screenshot: screenshotName,
        };
    } else {
        // Might still be successful — check page content
        const pageText = await page.locator('body').innerText();
        const mightBeSuccess = /confirm|booked|reserv/i.test(pageText);

        if (mightBeSuccess) {
            console.log(`✅ Booking likely successful (see screenshot: ${screenshotName})`);
            logBooking(slot, screenshotName);
            return { success: true, course: slot.course, time: slot.time, date: slot.date, screenshot: screenshotName };
        }

        console.error(`❌ Booking may have failed. Screenshot saved: ${screenshotName}`);
        return { success: false, reason: 'Could not confirm booking', screenshot: screenshotName };
    }
}

/**
 * Try to book from a list of slots, in order of preference.
 * Stops after the first successful booking.
 */
export async function bookBestSlot(page, slots) {
    if (slots.length === 0) {
        console.log('😞 No available slots to book.');
        return null;
    }

    console.log(`\n📋 ${slots.length} slot(s) to try:`);
    slots.forEach((s, i) => {
        console.log(`   ${i + 1}. ${s.course} — ${s.time} (${s.price || 'N/A'})`);
    });

    for (const slot of slots) {
        const result = await bookTeeTime(page, slot);
        if (result.success) {
            return result;
        }
        console.log(`   ↳ Trying next slot...`);
        await page.waitForTimeout(1000);
    }

    console.error('❌ All booking attempts failed.');
    return null;
}

/**
 * Append booking details to the log file.
 */
function logBooking(slot, screenshotName) {
    const logPath = path.join(__dirname, '..', 'bookings.log');
    const entry = `[${new Date().toISOString()}] BOOKED: ${slot.course} at ${slot.time} on ${slot.date} | Screenshot: ${screenshotName}\n`;
    fs.appendFileSync(logPath, entry);
}
