/**
 * Fires on avi:jira:commented:issue and avi:jira:updated:comment.
 * Reads the comment, finds promises, and marks earlier ones kept.
 */
import { fetchComment } from '../jira.js';
import { processComment } from '../process.js';
import { store } from '../store.js';

export async function onComment(event) {
  const issueId = event?.issue?.id;
  const issueKey = event?.issue?.key;
  const commentId = event?.comment?.id;
  if (!issueId || !commentId) {
    console.warn('Comment event without issue/comment id', JSON.stringify(event).slice(0, 500));
    return;
  }

  try {
    const comment = await fetchComment(issueId, commentId);
    const result = await processComment({
      issue: { id: String(issueId), key: issueKey },
      comment,
      text: comment.text,
      store,
    });
    console.log(
      `[ILLI] ${issueKey} comment ${commentId} by ${comment.author.displayName} (tz=${comment.author.timeZone || 'UTC fallback'}): ${result.created.length} new promise(s), ${result.kept.length} kept, ${result.suggested.length} look done`
    );
  } catch (err) {
    console.error('[ILLI] Failed to process comment', err);
  }
}