import type { EditorialDraft, Packet, SourceBinding } from '@aihot/contracts/studio-handoff';
import { ACTIVE_PACK, packSiteByReleaseKey, packSiteForHostname } from '@aihot/site/pack';
import { Conflict } from '../audit.ts';
import { config } from '../config.ts';

const manualMessage = '当前工作台采用手工交付。请下载已批准版本后，由运营上传。';

/** An inherited deployment setting cannot grant a static site a remote publishing channel. */
export function studioDeliveryValves() {
  const configured = config.studioDeliveryMode;
  const matrix = ACTIVE_PACK.slot5Delivery.deliveryMode === 'wordpress_matrix';
  return {
    studioDeliveryMode: matrix ? configured : 'manual' as const,
    wpDraftPushEnabled: matrix && config.wpDraftPushEnabled,
    readOnlyRecoveryAllowed: matrix,
  };
}

/** A publishing endpoint must be registered explicitly. A suffix match is not authority to send credentials. */
export function endpointDomain(host: string) {
  const { ownedSites, independentWritingSites } = ACTIVE_PACK.slot1Identity;
  const owner = ownedSites.find(site => host === site.canonicalHost || host === site.ownedDomain);
  return owner?.ownedDomain ?? independentWritingSites.find(domain => host === domain || host === 'www.' + domain);
}

export function wordPressDomain(base: URL) {
  if (!studioDeliveryValves().readOnlyRecoveryAllowed || base.protocol !== 'https:' ||
      base.username || base.password || base.search || base.hash) return;
  return endpointDomain(base.host);
}

// Regional reviews and bound upgrades can predate writing.site. Their generic editorial policy
// is a default, never authority to move a page to another market.
export function studioDeliverySite(packet: Packet, draft: EditorialDraft) {
  const { interlock } = draft;
  let site = packet.writing?.site;
  if (interlock) {
    const owner = packSiteByReleaseKey(interlock.site);
    const url = new URL(interlock.canonicalUrl);
    if (!owner || (site && site !== owner.ownedDomain) || url.username || url.password || url.origin !== 'https://' + owner.canonicalHost)
      throw new Conflict('稿件的地区审签、原网址与写作站点不一致，请核对后再交付。');
    site = owner.ownedDomain;
  }
  for (const raw of [packet.pitch?.output_type === 'update' && packet.pitch.existing_url,
    packet.editorial_plan?.action === 'update_page' && packet.editorial_plan.existing_url]) {
    if (!raw) continue;
    const url = URL.parse(raw);
    const owner = url && endpointDomain(url.host.replace(/^www\./, ''));
    if (!url || url.protocol !== 'https:' || url.username || url.password || !owner || (site && site !== owner) ||
        (!site && ACTIVE_PACK.slot1Identity.independentWritingSites.includes(owner)))
      throw new Conflict('原页与交付站点不一致，请核对原网址。');
    site = owner;
  }
  return site ?? packet.editorial_policy?.publication_site ?? ACTIVE_PACK.slot1Identity.primaryPublicationSite ??
    ACTIVE_PACK.slot4Editorial.editorialDirection.publication_site;
}

/** External reporting is shared. A first-party source belongs to its own market. */
export function requireStudioSourceSites(site: string, sources: readonly SourceBinding[]) {
  for (const source of sources) {
    const host = new URL(source.url).hostname.replace(/\.$/, '');
    const owner = endpointDomain(host) ?? packSiteForHostname(host)?.ownedDomain ??
      ACTIVE_PACK.slot1Identity.independentWritingSites.find(domain => host.endsWith('.' + domain));
    if (owner && owner !== site)
      throw new Conflict(`采用的原文属于 ${owner}，与交付站点 ${site} 不一致，请重新选材。`);
  }
}

export function studioDeliveryCapabilities() {
  const { studioDeliveryMode: mode, wpDraftPushEnabled, readOnlyRecoveryAllowed } = studioDeliveryValves();
  const wordpressWritesAllowed = mode === 'wordpress';
  return {
    mode,
    wordpressWritesAllowed,
    draftPushAllowed: wordpressWritesAllowed && wpDraftPushEnabled,
    readOnlyRecoveryAllowed,
    message: wordpressWritesAllowed ? null : manualMessage,
  };
}

export class ManualDeliveryError extends Conflict {
  constructor() {
    super(manualMessage);
    this.name = 'ManualDeliveryError';
  }
}

/** Check again at the external-write boundary so retained jobs and clients cannot bypass it. */
export function requireStudioWordPressWrite() {
  if (!studioDeliveryCapabilities().wordpressWritesAllowed) throw new ManualDeliveryError();
}
