// The rules for a password a person chooses in place of a drawn Quiz Code
// (#612). The server decides (backend/auth/credentials.py); this is the same
// list, checked first so the answer comes in the person's language and
// before anything is sent.

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 64;

const LEGACY = /^[0-9A-HJKMNP-TV-Z]{16}$/;
const WORD_CODE = /^[a-z]{3,8}[0-9]{2}$/;

// The same list as _COMMON_WORDS and _RUNS on the server.
const COMMON_WORDS = [
  'password', 'passcode', 'contrasena', 'contraseña', 'qwerty', 'qwertyuiop',
  'iloveyou', 'teamo', 'welcome', 'bienvenido', 'letmein', 'admin', 'administrator',
  'sortquiz', 'quizcode', 'quizcup', 'saddlebrook', 'twilight',
];
const RUNS = ['0123456789'.repeat(7), 'abcdefghijklmnopqrstuvwxyz'.repeat(3), 'qwertyuiopasdfghjklzxcvbnm'.repeat(3)]
  .flatMap((run) => [run, [...run].reverse().join('')]);

function tooCommon(chosen) {
  const lowered = chosen.toLowerCase();
  const letters = lowered.replace(/[^\p{L}]/gu, '');
  return COMMON_WORDS.some((word) => letters && letters === word.repeat(Math.floor(letters.length / word.length)))
    || RUNS.some((run) => run.includes(lowered));
}

function codeShaped(typed) {
  const cleaned = typed.replace(/[- ]/g, '');
  return LEGACY.test(cleaned.toUpperCase()) || WORD_CODE.test(cleaned.toLowerCase());
}

// The sentence to show, in English (the caller translates it), or '' when
// the pair may be sent.
export function passwordProblem(password, repeat, username) {
  const chosen = String(password ?? '').normalize('NFC').trim();
  if (chosen.length < PASSWORD_MIN) return 'Use at least 12 characters.';
  if (chosen.length > PASSWORD_MAX) return 'Use at most 64 characters.';
  if (codeShaped(chosen)) return 'That has the shape of a Quiz Code. Choose something else.';
  const name = String(username ?? '').trim().toLowerCase();
  if (name && chosen.toLowerCase().includes(name)) return 'Leave your username out of the password.';
  if (new Set(chosen).size < 5) return 'Use more different characters.';
  if (tooCommon(chosen)) return 'That password is too easy to guess. Choose something else.';
  if (chosen !== String(repeat ?? '').normalize('NFC').trim()) return 'The two passwords are not the same.';
  return '';
}
