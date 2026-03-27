/**
 * Fast API-based tee time search and booking for CPS Golf.
 * Bypasses the Angular UI entirely — direct HTTP requests = milliseconds, not seconds.
 *
 * Endpoints reverse-engineered from the CPS Angular app.
 */

const API_BASE = 'https://bergencountygolf.cps.golf/onlineres/onlineapi/api/v1/onlinereservation';
const IDENTITY_BASE = 'https://bergencountygolf.cps.golf/identityapi';

// Static headers required by the CPS API
const CPS_HEADERS = {
    'x-apiKey': '8ea2914e-cac2-48a7-a3e5-e0f41350bf3a',
    'client-id': 'onlineresweb',
    'x-componentid': '1',
    'x-moduleid': '7',
    'x-productid': '1',
    'x-siteid': '7',
    'x-websiteid': '56da39c5-8293-4749-62b1-08daf5ccc931',
    'X-TerminalId': '3',
    'x-timezoneid': 'America/New_York',
    'x-timezone-offset': '300',
    'x-ismobile': 'false',
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    'Accept': 'application/json, text/plain, */*',
};

// Course ID mapping (18-hole preferred)
const COURSE_IDS = {
    'darlington': { id18: 4, id9: 5, name: 'Darlington' },
    'orchard hills': { id18: 9, id9: 9, name: 'Orchard Hills' },
    'overpeck': { id18: 7, id9: 8, name: 'Overpeck' },
    'rockleigh': { id18: 10, id9: 11, name: 'Rockleigh' },
    'soldier hill': { id18: 2, id9: 3, name: 'Soldier Hill' },
    'valley brook': { id18: 13, id9: 14, name: 'Valley Brook' },
};

/**
 * Format a Date for the CPS API searchDate parameter.
 * Format: "Sat Feb 28 2026"
 */
function formatSearchDate(date) {
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
        'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${days[date.getDay()]} ${months[date.getMonth()]} ${date.getDate()} ${date.getFullYear()}`;
}

/**
 * Extract all session data from the browser: auth token, sessionId, transactionId.
 * Must be called after navigating to the CPS portal in a logged-in browser.
 */
export async function extractSessionData(page) {
    const data = await page.evaluate(() => {
        const result = {
            authToken: null,
            sessionId: null,
            transactionId: null,
        };

        // Get SessionId from sessionStorage
        result.sessionId = sessionStorage.getItem('SessionId') || null;

        // Scan sessionStorage for auth tokens
        for (let i = 0; i < sessionStorage.length; i++) {
            const key = sessionStorage.key(i);
            const value = sessionStorage.getItem(key);
            if (!value) continue;
            if (key.includes('token') || key.includes('oidc') || key.includes('auth') || key.includes('user')) {
                try {
                    const parsed = JSON.parse(value);
                    if (parsed.access_token) { result.authToken = parsed.access_token; break; }
                    if (parsed.id_token) { result.authToken = parsed.id_token; break; }
                } catch {
                    if (value.startsWith('eyJ')) { result.authToken = value; break; }
                }
            }
        }

        // Check localStorage too
        if (!result.authToken) {
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                const value = localStorage.getItem(key);
                if (!value) continue;
                if (key.includes('token') || key.includes('oidc') || key.includes('auth') || key.includes('user')) {
                    try {
                        const parsed = JSON.parse(value);
                        if (parsed.access_token) { result.authToken = parsed.access_token; break; }
                        if (parsed.id_token) { result.authToken = parsed.id_token; break; }
                    } catch {
                        if (value.startsWith('eyJ')) { result.authToken = value; break; }
                    }
                }
            }
        }

        // Try to extract transactionId by intercepting the next network request
        // The Angular app puts it in the URL as a query param
        // We can also generate one ourselves (it's a UUID)
        return result;
    });

    // If no transactionId found, generate a new UUID (the app generates these client-side)
    if (!data.transactionId) {
        data.transactionId = crypto.randomUUID();
    }

    return data;
}

/**
 * Search for tee times via direct API call.
 * Returns in ~50-100ms instead of 5-10 seconds via browser.
 */
