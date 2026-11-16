import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number,
) => Promise<Buffer>;

const KEY_LENGTH = 32;
const PREFIX = 'scrypt$';

const COMMON_PINS = new Set([
  '1234',
  '0000',
  '1111',
  '123456',
  '654321',
  '111111',
  '000000',
  '123123',
  '112233',
  '121212',
  '123321',
  '159753',
  '147258',
  '102030',
  '696969',
  '12345678',
  '87654321',
  '11223344',
]);

export function isHashedPin(stored: string | null | undefined): boolean {
  return typeof stored === 'string' && stored.startsWith(PREFIX);
}

export async function hashPin(pin: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(pin, salt, KEY_LENGTH);
  return `${PREFIX}${salt.toString('hex')}$${hash.toString('hex')}`;
}

export async function verifyPin(
  pin: string,
  stored: string | null | undefined,
): Promise<boolean> {
  if (!isHashedPin(stored)) return false;
  const [, saltHex, hashHex] = String(stored).split('$');
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = await scryptAsync(
    pin,
    Buffer.from(saltHex, 'hex'),
    expected.length,
  );
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Débil: menos de 6 cifras, no numérico, repetido (111111, 121212, 123123), escalera o muy común. */
export function isWeakPin(pin: string): boolean {
  if (!/^\d{6,}$/.test(pin)) return true;
  if (COMMON_PINS.has(pin)) return true;
  for (let size = 1; size <= pin.length / 2; size += 1) {
    if (
      pin.length % size === 0 &&
      pin.slice(0, size).repeat(pin.length / size) === pin
    ) {
      return true;
    }
  }
  const digits = pin.split('').map(Number);
  const steps = digits.slice(1).map((d, i) => (d - digits[i] + 10) % 10);
  if (steps.every((s) => s === 1) || steps.every((s) => s === 9)) return true;
  return false;
}

/** Devuelve el motivo si el PIN nuevo no vale, o null si vale. */
export function newPinProblem(pin: string): string | null {
  if (!/^\d{6,8}$/.test(pin))
    return 'El PIN nuevo debe tener entre 6 y 8 números.';
  if (isWeakPin(pin)) {
    return 'Ese PIN es demasiado fácil. Evita repetir números o seguir una escalera.';
  }
  return null;
}
