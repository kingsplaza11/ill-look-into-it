/**
 * Fires on avi:confluence:created:comment and avi:confluence:updated:comment.
 * Same engine as Jira: find promises, close the ones a follow-up delivers.
 */
import { fetchConfluenceComment, fetchPage } from '../confluence.js';
import { processComment } from '../process.js';
import { store } from '../store.js';

export async function onConfluenceComment(event) {
  const commentId = event?.comment?.id || event?.content?.id;
  if (!commentId) {
    console.warn('[ILLI] Confluence comment event without id', JSON.stringify(event).slice(0, 800));
    return;
  }
  try {
    const comment = await fetchConfluenceComment(commentId);
    if (!comment.pageId) {
      console.warn(`[ILLI] Confluence comment ${commentId} is not on a page; skipping`);
      return;
    }
    const page = await fetchPage(comment.pageId);
    const result = await processComment({ issue: page, comment, text: comment.text, store });
    console.log(
      `[ILLI] Confluence "${page.key}" comment ${commentId} by ${comment.author.displayName}: ${result.created.length} new, ${result.kept.length} kept, ${result.suggested.length} look done`
    );
  } catch (err) {
    console.error('[ILLI] Failed to process Confluence comment', err);
  }
}