export async function apiSearchTeeTimes({
    courseIds,
    date,
    numPlayers = 4,
    holes = 0,       // 0=Any, 1=9 holes, 2=18 holes
    timeMinHour = 0,
    timeMaxHour = 23,
    authToken = null,
    transactionId = null,
}) {
    const searchDate = formatSearchDate(date);
    const courseIdStr = courseIds.join(',');

    // Generate a unique request ID
    const requestId = crypto.randomUUID();
    // Use provided transactionId or generate one
    const txnId = transactionId || crypto.randomUUID();

    const params = new URLSearchParams({
        transactionId: txnId,
        searchDate: searchDate,
        courseIds: courseIdStr,
        numberOfPlayer: String(numPlayers),
        holes: String(holes),
        teeOffTimeMin: String(timeMinHour),
        teeOffTimeMax: String(timeMaxHour),
        classCode: 'R', // Resident
    });

    const url = `${API_BASE}/TeeTimes?${params}`;

    const headers = {
        ...CPS_HEADERS,
        'x-requestid': requestId,
    };
    if (authToken) {
        headers['Authorization'] = `Bearer ${authToken}`;
    }

    const startTime = Date.now();
    const response = await fetch(url, { method: 'GET', headers });
    const elapsed = Date.now() - startTime;

    if (!response.ok) {
        console.error(`❌ API search failed: ${response.status} ${response.statusText}`);
        const body = await response.text();
        console.error(`   Response: ${body.substring(0, 500)}`);
        return [];
    }

    const data = await response.json();
    console.log(`   ⚡ API search completed in ${elapsed}ms`);

    return data;
}

/**
 * Search for tee times for a specific course in a time window.
 * Returns filtered, sorted slots ready for booking.
 */
export async function fastSearchCourse({
    courseName,
    date,
    numPlayers,
    timeStart, // "07:00"
    timeEnd,   // "09:00"
    authToken,
    transactionId,
}) {
    const courseKey = courseName.toLowerCase();
    const courseInfo = COURSE_IDS[courseKey];
    if (!courseInfo) {
        console.warn(`⚠️  Unknown course: "${courseName}"`);
        return [];
    }

    // Use both 18-hole and 9-hole course IDs
    const courseIds = courseInfo.id18 === courseInfo.id9
        ? [courseInfo.id18]
        : [courseInfo.id18, courseInfo.id9];

    // Parse time window
    const [startH] = timeStart.split(':').map(Number);
    const [endH] = timeEnd.split(':').map(Number);

    const startMin = startH * 60 + parseInt(timeStart.split(':')[1] || '0');
    const endMin = endH * 60 + parseInt(timeEnd.split(':')[1] || '0');

    console.log(`🔍 API Search: ${courseName} on ${formatSearchDate(date)} (${timeStart}–${timeEnd}, ${numPlayers}p)...`);

    const rawData = await apiSearchTeeTimes({
        courseIds,
        date,
        numPlayers,
        holes: 0,
        timeMinHour: startH,
        timeMaxHour: endH,
        authToken,
        transactionId,
    });

    // Parse and filter results
    const slots = [];
    if (Array.isArray(rawData)) {
        for (const item of rawData) {
            // CPS API returns objects with teeTime, courseName, rate, etc.
            const teeTime = item.teeTime || item.TeeTime || item.time || '';
            const timeStr = parseAPITime(teeTime);
            if (!timeStr) continue;

            const mins = timeToMinutes(timeStr);
            if (mins < startMin || mins > endMin) continue;

            slots.push({
                time: timeStr,
                minutes: mins,
                course: item.courseName || item.CourseName || courseName,
                date: formatSearchDate(date),
                holes: item.holes || item.Holes || 18,
                price: item.greenFeeWithCart || item.rate || item.GreenFee || 'N/A',
                players: item.maxPlayers || item.MaxPlayers || numPlayers,
                teeTimeId: item.teeTimeId || item.TeeTimeId || item.id || item.Id,
                courseId: item.courseId || item.CourseId,
                raw: JSON.stringify(item).substring(0, 300),
            });
        }
    }

    slots.sort((a, b) => a.minutes - b.minutes);
    console.log(`   Found ${slots.length} slot(s) for ${courseName}.`);
    return slots;
}

