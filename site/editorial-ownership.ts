export const independentWritingSite = 'unishineled.com';
export const editorialOwnedDomains = ['chipshow.com', 'chipshow.eu', 'chipshowledusa.com', independentWritingSite] as const;

export function writingBrand(site?: string) {
  return site === independentWritingSite ? 'Unishine' : 'Chipshow';
}

export function writingProfile(site: string) {
  if (!editorialOwnedDomains.some(domain => domain === site)) return;
  return site === independentWritingSite ? 'unishine-independent-writing' : 'chipshow-three-site-writing';
}

export function pageOwnership(url:string,domains:readonly string[]=editorialOwnedDomains):'own'|'competitor'|'unknown'{
  if(!domains.length)return 'unknown';
  try{const host=new URL(url).hostname.toLowerCase();return domains.some(d=>{const domain=d.toLowerCase().replace(/^www\./,'');return host===domain||host.endsWith('.'+domain);})?'own':'competitor';}catch{return 'unknown';}
}
