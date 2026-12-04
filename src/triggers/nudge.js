/** Hourly scheduled trigger: send any reminders that are due. */
import { runNudges } from '../notify.js';

export async function nudge() {
  try {
    const r = await runNudges();
    console.log(`[ILLI] hourly nudges: ${r.promises} promise(s) for ${r.people} person(s); ${r.emails} email(s)${r.emailDisabled ? ' (email disabled on site)' : ''}`);
  } catch (e) {
    console.error('[ILLI] hourly nudges crashed', e);
  }
}