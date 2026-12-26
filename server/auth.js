import { scrypt as scryptCallback, randomBytes, randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
export const hashToken = token => createHash('sha256').update(token).digest('hex');
export const publicUser = row => ({ id: row.id, email: row.email, name: row.name, role: row.role });

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await scrypt(password, salt, 64);
  return `${salt}:${key.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  const [salt, expected] = stored.split(':');
  const key = await scrypt(password, salt, 64);
  const expectedBuffer = Buffer.from(expected, 'hex');
  return key.length === expectedBuffer.length && timingSafeEqual(key, expectedBuffer);
}

export async function createUser(db, { email, password, name }, role = 'fan', beforePersist = () => {}) {
  const passwordHash = await hashPassword(password);
  beforePersist();
  const user = { id: randomUUID(), email: email.trim().toLowerCase(), name: name.trim(), role };
  db.prepare('INSERT INTO users(id,email,name,password_hash,role,created_at) VALUES(?,?,?,?,?,?)')
    .run(user.id, user.email, user.name, passwordHash, role, Date.now());
  return user;
}

export function issueSession(db, user) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000;
  db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(hashToken(token), user.id, expiresAt);
  return { token, user: publicUser(user), expiresAt };
}

export function requireAuth(db) {
  return (req, res, next) => {
    const token = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
    const user = token && db.prepare('SELECT users.* FROM sessions JOIN users ON users.id=sessions.user_id WHERE token_hash=? AND expires_at>?')
      .get(hashToken(token), Date.now());
    if (!user) return res.status(401).json({ error: 'Please sign in to continue.' });
    req.user = publicUser(user);
    req.sessionHash = hashToken(token);
    next();
  };
}
