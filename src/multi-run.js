import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const friendsFile = path.join(__dirname, '..', 'friends.json');

if (!fs.existsSync(friendsFile)) {
    console.error('❌ friends.json not found! Please copy friends.example.json to friends.json and fill in your credentials.');
    process.exit(1);
}

const friendsConfig = JSON.parse(fs.readFileSync(friendsFile, 'utf-8'));

if (!Array.isArray(friendsConfig) || friendsConfig.length === 0) {
    console.error('❌ friends.json must be a non-empty array of friend credential objects.');
    process.exit(1);
}

console.log(`\n⛳ ═══════════════════════════════════════`);
console.log(`   MULTI-ACCOUNT BOT RUNNER`);
console.log(`   Preparing to launch ${friendsConfig.length} bot instances concurrently...`);
console.log(`⛳ ═══════════════════════════════════════\n`);

let basePort = 9222;

for (const [index, friend] of friendsConfig.entries()) {
    const friendId = friend.username.split('@')[0].replace(/[^a-z0-9]/gi, '_').toLowerCase() || `friend_${index}`;
    const botPort = basePort + index + 1; // +1 to avoid clashing with default port 9222 if another app has it
    const browserDir = path.join(__dirname, '..', `.browser-data-${friendId}`);

    console.log(`🚀 Launching bot for: ${friend.username}`);
    console.log(`   ↳ Port: ${botPort} | Data Dir: .browser-data-${friendId}`);
    
    // Merge process env variables so everything in .env (like email/Telegram credentials) is preserved,
    // while overriding the specific user credentials.
    const env = {
        ...process.env,
        CPS_USERNAME: friend.username,
        CPS_PASSWORD: friend.password,
        NUM_PLAYERS: String(friend.numPlayers || 4),
        DEBUG_PORT: String(botPort),
        BROWSER_DIR: browserDir
    };

    const child = spawn('node', ['src/index.js'], {
        stdio: 'inherit',
        env
    });

    child.on('close', (code) => {
        console.log(`\n🏁 Bot for ${friend.username} exited with code ${code}.`);
    });
}
