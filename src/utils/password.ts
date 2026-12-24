export function generatePassword(): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const random = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(random, (byte) => alphabet[byte & 63]).join('') + 'aA1!';
}
