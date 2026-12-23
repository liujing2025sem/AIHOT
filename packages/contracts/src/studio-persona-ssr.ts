import { ACTIVE_PACK } from '@aihot/site/pack';
import { z } from 'zod';
import type { GeoPersona } from './studio-geo-personas.ts';

export const recordPersonaPreflightCommand = z.object({
  draftId: z.string().min(1).max(120),
  personaId: z.string().min(2).max(60),
  rating: z.number().int().min(1).max(5),
  buyerReactionText: z.string().trim().min(10).max(4000),
  rationale: z.string().trim().min(4).max(500),
}).strict();

type PreflightInput = { persona: GeoPersona; titleEn: string; bodyEn: string; buyerReactionText?: string };

export function evaluateBuyerPersonaPreflight({ persona, titleEn, bodyEn }: PreflightInput) {
  const sentences = [titleEn, bodyEn].flatMap(text => text.split(/\r?\n\s*\r?\n|(?<=[.!?])\s+|(?<=[。！？])/)).map(s => s.trim()).filter(Boolean);
  const coveredConditions = [], missingConditions = [];
  for (const { id, label, terms } of persona.mandatoryConditions) {
    const pattern = terms.map(term => term.trim().replace(/[.*+?^$(){}|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'));
    const matcher = new RegExp('(?<![a-z0-9])(?:' + pattern.join('|') + ')(?![a-z0-9])', 'i');
    let excerpt = '';
    for (const sentence of sentences) {
      const match = matcher.exec(sentence);
      if (!match) continue;
      const start = Math.max(0, match.index + match[0].length - 180);
      excerpt = sentence.slice(start, start + 180).trim();
      break;
    }
    if (excerpt) coveredConditions.push({ id, label, excerpt });
    else missingConditions.push({ id, label, expectedTerms: terms });
  }
  const elicitationPrompt = [
    ACTIVE_PACK.slot4Editorial.personaRoleplayContextEn,
    [persona.nameZh, persona.roleLabel, persona.regionLabel].join(' · '),
    persona.operatingContextEn, persona.budgetAndTariffEn,
    'Applicable standards: ' + persona.complianceStandards.join(', '),
    'Buyer questions:', ...persona.fanOutPromptsEn,
    'Read the draft below. In 2–4 sentences describe which specifications helped, what is still missing for submittal, and whether you would request a BOM, CAD drawing and formal quote.',
    'Write natural buyer feedback in your own words.',
    titleEn, bodyEn,
  ].join('\n\n');
  return { coveredConditions, missingConditions, coverageScore: Math.round(coveredConditions.length * 100 / persona.mandatoryConditions.length), elicitationPrompt };
}

export const evaluatePersonaSsrIntent = evaluateBuyerPersonaPreflight;
