/** Weekly scheduled trigger: personal data reporting. */
import { privacy } from '@forge/api';
import { store } from '../store.js';
import { fetchUser } from '../jira.js';
import { runPrivacyReport } from '../privacy.js';

export async function privacyReport() {
  try {
    const r = await runPrivacyReport({
      listAllPromises: store.listAllPromises,
      report: (accounts) => privacy.reportPersonalData(accounts),
      savePromise: store.savePromise,
      deletePromise: store.deletePromise,
      eraseAccount: store.eraseAccount,
      fetchUser,
    });
    console.log(`[ILLI] privacy report: ${r.reported} account(s) reported, ${r.closed} erased, ${r.updated} refreshed`);
  } catch (e) {
    console.error('[ILLI] privacy report failed', e);
  }
}