/**
 * Search ALL preferred courses in parallel (even faster!).
 */
export async function fastSearchAllCourses({
    courses,
    date,
    numPlayers,
    timeStart,
    timeEnd,
    authToken,
    transactionId,
}) {
    console.log(`\n⚡ FAST API SEARCH — ${courses.length} courses in parallel...\n`);

    const startTime = Date.now();

    // Search all courses in parallel for maximum speed
    const results = await Promise.all(
        courses.map(courseName =>
            fastSearchCourse({ courseName, date, numPlayers, timeStart, timeEnd, authToken, transactionId })
                .catch(err => {
                    console.error(`❌ Error searching ${courseName}: ${err.message}`);
                    return [];
                })
        )
    );

    const allSlots = results.flat().sort((a, b) => a.minutes - b.minutes);
    const elapsed = Date.now() - startTime;

    console.log(`\n⚡ Total: ${allSlots.length} slot(s) across ${courses.length} courses in ${elapsed}ms\n`);
    return allSlots;
}

/**
 * Lock a tee time via API (pre-booking step).
 */
export async function apiLockTeeTime(teeTimeId, authToken) {
    const url = `${API_BASE}/LockTeeTime`;
    const headers = { ...CPS_HEADERS, Authorization: `Bearer ${authToken}` };

    const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ teeTimeId }),
    });

    if (!response.ok) {
        console.error(`❌ Lock failed: ${response.status}`);
        return null;
    }

    return await response.json();
}

/**
 * Confirm/reserve a locked tee time via API.
 */
export async function apiReserveTeeTime(lockData, authToken) {
    const url = `${API_BASE}/Reserve`;
    const headers = { ...CPS_HEADERS, Authorization: `Bearer ${authToken}` };

    const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(lockData),
    });

    if (!response.ok) {
        console.error(`❌ Reserve failed: ${response.status}`);
        return null;
    }

    return await response.json();
}

// ─── Utility Functions ───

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

function parseAPITime(teeTimeStr) {
    if (!teeTimeStr) return null;
    // Handle ISO datetime: "2026-02-28T07:30:00"
    const isoMatch = teeTimeStr.match(/T(\d{2}):(\d{2})/);
    if (isoMatch) {
        let h = parseInt(isoMatch[1]);
        const m = isoMatch[2];
        const period = h >= 12 ? 'PM' : 'AM';
        if (h > 12) h -= 12;
        if (h === 0) h = 12;
        return `${h}:${m} ${period}`;
    }
    // Handle "7:30 AM" format
    const timeMatch = teeTimeStr.match(/(\d{1,2}:\d{2}\s*(?:AM|PM))/i);
    if (timeMatch) return timeMatch[1].trim();
    return null;
}

/**
 * Ping the CPS server to get its exact current time and calculate the delta from localhost.
 * Returns the offset in milliseconds (ServerTime - LocalTime).
 */
export async function syncServerTime() {
    console.log('⏱️  Pinging golf portal for server-time sync...');
    const url = 'https://bergencountygolf.cps.golf/onlineresweb/search-teetime';
    const start = Date.now();
    try {
        const response = await fetch(url, { method: 'HEAD' });
        const latency = Date.now() - start;
        const serverDateStr = response.headers.get('date');
        
        if (serverDateStr) {
            const serverTime = new Date(serverDateStr).getTime();
            // Estimate server time exactly when the response arrived
            const estimatedServerTime = serverTime + (latency / 2);
            const delta = estimatedServerTime - Date.now();
            console.log(`⏱️  Server Time Delta: ${delta > 0 ? '+' : ''}${Math.round(delta)}ms`);
            return delta;
        }
    } catch (err) {
        console.error(`⏱️  Failed to sync server time: ${err.message}. Defaulting to 0ms delta.`);
    }
    return 0;
}
