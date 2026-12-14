/**
 * ISL fix r1, owner policy (a): the single runtime question "may this build show this religious text item?".
 * Internal review shows everything (labelled). Release requires a valid human approval or the owner's closed
 * source-verified quotation acceptance, plus a release-compatible licence. Unknown ids remain hidden.
 */
import { getContentChannel, type ContentChannel } from './contentChannel';
import { CONTENT_ACCEPTANCES, type ContentApproval } from './contentApprovals';
import { isIncludedInChannel, type ContentItem } from './contentPolicy';
import { buildContentManifest } from './releaseContentManifest';

const cache = new WeakMap<readonly ContentApproval[], ReadonlyMap<string, ContentItem>>();

function manifestById(approvals: readonly ContentApproval[]): ReadonlyMap<string, ContentItem> {
  let m = cache.get(approvals);
  if (!m) {
    m = new Map(buildContentManifest(approvals).map((i) => [i.id, i] as const));
    cache.set(approvals, m);
  }
  return m;
}

export function isItemShown(
  itemId: string,
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_ACCEPTANCES,
): boolean {
  if (channel === 'internal-review') return true;
  const item = manifestById(approvals).get(itemId);
  return item ? isIncludedInChannel(item, channel) : false;
}
