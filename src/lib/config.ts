/** Where the latest APK is published (GitHub Releases). */
export const REPO = 'NamithaHindusthan/psychic-happiness';
export const RELEASES_URL = `https://github.com/${REPO}/releases/latest`;
export const LATEST_RELEASE_API = `https://api.github.com/repos/${REPO}/releases/latest`;

/** The text an admin sends to someone they invited (WhatsApp, SMS, email...). */
export function inviteMessage(email: string, downloadUrl: string = RELEASES_URL): string {
  return [
    "You've been invited to TaskNest.",
    '',
    `1. Download the app: ${downloadUrl}`,
    '   (open the TaskNest.apk file and tap Install)',
    '2. Open TaskNest and tap Create account.',
    `3. Use this email: ${email.trim().toLowerCase()}`,
    '4. Type the 6-digit code that is emailed to you, and you are in.',
  ].join('\n');
}
