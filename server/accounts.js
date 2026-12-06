import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
const derive = promisify(scrypt);
export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await derive(password, salt, 64)).toString('hex')}`;
}
export async function verifyPassword(password, hash = '') {
  const [salt, digest] = hash.split(':');
  if (!salt || !digest || digest.length !== 128) return false;
  return timingSafeEqual(await derive(password, salt, 64), Buffer.from(digest, 'hex'));
}
export const publicProfile = ({ password_hash, ...profile }) => profile;
