import { hash, verify } from '@node-rs/argon2';

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 256;

/** OWASP-recommended minimum Argon2id parameters (19 MiB, t=2, p=1). @node-rs/argon2 defaults to Argon2id. */
const ARGON2_OPTIONS = {
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
};

const WEAK_FRAGMENTS = [
  'password',
  'qwerty',
  'abc123',
  '123456',
  '111111',
  'iloveyou',
  'letmein',
  'welcome',
  'admin123',
  'nodefactory',
  'ghost6666',
];

const WEAK_EXACT = new Set([
  'password1234',
  'password12345',
  '123456789012',
  'qwertyuiop12',
  'admin1234567',
  'changeme1234',
  '111111111111',
  '000000000000',
]);

export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(hashed: string, password: string): Promise<boolean> {
  try {
    return await verify(hashed, password);
  } catch {
    return false;
  }
}

let dummyHashPromise: Promise<string> | null = null;

/** Used only to equalize timing when a username does not exist. */
export async function getDummyPasswordHash(): Promise<string> {
  if (!dummyHashPromise) {
    dummyHashPromise = hashPassword('timing-equalization-only-not-a-real-credential');
  }
  return dummyHashPromise;
}

export function passwordCharacterClasses(password: string): number {
  const classes = [
    /[a-z]/.test(password),
    /[A-Z]/.test(password),
    /[0-9]/.test(password),
    /[^A-Za-z0-9]/.test(password),
  ];
  return classes.filter(Boolean).length;
}

/**
 * Returns a user-presentable error for a bad new password, or null when acceptable.
 */
export function validateNewPassword(
  password: string,
  username: string,
  currentPassword?: string,
): string | null {
  if (typeof password !== 'string') return '新密码格式无效';
  if (password.length < PASSWORD_MIN_LENGTH) {
    return '新密码至少需要 ' + PASSWORD_MIN_LENGTH + ' 个字符';
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return '新密码不能超过 ' + PASSWORD_MAX_LENGTH + ' 个字符';
  }
  if (currentPassword !== undefined && password === currentPassword) {
    return '新密码不能与当前密码相同';
  }
  const lower = password.toLowerCase();
  if (WEAK_EXACT.has(lower)) return '新密码过于常见，请使用更难猜测的密码';
  if (WEAK_FRAGMENTS.some((fragment) => lower.includes(fragment))) {
    return '新密码包含常见弱口令片段，请更换密码';
  }
  if (username && lower.includes(username.toLowerCase())) {
    return '新密码不能包含账号名';
  }
  if (/^(.)\1+$/.test(password)) {
    return '新密码不能由同一个字符重复组成';
  }
  if (/^(?:0123456789|1234567890|abcdefghij|qwertyuiop)/i.test(lower)) {
    return '新密码不能使用连续键盘或数字序列';
  }
  if (passwordCharacterClasses(password) < 2) {
    return '新密码需同时包含至少两类字符（大小写字母、数字或符号）';
  }
  return null;
}
