import 'dotenv/config';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { openDatabase } from '../server/db.js';
import { createUser } from '../server/auth.js';

const rl = createInterface({ input: stdin, output: stdout });
const email = (await rl.question('Admin email: ')).trim().toLowerCase();
const name = (await rl.question('Display name: ')).trim();
// Input from environment avoids displaying passwords in terminals or shell history.
const password = process.env.ADMIN_PASSWORD;
rl.close();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || name.length < 2 || name.length > 40 || !password || password.length < 12 || password.length > 128) {
  console.error('Use a valid email, a 2–40 character name, and set ADMIN_PASSWORD to a 12–128 character value before running.');
  process.exitCode = 1;
} else {
  const db = openDatabase(process.env.DATABASE_PATH || './data/krikbuzz.sqlite');
  try {
    const user = await createUser(db, { email, name, password }, 'admin');
    console.log(`Admin created: ${user.email}. Log in through the app. Remove ADMIN_PASSWORD from your environment now.`);
  } catch (error) { console.error(/UNIQUE/.test(error.message) ? 'That email already exists. Use a separate admin account.' : error.message); process.exitCode = 1; }
  finally { db.close(); }
}
