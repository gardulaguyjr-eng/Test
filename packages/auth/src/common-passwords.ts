/**
 * Kleine, lokal vorgehaltene Liste häufiger Passwörter mit mindestens 12 Zeichen (normalisiert:
 * klein, ohne Leerzeichen). Bekannte Einschränkung: Die Liste ist bewusst klein; eine größere,
 * offline geprüfte Liste wird vor dem Produktionsstart ergänzt (siehe docs/KNOWN_ISSUES.md).
 */
export const COMMON_PASSWORDS: ReadonlySet<string> = new Set([
  'password1234', 'password12345', 'password123456', 'passwordpassword', 'password!234',
  '123456789012', '1234567890123', '12345678901234', '123456123456', '123123123123',
  '111111111111', '000000000000', '121212121212', '112233445566', '987654321098',
  'qwertyuiop12', 'qwerty123456', 'qwertyqwerty', '1q2w3e4r5t6y', '1qaz2wsx3edc',
  'iloveyou1234', 'letmein12345', 'welcome12345', 'welcome123456', 'changeme1234',
  'administrator', 'administrator1', 'admin1234567', 'adminadmin123', 'superman1234',
  'baseball1234', 'football1234', 'princess1234', 'sunshine1234', 'trustno11234',
  'motdepasse123', 'motdepasse1234', 'passwort1234', 'passwort12345', 'azertyuiop12',
  'azerty123456', 'luxembourg123', 'luxembourg2026', 'restaurant123', 'restaurant2026',
  'bonjour123456', 'soleil123456', 'hallo1234567', 'sommer2026!!', 'winter2026!!',
]);
