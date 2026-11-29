import { describe, expect, it } from 'vitest';
import { resolveDraftStep } from './page';

describe('resolveDraftStep', () => {
    it('reopens drafts saved on Embed before the renumbering on Embed, not Sponsorship', () => {
        expect(resolveDraftStep({ currentStep: 5, currentSubStep: 'widget' })).toBe(6);
    });

    it('opens the Sponsorship step for its own section and keeps the saved number when the section is unknown', () => {
        expect(resolveDraftStep({ currentStep: 5, currentSubStep: 'sponsorship' })).toBe(5);
        expect(resolveDraftStep({ currentStep: 3, currentSubStep: undefined })).toBe(3);
        expect(resolveDraftStep(undefined)).toBeUndefined();
    });
});
